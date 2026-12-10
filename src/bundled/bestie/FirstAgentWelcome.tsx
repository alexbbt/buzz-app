import { useEffect, useSyncExternalStore } from "react";
import { useAgentPortraitSource } from "../agents/AgentCard";
import messageStyles from "../../features/messages/Messages.module.css";
import { RobotIcon } from "../../shared/design-system/icons";
import { Avatar } from "../../shared/design-system/ui/Avatar";
import {
  MESSAGE_AVATAR,
  useMessageAvatarSize,
} from "../../shared/theme/message-density";
import {
  clearView,
  readView,
  replaceView,
  subscribeView,
  viewRevision,
  writeView,
} from "../../shared/view-state";
import styles from "./PinnedBestie.module.css";

const key = (agent: string) => `bestie-first-agent.v1:${agent}`;
// Builds before provider welcomes kept only the receipt above, for a first
// agent of any harness, so only this marks one its provider may greet.
const greetingKey = (agent: string) => `bestie-provider-welcome.v1:${agent}`;
const keptKey = (agent: string) => `bestie-welcome-kept.v1:${agent}`;
const startKey = (agent: string) => `bestie-welcome-start.v1:${agent}`;
const probeKey = (agent: string) => `bestie-welcome-probe.v1:${agent}`;

/** Capture creation provenance before the saved choice can unmount its chooser.
 * Optional local decoration: storage failure must not block agent creation. */
export function rememberFirstAgent(scope: string, agent: string) {
  writeView(scope, key(agent), { channel: null });
  writeView(scope, greetingKey(agent), true);
}

/** Drops `agent`'s first-agent provenance once another agent is the owner's
 * first agent, so it stays an ordinary agent that nothing greets. */
export function forgetFirstAgent(scope: string, agent: string) {
  releaseBestie(scope, agent);
  clearView(scope, key(agent), greetingKey(agent));
}

const kept = new Set<string>();
const keptId = (scope: string, agent: string) => JSON.stringify([scope, agent]);

/** Records that the owner chose or removed a Bestie while `agent`'s welcome
 * was pending: no provider answer replaces that choice automatically, in any
 * DM the welcome runs in and on any later visit, until that welcome settles.
 * It is held in memory too, so a write that fails still protects the choice
 * while Buzz runs. Whether it was saved is returned. Stable never reads this
 * key. */
export function keepBestie(scope: string, agent: string, channel: string) {
  kept.add(keptId(scope, agent));
  return writeView(scope, keptKey(agent), channel);
}

/** Whether a protection is held for `agent`. One that can't be read counts as
 * held, so no choice is ever taken for absent only because storage failed. */
export function bestieKept(scope: string, agent: string) {
  return (
    kept.has(keptId(scope, agent)) ||
    viewRevision(scope, keptKey(agent)) === undefined ||
    readView<unknown>(scope, keptKey(agent), null) !== null
  );
}

/** Whether a protection for `agent` could be saved now. Only what is saved
 * outlives a restart, so no choice can be ruled out while it can't be, and
 * nothing may replace the Bestie automatically then. It tries a key of its
 * own, so it can never touch a protection that is saved. */
export function canKeepBestie(scope: string, agent: string) {
  const saved = writeView(scope, probeKey(agent), true);
  clearView(scope, probeKey(agent));
  return saved;
}

/** Records the version of the account's saved Bestie record as `agent`
 * became the Bestie, which is when its welcome starts: what no choice is
 * known to have followed. Whether it was saved is returned. */
export function recordWelcomeStart(
  scope: string,
  agent: string,
  version: number,
) {
  return writeView(scope, startKey(agent), version);
}

/** The version recorded for `agent`'s welcome; undefined when none was, or it
 * can't be read, so a choice since then can't be ruled out. */
export function welcomeStart(scope: string, agent: string) {
  const start = readView<unknown>(scope, startKey(agent), null);
  return typeof start === "number" ? start : undefined;
}

/** Whether `agent` is one whose provider welcomes the owner. */
export function greetsFirstAgent(scope: string, agent: string) {
  return viewRevision(scope, greetingKey(agent)) === "true";
}

/** Ends the protection and start record of a welcome that has settled. */
export function releaseBestie(scope: string, agent: string) {
  kept.delete(keptId(scope, agent));
  clearView(scope, keptKey(agent), startKey(agent));
}

/** Whether this build's first-agent setup made `agent`, so its provider, when
 * it has one, greets it instead of the local welcome. */
export function useProviderGreets(scope: string, agent: string) {
  return useSyncExternalStore(
    (listener) => subscribeView(scope, listener, greetingKey(agent)),
    () => viewRevision(scope, greetingKey(agent)) === "true",
  );
}

export function useFirstAgentWelcome(
  scope: string,
  agent: string,
  channel: string,
) {
  const revision = useSyncExternalStore(
    (listener) => subscribeView(scope, listener, key(agent)),
    () => viewRevision(scope, key(agent)),
  );
  let savedChannel: string | null | undefined;
  try {
    const receipt: unknown = JSON.parse(revision ?? "null");
    if (receipt && typeof receipt === "object" && "channel" in receipt) {
      if (receipt.channel === null || typeof receipt.channel === "string")
        savedChannel = receipt.channel;
    }
  } catch {
    // A malformed or unavailable receipt supplies no first-creation evidence.
  }
  useEffect(() => {
    if (savedChannel === null)
      replaceView(scope, key(agent), revision, { channel });
  }, [scope, agent, channel, revision, savedChannel]);
  return savedChannel === channel;
}

/** Local app content using incoming-message presentation, never a relay row. */
export function FirstAgentWelcome({
  name,
  picture,
  community,
}: {
  name: string;
  picture?: string | undefined;
  community?: string | undefined;
}) {
  const { src } = useAgentPortraitSource({ name, picture }, community);
  const avatarSize = useMessageAvatarSize();
  return (
    <article
      className={`${messageStyles.message} ${styles.welcome}`}
      data-layout="timeline"
      aria-label="Welcome to Buzz"
    >
      <span className={messageStyles.messageGutter} />
      <div className={messageStyles.messageBody}>
        <div className={messageStyles.messageContent}>
          <div className={messageStyles.messageAvatar}>
            <Avatar
              src={src}
              alt={`${name} avatar`}
              fallback={name}
              shape="squircle"
              size={MESSAGE_AVATAR[avatarSize]}
            />
          </div>
          <div className={messageStyles.byline}>
            <strong className={messageStyles.author}>
              <RobotIcon
                aria-hidden="true"
                className={messageStyles.authorAgentIcon}
              />
              {name}
            </strong>
          </div>
          <div className={messageStyles.messageBubble}>
            <div className={messageStyles.text}>
              <h3>Welcome to Buzz!</h3>
              <p>
                Since I’m your first agent, you can find me at the top of the
                left sidebar. As you create more agents, you can change who
                shows up there by making a different one your Bestie.
              </p>
              <p>
                In addition to any instructions you’ve given me during setup, I
                can also answer questions about working in Buzz.
              </p>
              <p>Ask away, or tell me what you’d like to work on.</p>
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}
