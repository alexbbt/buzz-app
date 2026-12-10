import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AttachmentImage } from "../../../src/features/messages/AttachmentImage";
import { LinkPreviews } from "../../../src/features/messages/LinkPreviews";
import { MediaAttachment } from "../../../src/features/messages/MediaAttachment";
import { MessageAttachments } from "../../../src/features/messages/MessageAttachments";
import styles from "../../../src/features/messages/Messages.module.css";
import { tileRatio } from "../../../src/features/messages/rail-size";
import type { Attachment } from "../../../src/features/relay/contracts";
import { audioClip, clip, files, landscapes, media, tripPhotos } from "./data";
import { conversation, makeConversation } from "./plugins";
import { type Example, Message, openMedia, row, session } from "./session";

const widths = [880, 480] as const;
type Width = (typeof widths)[number];

/** Web and video cards that declare themselves media, so the real row puts
 * them and the photos in one large rail. */
const largeConversation = makeConversation(true);

type Content = Readonly<{
  id: string;
  from?: Example["from"];
  text: string;
  /** Photos and videos. */
  media: readonly Attachment[];
  /** Files and audio. */
  extras?: readonly Attachment[];
  /** Links in a message a plugin draws whole. The row previews none of them,
   * so the composed layouts draw their cards to show where they'd go. */
  pluginLinks?: readonly string[];
}>;

type Layout = "A" | "A2" | "B" | "C" | "D" | "M" | "today";
const layouts: Record<Layout, { label: string; note: string }> = {
  A: {
    label: "A. Two rows, media first",
    note: "Composed: the large photo rail, then the small rail.",
  },
  A2: {
    label: "A2. Medium photo rail",
    note: "A with the large rail's tiles at 11rem, about a grid tile's height.",
  },
  B: {
    label: "B. One rail, media first",
    note: "The real row with media link cards; fixture CSS moves media first.",
  },
  C: {
    label: "C. Adaptive grid",
    note: "Composed: 4×2 grid (2×2 at 480px) with +N, then the small rail.",
  },
  D: {
    label: "D. One small rail",
    note: "Composed: photos as small-card-height tiles, then the small link cards, in the row's one rail.",
  },
  M: {
    label: "M. Two-row masonry",
    note: "Composed: two justified rows (4 tiles each, 3 at 480px) with +N, then the small rail.",
  },
  today: { label: "Today", note: "The real row, unchanged." },
};

const label = (items: readonly Attachment[]) =>
  `${items.length} ${items.every(({ kind }) => kind === "image") ? "images" : "photos and videos"}`;

/** The large photo rail, as the row draws it when `railSize` is large. */
function MediaRail({
  id,
  items,
  own,
}: Readonly<{
  id: string;
  items: readonly Attachment[];
  own: boolean;
}>) {
  const full = row({ id, from: "me", text: "", attachments: items });
  return (
    <LinkPreviews
      links={[]}
      messageId={id}
      registry={undefined}
      onOpenLink={() => true}
      size="large"
      align={own ? "end" : "start"}
      label={label(items)}
      attachments={[
        <MessageAttachments
          key="media"
          row={full}
          groups={[items]}
          drawn={() => false}
          session={session}
          extensions={conversation}
          media={media}
          onOpenLink={() => true}
          onOpenMediaReview={(_id, attachment) => openMedia(items, attachment)}
          layout="rail"
        />,
      ]}
    />
  );
}

/** The row's image grid, with as many columns as the width allows: two rows
 * of four at 880px, of two at 480px, the last tile counting the rest. */
function Grid({
  items,
  width,
}: Readonly<{
  items: readonly Attachment[];
  width: Width;
}>) {
  const across = width === 880 ? 4 : 2;
  const columns = Math.min(items.length, across);
  const capacity = across * 2;
  const collapsed = items.length > capacity;
  const shown = collapsed ? items.slice(0, capacity) : items;
  const more = items.length - (capacity - 1);
  const review = (attachment: Attachment) => openMedia(items, attachment);
  return (
    <div className={styles.messageAttachments}>
      <div className={styles.imageGroup}>
        {/* biome-ignore lint/a11y/useSemanticElements: matches the row's image group. */}
        <div
          className={`${styles.imageList} ${styles.imageGrid}`}
          data-image-grid=""
          role="group"
          aria-label={label(items)}
          style={{
            gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
            width: `${columns * 11.25}rem`,
          }}
        >
          {shown.map((item, index) => {
            const overlayCount =
              collapsed && index === shown.length - 1 ? more : 0;
            return item.kind === "image" ? (
              <AttachmentImage
                key={item.url}
                attachment={item}
                session={session}
                source={media(item.url)}
                compact
                overlayCount={overlayCount}
                label={`Open image ${index + 1} of ${items.length}`}
                onOpenReview={review}
              />
            ) : (
              <MediaAttachment
                key={item.url}
                attachment={item}
                media={media}
                compact
                overlayCount={overlayCount}
                label={`Open video ${index + 1} of ${items.length}`}
                onOpenReview={review}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** Link cards for `links`, as the row's rail draws them. */
function LinkRail({
  id,
  links,
  own,
  large = false,
  attachments,
}: Readonly<{
  id: string;
  links: readonly string[];
  own: boolean;
  large?: boolean;
  attachments?: readonly ReactNode[];
}>) {
  return (
    <LinkPreviews
      links={links.map((url) => ({ url }))}
      messageId={id}
      registry={(large ? largeConversation : conversation).linkPreviews}
      onOpenLink={() => true}
      size={large ? "large" : "small"}
      align={own ? "end" : "start"}
      attachments={attachments}
    />
  );
}

/** A justified two-row layout, like a photo app's: each tile keeps its
 * photo's shape (held, as rail tiles are), and CSS sizes each row to the
 * width. Only how many tiles go in a row is chosen here, by the width. */
function Masonry({
  items,
  width,
}: Readonly<{
  items: readonly Attachment[];
  width: Width;
}>) {
  const perRow = width === 880 ? 4 : 3;
  const shown = items.slice(0, perRow * 2);
  const more = items.length - (shown.length - 1);
  const rows = [shown.slice(0, perRow), shown.slice(perRow)];
  return (
    // biome-ignore lint/a11y/useSemanticElements: matches the row's image group.
    <div className="masonry" role="group" aria-label={label(items)}>
      {rows.map((tiles, r) => (
        <div key={tiles[0]?.url} className="masonry-row">
          {tiles.map((item, index) => {
            const ratio = tileRatio(item);
            const last = r === 1 && index === tiles.length - 1;
            return (
              <div
                key={item.url}
                className="masonry-tile"
                // The large rail tile's crop rules: cover, no margin.
                data-rail-slot="large"
                style={{ flex: `${ratio} 1 0`, aspectRatio: `${ratio}` }}
              >
                <AttachmentImage
                  attachment={item}
                  session={session}
                  source={media(item.url)}
                  compact
                  fill
                  overlayCount={last && more > 1 ? more : 0}
                  label={`Open image ${r * perRow + index + 1} of ${items.length}`}
                  onOpenReview={(attachment) => openMedia(items, attachment)}
                />
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** The real row for the text, links, files and audio, with `block` placed
 * ahead of its small rail. */
function Placed({
  example,
  block,
}: Readonly<{
  example: Example;
  block: ReactNode;
}>) {
  const frame = useRef<HTMLDivElement>(null);
  const [host, setHost] = useState<HTMLElement>();
  useLayoutEffect(() => {
    let slot: HTMLElement | undefined;
    const place = () => {
      const payload = frame.current?.querySelector("[data-message-payload]");
      if (!payload || slot) return;
      slot = document.createElement("div");
      slot.className = "placed-media";
      payload.insertBefore(
        slot,
        payload.querySelector(":scope > .buzz-scroll-row"),
      );
      setHost(slot);
    };
    place();
    const observer = new MutationObserver(place);
    if (frame.current)
      observer.observe(frame.current, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      slot?.remove();
    };
  }, []);
  return (
    <div ref={frame}>
      <Message example={example} />
      {host && createPortal(block, host)}
    </div>
  );
}

function Draw({
  layout,
  content,
  width,
}: Readonly<{
  layout: Layout;
  content: Content;
  width: Width;
}>) {
  const from = content.from ?? "me";
  const example = (attachments: readonly Attachment[]): Example => ({
    id: `${content.id}-${from}-${layout}-${width}`,
    from,
    text: content.text,
    attachments,
  });
  const everything = [...content.media, ...(content.extras ?? [])];
  const extras = content.extras ?? [];
  const own = from === "me";
  const id = example([]).id;
  const links = content.pluginLinks && (
    <LinkRail key="links" id={id} links={content.pluginLinks} own={own} />
  );
  switch (layout) {
    case "today":
      return <Message example={example(everything)} />;
    case "B":
      return content.pluginLinks ? (
        <div className="media-first">
          <Placed
            example={example(extras)}
            block={
              <LinkRail
                id={id}
                links={content.pluginLinks}
                own={own}
                large
                attachments={[
                  <MessageAttachments
                    key="media"
                    row={row({ ...example(content.media) })}
                    groups={[content.media]}
                    drawn={() => false}
                    session={session}
                    extensions={conversation}
                    media={media}
                    onOpenLink={() => true}
                    onOpenMediaReview={(_id, attachment) =>
                      openMedia(content.media, attachment)
                    }
                    layout="rail"
                  />,
                ]}
              />
            }
          />
        </div>
      ) : (
        <div className="media-first">
          <Message
            example={example(everything)}
            conversation={largeConversation}
          />
        </div>
      );
    case "D":
      // One real rail, its tiles direct children as ScrollRow needs for
      // snapping and dragging; the row's own link rail is hidden.
      return (
        <div className="media-first one-small-rail">
          <Placed
            example={example(extras)}
            block={
              <LinkRail
                id={id}
                links={
                  content.pluginLinks ??
                  content.text.match(/https:\/\/\S+/g) ??
                  []
                }
                own={own}
                attachments={[
                  <MessageAttachments
                    key="media"
                    row={row(example(content.media))}
                    groups={[content.media]}
                    drawn={() => false}
                    session={session}
                    extensions={conversation}
                    media={media}
                    onOpenLink={() => true}
                    onOpenMediaReview={(_id, attachment) =>
                      openMedia(content.media, attachment)
                    }
                    layout="rail"
                  />,
                ]}
              />
            }
          />
        </div>
      );
    case "A":
    case "A2":
      return (
        <div
          className={
            layout === "A2" ? "media-first medium-rail" : "media-first"
          }
        >
          <Placed
            example={example(extras)}
            block={[
              <MediaRail key="media" id={id} items={content.media} own={own} />,
              links,
            ]}
          />
        </div>
      );
    case "C":
      return (
        <div className="media-first">
          <Placed
            example={example(extras)}
            block={[
              <Grid key="media" items={content.media} width={width} />,
              links,
            ]}
          />
        </div>
      );
    case "M":
      return (
        <div className="media-first">
          <Placed
            example={example(extras)}
            block={[
              <Masonry key="media" items={content.media} width={width} />,
              links,
            ]}
          />
        </div>
      );
  }
}

type Cell = Readonly<{
  label: string;
  note?: string;
  today?: boolean;
  node: ReactNode;
}>;
type Row = Readonly<{ label?: string; cells: readonly Cell[] }>;

function Frame({ cell, width }: Readonly<{ cell: Cell; width: Width }>) {
  return (
    <section className="option scenario-frame" style={{ width }}>
      <h4 className="text-label option-label">
        {cell.label}
        {cell.today && <span className="today-pill">Today</span>}
      </h4>
      {cell.note && <p className="text-caption text-subtle">{cell.note}</p>}
      <div className="messages">{cell.node}</div>
    </section>
  );
}

/** One message in three layouts at 880px, side by side where they fit:
 * the decision on its own, readable as a standalone image. */
export function Decide() {
  const panels: readonly { label: string; layout: Layout }[] = [
    { label: "Today", layout: "today" },
    { label: "A · Large photo rail", layout: "A" },
    { label: "A2 · Medium photo rail", layout: "A2" },
    { label: "B · One large rail", layout: "B" },
    { label: "C · Two-row masonry", layout: "M" },
    { label: "D · One small rail", layout: "D" },
  ];
  return (
    <div className="decide" id="decide">
      {panels.map(({ label, layout }) => (
        <Frame
          key={layout}
          cell={{
            label,
            node: <Draw layout={layout} content={current} width={880} />,
          }}
          width={880}
        />
      ))}
    </div>
  );
}

/** Every row of cells at both conversation widths. */
function Board({ rows }: Readonly<{ rows: (width: Width) => readonly Row[] }>) {
  return widths.map((width) => (
    <div key={width} className="scenario-width" data-width={width}>
      <h3 className="text-label">{width}px conversation</h3>
      {rows(width).map((row, index) => (
        <div key={row.label ?? index} className="scenario-row">
          {row.label && (
            <h4 className="text-label scenario-row-label">{row.label}</h4>
          )}
          <div className="scenario-cells">
            {row.cells.map((cell) => (
              <Frame key={cell.label} cell={cell} width={width} />
            ))}
          </div>
        </div>
      ))}
    </div>
  ));
}

const layoutCell = (layout: Layout, content: Content, width: Width): Cell => ({
  label: layouts[layout].label,
  note: layouts[layout].note,
  today: layout === "today",
  node: <Draw layout={layout} content={content} width={width} />,
});

const compare =
  (content: Content, which: readonly Layout[] = ["A", "B", "C", "today"]) =>
  (width: Width): readonly Row[] => [
    { cells: which.map((layout) => layoutCell(layout, content, width)) },
  ];

const news = [
  "https://daily.example.org/2026/12/09/waterfront-transit-line",
  "https://times.example.org/business/port-strike-ends",
  "https://science.example.org/oceans/gliders-map-deep-currents",
  "https://herald.example.org/local/storm-recovery",
  "https://post.example.org/world/summit-talks",
  "https://gazette.example.org/sports/finals-recap",
  "https://journal.example.org/tech/battery-plant-opens",
];
const [daily, , science, herald] = news as [string, string, string, string];
const plain = "https://notes.example.org/trip/packing-list";
const video = "https://video.example.org/watch/harbour-timelapse";
const eats = [
  "https://eats.example.org/harbour-noodle-bar",
  "https://eats.example.org/pier-taqueria",
];

const current: Content = {
  id: "current",
  text: `Catching up on the news from the trip ${news.join(" ")}`,
  media: tripPhotos,
};

export const scenarioQuestions = [
  {
    id: "pl-1",
    title: "P1. 10 photos and 7 links",
    note: "Your message with 10 photos and 7 news links. Five links get a card: 2 with a picture, 1 plain with a summary (shown), and 2 with only a title (hidden). The last 2 links are past the five-card cap. A and C are composed in the fixture from the real row, rails and grid; B is the real row with link cards that declare media.",
    body: <Board rows={compare(current)} />,
  },
  {
    id: "pl-2",
    title: "P2. Photo counts with one plain link",
    note: "One plain link (title and site only) with 1, 2, 3, 4, 5 and 8 photos, drawn as a large rail (A), as a grid (C) and as today's row.",
    body: (
      <Board
        rows={(width) =>
          [1, 2, 3, 4, 5, 8].map((count) => ({
            label: `${count} photo${count === 1 ? "" : "s"}`,
            cells: (["A", "C", "today"] as const).map((layout) =>
              layoutCell(
                layout,
                {
                  id: `count-${count}`,
                  text: `Photos from the coast, and the list for next time ${plain}`,
                  media: landscapes.slice(0, count),
                },
                width,
              ),
            ),
          }))
        }
      />
    ),
  },
  {
    id: "pl-3",
    title: "P3. Each link card, small and large",
    note: "A link with a picture, a plain link and a video embed, each alone in a message, drawn small (today's card) and large (a fixture card, as if its renderer declared media). A renderer declares a card's size before the page loads, so a plain page can't fall back to small: its large card shows a globe in place of a picture.",
    body: (
      <Board
        rows={(width) =>
          [
            { kind: "Link with a picture", url: daily },
            { kind: "Plain link", url: plain },
            { kind: "Video embed", url: video },
          ].map(({ kind, url }) => ({
            label: kind,
            cells: [
              {
                label: "Small",
                note: "Today's card.",
                today: true,
                node: (
                  <Message
                    example={{
                      id: `kind-${url}-small-${width}`,
                      from: "me",
                      text: `Worth a look ${url}`,
                    }}
                  />
                ),
              },
              {
                label: "Large",
                note: "A fixture card at large-tile height.",
                node: (
                  <Message
                    example={{
                      id: `kind-${url}-large-${width}`,
                      from: "me",
                      text: `Worth a look ${url}`,
                    }}
                    conversation={largeConversation}
                  />
                ),
              },
            ],
          }))
        }
      />
    ),
  },
  {
    id: "pl-4",
    title: "P4. Photos, a file, an audio clip and links",
    note: "3 photos, a PDF, an audio clip and 2 links, in that order. B doesn't apply: file and audio cards have no tile form. Today puts the file and audio after the links in the small rail, with the photos below.",
    body: (
      <Board
        rows={compare(
          {
            id: "files",
            text: `Trip photos, the itinerary and the harbour sound ${daily} ${science}`,
            media: landscapes.slice(0, 3),
            extras: [files.pdf, audioClip],
          },
          ["A", "C", "today"],
        )}
      />
    ),
  },
  {
    id: "pl-5",
    title: "P5. A plugin card, 3 photos and 2 links",
    note: "A fixture poll plugin draws the whole message in place of its text, so it comes first, then 3 photos and 2 link cards. Today the row previews no links in a message a plugin draws, so Today shows no link cards; A, B and C draw them in the fixture to show where they'd go.",
    body: (
      <Board
        rows={compare({
          id: "poll",
          text: `Where should we eat on Friday? ${eats.join(" ")}`,
          media: landscapes.slice(3, 6),
          pluginLinks: eats,
        })}
      />
    ),
  },
  {
    id: "pl-6",
    title: "P6. 2 photos, a video and links",
    note: "The video plays in its tile beside the photos. Today's row puts a plain link's card in the small rail, so the photos and video stack below at full size.",
    body: (
      <Board
        rows={compare({
          id: "video",
          text: `Two photos and the clip from the ferry ${daily} ${herald}`,
          media: [landscapes[0], landscapes[1], clip].filter(
            (item): item is Attachment => !!item,
          ),
        })}
      />
    ),
  },
  {
    id: "pl-7",
    title: "P7. No text: 4 photos and 1 link",
    note: "The message's text is only the link, with 4 photos.",
    body: (
      <Board
        rows={compare({
          id: "bare",
          text: daily,
          media: landscapes.slice(0, 4),
        })}
      />
    ),
  },
  {
    id: "pl-8",
    title: "P8. Someone else's message",
    note: "P1 as Morgan's message beside yours. Morgan's rows start at the left edge; yours end at the bubble's right edge while they fit.",
    body: (
      <Board
        rows={(width) =>
          (["A", "B", "C", "today"] as const).map((layout) => ({
            label: layouts[layout].label,
            cells: [
              {
                ...layoutCell(layout, current, width),
                label: "Your message",
              },
              {
                ...layoutCell(layout, { ...current, from: "morgan" }, width),
                label: "Morgan's message",
              },
            ],
          }))
        }
      />
    ),
  },
];
