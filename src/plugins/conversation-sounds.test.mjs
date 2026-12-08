// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { Context } from "@deepseek-ai/cordis";
import { PluginRuntime } from "./runtime.ts";
import { NotificationsService } from "../features/notifications/service.ts";
import { createNotificationPreferences } from "../features/notifications/preferences.ts";
import { provideNavigation } from "../features/navigation/service.ts";
import { SettingsCardsService } from "../features/settings/service.ts";
import { pluginUi } from "../features/plugin-ui/service.tsx";
import * as plugin from "../../examples/plugins/conversation-sounds/plugin.js";
import manifest from "../../examples/plugins/conversation-sounds/manifest.json";

const roots = [];
afterEach(async () => {
  cleanup();
  for (const root of roots.splice(0)) await root.fiber.dispose();
  vi.restoreAllMocks();
  localStorage.clear();
});
const storageKey = (viewer, origin, id) =>
  `local.conversation-sounds.v1:${JSON.stringify([viewer, origin, id])}`;
async function harness() {
  const root = new Context();
  roots.push(root);
  const runtime = new PluginRuntime(root, async () => plugin);
  root.effect(() => () => runtime.dispose());
  root.provide("react", React);
  root.provide("ui", pluginUi);
  const relayListeners = new Set();
  const viewer = "a".repeat(64);
  const origin = "https://community.example.org";
  const rows = [
    { id: "alpha", name: "Alpha", channelType: "stream", members: [viewer] },
    { id: "beta", name: "Beta", channelType: "dm", members: [viewer] },
    { id: "retired", name: "Retired", archived: true, members: [viewer] },
  ];
  const list = { status: "ready", channels: rows };
  let owner = {
    viewer,
    origin,
    status: "ready",
    session: {
      channels: {
        list: () => list,
        subscribeList: () => () => {},
      },
    },
  };
  root.provide("relay", {
    snapshot: () => owner,
    subscribe(listener) {
      relayListeners.add(listener);
      return () => relayListeners.delete(listener);
    },
  });
  const cards = new SettingsCardsService(root);
  const plays = [];
  const previewStop = vi.fn();
  const preview = vi.fn(() => ({
    stop: previewStop,
    finished: new Promise(() => {}),
  }));
  const show = vi.fn(async () => {});
  const service = new NotificationsService(
    root,
    provideNavigation(root).navigation,
    {
      label: "Test",
      permission: async () => "granted",
      requestPermission: async () => "granted",
      show,
      dispose() {},
    },
    createNotificationPreferences(window),
    () => true,
    (name) => plays.push(name),
    () => true,
    preview,
  );
  service.selectViewer(viewer);
  const info = {
    manifest,
    enabled: true,
    source: "external",
    revision: "test",
    previous: null,
    error: null,
    reloadable: true,
  };
  const install = async () => {
    runtime.reconcile([info]);
    await waitFor(() => expect(cards.snapshot()).toHaveLength(1));
  };
  await install();
  return {
    viewer,
    origin,
    preview,
    previewStop,
    service,
    show,
    plays,
    mount: () =>
      render(
        React.createElement(cards.snapshot()[0].component, {
          active: () => true,
        }),
      ),
    install,
    async disable() {
      runtime.reconcile([]);
      await waitFor(() => expect(cards.snapshot()).toHaveLength(0));
    },
    switchOrigin(next) {
      owner = { ...owner, origin: next };
      for (const listener of relayListeners) listener();
    },
    async notify(id, sourceKey = crypto.randomUUID()) {
      const before = show.mock.calls.length;
      await service.admit(
        "mention",
        "Mentions",
        {
          sourceKey,
          target: {
            version: 1,
            kind: "conversation",
            scope: { viewer, communityOrigin: owner.origin },
            channelId: id,
          },
        },
        () => true,
      );
      await waitFor(() => expect(show).toHaveBeenCalledTimes(before + 1));
    },
  };
}
async function choose(label, option) {
  const user = userEvent.setup();
  await user.click(screen.getByRole("combobox", { name: label }));
  await user.click(
    await screen.findByRole("option", { name: option, exact: true }),
  );
}

it("runs the actual external plugin through the host: independent channel/DM choices, platform acceptance, persistence and disable", async () => {
  const t = await harness();
  let view = t.mount();
  await choose("Conversation", "Alpha");
  await choose("Notification sound", "ping");
  await choose("Conversation", "Beta");
  await choose("Notification sound", "boo");
  expect(t.preview).toHaveBeenLastCalledWith("boo");
  await t.notify("alpha");
  await t.notify("beta");
  await waitFor(() => expect(t.plays).toEqual(["ping", "boo"]));
  expect(t.show).toHaveBeenCalledTimes(2);
  view.unmount();
  expect(t.previewStop).toHaveBeenCalled();
  await t.disable();
  await t.install();
  view = t.mount();
  await choose("Conversation", "Alpha");
  expect(
    screen.getByRole("combobox", { name: "Notification sound" }),
  ).toHaveTextContent("ping");
  await choose("Notification sound", "Use default");
  await t.notify("alpha");
  await waitFor(() => expect(t.plays.at(-1)).toBe("flutter"));
  view.unmount();
  await t.disable();
  await t.notify("beta");
  await waitFor(() => expect(t.plays.at(-1)).toBe("flutter"));
});

it("keeps an unsaved choice active, reports the failure and retries without losing another conversation", async () => {
  const t = await harness();
  t.mount();
  await choose("Conversation", "Alpha");
  const write = vi
    .spyOn(Storage.prototype, "setItem")
    .mockImplementation(() => {
      throw new Error("Disk full");
    });
  await choose("Notification sound", "ping");
  expect(screen.getByRole("alert")).toHaveTextContent("could not be saved");
  await t.notify("alpha");
  await waitFor(() => expect(t.plays).toEqual(["ping"]));
  write.mockRestore();
  await userEvent.click(screen.getByRole("button", { name: "Retry saving" }));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(localStorage.getItem(storageKey(t.viewer, t.origin, "alpha"))).toBe(
    "ping",
  );
  await choose("Conversation", "Beta");
  await choose("Notification sound", "bong");
  expect(localStorage.getItem(storageKey(t.viewer, t.origin, "alpha"))).toBe(
    "ping",
  );
});

it("separates community/account keys, ignores corrupt or retired values and responds to another window", async () => {
  const t = await harness();
  localStorage.setItem(storageKey(t.viewer, t.origin, "alpha"), "silent");
  localStorage.setItem(storageKey("b".repeat(64), t.origin, "alpha"), "ping");
  t.mount();
  await choose("Conversation", "Alpha");
  const sound = screen.getByRole("combobox", { name: "Notification sound" });
  expect(sound).toHaveTextContent("Use default");
  const key = storageKey(t.viewer, t.origin, "alpha");
  act(() => {
    localStorage.setItem(key, "boo");
    window.dispatchEvent(
      new StorageEvent("storage", { key, storageArea: localStorage }),
    );
  });
  expect(sound).toHaveTextContent("boo");
  await t.notify("alpha");
  await waitFor(() => expect(t.plays.at(-1)).toBe("boo"));
  act(() => t.switchOrigin("https://other.example.org"));
  await choose("Conversation", "Alpha");
  expect(
    screen.getByRole("combobox", { name: "Notification sound" }),
  ).toHaveTextContent("Use default");
  await t.notify("alpha");
  await waitFor(() => expect(t.plays.at(-1)).toBe("flutter"));
});

it("refuses an older host rather than pretending saved sound choices will work", () => {
  expect(() =>
    plugin.apply({
      react: React,
      notifications: {},
      reflect: { get: () => pluginUi },
    }),
  ).toThrow("sound-selector API");
});
