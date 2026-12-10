import { guardedCollection } from "./guarded";
import { createArtifactStore } from "./store";
import type { ArtifactCollection, ArtifactCollectionDefinition } from "./types";

/**
 * Lets a plugin's own Worker use that plugin's artifact collections. The host
 * issues it through `ctx.artifactStorage.connectWorker()`; transfer `port`
 * with it. The grant is a scope, not a secret: plugins are not sandboxed.
 */
export type ArtifactWorkerGrant = Readonly<{
  version: 1;
  viewer: string;
  relay: string;
  owner: string;
  /** The host revokes the grant through it when the plugin or scope ends. */
  port: MessagePort;
}>;
export type WorkerArtifactStorage = {
  /** The same collection as `ctx.artifactStorage.open` gives the page. */
  open(definition: ArtifactCollectionDefinition): ArtifactCollection;
  /** Closes every collection opened here and returns the grant. */
  close(): void;
};
/** Messages on the grant's port. */
export type ArtifactWorkerMessage = Readonly<{ type: "revoke" | "closed" }>;

function validGrant(grant: ArtifactWorkerGrant) {
  return (
    grant?.version === 1 &&
    [grant.viewer, grant.relay, grant.owner].every(
      (value) => typeof value === "string" && value.length > 0,
    ) &&
    grant.port instanceof MessagePort
  );
}

/** The grant stays usable until the host revokes it or the Worker closes it. */
function grantLifetime(port: MessagePort, onEnd: () => void) {
  let ended = false;
  const end = () => {
    if (ended) return;
    ended = true;
    onEnd();
    port.close();
  };
  port.onmessage = (event: MessageEvent<ArtifactWorkerMessage>) => {
    if (event.data?.type === "revoke") end();
  };
  port.start();
  return {
    valid() {
      if (ended) throw new Error("Artifact storage scope changed");
    },
    close() {
      if (ended) return;
      port.postMessage({ type: "closed" } satisfies ArtifactWorkerMessage);
      end();
    },
  };
}

/**
 * Opens artifact storage in this Worker. Reads, writes and preference updates
 * run here against the same database as the page; change notices reach the
 * page and other Workers, and theirs reach this one.
 */
export function connectArtifactStorage(
  grant: ArtifactWorkerGrant,
): WorkerArtifactStorage {
  if (!validGrant(grant)) throw new Error("Invalid artifact storage grant");
  const { viewer, relay, owner, port } = grant;
  const store = createArtifactStore(viewer, relay);
  const opened = new Set<() => void>();
  const lifetime = grantLifetime(port, () => {
    for (const close of [...opened]) close();
    store.close();
  });
  return {
    open(definition) {
      lifetime.valid();
      const collection = store.collection(owner, definition);
      const close = () => {
        if (opened.delete(close)) collection.close();
      };
      opened.add(close);
      return guardedCollection(collection, lifetime.valid, close);
    },
    close: lifetime.close,
  };
}
