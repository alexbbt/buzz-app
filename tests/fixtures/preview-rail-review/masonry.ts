/** Lays out photos as one row at full height when they all fit, otherwise as
 * justified rows of a fixed height. No DOM access, so it can be tested as is. */

export type MasonryOptions = Readonly<{
  /** The whole layout's height: one full-height row, or the rows and their
   * gaps together. */
  height: number;
  gap: number;
  maxRows: number;
}>;

export type MasonryRow = Readonly<{
  /** Indexes into the ratios, in order. */
  indexes: readonly number[];
  height: number;
  widths: readonly number[];
}>;

export type MasonryLayout = Readonly<{
  rows: readonly MasonryRow[];
  /** How many photos, from the end, have no tile. */
  hidden: number;
}>;

const sum = (values: readonly number[]) =>
  values.reduce((total, value) => total + value, 0);

const range = (start: number, end: number) =>
  Array.from({ length: end - start }, (_, i) => start + i);

/** Each photo at the row's `height` (here a row's, not the layout's) and its own ratio, scaled together so the
 * row's tiles and gaps fill `width` exactly. */
function justify(
  ratios: readonly number[],
  indexes: readonly number[],
  width: number,
  { height, gap }: Pick<MasonryOptions, "height" | "gap">,
): MasonryRow & { scale: number } {
  const natural = indexes.map((index) => (ratios[index] ?? 1) * height);
  const scale = (width - gap * (indexes.length - 1)) / sum(natural);
  return {
    indexes,
    height,
    widths: natural.map((w) => w * scale),
    scale,
  };
}

/** How far a set of rows strays from its photos' own shapes: the worst row's
 * stretch or squeeze, on a log scale so either way counts the same. */
const strain = (rows: readonly { scale: number }[]) =>
  Math.max(...rows.map(({ scale }) => Math.abs(Math.log(scale))));

/** The set of rows that strays least; the first of equals. */
const least = <Rows extends readonly { scale: number }[]>(
  options: readonly Rows[],
) =>
  options.reduce((best, rows) => (strain(rows) < strain(best) ? rows : best));

/** Every way to cut `indexes` into `count` runs, in order, none empty. */
function splits(indexes: readonly number[], count: number): number[][][] {
  if (count === 1) return [[[...indexes]]];
  return range(1, indexes.length - count + 2).flatMap((cut) =>
    splits(indexes.slice(cut), count - 1).map((rest) => [
      indexes.slice(0, cut),
      ...rest,
    ]),
  );
}

/** The fewest-strain rows for the first `shown` photos. */
function bestRows(
  ratios: readonly number[],
  shown: number,
  width: number,
  { height, gap, maxRows }: MasonryOptions,
) {
  const count = Math.min(maxRows, shown);
  const rowHeight = (height - gap * (count - 1)) / count;
  return least(
    splits(range(0, shown), count).map((runs) =>
      runs.map((run) =>
        justify(ratios, run, width, { height: rowHeight, gap }),
      ),
    ),
  );
}

const strip = ({ indexes, height, widths }: MasonryRow): MasonryRow => ({
  indexes,
  height,
  widths,
});

/** All the photos in one full-height row. Never stretched: a row narrower
 * than the space keeps its photos' widths and sits at its start or end. */
function oneRow(
  ratios: readonly number[],
  width: number,
  { height, gap }: MasonryOptions,
) {
  const indexes = range(0, ratios.length);
  const natural = ratios.map((ratio) => ratio * height);
  if (sum(natural) + gap * (ratios.length - 1) <= width)
    return [{ indexes, height, widths: natural, scale: 1 }];
  return [justify(ratios, indexes, width, { height, gap })];
}

/** How far a row may scale its photos before folding a photo into "+N", or
 * a second row, beats cropping further. */
const tolerance = Math.log(1.3);

const shownIn = (rows: readonly MasonryRow[]) =>
  sum(rows.map((row) => row.indexes.length));

/** One full-height row if it fits, otherwise the rows that show the most
 * photos within the tolerance: more photos squeeze the rows, fewer stretch
 * them. A few photos too wide for one row, but too few to fill two, squeeze
 * into one. When nothing is within the tolerance, whatever strays least. */
export function masonry(
  ratios: readonly number[],
  width: number,
  options: MasonryOptions,
): MasonryLayout {
  const candidates = [
    oneRow(ratios, width, options),
    ...range(options.maxRows, ratios.length + 1).map((shown) =>
      bestRows(ratios, shown, width, options),
    ),
  ];
  const within = candidates.filter((rows) => strain(rows) <= tolerance);
  const most = Math.max(...within.map(shownIn));
  const best = least(
    within.length
      ? within.filter((rows) => shownIn(rows) === most)
      : candidates,
  );
  return { rows: best.map(strip), hidden: ratios.length - shownIn(best) };
}
