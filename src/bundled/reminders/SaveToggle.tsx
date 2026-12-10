import { useEffect, useRef, useState } from "react";
import type { ChannelMessage } from "../../features/relay/contracts";
import type { RelaySession } from "../../features/relay/session";
import { Button } from "../../shared/design-system/ui/Button";
import { Dialog } from "../../shared/design-system/ui/Dialog";
import { messageTarget, savedForMessages } from "./model";

const FAILED = {
  save: "The message could not be saved",
  remove: "The message could not be removed from Saved",
  unread: "The message was saved, but could not be marked unread",
} as const;

/** Saves a message, or removes it from Saved, as soon as the action opens.
 * With `markUnread`, it keeps the message saved and marks it unread instead.
 * It shows nothing unless a write fails. */
export function SaveToggle({
  message,
  session,
  close,
  onSaved,
  markUnread = false,
}: {
  message: ChannelMessage;
  session: RelaySession;
  close(): void;
  /** Runs after a new save lands, with its id. */
  onSaved?: (id: string) => void;
  markUnread?: boolean;
}) {
  const [failed, setFailed] = useState<keyof typeof FAILED>();
  const [pending, setPending] = useState(false);
  const run = async () => {
    const reminders = session.reminders;
    if (!reminders) return close();
    const saved = savedForMessages(reminders.snapshot()).get(message.id);
    let step: keyof typeof FAILED = saved?.length
      ? markUnread
        ? "unread"
        : "remove"
      : "save";
    setPending(true);
    try {
      if (step === "remove")
        await Promise.all(saved?.map(({ id }) => reminders.cancel(id)) ?? []);
      else if (step === "save") {
        // Awaited first: an optional call skips its arguments when unset.
        const id = await reminders.create(messageTarget(message));
        onSaved?.(id);
        step = "unread";
      }
      if (markUnread && step === "unread")
        await session.unread.markUnreadLocal({
          kind: "message",
          channelId: message.channelId,
          messageId: message.id,
        });
      close();
    } catch {
      setFailed(step);
      setPending(false);
    }
  };
  // One write per activation, even when effects run twice in development.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void run();
  });
  if (!failed) return null;
  return (
    <Dialog
      size="compact"
      open
      onOpenChange={(open) => !open && close()}
      preventClose={pending}
      title={FAILED[failed]}
      description="Check your connection, then try again."
      actions={
        <>
          <Button disabled={pending} onClick={close}>
            Close
          </Button>
          <Button
            variant="prominent"
            loading={pending}
            onClick={() => void run()}
          >
            Try again
          </Button>
        </>
      }
    />
  );
}
