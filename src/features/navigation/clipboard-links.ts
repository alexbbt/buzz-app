// Focus-time clipboard detection for `buzz://` links copied outside Buzz.
// Only standalone navigable links are offered; links copied from Buzz itself
// are suppressed, and opening always goes through ordinary navigation admission.
import { isTauri } from "@tauri-apps/api/core";
import {
  clearLastCopiedBuzzLink,
  lastCopiedBuzzLink,
  normalizeClipboardBuzzLink,
  readClipboardBuzzLink,
  recordCopiedClipboardText,
  type ClipboardBuzzLinkRead,
} from "../../shared/clipboard";
import { communityDestination } from "../communities/destination";
import type { ClientSnapshot } from "../communities/service";
import { buzzLinkTarget, parseBuzzLink } from "./buzz-links";
import type { NavigationScope, OpenTarget } from "./targets";

export type ClipboardLinkKind =
  | "thread"
  | "message"
  | "channel"
  | "dm"
  | "settings"
  | "buzz";

export type ClipboardLinkOffer = Readonly<{
  id: number;
  href: string;
  kind: ClipboardLinkKind;
  target: OpenTarget;
  viewer: string;
  selected: string;
}>;

export type ClipboardLinkReader = Readonly<{
  read(): Promise<ClipboardBuzzLinkRead | null>;
}>;

type Client = Pick<ClientSnapshot, "status" | "viewer" | "selected">;

/** Parses a clipboard string into a navigable Buzz destination, excluding
 * install/consent flows and retired links. */
export function parseClipboardLink(
  href: string,
  scope: NavigationScope,
): Readonly<{
  href: string;
  kind: ClipboardLinkKind;
  target: OpenTarget;
}> | null {
  const normalized = normalizeClipboardBuzzLink(href);
  if (!normalized) return null;
  const parsed = parseBuzzLink(normalized);
  if (
    !parsed ||
    parsed.format === "plugin-install" ||
    parsed.format === "removed"
  )
    return null;
  const target = buzzLinkTarget(normalized, scope);
  if (!target) return null;
  const kind: ClipboardLinkKind =
    parsed.format === "legacy"
      ? parsed.threadRootId
        ? "thread"
        : parsed.messageId
          ? "message"
          : "channel"
      : parsed.format === "new-message"
        ? "dm"
        : parsed.format === "settings"
          ? "settings"
          : "buzz";
  return { href: normalized, kind, target };
}

/** One active clipboard-link prompt at a time; a newer link replaces it. */
export function createClipboardLinks() {
  let current: ClipboardLinkOffer | undefined;
  let next = 0;
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const listener of [...listeners]) listener();
  };
  return {
    snapshot: () => current,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    offer(entry: Omit<ClipboardLinkOffer, "id">) {
      current = { ...entry, id: ++next };
      emit();
    },
    /** Without an id, clears whichever prompt is showing. */
    clear(id?: number) {
      if (!current || (id !== undefined && current.id !== id)) return;
      current = undefined;
      emit();
    },
  };
}
export type ClipboardLinks = ReturnType<typeof createClipboardLinks>;

/** Desktop host reader. Plain browsers cannot silently read the clipboard on
 * focus without triggering paste prompts, so this is a no-op outside Tauri. */
export function createClipboardLinkReader(): ClipboardLinkReader | undefined {
  if (!isTauri()) return undefined;
  return { read: readClipboardBuzzLink };
}

function selectedCopyText(): string | null {
  const active = document.activeElement;
  if (
    active instanceof HTMLInputElement ||
    active instanceof HTMLTextAreaElement
  ) {
    const { selectionStart, selectionEnd, value } = active;
    if (
      selectionStart !== null &&
      selectionEnd !== null &&
      selectionEnd > selectionStart
    )
      return value.slice(selectionStart, selectionEnd);
  }
  const selected = window.getSelection()?.toString() ?? "";
  return selected.length > 0 ? selected : null;
}

/** Checks the clipboard when the user returns to Buzz and offers to open a
 * newly copied `buzz://` link. Suppresses links copied from Buzz itself and
 * avoids repeating the prompt for the same clipboard entry. */
export function bindClipboardLinks(
  links: ClipboardLinks,
  communities: Readonly<{
    snapshot(): Client;
    subscribe(listener: () => void): () => void;
  }>,
  reader = createClipboardLinkReader(),
): () => void {
  if (
    !reader ||
    typeof window === "undefined" ||
    typeof document === "undefined"
  )
    return () => {};
  let closed = false;
  let inFlight = false;
  let pending = false;
  let lastOfferedLink: string | null = null;
  let epoch = 0;

  const clearIfStaleScope = (client: Client) => {
    const active = links.snapshot();
    if (
      active &&
      (client.status !== "ready" ||
        client.viewer !== active.viewer ||
        client.selected !== active.selected)
    )
      links.clear(active.id);
  };

  const check = async () => {
    if (closed) return;
    if (inFlight) {
      pending = true;
      return;
    }
    const client = communities.snapshot();
    if (client.status !== "ready" || !client.viewer || !client.selected) return;
    inFlight = true;
    const currentEpoch = ++epoch;
    try {
      const result = await reader.read();
      if (closed || !result || currentEpoch !== epoch) return;
      if (!result.changed) return;
      if (!result.link) {
        lastOfferedLink = null;
        clearLastCopiedBuzzLink();
        links.clear();
        return;
      }
      const latest = communities.snapshot();
      if (latest.status !== "ready" || !latest.viewer || !latest.selected)
        return;
      const scope: NavigationScope = {
        viewer: latest.viewer,
        communityOrigin: communityDestination(latest.selected).url,
      };
      const parsed = parseClipboardLink(result.link, scope);
      if (!parsed) {
        lastOfferedLink = null;
        clearLastCopiedBuzzLink();
        links.clear();
        return;
      }
      if (
        parsed.href === lastCopiedBuzzLink() ||
        parsed.href === lastOfferedLink
      )
        return;
      lastOfferedLink = parsed.href;
      links.offer({
        href: parsed.href,
        kind: parsed.kind,
        target: parsed.target,
        viewer: latest.viewer,
        selected: latest.selected,
      });
    } catch {
      // Clipboard checks are opportunistic; never disrupt focus with errors.
    } finally {
      inFlight = false;
      if (pending && !closed) {
        pending = false;
        void check();
      }
    }
  };

  const onFocus = () => {
    void check();
  };
  const onVisibilityChange = () => {
    if (document.visibilityState === "visible" && document.hasFocus())
      void check();
  };
  const onCopy = () => {
    const text = selectedCopyText();
    if (text !== null) recordCopiedClipboardText(text);
  };
  const stopCommunities = communities.subscribe(() => {
    const client = communities.snapshot();
    clearIfStaleScope(client);
  });

  window.addEventListener("focus", onFocus);
  document.addEventListener("visibilitychange", onVisibilityChange);
  document.addEventListener("copy", onCopy);

  return () => {
    if (closed) return;
    closed = true;
    window.removeEventListener("focus", onFocus);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    document.removeEventListener("copy", onCopy);
    stopCommunities();
    links.clear();
  };
}
