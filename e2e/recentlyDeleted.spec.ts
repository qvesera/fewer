/**
 * Clear Canvas -> Recently Deleted (T-383), end to end: the confirmation no
 * longer claims the clear is permanent, Ctrl+Z restores the canvas as one
 * undo step, the cleared copy is listed in the sidebar, survives a reload
 * (IndexedDB on this device) and can be restored or deleted forever.
 */
import { test, expect, type Page } from "@playwright/test";

// Page load, sample load and the IndexedDB round trip happen inside each case;
// 30s is tight when four workers share one server.
test.describe.configure({ timeout: 90_000 });

interface FewerStore {
  state: () => { nodes: unknown[]; edges: unknown[]; past: unknown[] };
}

async function openSample(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("fewer-tutorial-dismissed", "true");
    localStorage.setItem("fewer-tutorial-beginner-done", JSON.stringify([]));
  });
  await page.goto("/app");
  await page.getByRole("button", { name: "Load Sample" }).first().click();
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 15_000 });
  await page.waitForFunction(() => !!(window as unknown as { __fewer?: unknown }).__fewer);
}

const nodeCount = (page: Page) =>
  page.evaluate(() => (window as unknown as { __fewer: FewerStore }).__fewer.state().nodes.length);

/** Open the Clear Canvas confirmation with its keyboard shortcut (Alt+Shift+N). */
async function openClearDialog(page: Page) {
  await page.keyboard.press("Alt+Shift+N");
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Clear through the confirmation dialog. */
async function clearCanvas(page: Page) {
  const dialog = await openClearDialog(page);
  await dialog.getByRole("button", { name: "Clear Canvas" }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => nodeCount(page)).toBe(0);
}

/**
 * Open the Recently Deleted tab of the Saved section in the sidebar (T-412:
 * the tab replaced the standalone section). `:visible` because the shell
 * renders a hidden mobile copy of the sidebar next to the desktop one.
 */
async function openDeletedSection(page: Page) {
  const section = page.locator('[data-section-id="directories"]:visible');
  await expect(section).toBeVisible();
  const header = section.locator('[role="button"][aria-expanded]').first();
  if ((await header.getAttribute("aria-expanded")) !== "true") await header.click();
  await section.getByRole("button", { name: "Recently Deleted" }).click();
  await expect(section.locator("[data-cleared-snapshot]").first()).toBeVisible();
  return section;
}

test("Clear Canvas says it can be undone, and Ctrl+Z restores the canvas as one step", async ({ page }) => {
  await openSample(page);
  const before = await nodeCount(page);
  expect(before).toBeGreaterThan(0);

  // The confirmation points at Recently Deleted and Ctrl+Z, not "cannot be undone".
  const dialog = await openClearDialog(page);
  await expect(dialog).toContainText("Recently Deleted");
  await expect(dialog).toContainText("Ctrl+Z restores it");
  await expect(dialog).not.toContainText("cannot be undone");
  await dialog.getByRole("button", { name: "Clear Canvas" }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => nodeCount(page)).toBe(0);

  await page.keyboard.press("Control+z");
  await expect.poll(() => nodeCount(page)).toBe(before);

  // The clear also saved a copy: one entry, labelled with the graph's source.
  const section = await openDeletedSection(page);
  await expect(section.locator("[data-cleared-snapshot]")).toHaveCount(1);
  await expect(section).toContainText("Sample graph");
  await expect(section).toContainText("Kept on this device only");
});

test("the cleared copy survives a reload and can be deleted forever", async ({ page }) => {
  await openSample(page);
  await clearCanvas(page);
  // Wait for the entry to be listed, which is what proves the IndexedDB write landed.
  await openDeletedSection(page);

  await page.reload();
  await page.waitForFunction(() => !!(window as unknown as { __fewer?: unknown }).__fewer);
  // The session cache dropped the empty canvas; the copy is still here.
  expect(await nodeCount(page)).toBe(0);
  const section = await openDeletedSection(page);
  await expect(section.locator("[data-cleared-snapshot]")).toHaveCount(1);

  await page.getByRole("button", { name: "Delete Sample graph forever" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Delete this copy forever?");
  await dialog.getByRole("button", { name: "Delete forever" }).click();
  // The tab keeps its own empty state once the last copy is gone.
  await expect(section.locator("[data-cleared-snapshot]")).toHaveCount(0);
  await expect(section).toContainText("Nothing here. Clearing the canvas keeps a copy here.");
});

test("Restore puts the cleared canvas back and takes the copy off the list", async ({ page }) => {
  await openSample(page);
  const before = await nodeCount(page);
  await clearCanvas(page);
  const section = await openDeletedSection(page);

  await page.getByRole("button", { name: "Restore Sample graph" }).click();
  await expect.poll(() => nodeCount(page)).toBe(before);
  // The Saved section stays; its Recently Deleted tab empties out.
  await expect(section.locator("[data-cleared-snapshot]")).toHaveCount(0);
});

test("Recently Deleted can be docked as a panel before anything is cleared, and updates when a canvas is cleared", async ({
  page,
}) => {
  // Docking belongs to the panel workspace, so this case seeds Pro.
  await page.addInitScript(() => {
    localStorage.setItem("fewer-tutorial-dismissed", "true");
    localStorage.setItem("fewer-tutorial-beginner-done", JSON.stringify([]));
  });
  await page.goto("/app?tier=pro");
  await page.getByRole("button", { name: "Load Sample" }).first().click();
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 15_000 });
  await page.waitForFunction(() => !!(window as unknown as { __fewer?: unknown }).__fewer);

  // Split a column off and point it at the Saved pane, then pick its Recently
  // Deleted tab. Nothing has been cleared yet on this device.
  const leaf = await page.evaluate(() => {
    const h = (window as unknown as { __fewer: any }).__fewer;
    const first = h.leaves()[0];
    h.state().splitArea(first, "h");
    const other = h.leaves().find((id: string) => id !== first) as string;
    h.state().setAreaEditor(other, "directories");
    return other;
  });
  const column = page.locator(`[data-leaf-id="${leaf}"]`);
  await expect(column).toBeVisible();
  await column.getByRole("button", { name: "Recently Deleted" }).click();
  // The panel itself with its own empty state, never the "unavailable" placeholder.
  await expect(column).toContainText("Nothing here. Clearing the canvas keeps a copy here.");
  await expect(column).not.toContainText("unavailable");

  // Clearing the canvas lists the kept copy right in the docked column.
  await clearCanvas(page);
  await expect(column.locator("[data-cleared-snapshot]").first()).toBeVisible();
});
