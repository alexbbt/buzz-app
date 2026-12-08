/**
 * The one-time move from NIP-RS to the relay's read state, per
 * `docs/buzz-v1-activity.md` "Moving over from NIP-RS" in block/buzz: mutes
 * first (one `set_state` each), then one `carry_unread` for every channel and
 * listed thread NIP-RS shows as unread. Every other intent waits in the store
 * until both have a known outcome for every scope.
 */

import type { ActivityTarget, IntentOutcome, ReadIntent } from "./activity-api";
import type { ActivityState, ActivityStore } from "./activity-store";
import {
  effectiveFrontier,
  overrideActive,
  ownValue,
  type ReadState,
} from "./read-state-model";
import type { ReadSyncSnapshot } from "./read-state";
import { rowUnread, type UnreadCapability } from "./unread";

/** Each request is retried this many times before the move waits for the
 * next trigger (a `since` read) to try again. */
const ATTEMPTS = 3;

export type CarryoverSource = Readonly<{
  /** The NIP-RS capability itself, never the relay overlay. */
  base: UnreadCapability;
  /** NIP-RS read positions and channel unread overrides as loaded. */
  readState(): ReadState;
  /** Channels the viewer is a member of and the sidebar lists. */
  channels(): readonly Readonly<{ id: string; dm: boolean }>[];
  /** Channels muted in synced sidebar preferences; undefined until known. */
  muted(): ReadonlySet<string> | undefined;
}>;

/** NIP-RS has loaded and decrypted its state, or confirmed it has none. A
 * failed or timed-out fetch is not "none": keep holding. */
export function nipRsSettled(sync: ReadSyncSnapshot) {
  if (sync.capability === "unsupported") return true;
  // `local` after a fetch has enumerated it: an account with no history.
  if (sync.status === "local") return sync.completeness !== "unknown";
  return ["pending", "accepted", "reconciled"].includes(sync.status);
}

/** Whether NIP-RS stores anything for this channel. A channel with no stored
 * state counts as unread under NIP-RS, which must never be carried. */
function channelStored(state: ReadState, channelId: string) {
  const frontier = ownValue(state.frontiers, channelId);
  return (
    frontier !== undefined ||
    overrideActive(ownValue(state.overrides, channelId), frontier)
  );
}

/** The `carry_unread` intents for what NIP-RS shows as unread now: listed
 * channels, and listed threads, that have stored state and a relay row. */
export function carryIntents(
  source: CarryoverSource,
  store: ActivityStore,
): ReadIntent[] {
  const state = source.readState();
  const muted = source.muted() ?? new Set<string>();
  const rows = store.snapshot().rows;
  const listed = (id: string) =>
    ["channel", "dm", "solo"].some((name) => rows.has(`${name}:${id}`));
  return source.channels().flatMap(({ id: channelId, dm }) => {
    if (!listed(channelId)) return [];
    const snapshot = source.base.snapshot({ kind: "channel", channelId });
    const carried =
      channelStored(state, channelId) &&
      rowUnread(snapshot, dm, muted.has(channelId));
    return [
      ...(carried ? [carryUnread({ channelId })] : []),
      ...threadCarries(source.base, state, rows, channelId),
    ];
  });
}

const carryUnread = (target: ActivityTarget): ReadIntent => ({
  type: "carry_unread",
  target,
});

/** A channel's listed threads with unread replies and stored state. */
function threadCarries(
  base: UnreadCapability,
  state: ReadState,
  rows: ActivityState["rows"],
  channelId: string,
) {
  return (base.activity(channelId).items ?? [])
    .filter(
      (item) =>
        item.unreadCount > 0 &&
        rows.has(`thread:${item.rootId}`) &&
        effectiveFrontier(state, `thread:${item.rootId}`, channelId) !==
          undefined,
    )
    .map((item) => carryUnread({ channelId, rootId: item.rootId }));
}

/** `set_state muted` for each conversation muted in preferences that the
 * relay lists and does not yet show muted. */
export function muteIntents(
  muted: ReadonlySet<string>,
  store: ActivityStore,
): ReadIntent[] {
  return [...store.snapshot().rows.values()]
    .filter(
      (row) => row.kind !== "thread" && muted.has(row.channelId) && !row.muted,
    )
    .map((row) => ({
      type: "set_state",
      target: { channelId: row.channelId },
      state: "muted",
    }));
}

/** Sends `intents`, re-sending only those whose outcome is unknown, until
 * every outcome is known or the attempts run out. True when all are known. */
async function settle(store: ActivityStore, intents: readonly ReadIntent[]) {
  let left = intents;
  for (let attempt = 0; attempt < ATTEMPTS && left.length; attempt++) {
    const outcomes: readonly IntentOutcome[] = await store.carry(left);
    left = left.filter((_, index) => outcomes[index] === "unknown");
  }
  return !left.length;
}

/** The sidebar mutes, once the move can run: the relay list has loaded,
 * NIP-RS has settled and the mutes are known. Undefined until then. */
function readyMutes(source: CarryoverSource, store: ActivityStore) {
  if (store.snapshot().status !== "ready") return;
  if (!nipRsSettled(source.base.sync())) return;
  return source.muted();
}

/** The first wait after a move whose outcomes stayed unknown, doubling up
 * to `CARRY_BACKOFF_MAX_MS`, so a relay that keeps failing writes is not
 * asked again on every read. */
const CARRY_BACKOFF_MS = 2000;
const CARRY_BACKOFF_MAX_MS = 5 * 60_000;

/** True when every mute and carry outcome is known and both are settled. */
async function move(source: CarryoverSource, store: ActivityStore) {
  await source.base.ensure().catch(() => {});
  const muted = readyMutes(source, store);
  if (!muted) return true;
  if (!store.snapshot().mutesMoved) {
    if (!(await settle(store, muteIntents(muted, store)))) return false;
    store.settleMutes();
  }
  if (!(await settle(store, carryIntents(source, store)))) return false;
  store.settleCarryover();
  return true;
}

/** Runs the move once it can: the relay list has loaded, NIP-RS has
 * settled, sidebar mutes are known, and the NIP-RS repair has sampled what
 * it shows. Safe to call again on every trigger; it does nothing once done,
 * one run at a time, and waits out a backoff after a run that failed. */
export function createCarryover(
  source: CarryoverSource,
  store: ActivityStore,
  random: () => number = Math.random,
) {
  let running: Promise<void> | undefined;
  let failures = 0;
  let waiting: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  const backoff = () =>
    Math.min(CARRY_BACKOFF_MAX_MS, CARRY_BACKOFF_MS * 2 ** failures++) *
    (0.5 + random() / 2);
  async function attempt() {
    if (store.snapshot().carried || !readyMutes(source, store)) return;
    if ((await move(source, store)) || closed) return;
    waiting = setTimeout(() => {
      waiting = undefined;
      void carryover.run();
    }, backoff());
  }
  const carryover = {
    run() {
      if (closed || waiting) return Promise.resolve();
      running ??= attempt().finally(() => (running = undefined));
      return running;
    },
    dispose() {
      closed = true;
      clearTimeout(waiting);
    },
  };
  return carryover;
}

/** After mutes have moved, a mute or unmute in sidebar preferences is sent
 * as `set_state` too. The preference is still written, so the NIP-RS path
 * keeps working; the relay never writes back to it here. */
export function followMutes(
  store: ActivityStore,
  muted: () => ReadonlySet<string> | undefined,
) {
  let last = muted();
  return () => {
    const next = muted();
    if (!next) return;
    const previous = last;
    // Until the move is done, changes stay against the set it started from,
    // so one made while it runs is sent once it has.
    if (previous && !store.snapshot().mutesMoved) return;
    last = next;
    if (!previous) return;
    const changes = muteChanges(previous, next);
    if (changes.length) void store.carry(changes).catch(() => {});
  };
}

/** `set_state` for each channel muted or unmuted between two sets. */
function muteChanges(
  previous: ReadonlySet<string>,
  next: ReadonlySet<string>,
): ReadIntent[] {
  const state = (channelId: string, value: "muted" | "default") => ({
    type: "set_state" as const,
    target: { channelId },
    state: value,
  });
  return [
    ...[...next]
      .filter((id) => !previous.has(id))
      .map((id) => state(id, "muted")),
    ...[...previous]
      .filter((id) => !next.has(id))
      .map((id) => state(id, "default")),
  ];
}
