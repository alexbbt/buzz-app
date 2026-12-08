import { createContext, type ReactNode } from "react";

export type UnpinnedPluginPage = Readonly<{
  key: string;
  pluginId: string;
  label: string;
  icon: ReactNode;
  active: boolean;
}>;

/** Host actions for the sidebar's Plugins card. */
export const PluginsMenuActions = createContext<{
  manage?: (() => void) | undefined;
  unpinned?: readonly UnpinnedPluginPage[] | undefined;
  pin?: ((id: string) => void) | undefined;
  openPage?: ((key: string) => void) | undefined;
}>({});
