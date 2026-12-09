import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import type { RegisteredPage } from "../../features/pages/service";
import type { PluginManager } from "../../plugins/manager";
import {
  pinPluginsTurnedOn,
  savePluginOverflowOrder,
  savePluginPins,
  savedPluginPins,
  useSavedPluginPins,
} from "./plugin-pins";
import {
  addPinsByLabel,
  orderPages,
  listsInSidebar,
  resolvePluginPins,
} from "./presentation";

/** The Plugins card's saved pins. */
export function usePluginNavigation({
  plugins,
  pages,
}: {
  plugins: PluginManager;
  pages: readonly RegisteredPage[];
}) {
  const { configuration, activation } = useSyncExternalStore(
    plugins.subscribe,
    plugins.snapshot,
  );
  const catalog =
    configuration.status === "ready"
      ? configuration.catalog.plugins
      : undefined;
  const saved = useSavedPluginPins();

  const sidebarPages = useMemo(
    () => orderPages(pages.filter(listsInSidebar)),
    [pages],
  );
  const pins = useMemo(
    () =>
      resolvePluginPins(
        saved,
        catalog
          ?.filter((plugin) => plugin.source === "bundled" && plugin.enabled)
          .map((plugin) => plugin.manifest.id),
        sidebarPages,
      ),
    [catalog, saved, sidebarPages],
  );

  // Turning a plugin on pins it, wherever it was turned on. Waits for the
  // pages, so pins shown by default are known before any are saved.
  const ready = pages.length > 0;
  useEffect(() => {
    if (!catalog || !pins || !ready) return;
    pinPluginsTurnedOn(
      catalog
        .filter((plugin) => plugin.enabled)
        .map((plugin) => plugin.manifest.id)
        .sort(),
      pins,
      (pins, ids) => addPinsByLabel(pins, ids, sidebarPages),
      // Only a running plugin with a page here can show as a pin.
      (id) =>
        activation[id]?.status === "active" &&
        sidebarPages.some((page) => page.pluginId === id),
    );
  }, [catalog, activation, pins, ready, sidebarPages]);

  const pin = useCallback(
    (id: string, on: boolean) => {
      const current = savedPluginPins() ?? pins ?? [];
      if (on === current.includes(id)) return;
      savePluginPins(
        on ? [...current, id] : current.filter((pin) => pin !== id),
      );
    },
    [pins],
  );
  const reorder = useCallback(
    (ids: readonly string[]) => {
      // Reorder the visible pins. Pins of plugins that are off
      // or not installed here keep their places after them.
      const shown = new Set(ids);
      savePluginPins([...ids, ...(pins ?? []).filter((id) => !shown.has(id))]);
    },
    [pins],
  );
  const resizePins = useCallback(
    (order: readonly string[], shown: readonly string[]) => {
      const current = savedPluginPins() ?? pins ?? [];
      const available = new Set(order);
      const next = [...shown, ...current.filter((id) => !available.has(id))];
      if (
        next.length === current.length &&
        next.every((id, i) => id === current[i])
      )
        return;
      if (savePluginPins(next)) {
        // A row that crosses below the grip stays ahead of the existing
        // overflow, so reversing the gesture brings back the same row.
        savePluginOverflowOrder(order.slice(shown.length));
      }
    },
    [pins],
  );
  const unpinWithUndo = useCallback(
    (ids: readonly string[]) => {
      const current = savedPluginPins() ?? pins ?? [];
      const removed = new Set(ids);
      const remaining = current.filter((id) => !removed.has(id));
      if (remaining.length === current.length || !savePluginPins(remaining))
        return;
      return () => {
        const latest = [...(savedPluginPins() ?? [])];
        current.forEach((id, index) => {
          if (removed.has(id) && !latest.includes(id))
            latest.splice(index, 0, id);
        });
        savePluginPins(latest);
      };
    },
    [pins],
  );
  return { pins, pin, reorder, resizePins, unpinWithUndo };
}
