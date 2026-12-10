// Built as its own Worker module, so a plugin's Worker can import it whole.
import runtime from "./worker-runtime?worker&url";

/** Absolute, because a plugin Worker started from a blob URL has no base. */
export const workerRuntimeUrl = new URL(runtime, document.baseURI).href;
