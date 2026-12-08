import { afterEach, expect, it, vi } from "vitest";
import type { ReadFilter, RelayEvent } from "./events";
import type { LiveCallbacks } from "./live";
import { readJournal, type ReadJournal } from "./read-state-storage";
import { createRelaySession } from "./session";
import {
  conversationRow,
  hex,
  memoryStorage,
  scriptedRelay,
  totals,
} from "./activity-relay-fixture";
import { keypair, metadata, roster } from "./testing";
// The real host codec with an ephemeral identity, as read-state.test.ts does.
import {
  decodeReadState,
  signReadState,
  // @ts-expect-error Node-only host module
} from "../../../browser-host/read-state.mjs";

/**
 * What NIP-RS costs a `/buzz/v1` session: read-state requests and decrypts at
 * start, before and after the one-time carryover, and on a reconnect. The
 * account has read state from several installs (Stable, mobile, other
 * desktops), each its own slot. Until the carryover every slot is decrypted
 * on each read; after it only this installation's own (publish-only).
 */

const owners: ReturnType<typeof createRelaySession>[] = [];
afterEach(() => {
  for (const owner of owners.splice(0)) owner.dispose();
});

const CHANNEL = "other";
const INSTALLS = 6;
const saved = (carried: boolean) => ({
  v: 1,
  marker: "100.5",
  rows: [conversationRow(CHANNEL, { unread: false, preview: hex("a") })],
  totals: totals({}),
  carried,
  mutesMoved: carried,
});
const page = () => ({
  rows: [],
  totals: totals({}),
  next: null,
  marker: "101.0",
});
const idle = async () => {
  for (let turn = 0; turn < 20; turn++)
    await new Promise((resolve) => setTimeout(resolve, 0));
};

function setup(carried: boolean) {
  const viewer = keypair();
  const relayKey = keypair();
  const relay = scriptedRelay();
  for (let read = 0; read < 10; read++) relay.read(page());
  const remote: RelayEvent[] = Array.from({ length: INSTALLS }, (_, at) =>
    signReadState(
      {
        slot: at.toString(16).padStart(2, "0").repeat(16),
        createdAt: 1_700_000_100 + at,
        blob: { v: 1, client_id: `install-${at}`, contexts: { [CHANNEL]: 50 } },
      },
      viewer.secret,
      1_700_000_100 + at,
    ),
  );
  const decode = vi.fn(async (events: readonly RelayEvent[]) =>
    decodeReadState(events, viewer.secret),
  );
  const ownReads = vi.fn(async (filters?: readonly ReadFilter[]) => {
    // A relay answers a coordinate read with those coordinates only.
    const named = filters?.flatMap((filter) => filter["#d"] ?? []);
    const d = (event: RelayEvent) => event.tags.find(([n]) => n === "d")?.[1];
    return named?.length
      ? remote.filter((event) => named.includes(d(event) ?? ""))
      : remote;
  });
  const query = vi.fn(async (filters: readonly ReadFilter[]) =>
    filters.some((filter) => filter.kinds?.includes(30078))
      ? ownReads(filters)
      : [],
  );
  const readStateSnapshot = vi.fn(async () => ownReads());
  let live: LiveCallbacks | undefined;
  let journal: ReadJournal | undefined;
  const owner = createRelaySession(
    {
      viewer: viewer.pubkey,
      relayAuthor: relayKey.pubkey,
      query,
      media: () => undefined,
      activityApi: relay.host,
      readState: {
        decode,
        // Thread follows: their own slot shape, read from the same snapshot.
        decodeFollows: async () => [],
        communityId: "test-community",
      },
      readStateSnapshot,
      subscribe(callbacks) {
        live = callbacks;
        return { update() {}, retry() {}, dispose() {} };
      },
    },
    {
      readStateFloor: () => 0,
      activityStorage: memoryStorage(saved(carried)),
      readStateStorage: {
        capture: async () => structuredClone(journal),
        async update(change) {
          journal = readJournal(change(journal), viewer.pubkey);
          return journal;
        },
        close() {},
      },
    },
  );
  owners.push(owner);
  live?.receive([
    roster(relayKey, CHANNEL, [viewer.pubkey], 10),
    metadata(relayKey, CHANNEL, CHANNEL, 10),
  ]);
  /** NIP-RS work since the last call: read-state reads and decrypts. */
  let last = { reads: 0, decrypts: 0 };
  const cost = () => {
    const now = {
      reads: ownReads.mock.calls.length,
      decrypts: decode.mock.calls.reduce(
        (sum, [events]) => sum + events.length,
        0,
      ),
    };
    const spent = {
      reads: now.reads - last.reads,
      decrypts: now.decrypts - last.decrypts,
    };
    last = now;
    return spent;
  };
  return {
    ...owner,
    cost,
    reconnect() {
      if (!live) throw new Error("No live connection");
      live.state({ status: "connected", routes: [] });
      live.state({ status: "retrying", routes: [] });
      live.state({ status: "connected", routes: [] });
      live.established();
    },
  };
}

/** Start the way the app does (the sidebar asks for unread), then reconnect. */
async function measure(carried: boolean) {
  const h = setup(carried);
  await h.session.unread.ensure();
  await idle();
  const start = h.cost();
  const sync = h.session.unread.sync();
  h.reconnect();
  await idle();
  const reconnect = h.cost();
  return { start, reconnect, sync };
}

it("reports what NIP-RS costs a /buzz/v1 session, before and after the carryover", async () => {
  const before = await measure(false);
  const after = await measure(true);
  console.info(
    `NIP-RS cost, ${INSTALLS} installs' slots on the account:\n` +
      `  not carried: start ${JSON.stringify(before.start)}, reconnect ${JSON.stringify(before.reconnect)}\n` +
      `  carried:     start ${JSON.stringify(after.start)}, reconnect ${JSON.stringify(after.reconnect)}`,
  );
  // Before the carryover, NIP-RS must load in full: the move reads it.
  expect(before.start.reads).toBe(1);
  expect(before.start.decrypts).toBe(INSTALLS);
  // The move finished at start, so even that session's reconnect is
  // publish-only. The snapshot is still read (thread follows and the shared
  // capacity check need it), but no other install is decrypted.
  expect(before.reconnect).toEqual({ reads: 1, decrypts: 0 });
  expect(after.start).toEqual({ reads: 1, decrypts: 0 });
  expect(after.reconnect).toEqual({ reads: 1, decrypts: 0 });
  // Its own state loads complete, so the notification gate and the "new"
  // divider open on it as before (both wait on this completeness).
  expect(after.sync).toMatchObject({
    status: "reconciled",
    completeness: "snapshot",
  });
});
