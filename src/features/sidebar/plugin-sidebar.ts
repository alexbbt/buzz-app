import { createContext, type ReactNode } from "react";

export type PluginOverflowDrag = "idle" | "dragging" | "over";

/** The host supplies the full plugin list to the Messages sidebar. */
export const PluginsSidebarContext = createContext<{
  manage?: (() => void) | undefined;
  fullList?: ReactNode;
  hasOverflow?: boolean | undefined;
  overflowDrag?: PluginOverflowDrag | undefined;
  setOverflowTarget?: ((node: HTMLButtonElement | null) => void) | undefined;
}>({});
