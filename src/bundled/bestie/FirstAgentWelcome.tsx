import {
  useEffect,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useAgentPortraitSource } from "../agents/AgentCard";
import messageStyles from "../../features/messages/Messages.module.css";
import { RobotIcon } from "../../shared/design-system/icons";
import { Avatar } from "../../shared/design-system/ui/Avatar";
import { Button } from "../../shared/design-system/ui/Button";
import {
  MESSAGE_AVATAR,
  useMessageAvatarSize,
} from "../../shared/theme/message-density";
import {
  readView,
  replaceView,
  subscribeView,
  viewRevision,
  writeView,
} from "../../shared/view-state";
import type { ChannelMessage } from "../../features/relay/contracts";
import styles from "./PinnedBestie.module.css";

const key = (agent: string) => `bestie-first-agent.v1:${agent}`;

/** Capture creation provenance before the saved choice can unmount its chooser.
 * Optional local decoration: storage failure must not block agent creation. */
export function rememberFirstAgent(scope: string, agent: string) {
  writeView(scope, key(agent), { channel: null });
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

const helloKey = (channel: string) => `bestie-say-hi.v1:${channel}`;
const unsavedHellos = new Map<string, string>();

/** Say hi in `channel`'s DM while it is verified `empty`. The hello's event id
 * is kept on this device, so a remount, reconnect or restart whose outbox
 * hasn't loaded yet doesn't offer it again. It is offered again only after the
 * relay showed that hello and the DM is then verified empty, as after its
 * deletion. */
export function useSayHi(
  scope: string,
  channel: string,
  rows: readonly Pick<ChannelMessage, "id" | "delivery">[],
  empty: boolean,
  send: () => string,
) {
  const key = helloKey(channel);
  const memory = JSON.stringify([scope, channel]);
  const revision = useSyncExternalStore(
    (listener) => subscribeView(scope, listener, key),
    () => viewRevision(scope, key),
  );
  const [, changed] = useReducer((value: number) => value + 1, 0);
  const current = (): string | null =>
    readView<string | null>(scope, key, null) ??
    unsavedHellos.get(memory) ??
    null;
  const hello = current();
  const shown = rows.some(
    (row) =>
      row.id === hello &&
      (row.delivery === undefined || row.delivery === "seen"),
  );
  const seen = useRef(false);
  useEffect(() => {
    if (shown) seen.current = true;
    else if (empty && seen.current) {
      seen.current = false;
      unsavedHellos.delete(memory);
      replaceView(scope, key, revision, null);
      changed();
    }
  }, [shown, empty, scope, key, memory, revision]);
  if (!empty || hello) return undefined;
  return () => {
    if (current()) return;
    const id = send();
    if (!writeView(scope, key, id)) unsavedHellos.set(memory, id);
    changed();
  };
}

/** Local app content using incoming-message presentation, never a relay row. */
export function FirstAgentWelcome({
  name,
  picture,
  community,
  sayHi,
}: {
  name: string;
  picture?: string | undefined;
  community?: string | undefined;
  /** Sends the owner's first message, as `useSayHi` offers it. The outbox
   * owns delivery retries once it accepts the message. */
  sayHi?: (() => unknown) | undefined;
}) {
  const [failed, setFailed] = useState(false);
  const greet = () => {
    setFailed(false);
    try {
      sayHi?.();
    } catch {
      setFailed(true);
    }
  };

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
            {sayHi && (
              <div className={styles.welcomeActions}>
                <Button variant="prominent" size="sm" onClick={greet}>
                  Say hi
                </Button>
                {failed && <span role="alert">Couldn’t send. Try again.</span>}
              </div>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
