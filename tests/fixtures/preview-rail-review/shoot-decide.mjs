// Screenshots the six-layout comparison (?show=decide) at a laptop width.
// Usage: bin/node tests/fixtures/preview-rail-review/shoot-decide.mjs <out dir>
import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { watchPageErrors } from "../../browser/page-errors.mjs";

const out = process.argv[2] ?? "/tmp/preview-rail-review";
const origin = process.env.ORIGIN ?? "http://127.0.0.1:1447";
await mkdir(out, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1512, height: 982 } });
const problems = [];
page.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning")
    problems.push(`${m.type()}: ${m.text()}`);
});
const errors = watchPageErrors(page);
await page.goto(
  `${origin}/tests/fixtures/preview-rail-review.html?show=decide`,
);
await page.locator("#decide").waitFor();
// The whole page in view, so lazy images below the fold load too.
await page.setViewportSize({
  width: 1512,
  height: await page.evaluate(() => document.documentElement.scrollHeight),
});
// Ready once no card is reading its page and every image in view has decoded.
await page.waitForFunction(
  () => {
    // Photos scrolled out of a rail load lazily, so they don't count.
    const shown = (node) => {
      const r = node.getBoundingClientRect();
      if (!r.width) return false;
      const rail = node.closest(".buzz-scroll-row")?.getBoundingClientRect();
      return !rail || (r.right > rail.left && r.left < rail.right);
    };
    const images = [...document.querySelectorAll("#decide img")].filter(shown);
    return (
      !document.querySelector('#decide [aria-busy="true"]') &&
      document.querySelectorAll("#decide [data-link-preview-card] img")
        .length >= 8 &&
      images.every((img) => img.complete && img.naturalWidth > 0)
    );
  },
  undefined,
  { timeout: 60000 },
);
const path = `${out}/decide.png`;
await page.screenshot({ path, fullPage: true });
console.log(path);
problems.push(...errors.unexplained().map((e) => `pageerror: ${e}`));
console.log(problems.length ? problems.join("\n") : "no console errors");
await browser.close();
