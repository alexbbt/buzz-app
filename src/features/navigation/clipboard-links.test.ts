// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  clearLastCopiedBuzzLink,
  recordCopiedClipboardText,
  type ClipboardBuzzLinkRead,
} from "../../shared/clipboard";
import type { ClientSnapshot } from "../communities/service";
import { buzzLinkTarget } from "./buzz-links";
import {
  bindClipboardLinks,
  createClipboardLinks,
  parseClipboardLink,
} from "./clipboard-links";

const VIEWER = "a".repeat(64);
const COMMUNITY = "wss://relay.example.org";
const OTHER_COMMUNITY = "wss://other.example.org";
const MSG_ID = "1".repeat(64);
const THREAD_ID = "2".repeat(64);
const SCOPE = { viewer: VIEWER, communityOrigin: COMMUNITY };

type FakeClient = Pick<ClientSnapshot, "status" | "viewer" | "selected">;

function fakeCommunities(
  initial: FakeClient = {
    status: "ready",
    viewer: VIEWER,
    selected: COMMUNITY,
  },
) {
  let state: FakeClient = initial;
  const listeners = new Set<() => void>();
  return {
    snapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set(next: FakeClient) {
      state = next;
      for (const listener of [...listeners]) listener();
    },
  };
}

async function flushFocus() {
  window.dispatchEvent(new Event("focus"));
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(() => {
  clearLastCopiedBuzzLink();
});

afterEach(() => {
  clearLastCopiedBuzzLink();
  vi.restoreAllMocks();
});

it("offers to open a buzz:// link copied outside Buzz when the window regains focus", async () => {
  const href = `buzz://message?channel=general&id=${MSG_ID}&thread=${THREAD_ID}`;
  const links = createClipboardLinks();
  const communities = fakeCommunities();
  const read = vi
    .fn<() => Promise<ClipboardBuzzLinkRead | null>>()
    .mockResolvedValue({
      changed: true,
      link: `  ${href}\n`,
    });
  const stop = bindClipboardLinks(links, communities, { read });
  try {
    expect(links.snapshot()).toBeUndefined();
    await flushFocus();
    expect(links.snapshot()).toEqual({
      id: 1,
      href,
      kind: "thread",
      target: buzzLinkTarget(href, SCOPE),
      viewer: VIEWER,
      selected: COMMUNITY,
    });
  } finally {
    stop();
  }
});

it("suppresses links copied from Buzz itself, including native selection copies", async () => {
  const selfLink = `buzz://message?channel=general&id=${MSG_ID}`;
  const externalLink = "buzz://channel/design";
  const links = createClipboardLinks();
  const communities = fakeCommunities();
  let nextRead: ClipboardBuzzLinkRead = { changed: true, link: selfLink };
  const stop = bindClipboardLinks(links, communities, {
    read: async () => nextRead,
  });
  try {
    recordCopiedClipboardText(selfLink);
    await flushFocus();
    expect(links.snapshot()).toBeUndefined();

    // Native selection copy of a link inside Buzz is suppressed too.
    const input = document.createElement("input");
    input.value = externalLink;
    document.body.append(input);
    input.focus();
    input.setSelectionRange(0, externalLink.length);
    document.dispatchEvent(new Event("copy"));
    input.remove();

    nextRead = { changed: true, link: externalLink };
    await flushFocus();
    expect(links.snapshot()).toBeUndefined();

    // A genuinely different external link still prompts.
    const other = "buzz://channel/engineering";
    nextRead = { changed: true, link: other };
    await flushFocus();
    expect(links.snapshot()?.href).toBe(other);
    expect(links.snapshot()?.kind).toBe("channel");
  } finally {
    stop();
  }
});

it("does not re-prompt for the same link across focuses until the clipboard changes away", async () => {
  const href = "buzz://channel/general";
  const links = createClipboardLinks();
  const communities = fakeCommunities();
  let nextRead: ClipboardBuzzLinkRead = { changed: true, link: href };
  const stop = bindClipboardLinks(links, communities, {
    read: async () => nextRead,
  });
  try {
    await flushFocus();
    expect(links.snapshot()?.id).toBe(1);
    links.clear(1);

    // Same link still on clipboard (both unchanged and re-read cases): no nag.
    nextRead = { changed: false, link: null };
    await flushFocus();
    expect(links.snapshot()).toBeUndefined();

    nextRead = { changed: true, link: href };
    await flushFocus();
    expect(links.snapshot()).toBeUndefined();

    // Clipboard moves to non-link text, then copies the link again -> prompts.
    nextRead = { changed: true, link: null };
    await flushFocus();
    nextRead = { changed: true, link: href };
    await flushFocus();
    expect(links.snapshot()?.id).toBe(2);
    expect(links.snapshot()?.href).toBe(href);
  } finally {
    stop();
  }
});

it("clears an active offer if the clipboard changes to non-link content or community changes", async () => {
  const href = "buzz://channel/general";
  const links = createClipboardLinks();
  const communities = fakeCommunities();
  let nextRead: ClipboardBuzzLinkRead = { changed: true, link: href };
  const stop = bindClipboardLinks(links, communities, {
    read: async () => nextRead,
  });
  try {
    await flushFocus();
    expect(links.snapshot()?.href).toBe(href);

    nextRead = { changed: true, link: null };
    await flushFocus();
    expect(links.snapshot()).toBeUndefined();

    nextRead = { changed: true, link: href };
    await flushFocus();
    expect(links.snapshot()?.href).toBe(href);

    communities.set({
      status: "ready",
      viewer: VIEWER,
      selected: OTHER_COMMUNITY,
    });
    expect(links.snapshot()).toBeUndefined();
  } finally {
    stop();
  }
});

it("does not check or offer while the client is not ready", async () => {
  const links = createClipboardLinks();
  const communities = fakeCommunities({
    status: "loading",
    selected: null,
  });
  const read = vi
    .fn<() => Promise<ClipboardBuzzLinkRead | null>>()
    .mockResolvedValue({
      changed: true,
      link: "buzz://channel/general",
    });
  const stop = bindClipboardLinks(links, communities, { read });
  try {
    await flushFocus();
    expect(read).not.toHaveBeenCalled();
    expect(links.snapshot()).toBeUndefined();
  } finally {
    stop();
  }
});

it("accepts navigable Buzz links and excludes install, consent, retired, and malformed links", () => {
  expect(
    parseClipboardLink(`buzz://message?channel=general&id=${MSG_ID}`, SCOPE)
      ?.kind,
  ).toBe("message");
  expect(
    parseClipboardLink(
      `buzz://message?channel=general&id=${MSG_ID}&thread=${THREAD_ID}`,
      SCOPE,
    )?.kind,
  ).toBe("thread");
  expect(parseClipboardLink("buzz://channel/general", SCOPE)?.kind).toBe(
    "channel",
  );
  expect(
    parseClipboardLink(`buzz://dm/new?to=${"b".repeat(64)}`, SCOPE)?.kind,
  ).toBe("dm");
  expect(
    parseClipboardLink("buzz://settings?section=plugins", SCOPE)?.kind,
  ).toBe("settings");
  expect(parseClipboardLink("buzz://plugin?id=buzz.docs", SCOPE)?.kind).toBe(
    "buzz",
  );
  expect(parseClipboardLink("buzz://agent/new?card=tinker", SCOPE)?.kind).toBe(
    "buzz",
  );

  for (const excluded of [
    "buzz://plugin-install?repository=https://github.com/example/plugin&ref=main",
    "buzz://project",
    "buzz://join?relay=wss://relay.example.org&code=abc",
    "buzz://mcp-authorize?version=1&client=test",
    "buzz://forward?version=1&origin=wss://relay.example.org&channel=general&id=1",
    "buzz://sign-in",
    "buzz://",
    "https://example.org",
    "buzz://channel/general\nextra",
  ]) {
    expect(parseClipboardLink(excluded, SCOPE), excluded).toBeNull();
  }
});
