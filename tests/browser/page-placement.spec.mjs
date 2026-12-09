import { test, expect } from "./fixture.mjs";
import {
  newChat,
  openPage,
  pageChoice,
  selectCommunity,
  selectPage,
  settleShellToggle,
} from "./navigation.mjs";

// Browser-only boundaries: painted focus, native insets, resize geometry, and
// real App wiring between Messages, Solo chats and the pages listed in its
// sidebar. Contract matrices stay in RTL.
test.use({ pluginFixtures: true, enabledPlugins: ["buzz.drafts-and-sent"] });

async function dragBetween(page, source, destination, onTarget) {
  const start = await source.boundingBox();
  const target = await destination.boundingBox();
  if (!start || !target) throw new Error("Expected a drag source and target");
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    start.x + start.width / 2,
    start.y + start.height / 2 + 8,
  );
  await page.mouse.move(
    target.x + target.width / 2,
    target.y + target.height / 2,
    {
      steps: 10,
    },
  );
  await onTarget?.();
  await page.mouse.up();
}

test("pinned pages reorder by dragging and offer Unpin with the move actions", async ({
  page,
  app,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'buzz-view.v1:["shell","plugin-pins"]',
      '["buzz.reminders","buzz.agents"]',
    );
    localStorage.setItem(
      "buzzodz.plugins.v1",
      JSON.stringify({ version: 3, enabled: { "buzz.reminders": true } }),
    );
  });
  await page.goto(app.origin);
  await openPage(page, "Messages");
  const sidebar = page.getByRole("navigation", { name: "Pages" });
  const pinned = sidebar.getByRole("button", { name: /^(Reminders|Agents)$/ });
  await expect(pinned).toHaveText(["Reminders", "Agents"]);
  const reminders = sidebar.getByRole("button", {
    name: "Reminders",
    exact: true,
  });
  const agents = sidebar.getByRole("button", { name: "Agents", exact: true });
  const start = await reminders.boundingBox();
  const target = await agents.boundingBox();
  if (!start || !target) throw new Error("Expected both pinned rows");
  const drag = async (drop) => {
    await page.mouse.move(
      start.x + start.width / 2,
      start.y + start.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      target.x + target.width / 2,
      target.y + target.height / 2,
      { steps: 8 },
    );
    if (drop === "outside")
      await page.mouse.move(target.x + target.width + 100, target.y, {
        steps: 8,
      });
    if (drop === "cancel") {
      await page.keyboard.press("Escape");
      await page.mouse.move(
        start.x + start.width / 2,
        start.y + start.height / 2,
      );
      // Hold the pointer past dnd-kit's 50 ms click guard before releasing it.
      await page.clock.runFor(100);
    }
    await page.mouse.up();
  };
  await drag("outside");
  await expect(pinned).toHaveText(["Reminders", "Agents"]);
  await page.clock.install();
  await drag("cancel");
  await expect(reminders).not.toHaveAttribute("aria-current", "page");
  await expect(pinned).toHaveText(["Reminders", "Agents"]);
  await drag("target");
  await expect(pinned).toHaveText(["Agents", "Reminders"]);
  await page.clock.runFor(100);

  const seeAll = page.getByRole("button", { name: /^See all in Plugins/ });
  await dragBetween(page, reminders, seeAll, () =>
    expect(seeAll.and(page.locator("[data-highlighted]"))).toBeVisible(),
  );
  await expect(
    page.getByText("Unpinned Reminders", { exact: true }),
  ).toBeVisible();
  await expect(pinned).toHaveText(["Agents"]);
  await page.clock.runFor(100);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(pinned).toHaveText(["Agents", "Reminders"]);

  const grip = page.getByRole("separator", { name: "Resize Plugins" });
  await grip.hover();
  await dragBetween(page, grip, agents);
  const bulkNotice = page.locator("[data-sonner-toast]").filter({
    has: page.getByText("Unpinned 2 plugins", { exact: true }),
  });
  await expect(bulkNotice).toBeVisible();
  await expect(pinned).toHaveCount(0);
  await page.clock.runFor(100);
  await bulkNotice.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(pinned).toHaveText(["Agents", "Reminders"]);

  await expect(reminders).not.toHaveAttribute("aria-current", "page");
  const menuTrigger = sidebar.getByRole("button", {
    name: "More actions for Reminders",
  });
  await menuTrigger.press("Enter");
  await expect(
    page
      .getByRole("menu", { name: "Actions for Reminders" })
      .getByRole("menuitem")
      .first(),
  ).toHaveAccessibleName("Unpin");

  await page
    .getByRole("menuitem", { name: "Move up", exact: true })
    .press("Enter");
  await expect(pinned).toHaveText(["Reminders", "Agents"]);
  await menuTrigger.press("Enter");
  await expect(
    page.getByRole("menuitem", { name: "Move up", exact: true }),
  ).toHaveAttribute("aria-disabled", "true");
  await expect(
    page.getByRole("menuitem", { name: "Move down", exact: true }),
  ).toBeEnabled();
  await page.keyboard.press("Escape");
  const remindersMenu = page.getByRole("menu", {
    name: "Actions for Reminders",
  });
  await expect(remindersMenu).toBeHidden();
  await reminders.click({ button: "right" });
  await expect(
    remindersMenu.getByRole("menuitem", { name: "Move down" }),
  ).toBeEnabled();
  await remindersMenu
    .getByRole("menuitem", { name: "Unpin", exact: true })
    .click();
  await expect(reminders).toHaveCount(0);
  await expect(
    page.locator("summary").filter({
      has: page.getByText("Plugins", { exact: true }),
    }),
  ).toBeFocused();
  await agents.press("Enter");
  await expect(agents).toHaveAttribute("aria-current", "page");
  const agentsMenuTrigger = sidebar.getByRole("button", {
    name: "More actions for Agents",
  });
  await agentsMenuTrigger.press("Enter");
  await page
    .getByRole("menuitem", { name: "Unpin", exact: true })
    .press("Enter");
  await expect(agents).toHaveAttribute("aria-current", "page");
  await expect(agentsMenuTrigger).toBeFocused();
  await agentsMenuTrigger.press("Enter");
  const agentsMenu = page.getByRole("menu", { name: "Actions for Agents" });
  await expect(agentsMenu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(agentsMenu).toBeHidden();
  await expect(agentsMenuTrigger).toBeFocused();
});

test("See all becomes an unpin target when the entire list is pinned", async ({
  page,
  app,
}) => {
  await page.goto(app.origin);
  await openPage(page, "Messages");
  const pages = page.getByRole("navigation", { name: "Pages", exact: true });
  const agents = pages.getByRole("button", { name: "Agents", exact: true });
  const seeAll = page.getByRole("button", { name: /^See all in Plugins/ });
  await expect(agents).toBeVisible();
  await expect(seeAll).toBeHidden();
  await page.clock.install();
  const start = await agents.boundingBox();
  if (!start) throw new Error("Expected a pinned Agents row");
  const x = start.x + start.width / 2;
  const y = start.y + start.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 10);
  await expect(seeAll).toBeVisible();
  await seeAll.hover();
  // Release once the newly mounted target has accepted the drag.
  await expect(seeAll.and(page.locator("[data-highlighted]"))).toBeVisible();
  await page.mouse.up();
  await expect(
    page.getByText("Unpinned Agents", { exact: true }),
  ).toBeVisible();
  await expect(agents).toHaveCount(0);
  // Let dnd-kit finish suppressing the click that follows pointer release.
  await page.clock.runFor(100);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(agents).toBeVisible();
  await expect(seeAll).toBeHidden();
  const grip = page.getByRole("separator", { name: /^Resize Plugins/ });
  await grip.press("ArrowUp");
  // Wait for the resize glide before measuring the grip.
  await grip.hover();
  const opener = await grip.boundingBox();
  const row = await seeAll.boundingBox();
  if (!opener || !row) throw new Error("Expected the grip and See all row");
  const openerX = opener.x + opener.width / 2;
  const openerY = opener.y + opener.height / 2;
  await page.mouse.move(openerX, openerY);
  await page.mouse.down();
  await page.mouse.move(openerX, openerY + row.height * 2, { steps: 8 });
  await page.mouse.up();
  await expect(
    page.getByRole("button", { name: "Unpin Agents" }),
  ).toBeAttached();
  await page.clock.runFor(100);
  const divider = pages.getByRole("separator", {
    name: "Pinned and unpinned plugins",
  });
  await expect(divider).toHaveCount(0);
  await agents.click({ trial: true });
  const pinned = await agents.boundingBox();
  if (!pinned) throw new Error("Expected a pinned Agents row");
  const rowX = pinned.x + pinned.width / 2;
  const rowY = pinned.y + pinned.height / 2;
  await page.mouse.move(rowX, rowY);
  await page.mouse.down();
  await page.mouse.move(rowX, rowY + 10);
  await expect(divider).toBeVisible();
  await divider.hover();
  await expect(pages.locator('[data-edge="after"]')).toBeVisible();
  await page.mouse.up();
  await expect(
    pages.getByRole("button", { name: "Pin Agents", exact: true }),
  ).toBeAttached();
});

test("See all fills the sidebar with pinned and unpinned plugin pages", async ({
  page,
  app,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'buzz-view.v1:["shell","plugin-pins"]',
      '["buzz.drafts-and-sent","buzz.reminders"]',
    );
    localStorage.setItem(
      "buzzodz.plugins.v1",
      JSON.stringify({
        version: 3,
        enabled: { "buzz.reminders": true, "buzz.drafts-and-sent": true },
      }),
    );
  });
  await page.goto(app.origin);
  await openPage(page, "Messages");
  const pages = page.getByRole("navigation", { name: "Pages", exact: true });
  const row = (name) => pages.getByRole("button", { name, exact: true });
  const seeAll = page.getByRole("button", { name: /^See all in Plugins/ });
  const grip = page.getByRole("separator", { name: /^Resize Plugins/ });

  await expect(row("Reminders")).toBeVisible();
  await expect(row("Agents")).toHaveCount(0);
  await grip.press("ArrowUp");
  await expect(row("Drafts & sent")).toBeVisible();
  await expect(row("Reminders")).not.toBeInViewport();

  await seeAll.press("Enter");
  const back = page.getByRole("button", { name: "Back from Plugins" });
  await expect(back).toBeFocused();
  await expect(row("Drafts & sent")).toBeVisible();
  await expect(row("Reminders")).toBeVisible();
  await expect(row("Agents")).toBeVisible();
  const header = page.getByRole("button", { name: "More actions for Plugins" });
  await header.press("Enter");
  const headerMenu = page.getByRole("menu", {
    name: "More actions for Plugins",
  });
  await expect(
    headerMenu.getByRole("menuitem", { name: "Manage plugins" }),
  ).toBeVisible();
  await expect(
    headerMenu.getByRole("menuitem", { name: /Move (up|down)/ }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");

  await row("Agents").press("Enter");
  await expect(row("Agents")).toHaveAttribute("aria-current", "page");
  await expect(back).toBeVisible();
  const main = page.locator("#main-content");
  await expect(main).toBeFocused();
  const pin = pages.getByRole("button", { name: "Pin Agents", exact: true });
  const unpin = pages.getByRole("button", {
    name: "Unpin Agents",
    exact: true,
  });
  await row("Agents").hover();
  await pin.click();
  await unpin.press("Enter");
  await expect(pin).toBeFocused();
  await pin.press("Enter");
  await expect(unpin).toBeFocused();
  const pinnedOrder = pages.getByRole("button", {
    name: /^(Drafts & sent|Reminders|Agents)$/,
  });
  await expect(pinnedOrder).toHaveText([
    "Drafts & sent",
    "Reminders",
    "Agents",
  ]);
  const actions = page.getByRole("menu", { name: "Actions for Agents" });
  const agentsActions = page.getByRole("button", {
    name: "More actions for Agents",
  });
  await row("Agents").hover();
  await agentsActions.click();
  await expect(
    actions.getByRole("menuitem", { name: "Move up" }),
  ).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(actions).toBeHidden();
  await row("Agents").hover();
  await agentsActions.click({ trial: true });
  await page.clock.install();
  await dragBetween(page, agentsActions, row("Reminders"), () =>
    expect(pages.locator('[data-edge="before"]')).toBeVisible(),
  );
  await page.clock.runFor(100);
  await expect(pinnedOrder).toHaveText([
    "Drafts & sent",
    "Agents",
    "Reminders",
  ]);
  await expect(actions).toBeHidden();

  const viewport = page.viewportSize();
  await page.setViewportSize({ width: viewport.width, height: 320 });
  const list = page.locator("[data-sidebar-page-rows]");
  const firstPinned = row("Drafts & sent");
  const firstBox = await firstPinned.boundingBox();
  const backBox = await back.boundingBox();
  if (!firstBox || !backBox)
    throw new Error("Expected a row and the Plugins header");
  // Put the clipped first row behind the header, where it could still accept a drop.
  await list.evaluate(
    (element, distance) => {
      element.scrollTop += distance;
    },
    firstBox.y + firstBox.height / 2 - (backBox.y + backBox.height / 2),
  );
  await expect(firstPinned).not.toBeInViewport({ ratio: 0.5 });
  // Keep auto-scroll from moving the clipped row while the pointer crosses the top edge.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1_000));
  await dragBetween(page, row("Agents"), back);
  await page.clock.resume();
  await page.clock.runFor(100);
  await expect(pinnedOrder).toHaveText([
    "Drafts & sent",
    "Agents",
    "Reminders",
  ]);
  await page.setViewportSize(viewport);
  await back.press("Enter");
  await expect(seeAll).toBeFocused();
  await expect(back).toHaveCount(0);
  await expect(row("Reminders")).not.toBeInViewport();
});

test("See all saves the order of unpinned pages without pinning them", async ({
  page,
  app,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'buzz-view.v1:["shell","plugin-pins"]',
      '["buzz.drafts-and-sent"]',
    );
    localStorage.setItem(
      "buzzodz.plugins.v1",
      JSON.stringify({
        version: 3,
        enabled: { "buzz.reminders": true, "buzz.drafts-and-sent": true },
      }),
    );
  });
  const openAll = async () => {
    await page.goto(app.origin);
    await openPage(page, "Messages");
    await page.getByRole("button", { name: /^See all in Plugins/ }).click();
  };
  await openAll();
  const pages = page.getByRole("navigation", { name: "Pages", exact: true });
  const order = pages.getByRole("button", {
    name: /^(Agents|Drafts & sent|Reminders)$/,
  });
  const agents = pages.getByRole("button", { name: "Agents", exact: true });
  const reminders = pages.getByRole("button", {
    name: "Reminders",
    exact: true,
  });
  const agentActions = pages.getByRole("button", {
    name: "More actions for Agents",
  });
  await expect(order).toHaveText(["Drafts & sent", "Reminders", "Agents"]);
  await agents.hover();
  await agentActions.click({ trial: true });
  await page.clock.install();
  await dragBetween(page, agentActions, reminders);
  await page.clock.runFor(100);
  await expect(order).toHaveText(["Drafts & sent", "Agents", "Reminders"]);

  await agents.hover();
  await agentActions.click();
  await page.getByRole("menuitem", { name: "Move down", exact: true }).click();
  await expect(order).toHaveText(["Drafts & sent", "Reminders", "Agents"]);
  await agents.hover();
  await agentActions.click({ trial: true });
  await dragBetween(page, agentActions, reminders);
  await expect(order).toHaveText(["Drafts & sent", "Agents", "Reminders"]);
  await page.clock.runFor(100);
  await openAll();
  await expect(order).toHaveText(["Drafts & sent", "Agents", "Reminders"]);
  await expect(
    pages.getByRole("button", { name: "Pin Agents", exact: true }),
  ).toBeAttached();
  await expect(
    pages.getByRole("button", { name: "Pin Reminders", exact: true }),
  ).toBeAttached();
  const separator = pages.getByRole("separator", {
    name: "Pinned and unpinned plugins",
  });
  await expect(separator).toBeVisible();
  const drafts = pages.getByRole("button", {
    name: "Drafts & sent",
    exact: true,
  });
  await agents.click({ trial: true });
  const expectInsertion = () =>
    expect(pages.locator('[data-edge="before"]')).toBeVisible();
  await dragBetween(page, agents, drafts, expectInsertion);
  await expect(order).toHaveText(["Agents", "Drafts & sent", "Reminders"]);
  await expect(
    pages.getByRole("button", { name: "Unpin Agents", exact: true }),
  ).toBeAttached();
  await dragBetween(page, reminders, separator, expectInsertion);
  await expect(
    pages.getByRole("button", { name: "Unpin Reminders", exact: true }),
  ).toBeAttached();
  const activity = pages.getByRole("button", { name: /^Activity/ });
  await dragBetween(page, agents, activity, expectInsertion);
  await expect(
    pages.getByRole("button", { name: "Pin Agents", exact: true }),
  ).toBeAttached();
  await expect(order).toHaveText(["Drafts & sent", "Reminders", "Agents"]);
  await page.clock.runFor(100);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(order).toHaveText(["Agents", "Drafts & sent", "Reminders"]);
});

test("the narrow full Plugins view returns focus to See all", async ({
  page,
  app,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    localStorage.setItem('buzz-view.v1:["shell","plugin-pins"]', "[]");
  });
  await page.goto(app.origin);
  await openPage(page, "Messages");
  await page
    .getByRole("button", { name: "Show navigation", exact: true })
    .click();
  const trigger = page.getByRole("button", { name: /^See all in Plugins/ });
  await trigger.press("Enter");
  const back = page.getByRole("button", { name: "Back from Plugins" });
  await expect(back).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(back).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("shared navigation preserves drafts and history across Solo and header pages", async ({
  page,
  app,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "buzzodz.plugins.v1",
      JSON.stringify({
        version: 3,
        enabled: { "buzz.reminders": true, "buzz.workflows": true },
      }),
    );
  });
  await page.goto(app.origin);
  await openPage(page, "Messages");
  const composer = page.getByRole("textbox", {
    name: "Message #Alpha",
    exact: true,
  });
  await expect(composer).toBeVisible();
  await composer.fill("Keep this draft");
  // Pinned pages are rows in the Messages sidebar's Plugins card, A–Z.
  const pages = page.getByRole("navigation", { name: "Pages", exact: true });
  const row = (name) => pages.getByRole("button", { name, exact: true });
  await expect(
    pages.getByRole("button", { name: /^(Reminders|Agents|Workflows)$/ }),
  ).toHaveText(["Agents", "Reminders", "Workflows"]);
  const sidebar = page.getByRole("complementary", {
    name: "Sidebar",
    exact: true,
  });
  const sidebarNode = await sidebar.elementHandle();
  await newChat(page);
  await expect(
    page.getByRole("textbox", { name: "Message your agents", exact: true }),
  ).toBeVisible();
  await expect(sidebar).toBeVisible();
  expect(await sidebarNode.evaluate((element) => element.isConnected)).toBe(
    true,
  );
  await expect(composer).toHaveCount(0);
  await page.getByRole("button", { name: "Hide sidebar", exact: true }).click();
  await expect(page.locator("#shell-navigation")).toHaveAttribute(
    "aria-hidden",
    "true",
  );
  await page.getByRole("button", { name: "Show sidebar", exact: true }).click();
  await newChat(page);
  await expect(
    page.getByRole("textbox", { name: "Message your agents", exact: true }),
  ).toBeFocused();
  // Pick the original conversation from the shared sidebar to restore its draft.
  const alpha = page
    .getByRole("navigation", { name: "Subscribed channels" })
    .getByRole("button", { name: "Alpha", exact: true });
  await alpha.click();
  await expect(composer).toHaveText("Keep this draft");
  const reminders = row("Reminders");
  // Activate the page rows through the keyboard, as well as the pointer.
  for (const mode of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme: mode });
    for (const activation of ["Enter", "Space"]) {
      await reminders.focus();
      await reminders.press(activation);
      const newComposer = page.getByRole("heading", {
        name: "Reminders",
        exact: true,
      });
      await expect(newComposer).toBeVisible();
      // The real destination and its mount effects must settle before checking focus.
      await newComposer.evaluate(
        (element) =>
          new Promise((resolve) => {
            requestAnimationFrame(() => resolve(element.isConnected));
          }),
      );
      await expect(reminders).toHaveAttribute("aria-current", "page");
      await expect(sidebar).toBeVisible();
      await alpha.focus();
      await alpha.press(activation);
      await expect(reminders).not.toHaveAttribute("aria-current");
      await expect(composer).toHaveText("Keep this draft");
    }
    await reminders.click();
    await expect(
      page.getByRole("heading", { name: "Reminders", exact: true }),
    ).toBeVisible();
    await expect(reminders).toHaveAttribute("aria-current", "page");
    await alpha.click();
    await expect(composer).toHaveText("Keep this draft");
  }
  await expect(sidebar).toBeVisible();
  const workflows = row("Workflows");
  await workflows.click();
  await expect(workflows).toHaveAttribute("aria-current", "page");
  await expect(reminders).not.toHaveAttribute("aria-current");
  await page.reload();
  await expect(workflows).toHaveAttribute("aria-current", "page");
  await reminders.click();
  await expect(reminders).toHaveAttribute("aria-current", "page");
  await page.goBack();
  await expect(workflows).toHaveAttribute("aria-current", "page");
  await page.goForward();
  await expect(reminders).toHaveAttribute("aria-current", "page");
  await alpha.click();
  await expect(composer).toHaveText("Keep this draft");
  await openPage(page, "Settings");
  await expect(pages.locator('[aria-current="page"]')).toHaveCount(0);
});

test("a page listed in the Messages sidebar keeps Messages and the conversation sidebar", async ({
  page,
  app,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "buzzodz.plugins.v1",
      JSON.stringify({
        version: 2,
        enabled: { "fixture.page-placement": true },
      }),
    );
  });
  await page.goto(app.origin);
  await openPage(page, "Messages");
  const composer = page.getByRole("textbox", {
    name: "Message #Alpha",
    exact: true,
  });
  await expect(composer).toBeVisible();
  const sidebar = page.getByRole("complementary", {
    name: "Sidebar",
    exact: true,
  });
  const destination = sidebar
    .getByRole("navigation", { name: "Pages" })
    .getByRole("button", { name: "Listed destination", exact: true });
  await destination.click();
  await expect(
    page.getByRole("heading", { name: "Listed destination", exact: true }),
  ).toBeVisible();

  // Messages stays the owner: its sidebar is still shown, with the row current.
  await expect(sidebar).toBeVisible();
  await expect(destination).toHaveAttribute("aria-current", "page");

  await sidebar
    .getByRole("navigation", { name: "Subscribed channels" })
    .getByRole("button", { name: "Alpha", exact: true })
    .click();
  await expect(composer).toBeVisible();
  await expect(destination).not.toHaveAttribute("aria-current");
});

test("a page sidebar uses the shell slot, generic toggle, theme, and narrow drawer", async ({
  page,
  app,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("buzz-appearance.v1", "system");
    localStorage.setItem(
      "buzzodz.plugins.v1",
      JSON.stringify({
        version: 2,
        enabled: {
          "fixture.page-placement": true,
          "buzz.reminders": true,
          "buzz.workflows": true,
          "buzz.drafts-and-sent": true,
        },
      }),
    );
  });
  await page.goto(app.origin);
  await openPage(page, "Messages");
  const pages = page.getByRole("navigation", { name: "Pages" });
  const destination = pages.getByRole("button", {
    name: "Sidebar playground",
    exact: true,
  });
  await expect(destination).toBeVisible();
  await destination.focus();
  await destination.press("Enter");

  const sidebar = page.getByRole("complementary", { name: "Fixture sidebar" });
  await expect(sidebar).toContainText("Target: sidebar");
  const drafts = sidebar
    .getByRole("navigation", { name: "Pages" })
    .getByRole("button", { name: "Drafts & sent", exact: true });
  await expect(drafts).toHaveCount(1);
  // The page's own sidebar replaces the Messages sidebar it is listed in, and
  // Messages stays selected.
  await expect(
    page.getByRole("complementary", { name: "Sidebar", exact: true }),
  ).toHaveCount(0);
  // The replacement sidebar's own Pages list marks the page as current.
  await expect(destination).toHaveAttribute("aria-current", "page");
  const wideSize = await sidebar.evaluate(
    (element) => element.getBoundingClientRect().width,
  );
  expect(wideSize).toBeGreaterThan(220);
  const resizeHandle = page.getByRole("separator", {
    name: "Resize sidebar",
  });
  await expect(resizeHandle).toHaveAttribute("aria-valuenow", "260");
  await page.screenshot({
    path: test.info().outputPath("page-sidebar-before-resize.png"),
  });
  const handleBounds = await resizeHandle.boundingBox();
  if (!handleBounds) throw new Error("Page sidebar resize handle has no box");
  const handleX = handleBounds.x + handleBounds.width / 2;
  const handleY = handleBounds.y + handleBounds.height / 2;
  await page.mouse.move(handleX, handleY);
  await page.mouse.down();
  await page.mouse.move(handleX + 80, handleY, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(() =>
      resizeHandle.evaluate(
        (element) =>
          element.previousElementSibling.getBoundingClientRect().width,
      ),
    )
    .toBe(340);
  await expect
    .poll(() =>
      sidebar.evaluate((element) => element.getBoundingClientRect().width),
    )
    .toBe(340);
  await expect(resizeHandle).toHaveAttribute("aria-valuenow", "340");
  await page.screenshot({
    path: test.info().outputPath("page-sidebar-after-resize.png"),
  });

  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  const shellNavigation = page.locator("#shell-navigation");
  const action = sidebar.getByRole("button", {
    name: "Fixture sidebar action",
  });
  const sidebarColors = [];
  for (const mode of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme: mode });
    await expect(page.locator("html")).toHaveAttribute("data-color-mode", mode);
    await expect(drafts).toBeVisible();
    await page.screenshot({
      path: test.info().outputPath(`drafts-sidebar-${mode}.png`),
    });
    const geometryAndColors = await sidebar.evaluate((element) => {
      const slot = element.parentElement.getBoundingClientRect();
      const action = element.querySelector("button").getBoundingClientRect();
      const style = getComputedStyle(element);
      return {
        slot: {
          left: slot.left,
          right: slot.right,
          top: slot.top,
          bottom: slot.bottom,
        },
        action: {
          left: action.left,
          right: action.right,
          top: action.top,
          bottom: action.bottom,
        },
        background: style.backgroundColor,
        color: style.color,
      };
    });
    sidebarColors.push({
      background: geometryAndColors.background,
      color: geometryAndColors.color,
    });
    expect(geometryAndColors.action.left).toBeGreaterThanOrEqual(
      geometryAndColors.slot.left,
    );
    expect(geometryAndColors.action.right).toBeLessThanOrEqual(
      geometryAndColors.slot.right,
    );
    expect(geometryAndColors.action.top).toBeGreaterThanOrEqual(
      geometryAndColors.slot.top,
    );
    expect(geometryAndColors.action.bottom).toBeLessThanOrEqual(
      geometryAndColors.slot.bottom,
    );
    // The header's account controls come before the sidebar in tab order.
    await page.getByRole("button", { name: /^Community switcher:/ }).focus();
    await page.keyboard.press("Tab");
    await expect(
      page.getByRole("button", { name: "Your profile", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(action).toBeFocused();
    await page.getByRole("button", { name: "Hide sidebar" }).click();
    await expect(shellNavigation).toHaveAttribute("aria-hidden", "true");
    await expect(shellNavigation).toHaveAttribute("inert");
    await expect
      .poll(() =>
        shellNavigation.evaluate(
          (element) => element.getBoundingClientRect().width,
        ),
      )
      .toBe(0);
    await page.getByRole("button", { name: "Show sidebar" }).click();
    await expect(shellNavigation).toHaveAttribute("aria-hidden", "false");
    await expect
      .poll(() =>
        shellNavigation.evaluate(
          (element) => element.getBoundingClientRect().width,
        ),
      )
      .toBeGreaterThan(220);
  }
  expect(sidebarColors[0].background).not.toBe(sidebarColors[1].background);
  expect(sidebarColors[0].color).not.toBe(sidebarColors[1].color);

  await page.setViewportSize({ width: 390, height: 844 });
  const showNavigation = page.getByRole("button", { name: "Show navigation" });
  await expect(showNavigation).toBeVisible();
  await showNavigation.click();
  await expect(sidebar).toBeVisible();
  const narrowGeometry = await sidebar.evaluate((element) => {
    const slot = element.parentElement.getBoundingClientRect();
    const action = element.querySelector("button").getBoundingClientRect();
    return {
      viewportWidth: document.documentElement.clientWidth,
      slot: { left: slot.left, right: slot.right, width: slot.width },
      action: { left: action.left, right: action.right },
    };
  });
  expect(narrowGeometry.slot.width).toBeGreaterThan(0);
  expect(narrowGeometry.slot.width).toBeLessThanOrEqual(
    narrowGeometry.viewportWidth,
  );
  expect(narrowGeometry.slot.left).toBeGreaterThanOrEqual(0);
  expect(narrowGeometry.slot.right).toBeLessThanOrEqual(
    narrowGeometry.viewportWidth,
  );
  expect(narrowGeometry.action.left).toBeGreaterThanOrEqual(
    narrowGeometry.slot.left,
  );
  expect(narrowGeometry.action.right).toBeLessThanOrEqual(
    narrowGeometry.slot.right,
  );
  await action.focus();
  await page.keyboard.press("Escape");
  await expect(shellNavigation).toHaveAttribute("aria-hidden", "true");
  await expect(showNavigation).toBeFocused();
  await page.keyboard.press("Tab");
  expect(
    await shellNavigation.evaluate((element) =>
      element.contains(document.activeElement),
    ),
  ).toBe(false);
  // Native focus and drawer handoff across a contributed sidebar cannot be
  // established by the mounted App's route/slot coverage.
  await selectCommunity(page, "Personal space");
  await openPage(page, "Sidebar playground");
  await showNavigation.click();
  await drafts.focus();
  await expect(drafts).toBeInViewport();
  await drafts.press("Enter");
  const draftsPage = page.getByRole("region", {
    name: "Drafts & sent",
    exact: true,
  });
  await expect(draftsPage).toBeVisible();
  await expect(page.locator("#main-content")).toBeFocused();
  await expect(shellNavigation).toHaveAttribute("aria-hidden", "true");
  await showNavigation.click();
  const coreDrafts = pages.getByRole("button", {
    name: "Drafts & sent",
    exact: true,
  });
  await expect(coreDrafts).toHaveCount(1);
  await expect(coreDrafts).toHaveAttribute("aria-current", "page");
  await destination.click();
  await expect(
    page.getByRole("heading", { name: "Sidebar playground", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Search Buzz", exact: true }).click();
  const search = page.getByRole("dialog", { name: "Search Buzz", exact: true });
  const input = search.getByRole("combobox", { name: "Search Buzz" });
  await input.fill("drafts");
  await expect(pageChoice(search, "Drafts & sent")).toHaveCount(1);
  await selectPage(page, "Drafts & sent");
  await expect(search).toHaveCount(0);
  await expect(draftsPage).toBeVisible();
  await expect(page.locator("#main-content")).toBeFocused();
  await expect(
    page.getByRole("button", {
      name: "Community switcher: Personal space",
      exact: true,
    }),
  ).toBeVisible();
});

test.describe("failed page sidebar recovery", () => {
  test.use({ expectedPageFailure: true, historyCounts: { alpha: 1, beta: 0 } });

  // A DOM emulator cannot prove that the bounded shell fallback admits real scrolling.
  test("recovery navigation scrolls at short heights and enlarged text", async ({
    page,
    app,
  }) => {
    await page.addInitScript(() => {
      window.fixtureSidebarRecovery = true;
      localStorage.setItem("buzz-appearance.v1", "system");
      localStorage.setItem(
        "buzzodz.plugins.v1",
        JSON.stringify({
          version: 2,
          enabled: {
            "fixture.page-placement": true,
            "buzz.reminders": true,
            "buzz.workflows": true,
          },
        }),
      );
    });
    await page.goto(app.origin);
    await openPage(page, "Messages");
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    for (const [width, height, theme] of [
      [1440, 500, "light"],
      [390, 844, "dark"],
    ]) {
      await page.emulateMedia({ colorScheme: theme });
      await page.setViewportSize({ width, height });
      await page.evaluate(() => {
        window.fixtureSidebarRecovery = true;
      });
      await openPage(page, "Sidebar playground");
      if (width === 390)
        await page.getByRole("button", { name: "Show navigation" }).click();
      const fallback = page.getByRole("complementary", {
        name: "Sidebar playground sidebar",
      });
      await expect(fallback.getByRole("alert")).toHaveText(
        "This page’s sidebar is unavailable.",
      );
      await expect(
        page.getByRole("heading", { name: "Sidebar playground", exact: true }),
      ).toBeVisible();
      const retry = fallback.getByRole("button", {
        name: "Sidebar playground",
        exact: true,
      });
      const scrollMetrics = () =>
        retry.evaluate((element) => {
          for (
            let parent = element.parentElement;
            parent;
            parent = parent.parentElement
          ) {
            if (
              !/^(auto|scroll)$/.test(getComputedStyle(parent).overflowY) ||
              parent.scrollHeight <= parent.clientHeight
            )
              continue;
            const region = parent.getBoundingClientRect();
            const row = element.getBoundingClientRect();
            return {
              top: parent.scrollTop,
              reachable: row.top >= region.top && row.bottom <= region.bottom,
              centerOffset:
                (row.top + row.bottom - region.top - region.bottom) / 2,
            };
          }
          return null;
        });
      await expect.poll(scrollMetrics).not.toBeNull();
      await fallback.hover();
      // The navigation can continue below the retry row. Scroll to the row
      // itself so this checks reachability without assuming it is last.
      await page.mouse.wheel(0, (await scrollMetrics()).centerOffset);
      await expect.poll(scrollMetrics).toMatchObject({ reachable: true });
      expect((await scrollMetrics()).top).toBeGreaterThan(0);
      await retry.focus();
      await expect(retry).toBeFocused();
      await page.evaluate(() => {
        window.fixtureSidebarRecovery = false;
      });
      await retry.press("Enter");
      await expect(fallback).toHaveCount(0);
      if (width === 390)
        await page.getByRole("button", { name: "Show navigation" }).click();
      await expect(
        page.getByRole("button", { name: "Fixture sidebar action" }),
      ).toBeVisible();
    }
  });
});

test("sidebar page rows and titlebar controls remain reachable through scale and resize", async ({
  page,
  app,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("buzz-appearance.v1", "system");
    localStorage.setItem(
      "buzzodz.plugins.v1",
      JSON.stringify({
        version: 2,
        enabled: {
          "fixture.page-placement": true,
          "buzz.reminders": true,
          "buzz.workflows": true,
        },
      }),
    );
  });
  await page.goto(app.origin);
  await openPage(page, "Messages");
  // Every page is a row in the sidebar's Plugins card.
  const pages = page.getByRole("navigation", { name: "Pages", exact: true });
  const toolbar = pages.getByRole("button", {
    name: "Toolbar destination",
    exact: true,
  });
  await toolbar.click();
  await expect(
    page.getByRole("heading", { name: "Toolbar destination" }),
  ).toBeVisible();
  await expect(toolbar).toHaveAttribute("aria-current", "page");
  await openPage(page, "Messages");
  // Simulate the native control reserve; native dragging itself needs desktop testing.
  await page
    .locator(".shell-header")
    .evaluate((header) => header.classList.add("shell-header-mac"));
  for (const mode of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme: mode });
    await expect(page.locator("html")).toHaveAttribute("data-color-mode", mode);
    for (const scale of [1, 2]) {
      await page.evaluate((scale) => {
        document.documentElement.style.fontSize = `${scale * 100}%`;
      }, scale);
      for (const width of [1600, 1024, 800, 650, 480, 390]) {
        await page.setViewportSize({ width, height: 950 });
        await settleShellToggle(page);
        // A narrow window keeps the sidebar in a drawer.
        const showNavigation = page.getByRole("button", {
          name: "Show navigation",
          exact: true,
        });
        const drawer = await showNavigation.isVisible();
        if (drawer) await showNavigation.click();
        await expect(pages).toBeVisible();
        const search = page.getByRole("button", {
          name: "Search Buzz",
          exact: true,
        });
        await expect(search).toBeInViewport({ ratio: 1 });
        if (width >= 480 * scale) {
          await expect
            .poll(() =>
              page.locator(".shell-header").evaluate((header) => {
                const search = header
                  .querySelector(".shell-menu-search")
                  .getBoundingClientRect();
                const history = header
                  .querySelector(".shell-history")
                  .getBoundingClientRect();
                const actions = header
                  .querySelector(".shell-actions")
                  .getBoundingClientRect();
                return (
                  Math.abs(
                    search.y +
                      search.height / 2 -
                      history.y -
                      history.height / 2,
                  ) < 1 &&
                  Math.abs(
                    search.y +
                      search.height / 2 -
                      actions.y -
                      actions.height / 2,
                  ) < 1
                );
              }),
            )
            .toBe(true);
        }

        await expect
          .poll(async () => {
            const box = await search.boundingBox();
            const history = await page.locator(".shell-history").boundingBox();
            const actions = await page.locator(".shell-actions").boundingBox();
            const sameRow =
              Math.abs(
                box.y + box.height / 2 - history.y - history.height / 2,
              ) < 1;
            if (width < 1024 * scale && sameRow) {
              // Compact Search fills the available track, retaining the requested 24pt gaps.
              return Math.max(
                Math.abs(box.x - history.x - history.width - 24 * scale),
                Math.abs(actions.x - box.x - box.width - 24 * scale),
              );
            }
            return Math.abs(box.x + box.width / 2 - width / 2);
          })
          .toBeLessThan(1);
        await expect
          .poll(() =>
            page.locator(".shell-header").evaluate((header) => {
              const search = header
                .querySelector(".shell-menu-search")
                .getBoundingClientRect();
              const others = [
                ...header.querySelectorAll(
                  ".shell-history button, .shell-actions button",
                ),
              ];
              return others.every((button) => {
                const box = button.getBoundingClientRect();
                return (
                  box.right <= search.left ||
                  box.left >= search.right ||
                  box.bottom <= search.top ||
                  box.top >= search.bottom
                );
              });
            }),
          )
          .toBe(true);
        // The last page row stays reachable inside the sidebar at every size.
        await toolbar.scrollIntoViewIfNeeded();
        await toolbar.focus();
        await expect(toolbar).toBeInViewport({ ratio: 1 });
        // Messages is open, so no page row is current.
        await expect(toolbar).not.toHaveAttribute("aria-current");
        if (drawer) {
          await page.keyboard.press("Escape");
          await expect(page.locator("#shell-navigation")).toHaveAttribute(
            "aria-hidden",
            "true",
          );
        }
        await search.click();
        const dialog = page.getByRole("dialog", {
          name: "Search Buzz",
          exact: true,
        });
        await expect(
          dialog.getByRole("combobox", { name: "Search Buzz" }),
        ).toBeFocused();
        await page.keyboard.press("Escape");
        await expect(search).toBeFocused();
        await page.screenshot({
          path: test.info().outputPath(`dock-${mode}-${scale}-${width}.png`),
        });
      }
    }
  }
});
