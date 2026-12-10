// Checks the default view's masonry panels at each width: rows fill the box,
// the box is the large rail's height, "+N" counts the photos with no tile,
// tiles show no white bands, and the first painted frame already has the final
// layout. Then checks that resizing relays it and "+N" opens the gallery.
// Usage: bin/node tests/fixtures/preview-rail-review/check-masonry.mjs <out dir>
import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { watchPageErrors } from "../../browser/page-errors.mjs";

const out = process.argv[2] ?? "/tmp/preview-rail-review";
const origin = process.env.ORIGIN ?? "http://127.0.0.1:1447";
const url =
  process.env.URL ?? `${origin}/tests/fixtures/preview-rail-review.html`;
const widths = [1200, 880, 600, 420, 340];
await mkdir(out, { recursive: true });

// Before every frame, records each masonry box's tiles the first time the box
// is in the DOM, which is what that frame paints.
const recordFirstFrame = () => {
  window.firstFrame = {};
  const tiles = (box) =>
    [...box.querySelectorAll(".masonry-tile")].map((tile) => {
      const r = tile.getBoundingClientRect();
      return [r.left, r.top, r.width, r.height].map((v) => Math.round(v * 8));
    });
  const frame = () => {
    for (const box of document.querySelectorAll(".masonry")) {
      const panel = box.closest("section")?.ariaLabel;
      if (panel && !(panel in window.firstFrame))
        window.firstFrame[panel] = JSON.stringify(tiles(box));
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
};

const measure = () =>
  [...document.querySelectorAll(".masonry-panel")].map((panel) => {
    const box = panel.querySelector(".masonry");
    const b = box.getBoundingClientRect();
    const rem = Number.parseFloat(
      getComputedStyle(document.documentElement).fontSize,
    );
    const rows = [...box.querySelectorAll(".masonry-row")].map((row) => {
      const tiles = [...row.querySelectorAll(".masonry-tile")].map((t) =>
        t.getBoundingClientRect(),
      );
      const first = tiles[0];
      const last = tiles.at(-1);
      return {
        tiles: tiles.length,
        height: first.height,
        left: first.left - b.left,
        right: b.right - last.right,
        gaps: tiles.slice(1).map((t, i) => t.left - tiles[i].right),
      };
    });
    // A white band is any part of a tile its picture doesn't cover.
    const bands = [...box.querySelectorAll(".masonry-tile")].filter((tile) => {
      const t = tile.getBoundingClientRect();
      const img = tile.querySelector("img");
      if (!img?.complete || !img.naturalWidth) return true;
      const i = img.getBoundingClientRect();
      return (
        Math.abs(i.left - t.left) > 0.5 ||
        Math.abs(i.top - t.top) > 0.5 ||
        Math.abs(i.width - t.width) > 0.5 ||
        Math.abs(i.height - t.height) > 0.5 ||
        getComputedStyle(img).objectFit !== "cover"
      );
    }).length;
    const shown = rows.reduce((n, row) => n + row.tiles, 0);
    const count = Number.parseInt(panel.ariaLabel, 10);
    const overlays = [...box.querySelectorAll(".masonry-tile")]
      .map((tile, i) => [i, tile.textContent.trim()])
      .filter(([, text]) => text);
    return {
      panel: panel.ariaLabel,
      width: b.width,
      heightRem: b.height / rem,
      rows,
      shown,
      hidden: count - shown,
      overlays,
      bands,
      first: window.firstFrame[panel.ariaLabel],
      final: JSON.stringify(
        [...box.querySelectorAll(".masonry-tile")].map((tile) => {
          const r = tile.getBoundingClientRect();
          return [r.left, r.top, r.width, r.height].map((v) =>
            Math.round(v * 8),
          );
        }),
      ),
    };
  });

/** Each row fills the box (a single row may end short at its end edge),
 * with 2px between tiles. */
const rowProblems = (rows) =>
  rows.flatMap((r) => [
    ...(Math.abs(r.right) > 0.5 ? [`row ends ${r.right}px short`] : []),
    ...(rows.length > 1 && Math.abs(r.left) > 0.5
      ? [`row starts ${r.left}px in`]
      : []),
    ...(r.gaps.some((g) => Math.abs(g - 2) > 0.5)
      ? [`gaps ${r.gaps.join(",")}`]
      : []),
  ]);

const verdict = (m) => {
  const problems = rowProblems(m.rows);
  if (Math.abs(m.heightRem - 15) > 0.01) problems.push(`box ${m.heightRem}rem`);
  const rowHeights = m.rows.map((r) => r.height);
  const want = m.rows.length === 1 ? [240] : [119, 119];
  if (rowHeights.some((h, i) => Math.abs(h - want[i]) > 0.1))
    problems.push(`rows ${rowHeights.join("/")}px`);
  const expected = m.hidden ? [[m.shown - 1, `+${m.hidden}`]] : [];
  if (JSON.stringify(m.overlays) !== JSON.stringify(expected))
    problems.push(`overlays ${JSON.stringify(m.overlays)}`);
  if (m.bands) problems.push(`${m.bands} tiles with bands`);
  if (m.first !== m.final) problems.push("first frame differs");
  return problems;
};

const frames = () =>
  new Promise((done) =>
    requestAnimationFrame(() => requestAnimationFrame(done)),
  );

/** Records every change to the layout itself, its rows, tiles and their
 * sizes, until `layoutChanges`. Pictures inside the tiles may still decode. */
const watchLayout = () => {
  window.layoutChanges = [];
  window.layoutWatch = new MutationObserver((records) => {
    for (const r of records)
      window.layoutChanges.push(`${r.type} on ${r.target.className}`);
  });
  for (const node of document.querySelectorAll(
    ".masonry, .masonry-row, .masonry-tile",
  ))
    window.layoutWatch.observe(node, {
      childList: true,
      attributeFilter: ["style"],
    });
};
const layoutChanges = async () => {
  await new Promise((done) =>
    requestAnimationFrame(() => requestAnimationFrame(done)),
  );
  window.layoutWatch.disconnect();
  return window.layoutChanges;
};

const browser = await chromium.launch();
let failed = false;
for (const width of widths) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  const errors = watchPageErrors(page);
  const bad = [];
  page.on("console", (m) => m.type() === "error" && bad.push(m.text()));
  page.on(
    "response",
    (r) => r.status() >= 400 && bad.push(`${r.status()} ${r.url()}`),
  );
  page.on("requestfailed", (r) => bad.push(`failed ${r.url()}`));
  await page.addInitScript(recordFirstFrame);
  await page.goto(url);
  await page.locator(".masonry-panel").first().waitFor();
  // Everything in view, so no image waits on lazy loading.
  const height = await page.evaluate(
    () => document.documentElement.scrollHeight,
  );
  await page.setViewportSize({ width, height });
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll(".masonry img")].every(
        (img) => img.complete && img.naturalWidth > 0,
      ) && document.querySelectorAll(".masonry img").length > 0,
  );
  // A height change alone must not touch the layout.
  await page.evaluate(watchLayout);
  await page.setViewportSize({ width, height: height + 300 });
  const relaid = await page.evaluate(layoutChanges);
  const results = await page.evaluate(measure);
  for (const m of results) {
    const problems = verdict(m);
    failed ||= problems.length > 0;
    console.log(
      `${width} ${m.panel.padEnd(9)} box ${m.width.toFixed(1)}px, ${m.rows.map((r) => r.tiles).join("+")} tiles${m.hidden ? `, +${m.hidden}` : ""}: ${problems.length ? problems.join("; ") : "ok"}`,
    );
  }
  bad.push(...errors.unexplained().map((e) => `pageerror: ${e}`));
  if (relaid.length)
    bad.push(`height-only change relaid: ${relaid.join(", ")}`);
  if (bad.length) failed = true;
  console.log(
    `${width} ${bad.length ? bad.join("\n") : "no console errors, no failed requests, no relayout on height change"}`,
  );
  await page.screenshot({
    path: `${out}/masonry-${width}.png`,
    fullPage: true,
  });
  await page.close();
}

// Live resize: "+N" follows the width, and opens the gallery at its photo.
const page = await browser.newPage({ viewport: { width: 1200, height: 3000 } });
await page.goto(url);
const ten = page.locator('section[aria-label="10 photos"]');
await ten.locator(".masonry-tile").first().waitFor();
const overlay = () =>
  ten.evaluate((s) => {
    const tiles = [...s.querySelectorAll(".masonry-tile")];
    return `${tiles.length} tiles, ${tiles.at(-1).textContent.trim() || "no +N"}`;
  });
const steps = [];
for (const width of [1200, 600, 340, 880]) {
  await page.setViewportSize({ width, height: 3000 });
  await page.evaluate(frames);
  steps.push(`${width}: ${await overlay()}`);
}
console.log(`resize 10 photos → ${steps.join(" → ")}`);
await page.setViewportSize({ width: 600, height: 3000 });
await page.waitForFunction(() =>
  [
    ...document.querySelectorAll(
      'section[aria-label="10 photos"] .masonry-tile',
    ),
  ]
    .at(-1)
    ?.textContent.includes("+"),
);
const lastTile = ten.locator(".masonry-tile").last();
const lastLabel = await lastTile.locator("a").getAttribute("aria-label");
await lastTile.click();
const title = await page
  .getByRole("dialog")
  .locator("h2")
  .first()
  .textContent();
console.log(`click +N (${lastLabel}) → ${title}`);
await browser.close();
console.log(failed ? "FAILED" : "all checks passed");
