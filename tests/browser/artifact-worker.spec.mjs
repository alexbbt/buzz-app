import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { test as base, expect } from "./playwright-test.mjs";
import { createServer } from "./vite-server.mjs";

// A plugin's Worker uses the plugin's artifact collections while the page
// thread is busy. The packaged content policy is in force, so the blob Worker
// and its import of the host runtime run as they would in the app.
const test = base.extend({
  workerUrl: [
    async ({ browserName }, use) => {
      if (!["chromium", "webkit"].includes(browserName))
        throw new Error("Unsupported storage test engine");
      const server = await createServer({
        root: fileURLToPath(new URL("../../", import.meta.url)),
        configFile: false,
        envDir: false,
        logLevel: "error",
        server: { host: "127.0.0.1", port: 0, hmr: false },
        worker: { format: "es" },
      });
      await server.listen();
      try {
        await use(
          `${server.resolvedUrls.local[0]}tests/fixtures/artifact-worker.html`,
        );
      } finally {
        await server.close();
      }
    },
    { scope: "worker" },
  ],
});
const policy = async () =>
  JSON.parse(
    await readFile(
      new URL("../../src-tauri/tauri.conf.json", import.meta.url),
      "utf8",
    ),
  ).app.security.csp;

async function open(page, url) {
  const csp = await policy();
  await page.route("**/artifact-worker.html", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: { ...response.headers(), "content-security-policy": csp },
    });
  });
  const violations = [];
  page.on("console", (message) => {
    if (/Content Security Policy|Refused to/i.test(message.text()))
      violations.push(message.text());
  });
  await page.goto(url);
  await page.waitForFunction(() => !!window.workerTest);
  expect(await page.evaluate(() => window.workerTest.connect())).toEqual({
    id: 1,
  });
  return violations;
}

test("a plugin Worker reads and writes its collection while the page thread is blocked", async ({
  page,
  workerUrl,
}) => {
  const violations = await open(page, workerUrl);
  // The block is long against the work, so a loaded CI host still finishes.
  const count = 50;
  const run = await page.evaluate(
    (count) => window.workerTest.workWhileBlocked(count, 5000),
    count,
  );
  expect(run.error).toBeUndefined();
  expect(run.read).toBe(count);
  // Every write and the read back finished before the page thread was free.
  expect(run.start).toBeGreaterThanOrEqual(run.blockStart);
  expect(run.end).toBeLessThan(run.blockEnd);

  // The page sees the Worker's writes and is told of each of them.
  await expect
    .poll(() => page.evaluate(() => window.workerTest.pageView()))
    .toEqual({ pinned: count, heard: count });

  // The Worker sees the page's writes and is told of them.
  await page.evaluate(() => window.workerTest.writeOnPage("page-task"));
  await expect
    .poll(async () =>
      (
        await page.evaluate(() => window.workerTest.workerHeard())
      ).heard.includes("page-task"),
    )
    .toBe(true);
  expect(
    (await page.evaluate(() => window.workerTest.workerGet("page-task"))).value,
  ).toEqual({ pinned: true });
  expect(violations).toEqual([]);
});

test("a scope change revokes the plugin Worker's access", async ({
  page,
  workerUrl,
}) => {
  await open(page, workerUrl);
  expect(
    (await page.evaluate(() => window.workerTest.workerWork(1))).error,
  ).toBeUndefined();
  await page.evaluate(() => window.workerTest.changeScope());
  await expect
    .poll(
      async () =>
        (await page.evaluate(() => window.workerTest.workerWork(1))).error,
    )
    .toBe("Artifact storage scope changed");
});
