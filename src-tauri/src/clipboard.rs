//! App-lifetime clipboard ownership keeps copied content available on Linux.
use std::sync::{
    atomic::{AtomicBool, AtomicU64, Ordering},
    Mutex,
};

use serde::Serialize;
use sha2::{Digest as _, Sha256};
use tauri::Manager as _;
use zeroize::Zeroizing;

#[derive(Default)]
pub(crate) struct Clipboard {
    board: Mutex<Option<arboard::Clipboard>>,
    secrets: Secrets,
    #[cfg(target_os = "macos")]
    last_checked_change_count: Mutex<Option<isize>>,
}

/// Counts successful secret copies: only the latest one's timer may clear.
/// Written on the main thread with the clipboard held.
#[derive(Default)]
struct Secrets(AtomicU64);

/// What the main window learns when checking the clipboard on focus: only a
/// `buzz://` link, never arbitrary clipboard text.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub(crate) struct ClipboardBuzzLink {
    pub(crate) changed: bool,
    pub(crate) link: Option<String>,
}

/// Matches `parseBuzzLink`'s size bound.
const MAX_BUZZ_LINK_BYTES: usize = 32_768;

/// Extracts a standalone `buzz://` link from clipboard text; non-links and
/// multi-word text return `None` so arbitrary clipboard contents never cross IPC.
pub(crate) fn extract_buzz_link(text: &str) -> Option<String> {
    let trimmed = text.trim();
    if trimmed.is_empty()
        || trimmed.len() > MAX_BUZZ_LINK_BYTES
        || trimmed.chars().any(char::is_whitespace)
        || !trimmed
            .get(..7)
            .is_some_and(|scheme| scheme.eq_ignore_ascii_case("buzz://"))
    {
        return None;
    }
    Some(trimmed.to_owned())
}

impl Clipboard {
    pub(crate) fn release(&self) {
        if let Ok(mut clipboard) = self.board.lock() {
            clipboard.take();
        }
    }

    #[cfg(target_os = "macos")]
    fn record_checked_change_count(&self, count: isize) {
        if let Ok(mut last) = self.last_checked_change_count.lock() {
            *last = Some(count);
        }
    }

    #[cfg(target_os = "macos")]
    fn last_checked_change_count(&self) -> Option<isize> {
        self.last_checked_change_count.lock().ok().and_then(|g| *g)
    }
}

async fn write<R: tauri::Runtime, T: Send + 'static>(
    app: &tauri::AppHandle<R>,
    set: impl FnOnce(&mut arboard::Clipboard, &Secrets) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let (send, receive) = tokio::sync::oneshot::channel();
    let handle = app.clone();
    app.run_on_main_thread(move || {
        let result = (|| {
            let state = handle.state::<Clipboard>();
            let mut stored = state
                .board
                .lock()
                .map_err(|_| "Clipboard unavailable".to_owned())?;
            if stored.is_none() {
                *stored = Some(
                    arboard::Clipboard::new().map_err(|_| "Clipboard unavailable".to_owned())?,
                );
            }
            let value = set(
                stored.as_mut().expect("clipboard initialized"),
                &state.secrets,
            )?;
            #[cfg(target_os = "macos")]
            state.record_checked_change_count(macos::change_count());
            Ok(value)
        })();
        let _ = send.send(result);
    })
    .map_err(|_| "Clipboard unavailable".to_owned())?;
    receive
        .await
        .map_err(|_| "Clipboard unavailable".to_owned())?
}

pub(crate) async fn write_image<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    width: usize,
    height: usize,
    bytes: Vec<u8>,
) -> Result<(), String> {
    write(app, move |clipboard, _| {
        clipboard
            .set_image(arboard::ImageData {
                width,
                height,
                bytes: std::borrow::Cow::Owned(bytes),
            })
            .map_err(|_| "Could not copy image".to_owned())
    })
    .await
}

/// WebKit rejects `navigator.clipboard` writes without transient user
/// activation, and each host script evaluation (how Tauri delivers events and
/// channel messages) clears it. A click that races host traffic then fails to
/// copy, so macOS text copies go through the host clipboard instead.
///
/// `clear_after_secs` is for secrets such as a private key: see `copy_secret`
/// and `clear_secret`. The wait is at most 10 minutes; quitting cancels it.
#[tauri::command]
pub(crate) async fn clipboard_write_text<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    text: String,
    clear_after_secs: Option<u64>,
    html: Option<String>,
) -> Result<(), String> {
    if let Some(html) = html {
        if clear_after_secs.is_some() {
            return Err("Rich secret copies are not supported".to_owned());
        }
        return write(&app, move |clipboard, _| {
            clipboard
                .set_html(html, Some(text))
                .map_err(|_| "Could not copy message".to_owned())
        })
        .await;
    }
    let Some(secs) = clear_after_secs else {
        return write(&app, move |clipboard, _| {
            clipboard
                .set_text(text)
                .map_err(|_| "Could not copy text".to_owned())
        })
        .await;
    };
    let text = Zeroizing::new(text);
    let copied = fingerprint(&text);
    let generation = write(&app, move |clipboard, secrets| {
        copy_secret(clipboard, secrets, &text).map_err(|_| "Could not copy text".to_owned())
    })
    .await?;
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(secs.min(600))).await;
        if !READ_OFF_MAIN_THREAD {
            let _ = write(&app, move |clipboard, secrets| {
                clear_secret(clipboard, secrets, generation, &copied);
                Ok(())
            })
            .await;
            return;
        }
        if app.state::<Clipboard>().secrets.0.load(Ordering::SeqCst) != generation {
            return;
        }
        let Some(reading) = Reading::begin(&READING) else {
            return;
        };
        // The worker gets only the fingerprint: a read that never returns
        // can't be stopped, so it must not hold the key.
        let read = tauri::async_runtime::spawn_blocking(move || {
            let _reading = reading;
            arboard::Clipboard::new()
                .ok()
                .is_some_and(|mut board| holds(&mut board, &copied))
        });
        // A clipboard owner that never answers leaves the key in place.
        let unchanged = matches!(
            tokio::time::timeout(std::time::Duration::from_secs(10), read).await,
            Ok(Ok(true))
        );
        if unchanged {
            let _ = write(&app, move |clipboard, secrets| {
                clear_if_latest(clipboard, secrets, generation);
                Ok(())
            })
            .await;
        }
    });
    Ok(())
}

/// Checks whether the clipboard holds a standalone `buzz://` link, returning
/// only that link (never arbitrary clipboard text). On macOS 15.4+, respects
/// pasteboard access behavior and pre-filters with pattern detection so
/// background reads never trigger a system paste prompt or read non-URL text.
#[tauri::command]
pub(crate) async fn clipboard_read_buzz_link<R: tauri::Runtime>(
    window: tauri::WebviewWindow<R>,
) -> Result<ClipboardBuzzLink, String> {
    if window.label() != "main" {
        return Err("Main window required".into());
    }
    let app = window.app_handle();
    #[cfg(target_os = "macos")]
    {
        macos::read_buzz_link(app).await
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let _ = app;
        let Some(reading) = Reading::begin(&READING) else {
            return Ok(ClipboardBuzzLink {
                changed: false,
                link: None,
            });
        };
        let read = tauri::async_runtime::spawn_blocking(move || {
            let _reading = reading;
            arboard::Clipboard::new()
                .ok()
                .and_then(|mut board| board.get_text().ok())
                .and_then(|text| extract_buzz_link(&text))
        });
        match tokio::time::timeout(std::time::Duration::from_secs(2), read).await {
            Ok(Ok(link)) => Ok(ClipboardBuzzLink {
                changed: true,
                link,
            }),
            _ => Ok(ClipboardBuzzLink {
                changed: false,
                link: None,
            }),
        }
    }
    #[cfg(windows)]
    {
        let (send, receive) = tokio::sync::oneshot::channel();
        let handle = app.clone();
        if app
            .run_on_main_thread(move || {
                let link = (|| {
                    let state = handle.state::<Clipboard>();
                    let mut stored = state.board.lock().ok()?;
                    if stored.is_none() {
                        *stored = Some(arboard::Clipboard::new().ok()?);
                    }
                    let text = stored.as_mut()?.get_text().ok()?;
                    extract_buzz_link(&text)
                })();
                let _ = send.send(link);
            })
            .is_err()
        {
            return Ok(ClipboardBuzzLink {
                changed: false,
                link: None,
            });
        }
        match receive.await {
            Ok(link) => Ok(ClipboardBuzzLink {
                changed: true,
                link,
            }),
            Err(_) => Ok(ClipboardBuzzLink {
                changed: false,
                link: None,
            }),
        }
    }
}

#[cfg(target_os = "macos")]
mod macos {
    use std::{
        ffi::{c_char, c_void},
        sync::Mutex,
        time::Duration,
    };

    use block2::RcBlock;
    use objc2::sel;
    use objc2_app_kit::{NSPasteboard, NSPasteboardAccessBehavior, NSPasteboardTypeString};
    use objc2_foundation::{NSError, NSObjectProtocol as _, NSSet, NSString};
    use tauri::Manager as _;

    use super::{extract_buzz_link, Clipboard, ClipboardBuzzLink};

    pub(super) fn change_count() -> isize {
        NSPasteboard::generalPasteboard().changeCount()
    }

    fn probable_web_url_pattern() -> Option<&'static NSString> {
        extern "C" {
            fn dlsym(handle: *mut c_void, symbol: *const c_char) -> *mut c_void;
        }
        const RTLD_DEFAULT: *mut c_void = -2isize as *mut c_void;
        // SAFETY: when present (macOS 15.4+), the symbol is a constant NSString pointer.
        unsafe {
            let symbol = dlsym(
                RTLD_DEFAULT,
                c"NSPasteboardDetectionPatternProbableWebURL".as_ptr(),
            ) as *const *const NSString;
            symbol.as_ref().and_then(|name| name.as_ref())
        }
    }

    fn has_string_type(pb: &NSPasteboard) -> bool {
        // SAFETY: NSPasteboardTypeString is an AppKit constant available since macOS 10.6.
        let string_type = unsafe { NSPasteboardTypeString };
        pb.types()
            .is_some_and(|types| types.iter().any(|t| &*t == string_type))
    }

    fn silent_access_allowed(pb: &NSPasteboard) -> bool {
        if !pb.respondsToSelector(sel!(accessBehavior)) {
            return true;
        }
        pb.accessBehavior() == NSPasteboardAccessBehavior::AlwaysAllow
    }

    fn read_buzz_string(pb: &NSPasteboard) -> Option<String> {
        // SAFETY: NSPasteboardTypeString is an AppKit constant available since macOS 10.6.
        let text = pb.stringForType(unsafe { NSPasteboardTypeString })?;
        extract_buzz_link(&text.to_string())
    }

    enum Preflight {
        Unchanged,
        NotALink,
        Done(Option<String>),
        Detecting {
            count: isize,
            rx: tokio::sync::oneshot::Receiver<bool>,
        },
    }

    pub(super) async fn read_buzz_link<R: tauri::Runtime>(
        app: &tauri::AppHandle<R>,
    ) -> Result<ClipboardBuzzLink, String> {
        let (send, receive) = tokio::sync::oneshot::channel();
        let handle = app.clone();
        app.run_on_main_thread(move || {
            let state = handle.state::<Clipboard>();
            let pb = NSPasteboard::generalPasteboard();
            let count = pb.changeCount();
            let step = if state.last_checked_change_count() == Some(count) {
                Preflight::Unchanged
            } else if !has_string_type(&pb) {
                state.record_checked_change_count(count);
                Preflight::NotALink
            } else if !silent_access_allowed(&pb) {
                Preflight::Unchanged
            } else if let Some(pattern) = pb
                .respondsToSelector(sel!(detectPatternsForPatterns:completionHandler:))
                .then(probable_web_url_pattern)
                .flatten()
            {
                let patterns = NSSet::from_slice(&[pattern]);
                let (tx, rx) = tokio::sync::oneshot::channel::<bool>();
                let tx = Mutex::new(Some(tx));
                let block =
                    RcBlock::new(move |matched: *mut NSSet<NSString>, err: *mut NSError| {
                        // SAFETY: AppKit passes valid nullable pointers for the duration of the callback.
                        let is_url =
                            err.is_null() && !matched.is_null() && unsafe { &*matched }.count() > 0;
                        if let Ok(mut slot) = tx.lock() {
                            if let Some(tx) = slot.take() {
                                let _ = tx.send(is_url);
                            }
                        }
                    });
                pb.detectPatternsForPatterns_completionHandler(&patterns, &block);
                Preflight::Detecting { count, rx }
            } else {
                state.record_checked_change_count(count);
                Preflight::Done(read_buzz_string(&pb))
            };
            let _ = send.send(step);
        })
        .map_err(|_| "Clipboard unavailable".to_owned())?;

        match receive.await {
            Ok(Preflight::Unchanged) | Err(_) => Ok(ClipboardBuzzLink {
                changed: false,
                link: None,
            }),
            Ok(Preflight::NotALink) => Ok(ClipboardBuzzLink {
                changed: true,
                link: None,
            }),
            Ok(Preflight::Done(link)) => Ok(ClipboardBuzzLink {
                changed: true,
                link,
            }),
            Ok(Preflight::Detecting { count, rx }) => {
                match tokio::time::timeout(Duration::from_secs(2), rx).await {
                    Ok(Ok(false)) => {
                        let handle = app.clone();
                        let _ = app.run_on_main_thread(move || {
                            handle
                                .state::<Clipboard>()
                                .record_checked_change_count(count);
                        });
                        Ok(ClipboardBuzzLink {
                            changed: true,
                            link: None,
                        })
                    }
                    Ok(Ok(true)) => {
                        let (send, receive) = tokio::sync::oneshot::channel();
                        let handle = app.clone();
                        app.run_on_main_thread(move || {
                            let state = handle.state::<Clipboard>();
                            let pb = NSPasteboard::generalPasteboard();
                            let outcome =
                                if pb.changeCount() != count || !silent_access_allowed(&pb) {
                                    ClipboardBuzzLink {
                                        changed: false,
                                        link: None,
                                    }
                                } else {
                                    state.record_checked_change_count(count);
                                    ClipboardBuzzLink {
                                        changed: true,
                                        link: read_buzz_string(&pb),
                                    }
                                };
                            let _ = send.send(outcome);
                        })
                        .map_err(|_| "Clipboard unavailable".to_owned())?;
                        Ok(receive.await.unwrap_or(ClipboardBuzzLink {
                            changed: false,
                            link: None,
                        }))
                    }
                    _ => Ok(ClipboardBuzzLink {
                        changed: false,
                        link: None,
                    }),
                }
            }
        }
    }
}

/// On Linux the clipboard owner can be this app's own GTK main loop: a copy
/// inside Buzz after the key makes WebKitGTK the owner. A read on that loop
/// would wait on itself (arboard waits up to 4 s on X11, without limit on
/// Wayland), so the expiry check reads from a worker with its own handle and
/// only the clear runs on the main thread.
const READ_OFF_MAIN_THREAD: bool = cfg!(all(unix, not(target_os = "macos")));

/// Set while an expiry read runs. A blocking read can't be stopped, and a
/// Wayland owner that never finishes a transfer holds it forever, so later
/// checks leave the clipboard alone instead of stacking workers behind it.
static READING: AtomicBool = AtomicBool::new(false);

/// Holds `READING` until dropped.
struct Reading(&'static AtomicBool);
impl Reading {
    /// `None` while another read holds `flag`. A guard exists only once the
    /// flag is taken, so a refusal leaves the holder's flag set.
    fn begin(flag: &'static AtomicBool) -> Option<Self> {
        if flag.swap(true, Ordering::SeqCst) {
            None
        } else {
            Some(Self(flag))
        }
    }
}
impl Drop for Reading {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

/// What the expiry check compares the clipboard against, so the copied key
/// itself isn't kept for the wait.
type Fingerprint = [u8; 32];
fn fingerprint(text: &str) -> Fingerprint {
    Sha256::digest(text.as_bytes()).into()
}

/// The clipboard operations a secret copy needs, so tests can stand in for the OS.
trait Board {
    /// Sets text marked as sensitive: macOS and Linux clipboard managers skip
    /// it, and Windows keeps it out of clipboard history and cloud sync.
    fn set_secret(&mut self, text: &str) -> Result<(), arboard::Error>;
    fn text(&mut self) -> Result<String, arboard::Error>;
    fn clear(&mut self) -> Result<(), arboard::Error>;
}

impl Board for arboard::Clipboard {
    fn set_secret(&mut self, text: &str) -> Result<(), arboard::Error> {
        let set = self.set();
        #[cfg(target_os = "macos")]
        let set = arboard::SetExtApple::exclude_from_history(set);
        #[cfg(windows)]
        let set = arboard::SetExtWindows::exclude_from_monitoring(set);
        #[cfg(all(unix, not(target_os = "macos")))]
        let set = arboard::SetExtLinux::exclude_from_history(set);
        set.text(text)
    }
    fn text(&mut self) -> Result<String, arboard::Error> {
        self.get_text()
    }
    fn clear(&mut self) -> Result<(), arboard::Error> {
        arboard::Clipboard::clear(self)
    }
}

/// Copies a secret and returns its generation. Only a copy that was written
/// counts, so a failed copy leaves the earlier copy's clear in place.
fn copy_secret(
    board: &mut impl Board,
    secrets: &Secrets,
    text: &str,
) -> Result<u64, arboard::Error> {
    board.set_secret(text)?;
    Ok(secrets.0.fetch_add(1, Ordering::SeqCst) + 1)
}

/// Best effort: clears the clipboard if no later secret copy restarted the
/// wait and it still holds `copied`. Another app can still write between the
/// read and the clear; an unreadable clipboard is left alone.
fn clear_secret(board: &mut impl Board, secrets: &Secrets, generation: u64, copied: &Fingerprint) {
    if secrets.0.load(Ordering::SeqCst) == generation && holds(board, copied) {
        clear_if_latest(board, secrets, generation);
    }
}

/// Whether the clipboard still holds the text `copied` fingerprints;
/// unreadable counts as no.
fn holds(board: &mut impl Board, copied: &Fingerprint) -> bool {
    board
        .text()
        .map(Zeroizing::new)
        .is_ok_and(|now| fingerprint(&now) == *copied)
}

/// Clears unless a later secret copy restarted the wait.
fn clear_if_latest(board: &mut impl Board, secrets: &Secrets, generation: u64) {
    if secrets.0.load(Ordering::SeqCst) == generation {
        let _ = board.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Default)]
    struct Fake {
        text: Option<String>,
        refuse: bool,
    }
    impl Board for Fake {
        fn set_secret(&mut self, text: &str) -> Result<(), arboard::Error> {
            if self.refuse {
                return Err(arboard::Error::ClipboardOccupied);
            }
            self.text = Some(text.to_owned());
            Ok(())
        }
        fn text(&mut self) -> Result<String, arboard::Error> {
            self.text.clone().ok_or(arboard::Error::ContentNotAvailable)
        }
        fn clear(&mut self) -> Result<(), arboard::Error> {
            self.text = None;
            Ok(())
        }
    }

    #[test]
    fn a_secret_copy_is_cleared_once_its_wait_ends() {
        let (mut board, secrets) = (Fake::default(), Secrets::default());
        let first = copy_secret(&mut board, &secrets, "nsec1key").unwrap();
        clear_secret(&mut board, &secrets, first, &fingerprint("nsec1key"));
        assert_eq!(board.text, None);
    }

    #[test]
    fn copying_the_same_key_again_restarts_the_wait() {
        let (mut board, secrets) = (Fake::default(), Secrets::default());
        let first = copy_secret(&mut board, &secrets, "nsec1key").unwrap();
        let second = copy_secret(&mut board, &secrets, "nsec1key").unwrap();
        clear_secret(&mut board, &secrets, first, &fingerprint("nsec1key"));
        assert_eq!(board.text.as_deref(), Some("nsec1key"));
        clear_secret(&mut board, &secrets, second, &fingerprint("nsec1key"));
        assert_eq!(board.text, None);
    }

    #[test]
    fn a_failed_copy_leaves_the_earlier_copys_clear_in_place() {
        let (mut board, secrets) = (Fake::default(), Secrets::default());
        let first = copy_secret(&mut board, &secrets, "nsec1key").unwrap();
        board.refuse = true;
        assert!(copy_secret(&mut board, &secrets, "nsec1key").is_err());
        clear_secret(&mut board, &secrets, first, &fingerprint("nsec1key"));
        assert_eq!(board.text, None);
    }

    #[test]
    fn the_split_check_still_spares_a_later_copy() {
        // Linux reads off the main thread, then clears on it: a copy that
        // lands between the two keeps its own wait.
        let (mut board, secrets) = (Fake::default(), Secrets::default());
        let first = copy_secret(&mut board, &secrets, "nsec1key").unwrap();
        assert!(holds(&mut board, &fingerprint("nsec1key")));
        copy_secret(&mut board, &secrets, "nsec1key").unwrap();
        clear_if_latest(&mut board, &secrets, first);
        assert_eq!(board.text.as_deref(), Some("nsec1key"));
        board.text = None;
        assert!(!holds(&mut board, &fingerprint("nsec1key")));
    }

    #[test]
    fn anything_else_on_the_clipboard_is_left_alone() {
        let (mut board, secrets) = (Fake::default(), Secrets::default());
        let first = copy_secret(&mut board, &secrets, "nsec1key").unwrap();
        board.text = Some("something else".into());
        clear_secret(&mut board, &secrets, first, &fingerprint("nsec1key"));
        assert_eq!(board.text.as_deref(), Some("something else"));
        board.text = None;
        clear_secret(&mut board, &secrets, first, &fingerprint("nsec1key"));
        assert_eq!(board.text, None);
    }

    #[test]
    fn only_one_expiry_read_runs_at_a_time() {
        static FLAG: AtomicBool = AtomicBool::new(false);
        let stuck = Reading::begin(&FLAG).unwrap();
        // A refused admission must not release the read that holds the flag.
        assert!(Reading::begin(&FLAG).is_none());
        assert!(Reading::begin(&FLAG).is_none());
        drop(stuck);
        assert!(Reading::begin(&FLAG).is_some());
    }

    #[test]
    fn extracts_only_standalone_buzz_links() {
        assert_eq!(
            extract_buzz_link("  buzz://channel/general \n").as_deref(),
            Some("buzz://channel/general")
        );
        assert_eq!(
            extract_buzz_link("BUZZ://message?channel=abc&id=123").as_deref(),
            Some("BUZZ://message?channel=abc&id=123")
        );
        assert_eq!(extract_buzz_link("https://example.org"), None);
        assert_eq!(extract_buzz_link("look at buzz://channel/general"), None);
        assert_eq!(extract_buzz_link("buzz://channel/general\nmore text"), None);
        assert_eq!(
            extract_buzz_link(&format!("buzz://{}", "a".repeat(MAX_BUZZ_LINK_BYTES))),
            None
        );
    }
}
