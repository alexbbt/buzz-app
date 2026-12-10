// The Worker module a plugin imports. A built Worker keeps no exports, so the
// runtime is installed on the Worker's global scope instead.
import { connectArtifactStorage } from "./worker-runtime";

declare global {
  var buzzArtifactStorage:
    | Readonly<{ connect: typeof connectArtifactStorage }>
    | undefined;
}
globalThis.buzzArtifactStorage = Object.freeze({
  connect: connectArtifactStorage,
});
