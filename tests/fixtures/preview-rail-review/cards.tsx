import { useEffect, useLayoutEffect, useState } from "react";
import type { Loader, Page } from "../../../src/bundled/link-previews/loader";
import type { DraftLinkPreviewProps } from "../../../src/features/conversation/contracts";
import { SmallCard } from "../../../src/features/messages/SmallCard";
import type { ChannelMessage } from "../../../src/features/relay/contracts";
import {
  GlobeIcon,
  ListChecksIcon,
  PlayFilledIcon,
} from "../../../src/shared/design-system/icons";
import { ContentCard } from "../../../src/shared/design-system/ui/ContentCard";

// Fixture-only cards. The product has no large web card, video embed or poll;
// these stand in for what plugins would draw, using the shared card surfaces.

export type CardProps = DraftLinkPreviewProps & { loader: Loader };

/** The page, read and reported as the bundled web card does. */
function usePage({ url, report, loader }: CardProps) {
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
  return page;
}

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

const hostOf = (url: string) => new URL(url).hostname;

/** A web card at large-tile height: the page's picture over its title and
 * site. Without a picture, a globe fills the picture's place. */
export function LargeLinkCard(props: CardProps) {
  const { url, open, loader } = props;
  const page = usePage(props);
  const image = useImage(loader, page?.image);
  const host = hostOf(url);
  return (
    <ContentCard
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      data-large-link-card=""
      aria-busy={page === undefined || undefined}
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

const duration = "4:12";

/** A video site's card: its thumbnail, title and length. Small uses the
 * host's small card; large shows the thumbnail with a play mark. */
export function VideoEmbedCard(
  props: CardProps & { size?: "small" | "large" | undefined },
) {
  const { url, open, loader, size } = props;
  const page = usePage(props);
  const image = useImage(loader, page?.image);
  const site = page?.siteName ?? hostOf(url);
  if (size !== "large")
    return (
      <span className="video-embed-small">
        <SmallCard
          url={url}
          open={open}
          loading={page === undefined}
          image={image}
          icon={<PlayFilledIcon size={20} aria-hidden="true" />}
          title={page?.title ?? url}
          caption={`${site} · ${duration}`}
        />
        {image && (
          <span className="video-embed-badge" aria-hidden="true">
            <PlayFilledIcon size={12} />
          </span>
        )}
      </span>
    );
  return (
    <ContentCard
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      data-large-link-card=""
      aria-busy={page === undefined || undefined}
      onClick={(event) => {
        if (open()) event.preventDefault();
      }}
    >
      <span className="large-link-picture video-embed-picture">
        {image && <img src={image} alt="" />}
        <span className="video-embed-play" aria-hidden="true">
          <PlayFilledIcon size={22} />
        </span>
        <span className="video-embed-length text-caption">{duration}</span>
      </span>
      <span className="large-link-title text-label">
        {page?.title ?? url.replace(/^https:\/\//, "")}
      </span>
      <span className="large-link-caption text-caption text-subtle">
        {site} · {hostOf(url)}
      </span>
    </ContentCard>
  );
}

const choices = [
  { label: "Harbour Noodle Bar", votes: 7 },
  { label: "Pier Taqueria", votes: 4 },
  { label: "Either is fine", votes: 1 },
];

/** A poll a plugin draws as the whole message, in place of its text. */
export function PollCard({ message }: { message: ChannelMessage }) {
  const question = message.content.replace(/\s*https:\/\/\S+/g, "").trim();
  const total = choices.reduce((sum, { votes }) => sum + votes, 0);
  return (
    <div className="poll-card" data-poll-card="">
      <span className="poll-heading text-caption text-subtle">
        <ListChecksIcon size={14} aria-hidden="true" /> Poll
      </span>
      <span className="text-label">{question}</span>
      <ul className="poll-choices">
        {choices.map(({ label, votes }) => (
          <li key={label} className="poll-choice text-body-sm">
            <span
              className="poll-bar"
              style={{ width: `${(votes / total) * 100}%` }}
            />
            <span className="poll-label">{label}</span>
            <span className="poll-votes text-subtle">{votes}</span>
          </li>
        ))}
      </ul>
      <span className="text-caption text-subtle">
        {total} votes · closes Friday
      </span>
    </div>
  );
}
