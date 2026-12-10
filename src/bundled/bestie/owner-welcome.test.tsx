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
const readable = async () => relay.version || undefined;
let readVersion: () => Promise<number | undefined> = readable;

const account = {
  read: async () => relay.agent,
  write: async (agent: string | null, republish?: boolean) => {
    if (relay.agent === agent && !republish) return;
    relay.agent = agent;
    relay.version++;
  },
  version: () => readVersion(),
};

afterEach(() => {
  readVersion = readable;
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
  const choose = (agent: string, republish = false) =>
    act(() => solo.chooseDefaultAgent(session, scope, agent, { republish }));
  const start = () => act(() => welcome.startWelcome(session, scope, first));
  return { enqueue, run, choose, start, saved, chat };
}

const failWrites = (...parts: string[]) => {
  const set = Storage.prototype.setItem;
  return vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
    this: Storage,
    key,
    value,
  ) {
    if (parts.some((part) => key.includes(part))) throw new Error("full");
    return set.call(this, key, value);
  });
};
const failWelcomeWrites = () => failWrites("bestie-welcome-kept");

async function firstRun(
  choice: "during" | "after" | "same" | "never",
  failing = ["bestie-welcome-kept"],
) {
  relay = { agent: undefined, version: 0 };
  const p = await boot();
  const unsaved = failWrites(...failing);
  p.saved.rememberFirstAgent(scope, first);
  await p.choose(first);
  await p.start();
  let fail!: (reason: unknown) => void;
  p.enqueue.mockImplementation(
    () => new Promise((_, reject) => (fail = reject)),
  );
  const view = await p.run();
  await waitFor(() => expect(p.enqueue).toHaveBeenCalledOnce());
  const reselect = async () => {
    if (choice === "same") return p.choose(first, true);
    await p.choose(other, true);
    await p.choose(first, true);
  };
  if (choice === "during" || choice === "same") await reselect();
  await act(async () => fail(new Error("offline")));
  await act(async () => new Promise((r) => setTimeout(r, 20)));
  if (choice === "after") await reselect();
  view.unmount();
  unsaved.mockRestore();
  expect(relay.agent).toBe(first);
}

describe("a welcome recovered after a restart", () => {
  it("keeps the owner's explicit choice when its protection was never saved, and settles", async () => {
    await firstRun("during");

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
    await firstRun("during");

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

  it("keeps the owner's explicit choice when the welcome's start could not be saved and storage works again", async () => {
    await firstRun("during", ["bestie-welcome-start"]);

    const p = await boot();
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
  });

  it("keeps the owner's explicit choice when neither the welcome's start nor its protection could be saved and storage works again", async () => {
    await firstRun("during", ["bestie-welcome-"]);

    const p = await boot();
    p.enqueue.mockResolvedValue({
      agent: winner,
      channel: winnerDM,
      state: "sent",
    });
    await p.run();
    await act(async () => new Promise((r) => setTimeout(r, 50)));
    expect(p.enqueue).toHaveBeenCalledOnce();
    expect(relay.agent).toBe(first);
  });

  it("keeps a choice made after an earlier attempt failed, and settles", async () => {
    await firstRun("after");

    const p = await boot();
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
  });

  it("keeps an explicit choice of the agent that was already the Bestie", async () => {
    await firstRun("same");

    const p = await boot();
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
  });

  describe("with no start recorded", () => {
    const noStart = () => firstRun("never", ["bestie-welcome-"]);

    it("keeps the Bestie and settles when its own agent greets", async () => {
      await noStart();

      const p = await boot();
      p.enqueue.mockResolvedValue({
        agent: first,
        channel: firstDM,
        state: "sent",
      });
      await p.run();
      await waitFor(() =>
        expect(p.chat.welcomedChat(scope, first)).toBe(firstDM),
      );
      expect(relay.agent).toBe(first);
    });

    it("keeps the Bestie when the provider names another agent, which the owner can still choose", async () => {
      await noStart();

      const p = await boot();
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

      await p.choose(winner, true);
      expect(relay.agent).toBe(winner);
    });
  });

  it("keeps a choice made while the welcome's start was being read", async () => {
    relay = { agent: undefined, version: 0 };
    const p = await boot();
    p.saved.rememberFirstAgent(scope, first);
    await p.choose(first);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    readVersion = async () => {
      await gate;
      return relay.version;
    };
    const starting = p.start();
    await p.choose(first, true);
    release();
    await starting;
    readVersion = readable;
    let fail!: (reason: unknown) => void;
    p.enqueue.mockImplementation(
      () => new Promise((_, reject) => (fail = reject)),
    );
    const view = await p.run();
    await waitFor(() => expect(p.enqueue).toHaveBeenCalledOnce());
    await act(async () => fail(new Error("offline")));
    view.unmount();

    const restarted = await boot();
    restarted.enqueue.mockResolvedValue({
      agent: winner,
      channel: winnerDM,
      state: "sent",
    });
    await restarted.run();
    await waitFor(() =>
      expect(restarted.chat.welcomedChat(scope, winner)).toBe(winnerDM),
    );
    expect(relay.agent).toBe(first);
  });

  describe("when the account's current version is unknown", () => {
    it.each([
      ["can't be read", () => Promise.reject(new Error("offline"))],
      ["is missing", () => Promise.resolve(undefined)],
    ])(
      "keeps the Bestie, and adopts once it is known, when it %s",
      async (_, unknown) => {
        await firstRun("never");

        const p = await boot();
        readVersion = unknown;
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

        readVersion = readable;
        view.unmount();
        await p.run();
        await waitFor(() => expect(relay.agent).toBe(winner));
      },
    );
  });

  it("still adopts the provider's winner when no choice was made since it started", async () => {
    await firstRun("never");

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
