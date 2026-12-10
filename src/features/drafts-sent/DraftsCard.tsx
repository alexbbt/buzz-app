import { useEffect, useMemo, useSyncExternalStore } from "react";
import { FileTextIcon } from "../../shared/design-system/icons";
import { NavigationItem } from "../../shared/design-system/ui/NavigationItem";
import { newMessageTarget } from "../channel-navigation/new-message-route";
import type { SidebarCardBodyProps } from "../channel-navigation/sidebar-sections-service";
import { channelText } from "../channels/channel-icon";
import {
  dmNamedParticipants,
  sortParticipantNames,
} from "../identity-names/participant-order";
import { useIdentityNames } from "../identity-names/react";
import type { NavigationScope, OpenTarget } from "../navigation/targets";
import { selectProfiles } from "../relay/profile-selection";
import {
  useChannelRoster,
  useProfileGeneration,
  useRelayConnection,
} from "../relay/react";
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
  const rows = entries.slice(0, DRAFT_LIMIT).map((entry) => {
    const channel = byId.get(entry.channelId);
    const members =
      entry.recipients ??
      (channel?.channelType === "dm"
        ? (channel.participants ??
          channel.members?.filter((id) => id !== scope.viewer))
        : undefined);
    return { entry, channel, members };
  });
  const keys = [...new Set(rows.flatMap(({ members }) => members ?? []))]
    .sort()
    .join(":");
  const ids = useMemo(() => (keys ? keys.split(":") : []), [keys]);
  const queries = session.profiles;
  const selection = useMemo(() => selectProfiles(queries, ids), [queries, ids]);
  const profiles = useSyncExternalStore(
    selection.subscribe,
    selection.snapshot,
    selection.snapshot,
  );
  const generation = useProfileGeneration(queries);
  useEffect(() => {
    // Refetch these names when Buzz purges the profile directory.
    void generation;
    const loaded = queries.snapshot();
    const missing = ids.filter((id) => !loaded.has(id));
    if (missing.length)
      void queries.ensure(missing, "background").catch(() => {});
  }, [queries, ids, generation]);
  const resolveName = useIdentityNames(session.names);
  return (
    <>
      {rows.map(({ entry, channel, members }) => {
        const { recipients, channelId, threadRootId, subthreadId } = entry;
        const label = entry.placeholder
          ? entry.text
          : preview(entry.text, "Draft");
        const icon = <FileTextIcon size={16} />;
        let trailing = channel && channelText(channel);
        if (members) {
          const names = dmNamedParticipants(members, profiles).map((id) =>
            resolveName(
              id,
              profiles.get(id)?.name || "Unknown person",
              members,
            ),
          );
          trailing = sortParticipantNames(names).join(", ") || "Notes to self";
        }
        // A new-message target issues a fresh recipient intent on each click.
        if (recipients)
          return (
            <NavigationItem
              key={entry.id}
              label={label}
              icon={icon}
              trailing={trailing}
              onClick={() => open(newMessageTarget(scope, recipients))}
            />
          );
        return (
          <Row
            key={entry.id}
            label={label}
            icon={icon}
            trailing={trailing}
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
