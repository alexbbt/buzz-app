import { useRef, useState, useSyncExternalStore } from "react";
import { resolveMatch } from "../../../src/plugins/contributions";
import { AttachmentView } from "../../../src/features/conversation/AttachmentView";
import { contributionKey } from "../../../src/features/conversation/ContributionBoundary";
import type {
  AttachmentRenderer,
  ContributionReader,
  LinkPreviewContent,
  LinkPreviewRenderer,
} from "../../../src/features/conversation/contracts";
import type { Attachment } from "../../../src/features/relay/contracts";
import { AudioAttachment } from "../../../src/features/messages/AudioAttachment";
import { FileAttachment } from "../../../src/features/messages/FileAttachment";
import { previewCards } from "../../../src/features/messages/preview-links";
import { VoiceNoteCard } from "../../../src/bundled/voice-notes/VoiceNoteCard";
import { ScrollRow } from "../../../src/shared/design-system/ui/ScrollRow";
import { IconButton } from "../../../src/shared/design-system/ui/IconButton";
import { PlayFilledIcon, XIcon } from "../../../src/shared/design-system/icons";

/**
 * Prototype of a core preview rail: one ScrollRow per message holding its
 * attachments, then its link cards. Large when every item is media, small
 * otherwise. Not product code; it reuses product pieces where they exist.
 */

export type RailSize = "small" | "large";
const isMedia = (a: Attachment) => a.kind === "image" || a.kind === "video";

/** Decided from what the message names, never from what loads, so the size
 * cannot flip after the first frame. */
export function railSize(
  attachments: readonly Attachment[],
  links: number,
): RailSize {
  return links === 0 && attachments.length > 0 && attachments.every(isMedia)
    ? "large"
    : "small";
}

/** The sender's shape, held between 9:16 and 21:9 like a tiled row. */
function ratio(a: Attachment) {
  const { width, height } = a.dimensions ?? {};
  const shape = width && height ? width / height : 1;
  return Math.min(21 / 9, Math.max(9 / 16, shape));
}

export function MessageRail({
  content,
  attachments,
  messageId,
  renderers,
  linkPreviews,
  media,
  onOpenMedia,
  onOpenLink,
  onRemove,
  slots,
}: {
  content: string;
  attachments: readonly Attachment[];
  /** Absent in the composer. */
  messageId?: string | undefined;
  renderers: ContributionReader<AttachmentRenderer>;
  linkPreviews: ContributionReader<LinkPreviewRenderer>;
  media(url: string): string | undefined;
  onOpenMedia(items: readonly Attachment[], index: number): void;
  onOpenLink(url: string): boolean;
  onRemove?: ((url: string) => void) | undefined;
  slots: "fixed" | "grow";
}) {
  const links = previewCards(
    content,
    attachments.map((a) => a.url),
  );
  if (!attachments.length && !links.length) return null;
  const size = railSize(attachments, links.length);
  const gallery = attachments.filter(isMedia);
  return (
    <ScrollRow
      className="rail"
      data-size={size}
      data-slots={slots}
      role="group"
      aria-label="Attachments and link previews"
    >
      {attachments.map((attachment) => {
        const source = media(attachment.url);
        const remove = onRemove && (
          <span className="rail-remove">
            <IconButton
              variant="media"
              size="xs"
              aria-label={`Remove ${attachment.name ?? "attachment"}`}
              icon={<XIcon />}
              onClick={() => onRemove(attachment.url)}
            />
          </span>
        );
        if (isMedia(attachment)) {
          const index = gallery.indexOf(attachment);
          return (
            <div
              key={attachment.url}
              className="rail-item rail-media"
              style={{ "--ratio": ratio(attachment) } as React.CSSProperties}
            >
              <button
                type="button"
                aria-label={`Open ${attachment.kind} ${index + 1} of ${gallery.length} in Media Review`}
                onClick={() => onOpenMedia(gallery, index)}
              >
                {attachment.kind === "video" ? (
                  <>
                    <video src={`${source}#t=0.1`} muted preload="metadata" />
                    <span className="rail-play" aria-hidden="true">
                      <PlayFilledIcon size={size === "large" ? 20 : 14} />
                    </span>
                  </>
                ) : (
                  <img src={source} alt="" />
                )}
              </button>
              {remove}
            </div>
          );
        }
        if (attachment.kind === "audio" && source)
          return (
            <div key={attachment.url} className="rail-item rail-card">
              {attachment.voiceNote ? (
                <VoiceNoteCard
                  source={source}
                  duration={attachment.duration ?? 0}
                  waveform={attachment.waveform ?? []}
                  {...(onRemove
                    ? { onRemove: () => onRemove(attachment.url) }
                    : {})}
                />
              ) : (
                <AudioAttachment attachment={attachment} source={source} />
              )}
              {attachment.voiceNote ? null : remove}
            </div>
          );
        return (
          <div key={attachment.url} className="rail-item rail-card">
            <AttachmentView
              registry={renderers}
              attachment={attachment}
              source={source ?? attachment.url}
              placement={messageId === undefined ? "composer" : "message"}
              FileCard={FileAttachment}
              fallback={
                <FileAttachment
                  attachment={attachment}
                  source={source}
                  onOpenLink={onOpenLink}
                />
              }
            />
            {remove}
          </div>
        );
      })}
      <LinkCards
        links={links.map((link) => link.url)}
        registry={linkPreviews}
        messageId={messageId}
        onOpenLink={onOpenLink}
      />
    </ScrollRow>
  );
}

/** The link cards, with #5099's rule: hide empty cards beside one that found
 * something, and keep only the first when all are empty. */
function LinkCards({
  links,
  registry,
  messageId,
  onOpenLink,
}: {
  links: readonly string[];
  registry: ContributionReader<LinkPreviewRenderer>;
  messageId: string | undefined;
  onOpenLink(url: string): boolean;
}) {
  const renderers = useSyncExternalStore(
    registry.subscribe,
    registry.snapshot,
    registry.snapshot,
  );
  const [contents, setContents] = useState<
    ReadonlyMap<string, LinkPreviewContent>
  >(() => new Map());
  const reporters = useRef(
    new Map<string, (content: LinkPreviewContent) => void>(),
  );
  const reporter = (id: string) => {
    let report = reporters.current.get(id);
    if (!report) {
      report = (content) =>
        setContents((all) =>
          all.get(id) === content ? all : new Map(all).set(id, content),
        );
      reporters.current.set(id, report);
    }
    return report;
  };
  const cards = links.flatMap((url) => {
    const renderer = resolveMatch(renderers, url);
    return renderer && (messageId !== undefined || renderer.drafts)
      ? [{ url, renderer, id: `${contributionKey(renderer)}:${url}` }]
      : [];
  });
  const shown = cards.map(({ id }) => contents.get(id) ?? "found");
  const found = shown.includes("found");
  const firstEmpty = cards[shown.indexOf("empty")]?.id;
  return cards.map(({ url, renderer, id }, index) => {
    const Preview = renderer.component;
    const hidden = shown[index] === "empty" && (found || id !== firstEmpty);
    return (
      <div key={id} className="rail-item rail-link" hidden={hidden}>
        <Preview
          url={url}
          messageId={messageId as string}
          open={() => onOpenLink(url)}
          report={reporter(id)}
        />
      </div>
    );
  });
}
