/**
 * Sidebar drag-to-dock: a section can be dropped on any edge of any pane (not
 * just the far left/right of the workspace), landing in the order of the open
 * panes, with top/bottom stacking a row under or over the pane that was split.
 */
import { test, expect, type Page } from "@playwright/test";
import { openMorePanels } from "./morePanels";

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

  // Connection Style lives in the More panels group (T-407): reveal it first.
  await openMorePanels(page);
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

/** Leaf boxes measured in the page, plus the workspace, for edge alignment. */
const layoutMetrics = (page: Page) =>
  page.evaluate(() => {
    const ws = document.querySelector("[data-panel-workspace]") as HTMLElement;
    const wr = ws.getBoundingClientRect();
    const leaves = [...document.querySelectorAll("[data-leaf-id]")].map((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, width: r.width };
    });
    return {
      ws: { left: wr.left, right: wr.right, width: wr.width },
      leaves,
      overflowX: ws.scrollWidth - ws.clientWidth,
    };
  });

test("a crowded 8-pane dock ends at the workspace edge instead of overflowing it", async ({ page }) => {
  await openProCanvas(page);

  // Dock seven sections, each onto the right edge of the rightmost pane.
  // Most of them live in the More panels group (T-407): open it once up front.
  await openMorePanels(page);
  const sections = ["file", "directories", "layout", "edges", "tags", "analytics", "rules"];
  for (let i = 0; i < sections.length; i++) {
    const last = await page.locator("[data-leaf-id]").last().boundingBox();
    await dragGripTo(page, sections[i], last!.x + last!.width - 12, last!.y + last!.height / 2);
    await expect.poll(async () => (await leafEditors(page)).length).toBe(i + 2);
  }
  expect((await leafEditors(page)).length).toBe(8);

  // At 1920px the workspace is wide enough for all eight 200px minimums plus
  // dividers, so every pane keeps its minimum and the last pane's right border
  // lands exactly on the workspace edge.
  await page.setViewportSize({ width: 1920, height: 900 });
  await expect
    .poll(async () => {
      const m = await layoutMetrics(page);
      return Math.abs(m.leaves[m.leaves.length - 1].right - m.ws.right);
    })
    .toBeLessThanOrEqual(1.5);
  const wide = await layoutMetrics(page);
  expect(wide.overflowX).toBeLessThanOrEqual(1);
  for (const leaf of wide.leaves) {
    expect(leaf.width).toBeGreaterThanOrEqual(199);
    expect(leaf.right).toBeLessThanOrEqual(wide.ws.right + 1.5);
  }

  // Narrow window: the minimums no longer fit, so they scale down and the tree
  // still ends exactly at the workspace edge with no overflow.
  await page.setViewportSize({ width: 1000, height: 700 });
  await expect
    .poll(async () => {
      const m = await layoutMetrics(page);
      return Math.abs(m.leaves[m.leaves.length - 1].right - m.ws.right);
    })
    .toBeLessThanOrEqual(1.5);
  const narrow = await layoutMetrics(page);
  expect(narrow.overflowX).toBeLessThanOrEqual(1);
  expect(narrow.leaves.some((l) => l.width < 200)).toBe(true);
  for (const leaf of narrow.leaves) {
    expect(leaf.width).toBeGreaterThan(40);
    expect(leaf.left).toBeGreaterThanOrEqual(narrow.ws.left - 1.5);
    expect(leaf.right).toBeLessThanOrEqual(narrow.ws.right + 1.5);
  }
});
