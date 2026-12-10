// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import {
  bestieKept,
  forgetFirstAgent,
  keepBestie,
  releaseBestie,
  rememberFirstAgent,
} from "./FirstAgentWelcome";

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

const scope = "community:viewer";
const agent = "b".repeat(64);
const dm = "11111111-1111-4111-8111-111111111111";

it("keeps the Bestie for the agent's unresolved welcome, whichever DM it runs in, until released", () => {
  expect(keepBestie(scope, agent, dm)).toBe(true);
  expect(bestieKept(scope, agent)).toBe(true);
  expect(bestieKept(scope, "c".repeat(64))).toBe(false);
  releaseBestie(scope, agent);
  expect(bestieKept(scope, agent)).toBe(false);
});

it("keeps it in memory when it can't be saved, and says so", () => {
  const set = Storage.prototype.setItem;
  const full = vi
    .spyOn(Storage.prototype, "setItem")
    .mockImplementation(function (this: Storage, key, value) {
      if (key.includes("bestie-welcome-kept")) throw new Error("full");
      return set.call(this, key, value);
    });
  expect(keepBestie(scope, agent, dm)).toBe(false);
  expect(bestieKept(scope, agent)).toBe(true);
  full.mockRestore();
  releaseBestie(scope, agent);
  expect(bestieKept(scope, agent)).toBe(false);
});

it("ends with the agent's first-agent provenance, and with nothing else", () => {
  rememberFirstAgent(scope, agent);
  keepBestie(scope, agent, dm);
  keepBestie(scope, "c".repeat(64), dm);
  forgetFirstAgent(scope, agent);
  expect(bestieKept(scope, agent)).toBe(false);
  expect(bestieKept(scope, "c".repeat(64))).toBe(true);
});

const freshProcess = () => {
  vi.resetModules();
  return import("./FirstAgentWelcome");
};

const unreadableAndUnwritable = () => {
  const get = Storage.prototype.getItem;
  const set = Storage.prototype.setItem;
  const reads = vi
    .spyOn(Storage.prototype, "getItem")
    .mockImplementation(function (this: Storage, key) {
      if (key.includes("bestie-welcome-kept")) throw new Error("unreadable");
      return get.call(this, key);
    });
  const writes = vi
    .spyOn(Storage.prototype, "setItem")
    .mockImplementation(function (this: Storage, key, value) {
      if (key.includes("bestie-welcome-")) throw new Error("full");
      return set.call(this, key, value);
    });
  return () => {
    reads.mockRestore();
    writes.mockRestore();
  };
};

it("keeps a saved protection when it can't be read now and a check that it could be saved fails", async () => {
  expect(keepBestie(scope, agent, dm)).toBe(true);
  const restore = unreadableAndUnwritable();
  const process = await freshProcess();
  expect(process.canKeepBestie(scope, agent)).toBe(false);
  restore();
  const restarted = await freshProcess();
  expect(restarted.bestieKept(scope, agent)).toBe(true);
});

it("takes a protection it can't read for kept", async () => {
  expect(keepBestie(scope, agent, dm)).toBe(true);
  const restore = unreadableAndUnwritable();
  const process = await freshProcess();
  expect(process.bestieKept(scope, agent)).toBe(true);
  restore();
});
