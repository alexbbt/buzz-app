// How much of each focused link card shows as Tab walks a rail, per engine.
// Usage: bin/node tests/fixtures/preview-rail-review/tab-check.mjs (server up)
const { chromium, webkit } = await import("@playwright/test");
for (const engine of [chromium, webkit]) {
  let b;
  try {
    b = await engine.launch();
  } catch (e) {
    console.log(engine.name(), "unavailable");
    continue;
  }
  const p = await b.newPage({ viewport: { width: 1600, height: 1000 } });
  await p.goto(
    "http://127.0.0.1:1447/tests/fixtures/preview-rail-review.html?show=discoverability",
  );
  await p.waitForTimeout(4000);
  for (const width of [320, 480, 720]) {
    const rail = p
      .locator(
        `#discoverability section[aria-label="${width}px column"] .buzz-scroll-row`,
      )
      .first();
    const cards = rail.locator("a[href]");
    await cards.first().focus();
    const out = [];
    for (let i = 1; i < 4; i++) {
      await p.keyboard.press(engine.name() === "webkit" ? "Alt+Tab" : "Tab");
      await p.waitForTimeout(500);
      out.push(
        await rail.evaluate((r) => {
          const a = document.activeElement;
          if (!r.contains(a)) return "left rail";
          const rr = r.getBoundingClientRect(),
            ar = a.getBoundingClientRect();
          const shown = Math.max(
            0,
            Math.min(rr.right, ar.right) - Math.max(rr.left, ar.left),
          );
          return `${Math.round((shown / ar.width) * 100)}% shown @${Math.round(r.scrollLeft)}`;
        }),
      );
    }
    console.log(engine.name(), width, out.join(" | "));
  }
  await b.close();
}
