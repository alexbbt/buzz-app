import { invoke, isTauri } from "@tauri-apps/api/core";

const MAX_BUZZ_LINK_LENGTH = 32_768;

/** Normalizes a standalone `buzz://` link; anything else returns `null`. */
export function normalizeClipboardBuzzLink(text: string): string | null {
  const trimmed = text.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > MAX_BUZZ_LINK_LENGTH ||
    !/^buzz:\/\//i.test(trimmed) ||
    /\s/.test(trimmed)
  )
    return null;
  return trimmed.replace(/^buzz:\/\//i, "buzz://");
}

let lastCopiedLink: string | null = null;

/** Records what Buzz itself copied so returning to the window does not prompt
 * to open a link the user copied from Buzz. Copying non-link text clears it. */
export function recordCopiedClipboardText(text: string): void {
  lastCopiedLink = normalizeClipboardBuzzLink(text);
}

/** The last standalone `buzz://` link Buzz itself copied, if any. */
export function lastCopiedBuzzLink(): string | null {
  return lastCopiedLink;
}

/** Clears the remembered self-copied link once the clipboard holds something else. */
export function clearLastCopiedBuzzLink(): void {
  lastCopiedLink = null;
}

export type ClipboardBuzzLinkRead = Readonly<{
  changed: boolean;
  link: string | null;
}>;

/** Reads a standalone `buzz://` link from the desktop host clipboard without
 * exposing arbitrary clipboard text. Returns `null` outside Tauri. */
export function readClipboardBuzzLink(): Promise<ClipboardBuzzLinkRead | null> {
  if (!isTauri()) return Promise.resolve(null);
  return invoke<ClipboardBuzzLinkRead>("clipboard_read_buzz_link");
}

/** Copies plain text. The macOS app has the host write it: WebKit rejects a
 * `navigator.clipboard` write without transient user activation, and every
 * host script evaluation (how Tauri delivers events and channel messages)
 * clears that activation, so a click racing host traffic would fail to copy. */
export async function writeClipboardText(text: string): Promise<void> {
  await (isTauri() && /Mac/.test(navigator.platform)
    ? invoke<void>("clipboard_write_text", { text })
    : navigator.clipboard.writeText(text));
  recordCopiedClipboardText(text);
}

/** Keep semantic HTML and its plain-text alternative together.
 * The desktop host retains clipboard ownership and avoids WebKit activation
 * loss. Browser writes start synchronously inside the menu's user gesture. */
export async function writeClipboardRichText(
  text: string,
  html: string,
  options?: { fallbackToPlainText?: boolean },
): Promise<void> {
  if (isTauri()) {
    await invoke<void>("clipboard_write_text", { text, html });
    recordCopiedClipboardText(text);
    return;
  }
  if (
    typeof ClipboardItem === "undefined" ||
    typeof navigator.clipboard?.write !== "function" ||
    ClipboardItem.supports?.("text/html") === false
  ) {
    if (options?.fallbackToPlainText) return writeClipboardText(text);
    throw new Error("Rich clipboard copies are not supported.");
  }
  await navigator.clipboard.write([
    new ClipboardItem({
      "text/plain": new Blob([text], { type: "text/plain" }),
      "text/html": new Blob([html], { type: "text/html" }),
    }),
  ]);
  recordCopiedClipboardText(text);
}

/** How long a copied secret stays on the clipboard before Buzz clears it. */
export const SECRET_CLIPBOARD_SECONDS = 60;

/** Copies a secret such as a private key. In the app, the host writes it and
 * clears the clipboard after `SECRET_CLIPBOARD_SECONDS` if it still holds it;
 * a browser build can't read the clipboard back, so it only copies. */
export async function writeClipboardSecret(text: string): Promise<void> {
  await (isTauri()
    ? invoke<void>("clipboard_write_text", {
        text,
        clearAfterSecs: SECRET_CLIPBOARD_SECONDS,
      })
    : navigator.clipboard.writeText(text));
  clearLastCopiedBuzzLink();
}
