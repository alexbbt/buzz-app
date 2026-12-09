import { test, expect } from "./fixture.mjs";
import { openPage } from "./navigation.mjs";

// Scheduled is a Plugins-card row while messages are scheduled, and reorders
// and unpins like the others.
test.use({ productionBroker: true, scheduledSends: 3, video: "on" });

test("the Scheduled row reorders and hides like other plugin rows", async ({
  page,
  app,
}) => {
  await page.goto(app.origin);
  await openPage(page, "Messages");
  const pages = page.getByRole("navigation", { name: "Pages" });
  const rows = pages
    .getByRole("button")
    .and(page.locator("[data-variant=row]"));
  const rowNames = async () =>
    (await rows.allInnerTexts()).map((text) =>
      text.split("\n")[0].replace(/\d+$/, "").trim(),
    );
  const scheduled = pages.getByRole("button", { name: /^Scheduled/ });
  const actions = pages.getByRole("button", {
    name: "More actions for Scheduled",
    exact: true,
  });
  await expect(scheduled).toBeVisible();
  await expect(scheduled).toContainText("3");
  await scheduled.click();
  await expect(page.getByText("Scheduled fixture message 1")).toBeVisible();

  const before = await rowNames();
  const index = before.indexOf("Scheduled");
  expect(index).toBeGreaterThan(0);
  const reordered = before.filter((name) => name !== "Scheduled");
  reordered.splice(index - 1, 0, "Scheduled");
  await actions.press("Enter");
  await page
    .getByRole("menuitem", { name: "Move up", exact: true })
    .press("Enter");
  await expect.poll(rowNames).toEqual(reordered);

  await actions.press("Enter");
  await page
    .getByRole("menuitem", { name: "Unpin", exact: true })
    .press("Enter");
  await expect(scheduled).toHaveAttribute("aria-current", "page");
  await page.getByRole("button", { name: "Alpha", exact: true }).click();
  await expect(scheduled).toHaveCount(0);
  await page.reload();
  await openPage(page, "Messages");
  await expect(scheduled).toHaveCount(0);

  await page
    .getByRole("button", { name: /^See all in Plugins/ })
    .press("Enter");
  await pages
    .getByRole("button", { name: "Pin Scheduled", exact: true })
    .press("Enter");
  await page.getByRole("button", { name: "Back from Plugins" }).press("Enter");
  await expect(scheduled).toBeVisible();
});

test.describe("with nothing scheduled", () => {
  test.use({ scheduledSends: 0 });
  test("there is no Scheduled row", async ({ page, app }) => {
    await page.goto(app.origin);
    await openPage(page, "Messages");
    const pages = page.getByRole("navigation", { name: "Pages" });
    await expect(
      pages.getByRole("button", { name: "Activity", exact: true }),
    ).toBeVisible();
    await expect(pages.getByRole("button", { name: /^Scheduled/ })).toHaveCount(
      0,
    );
  });
});
