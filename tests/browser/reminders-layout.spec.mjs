import { expect, test } from "./playwright-test.mjs";
import { build, preview } from "./vite-server.mjs";
import react from "@vitejs/plugin-react";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { watchPageErrors } from "./page-errors.mjs";

let server;
let directory;
let url;

test.beforeAll(async () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  directory = await mkdtemp(join(tmpdir(), "buzz-reminders-layout-"));
  const config = {
    root,
    configFile: false,
    envFile: false,
    logLevel: "error",
    plugins: [react()],
    build: {
      rollupOptions: {
        input: join(root, "tests/browser/reminders-layout.html"),
      },
      outDir: join(directory, "dist"),
      emptyOutDir: true,
      target: "esnext",
    },
  };
  await build(config);
  server = await preview({
    ...config,
    preview: { host: "127.0.0.1", port: 0, strictPort: true },
  });
  url = `http://127.0.0.1:${server.httpServer.address().port}/tests/browser/reminders-layout.html`;
});
test.afterAll(async () => {
  if (server) await new Promise((resolve) => server.httpServer.close(resolve));
  if (directory) await rm(directory, { recursive: true, force: true });
});

test("Space completes a due item, moves focus to the next row, and updates Completed under reduced motion", async ({
  page,
}) => {
  const { errors } = watchPageErrors(page);
  await page.clock.setFixedTime(new Date("2026-10-14T12:00:00Z"));
  await page.goto(`${url}?width=900&demo`);
  const later = page.getByRole("region", { name: "Later", exact: true });
  await page
    .getByRole("region", { name: "Due now" })
    .getByRole("checkbox")
    .click();
  await expect(page.getByRole("region", { name: "Due now" })).toHaveCount(0);
  await later.getByRole("checkbox").first().click();
  const completed = page.getByRole("tab", { name: "Completed", exact: true });
  // Keyboard completion is immediate and focus stays on another actionable row.
  await later.getByRole("checkbox").first().focus();
  await page.keyboard.press("Space");
  await expect(later.getByRole("checkbox")).toHaveCount(2);
  await expect(later.getByRole("checkbox").first()).toBeFocused();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await later.getByRole("checkbox").first().click();
  await later.getByRole("checkbox").click();
  await expect(
    page.getByRole("region", { name: "Later", exact: true }),
  ).toHaveCount(0);
  await completed.click();
  await expect(
    page.getByRole("region", { name: "Completed" }).getByRole("listitem"),
  ).toHaveCount(5);
  expect(errors).toEqual([]);
});
