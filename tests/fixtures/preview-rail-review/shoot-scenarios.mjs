// Screenshots each photos-and-links scenario at each conversation width.
// Usage: bin/node tests/fixtures/preview-rail-review/shoot-scenarios.mjs <out dir>
import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { watchPageErrors } from "../../browser/page-errors.mjs";

const out = process.argv[2] ?? "/tmp/preview-rail-review";
const origin = process.env.ORIGIN ?? "http://127.0.0.1:1447";
await mkdir(out, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 4200, height: 1200 } });
const problems = [];
page.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning")
    problems.push(`${m.type()}: ${m.text()}`);
});
const errors = watchPageErrors(page);
const url = (show) =>
  `${origin}/tests/fixtures/preview-rail-review.html?show=${show}&theme=light`;

await page.goto(url("all"));
await page.waitForSelector("article.question");
const scenarios = await page.$$eval('article.question[id^="pl-"]', (xs) =>
  xs.map((x) => ({ id: x.id, title: x.querySelector("h2")?.textContent })),
);

const paths = [];
for (const { id, title } of scenarios) {
  await page.setViewportSize({ width: 4200, height: 1200 });
  await page.goto(url(id));
  const article = page.locator(`article#${id}`);
  await article.waitFor();
  // Tall enough that every row is on screen, so lazy images load.
  const box = await article.boundingBox();
  await page.setViewportSize({
    width: 4200,
    height: Math.min(9000, Math.ceil((box?.y ?? 0) + (box?.height ?? 0) + 200)),
  });
  // Ready once no card is still reading its page, every image a viewer would
  // see has decoded, and that has held for a second.
  await page.waitForFunction(
    (root) => {
      const shown = (node) => {
        const r = node.getBoundingClientRect();
        if (!r.width || r.bottom < 0 || r.top > innerHeight) return false;
        for (let up = node.parentElement; up; up = up.parentElement)
          if (up.classList.contains("buzz-scroll-row")) {
            const c = up.getBoundingClientRect();
            if (r.right <= c.left || r.left >= c.right) return false;
          }
        return true;
      };
      const busy = root.querySelectorAll('[aria-busy="true"]').length;
      const images = [...root.querySelectorAll("img")].filter(shown);
      const pending = images.filter(
        (img) => !(img.complete && img.naturalWidth > 0),
      ).length;
      const state = `${busy}/${images.length}/${pending}`;
      const now = performance.now();
      if (window.shootState !== state) {
        window.shootState = state;
        window.shootSince = now;
        return false;
      }
      return !busy && !pending && now - window.shootSince > 1000;
    },
    await article.elementHandle(),
    { timeout: 60000, polling: 100 },
  );
  const slug = (title ?? id)
    .replace(/^P\d+\.\s*/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  for (const width of [880, 480]) {
    const path = `${out}/${id}-${slug}-${width}.png`;
    await article
      .locator(`.scenario-width[data-width="${width}"]`)
      .screenshot({ path });
    paths.push(path);
  }
}
console.log(paths.join("\n"));
problems.push(...errors.unexplained().map((e) => `pageerror: ${e}`));
console.log(problems.length ? problems.join("\n") : "no console errors");
await browser.close();
