// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { ChannelMessage } from "../../features/relay/contracts";
import type { RelaySession } from "../../features/relay/session";
import { SaveToggle } from "./SaveToggle";

afterEach(cleanup);

const message = {
  id: "m",
  channelId: "c",
  authorId: "a",
  content: "Ship it",
} as ChannelMessage;
const sessionWith = (reminders: object) =>
  ({ reminders }) as unknown as RelaySession;
const state = (saved: boolean) => ({
  status: "ready",
  hydrated: true,
  reminders: saved
    ? [{ id: "r1", status: "pending", createdAt: 1, target: { eventId: "m" } }]
    : [],
});

it("saves an unsaved message once, and removes a saved one", async () => {
  const create = vi.fn(async () => {});
  const cancel = vi.fn(async () => {});
  const close = vi.fn();
  render(
    <StrictMode>
      <SaveToggle
        message={message}
        session={sessionWith({ create, snapshot: () => state(false) })}
        close={close}
      />
    </StrictMode>,
  );
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(create).toHaveBeenCalledExactlyOnceWith({
    eventId: "m",
    channelId: "c",
    authorPubkey: "a",
    preview: "Ship it",
  });
  cleanup();
  render(
    <SaveToggle
      message={message}
      session={sessionWith({ cancel, snapshot: () => state(true) })}
      close={close}
    />,
  );
  await waitFor(() => expect(cancel).toHaveBeenCalledExactlyOnceWith("r1"));
});

it("explains a failed save and saves on Try again", async () => {
  const create = vi
    .fn()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(undefined);
  const close = vi.fn();
  render(
    <SaveToggle
      message={message}
      session={sessionWith({ create, snapshot: () => state(false) })}
      close={close}
    />,
  );
  expect(
    await screen.findByRole("dialog", {
      name: "The message could not be saved",
    }),
  ).toBeInTheDocument();
  await userEvent
    .setup()
    .click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(create).toHaveBeenCalledTimes(2);
});

it("saves and marks unread, keeping a message saved already", async () => {
  const create = vi.fn(async () => "r2");
  const markUnreadLocal = vi.fn(async () => ({}));
  const close = vi.fn();
  const onSaved = vi.fn();
  render(
    <SaveToggle
      message={message}
      session={
        {
          reminders: { create, snapshot: () => state(false) },
          unread: { markUnreadLocal },
        } as unknown as RelaySession
      }
      close={close}
      onSaved={onSaved}
      markUnread
    />,
  );
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(onSaved).toHaveBeenCalledExactlyOnceWith("r2");
  expect(markUnreadLocal).toHaveBeenCalledExactlyOnceWith({
    kind: "message",
    channelId: "c",
    messageId: "m",
  });
  cleanup();
  const cancel = vi.fn();
  render(
    <SaveToggle
      message={message}
      session={
        {
          reminders: { cancel, snapshot: () => state(true) },
          unread: { markUnreadLocal },
        } as unknown as RelaySession
      }
      close={close}
      markUnread
    />,
  );
  await waitFor(() => expect(markUnreadLocal).toHaveBeenCalledTimes(2));
  expect(cancel).not.toHaveBeenCalled();
});
