import {
  createContext,
  type ComponentProps,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from "react";

export type PluginOverflowHandle = Pick<
  ComponentProps<"button">,
  "onClickCapture"
> & {
  onPointerDown(event: PointerEvent<HTMLButtonElement>, open: () => void): void;
};

export type PluginOverflowDrag = "idle" | "dragging" | "over";

/** The host supplies the full plugin list to the Messages sidebar. */
export const PluginsSidebarContext = createContext<{
  manage?: (() => void) | undefined;
  fullList?: ReactNode;
  hasOverflow?: boolean | undefined;
  overflowDrag?: PluginOverflowDrag | undefined;
  overflowHandle?: RefObject<PluginOverflowHandle | undefined>;
  setOverflowTarget?: ((node: HTMLButtonElement | null) => void) | undefined;
}>({});
