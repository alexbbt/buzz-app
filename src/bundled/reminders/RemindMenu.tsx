import type { ChannelMessage } from "../../features/relay/contracts";
import type { RelaySession } from "../../features/relay/session";
import { messagePreview } from "../../features/notifications/content";
import { AlarmIcon } from "../../shared/design-system/icons/index";
import {
  MenuIcon,
  MenuItem,
  MenuSubmenu,
  MenuSubmenuPopup,
  MenuSubmenuTrigger,
  MenuTrailing,
} from "../../shared/design-system/ui/Menu";
import { useToastNotification } from "../../shared/design-system/ui/Toast";
import { TIME_PRESETS, nowSeconds, presetHint } from "./model";

/** "Remind me" for one message: a submenu of preset times, saved on choice. */
export function RemindMenu({
  message,
  session,
}: {
  message: ChannelMessage;
  session: RelaySession;
}) {
  const notify = useToastNotification();
  const reminders = session.reminders;
  if (!reminders) return null;
  const now = nowSeconds();
  const remind = (at: number) => {
    // The menu closes on choice, so a toast reports the outcome.
    void reminders
      .create(
        {
          eventId: message.id,
          channelId: message.channelId,
          preview: messagePreview(message.content),
          authorPubkey: message.authorId,
        },
        at,
      )
      .then(
        () =>
          notify(`Reminder set for ${presetHint(at, nowSeconds())}`, "success"),
        () => notify("The reminder could not be saved. Try again.", "error"),
      );
  };
  return (
    <MenuSubmenu>
      <MenuSubmenuTrigger>
        <MenuIcon>
          <AlarmIcon size={16} aria-hidden="true" />
        </MenuIcon>
        Remind me
      </MenuSubmenuTrigger>
      <MenuSubmenuPopup aria-label="Remind me">
        {TIME_PRESETS.map((preset) => (
          <MenuItem key={preset.label} onClick={() => remind(preset.at())}>
            {preset.label}
            <MenuTrailing>{presetHint(preset.at(), now)}</MenuTrailing>
          </MenuItem>
        ))}
      </MenuSubmenuPopup>
    </MenuSubmenu>
  );
}
