// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { RelaySession } from "../../features/relay/session";
import type { OwnerWelcome } from "./owner-welcome";

const scope = "https://test.example:viewer";
const first = "b".repeat(64);
const winner = "c".repeat(64);
const other = "e".repeat(64);
const firstDM = "11111111-1111-4111-8111-111111111111";
const winnerDM = "22222222-2222-4222-8222-222222222222";

type Relay = { agent: string | null | undefined; version: number };
let relay: Relay;

const account = {
  read: async () => relay.agent,
  write: async (agent: string | null) => {
    if (relay.agent === agent) return;
    relay.agent = agent;
    relay.version++;
  },
  version: async () => relay.version || undefined,
};

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

/** A new process: every module starts again, and only storage and the
 * account's relay record remain. */
async function boot() {
  vi.resetModules();
  const [welcome, solo, saved, chat] = await Promise.all([
    import("./owner-welcome"),
    import("../../features/solo/default-agent"),
    import("./FirstAgentWelcome"),
    import("./chat"),
  ]);
  const session = {
    viewer: "viewer",
    mainAgent: account,
    agentChoices: {
      refresh: async () => {},
      snapshot: () => ({
        selectable: [first, winner, other].map((pubkey) => ({ pubkey })),
      }),
    },
    channels: { list: () => ({ channels: [] }) },
  } as unknown as RelaySession;
  const enqueue = vi.fn<OwnerWelcome["enqueue"]>();
  const run = async () => {
    const bestie = solo.savedAgentStore(session, scope);
    const stop = bestie.subscribe(() => {});
    await waitFor(() => expect(bestie.snapshot()).toBe(first));
    stop();
    return renderHook(() =>
      welcome.useOwnerWelcome({
        session,
        scope,
        community: "https://test.example",
        agent: first,
        channel: firstDM,
        welcome: { claim: vi.fn(), enqueue },
      }),
    );
  };
  const choose = (agent: string) =>
    act(() => solo.chooseDefaultAgent(session, scope, agent));
  return { enqueue, run, choose, saved, chat };
}

const failWelcomeWrites = () => {
  const set = Storage.prototype.setItem;
  return vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
    this: Storage,
    key,
    value,
  ) {
    if (key.includes("bestie-welcome-kept")) throw new Error("full");
    return set.call(this, key, value);
  });
};

async function firstRun(chooses: boolean) {
  relay = { agent: undefined, version: 0 };
  const p = await boot();
  p.saved.rememberFirstAgent(scope, first);
  await p.choose(first);
  p.enqueue.mockRejectedValue(new Error("offline"));
  const view = await p.run();
  await waitFor(() => expect(p.enqueue).toHaveBeenCalledOnce());
  if (chooses) {
    const full = failWelcomeWrites();
    await p.choose(other);
    await p.choose(first);
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    full.mockRestore();
  }
  view.unmount();
  expect(relay.agent).toBe(first);
}

describe("a welcome recovered after a restart", () => {
  it("keeps the owner's explicit choice when its protection was never saved, and settles", async () => {
    await firstRun(true);

    const p = await boot();
    expect(p.saved.bestieKept(scope, first)).toBe(false);
    p.enqueue.mockResolvedValue({
      agent: winner,
      channel: winnerDM,
      state: "sent",
    });
    await p.run();
    await waitFor(() =>
      expect(p.chat.welcomedChat(scope, winner)).toBe(winnerDM),
    );
    expect(relay.agent).toBe(first);
    expect(p.enqueue).toHaveBeenCalledOnce();
    expect(p.saved.bestieKept(scope, first)).toBe(false);
  });

  it("keeps it, and asks again, while its protection still can't be saved", async () => {
    await firstRun(true);

    const p = await boot();
    const full = failWelcomeWrites();
    p.enqueue.mockResolvedValue({
      agent: winner,
      channel: winnerDM,
      state: "sent",
    });
    const view = await p.run();
    await waitFor(() => expect(p.enqueue).toHaveBeenCalledOnce());
    await act(async () => new Promise((r) => setTimeout(r, 50)));
    expect(relay.agent).toBe(first);
    expect(p.chat.welcomedChat(scope, winner)).toBeUndefined();

    full.mockRestore();
    view.unmount();
    await p.run();
    await waitFor(() =>
      expect(p.chat.welcomedChat(scope, winner)).toBe(winnerDM),
    );
    expect(relay.agent).toBe(first);
  });

  it("still adopts the provider's winner when no choice was made since it started", async () => {
    await firstRun(false);

    const p = await boot();
    p.enqueue.mockResolvedValue({
      agent: winner,
      channel: winnerDM,
      state: "sent",
    });
    await p.run();
    await waitFor(() => expect(relay.agent).toBe(winner));
    expect(p.chat.welcomedChat(scope, winner)).toBe(winnerDM);
  });
});
