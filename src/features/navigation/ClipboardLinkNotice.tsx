import { useSyncExternalStore } from "react";
import { Button } from "../../shared/design-system/ui/Button";
import { ToastNotice } from "../../shared/design-system/ui/Toast";
import type {
  ClipboardLinkKind,
  ClipboardLinkOffer,
  ClipboardLinks,
} from "./clipboard-links";

const DESCRIPTIONS: Record<ClipboardLinkKind, string> = {
  thread: "You have a Buzz thread link on your clipboard.",
  message: "You have a Buzz message link on your clipboard.",
  channel: "You have a Buzz channel link on your clipboard.",
  dm: "You have a direct message link on your clipboard.",
  settings: "You have a Buzz settings link on your clipboard.",
  buzz: "You have a Buzz link on your clipboard.",
};

/** Prompts to open a `buzz://` link detected on the clipboard when returning to Buzz. */
export function ClipboardLinkNotice({
  links,
  onOpen,
}: {
  links: ClipboardLinks;
  onOpen: (offer: ClipboardLinkOffer) => void;
}) {
  const offer = useSyncExternalStore(
    links.subscribe,
    links.snapshot,
    links.snapshot,
  );
  if (!offer) return null;
  return (
    <ToastNotice
      key={offer.id}
      title="Open copied Buzz link?"
      description={DESCRIPTIONS[offer.kind]}
      tone="info"
      timeout={10000}
      closeLabel="Dismiss copied link prompt"
      onDismiss={() => links.clear(offer.id)}
    >
      <Button
        type="button"
        size="sm"
        variant="prominent"
        onClick={() => {
          links.clear(offer.id);
          onOpen(offer);
        }}
      >
        Open
      </Button>
    </ToastNotice>
  );
}
