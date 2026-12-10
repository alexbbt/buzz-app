import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { test, expect } from "./fixture.mjs";
import { hoverMessage } from "./message-actions.mjs";
import { openPage } from "./navigation.mjs";
import { open } from "./timeline.mjs";

// Editing a scheduled message opens it in its conversation's composer, and
// the draft set aside comes back once the edit is saved.
test.use({ productionBroker: true, scheduledSends: 3, video: "on" });

test("a scheduled message is edited in the composer", async ({ page, app }) => {
  await page.goto(app.origin);
  await page.getByRole("button", { name: "Alpha", exact: true }).click();
  const composer = page.getByRole("textbox", { name: /^Message/ });
  await composer.click();
  await page.keyboard.type("my unsent draft");

  await openPage(page, "Messages");
  await page
    .getByRole("navigation", { name: "Pages" })
    .getByRole("button", { name: /^Scheduled/ })
    .click();
  await expect(page.getByText("Scheduled fixture message 1")).toBeVisible();
  await page.getByRole("button", { name: "Message actions" }).nth(1).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();

  await expect(page.getByText(/^Editing message scheduled for /)).toBeVisible();
  const editor = page.getByRole("textbox", { name: /^Message/ });
  await expect(editor).toContainText("Bold");
  await expect(editor).toContainText("Beta");
  await expect(editor).not.toContainText("my unsent draft");
  await editor.press("End");
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" and an edit", { delay: 30 });
  await page.keyboard.press("Enter");

  await expect(page.getByText("Scheduled message updated")).toBeVisible();
  await expect(page.getByText(/^Editing message scheduled for /)).toBeHidden();
  await expect(editor).toContainText("my unsent draft");

  const [published] = app.report.scheduledPublications;
  const inner = JSON.parse(published.content);
  expect(inner.content).toContain("and an edit");
  expect(inner.content).toContain("**Bold**");
  expect(inner.tags).toContainEqual(["h", expect.any(String)]);
  expect(inner.tags.filter(([name]) => name === "broadcast")).toEqual([]);
  expect(published.tags.find(([key]) => key === "d")?.[1].endsWith("2")).toBe(
    true,
  );

  await openPage(page, "Messages");
  await page
    .getByRole("navigation", { name: "Pages" })
    .getByRole("button", { name: /^Scheduled/ })
    .click();
  await expect(page.getByText("and an edit")).toBeVisible();
});

test.describe("with a scheduled thread reply", () => {
  test.use({ scheduledSends: true, historyCounts: { alpha: 3 } });

  for (const broadcast of [true, false]) {
    test(`editing preserves delivery of a ${broadcast ? "broadcast" : "thread-only"} reply`, async ({
      page,
      app,
    }) => {
      await open(page, app);
      const root = app.append("primary", "alpha", "Garden update");
      const channel = page.getByRole("region", {
        name: "Channel message history",
      });
      const rootRow = channel.locator(`[data-message-id="${root.id}"]`);
      await hoverMessage(rootRow);
      await rootRow.getByRole("button", { name: "Reply", exact: true }).click();
      const thread = page.getByRole("complementary", {
        name: "Thread",
        exact: true,
      });
      const editor = thread.getByRole("textbox", { name: "Reply to thread" });
      const checkbox = thread.getByRole("checkbox", {
        name: "Also send to #Alpha",
      });
      const original = "Plant the seedlings on Friday";
      const edited = "Plant the seedlings on Saturday";
      const draft = "Unsent garden notes";
      const instructions = () => app.report.scheduledPublications ?? [];
      const tag = (event, name) =>
        event.tags.find(([key]) => key === name)?.[1];
      const expectedTags = [
        ["h", "alpha"],
        ["e", root.id, "", "reply"],
        ...(broadcast ? [["broadcast", "1"]] : []),
      ];

      const pending = Promise.withResolvers();
      await page.route("**/api/relay/primary/publish", async (route) => {
        const event = route.request().postDataJSON();
        if (event.kind === 30360) await pending.promise;
        await route.continue();
      });
      if (broadcast) await checkbox.click();
      await editor.fill(original);
      try {
        await thread.getByRole("button", { name: "Schedule send" }).click();
        await page
          .getByRole("menuitem", { name: /^Send tomorrow at 9am/ })
          .click();
        await expect(checkbox).toBeDisabled();
        await expect(checkbox).toBeChecked({ checked: broadcast });
      } finally {
        pending.resolve();
      }
      await expect(
        thread.getByRole("button", { name: "View scheduled messages" }),
      ).toBeVisible();
      await expect(checkbox).not.toBeChecked();
      const [initial] = instructions();
      const id = tag(initial, "d");
      expect(JSON.parse(initial.content)).toMatchObject({
        content: original,
        tags: expectedTags,
      });

      await editor.fill(draft);
      if (!broadcast) await checkbox.click();
      const view = thread.getByRole("button", {
        name: "View scheduled messages",
      });
      const action = async (text, name) => {
        await view.click();
        const dialog = page.getByRole("dialog", { name: "Scheduled messages" });
        const row = dialog.getByRole("listitem").filter({ hasText: text });
        await row.getByRole("button", { name: "Message actions" }).click();
        await page.getByRole("menuitem", { name, exact: true }).click();
      };
      await action(original, "Edit");
      await expect(editor).toContainText(original);
      await expect(checkbox).toHaveCount(0);
      await editor.fill(edited);
      await thread.getByRole("button", { name: "Save changes" }).click();
      await expect(page.getByText("Scheduled message updated")).toBeVisible();
      await expect(editor).toContainText(draft);
      await expect(checkbox).toBeChecked({ checked: !broadcast });

      const [, replacement] = instructions();
      expect(tag(replacement, "d")).toBe(id);
      expect(tag(replacement, "generation")).toBe("2");
      expect(tag(replacement, "not_before")).toBe(tag(initial, "not_before"));
      expect(JSON.parse(replacement.content)).toMatchObject({
        content: edited,
        tags: expectedTags,
      });
      expect(
        app.report.publications.filter(({ event }) => event.kind === 9),
      ).toEqual([]);

      await action(edited, "Send now");
      await expect.poll(() => instructions().length).toBe(3);
      const [, , due] = instructions();
      expect(tag(due, "d")).toBe(id);
      expect(tag(due, "generation")).toBe("3");
      const message = app.releaseScheduled("primary", id);
      expect(message).toMatchObject({ content: edited, tags: expectedTags });
      await page
        .getByRole("dialog", { name: "Scheduled messages" })
        .getByRole("button", { name: "Close" })
        .click();
      const row = `[data-message-id="${message.id}"]`;
      await expect(
        thread.locator(row).getByText(edited, { exact: true }),
      ).toBeVisible();
      if (broadcast)
        await expect(
          channel.locator(row).getByText(edited, { exact: true }),
        ).toBeVisible();
      else
        await expect(channel.getByText(edited, { exact: true })).toHaveCount(0);
      await expect(thread.getByText(original, { exact: true })).toHaveCount(0);
      expect(
        app.report.publications
          .filter(({ event }) => event.kind === 9)
          .map(({ event }) => event.id),
      ).toEqual([message.id]);
    });
  }
});

test.describe("with an image", () => {
  test.use({ scheduledSends: 4 });

  test("a scheduled image shows in its row and edits as its file", async ({
    page,
    app,
    context,
  }) => {
    await context.route("**/api/relay/primary/media?**", (route) =>
      route.fulfill({
        path: fileURLToPath(
          new URL("../fixtures/attachment-media/portrait.png", import.meta.url),
        ),
        contentType: "image/png",
      }),
    );
    const staged = Buffer.from("staged");
    const added = Buffer.from("added");
    const descriptor = (name, bytes) => {
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      return {
        name,
        url: `https://primary.example/media/${sha256}.txt`,
        sha256,
        type: "text/plain",
        size: bytes.length,
      };
    };
    // The draft's file uploads first, the edit's second.
    const uploads = [
      descriptor("staged.txt", staged),
      descriptor("added.txt", added),
    ];
    await context.route("**/api/relay/primary/upload", (route) =>
      route.fulfill({ json: uploads.shift() }),
    );
    await page.goto(app.origin);
    // A file staged in the conversation's draft neither blocks nor joins it.
    await page.getByRole("button", { name: "Alpha", exact: true }).click();
    await page.getByLabel("Choose attachments").setInputFiles({
      name: "staged.txt",
      mimeType: "text/plain",
      buffer: staged,
    });
    await expect(
      page.getByRole("button", { name: "Remove staged.txt" }),
    ).toBeVisible();
    await openPage(page, "Messages");
    await page
      .getByRole("navigation", { name: "Pages" })
      .getByRole("button", { name: /^Scheduled/ })
      .click();
    const row = page
      .getByRole("listitem")
      .filter({ hasText: /Sends / })
      .last();
    await expect(row.locator("img").first()).toBeVisible();
    await row.getByRole("button", { name: "Message actions" }).click();
    await page.getByRole("menuitem", { name: "Edit" }).click();

    await expect(
      page.getByText(/^Editing message scheduled for /),
    ).toBeVisible();
    const editor = page.getByRole("textbox", { name: /^Message/ });
    await expect(editor).not.toContainText("primary.example");
    await expect(
      page.getByRole("button", { name: "Remove photo.png" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Remove staged.txt" }),
    ).toHaveCount(0);
    // A file attached during the edit joins the message, not the draft.
    await page.getByLabel("Choose attachments").setInputFiles({
      name: "added.txt",
      mimeType: "text/plain",
      buffer: added,
    });
    await expect(
      page.getByRole("button", { name: "Remove added.txt" }),
    ).toBeVisible();
    // A removed file leaves the message; the kept one goes out as it was.
    await page.getByRole("button", { name: "Remove notes.pdf" }).click();
    await editor.click();
    await page.keyboard.type("a caption", { delay: 30 });
    await page.keyboard.press("Enter");
    await expect(page.getByText("Scheduled message updated")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Remove staged.txt" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Remove added.txt" }),
    ).toHaveCount(0);

    const photo = `https://primary.example/media/${"a".repeat(64)}.png`;
    const [published] = app.report.scheduledPublications;
    const inner = JSON.parse(published.content);
    const file = descriptor("added.txt", added);
    expect(inner.content).toBe(
      `a caption\n\n![photo.png](<${photo}>)\n\n[added.txt](<${file.url}>)`,
    );
    expect(inner.tags.filter(([name]) => name === "imeta")).toEqual([
      [
        "imeta",
        `url ${photo}`,
        "m image/png",
        "size 68",
        `x ${"a".repeat(64)}`,
        "filename photo.png",
      ],
      [
        "imeta",
        `url ${file.url}`,
        "m text/plain",
        `size ${added.length}`,
        `x ${file.sha256}`,
        "filename added.txt",
      ],
    ]);
  });
});
