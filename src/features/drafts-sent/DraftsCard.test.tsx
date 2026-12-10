// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { writeView } from "../../shared/view-state";
import type { SidebarCardRowProps } from "../channel-navigation/sidebar-sections-service";
import type { RelayData } from "../relay/service";
import { DraftsCard } from "./DraftsCard";

const viewer = "a".repeat(64);
const friend = "b".repeat(64);
const threadRootId = "c".repeat(64);
const communityOrigin = "https://example.org";
const scope = `${communityOrigin}:${viewer}`;
const page = {
  version: 1,
  kind: "page",
  pluginId: "buzz.drafts-and-sent",
  pageId: "drafts-sent",
} as const;

afterEach(() => {
  cleanup();
  localStorage.clear();
});

it("shows recent drafts from this community and opens their composers", async () => {
  const list = {
    status: "ready",
    channels: [
      { id: "team", name: "project", channelType: "stream" },
      { id: "room", name: "Huddle", channelType: "stream", huddle: true },
      { id: "dm", name: "DM", channelType: "dm", participants: [friend] },
      { id: "self", name: "DM", channelType: "dm", participants: [] },
    ],
  };
  const profiles = new Map([[friend, { name: "Sam Rivera" }]]);
  const session = {
    scope,
    channels: {
      list: () => list,
      subscribeList: () => () => {},
      ensureList: () => {},
    },
    names: {
      snapshot: () => 0,
      subscribe: () => () => {},
      resolve: (id: string, fallback: string) =>
        id === friend ? "Sam from Design" : fallback,
    },
    profiles: {
      snapshot: () => profiles,
      subscribe: () => () => {},
      ensure: vi.fn(async () => {}),
    },
  };
  const connection = { status: "ready", viewer, scope, session };
  const relay = {
    snapshot: () => connection,
    subscribe: () => () => {},
  } as unknown as RelayData;
  const open = vi.fn();
  const Row = ({ label, destination, trailing }: SidebarCardRowProps) => (
    <button type="button" onClick={() => open(destination)}>
      {label} {trailing}
    </button>
  );
  writeView(scope, `draft:team:thread:${threadRootId}`, {
    text: "**Finish my reply** ||spoiler text||",
  });
  writeView(scope, "draft:room", { text: "Huddle draft" });
  writeView(scope, "draft:dm", { text: "Existing conversation draft" });
  writeView(scope, "draft:self", { text: "Private note" });
  writeView(`https://elsewhere.example.org:${viewer}`, "draft:team", {
    text: "Draft from the other community",
  });
  render(<DraftsCard relay={relay} page={page} open={open} Row={Row} />);
  const reply = screen.getByRole("button", {
    name: /Finish my reply.*#project/,
  });
  expect(reply).not.toHaveTextContent("spoiler text");
  expect(
    screen.getByRole("button", {
      name: "Existing conversation draft Sam from Design",
    }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Private note Notes to self" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByText(/Huddle draft|Draft from the other community/),
  ).not.toBeInTheDocument();
  await userEvent.click(reply);
  expect(open).toHaveBeenLastCalledWith({
    version: 1,
    kind: "conversation",
    scope: { communityOrigin, viewer },
    channelId: "team",
    messageId: threadRootId,
    threadRootId,
  });
  act(() => {
    writeView(scope, `direct-message:draft:${friend}`, {
      text: "An unsent direct message",
    });
  });
  await userEvent.click(
    screen.getByRole("button", {
      name: /An unsent direct message.*Sam from Design/,
    }),
  );
  expect(open).toHaveBeenLastCalledWith({
    version: 1,
    kind: "page",
    scope: { communityOrigin, viewer },
    pluginId: "buzz.channels",
    pageId: "channels",
    route: {
      version: 1,
      params: { kind: "new-message", to: friend, at: expect.any(Number) },
    },
  });
});
