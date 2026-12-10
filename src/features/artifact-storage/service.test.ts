import { Context } from "@deepseek-ai/cordis";
import { expect, it, vi } from "vitest";
import { ArtifactStorageService } from "./service";

it("binds collection ownership to the calling plugin and fences scope changes", async () => {
  const root = new Context();
  let scope = { viewer: "viewer", selected: "https://relay.test" };
  const subscribers = new Set<() => void>();
  root.provide("communityReader", {
    snapshot: () => scope,
    subscribe: (listener: () => void) => {
      subscribers.add(listener);
      return () => {
        subscribers.delete(listener);
      };
    },
  });
  const service = new ArtifactStorageService(root);
  const plugin = root.extend({
    pluginOwner: { id: "test.plugin", revision: "one" },
  });
  const definition = {
    name: "tasks",
    type: "test.task",
    version: 1,
    project: () => [],
  };
  expect(() => root.artifactStorage.open(definition)).toThrow("needs a plugin");
  // Storage is the external boundary here; browser tests exercise its real transactions.
  const get = vi.fn(async () => undefined);
  const getMany = vi.fn(async () => [undefined]);
  const close = vi.fn();
  const scopeDescriptor = Object.freeze({
    viewer: "viewer",
    relay: "https://relay.test",
    partition: "https://relay.test:viewer",
  });
  const refreshError = vi.fn(async () => null);
  const pageMatching = vi.fn(async () => ({ entries: [] }));
  const stopChanges = vi.fn();
  const subscribeChanges = vi.fn(() => stopChanges);
  const collection = {
    get,
    getMany,
    close,
    refreshError,
    pageMatching,
    subscribeChanges,
    scope: scopeDescriptor,
  };
  const factory = vi.fn(() => collection);
  const stores = service as unknown as { stores: Map<string, unknown> };
  stores.stores.set(JSON.stringify(["viewer", "https://relay.test"]), {
    collection: factory,
    close: vi.fn(),
  });
  const listener = vi.fn();
  service.onOpen(listener);
  const effects = root.fiber.getEffects().length;
  for (let i = 0; i < 50; i++) {
    const temporary = plugin.artifactStorage.open(definition);
    expect(root.fiber.getEffects()).toHaveLength(effects + 1);
    temporary.close();
    expect(root.fiber.getEffects()).toHaveLength(effects);
  }
  listener.mockClear();
  const handle = plugin.artifactStorage.open(definition);
  expect(factory).toHaveBeenCalledWith("test.plugin", definition);
  expect(listener.mock.calls[0]?.[0]).toMatchObject({
    owner: "test.plugin",
    viewer: "viewer",
    relay: "https://relay.test",
    collection,
  });
  expect(handle).not.toHaveProperty("applyBatch");
  expect(handle.scope).toBe(scopeDescriptor);
  const changed = vi.fn();
  expect(handle.subscribeChanges?.(changed)).toBe(stopChanges);
  expect(subscribeChanges).toHaveBeenCalledWith(changed);
  expect(await handle.refreshError()).toBeNull();
  expect(refreshError).toHaveBeenCalledOnce();
  await handle.get("task");
  expect(get).toHaveBeenCalledWith("task");
  expect(await handle.getMany?.(["task"])).toEqual([undefined]);
  expect(getMany).toHaveBeenCalledWith(["task"]);
  const query = {
    index: "all",
    value: "",
    membership: { index: "search", value: "term" },
  };
  expect(await handle.pageMatching?.(query)).toEqual({ entries: [] });
  const inFlight = handle.pageMatching?.(query);
  const batchInFlight = handle.getMany?.(["task"]);
  scope = { viewer: "other", selected: "https://relay.test" };
  await expect(inFlight).rejects.toThrow("scope changed");
  await expect(batchInFlight).rejects.toThrow("scope changed");
  expect(() => handle.subscribeChanges?.(changed)).toThrow("scope changed");
  for (const listener of subscribers) listener();
  expect(listener.mock.calls[0]?.[0].signal.aborted).toBe(true);
  expect(close).toHaveBeenCalled();
  expect(() => handle.get("task")).toThrow("scope changed");
  expect(() => handle.getMany?.(["task"])).toThrow("scope changed");
  await root.fiber.dispose();
});

vi.mock("./worker-runtime-url", () => ({
  workerRuntimeUrl: "https://app.test/assets/worker-runtime.js",
}));

it("grants a plugin Worker its own collections and revokes the grant with its scope", async () => {
  const root = new Context();
  let scope = { viewer: "viewer", selected: "https://relay.test" };
  const subscribers = new Set<() => void>();
  root.provide("communityReader", {
    snapshot: () => scope,
    subscribe: (listener: () => void) => {
      subscribers.add(listener);
      return () => {
        subscribers.delete(listener);
      };
    },
  });
  new ArtifactStorageService(root);
  const plugin = root.extend({
    pluginOwner: { id: "test.plugin", revision: "one" },
  });
  await expect(root.artifactStorage.connectWorker?.()).rejects.toThrow(
    "needs a plugin",
  );
  const effects = root.fiber.getEffects().length;
  const connect = async () => {
    const access = await plugin.artifactStorage.connectWorker?.();
    if (!access) throw new Error("No worker access");
    return access;
  };
  const access = await connect();
  expect(access).toMatchObject({
    module: "https://app.test/assets/worker-runtime.js",
    grant: {
      version: 1,
      viewer: "viewer",
      relay: "https://relay.test",
      owner: "test.plugin",
    },
  });
  const port = access.grant.port;
  expect(root.fiber.getEffects()).toHaveLength(effects + 1);
  const revoked = new Promise((resolve) => {
    port.onmessage = (event) => resolve(event.data);
  });
  scope = { viewer: "other", selected: "https://relay.test" };
  for (const listener of subscribers) listener();
  expect(await revoked).toEqual({ type: "revoke" });
  expect(root.fiber.getEffects()).toHaveLength(effects);
  port.close();

  // A Worker that closes its storage ends the page side of the grant.
  scope = { viewer: "viewer", selected: "https://relay.test" };
  const closing = (await connect()).grant.port;
  expect(subscribers.size).toBe(1);
  closing.postMessage({ type: "closed" });
  await vi.waitFor(() => expect(subscribers.size).toBe(0));
  expect(root.fiber.getEffects()).toHaveLength(effects);
  closing.close();
  await root.fiber.dispose();
});
