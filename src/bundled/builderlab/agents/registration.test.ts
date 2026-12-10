import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  clearRegistration,
  pendingFirstAgent,
  registrationIntent,
} from "./registration";

const ordinarySlot = (name: string) =>
  `buzz.builderlab.registration.v1:${JSON.stringify([target, "account", name])}`;
const saved = (key: string) => JSON.parse(localStorage.getItem(key) ?? "null");
const community = { community: "wss://a.example" };

const target = "https://builderlab.example/api/goose";

beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
    get length() {
      return values.size;
    },
    key: (index: number) => [...values.keys()][index] ?? null,
  });
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-06T00:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
it("isolates server and name and stores only the creation intent", () => {
  const a = registrationIntent(target, "account-a", "Helper");
  expect(
    registrationIntent("https://other.example/api/goose", "account-a", "Helper")
      .key,
  ).not.toBe(a.key);
  expect(registrationIntent(target, "account-a", "Another").key).not.toBe(
    a.key,
  );
  expect(
    Object.keys(JSON.parse(localStorage.getItem(a.storageKey) ?? "{}")),
  ).toEqual(["key", "createdAt"]);
});
it("keeps first-agent requests apart by community and from an ordinary one, leaving the ordinary key as saved", () => {
  localStorage.setItem(
    `buzz.builderlab.registration.v1:${JSON.stringify([target, "account", "My agent"])}`,
    JSON.stringify({
      key: "6f1c2a4e-1b2d-4c3e-8f40-0123456789ab",
      createdAt: Date.now(),
    }),
  );
  const ordinary = registrationIntent(target, "account", "My agent");
  const inA = registrationIntent(target, "account", "My agent", undefined, {
    community: "wss://a.example",
  });
  const inB = registrationIntent(target, "account", "My agent", undefined, {
    community: "wss://b.example",
  });
  expect(ordinary.key).toBe("6f1c2a4e-1b2d-4c3e-8f40-0123456789ab");
  expect(new Set([ordinary.key, inA.key, inB.key]).size).toBe(3);
  expect(
    registrationIntent(target, "account", "My agent", undefined, {
      community: "wss://a.example",
    }).key,
  ).toBe(inA.key);
});

it("rejects an expired key instead of silently generating another", () => {
  registrationIntent(target, "account", "Helper");
  vi.advanceTimersByTime(7 * 24 * 60 * 60 * 1000);
  expect(() => registrationIntent(target, "account", "Helper")).toThrow(
    "cannot be retried safely",
  );
});
it("refuses corrupt pending records and preserves a newer intent when clearing", () => {
  const a = registrationIntent(target, "account", "Helper");
  const b = crypto.randomUUID();
  localStorage.setItem(
    a.storageKey,
    JSON.stringify({ key: b, createdAt: Date.now() }),
  );
  clearRegistration(a);
  expect(registrationIntent(target, "account", "Helper").key).toBe(b);
  localStorage.setItem(a.storageKey, "{");
  expect(() => registrationIntent(target, "account", "Helper")).toThrow(
    "Could not read",
  );
});
it("replays the picture a pending creation was first made with", () => {
  const a = registrationIntent(target, "account", "Helper", "https://a.png");
  expect(a.picture).toBe("https://a.png");
  const replay = registrationIntent(
    target,
    "account",
    "Helper",
    "https://b.png",
  );
  expect(replay).toEqual(a);
  expect(
    registrationIntent(target, "account", "Plain").picture,
  ).toBeUndefined();
});
it("also saves a first agent's request where an ordinary one for the name is read, but never over one pending", () => {
  const first = registrationIntent(
    target,
    "account",
    "Helper",
    "https://a.png",
    community,
  );
  expect(saved(ordinarySlot("Helper"))).toEqual({
    key: first.key,
    createdAt: first.createdAt,
    picture: "https://a.png",
  });
  expect(saved(ordinarySlot("Helper")).key).toBe(first.key);

  const ordinary = registrationIntent(target, "account", "Kept");
  registrationIntent(target, "account", "Kept", undefined, community);
  expect(saved(ordinarySlot("Kept")).key).toBe(ordinary.key);

  localStorage.setItem(ordinarySlot("Stale"), "{");
  const replaced = registrationIntent(
    target,
    "account",
    "Stale",
    undefined,
    community,
  );
  expect(saved(ordinarySlot("Stale")).key).toBe(replaced.key);
});
it("clears a first agent's request from the ordinary slot only while it holds its key", () => {
  const mirrored = registrationIntent(
    target,
    "account",
    "Helper",
    undefined,
    community,
  );
  expect(saved(ordinarySlot("Helper")).key).toBe(mirrored.key);
  clearRegistration(mirrored);
  expect(localStorage.getItem(ordinarySlot("Helper"))).toBeNull();

  const first = registrationIntent(
    target,
    "account",
    "Helper",
    undefined,
    community,
  );
  const other = {
    key: "6f1c2a4e-1b2d-4c3e-8f40-0123456789ab",
    createdAt: Date.now(),
  };
  localStorage.setItem(ordinarySlot("Helper"), JSON.stringify(other));
  clearRegistration(first);
  expect(localStorage.getItem(first.storageKey)).toBeNull();
  expect(saved(ordinarySlot("Helper"))).toEqual(other);
});

const stableCompletes = (name: string) => {
  const ordinary = registrationIntent(target, "account", name);
  localStorage.removeItem(ordinary.storageKey);
};
it("recovers a first agent's request only for the community that made it", () => {
  registrationIntent(target, "account", "Helper", undefined, community);
  expect(
    pendingFirstAgent(target, "account", "Helper", community.community),
  ).toEqual(community);
  expect(
    pendingFirstAgent(target, "account", "Helper", "wss://b.example"),
  ).toBeUndefined();
});
it("retires a first agent's request that the Stable build took to completion through its copy, and keeps one it did not", () => {
  const finished = registrationIntent(
    target,
    "account",
    "Helper",
    undefined,
    community,
  );
  const kept = registrationIntent(
    target,
    "account",
    "Other",
    undefined,
    community,
  );
  stableCompletes("Helper");
  expect(
    pendingFirstAgent(target, "account", "Helper", community.community),
  ).toBeUndefined();
  expect(localStorage.getItem(finished.storageKey)).toBeNull();
  expect(registrationIntent(target, "account", "Helper").key).not.toBe(
    finished.key,
  );
  expect(
    pendingFirstAgent(target, "account", "Other", community.community),
  ).toEqual(community);
  expect(localStorage.getItem(kept.storageKey)).not.toBeNull();
});
