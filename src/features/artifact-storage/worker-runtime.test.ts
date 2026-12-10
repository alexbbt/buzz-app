import { expect, it, vi } from "vitest";
import {
  connectArtifactStorage,
  type ArtifactWorkerGrant,
} from "./worker-runtime";

// Storage is the external boundary here; the browser test runs real transactions.
const store = vi.hoisted(() => ({
  collection: vi.fn(),
  close: vi.fn(),
}));
vi.mock("./store", () => ({ createArtifactStore: vi.fn(() => store) }));

const definition = {
  name: "tasks",
  type: "test.task",
  version: 1,
  project: () => [],
};
function grant() {
  const { port1, port2 } = new MessageChannel();
  const issued: ArtifactWorkerGrant = {
    version: 1,
    viewer: "viewer",
    relay: "https://relay.test",
    owner: "test.plugin",
    port: port2,
  };
  return { host: port1, issued };
}
function hostCollection() {
  return {
    scope: { viewer: "viewer", relay: "https://relay.test", partition: "p" },
    get: vi.fn(async () => undefined),
    close: vi.fn(),
  };
}

it("refuses a grant without a scope or port", () => {
  const { issued, host } = grant();
  for (const broken of [
    { ...issued, owner: "" },
    { ...issued, version: 2 },
    { ...issued, port: undefined },
  ])
    expect(() =>
      connectArtifactStorage(broken as unknown as ArtifactWorkerGrant),
    ).toThrow("Invalid artifact storage grant");
  host.close();
  issued.port.close();
});

it("opens only the granted plugin's collections until the host revokes the grant", async () => {
  const { issued, host } = grant();
  const collection = hostCollection();
  store.collection.mockReturnValue(collection);
  const storage = connectArtifactStorage(issued);
  const tasks = storage.open(definition);
  expect(store.collection).toHaveBeenCalledWith("test.plugin", definition);
  await tasks.get("task");
  expect(collection.get).toHaveBeenCalledWith("task");
  host.postMessage({ type: "revoke" });
  await vi.waitFor(() => expect(store.close).toHaveBeenCalledOnce());
  expect(collection.close).toHaveBeenCalledOnce();
  expect(() => tasks.get("task")).toThrow("scope changed");
  expect(() => storage.open(definition)).toThrow("scope changed");
  host.close();
});

it("tells the host when the Worker closes its storage", async () => {
  const { issued, host } = grant();
  store.collection.mockReturnValue(hostCollection());
  const storage = connectArtifactStorage(issued);
  const told = new Promise((resolve) => {
    host.onmessage = (event) => resolve(event.data);
  });
  storage.open(definition).close();
  storage.close();
  expect(await told).toEqual({ type: "closed" });
  host.close();
});
