import { eventDto } from "./events";
import {
  EMPTY_FOLLOW_SYNC,
  FOLLOW_SLOTS,
  parseFollowPayload,
  plaintext,
  type FollowEdit,
  type FollowEntry,
  type FollowHead,
  type FollowPacket,
  type FollowPayload,
  type FollowSyncState,
} from "./follow-sync";
import { followCoordinate } from "./read-state-host";
import { record, slotId, uint32 } from "./read-state-model";

/** Follow sync state kept in the read-state journal, saved in the same
 * transactions as read state (rules §2). `slots` are the thread-follows
 * slots this installation owns, in placement order. */
export type StoredFollows = Readonly<{
  state: FollowSyncState;
  slots: readonly string[];
  /** The device-local choices were imported (at=0) after a complete merge. */
  imported?: true;
  /** Newest head of every coordinate we don't own, so peer choices still
   * display offline (by coordinate). */
  peers?: Readonly<Record<string, FollowHead>>;
}>;
const PEER = /^thread-follows:[0-9a-f]{32}$/;
export const EMPTY_STORED: StoredFollows = {
  state: EMPTY_FOLLOW_SYNC,
  slots: [],
};

const version = (raw: unknown) =>
  record(raw) &&
  typeof raw.id === "string" &&
  /^[0-9a-f]{64}$/.test(raw.id) &&
  uint32(raw.created_at);
const parsePayload = (raw: unknown): FollowPayload => {
  if (!record(raw) || typeof raw.clientId !== "string" || !record(raw.threads))
    throw new Error("Invalid saved follow choices");
  return parseFollowPayload(wire(raw as FollowPayload));
};
/** Storage is untrusted: corrupt follow state is an error, never dropped work. */
export function parseStoredFollows(
  raw: unknown,
  viewer: string,
): StoredFollows {
  const fail = () => {
    throw new Error("Invalid saved follow choices");
  };
  if (!record(raw) || !record(raw.state) || !Array.isArray(raw.slots)) fail();
  const r = raw as Record<string, unknown> & { state: Record<string, unknown> };
  const slots = r.slots as unknown[];
  if (
    !slots.every(slotId) ||
    new Set(slots).size !== slots.length ||
    slots.length > FOLLOW_SLOTS
  )
    fail();
  const { heads, edits, packets, reserved, observed } = r.state;
  if (
    !record(heads) ||
    !record(edits) ||
    !record(packets) ||
    !uint32(reserved) ||
    !uint32(observed)
  )
    fail();
  const owned = (slot: unknown) =>
    typeof slot === "string" && slots.includes(slot);
  const state: FollowSyncState = {
    heads: Object.fromEntries(
      Object.entries(heads as Record<string, unknown>).map(([slot, head]) => {
        if (!owned(slot) || !version(head)) fail();
        const h = head as FollowHead;
        return [
          slot,
          {
            id: h.id,
            created_at: h.created_at,
            payload:
              h.payload === undefined ? undefined : parsePayload(h.payload),
          },
        ];
      }),
    ),
    edits: Object.fromEntries(
      Object.entries(edits as Record<string, unknown>).map(([key, edit]) => {
        if (
          !record(edit) ||
          !owned(edit.slot) ||
          !uint32(edit.r) ||
          !["explicit", "legacy-import"].includes(edit.origin as string) ||
          !(edit.basis === "empty" || version(edit.basis))
        )
          fail();
        const e = edit as unknown as FollowEdit;
        const entry = parseFollowPayload({
          v: 1,
          // Validates the entry only; any valid client id will do.
          client_id: "journal",
          threads: { [key]: wireEntry(e.entry) },
        }).threads[key];
        return [key, { ...e, entry: entry as FollowEntry }];
      }),
    ),
    packets: Object.fromEntries(
      Object.entries(packets as Record<string, unknown>).map(([id, packet]) => {
        if (
          !record(packet) ||
          packet.id !== id ||
          !version(packet) ||
          !owned(packet.slot) ||
          !record(packet.captured) ||
          !Object.values(packet.captured).every(uint32)
        )
          fail();
        const p = packet as unknown as FollowPacket;
        if (p.event !== undefined) {
          const event = eventDto(p.event);
          if (
            event.id !== id ||
            event.pubkey !== viewer ||
            followCoordinate(event) !== `thread-follows:${p.slot}`
          )
            fail();
        }
        return [id, { ...p, payload: parsePayload(p.payload) }];
      }),
    ),
    reserved: reserved as number,
    observed: observed as number,
  };
  if (r.peers !== undefined && !record(r.peers)) fail();
  const peers = Object.fromEntries(
    Object.entries((r.peers ?? {}) as Record<string, unknown>).map(
      ([coordinate, head]) => {
        if (!PEER.test(coordinate) || !version(head)) fail();
        const h = head as FollowHead;
        return [
          coordinate,
          {
            id: h.id,
            created_at: h.created_at,
            payload:
              h.payload === undefined ? undefined : parsePayload(h.payload),
          },
        ];
      },
    ),
  );
  return {
    state,
    slots: [...(slots as string[])],
    ...(r.imported === true ? { imported: true as const } : {}),
    ...(Object.keys(peers).length ? { peers } : {}),
  };
}
function wireEntry(entry: unknown) {
  if (!record(entry)) return entry;
  const { extra, ...rest } = entry as FollowEntry;
  return { ...extra, ...rest };
}
/** The wire object for a payload, unknown fields included. */
export const wire = (payload: FollowPayload): unknown =>
  JSON.parse(plaintext(payload));
