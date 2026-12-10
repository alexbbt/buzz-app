import type { ArtifactCollection, HostArtifactCollection } from "./types";

/**
 * The plugin's view of a host collection: every call first checks `valid`,
 * and reads check it again when they finish, so a result never crosses a
 * scope change.
 */
export function guardedCollection(
  collection: HostArtifactCollection,
  valid: () => void,
  close: () => void,
): ArtifactCollection {
  const checked = <T>(operation: () => Promise<T>) => {
    valid();
    return operation().then((result) => {
      valid();
      return result;
    });
  };
  const started = <T>(operation: () => T) => {
    valid();
    return operation();
  };
  return {
    scope: collection.scope,
    refreshError: () => checked(() => collection.refreshError()),
    get: (id) => checked(() => collection.get(id)),
    getMany: (ids) => checked(() => collection.getMany(ids)),
    page: (query) => checked(() => collection.page(query)),
    pageMatching: (query) => checked(() => collection.pageMatching(query)),
    subscribe: (listener) => started(() => collection.subscribe(listener)),
    subscribeChanges: (listener) =>
      started(() => collection.subscribeChanges(listener)),
    preferences: {
      get: (id) => checked(() => collection.preferences.get(id)),
      update: (id, change) =>
        started(() => collection.preferences.update(id, change)),
    },
    importBatch: (batch) => started(() => collection.importBatch(batch)),
    imported: (marker) => checked(() => collection.imported(marker)),
    close,
  };
}
