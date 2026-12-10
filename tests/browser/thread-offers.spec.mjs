import { test, expect } from "./fixture.mjs";
import { activate, open } from "./timeline.mjs";
import { openPage } from "./navigation.mjs";

// Browser-only: a page claims a thread the reader opens from a channel row,
// the channel's activity card or Activity, as it claims a link to it, and
// Back returns to where it was opened. A declined thread opens as before.
test.use({
  pluginFixtures: true,
  enabledPlugins: ["fixture.message-link"],
  productionBroker: true,
  readState: true,
  threadUnread: true,
  threadUnreadMentions: true,
  threadPlacement: "inline",
  historyCounts: { alpha: 20, beta: 1 },
});

const state = (page) =>
  page.evaluate(() => window.fixtureNavigation.snapshot());
const offers = (page) => page.evaluate(() => window.fixtureMessageLinks.seen);
const decline = (page) =>
  page.evaluate(() => {
    window.fixtureMessageLinks.mode = "decline";
  });
const destination = (page) =>
  page.getByText("Contributed message destination", { exact: true });
const sheet = (page) =>
  page
    .locator("[data-details-sheet-surface]")
    .and(page.getByRole("dialog", { name: "Thread", exact: true }));
const roots = (app) =>
  app.histories
    .get("primary/alpha")
    .filter((row) => row.content.startsWith("Thread root"));
const viewThread = (page, root) =>
  page
    .locator(`[data-channel-timeline] [data-message-id="${root.id}"]`)
    .getByRole("button", { name: /^View thread:/ });
const offered = (app, root) => ({
  scope: { viewer: app.viewer, communityOrigin: "https://primary.example" },
  channelId: "alpha",
  messageId: root.id,
  threadRootId: root.id,
});
const channel = async (page, id) => {
  await page.locator(`button[data-channel-id="${id}"]`).click();
  await expect
    .poll(async () => (await state(page)).entry.target.channelId)
    .toBe(id);
};

test("a page claims a thread opened from its row, and Back returns to the channel", async ({
  page,
  app,
}) => {
  await open(page, app);
  const [root] = roots(app);
  const origin = (await state(page)).entry;
  await activate(viewThread(page, root));
  await expect(destination(page)).toBeVisible();
  await expect(sheet(page)).toHaveCount(0);
  expect((await state(page)).entry.target).toMatchObject({ kind: "page" });
  expect(await offers(page)).toEqual([offered(app, root)]);
  await page.goBack();
  await expect.poll(async () => (await state(page)).entry.id).toBe(origin.id);
  await expect(destination(page)).toHaveCount(0);
  await expect(viewThread(page, root)).toBeVisible();

  // Declined, the thread reads inline over the channel as it always has.
  await decline(page);
  await activate(viewThread(page, root));
  await expect(sheet(page)).toBeVisible();
  await expect(destination(page)).toHaveCount(0);
  expect(await offers(page)).toHaveLength(2);
});

test("a page claims a thread opened from the channel's activity card", async ({
  page,
  app,
}) => {
  await open(page, app);
  await channel(page, "beta");
  const origin = (await state(page)).entry;
  const unread = async () => {
    await page.locator('button[data-channel-id="alpha"]').hover();
    await page
      .getByRole("dialog", { name: "Activity in Alpha" })
      .getByRole("region", { name: "Unread threads" })
      .getByRole("button", { name: /^Open unread thread/ })
      .first()
      .click();
  };
  await unread();
  await expect(destination(page)).toBeVisible();
  await expect(sheet(page)).toHaveCount(0);
  const [seen] = await offers(page);
  expect(roots(app).map(({ id }) => offered(app, { id }))).toContainEqual(seen);
  await page.goBack();
  await expect.poll(async () => (await state(page)).entry.id).toBe(origin.id);
  await expect(destination(page)).toHaveCount(0);

  await decline(page);
  await unread();
  await expect(sheet(page)).toBeVisible();
  await expect(destination(page)).toHaveCount(0);
});

test("a page claims an Activity row's thread before its tab opens", async ({
  page,
  app,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, app);
  await openPage(page, "Activity");
  const inbox = page.getByRole("region", { name: "Activity", exact: true });
  await expect(inbox.getByText("Checking recent activity…")).toHaveCount(0);
  const origin = (await state(page)).entry;
  const row = inbox
    .getByRole("list", { name: "Activity", exact: true })
    .getByRole("listitem")
    .filter({ hasText: "Unread reply 1" })
    .getByRole("button", { name: /^Open / });
  const side = inbox.getByRole("tablist", { name: "Panel tabs" });
  await row.click();
  await expect(destination(page)).toBeVisible();
  const root = roots(app)[1];
  expect(await offers(page)).toEqual([
    {
      ...offered(app, root),
      messageId: expect.stringMatching(/^[a-f0-9]{64}$/),
    },
  ]);
  await page.goBack();
  await expect.poll(async () => (await state(page)).entry.id).toBe(origin.id);
  await expect(destination(page)).toHaveCount(0);
  await expect(side).toHaveCount(0);

  await decline(page);
  await row.click();
  await expect(side.getByRole("tab")).toHaveText(["Thread root 1"]);
  await expect(destination(page)).toHaveCount(0);
});
