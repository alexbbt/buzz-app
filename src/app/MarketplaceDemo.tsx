import { ArrowsOutIcon, PlayFilledIcon } from "../shared/design-system/icons";
import { useRef, useState } from "react";
import type { PublisherMarketplaceListing } from "../features/marketplace/publisher-catalog";
import { ImageViewer } from "../features/messages/ImageViewer";
import { MediaReviewFrame } from "../features/messages/MediaReviewFrame";
import { useMediaControls } from "../features/messages/use-media-controls";
import { VideoControls, VideoPlayer } from "../features/messages/VideoPlayer";
import { IconButton } from "../shared/design-system/ui/IconButton";
import styles from "./Settings.module.css";

export function MarketplaceDemo({
  listing: { name, artwork, demo },
  compact = false,
  title = `${name} demo`,
}: {
  listing: PublisherMarketplaceListing;
  compact?: boolean;
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [inlineFailed, setInlineFailed] = useState(false);
  const inlineStage = useRef<HTMLDivElement>(null);
  const controlsIdle = useMediaControls(
    inlineStage,
    compact ? undefined : demo,
  );
  const inlineVideo = useRef<HTMLVideoElement>(null);
  const initialTime = useRef(0);
  const frame = useRef<HTMLElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  if (compact ? !demo : !artwork && !demo) return null;

  const openViewer = () => {
    initialTime.current = inlineVideo.current?.currentTime ?? 0;
    inlineVideo.current?.pause();
    setFailed(false);
    setOpen(true);
  };

  return (
    <>
      {demo && !compact ? (
        <section
          ref={inlineStage}
          className={styles.pluginInlineDemo}
          data-controls-idle={controlsIdle || undefined}
          data-color-mode="dark"
          aria-label={title}
        >
          {inlineFailed ? (
            <a href={demo} target="_blank" rel="noreferrer">
              Open demo in browser
            </a>
          ) : (
            <>
              {/* biome-ignore lint/a11y/useMediaCaption: Catalog demo metadata has no caption track field. */}
              <video
                ref={inlineVideo}
                src={demo}
                poster={artwork}
                preload="metadata"
                playsInline
                onError={() => setInlineFailed(true)}
              />
              <VideoControls videoRef={inlineVideo} inline />
            </>
          )}
          <span className={styles.pluginInlineDemoExpand}>
            <IconButton
              ref={trigger}
              size="compact"
              variant="media"
              aria-label="Open video in media viewer"
              title="Open video in media viewer"
              icon={<ArrowsOutIcon size={16} />}
              onClick={openViewer}
            />
          </span>
        </section>
      ) : (
        <button
          ref={trigger}
          type="button"
          aria-label={demo ? `Play ${title}` : `Open ${title} image`}
          className={
            compact
              ? styles.pluginDemoThumbnail
              : "relative block w-full cursor-pointer overflow-hidden rounded-lg bg-transparent p-0"
          }
          onClick={openViewer}
        >
          {compact ? (
            <>
              {artwork && (
                <img
                  key={artwork}
                  src={artwork}
                  alt=""
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  onError={(event) => {
                    event.currentTarget.hidden = true;
                  }}
                />
              )}
              <span
                className="pointer-events-none absolute inset-0 grid place-items-center"
                aria-hidden="true"
              >
                <span className={styles.pluginDemoThumbnailPlay}>
                  <PlayFilledIcon size={14} />
                </span>
              </span>
            </>
          ) : (
            <img src={artwork} alt="" className="block w-full" />
          )}
        </button>
      )}
      {open &&
        (demo ? (
          <MediaReviewFrame
            title={title}
            label="Demo viewer"
            isVideo
            video={video}
            frame={frame}
            origin={undefined}
            restoreFocus={trigger}
            close={() => setOpen(false)}
          >
            {failed ? (
              <a href={demo} target="_blank" rel="noreferrer">
                Open demo in browser
              </a>
            ) : (
              <VideoPlayer
                source={demo}
                poster={artwork}
                initialTime={initialTime.current}
                videoRef={video}
                onTime={() => {}}
                onError={() => setFailed(true)}
              />
            )}
          </MediaReviewFrame>
        ) : (
          artwork && (
            <ImageViewer
              src={artwork}
              name={title}
              media={(url) => url}
              onClose={() => setOpen(false)}
            />
          )
        ))}
    </>
  );
}
