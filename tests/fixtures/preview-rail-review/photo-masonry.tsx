import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { AttachmentImage } from "../../../src/features/messages/AttachmentImage";
import { tileRatio } from "../../../src/features/messages/rail-size";
import type { Attachment } from "../../../src/features/relay/contracts";
import { media } from "./data";
import { masonry } from "./masonry";
import { openMedia, session } from "./session";

type Box = Readonly<{ width: number; height: number; gap: number }>;

/** Lays out `ratios` in the returned ref's box. The box's CSS sets its height
 * and gap; its width decides the layout, so the layout changes only when the
 * width does. Measured before paint, so the first frame is already laid out. */
function useMasonry(ratios: readonly number[], maxRows: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<Box>();
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => {
      // Fractional, unlike clientWidth, so rows fill the box to the pixel.
      const { width, height } = node.getBoundingClientRect();
      const gap = Number.parseFloat(getComputedStyle(node).rowGap) || 0;
      setBox((last) => (last?.width === width ? last : { width, height, gap }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const layout = useMemo(
    () =>
      box &&
      masonry(ratios, box.width, { height: box.height, gap: box.gap, maxRows }),
    [ratios, box, maxRows],
  );
  return { ref, layout };
}

/** A message's photos as one full-height row, or two justified rows with the
 * photos that don't fit counted on the last tile. */
export function PhotoMasonry({
  items,
  own,
}: Readonly<{
  items: readonly Attachment[];
  own: boolean;
}>) {
  const ratios = useMemo(() => items.map(tileRatio), [items]);
  const { ref, layout } = useMasonry(ratios, 2);
  const last = items.length - (layout?.hidden ?? 0) - 1;
  return (
    // biome-ignore lint/a11y/useSemanticElements: matches the row's image group.
    <div
      ref={ref}
      className="masonry"
      role="group"
      aria-label={`${items.length} images`}
      data-align={own ? "end" : "start"}
    >
      {layout?.rows.map((row) => (
        <div
          key={row.indexes[0]}
          className="masonry-row"
          style={{ height: row.height }}
        >
          {row.indexes.map((index, column) => {
            const item = items[index];
            if (!item) return null;
            return (
              <div
                key={item.url}
                className="masonry-tile"
                // The large rail tile's crop rules: cover, no margin.
                data-rail-slot="large"
                style={{ width: row.widths[column] }}
              >
                <AttachmentImage
                  attachment={item}
                  session={session}
                  source={media(item.url)}
                  compact
                  fill
                  overlayCount={index === last ? layout.hidden : 0}
                  label={`Open image ${index + 1} of ${items.length}`}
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
