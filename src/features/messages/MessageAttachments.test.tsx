// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ChannelMessage } from "../relay/contracts";
import { MessageRow } from "./MessageRow";

// No media listener: `media_stream_base` reports none. Players mounted here
// would otherwise cache a failed lookup for the rest of the worker.
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async () => null),
  isTauri: () => false,
}));

afterEach(cleanup);

type Attachment = ChannelMessage["attachments"][number];

const video = (name: string): Attachment => ({
  kind: "video",
  url: `https://media.test/${name}.mp4`,
  dimensions: { width: 1280, height: 720 },
});
const image = (name: string, width = 640, height = 360): Attachment => ({
  kind: "image",
  url: `https://media.test/${name}.png`,
  dimensions: { width, height },
});

function show(
  attachments: Attachment[],
  onOpenMediaReview?: (...args: unknown[]) => void,
) {
  return render(
    <MessageRow
      row={{
        id: "root",
        channelId: "channel",
        authorId: "author",
        content: "Media",
        createdAt: 1,
        mentions: [],
        participants: [],
        attachments,
        reactions: [],
        replyCount: 0,
      }}
      profile={undefined}
      media={(url) => url}
      onOpenLink={() => false}
      {...(onOpenMediaReview ? { onOpenMediaReview } : {})}
      day={false}
      retry={undefined}
    />,
  );
}

it.each([
  [[video("clip"), image("still")], 0],
  [[image("before"), video("clip"), image("after")], 1],
])(
  "opens the gallery at a video that shares a row with images",
  (attachments, at) => {
    const open = vi.fn();
    show(attachments, open);
    const group = screen.getByRole("group", {
      name: `${attachments.length} photos and videos`,
    });
    // Every item is a tile in the row, in the sender's order, and the video
    // is one of them rather than a player of its own.
    expect(
      within(group)
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")),
    ).toEqual(attachments.map(({ url }) => url));
    expect(screen.queryByRole("button", { name: "Play video" })).toBeNull();
    fireEvent.click(
      within(group).getByRole("link", {
        name: `Open video ${at + 1} of ${attachments.length}`,
      }),
    );
    expect(open).toHaveBeenCalledWith(
      "root",
      attachments[at],
      0,
      false,
      attachments,
    );
  },
);

it.each([2, 3])("keeps inline players for %i videos without an image", (n) => {
  const attachments = Array.from({ length: n }, (_, i) => video(`clip-${i}`));
  show(attachments, vi.fn());
  expect(screen.queryByRole("group", { name: /photos and videos/ })).toBeNull();
  expect(screen.getAllByRole("button", { name: "Play video" })).toHaveLength(n);
});

it("keeps a video and an image apart where the host opens no gallery", () => {
  show([video("clip"), image("still")]);
  expect(screen.queryByRole("group", { name: /photos and videos/ })).toBeNull();
  expect(screen.getByRole("button", { name: "Play video" })).toBeVisible();
  expect(screen.getByRole("group", { name: "1 image" })).toBeVisible();
});

it("tiles images of different shapes and opens each in its own viewer without a gallery", () => {
  const attachments = [
    image("wide", 640, 360),
    image("tall", 360, 640),
    image("square", 400, 400),
  ];
  show(attachments);
  const group = screen.getByRole("group", { name: "3 images" });
  const links = within(group).getAllByRole("link");
  expect(links.map((link) => link.getAttribute("aria-label"))).toEqual([
    "Open image 1 of 3",
    "Open image 2 of 3",
    "Open image 3 of 3",
  ]);
  fireEvent.click(links[1] as HTMLElement, { detail: 1 });
  const viewer = screen.getByRole("dialog");
  expect(
    within(viewer).getByRole("img", { name: "Attachment preview" }),
  ).toHaveAttribute("src", attachments[1]?.url);
});
