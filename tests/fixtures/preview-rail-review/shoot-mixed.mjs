// Screenshots each layout of "Photos and links in one message" at each width.
// Usage: bin/node tests/fixtures/preview-rail-review/shoot-mixed.mjs <out dir>
import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { watchPageErrors } from "../../browser/page-errors.mjs";

const out = process.argv[2] ?? "/tmp/preview-rail-review";
const origin = process.env.ORIGIN ?? "http://127.0.0.1:1447";
await mkdir(out, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: 1600, height: 1000 },
});
const problems = [];
page.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning")
    problems.push(`${m.type()}: ${m.text()}`);
});
const errors = watchPageErrors(page);
await page.goto(
  `${origin}/tests/fixtures/preview-rail-review.html?show=photos-links&theme=light`,
);
// Ready once each layout shows its two found link cards' pictures (the empty
// cards are hidden by then) and every image inside the frame has decoded.
// Photos scrolled out of the rail load lazily, so they don't count.
await page.waitForFunction(
  () =>
    [...document.querySelectorAll(".mixed-frame")].every((frame) => {
      const box = frame.getBoundingClientRect();
      const shown = [...frame.querySelectorAll("img")].filter((img) => {
        const r = img.getBoundingClientRect();
        return r.left < box.right && r.right > box.left;
      });
      return (
        frame.querySelectorAll('a[href*=".example.org/"] img').length === 2 &&
        shown.every((img) => img.complete && img.naturalWidth > 0)
      );
    }),
  undefined,
  { timeout: 60000 },
);
const paths = [];
for (const width of [880, 480])
  for (const id of ["two-rows", "one-rail", "today"]) {
    const path = `${out}/mixed-options-${id}-${width}.png`;
    await page.locator(`#mixed-${id}-${width}`).screenshot({ path });
    paths.push(path);
  }
console.log(paths.join("\n"));
problems.push(...errors.unexplained().map((e) => `pageerror: ${e}`));
console.log(problems.length ? problems.join("\n") : "no console errors");
await browser.close();
