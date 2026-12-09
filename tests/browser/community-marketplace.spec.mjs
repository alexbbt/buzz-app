import { expect, test } from "./fixture.mjs";
import { open } from "./timeline.mjs";
import {
  closeSettings,
  openManagePlugins,
  openPage,
  openSettings,
  showAllPlugins,
} from "./navigation.mjs";

test.use({
  productionBroker: true,
  historyCounts: { alpha: 2 },
  enabledPlugins: ["buzz.community-marketplace"],
});

// The web host can't make plugin network requests, so the page shows the index
// built into this version and says so.
test("Community Marketplace opens from the page list and browses the built-in index", async ({
  page,
  app,
}) => {
  await open(page, app);
  await openPage(page, "Community Marketplace");
  await expect(
    page.getByRole("heading", { name: "Community Marketplace", level: 1 }),
  ).toBeVisible();
  const card = page.getByText("Counter playground", { exact: true });
  await expect(card).toBeVisible();
  await expect(
    page.getByText("Showing the index built into this version"),
  ).toBeVisible();
  await page.getByRole("searchbox").fill("shortcut");
  await expect(card).toHaveCount(0);
  await expect(
    page.getByText("Shortcut counter", { exact: true }),
  ).toBeVisible();
});

test("the web host keeps browsing and hands installs off to the desktop app", async ({
  page,
  app,
}) => {
  await open(page, app);
  await openPage(page, "Community Marketplace");
  await expect(page.getByRole("button", { name: "Add to Buzz" })).toHaveCount(
    0,
  );
  await page
    .getByRole("button", { name: "Details for Counter playground" })
    .click();
  await expect(
    page.getByRole("link", { name: "Open in the Buzz desktop app" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Add to Buzz" })).toHaveCount(
    0,
  );
});

test("the Add your plugin dialog keeps its actions in view in a short window", async ({
  page,
  app,
}) => {
  await open(page, app);
  await openPage(page, "Community Marketplace");
  await page.setViewportSize({ width: 900, height: 400 });
  await page.getByRole("button", { name: "Add your plugin" }).click();
  const dialog = page.getByRole("dialog", { name: "Add your plugin" });
  await expect(dialog).toBeVisible();
  await dialog.locator(".bm-dialog-body").evaluate((body) => {
    const long = document.createElement("p");
    long.textContent = "A long description. ".repeat(400);
    body.append(long);
  });
  const close = dialog
    .getByRole("button", { name: "Close", exact: true })
    .last();
  await expect(close).toBeInViewport({ ratio: 1 });
  const box = await dialog.boundingBox();
  expect(box.y + box.height).toBeLessThanOrEqual(400);
  const scroller = await dialog.evaluate(
    (popup) =>
      [popup, ...popup.querySelectorAll("*")].find(
        (element) =>
          element.scrollHeight > element.clientHeight + 1 &&
          /auto|scroll/.test(getComputedStyle(element).overflowY),
      )?.className,
  );
  expect(scroller).toBeTruthy();
  await expect(dialog.locator(".buzz-dialog-actions")).toBeInViewport({
    ratio: 1,
  });
});

test("the native Marketplace tab browses listings and details in the Plugins page", async ({
  page,
  app,
}) => {
  await open(page, app);
  await openManagePlugins(page);
  await expect(
    page.getByRole("main").getByRole("heading", { name: "Manage plugins" }),
  ).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Settings" })).toHaveCount(0);
  await page.getByRole("tab", { name: "Marketplace" }).click();
  const panel = page.getByRole("tabpanel", { name: "Marketplace" });
  const listing = panel.getByRole("button", {
    name: "Details for Counter playground",
  });
  await listing.click();
  const details = page.getByRole("tabpanel", { name: "Counter playground" });
  await expect(
    details.getByRole("heading", { name: "Counter playground" }),
  ).toBeVisible();
  await expect(listing).toBeVisible();
  await details.getByRole("button", { name: "All plugins" }).click();
  await expect(details).toHaveCount(0);
  await expect(listing).toBeVisible();
  await page.getByRole("button", { name: "Go back", exact: true }).click();
  await expect(
    page.getByRole("main").getByRole("heading", { name: "Manage plugins" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Go forward", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Installed" })).toBeVisible();
  await openSettings(page);
  await closeSettings(page);
  await expect(
    page.getByRole("main").getByRole("heading", { name: "Manage plugins" }),
  ).toBeVisible();
});

test("a cold Manage plugins visit keeps the regular sidebar", async ({
  page,
  app,
}) => {
  const target = { version: 1, kind: "settings", section: "plugins" };
  await page.goto(
    `${app.origin}/#buzz=${encodeURIComponent(JSON.stringify(target))}`,
  );
  await expect(
    page.getByRole("main").getByRole("heading", { name: "Manage plugins" }),
  ).toBeVisible();
  await expect(page.locator('[data-sidebar-section="pages"]')).toBeVisible();
  const picker = await showAllPlugins(page);
  await expect(
    picker.getByRole("button", { name: "Manage plugins", exact: true }),
  ).toHaveAttribute("aria-current", "page");
});

test.describe("when Marketplace is off", () => {
  test.use({ enabledPlugins: [] });

  test("enables the bundled Marketplace from its native tab", async ({
    page,
    app,
  }) => {
    await open(page, app);
    await openManagePlugins(page);
    await page.getByRole("tab", { name: "Marketplace" }).click();
    await page.getByRole("button", { name: "Enable Marketplace" }).click();
    await expect(
      page
        .getByRole("tabpanel", { name: "Marketplace" })
        .getByRole("button", { name: "Details for Counter playground" }),
    ).toBeVisible();
  });
});

test("opens Manage plugins from the narrow sidebar and closes the drawer", async ({
  page,
  app,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, app);
  await page
    .getByRole("button", { name: "Show navigation", exact: true })
    .click();
  await openManagePlugins(page);
  await expect(
    page.getByRole("main").getByRole("heading", { name: "Manage plugins" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Show navigation", exact: true }),
  ).toBeVisible();
});
