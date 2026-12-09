import type { Attachment } from "../relay/contracts";

/** Small holds link, file and audio cards, with photos and videos in the
 * attachment list below; large holds the photos and videos themselves. */
export type RailSize = "small" | "large";

/** A large tile's width over its height: the sender's dimensions, or a
 * photo's or video's usual shape without them, held to a range where neither
 * a panorama nor a tall phone capture crowds its neighbours out. Tiles crop
 * to it, and never change shape when the media loads. */
export function tileRatio(attachment: Attachment) {
  const { width, height } = attachment.dimensions ?? {};
  const ratio =
    width && height && Number.isFinite(width / height)
      ? width / height
      : attachment.kind === "video"
        ? 16 / 9
        : 4 / 3;
  return Math.min(2, Math.max(0.6, ratio));
}

/** The size of a sent message's preview rail, from what the message names,
 * never from what its cards draw or load, so it is right on the first frame
 * and never changes. The composer's rail is always small. */
export function railSize({
  attachments,
  links,
  drawn,
  gallery,
  text,
}: {
  /** The message's own attachments, without those a message renderer draws. */
  attachments: readonly Attachment[];
  /** How many of its links have a preview renderer. */
  links: number;
  /** A plugin draws it itself. */
  drawn(attachment: Attachment): boolean;
  /** The host opens a gallery, where a video tile goes when clicked. */
  gallery: boolean;
  /** The message has text. A lone photo without any keeps its own frame. */
  text: boolean;
}): RailSize {
  if (links > 0 || !attachments.length) return "small";
  if (attachments.length === 1 && !text) return "small";
  const media = attachments.every(
    (attachment) =>
      (attachment.kind === "image" || attachment.kind === "video") &&
      !drawn(attachment),
  );
  // A video tile opens the gallery rather than playing in place, so videos
  // join only where the host opens one, and only beside an image: a few
  // videos alone keep their inline players.
  const kinds = new Set(attachments.map(({ kind }) => kind));
  const tiles = !kinds.has("video") || (gallery && kinds.has("image"));
  return media && tiles ? "large" : "small";
}
