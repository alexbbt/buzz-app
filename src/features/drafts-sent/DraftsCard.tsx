import { FileTextIcon } from "../../shared/design-system/icons";
import { NavigationItem } from "../../shared/design-system/ui/NavigationItem";
import { newMessageTarget } from "../channel-navigation/new-message-route";
import type { SidebarCardBodyProps } from "../channel-navigation/sidebar-sections-service";
import { channelText } from "../channels/channel-icon";
import type { NavigationScope, OpenTarget } from "../navigation/targets";
import { useChannelRoster, useRelayConnection } from "../relay/react";
import type { RelayData } from "../relay/service";
import type { RelaySession } from "../relay/session";
import { useDrafts } from "./drafts";
import { preview } from "./model";
import { listed, scopeOf } from "./scope";

const DRAFT_LIMIT = 5;
type CardNavigation = Pick<SidebarCardBodyProps, "Row" | "open">;

export function DraftsCard({
  relay,
  page,
  ...navigation
}: CardNavigation & { relay: RelayData; page: OpenTarget }) {
  const connection = useRelayConnection(relay);
  const scope = scopeOf(connection);
  return connection.status === "ready" && scope ? (
    <ScopedDrafts
      key={connection.scope}
      session={connection.session}
      scope={scope}
      page={page}
      {...navigation}
    />
  ) : null;
}

function ScopedDrafts({
  session,
  scope,
  page,
  Row,
  open,
}: CardNavigation & {
  session: RelaySession;
  scope: NavigationScope;
  page: OpenTarget;
}) {
  const drafts = useDrafts(session);
  const { channels } = useChannelRoster(session.channels);
  const byId = new Map(channels.map((channel) => [channel.id, channel]));
  const entries = drafts.entries.filter(
    (entry) =>
      entry.recipients ||
      (byId.has(entry.channelId) && listed(byId.get(entry.channelId))),
  );
  return (
    <>
      {entries.slice(0, DRAFT_LIMIT).map((entry) => {
        const { recipients, channelId, threadRootId, subthreadId } = entry;
        const label = entry.placeholder
          ? entry.text
          : preview(entry.text, "Draft");
        const icon = <FileTextIcon size={16} />;
        // A new-message target issues a fresh recipient intent on each click.
        if (recipients)
          return (
            <NavigationItem
              key={entry.id}
              label={label}
              icon={icon}
              trailing="New direct message"
              onClick={() => open(newMessageTarget(scope, recipients))}
            />
          );
        const channel = byId.get(channelId);
        return (
          <Row
            key={entry.id}
            label={label}
            icon={icon}
            trailing={channel && channelText(channel)}
            destination={{
              version: 1,
              kind: "conversation",
              scope,
              channelId,
              ...(threadRootId
                ? { threadRootId, messageId: subthreadId ?? threadRootId }
                : {}),
            }}
          />
        );
      })}
      {(entries.length === 0 ||
        entries.length > DRAFT_LIMIT ||
        drafts.limited ||
        drafts.unavailable) && (
        <Row label="Open Drafts & sent" destination={page} />
      )}
    </>
  );
}
