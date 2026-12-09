// Screenshots each question's section and reports console errors.
// Usage: bin/node tests/fixtures/preview-rail-review/shoot.mjs <out dir>
import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const out = process.argv[2] ?? "/tmp/preview-rail-review";
const origin = process.env.ORIGIN ?? "http://127.0.0.1:1447";
await mkdir(out, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: 1600, height: 1000 },
  deviceScaleFactor: 1,
});
const problems = [];
page.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning")
    problems.push(`${m.type()}: ${m.text()}`);
});
page.on("pageerror", (e) => problems.push(`pageerror: ${e.stack}`));
await page.goto(`${origin}/tests/fixtures/preview-rail-review.html`);
await page.waitForSelector("article#mixed", { timeout: 60000 }).catch((e) => {
  console.log(problems.join("\n"));
  throw e;
});
// Link cards read pages and fetch images after a delay.
await page.waitForTimeout(8000);
const ids = await page.$$eval("article.question", (xs) => xs.map((x) => x.id));
const paths = [];
for (const id of ids) {
  const path = `${out}/${ids.indexOf(id) + 1}-${id}.png`;
  await page.locator(`article#${id}`).screenshot({ path });
  paths.push(path);
}
// The design system's tokens switch only at the root, so dark is its own load.
await page.goto(
  `${origin}/tests/fixtures/preview-rail-review.html?show=discoverability&theme=dark`,
);
await page.waitForTimeout(6000);
const dark = `${out}/4-discoverability-dark.png`;
await page.locator("article#discoverability").screenshot({ path: dark });
paths.splice(4, 0, dark);
console.log(paths.join("\n"));
console.log(problems.length ? problems.join("\n") : "no console errors");
await browser.close();
