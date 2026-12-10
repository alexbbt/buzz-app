import { useEffect, useRef, useState } from "react";
import type { ChannelMessage } from "../../features/relay/contracts";
import type { RelaySession } from "../../features/relay/session";
import { Button } from "../../shared/design-system/ui/Button";
import { Dialog } from "../../shared/design-system/ui/Dialog";
import { messageTarget, savedForMessages } from "./model";

/** Saves a message, or removes it from Saved, as soon as the action opens.
 * It shows nothing unless the write fails. */
export function SaveToggle({
  message,
  session,
  close,
  onSaved,
}: {
  message: ChannelMessage;
  session: RelaySession;
  close(): void;
  /** Runs after a new save lands, with its id. */
  onSaved?: (id: string) => void;
}) {
  const [failed, setFailed] = useState<"save" | "remove">();
  const [pending, setPending] = useState(false);
  const run = async () => {
    const reminders = session.reminders;
    if (!reminders) return close();
    const saved = savedForMessages(reminders.snapshot()).get(message.id);
    setPending(true);
    try {
      if (saved?.length)
        await Promise.all(saved.map(({ id }) => reminders.cancel(id)));
      else {
        // Awaited first: an optional call skips its arguments when unset.
        const id = await reminders.create(messageTarget(message));
        onSaved?.(id);
      }
      close();
    } catch {
      setFailed(saved?.length ? "remove" : "save");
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
      title={
        failed === "save"
          ? "The message could not be saved"
          : "The message could not be removed from Saved"
      }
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
