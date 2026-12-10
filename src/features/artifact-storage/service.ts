import { Service, type Context } from "@deepseek-ai/cordis";
import type {} from "../communities/service";
import { communityDestination } from "../communities/destination";
import { guardedCollection } from "./guarded";
import { createArtifactStore, type ArtifactStore } from "./store";
import type {
  ArtifactWorkerGrant,
  ArtifactWorkerMessage,
} from "./worker-runtime";
import type {
  ArtifactCollection,
  ArtifactCollectionDefinition,
  HostArtifactCollection,
} from "./types";

export type ArtifactStorage = {
  /** Captures the current identity and relay. Close the handle on scope changes. */
  open(definition: ArtifactCollectionDefinition): ArtifactCollection;
  /** Worker access to the same collections. Optional on older hosts. */
  connectWorker?(): Promise<ArtifactWorkerAccess>;
};
export type ArtifactWorkerAccess = Readonly<{
  /** The Worker module; importing it installs `self.buzzArtifactStorage`. */
  module: string;
  grant: ArtifactWorkerGrant;
}>;
export type OpenArtifactCollection = Readonly<{
  viewer: string;
  relay: string;
  owner: string;
  definition: ArtifactCollectionDefinition;
  collection: HostArtifactCollection;
  signal: AbortSignal;
}>;
declare module "@deepseek-ai/cordis" {
  interface Context {
    artifactStorage: ArtifactStorage;
  }
}

export class ArtifactStorageService extends Service implements ArtifactStorage {
  private stores = new Map<string, ArtifactStore>();
  private opened = new Set<(entry: OpenArtifactCollection) => void>();
  constructor(ctx: Context) {
    super(ctx, "artifactStorage");
    ctx.effect(() => () => {
      for (const store of this.stores.values()) store.close();
      this.stores.clear();
      this.opened.clear();
    });
  }
  /** Host-only attachment point for the shared sync service. */
  onOpen(listener: (entry: OpenArtifactCollection) => void) {
    this.opened.add(listener);
    return () => {
      this.opened.delete(listener);
    };
  }
  /** The identity and relay in use now. */
  private scopeNow() {
    const { viewer, selected } = this.ctx.communityReader.snapshot();
    return {
      viewer,
      origin: selected ? communityDestination(selected).url : undefined,
    };
  }
  /** The plugin, identity and relay a handle is bound to, captured now. */
  private bind() {
    const owner = this.ctx.pluginOwner?.id;
    const { viewer, origin } = this.scopeNow();
    const missing = "Artifact storage needs a plugin, identity and relay";
    if (!owner) throw new Error(missing);
    if (!viewer || !origin) throw new Error(missing);
    const current = () => {
      const now = this.scopeNow();
      return now.viewer === viewer && now.origin === origin;
    };
    return { owner, viewer, origin, current };
  }
  /** Calls `end` once, when the scope changes or the calling plugin stops. */
  private lifetime(current: () => boolean, end: () => void) {
    const controller = new AbortController();
    let unsubscribe: (() => void) | undefined;
    let removeEffect: (() => void) | undefined;
    const close = () => {
      if (controller.signal.aborted) return;
      controller.abort();
      unsubscribe?.();
      end();
      removeEffect?.();
    };
    unsubscribe = this.ctx.communityReader.subscribe(() => {
      if (!current()) close();
    });
    removeEffect = this.ctx.effect(() => close);
    return { signal: controller.signal, close };
  }
  open(definition: ArtifactCollectionDefinition): ArtifactCollection {
    const { owner, viewer, origin, current } = this.bind();
    const scope = JSON.stringify([viewer, origin]);
    let store = this.stores.get(scope);
    if (!store) {
      store = createArtifactStore(viewer, origin);
      this.stores.set(scope, store);
    }
    const collection = store.collection(owner, definition);
    const { signal, close } = this.lifetime(current, () => collection.close());
    const valid = () => {
      if (signal.aborted || !current())
        throw new Error("Artifact storage scope changed");
    };
    const facade = guardedCollection(collection, valid, close);
    for (const listener of this.opened)
      listener({
        viewer,
        relay: origin,
        owner,
        definition,
        collection,
        signal,
      });
    return facade;
  }
  /**
   * Access to this plugin's collections from the plugin's own Worker, so its
   * storage work leaves the page thread. Transfer `grant.port` with the grant;
   * in the Worker, import `module`, then call `buzzArtifactStorage.connect(grant)`.
   * Relay sync still needs a page handle from `open` for each collection.
   */
  async connectWorker(): Promise<ArtifactWorkerAccess> {
    const { owner, viewer, origin, current } = this.bind();
    const { port1, port2 } = new MessageChannel();
    const { close } = this.lifetime(current, () => {
      port1.postMessage({ type: "revoke" } satisfies ArtifactWorkerMessage);
      port1.close();
    });
    port1.onmessage = (event: MessageEvent<ArtifactWorkerMessage>) => {
      if (event.data?.type === "closed") close();
    };
    const { workerRuntimeUrl } = await import("./worker-runtime-url");
    return {
      module: workerRuntimeUrl,
      grant: { version: 1, viewer, relay: origin, owner, port: port2 },
    };
  }
}
