import { PlayFilledIcon } from "../shared/design-system/icons";
import { useRef, useState } from "react";
import type { PublisherMarketplaceListing } from "../features/marketplace/publisher-catalog";
import { ImageViewer } from "../features/messages/ImageViewer";
import { MediaReviewFrame } from "../features/messages/MediaReviewFrame";
import { VideoPlayer } from "../features/messages/VideoPlayer";
import styles from "./Settings.module.css";

export function MarketplaceDemo({
  listing: { name, artwork, demo },
}: {
  listing: PublisherMarketplaceListing;
}) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const frame = useRef<HTMLElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  if (!artwork && !demo) return null;
  const title = `${name} demo`;

  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-label={demo ? `Play ${title}` : `Open ${title} image`}
        className="relative block w-full cursor-pointer overflow-hidden rounded-lg bg-transparent p-0"
        onClick={() => {
          setFailed(false);
          setOpen(true);
        }}
      >
        {artwork ? (
          <>
            <img src={artwork} alt="" className="block w-full" />
            {demo && (
              <span
                className={`pointer-events-none absolute inset-0 grid place-items-center ${styles.pluginDemoScrim}`}
                aria-hidden="true"
              >
                <PlayFilledIcon size={24} />
              </span>
            )}
          </>
        ) : (
          "Play demo"
        )}
      </button>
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
