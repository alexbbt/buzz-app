import { type ReactNode, StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter/wght.css";
import "../../../src/shared/styles/globals.css";
import channelStyles from "../../../src/bundled/channels/Channels.module.css";
import { ComposerAttachments } from "../../../src/features/messages/ComposerAttachments";
import { ComposerLinkPreviews } from "../../../src/features/messages/ComposerLinkPreviews";
import messageStyles from "../../../src/features/messages/Messages.module.css";
import type {
  Attachment,
  ChannelMessage,
} from "../../../src/features/relay/contracts";
import type { RelaySession } from "../../../src/features/relay/session";
import { Button } from "../../../src/shared/design-system/ui/Button";
import { Dialog } from "../../../src/shared/design-system/ui/Dialog";
import { Select } from "../../../src/shared/design-system/ui/Select";
import { ToastProvider } from "../../../src/shared/design-system/ui/Toast";
import { draft } from "../attachment-playground/data";
import { clip, files, media, photos, tall, unavailable, voice } from "./data";
import { conversation } from "./plugins";
import "./styles.css";

const people = {
  me: { key: "1".repeat(64), name: "Riley (you)" },
  morgan: { key: "2".repeat(64), name: "Morgan Example" },
  sam: { key: "3".repeat(64), name: "Sam Example" },
  priya: { key: "4".repeat(64), name: "Priya Example" },
};
type Person = keyof typeof people;
const profiles = new Map(
  Object.values(people).map(({ key, name }) => [key, { name }]),
);
const emoji = { status: "ready", entries: [] };
const typing: readonly never[] = [];
const library = { identities: [] };
const directory = { status: "ready", channels: [] };
const session = {
  viewer: people.me.key,
  messages: {},
  outbox: { supports: () => true },
  emoji: {
    snapshot: () => emoji,
    subscribe: () => () => {},
    ensure: async () => {},
  },
  typing: { snapshot: () => typing, subscribe: () => () => {} },
  presence: {
    status: () => "unknown",
    limited: () => false,
    subscribe: () => () => {},
  },
  channels: { list: () => directory, subscribeList: () => () => {} },
  profiles: {
    snapshot: () => profiles,
    subscribe: () => () => {},
    ensure: async () => {},
  },
  agentChoices: {
    subscribe: () => () => {},
    snapshot: () => library,
  },
  directMessages: { available: false },
  media: () => undefined,
} as unknown as RelaySession;

type Example = Readonly<{
  id: string;
  from: Person;
  text: string;
  attachments?: readonly Attachment[];
}>;

const row = ({
  id,
  from,
  text,
  attachments = [],
}: Example): ChannelMessage => ({
  id,
  channelId: "review",
  authorId: people[from].key,
  createdAt: 1789290300,
  content: text,
  mentions: [],
  participants: [],
  attachments: [...attachments],
  reactions: [],
  replyCount: 0,
});

type Viewer = { items: readonly Attachment[]; index: number };
let openViewer: (viewer: Viewer) => void = () => {};

/** The real message row, as a channel draws it. */
function Message({ example }: { example: Example }) {
  const message = row(example);
  const gallery = message.attachments.filter(
    (a) => a.kind === "image" || a.kind === "video",
  );
  return (
    <conversation.ui.Message
      row={message}
      session={session}
      scope={`https://review.example.org:${people.me.key}`}
      profile={{ name: people[example.from].name }}
      media={media}
      onOpenLink={() => true}
      canOpenLink={() => true}
      onOpenMediaReview={(_id, attachment) =>
        openViewer({
          items: gallery,
          index: Math.max(
            0,
            gallery.findIndex((a) => a.url === attachment.url),
          ),
        })
      }
      day={false}
      retry={undefined}
    />
  );
}

/** One option of a question: its examples under a label, styled by `className`. */
type Option = Readonly<{
  label: string;
  today?: boolean;
  className?: string;
  width?: number;
  note?: string;
}>;

function Options({
  options,
  examples,
  children,
  after,
}: {
  options: readonly Option[];
  examples?: readonly Example[];
  children?: (option: Option) => ReactNode;
  after?: (option: Option) => ReactNode;
}) {
  return (
    <div className="options" data-count={options.length}>
      {options.map((option) => (
        <section
          key={option.label}
          aria-label={option.label}
          className={`option ${option.className ?? ""}`}
          style={option.width ? { width: option.width } : undefined}
        >
          <h3 className="text-label option-label">
            {option.label}
            {option.today && <span className="today-pill">Today</span>}
          </h3>
          {option.note && (
            <p className="text-caption text-subtle">{option.note}</p>
          )}
          <div className="messages">
            {examples?.map((example) => (
              <Message key={example.id} example={example} />
            ))}
            {children?.(option)}
          </div>
          {after?.(option)}
        </section>
      ))}
    </div>
  );
}

const many = (prefix: string, count: number) =>
  Array.from(
    { length: count },
    (_, i) => `https://${prefix}.example.org/${i + 1}`,
  );

/** Reports the heights of its option's placeholder and photo tiles. */
function TileHeights() {
  const line = useRef<HTMLParagraphElement>(null);
  const [report, setReport] = useState("");
  useEffect(() => {
    const measure = () => {
      const option = line.current?.closest(".option");
      if (!option) return;
      const heights = (selector: string) => [
        ...new Set(
          [...option.querySelectorAll<HTMLElement>(selector)].map(
            (node) => `${Math.round(node.getBoundingClientRect().height)}px`,
          ),
        ),
      ];
      setReport(
        `Placeholder tiles ${heights('[data-rail-slot="large"] > [role="status"]').join(", ")}; photo tiles ${heights('[data-rail-slot="large"] > a').join(", ")}`,
      );
    };
    const timer = setInterval(measure, 500);
    measure();
    return () => clearInterval(timer);
  }, []);
  return (
    <p ref={line} className="text-caption text-subtle">
      {report || "…"}
    </p>
  );
}

/** Counts the link cards each message in its option shows. */
function CardCounts() {
  const line = useRef<HTMLParagraphElement>(null);
  const [report, setReport] = useState("");
  useEffect(() => {
    const measure = () => {
      const option = line.current?.closest(".option");
      if (!option) return;
      setReport(
        [...option.querySelectorAll("[data-message-id]")]
          .map((message, i) => {
            const cards = [
              ...message.querySelectorAll<HTMLElement>(
                "[data-link-preview-card]",
              ),
            ];
            const shown = cards.filter((card) => !card.hidden).length;
            return `message ${i + 1}: ${shown} shown, ${cards.length - shown} hidden`;
          })
          .join(" · "),
      );
    };
    const timer = setInterval(measure, 500);
    measure();
    return () => clearInterval(timer);
  }, []);
  return (
    <p ref={line} className="text-caption text-subtle">
      Link cards: {report || "…"}
    </p>
  );
}

/** Reports whether each preview rail inside it overflows, and by how much. */
function Overflow({ children }: { children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null);
  const [report, setReport] = useState("");
  useEffect(() => {
    const node = frame.current;
    if (!node) return;
    const measure = () =>
      setReport(
        [...node.querySelectorAll<HTMLElement>(".buzz-scroll-row")]
          .map((row) =>
            row.scrollWidth > row.clientWidth + 1
              ? `overflows by ${row.scrollWidth - row.clientWidth}px`
              : "fits",
          )
          .join(" · "),
      );
    const timer = setInterval(measure, 500);
    measure();
    return () => clearInterval(timer);
  }, []);
  return (
    <div ref={frame}>
      {children}
      <p className="text-caption text-subtle overflow-report">
        Rails: {report || "…"}
      </p>
    </div>
  );
}

function Composer() {
  const [items, setItems] = useState(() =>
    [
      draft({ label: "photo", attachment: photos.landscape }),
      draft({ label: "brief", attachment: files.pdf }),
      draft(
        {
          label: "recording",
          attachment: {
            url: "https://media.example.org/Screen%20recording.mov",
            name: "Screen recording.mov",
            mime: "video/quicktime",
            kind: "video",
            size: 48_000_000,
          },
        },
        "error",
      ),
    ].map((item) =>
      // The composer's own copy when the relay gives no reason.
      item.status === "error" ? { ...item, error: "" } : item,
    ),
  );
  const [drawn, setDrawn] = useState(false);
  const text =
    "Draft notes https://example.org/blog/rail-launch and https://docs.example.org/guides/rail";
  return (
    <div className={messageStyles.composer}>
      <div className={messageStyles.composerContent}>
        <ComposerAttachments
          items={items}
          media={media}
          renderers={conversation.attachments}
          disabled={false}
          remove={(id) => setItems((xs) => xs.filter((x) => x.id !== id))}
          retry={() => {}}
          linksDrawn={drawn}
          links={
            conversation.linkPreviews && (
              <ComposerLinkPreviews
                settled={text}
                settle={() => {}}
                current={() => text}
                registry={conversation.linkPreviews}
                onOpenLink={() => true}
                onDrawn={setDrawn}
                replace={() => false}
              />
            )
          }
        />
        <p className="text-body composer-text">{text}</p>
      </div>
    </div>
  );
}

type Question = Readonly<{
  id: string;
  title: string;
  note: ReactNode;
  body: ReactNode;
}>;

const questions: readonly Question[] = [
  {
    id: "unavailable",
    title: "1. “Image unavailable” inside fill tiles",
    note: "Large-rail tiles whose image the relay can't serve, beside ones that loaded. #5108's review found the placeholder's padding made it taller than its neighbours. In today's fill tiles it is border-box, so it is exactly the tile's size (measured below): the padding now only insets the label, which matters in the narrowest, 0.6 tiles. The placeholder also draws no edge, unlike the photos beside it.",
    body: (
      <Options
        options={[
          { label: "Tighter: no padding", className: "alt-unavailable-tight" },
          { label: "4px (--space-1)", today: true },
          {
            label: "Roomier: 12px (--space-3)",
            className: "alt-unavailable-roomy",
          },
        ]}
        after={() => <TileHeights />}
        examples={[
          {
            id: "u0",
            from: "me",
            text: "This screenshot expired",
            attachments: [unavailable.narrow],
          },
          {
            id: "u1",
            from: "morgan",
            text: "Offsite photos",
            attachments: [unavailable.narrow, photos.landscape, photos.square],
          },
          {
            id: "u2",
            from: "sam",
            text: "These expired",
            attachments: [unavailable.portrait, unavailable.landscape],
          },
          {
            id: "u3",
            from: "priya",
            text: "Lone photo with text",
            attachments: [unavailable.square],
          },
        ]}
      />
    ),
  },
  {
    id: "crop",
    title: "2. Tall screenshots in a tile",
    note: "Tiles are 15rem tall and at least 0.6 wide, so a phone screenshot (~0.46) or a long capture is cropped. Centre crop cuts the status bar, title and banner; top crop keeps them.",
    body: (
      <Options
        options={[
          { label: "Centre crop", today: true },
          {
            label: "Top crop (object-position: top)",
            className: "alt-crop-top",
          },
        ]}
        examples={[
          {
            id: "c1",
            from: "morgan",
            text: "Checkout fails after the new card form",
            attachments: [tall.checkout, tall.settings, tall.inbox],
          },
          {
            id: "c2",
            from: "me",
            text: "Here's the bug",
            attachments: [tall.checkout],
          },
          {
            id: "c3",
            from: "sam",
            text: "Full-page capture and the spec",
            attachments: [tall.scroll, tall.document],
          },
        ]}
      />
    ),
  },
  {
    id: "alignment",
    title: "3. Right edge of the rail on your own messages",
    note: "Your messages sit on the right. Today the rail starts at the message body's left edge, so when the bubble is wider than the rail, the rail's right edge falls short of the bubble's. Flush right pins the rail to the right edge instead.",
    body: (
      <Options
        options={[
          { label: "Left-aligned in the body", today: true },
          { label: "Flush right", className: "alt-flush-right" },
        ]}
        examples={[
          {
            id: "a1",
            from: "me",
            text: "Here's the brief for Thursday's review. Have a look before the meeting if you can.",
            attachments: [files.pdf],
          },
          {
            id: "a2",
            from: "morgan",
            text: "Thanks! Notes from my side https://docs.example.org/guides/rail",
          },
          {
            id: "a3",
            from: "me",
            text: "Two angles from this morning's walk around the harbour and up the trail",
            attachments: [photos.landscape, photos.portrait],
          },
          {
            id: "a4",
            from: "me",
            text: "Short one https://example.org/blog/rail-launch",
          },
          {
            id: "a5",
            from: "sam",
            text: "Voice reply",
            attachments: [voice],
          },
          {
            id: "a6",
            from: "me",
            text: "Worth reading before we decide on the rail https://news.example.org/2026/12/rail",
          },
        ]}
      />
    ),
  },
  {
    id: "discoverability",
    title: "4. Finding the sideways row",
    note: (
      <>
        The rail draws no scrollbar and no arrow buttons; the next card peeking
        past the edge is the only cue. Each frame reports whether its rails
        overflow. <strong>Drag:</strong> a mouse drag scrolls and flings the
        row. <strong>Tab:</strong> each card is a stop, and focusing one should
        scroll it into view (see what was checked below). Switch Theme for dark:
        the design system's tokens switch only at the page root, so one page
        can't show both.
      </>
    ),
    body: (
      <>
        <Options
          options={[320, 480, 720].map((width) => ({
            label: `${width}px column`,
            width,
            className: "frame",
          }))}
        >
          {() => (
            <Overflow>
              <Message
                example={{
                  id: "d1",
                  from: "morgan",
                  text: `Reading list ${many("read", 4).join(" ")}`,
                }}
              />
              <Message
                example={{
                  id: "d2",
                  from: "sam",
                  text: "Album",
                  attachments: [
                    photos.landscape,
                    photos.portrait,
                    photos.square,
                    photos.dusk,
                    photos.panorama,
                  ],
                }}
              />
            </Overflow>
          )}
        </Options>
        <p className="text-body-sm question-note">
          <strong>Checked in headless Chromium and WebKit:</strong> a mouse drag
          of 250px on the 480px link row scrolls it 624px with the fling. Tab
          visits every card in order, then leaves the row. But a focused card
          that already peeks past the edge is not scrolled into view: in
          Chromium the second and fourth cards show only 9–49% while focused, at
          every width. WebKit scrolls them fully at 320 and 480px but not at
          720px. Photo tiles behave the same way.
        </p>
      </>
    ),
  },
  {
    id: "links",
    title: "5. Five-link cap, file links and empty cards",
    note: "One message each. These are today's behavior; there are no alternatives here.",
    body: (
      <Options
        options={[{ label: "Today", today: true }]}
        after={() => <CardCounts />}
        examples={[
          {
            id: "l1",
            from: "morgan",
            text: `Seven links, five cards: ${[
              "https://example.org/blog/rail-launch",
              "https://docs.example.org/guides/rail",
              "https://news.example.org/2026/12/rail",
              "https://tracker.example.org/issues/482",
              "https://design.example.org/boards/rail",
              "https://wiki.example.org/rail-faq",
              "https://status.example.org/",
            ].join(" ")}`,
          },
          {
            id: "l2",
            from: "sam",
            text: "File links get no card: https://example.org/files/q3-report.pdf https://example.org/exports/forecast.csv, a page does: https://docs.example.org/guides/rail",
          },
          {
            id: "l3",
            from: "priya",
            text: "Empty beside found: https://quiet.example.org/one https://example.org/blog/rail-launch https://quiet.example.org/two",
          },
          {
            id: "l4",
            from: "priya",
            text: "All empty keeps one: https://quiet.example.org/one https://quiet.example.org/two https://quiet.example.org/three",
          },
        ]}
      />
    ),
  },
  {
    id: "video",
    title: "6. A video beside photos, and a video alone",
    note: "Beside a photo, a video is a large-rail tile that opens the gallery (the stand-in dialog here) instead of playing. On its own it keeps its inline player.",
    body: (
      <Options
        options={[
          { label: "Video beside photos: tile, opens gallery", today: true },
          { label: "Video alone: inline player", today: true },
        ]}
      >
        {(option) =>
          option.label.startsWith("Video beside") ? (
            <Message
              example={{
                id: "v1",
                from: "morgan",
                text: "Walkthrough plus two stills",
                attachments: [photos.landscape, clip, photos.portrait],
              }}
            />
          ) : (
            <Message
              example={{
                id: "v2",
                from: "morgan",
                text: "Walkthrough",
                attachments: [clip],
              }}
            />
          )
        }
      </Options>
    ),
  },
  {
    id: "mixed",
    title: "7. Mixed rail and the composer",
    note: "A sent message with a file, a voice note and links shares the small rail: links first, then attachments. The composer leads with the draft's link cards, then its attachments; a failed upload leaves the small slot so its error, Retry and Remove fit. The unrolled copies wrap the row (fixture-only, not a design option) so every item is visible at once. Seen here: the composer's row opens scrolled to its attachments (scrollLeft 780 of 850), because the link cards draw after them and the row keeps the attachments in view, so the cards start off-screen to the left.",
    body: (
      <Options
        options={[
          { label: "Sent message", today: true },
          { label: "Sent message, unrolled", className: "unrolled" },
          { label: "Composer", today: true },
          { label: "Composer, unrolled", className: "unrolled" },
        ]}
      >
        {(option) =>
          option.label.startsWith("Composer") ? (
            <Composer />
          ) : (
            <Message
              example={{
                id: "m1",
                from: "sam",
                text: "Notes and a recap https://example.org/blog/rail-launch https://tracker.example.org/issues/482",
                attachments: [files.pdf, voice],
              }}
            />
          )
        }
      </Options>
    ),
  },
];

function MediaReviewStandIn() {
  const [viewer, setViewer] = useState<Viewer>();
  openViewer = setViewer;
  const item = viewer?.items[viewer.index];
  return (
    <Dialog
      open={!!item}
      onOpenChange={(next) => {
        if (!next) setViewer(undefined);
      }}
      title={
        viewer ? `Gallery · ${viewer.index + 1} of ${viewer.items.length}` : ""
      }
      description="Stand-in for Media Review: every photo and video in the message."
      actions={
        viewer && (
          <>
            <Button
              disabled={viewer.index === 0}
              onClick={() => setViewer({ ...viewer, index: viewer.index - 1 })}
            >
              Previous
            </Button>
            <Button
              disabled={viewer.index === viewer.items.length - 1}
              onClick={() => setViewer({ ...viewer, index: viewer.index + 1 })}
            >
              Next
            </Button>
          </>
        )
      }
    >
      {item &&
        (item.kind === "video" ? (
          <video
            className="viewer-media"
            src={media(item.url)}
            controls
            muted
          />
        ) : (
          <img className="viewer-media" src={media(item.url)} alt={item.name} />
        ))}
    </Dialog>
  );
}

const params = new URLSearchParams(location.search);

function Page() {
  const [theme, setTheme] = useState(params.get("theme") ?? "light");
  const [show, setShow] = useState(params.get("show") ?? "all");
  useEffect(() => {
    document.documentElement.dataset.colorMode = theme;
    document.documentElement.classList.toggle("dark", theme === "dark");
    const next = new URLSearchParams({ show, theme });
    history.replaceState(null, "", `?${next}`);
  }, [theme, show]);
  const shown = questions.filter((q) => show === "all" || q.id === show);
  return (
    <main className={`${channelStyles.root} page`}>
      <header className="page-header">
        <h1 className="text-title">Preview rail: open questions</h1>
        <p className="text-body text-subtle">
          Every row here is the real message row and composer from the shipped
          stack (#5189, #5192, #5207, #5216). Alternatives are fixture-only CSS
          on a wrapper; product code is unchanged. People and links are
          fictional.
        </p>
        <div className="controls">
          <Select
            label="Show"
            value={show}
            onValueChange={setShow}
            groups={[
              {
                label: "Show",
                options: [
                  { value: "all", label: "All questions" },
                  ...questions.map((q) => ({ value: q.id, label: q.title })),
                ],
              },
            ]}
          />
          <Select
            label="Theme"
            value={theme}
            onValueChange={setTheme}
            groups={[
              {
                label: "Theme",
                options: ["light", "dark"].map((v) => ({ value: v, label: v })),
              },
            ]}
          />
        </div>
      </header>
      {shown.map((q) => (
        <article key={q.id} id={q.id} className="question">
          <h2 className="text-heading">{q.title}</h2>
          <p className="text-body-sm text-subtle question-note">{q.note}</p>
          {q.body}
        </article>
      ))}
      <MediaReviewStandIn />
    </main>
  );
}

const mount = document.getElementById("root");
if (!mount) throw new Error("Missing root");
createRoot(mount).render(
  <StrictMode>
    <ToastProvider>
      <Page />
    </ToastProvider>
  </StrictMode>,
);
