import { createHash } from "node:crypto";
import { test, expect } from "./fixture.mjs";
import { hoverMessage } from "./message-actions.mjs";
import { open } from "./timeline.mjs";

test.use({
  productionBroker: true,
  historyCounts: { alpha: 3, beta: 1 },
  video: "on",
});

const history = (page) =>
  page.getByRole("region", { name: "Channel message history" });

async function openThread(page, root) {
  const row = history(page).locator(`[data-message-id="${root.id}"]`);
  await hoverMessage(row);
  await row.getByRole("button", { name: "Reply", exact: true }).click();
  const thread = page.getByRole("complementary", {
    name: "Thread",
    exact: true,
  });
  const form = thread.getByRole("form", {
    name: "Reply to thread",
    exact: true,
  });
  return {
    thread,
    form,
    editor: form.getByRole("textbox", { name: "Reply to thread", exact: true }),
    checkbox: form.getByRole("checkbox", {
      name: "Also send to #Alpha",
      exact: true,
    }),
  };
}

async function menuFor(page, row) {
  await hoverMessage(row);
  await row.getByRole("button", { name: "More message actions" }).click();
  return page.getByRole("menu");
}

test("optionally publishes one channel thread reply, then resets for the next reply", async ({
  page,
  app,
}) => {
  await open(page, app);
  const root = app.append("primary", "alpha", "Garden update", true);
  const secondRoot = app.append("primary", "alpha", "Garden supplies", true);
  const channel = history(page);
  const { thread, form, editor, checkbox } = await openThread(page, root);
  const threadOnly = "I'll bring the labels.";
  const shared = "The seedlings are ready to plant.";
  const publications = (text) =>
    app.report.publications
      .map(({ event }) => event)
      .filter((event) => event.kind === 9 && event.content === text);

  await expect(checkbox).toBeVisible();
  await expect(checkbox).not.toBeChecked();
  await editor.fill(threadOnly);
  await editor.press("Enter");
  const ordinary = thread
    .locator("[data-message-id]")
    .filter({ hasText: threadOnly });
  await expect(ordinary).toBeVisible();
  await expect(channel.getByText(threadOnly, { exact: true })).toHaveCount(0);
  await expect.poll(() => publications(threadOnly).length).toBe(1);
  expect(publications(threadOnly)[0].tags).not.toContainEqual([
    "broadcast",
    "1",
  ]);

  const menu = await menuFor(page, ordinary);
  await expect(
    menu.getByRole("menuitem", { name: "Send to channel" }),
  ).toBeVisible();
  await menu.getByRole("menuitem", { name: "Edit message" }).click();
  await expect(
    thread.getByRole("textbox", { name: "Edit message" }),
  ).toBeVisible();
  await expect(
    thread.getByRole("checkbox", { name: "Also send to #Alpha" }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(checkbox).not.toBeChecked();

  await checkbox.check();
  const other = await openThread(page, secondRoot);
  await expect(other.checkbox).not.toBeChecked();
  await expect(
    other.thread.getByText("Garden supplies", { exact: true }),
  ).toBeVisible();
  await openThread(page, root);
  await expect(checkbox).not.toBeChecked();
  const afterReturn = "I found another packet of labels.";
  await editor.fill(afterReturn);
  await editor.press("Enter");
  await expect(thread.getByText(afterReturn, { exact: true })).toBeVisible();
  await expect.poll(() => publications(afterReturn).length).toBe(1);
  expect(publications(afterReturn)[0].tags).toContainEqual([
    "e",
    root.id,
    "",
    "reply",
  ]);
  expect(
    publications(afterReturn)[0].tags.some(([name]) => name === "broadcast"),
  ).toBe(false);
  await expect(channel.getByText(afterReturn, { exact: true })).toHaveCount(0);

  await editor.fill(shared);
  await expect(checkbox).toHaveAccessibleName("Also send to #Alpha");
  await form.getByText("Also send to #Alpha", { exact: true }).click();
  await expect(checkbox).toBeChecked();
  await editor.press("Tab");
  await expect(checkbox).toBeFocused();
  await page.keyboard.press("Space");
  await expect(checkbox).not.toBeChecked();
  await page.keyboard.press("Space");
  await expect(checkbox).toBeChecked();
  await expect(editor).toContainText(shared);
  await expect(
    thread.locator("[data-message-id]").filter({ hasText: shared }),
  ).toHaveCount(0);
  expect(publications(shared)).toHaveLength(0);
  await form.getByRole("button", { name: "Send message", exact: true }).click();
  await expect.poll(() => publications(shared).length).toBe(1);
  const [event] = publications(shared);
  expect(event.tags).toContainEqual(["broadcast", "1"]);
  expect(event.tags).toContainEqual(["e", root.id, "", "reply"]);
  const published = `[data-message-id="${event.id}"]`;
  await expect(
    thread.locator(published).getByText(shared, { exact: true }),
  ).toBeVisible();
  await expect(
    channel.locator(published).getByText(shared, { exact: true }),
  ).toBeVisible();
  await expect(checkbox).not.toBeChecked();
  const broadcastMenu = await menuFor(page, thread.locator(published));
  await expect(
    broadcastMenu.getByRole("menuitem", { name: "Copy message" }),
  ).toBeVisible();
  await expect(
    broadcastMenu.getByRole("menuitem", { name: "Send to channel" }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Beta", exact: true }).click();
  await expect(
    page.getByRole("textbox", { name: "Message #Beta" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Alpha", exact: true }).click();
  await expect(
    channel.locator(published).getByText(shared, { exact: true }),
  ).toBeVisible();
  await expect(channel.getByText(threadOnly, { exact: true })).toHaveCount(0);
  expect(publications(shared)).toHaveLength(1);
});

test("retries an attached broadcast reply with the same signed event", async ({
  page,
  app,
}) => {
  await open(page, app);
  const root = app.append("primary", "alpha", "Garden update", true);
  const { thread, form, editor, checkbox } = await openThread(page, root);
  const text = "Here are the planting notes.";
  const bytes = Buffer.from("April: plant after the last frost.");
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const url = `https://primary.example/media/${sha256}.txt`;
  await page.route("**/api/relay/**/upload", async (route) => {
    expect(route.request().method()).toBe("POST");
    await route.fulfill({
      json: { url, sha256, size: bytes.length, type: "text/plain" },
    });
  });
  let failed;
  await page.route("**/api/relay/**/publish", async (route) => {
    const event = route.request().postDataJSON();
    if (failed || event.kind !== 9 || !event.content.startsWith(text)) {
      await route.continue();
      return;
    }
    failed = event;
    await route.fulfill({
      json: {
        accepted: false,
        event_id: event.id,
        message: "Fixture rejection",
      },
    });
  });
  await form.getByLabel("Choose attachments").setInputFiles({
    name: "planting.txt",
    mimeType: "text/plain",
    buffer: bytes,
  });
  await editor.fill(text);
  await checkbox.check();
  await editor.press("Enter");
  const retry = thread.getByRole("button", { name: "Retry", exact: true });
  await expect(retry).toBeVisible();
  await retry.click();
  const sent = () =>
    app.report.publications
      .map(({ event }) => event)
      .find((event) => event.kind === 9 && event.content.startsWith(text));
  await expect.poll(() => sent()?.id).toBe(failed.id);
  expect(sent().tags).toContainEqual(["broadcast", "1"]);
  expect(sent().tags).toContainEqual(["e", root.id, "", "reply"]);
  expect(sent().tags).toContainEqual(
    expect.arrayContaining(["imeta", `url ${url}`]),
  );
  for (const view of [thread, history(page)]) {
    const row = view.locator(`[data-message-id="${failed.id}"]`);
    await expect(
      row.getByRole("link", { name: "Download planting.txt" }),
    ).toBeVisible();
  }
  await expect(checkbox).not.toBeChecked();
});
