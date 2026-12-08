import { createContext, type ReactNode } from "react";

/** The host supplies the full plugin list to the Messages sidebar. */
export const PluginsSidebarContext = createContext<{
  manage?: (() => void) | undefined;
  fullList?: ReactNode;
  hasOverflow?: boolean | undefined;
}>({});
