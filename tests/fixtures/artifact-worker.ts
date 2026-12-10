import { Context } from "@deepseek-ai/cordis";
import { ArtifactStorageService } from "../../src/features/artifact-storage/service";
import type {
  ArtifactCollection,
  ArtifactCollectionChange,
  ArtifactCollectionDefinition,
} from "../../src/features/artifact-storage/types";

// The projection is code, so the page and the Worker each define it.
const projection = `({ record, preference }) => [
  { index: "pin", value: String(preference?.pinned ?? false), order: record.id },
]`;
const definition: ArtifactCollectionDefinition = {
  name: "tasks",
  type: "test.task",
  version: 1,
  project: ({ record, preference }) => [
    {
      index: "pin",
      value: String(
        (preference as { pinned?: boolean } | undefined)?.pinned ?? false,
      ),
      order: record.id,
    },
  ],
};

// A plugin's Worker, started from a blob URL as a plugin bundle would.
const pluginWorker = `
const definition = { name: "tasks", type: "test.task", version: 1, project: ${projection} };
let storage;
let tasks;
const heard = [];
const reply = (id, body) => self.postMessage({ id, ...body });
const handlers = {
  async connect({ module, grant }) {
    await import(module);
    storage = self.buzzArtifactStorage.connect(grant);
    tasks = storage.open(definition);
    tasks.subscribeChanges((change) => heard.push(...(change.ids ?? ["reset"])));
    return {};
  },
  async work({ count }) {
    const start = Date.now();
    // The plugin's own compute on its rows, before any storage I/O.
    Array.from({ length: count }, (_, index) =>
      definition.project({ record: { id: "task-" + index }, preference: { pinned: true } }),
    ).sort((a, b) => b[0].order.localeCompare(a[0].order));
    const computed = Date.now();
    for (let index = 0; index < count; index++)
      await tasks.preferences.update("task-" + index, (current) => ({
        ...current,
        pinned: true,
      }));
    const page = await tasks.page({ index: "pin", value: "true", limit: count + 10 });
    return { start, computed, end: Date.now(), read: page.entries.length };
  },
  async get({ key }) {
    return { value: await tasks.preferences.get(key) };
  },
  async heard() {
    return { heard };
  },
};
self.onmessage = async ({ data }) => {
  try {
    reply(data.id, await handlers[data.type](data));
  } catch (error) {
    reply(data.id, { error: String(error?.message ?? error) });
  }
};
`;

let scope = { viewer: "viewer", selected: "https://relay.test" };
const scopeListeners = new Set<() => void>();
const root = new Context();
root.provide("communityReader", {
  snapshot: () => scope,
  subscribe(listener: () => void) {
    scopeListeners.add(listener);
    return () => scopeListeners.delete(listener);
  },
});
new ArtifactStorageService(root);
const plugin = root.extend({
  pluginOwner: { id: "test.plugin", revision: "one" },
});

let worker: Worker;
let collection: ArtifactCollection;
const pageHeard: string[] = [];
let calls = 0;
function ask(type: string, body: object = {}, transfer: Transferable[] = []) {
  const id = ++calls;
  return new Promise<Record<string, unknown>>((resolve) => {
    const listen = (event: MessageEvent) => {
      if (event.data?.id !== id) return;
      worker.removeEventListener("message", listen);
      resolve(event.data);
    };
    worker.addEventListener("message", listen);
    worker.postMessage({ id, type, ...body }, transfer);
  });
}
const heardOn = (change: ArtifactCollectionChange) =>
  pageHeard.push(...("ids" in change ? change.ids : ["reset"]));

const api = {
  async connect() {
    collection = plugin.artifactStorage.open(definition);
    collection.subscribeChanges?.(heardOn);
    const access = await plugin.artifactStorage.connectWorker?.();
    if (!access) throw new Error("No worker access");
    const source = new Blob([pluginWorker], { type: "text/javascript" });
    worker = new Worker(URL.createObjectURL(source), { type: "module" });
    return ask("connect", access, [access.grant.port]);
  },
  /** Asks the Worker for work, then holds this thread until `ms` pass. */
  async workWhileBlocked(count: number, ms: number) {
    const done = ask("work", { count });
    const blockStart = Date.now();
    while (Date.now() - blockStart < ms) {
      // The page thread stays busy: nothing else runs here.
    }
    const blockEnd = Date.now();
    return { blockStart, blockEnd, ...(await done) };
  },
  async pageView() {
    const pinned = await collection.page({ index: "pin", value: "true" });
    return {
      pinned: pinned.entries.length,
      heard: new Set(pageHeard).size,
    };
  },
  async writeOnPage(key: string) {
    await collection.preferences.update(key, () => ({ pinned: true }));
  },
  workerGet: (key: string) => ask("get", { key }),
  workerHeard: () => ask("heard"),
  workerWork: (count: number) => ask("work", { count }),
  changeScope() {
    scope = { viewer: "other", selected: scope.selected };
    for (const listener of scopeListeners) listener();
  },
};
declare global {
  interface Window {
    workerTest: typeof api;
  }
}
window.workerTest = api;
