import { test, expect } from "./fixture.mjs";
import {
  openSettings,
  selectSettingsSection,
  chooseColorMode,
} from "./navigation.mjs";
import { pluginAction } from "./plugin-settings.mjs";

test.use({
  pluginFixtures: true,
  enabledPlugins: ["example.conversation-sounds"],
  historyCounts: { alpha: 0, beta: 0 },
  video: "on",
});
// Browser-only evidence: real Settings host, shared Select keyboard/focus,
// rendering at both themes/widths, reload storage and real WebAudio asset path.
// Only OS notification and WebAudio device boundaries are replaced.
test("external conversation sounds settings, delivery, persistence and fallback", async ({
  page,
  app,
}, info) => {
  await page.addInitScript(() => {
    window.notices = [];
    window.audioStarts = 0;
    window.Notification = class {
      static permission = "granted";
      static async requestPermission() {
        return "granted";
      }
      constructor(title, options) {
        window.notices.push({ title, options });
      }
      close() {}
    };
    window.AudioContext = class {
      destination = {};
      async resume() {}
      async close() {}
      async decodeAudioData() {
        return {};
      }
      createBufferSource() {
        return {
          connect() {},
          disconnect() {},
          stop() {},
          start() {
            window.audioStarts++;
          },
        };
      }
    };
  });
  const choose = async (label, name) => {
    await page.getByRole("combobox", { name: label, exact: true }).click();
    await page.getByRole("option", { name, exact: true }).click();
    // Select retains a closed popup in the DOM; wait for its dismissal,
    // not removal, before the next control or the evidence capture.
    await expect(
      page.getByRole("listbox", { includeHidden: true }).filter({
        has: page.getByRole("option", {
          name,
          exact: true,
          includeHidden: true,
        }),
      }),
    ).toBeHidden();
  };
  const settings = async () => {
    await openSettings(page);
    await selectSettingsSection(
      page,
      "Conversation sounds",
      "Conversation sound choices",
    );
    await expect(
      page.getByRole("combobox", { name: "Conversation", exact: true }),
    ).toBeVisible();
  };
  const notify = async (key) => {
    expect(
      await page.evaluate((sourceKey) => {
        const owner = window.fixtureRelay.snapshot();
        return window.fixtureNotify({
          sourceKey,
          target: {
            version: 1,
            kind: "conversation",
            scope: { viewer: owner.viewer, communityOrigin: owner.origin },
            channelId: "beta",
          },
          title: "Sample notification",
        });
      }, key),
    ).toBe(true);
  };
  await page.goto(app.origin);
  await settings();
  await choose("Conversation", "Alpha");
  await choose("Notification sound", "ping");
  await expect.poll(() => page.evaluate(() => window.audioStarts)).toBe(1);
  await choose("Conversation", "Beta");
  await choose("Notification sound", "bong");
  await expect.poll(() => page.evaluate(() => window.audioStarts)).toBe(2);
  await expect(
    page.getByRole("combobox", { name: "Notification sound", exact: true }),
  ).toHaveText("bong");
  await page.screenshot({ path: info.outputPath("SOUNDS_LIGHT_WIDE.png") });
  const soundRequests = [];
  page.on("request", (request) => {
    if (request.url().includes("/sounds/"))
      soundRequests.push(new URL(request.url()).pathname);
  });
  await notify("selected");
  await expect.poll(() => page.evaluate(() => window.notices.length)).toBe(1);
  await expect.poll(() => page.evaluate(() => window.audioStarts)).toBe(3);
  expect(soundRequests).toEqual(["/sounds/bong.mp3"]);
  await page.reload();
  await expect(
    page.getByRole("region", {
      name: "Conversation sound choices",
      exact: true,
    }),
  ).toBeVisible();
  await choose("Conversation", "Beta");
  await expect(
    page.getByRole("combobox", { name: "Notification sound", exact: true }),
  ).toHaveText("bong");
  await selectSettingsSection(page, "Appearance");
  await chooseColorMode(page, "Dark");
  await selectSettingsSection(
    page,
    "Conversation sounds",
    "Conversation sound choices",
  );
  await choose("Conversation", "Beta");
  await page.setViewportSize({ width: 480, height: 900 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "125%";
  });
  const sound = page.getByRole("combobox", {
    name: "Notification sound",
    exact: true,
  });
  await expect(sound).toBeEnabled();
  await expect(sound).toHaveText("bong");
  await sound.scrollIntoViewIfNeeded();
  await sound.focus();
  await page.screenshot({
    path: info.outputPath("SOUNDS_DARK_NARROW_LARGE_TEXT.png"),
  });
  await sound.press("Space");
  await expect(
    page.getByRole("option", { name: "bong", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Home");
  await expect(
    page.getByRole("option", { name: "Use default", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(sound).toHaveText("Use default");
  await expect(sound).toBeFocused();
  await choose("Notification sound", "bong");
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "";
  });
  await selectSettingsSection(page, "Manage plugins");
  await pluginAction(page, "Conversation sounds").click();
  await expect(pluginAction(page, "Conversation sounds")).toHaveAccessibleName(
    "Enable Conversation sounds",
  );
  soundRequests.length = 0;
  await notify("disabled");
  await expect.poll(() => page.evaluate(() => window.notices.length)).toBe(1);
  await expect.poll(() => soundRequests).toEqual(["/sounds/flutter.mp3"]);
});
