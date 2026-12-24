/**
 * Sidebar drag-to-dock: a section can be dropped on any edge of any pane (not
 * just the far left/right of the workspace), landing in the order of the open
 * panes, with top/bottom stacking a row under or over the pane that was split.
 */
import { test, expect, type Page } from "@playwright/test";

test.describe.configure({ timeout: 90_000 });

async function openProCanvas(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("fewer-tutorial-dismissed", "true");
    localStorage.setItem("fewer-tutorial-beginner-done", JSON.stringify([]));
  });
  await page.goto("/app?tier=pro");
  await page.getByRole("button", { name: "Load Sample" }).first().click();
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 15_000 });
  await page.waitForFunction(() => !!(window as unknown as { __fewer?: unknown }).__fewer);
}

/** Editors in leaf order (left to right, then top to bottom). */
const leafEditors = (page: Page) =>
  page.evaluate(() => {
    const h = (window as unknown as { __fewer: any }).__fewer;
    const walk = (n: any): string[] =>
      n.kind === "leaf" ? [n.area.editor] : [...walk(n.first), ...walk(n.second)];
    return walk(h.state().panelTree);
  });

async function dragGripTo(page: Page, sectionId: string, x: number, y: number) {
  const grip = page.locator(`button[aria-label="Reorder or dock ${sectionId}"]:visible`).first();
  await expect(grip).toBeVisible();
  await grip.scrollIntoViewIfNeeded();
  const box = (await grip.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 12 });
  await page.mouse.up();
}

const leafBox = async (page: Page, index: number) =>
  (await page.locator("[data-leaf-id]").nth(index).boundingBox())!;

test("a sidebar section docks on any edge of any pane, in open-pane order", async ({ page }) => {
  await openProCanvas(page);
  expect(await leafEditors(page)).toEqual(["graph"]);

  // Right edge of the graph pane: a column after it.
  let box = await leafBox(page, 0);
  await dragGripTo(page, "layout", box.x + box.width - 12, box.y + box.height / 2);
  await expect.poll(() => leafEditors(page)).toEqual(["graph", "layout"]);

  // Left edge of the layout pane: inserted between graph and layout.
  box = await leafBox(page, 1);
  await dragGripTo(page, "edges", box.x + 12, box.y + box.height / 2);
  await expect.poll(() => leafEditors(page)).toEqual(["graph", "edges", "layout"]);

  // Bottom edge of the middle pane: a row stacked under that pane only.
  box = await leafBox(page, 1);
  await dragGripTo(page, "tags", box.x + box.width / 2, box.y + box.height - 12);
  await expect.poll(() => leafEditors(page)).toEqual(["graph", "edges", "tags", "layout"]);
  const tagsBox = await leafBox(page, 2);
  expect(tagsBox.y).toBeGreaterThan(box.y + box.height / 2);
});
