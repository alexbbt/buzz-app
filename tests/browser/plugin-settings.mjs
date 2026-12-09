import { expect } from "@playwright/test";

// The details trigger stays named while Enable/Disable changes after activation.
export function pluginAction(page, name) {
  return page
    .getByRole("region", { name: "Manage plugins", exact: true })
    .getByRole("article")
    .filter({
      has: page.getByRole("button", {
        name: `View ${name} details`,
        exact: true,
      }),
    })
    .getByRole("button", { name: /^(Enable|Disable|Unavailable) / });
}

export async function selectPluginTab(page, name) {
  await page.getByRole("tab", { name, exact: true }).click();
}

export async function setPluginEnabled(page, name, enabled) {
  const action = pluginAction(page, name);
  const target = `${enabled ? "Disable" : "Enable"} ${name}`;
  await expect(
    page.getByRole("tab", { name: "Installed", exact: true }),
  ).toBeVisible();
  if (!(await action.isVisible())) {
    await selectPluginTab(page, "Installed");
    if (!(await action.isVisible())) await selectPluginTab(page, "Featured");
  }
  await expect(action).toBeVisible();
  if ((await action.getAttribute("aria-label")) === target) return;
  await action.click();
  await expect
    .poll(async () => {
      if (await action.count()) return action.getAttribute("aria-label");
      return target;
    })
    .toBe(target);
  if (!(await action.isVisible()))
    await selectPluginTab(page, enabled ? "Installed" : "Featured");
  await expect(action).toHaveAccessibleName(target);
}
