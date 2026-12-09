import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Loader, Page } from "../../../src/bundled/link-previews/loader";
import type { DraftLinkPreviewProps } from "../../../src/features/conversation/contracts";
import { LinkPreviews } from "../../../src/features/messages/LinkPreviews";
import { MessageAttachments } from "../../../src/features/messages/MessageAttachments";
import { GlobeIcon } from "../../../src/shared/design-system/icons";
import { ContentCard } from "../../../src/shared/design-system/ui/ContentCard";
import { landscapes, media } from "./data";
import { conversation, makeConversation } from "./plugins";
import { type Example, Message, openMedia, row, session } from "./session";

/** The page's picture, as the bundled card loads it. */
function useImage(loader: Loader, image: string | undefined) {
  const [loaded, setLoaded] = useState<{ image: string; src: string | null }>();
  useEffect(() => {
    if (!image) return;
    let live = true;
    const lease = loader.image(image);
    void lease.src.then((src) => live && setLoaded({ image, src }));
    return () => {
      live = false;
      lease.release();
    };
  }, [loader, image]);
  if (!image) return undefined;
  return (
    (loaded?.image === image ? loaded.src : loader.peekImage(image)) ??
    undefined
  );
}

/** Fixture-only: a web card at large-tile height, its picture over the
 * title and site. It reports found and empty as the bundled card does, so the
 * host hides empty ones the same way, and keeps its size while loading. */
function LargeLinkCard({
  url,
  open,
  report,
  loader,
}: DraftLinkPreviewProps & { loader: Loader }) {
  const [page, setPage] = useState<Page | null | undefined>(() =>
    loader.peek(url),
  );
  useEffect(() => {
    let live = true;
    const lease = loader.page(url);
    void lease.value.then((found) => live && setPage(found));
    return () => {
      live = false;
      lease.release();
    };
  }, [loader, url]);
  useLayoutEffect(() => {
    report?.(
      page === undefined
        ? "loading"
        : page?.description || page?.image
          ? "found"
          : "empty",
    );
  }, [report, page]);
  const image = useImage(loader, page?.image);
  const host = new URL(url).hostname;
  return (
    <ContentCard
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      data-large-link-card=""
      onClick={(event) => {
        if (open()) event.preventDefault();
      }}
    >
      <span className="large-link-picture">
        {image ? (
          <img src={image} alt="" />
        ) : (
          <GlobeIcon size={24} aria-hidden="true" />
        )}
      </span>
      <span className="large-link-title text-label">
        {page?.title ?? url.replace(/^https:\/\//, "")}
      </span>
      <span className="large-link-caption text-caption text-subtle">
        {page?.siteName ? `${page.siteName} · ${host}` : host}
      </span>
    </ContentCard>
  );
}

/** Web cards that declare themselves media at the usual 1.91:1 share-image
 * shape, so a message of them and photos gets the one large rail. */
const largeConversation = makeConversation({
  aspect: 1.91,
  Card: LargeLinkCard,
});

const links = [
  "https://daily.example.org/2026/12/09/waterfront-transit-line",
  "https://times.example.org/business/port-strike-ends",
  "https://science.example.org/oceans/gliders-map-deep-currents",
  "https://herald.example.org/local/storm-recovery",
  "https://post.example.org/world/summit-talks",
  "https://gazette.example.org/sports/finals-recap",
  "https://journal.example.org/tech/battery-plant-opens",
];
const text = `Catching up on the news from the trip ${links.join(" ")}`;
const message: Example = {
  id: "photos-links",
  from: "me",
  text,
  attachments: landscapes,
};

/** Option 1, fixture-only: the row draws its text and small link rail, then
 * the large photo rail the row would draw for the photos alone goes right
 * under it, built from the same LinkPreviews and MessageAttachments. */
function TwoRows() {
  const frame = useRef<HTMLDivElement>(null);
  const [host, setHost] = useState<HTMLElement>();
  useLayoutEffect(() => {
    let slot: HTMLElement | undefined;
    const place = () => {
      const rail = frame.current?.querySelector("[data-link-previews]");
      if (!rail || slot) return;
      slot = document.createElement("div");
      slot.className = "second-rail";
      rail.after(slot);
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
  const full = row(message);
  const textOnly = { ...message, attachments: [] };
  return (
    <div ref={frame}>
      <Message example={textOnly} />
      {host &&
        createPortal(
          <LinkPreviews
            links={[]}
            messageId={full.id}
            registry={undefined}
            onOpenLink={() => true}
            size="large"
            label={`${landscapes.length} images`}
            attachments={[
              <MessageAttachments
                key="media"
                row={full}
                groups={[landscapes]}
                drawn={() => false}
                session={session}
                extensions={conversation}
                media={media}
                onOpenLink={() => true}
                onOpenMediaReview={(_id, attachment) =>
                  openMedia(landscapes, attachment)
                }
                layout="rail"
              />,
            ]}
          />,
          host,
        )}
    </div>
  );
}

const layouts = [
  {
    id: "two-rows",
    label: "1. Two rows: small link rail, then the large photo rail",
    render: () => <TwoRows />,
  },
  {
    id: "one-rail",
    label: "2. One large rail: link cards at tile height, then photos",
    render: () => (
      <Message example={message} conversation={largeConversation} />
    ),
  },
  {
    id: "today",
    label: "3. Today: small link rail, photos in the 2×2 grid",
    today: true,
    render: () => <Message example={message} />,
  },
];

/** One own message with 7 news links and 10 photos, in three layouts at two
 * conversation widths. */
export function MixedOptions() {
  return (
    <>
      {[880, 480].map((width) => (
        <div key={width} className="mixed-width">
          <h3 className="text-label">{width}px conversation</h3>
          <div className="mixed-layouts" data-width={width}>
            {layouts.map((layout) => (
              <section
                key={layout.id}
                id={`mixed-${layout.id}-${width}`}
                aria-label={`${layout.label}, ${width}px`}
                className="option mixed-frame align-end"
                style={{ width }}
              >
                <h4 className="text-label option-label">
                  {layout.label}
                  {layout.today && <span className="today-pill">Today</span>}
                </h4>
                <p className="text-caption text-subtle">
                  Rails aligned to the bubble's end with{" "}
                  <code>justify-content: safe flex-end</code> (landing in 5a).
                </p>
                <div className="messages">{layout.render()}</div>
              </section>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}
