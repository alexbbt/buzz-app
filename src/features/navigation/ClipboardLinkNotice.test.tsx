// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ToastProvider } from "../../shared/design-system/ui/Toast";
import { buzzLinkTarget } from "./buzz-links";
import { createClipboardLinks } from "./clipboard-links";
import { ClipboardLinkNotice } from "./ClipboardLinkNotice";

const VIEWER = "a".repeat(64);
const COMMUNITY = "wss://relay.example.org";
const MSG_ID = "1".repeat(64);
const THREAD_ID = "2".repeat(64);
const SCOPE = { viewer: VIEWER, communityOrigin: COMMUNITY };

function requireTarget(href: string) {
  const target = buzzLinkTarget(href, SCOPE);
  if (!target) throw new Error(`Expected valid target for ${href}`);
  return target;
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("offers to open a copied Buzz link and navigates when Open is clicked", async () => {
  const links = createClipboardLinks();
  const onOpen = vi.fn();
  const href = `buzz://message?channel=general&id=${MSG_ID}&thread=${THREAD_ID}`;
  const target = requireTarget(href);

  render(
    <ToastProvider>
      <ClipboardLinkNotice links={links} onOpen={onOpen} />
    </ToastProvider>,
  );

  expect(
    screen.queryByRole("dialog", { name: "Open copied Buzz link?" }),
  ).toBeNull();

  await act(async () => {
    links.offer({
      href,
      kind: "thread",
      target,
      viewer: VIEWER,
      selected: COMMUNITY,
    });
  });

  expect(
    await screen.findByRole("dialog", { name: "Open copied Buzz link?" }),
  ).toHaveTextContent("You have a Buzz thread link on your clipboard.");

  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  expect(onOpen).toHaveBeenCalledOnce();
  expect(onOpen.mock.calls[0]?.[0]?.target).toEqual(target);
  expect(links.snapshot()).toBeUndefined();
});

it("dismisses without navigating when closed", async () => {
  const links = createClipboardLinks();
  const onOpen = vi.fn();
  const href = "buzz://channel/general";
  const target = requireTarget(href);

  render(
    <ToastProvider>
      <ClipboardLinkNotice links={links} onOpen={onOpen} />
    </ToastProvider>,
  );

  await act(async () => {
    links.offer({
      href,
      kind: "channel",
      target,
      viewer: VIEWER,
      selected: COMMUNITY,
    });
  });

  fireEvent.click(
    await screen.findByRole("button", { name: "Dismiss copied link prompt" }),
  );
  expect(onOpen).not.toHaveBeenCalled();
  expect(links.snapshot()).toBeUndefined();
});

it("auto-dismisses without navigating after its timeout", async () => {
  vi.useFakeTimers();
  const links = createClipboardLinks();
  const onOpen = vi.fn();
  const href = "buzz://channel/general";
  const target = requireTarget(href);

  render(
    <ToastProvider>
      <ClipboardLinkNotice links={links} onOpen={onOpen} />
    </ToastProvider>,
  );

  await act(async () => {
    links.offer({
      href,
      kind: "channel",
      target,
      viewer: VIEWER,
      selected: COMMUNITY,
    });
  });
  await act(async () => vi.advanceTimersByTime(100));
  expect(
    screen.getByRole("dialog", { name: "Open copied Buzz link?" }),
  ).toBeInTheDocument();
  await act(async () => vi.advanceTimersByTime(10500));
  expect(links.snapshot()).toBeUndefined();
  expect(onOpen).not.toHaveBeenCalled();
});
