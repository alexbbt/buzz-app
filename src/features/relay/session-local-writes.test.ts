import { afterEach, expect, it } from "vitest";
import { createRelaySession } from "./session";
import type { LiveCallbacks } from "./live";
import type { OutgoingEvent } from "./outbox";
import {
  completeHeads,
  flush,
  keypair,
  message,
  roster,
  scriptedTransport,
  signed,
} from "./testing";

const owners: ReturnType<typeof createRelaySession>[] = [];
afterEach(() => {
  for (const owner of owners.splice(0)) owner.dispose();
});

/** A session whose saved outbox holds one reaction to a message it has not seen. */
async function setup(
  saved?: (
    reaction: ReturnType<typeof signed>,
    viewer: ReturnType<typeof keypair>,
  ) => OutgoingEvent[],
) {
  const viewer = keypair(),
    peer = keypair(),
    relay = keypair();
  const channel = "general";
  const target = message(peer, channel, "Hello", 1_700_000_100);
  const reaction = signed(viewer, {
    kind: 7,
    content: "👍",
    created_at: 1_700_000_200,
    tags: [
      ["e", target.id],
      ["h", channel],
    ],
  });
  const wire = scriptedTransport(viewer.pubkey, relay.pubkey);
  let live!: LiveCallbacks;
  const owner = createRelaySession(
    {
      ...wire.transport,
      writer: {
        sign: async (template) => signed(viewer, template),
        publish: async () => undefined as never,
      },
      subscribe(callbacks) {
        live = callbacks;
        return { update() {}, retry() {}, dispose() {} };
      },
    },
    {
      outboxStorage: {
        load: async () =>
          saved?.(reaction, viewer) ?? [
            { event: reaction, signed: reaction, delivery: "accepted" },
          ],
        save() {},
      },
    },
  );
  owners.push(owner);
  const { session } = owner;
  session.channels.ensure(channel);
  live.receive([roster(relay, channel, [viewer.pubkey, peer.pubkey], 1)]);
  await flush();
  await session.outbox?.ready();
  return {
    session,
    live,
    wire,
    relay,
    viewer,
    peer,
    channel,
    target,
    reaction,
  };
}

it("shows a saved reaction once its target arrives, and not before", async () => {
  const { session, live, relay, target, reaction, channel } = await setup();
  const observed = session.observe([
    { kinds: [7], "#h": [channel], limit: 20 },
  ]);

  // Without its target the reaction has no known channel to be shown in.
  expect(observed.snapshot().events).toEqual([]);

  live.receive([target]);
  await flush();
  expect(observed.snapshot().events).toMatchObject([{ id: reaction.id }]);

  // The viewer leaves the channel: nothing of it is shown any more.
  live.receive([roster(relay, channel, [], 2)]);
  expect(observed.snapshot().events).toEqual([]);
});

it("shows a saved reaction on a window the channel store loads, after an earlier read of the local writes", async () => {
  const { session, wire, relay, channel, target, reaction } = await setup();
  const observed = session.observe([
    { kinds: [7], "#h": [channel], limit: 20 },
  ]);
  // This reads the local writes while the reaction's target is unknown.
  expect(observed.snapshot().events).toEqual([]);

  // The store, not a session accept, brings the target in with the window.
  completeHeads(wire, relay, [target]);
  await flush();

  const row = session.channels
    .window(channel)
    .rows.find((item) => item.id === target.id);
  expect(
    row?.reactions.flatMap((item) => item.events.map((e) => e.id)),
  ).toEqual([reaction.id]);
  expect(observed.snapshot().events).toMatchObject([{ id: reaction.id }]);
});

it("counts a failed reaction deletion for its message as soon as the reaction loads", async () => {
  let deletion!: OutgoingEvent;
  const { session, live, target, reaction } = await setup((saved, viewer) => {
    const event = signed(viewer, {
      kind: 5,
      content: "",
      created_at: 1_700_000_300,
      tags: [["e", saved.id]],
    });
    deletion = { event, signed: event, delivery: "failed" };
    return [deletion];
  });
  const pending = () =>
    session.messages.unconfirmedReactions(
      session.outbox?.snapshot() ?? [],
      target.id,
    );
  // The deleted reaction is not loaded, so its message is unknown.
  expect(pending()).toEqual([]);

  // In the same task: no microtask runs between the load and the next read.
  live.receive([target, reaction]);
  expect(pending().map((item) => item.event.id)).toEqual([deletion.event.id]);
});
