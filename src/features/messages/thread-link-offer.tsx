import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from "react";
import type { PageNavigation } from "../navigation/service";
import type { RelaySession } from "../relay/session";
import type { ThreadSnapshot } from "../relay/threads";
import {
  spendMessageLinkOffer,
  useMessageLinkOffer,
  useSpentMessageLinkOffer,
} from "./use-message-link-offer";

type ThreadView = ReturnType<RelaySession["thread"]>;

/** How long a held thread waits for pages before it is drawn anyway. */
const HOLD = 1000;

/** The root a thread reader has verified for the message it opened at: the
 * root itself, or the root of the reply it named. */
export function verifiedThreadRoot(
  { rootVerified, root, target, targetStatus }: ThreadSnapshot,
  messageId: string,
) {
  if (!rootVerified || !root || root.delivery || root.threadRootId)
    return undefined;
  if (root.id === messageId) return root.id;
  if (
    targetStatus === "ready" &&
    target?.id === messageId &&
    target.threadRootId === root.id &&
    !target.delivery
  )
    return root.id;
}

/** Whether the reader is still reading what could verify that root. */
export function checkingThreadRoot(
  snapshot: ThreadSnapshot,
  messageId: string,
) {
  return (
    (snapshot.status === "loading" && snapshot.targetStatus === "ready") ||
    ((snapshot.status === "loading" || !!snapshot.resumed) &&
      snapshot.root?.id === messageId)
  );
}

/** Reads a thread visit's root without drawing it and offers the visit to
 * pages, so a claimed thread opens straight to its page. Mount it only while
 * `holdsMessageLinkOffer` admits the visit, in place of the thread's sheet or
 * tab. Its root is read once the relay has confirmed the channel, as the
 * thread's own reader would. `onSettled` runs once no page took it, or after
 * a second, and the thread can be drawn; the offer is spent then, so the
 * reader drawn next reveals at once. */
export function ThreadLinkOffer({
  confirmed,
  navigation,
  onSettled,
  ...thread
}: {
  session: RelaySession;
  /** Whether the relay has confirmed the thread's channel. */
  confirmed: boolean;
  channelId: string;
  /** The message the visit opens at: the root or one of its replies. */
  messageId: string;
  threadRootId: string;
  navigation: PageNavigation;
  onSettled(): void;
}) {
  useEffect(() => {
    const timer = setTimeout(() => {
      spendMessageLinkOffer(navigation);
      onSettled();
    }, HOLD);
    return () => clearTimeout(timer);
  }, [navigation, onSettled]);
  // An offer spent elsewhere, as by Reply on the same thread, ends the hold.
  const spent = useSpentMessageLinkOffer(navigation);
  useEffect(() => {
    if (spent) onSettled();
  }, [spent, onSettled]);
  return confirmed && !spent ? (
    <ThreadRootRead {...thread} navigation={navigation} onSettled={onSettled} />
  ) : null;
}

function ThreadRootRead({
  session,
  channelId,
  messageId,
  threadRootId,
  navigation,
  onSettled,
}: Omit<Parameters<typeof ThreadLinkOffer>[0], "confirmed">) {
  const [view, setView] = useState<ThreadView>();
  // Allocated and disposed together, so a discarded render leaks no view. A
  // layout effect disposes before the thread's own reader allocates in the
  // commit that releases the hold: the reader resumes from what this read.
  useLayoutEffect(() => {
    let next: ThreadView;
    try {
      next = session.thread(channelId, messageId, {
        exact: messageId !== threadRootId,
        openedRoot: threadRootId,
        reading: true,
      });
    } catch {
      onSettled();
      return;
    }
    setView(next);
    void next.refresh();
    return () => {
      next.dispose();
      setView((shown) => (shown === next ? undefined : shown));
    };
  }, [session, channelId, messageId, threadRootId, onSettled]);
  return view ? (
    <ThreadRootOffer
      view={view}
      messageId={messageId}
      navigation={navigation}
      onSettled={onSettled}
    />
  ) : null;
}

function ThreadRootOffer({
  view,
  messageId,
  navigation,
  onSettled,
}: {
  view: ThreadView;
  messageId: string;
  navigation: PageNavigation;
  onSettled(): void;
}) {
  const snapshot = useSyncExternalStore(
    view.subscribe,
    view.snapshot,
    view.snapshot,
  );
  const verifiedRoot = useCallback(
    () => verifiedThreadRoot(view.snapshot(), messageId),
    [view, messageId],
  );
  // Nothing is drawn while the root is checked, so wait for the relay's
  // answer within the hold, not the reader's short wait for a cached root.
  const offering = useMessageLinkOffer(
    navigation,
    verifiedRoot,
    false,
    onSettled,
  );
  // A root that can't be verified, or a read that fails, has nothing to
  // offer: draw the thread, which explains it.
  const failed =
    !offering &&
    !checkingThreadRoot(snapshot, messageId) &&
    (snapshot.status === "error" ||
      snapshot.targetStatus === "unavailable" ||
      snapshot.targetStatus === "error" ||
      (snapshot.status === "ready" && !verifiedRoot()));
  useEffect(() => {
    if (failed) onSettled();
  }, [failed, onSettled]);
  return null;
}
