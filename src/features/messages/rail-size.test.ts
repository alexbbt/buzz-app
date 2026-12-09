import { describe, expect, it } from "vitest";
import type { Attachment } from "../relay/contracts";
import { railSize } from "./rail-size";

const image = (name: string): Attachment => ({
  url: `https://media.example.org/${name}.png`,
  kind: "image",
});
const video: Attachment = {
  url: "https://media.example.org/clip.mp4",
  kind: "video",
};
const file: Attachment = {
  url: "https://media.example.org/notes.pdf",
  kind: "file",
};
const size = (
  attachments: readonly Attachment[],
  {
    links = 0,
    drawn = () => false,
    gallery = true,
    text = true,
  }: {
    links?: number;
    drawn?: (attachment: Attachment) => boolean;
    gallery?: boolean;
    text?: boolean;
  } = {},
) => railSize({ attachments, links, drawn, gallery, text });

describe("railSize", () => {
  it("is large when every item is a photo or video", () => {
    expect(size([image("a"), image("b")])).toBe("large");
    expect(size([image("a"), video, image("b")])).toBe("large");
    expect(size(["a", "b", "c", "d", "e"].map(image))).toBe("large");
    expect(size([image("a")])).toBe("large");
  });

  it("leaves a lone photo without text in its own frame", () => {
    expect(size([image("a")], { text: false })).toBe("small");
    expect(size([image("a"), image("b")], { text: false })).toBe("large");
  });

  it("is small beside anything that isn't media", () => {
    expect(size([image("a"), file])).toBe("small");
    expect(size([image("a"), image("b")], { links: 1 })).toBe("small");
    expect(
      size([image("a"), image("b")], {
        drawn: (attachment) => attachment.url.includes("/b."),
      }),
    ).toBe("small");
  });

  it("keeps videos as players where they can't open a gallery beside an image", () => {
    expect(size([video, { ...video, url: `${video.url}?2` }])).toBe("small");
    expect(size([image("a"), video], { gallery: false })).toBe("small");
    expect(size([image("a"), image("b")], { gallery: false })).toBe("large");
  });
});
