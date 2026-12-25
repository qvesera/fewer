import { test, expect, type Page } from "@playwright/test";
import { openMorePanels, openSidebarSection } from "./morePanels";
import { readFile } from "node:fs/promises";

/**
 * E2E smoke flows. Kept lean on purpose. E2E is the slowest CI job, so this
 * covers the flows unit tests can't: real canvas render, node selection, and
 * store transactions (add/delete/copy/undo/redo). Auth-gated features are
 * intentionally excluded (Add Child Node, Share, advanced menu items).
 */

// The sample-load button exists twice (top toolbar + React Flow's empty-canvas
// placeholder). The toolbar one renders first in DOM order, so take .first().
async function loadSample(page: Page) {
  await page.getByRole("button", { name: "Load Sample" }).first().click();
}

// Wait for the default sample graph to be on the canvas.
async function openCanvas(page: Page) {
  await page.goto("/app");
  await loadSample(page);
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 15000 });
}

const nodeByName = (page: Page, name: string) =>
  page.locator(".react-flow__node").filter({ hasText: name });

// The src folder card, matched by its header title. The root card also lists
// "src" as a child (and .first() on a substring can land on a mid-layout
// collapsed card), so select-by-header keeps these tests on the folder itself.
const srcHeader = (page: Page) =>
  page
    .locator(".react-flow__node")
    .filter({ has: page.locator(".text-sm.font-semibold", { hasText: /^src$/ }) });

// React Flow marks a selected node with a bare `selected` class token.
const selected = () => /(^|\s)selected(\s|$)/;

// The tutorial auto-opens on first visit and its overlay blocks clicks. Suppress
// it deterministically by pre-seeding the same localStorage keys the store reads.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("fewer-tutorial-dismissed", "true");
    localStorage.setItem("fewer-tutorial-beginner-done", JSON.stringify([]));
  });
});

test("loads the sample project and renders nodes", async ({ page }) => {
  await page.goto("/app");
  await loadSample(page);

  const nodes = page.locator(".react-flow__node");
  await expect(nodes.first()).toBeVisible({ timeout: 15000 });

  // A known deep file from SAMPLE_TREE reaches the canvas.
  await expect(nodeByName(page, "App.tsx").first()).toBeVisible({ timeout: 10000 });
});

// /app used to server-render the whole shell, which shipped Radix's useId values
// in the markup. React derives those ids from the render pass, so any client-only
// subtree (the ssr:false canvas tree/dialogs, the workspace restored from
// localStorage) shifted them and React re-rendered the navbar instead of
// hydrating it: "A tree hydrated but some attributes … didn't match" (#283).
// The shell is client-only now, so the invariant is simply: no Radix ids arrive
// from the server, which is also the only thing assertable here, because this
// suite runs a production build and React reports attribute mismatches only in
// development builds.
test("/app server markup carries no Radix-generated ids (#283)", async ({ request }) => {
  const res = await request.get("/app");
  expect(res.status()).toBe(200);
  const html = await res.text();
  expect(html).not.toContain('id="radix-');
});

test("adds a node, then undoes and redoes", async ({ page }) => {
  await openCanvas(page);

  // Alt+N opens the Add Node dialog (standalone, nothing selected).
  await page.keyboard.press("Alt+n");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible({ timeout: 10000 });

  await page.locator("#node-name").fill("notes.md");
  await dialog.getByRole("button", { name: /Create (folder|file)/ }).click();

  const newNode = nodeByName(page, "notes.md");
  await expect(newNode).toHaveCount(1, { timeout: 10000 });

  // Undo removes it.
  await page.keyboard.press("Control+z");
  await expect(newNode).toHaveCount(0, { timeout: 10000 });

  // Redo restores it.
  await page.keyboard.press("Control+Shift+z");
  await expect(newNode).toHaveCount(1, { timeout: 10000 });
});

test("deletes a node from the context menu, then undoes", async ({ page }) => {
  await openCanvas(page);

  // Match the src card by its header title (the root card contains "src" in its
  // child list too, and .first() on a substring can land on a mid-layout card).
  const node = srcHeader(page).first();
  const box = await node.boundingBox();
  await page.mouse.click(box!.x + box!.width / 2, box!.y + 10, { button: "right" });

  const deleteItem = page.getByRole("menuitem", { name: "Delete", exact: true });
  await expect(deleteItem).toBeVisible({ timeout: 5000 });
  await deleteItem.click({ force: true });
  await expect(srcHeader(page).first()).toHaveCount(0);

  // Undo brings the node (and its whole deleted subtree) back.
  await page.keyboard.press("Control+z");
  await expect(srcHeader(page).first()).toHaveCount(1);
});

// Regression (#281): dragging a card as the FIRST interaction, nothing selected,
// so `activeLeafId` was still null: painted the dragged card unselected on the
// canvas's next push, React Flow re-reported the empty selection, and
// store → canvas → React Flow → store repeated until React gave up with
// "Maximum update depth exceeded" and tore the canvas down. Selecting the card
// first avoided it (the view already had the id), which is why it looked like a
// "sometimes it works" bug.
//
// Both drag modes are covered, and the loop probe is on (`?debugLoop=1`) so a
// regression shows up as a burst of updates long before React's own limit:
// React Flow re-adopts every node whose identity changed, so a whole-canvas
// rebuild per frame is loud even when it does not trip the limit.
async function dragCard(page: Page, opts: { selectFirst: boolean }) {
  const errors: string[] = [];
  const bursts: string[] = [];
  page.on("console", (m) => {
    const text = m.text();
    if (m.type() === "error" || text.includes("Maximum update depth")) errors.push(text);
    if (text.startsWith("[loop]")) bursts.push(text);
  });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));

  await page.goto("/app?debugLoop=1");
  await loadSample(page);
  const card = srcHeader(page).first();
  await expect(card).toBeVisible({ timeout: 15000 });
  const before = (await card.boundingBox())!;
  const startX = before.x + before.width / 2;
  const startY = before.y + 10;

  if (opts.selectFirst) {
    await page.mouse.click(startX, startY);
    await expect(card).toHaveClass(selected(), { timeout: 10000 });
  }

  await page.mouse.move(startX, startY);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(startX + i * 14, startY + i * 8);
  await page.mouse.up();

  await expect
    .poll(async () => (await card.boundingBox())!.x, { timeout: 10000 })
    .toBeGreaterThan(before.x + 100);
  expect(errors.filter((e) => e.includes("Maximum update depth"))).toEqual([]);
  expect(bursts).toEqual([]);
}

test("dragging a card without selecting it first does not loop the canvas (#281)", async ({ page }) => {
  await dragCard(page, { selectFirst: false });
});

test("dragging an already selected card does not loop the canvas (#281)", async ({ page }) => {
  await dragCard(page, { selectFirst: true });
});

test("dragging a node is undoable", async ({ page }) => {
  await openCanvas(page);

  const node = srcHeader(page).first();
  const before = await node.boundingBox();
  const startX = before!.x + before!.width / 2;
  const startY = before!.y + 10;

  // Drag the card by its header, well clear of the child list.
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 180, startY + 140, { steps: 15 });
  await page.mouse.up();

  await expect
    .poll(async () => (await node.boundingBox())!.x, { timeout: 10000 })
    .toBeGreaterThan(before!.x + 120);

  // Panel views record moves now: undo snaps the card back to where it was.
  await page.keyboard.press("Control+z");
  await expect
    .poll(async () => (await node.boundingBox())!.x, { timeout: 10000 })
    .toBeLessThan(before!.x + 40);
});

// Regression: Organize went inert as soon as the active view held a
// viewSettings entry: dragging any card creates one, and clearing the per-view
// positions left the entry behind, so every later click only cleared positions
// that were already empty. The tree kept whatever arrangement it had, which is
// why a new Crown Shyness intensity rendered identically at 0 and 3×. Organize
// must hand the view back to the layout engine.
test("Organize re-flows the tree after a card was dragged", async ({ page }) => {
  await openCanvas(page);

  const node = srcHeader(page).first();
  const before = await node.boundingBox();

  // Drag the card by its header, well clear of the child list.
  const startX = before!.x + before!.width / 2;
  const startY = before!.y + 10;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 180, startY + 140, { steps: 15 });
  await page.mouse.up();

  await expect
    .poll(async () => (await node.boundingBox())!.x, { timeout: 10000 })
    .toBeGreaterThan(before!.x + 120);

  // Layout starts folded (T-407): open it before using Organize.
  await openSidebarSection(page, "Layout");
  await page.getByRole("button", { name: "Organize" }).first().click();

  // The card snaps back to the arrangement the sample loaded with, i.e. the
  // per-view override was dropped and the layout really re-ran.
  await expect
    .poll(async () => Math.abs((await node.boundingBox())!.x - before!.x), { timeout: 10000 })
    .toBeLessThan(40);
});

test("node context menu offers cut, duplicate, and delete", async ({ page }) => {
  await openCanvas(page);

  await srcHeader(page).first().hover();
  const box = await srcHeader(page).first().boundingBox();
  await page.mouse.click(box!.x + box!.width / 2, box!.y + 10, { button: "right" });

  // Items carry a shortcut hint (aria-hidden, so it is not part of the
  // accessible name): match on the leading action name.
  await expect(page.getByRole("menuitem", { name: /^Duplicate/ }).first()).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /^Delete/ }).first()).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /^Cut/ }).first()).toBeVisible();
  // Shortcut hints render as their own text but stay OUT of the accessible name
  // (aria-hidden), and a key-having item actually shows its key.
  await expect(page.getByRole("menuitem", { name: "Unparent", exact: true })).toBeVisible();
  await expect(page.getByText("Alt+Shift+P").first()).toBeVisible();
});

// Regression: the folder context menu renders in a portal that is still a
// React-tree child of the node card. Without stopping synthetic propagation
// there, the browser's post-pointerup click bubbled into React Flow's
// NodeWrapper onClick, re-selecting the right-clicked folder AFTER "Select
// Children" had set the real selection: leaving the folder itself selected.
test("Select Children selects the folder's children, not the folder", async ({ page }) => {
  await openCanvas(page);

  // Match the src card by its header title (the root card also contains the
  // text "src" in its child list), then right-click the header strip so the
  // menu targets the folder itself, not one of the child chips inside it.
  const src = page
    .locator(".react-flow__node")
    .filter({ has: page.locator(".text-sm.font-semibold", { hasText: /^src$/ }) })
    .first();
  const box = await src.boundingBox();
  await page.mouse.click(box!.x + box!.width / 2, box!.y + 10, { button: "right" });

  const selectChildren = page.getByRole("menuitem", { name: "Select Children" });
  await expect(selectChildren).toBeVisible({ timeout: 5000 });
  await selectChildren.click({ force: true });

  const selectedNodes = page.locator(".react-flow__node.selected");
  await expect(selectedNodes).toHaveCount(7, { timeout: 10000 });
  await expect(src).not.toHaveClass(selected());
});

// Shift+drag box select starts on empty pane (React Flow ignores drags that
// begin on a card) and its rect must fully contain the target, the default
// SelectionMode.Full only selects cards the rect encloses.
async function boxSelect(page: Page, targetName: string) {
  // The sample graph mounts its child cards a beat after the root card, and a
  // single eager read raced on slow CI runners ("card src must be on the
  // canvas" with the whole suite red). Poll until the target is really there,
  // then take the geometry snapshot the drag needs.
  const scanCards = () =>
    page.locator(".react-flow__node").evaluateAll((els) =>
      els.map((e) => {
        const r = e.getBoundingClientRect();
        return {
          x: r.x,
          y: r.y,
          w: r.width,
          h: r.height,
          // Cards render their own title first, so match the header, not a child
          // chip that happens to mention the folder (root lists "src" too).
          title: (e as HTMLElement).innerText.split("\n")[0].trim(),
        };
      }),
    );
  await expect
    .poll(async () => (await scanCards()).some((c) => c.title === targetName), { timeout: 10000 })
    .toBe(true);
  const cards = await scanCards();
  const target = cards.find((c) => c.title === targetName);
  expect(target, `card "${targetName}" must be on the canvas`).toBeTruthy();

  const pane = (await page.locator(".react-flow__pane").boundingBox())!;
  const hitsCard = (x: number, y: number) =>
    cards.some((c) => x > c.x - 6 && x < c.x + c.w + 6 && y > c.y - 6 && y < c.y + c.h + 6);

  let start: { x: number; y: number } | null = null;
  for (let y = pane.y + 20; y < pane.y + pane.height - 20 && !start; y += 40) {
    for (let x = pane.x + 20; x < pane.x + pane.width - 20 && !start; x += 40) {
      if (!hitsCard(x, y) && !hitsCard(x + 2, y + 2)) start = { x, y };
    }
  }
  expect(start, "empty pane point to start the box select from").toBeTruthy();

  const end = {
    x: start!.x < target!.x ? target!.x + target!.w + 12 : target!.x - 12,
    y: start!.y < target!.y ? target!.y + target!.h + 12 : target!.y - 12,
  };

  await page.keyboard.down("Shift");
  await page.mouse.move(start!.x, start!.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 10 });
  await page.mouse.up();
  await page.keyboard.up("Shift");
}

// Regression (#180): finishing a Shift+drag box select leaves React Flow's
// group-selection rect (.react-flow__nodesselection-rect) painted over the
// selected cards with `pointer-events: all`. It sits above them (z-index 3 and
// later in DOM order), so Ctrl+click landed on the rect and the card never saw
// it: a card selected by box select could not be deselected until you clicked
// empty canvas. globals.css now makes that rect click-through.
test("ctrl+click deselects a card that a shift-drag box select selected", async ({ page }) => {
  await openCanvas(page);
  await boxSelect(page, "src");

  const src = srcHeader(page).first();
  await expect(src).toHaveClass(selected(), { timeout: 10000 });

  // Coordinate click rather than locator.click(): no actionability wait should
  // be able to mask (or fake) the deselection.
  const box = (await src.boundingBox())!;
  await page.keyboard.down("Control");
  await page.mouse.move(box.x + box.width / 2, box.y + 12);
  await page.mouse.down();
  await page.mouse.up();
  await page.keyboard.up("Control");

  await expect(src).not.toHaveClass(selected(), { timeout: 5000 });
});

test("clicking empty canvas clears the selection, so the next Ctrl+click starts fresh", async ({ page }) => {
  await openCanvas(page);
  await boxSelect(page, "src");

  // How many cards the rect encloses depends on layout, what matters is that
  // the selection is non-trivial before the click.
  const selectedNodes = page.locator(".react-flow__node.selected");
  expect(await selectedNodes.count()).toBeGreaterThan(1);

  // Click empty canvas (top-left of the pane; the graph is centred).
  const pane = (await page.locator(".react-flow__pane").boundingBox())!;
  await page.mouse.click(pane.x + 12, pane.y + 12);
  await expect(selectedNodes).toHaveCount(0);

  // The regression: the store kept the box-selected ids (the empty report is
  // advisory and gets dropped once the pointer is up), so Ctrl+clicking a
  // fresh card resurrected all of them. Now only the clicked card is selected.
  const src = srcHeader(page);
  await src.click({ modifiers: ["Control"] });
  await expect(selectedNodes).toHaveCount(1);
  await expect(src).toHaveClass(selected());
});

// T-344: Ctrl+F and Ctrl+K are the same surface. Ctrl+F arms the card filter,
// and the palette is non-modal there, so no backdrop covers the canvas it dims.
test("Ctrl+F filters cards from the launcher and jumps to the match", async ({ page }) => {
  await openCanvas(page);

  await page.keyboard.press("Control+f");
  const input = page.getByPlaceholder("Filter cards…");
  await expect(input).toBeVisible({ timeout: 10000 });
  await expect(input).toBeFocused();
  // Non-modal: Radix renders no overlay, so nothing sits between the field and
  // the canvas it filters (T-344).
  await expect(page.locator('[data-slot="dialog-overlay"]')).toHaveCount(0);

  await input.fill("CustomNode");
  const row = page.getByRole("option", { name: /CustomNode\.tsx/ }).first();
  await expect(row).toBeVisible();
  await page.keyboard.press("Enter");

  await expect(page.getByRole("combobox")).toBeHidden();
  await expect(page.locator(".react-flow__node.selected").filter({ hasText: "CustomNode.tsx" }).first())
    .toBeVisible({ timeout: 10000 });
});

// The navbar field is a trigger now: it opens the same surface, it does not own
// the query.
test("the navbar field opens the launcher in filter mode", async ({ page }) => {
  await openCanvas(page);

  await page.getByRole("button", { name: /Search cards and actions/ }).click();
  await expect(page.getByPlaceholder("Filter cards…")).toBeVisible({ timeout: 10000 });
});

// Non-modal means the canvas stays live behind the field: clicking it closes the
// launcher instead of the click being swallowed by a backdrop.
test("an outside click closes the launcher", async ({ page }) => {
  await openCanvas(page);

  await page.keyboard.press("Control+f");
  await expect(page.getByPlaceholder("Filter cards…")).toBeVisible({ timeout: 10000 });
  await page.locator(".react-flow__pane").first().click({ position: { x: 6, y: 6 } });
  await expect(page.getByRole("combobox")).toBeHidden();
});

// T-364: at a narrow width the card rows used to push the grid track past the
// dialog (the path span had no min-w-0), so the right side of every row was
// clipped, and the reserved scrollbar gutter made the right inset 6px deeper
// than the left. The row and its keycap stay inside the dialog, both insets
// match, and the list never scrolls sideways.
test("the launcher keeps its rows inside the dialog at a narrow width (T-364)", async ({ page }) => {
  await openCanvas(page);
  await page.setViewportSize({ width: 420, height: 800 });

  await page.keyboard.press("Control+f");
  const input = page.getByPlaceholder("Filter cards…");
  await expect(input).toBeVisible({ timeout: 10000 });
  await input.fill("*.ts");

  const m = await page.evaluate(() => {
    const content = document.querySelector('[data-slot="dialog-content"]')!.getBoundingClientRect();
    const list = document.querySelector("[cmdk-list]") as HTMLElement;
    const row = document.querySelector("[cmdk-item]")!.getBoundingClientRect();
    const keycap = document.querySelector("[cmdk-item] kbd")!.getBoundingClientRect();
    return {
      contentLeft: content.left,
      contentRight: content.right,
      rowLeft: row.left,
      rowRight: row.right,
      keycapRight: keycap.right,
      listClient: list.clientWidth,
      listScroll: list.scrollWidth,
    };
  });

  expect(m.listScroll).toBeLessThanOrEqual(m.listClient);
  expect(m.rowLeft).toBeGreaterThanOrEqual(m.contentLeft);
  expect(m.rowRight).toBeLessThanOrEqual(m.contentRight);
  expect(m.keycapRight).toBeLessThanOrEqual(m.contentRight);
  // Left and right insets agree within a pixel: no one-sided gutter.
  const left = m.rowLeft - m.contentLeft;
  const right = m.contentRight - m.rowRight;
  expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
});

test("opens the export panel", async ({ page }) => {
  await openCanvas(page);

  await page.getByRole("button", { name: "Export" }).click();

  // Unique to the export sheet.
  await expect(page.getByRole("button", { name: "Download" })).toBeVisible({ timeout: 10000 });
  await expect(page.getByText("Generate Share Link")).toBeVisible();
});

// T-292 and T-341: one search box over the app's own actions. The points unit
// tests cannot see: the shortcut reaches the dialog, the input takes focus, the
// empty state stays short and unscrollable, the fuzzy match narrows the list, and
// Enter runs the row it highlighted.
test("the command palette opens on Ctrl+K and runs the highlighted command", async ({ page }) => {
  await openCanvas(page);

  await page.keyboard.press("Control+k");
  // The placeholder changes in argument mode, so the field is found by role.
  const input = page.getByRole("combobox");
  await expect(input).toBeVisible({ timeout: 10000 });
  await expect(input).toBeFocused();

  // T-341: the corner belongs to the content. No drag handle, no minimize.
  await expect(page.getByLabel("Drag dialog to move")).toHaveCount(0);
  await expect(page.getByLabel("Minimize dialog")).toHaveCount(0);

  // A cold palette is a short suggested list, not a 30-row catalog on a scroller.
  const options = page.getByRole("option");
  expect(await options.count()).toBeLessThanOrEqual(10);
  const overflow = await page.locator("[cmdk-list]").evaluate((el) => el.scrollHeight - el.clientHeight);
  expect(overflow).toBeLessThanOrEqual(1);

  // Fuzzy: the words have to find "Export graph" among the catalog. (Not "expo":
  // since T-343 that also prefix-matches real files like exportUtils.ts, which
  // rank above commands.)
  await input.fill("export graph");
  const exportRow = page.getByRole("option", { name: /Export graph/ });
  await expect(exportRow).toBeVisible();
  await expect(page.getByRole("option")).toHaveCount(1);

  // Export takes a value since T-342: Enter opens the form, then png runs it.
  await page.keyboard.press("Enter");
  await expect(page.getByRole("option", { name: /^SVG/ })).toBeVisible();
  await input.fill("export png");
  await page.keyboard.press("Enter");
  await expect(input).toBeHidden();
  // The palette closed and its command ran: the export panel is up.
  await expect(page.getByRole("button", { name: "Download" })).toBeVisible({ timeout: 10000 });
});

// T-342: a value typed in the same field, resolved before anything runs.
test("the palette takes an inline argument", async ({ page }) => {
  await openCanvas(page);
  await page.keyboard.press("Control+k");
  const input = page.getByPlaceholder("Search actions…");
  await expect(input).toBeVisible({ timeout: 10000 });

  await input.fill("export png");
  const row = page.getByRole("option", { name: /Export as PNG/ });
  await expect(row).toBeVisible();
  await expect(page.getByRole("option")).toHaveCount(1);

  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Download" })).toBeVisible({ timeout: 10000 });
});

// T-343: the same field finds cards. Cards rank above the commands, so Enter on a
// card query lands on the card, not on a command that happens to share letters.
test("the palette finds a card and centers it", async ({ page }) => {
  await openCanvas(page);
  await page.keyboard.press("Control+k");
  const input = page.getByRole("combobox");
  await expect(input).toBeVisible({ timeout: 10000 });

  await input.fill("App.tsx");
  const cardRow = page.getByRole("option", { name: /App\.tsx/ }).first();
  await expect(cardRow).toBeVisible();
  await page.keyboard.press("Enter");

  await expect(input).toBeHidden();
  // Selected on the canvas, and the palette handed the zoom to the canvas.
  await expect(page.locator(".react-flow__node.selected").filter({ hasText: "App.tsx" }).first())
    .toBeVisible({ timeout: 10000 });
});

// A row that needs a selection says why instead of running into a no-op.
test("palette rows that need a selection explain themselves", async ({ page }) => {
  await openCanvas(page);
  await page.keyboard.press("Control+k");
  const input = page.getByPlaceholder("Search actions…");
  await expect(input).toBeVisible({ timeout: 10000 });
  await input.fill("delete");
  const del = page.getByRole("option", { name: /Delete the selected cards/ });
  await expect(del).toHaveAttribute("aria-disabled", "true");
  await expect(del).toContainText("select cards");
});

// T-365: a query that names a setting shows its control under the field, and the
// control edits the setting live without closing the palette.
test("the palette edits a setting inline", async ({ page }) => {
  await openCanvas(page);
  await page.keyboard.press("Control+k");
  const input = page.getByPlaceholder("Search actions…");
  await expect(input).toBeVisible({ timeout: 10000 });

  await input.fill("crown shyness");
  await expect(page.getByRole("option", { name: /Crown Shyness/ })).toBeVisible();
  const dialog = page.getByRole("dialog", { name: "Command palette" });
  const slider = dialog.getByRole("slider", { name: "Crown Shyness intensity", exact: true });
  await expect(slider).toBeVisible();

  // Enter hands keyboard focus to the control; one step right raises the value.
  await page.keyboard.press("Enter");
  await expect(slider).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(dialog.getByText("1.1×")).toBeVisible();
  // A setting edit is not a command that closes the launcher.
  await expect(input).toBeVisible();
});


// The PNG rasterizer decodes the exported SVG in an <img>; if that document is
// not well-formed the browser refuses it and nothing downloads (T-219: the
// watermark mark carried xlink:href without xmlns:xlink, which broke every
// signed-out export: branding is forced on for guests). No unit test can see
// this: happy-dom never decodes images.
test("downloads a PNG (T-219)", async ({ page }) => {
  await openCanvas(page);

  await page.getByRole("button", { name: "Export" }).click();
  // T-222: the raster control says what it actually does (pixel scale), not "Quality".
  await expect(page.getByText("Resolution")).toBeVisible();
  await page.getByRole("button", { name: "PNG" }).click();

  const download = page.waitForEvent("download", { timeout: 30000 });
  await page.getByRole("button", { name: "Download" }).click();
  const file = await download;

  expect(file.suggestedFilename()).toMatch(/^fewer-\d{8}-\d{4}\.png$/);
  await expect(page.getByText("Export failed")).toHaveCount(0);
});

// T-221: an SVG drawn in an <img> may only use fonts declared inside itself, so
// the export inlines the app's @font-face. Reading the downloaded file is the
// only layer that can prove the embedding really happened in a browser.
test("SVG export carries the app's @font-face (T-221)", async ({ page }) => {
  // SVG is an advanced format and `advancedImportFormats` needs the `free` tier, 
  // signed-out guests are below it. This suite's build allows `?tier=`, which is
  // how groups.spec drives its own advanced-format round trip.
  await page.goto("/app?tier=free");
  await loadSample(page);
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 15000 });

  await page.getByRole("button", { name: "Export" }).click();
  await page.getByRole("button", { name: /SVG/ }).click();

  const download = page.waitForEvent("download", { timeout: 30000 });
  await page.getByRole("button", { name: "Download" }).click();
  const file = await download;

  expect(file.suggestedFilename()).toMatch(/^fewer-\d{8}-\d{4}\.svg$/);
  const path = await file.path();
  const svg = await readFile(path!, "utf8");
  expect(svg).toContain("@font-face");
  expect(svg).toContain("<![CDATA[");
  expect(svg).toContain("format(\"woff2\")");
  expect(svg).toContain("base64,");
});

test("copy and paste duplicates a selected node", async ({ page }) => {
  await openCanvas(page);

  const node = nodeByName(page, "App.tsx").first();
  await node.click();
  await expect(node).toHaveClass(selected());

  const before = await page.locator(".react-flow__node").count();

  await page.keyboard.press("Control+c");
  await page.keyboard.press("Control+v");

  await expect(page.locator(".react-flow__node")).toHaveCount(before + 1);
});

// Regression: a post-mount layout-direction change (responsive default on
// screens <2560×1440, or cloud/local settings sync) used to remount the whole
// ReactFlow tree via `key={direction}`, after which dragging the minimap no
// longer panned the canvas (@xyflow/react 12.11.2 fails to re-bind the minimap
// zoom listeners when its panZoom instance is replaced). Seed a saved "LR"
// direction so settings sync flips TB→LR after mount, then drag the minimap.
test("minimap drag pans the canvas after a post-mount direction change", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "fewer-user-settings",
      JSON.stringify({ version: 1, direction: "LR" }),
    );
  });

  await page.goto("/app");
  await loadSample(page);
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 15000 });

  const minimap = page.locator(".react-flow__minimap");
  await expect(minimap).toBeVisible({ timeout: 10000 });

  const viewport = page.locator(".react-flow__viewport");
  await viewport.waitFor({ state: "attached" });
  const before = await viewport.getAttribute("style");

  const box = await minimap.boundingBox();
  expect(box).not.toBeNull();
  const x = box!.x + box!.width / 2;
  const y = box!.y + box!.height / 2;

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 40, { steps: 5 });
  await page.waitForTimeout(150);
  const after = await viewport.getAttribute("style");
  await page.mouse.up();

  expect(after).not.toBe(before);

  // T-247: the map is a fill-based paint, not a wireframe, chips carry no
  // outline, everything outside the viewport is dimmed by one evenodd path,
  // and the viewport rectangle is stroked with the selection accent (it used to
  // share the folder orange, so selection and viewport were both invisible).
  const chipPaths = await minimap.locator("path").evaluateAll((ps) =>
    ps.map((p) => ({ stroke: p.getAttribute("stroke"), fillRule: p.getAttribute("fill-rule") })),
  );
  expect(chipPaths.length).toBeGreaterThanOrEqual(4);
  expect(chipPaths.slice(0, 3).every((p) => p.stroke === "none")).toBe(true);
  expect(chipPaths.some((p) => p.fillRule === "evenodd")).toBe(true);
  const selectRing = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue("--fewer-select-ring").trim(),
  );
  await expect(minimap.locator("rect").first()).toHaveAttribute("stroke", selectRing);

  // The map's SURFACE is the themed panel. React Flow paints its own
  // `.react-flow__minimap` background: `--xy-minimap-background-color-default`,
  // i.e. #fff, and that white sheet sat on top of the panel, so the minimap
  // read as a white card in every dark/custom theme (the chips and the mask were
  // correct the whole time, which is what made it confusing).
  const surfaces = await page.evaluate(() => {
    const probe = document.createElement("div");
    probe.style.background = "color-mix(in srgb, var(--background) 80%, transparent)";
    document.body.appendChild(probe);
    const frosted = getComputedStyle(probe).backgroundColor;
    probe.remove();
    const svg = document.querySelector("svg.react-flow__minimap")!;
    const panel = svg.closest(".react-flow__panel")!;
    return {
      frosted,
      svgBg: getComputedStyle(svg).backgroundColor,
      panelBg: getComputedStyle(panel).backgroundColor,
    };
  });
  expect(surfaces.svgBg).toBe("rgba(0, 0, 0, 0)");
  expect(surfaces.panelBg).toBe(surfaces.frosted);
});

// The minimap's surface follows the ACTIVE theme: the frosted panel and the dim
// sheet are both `--background`-derived. It did not: the canvas keyed "dark" off
// `themeMode === "dark"`, and custom themes strip both `light` and `dark` from
// <html>, so every custom theme read as light: a dark purple theme got a white
// scrim over its map (and a near-invisible panel border). #582 follow-up.
test("minimap panel and dim sheet follow a custom dark theme", async ({ page }) => {
  const customTheme = {
    version: 1,
    background: { color: "#301b4d", opacity: 1 },
    defaultText: { color: "#f5d0fe", opacity: 1 },
    subtleText: { color: "#c4b5fd", opacity: 1 },
    folderBg: { color: "#7c3aed", opacity: 0.25 },
    fileBg: { color: "#db2777", opacity: 0.25 },
    folderIcon: { color: "#fbbf24", opacity: 1 },
    fileIcon: { color: "#f472b6", opacity: 1 },
    handle: { color: "#22d3ee", opacity: 1 },
    edge: { color: "#a78bfa", opacity: 0.6 },
    bgDot: { color: "#4c1d95", opacity: 1 },
    selectRing: { color: "#22d3ee", opacity: 1 },
  };
  await page.addInitScript((theme) => {
    localStorage.setItem("fewer-theme", "custom");
    localStorage.setItem("fewer-custom-theme", JSON.stringify(theme));
  }, customTheme);

  await page.goto("/app");
  await loadSample(page);
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 15000 });

  const minimap = page.locator(".react-flow__minimap");
  await expect(minimap).toBeVisible({ timeout: 10000 });

  const surfaces = await page.evaluate(() => {
    // Resolve the token the way CSS does, so the comparison survives oklch/hex.
    const probe = document.createElement("div");
    probe.style.color = "var(--background)";
    probe.style.background = "color-mix(in srgb, var(--background) 80%, transparent)";
    document.body.appendChild(probe);
    const background = getComputedStyle(probe).color;
    const frosted = getComputedStyle(probe).backgroundColor;
    probe.remove();
    const panel = document.querySelector<HTMLElement>(".react-flow__panel");
    const mask = document.querySelector("svg.react-flow__minimap path[fill-rule=evenodd]");
    return {
      background,
      frosted,
      panel: panel ? getComputedStyle(panel).backgroundColor : null,
      mask: mask ? getComputedStyle(mask as Element).fill : null,
    };
  });

  expect(surfaces.mask).toBe(surfaces.background);
  expect(surfaces.panel).toBe(surfaces.frosted);
});

// Splitting while a card is selected used to crash: the new leaf had no
// selection of its own, so it painted the SHARED selection, reported it back,
// and the two canvases traded `activeLeafId`: each flip re-pushing the other's
// edges: until React hit its 50-nested-update limit and tore the tree down
// (#285). Pro-only (the corner grip is gated on panelWorkspace), which is why
// this suite's build sets NEXT_PUBLIC_ALLOW_TIER_OVERRIDE so `?tier=` works.
test("splitting the canvas while a card is selected keeps both canvases alive (#285)", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto("/app?tier=pro");
  await loadSample(page);
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 15000 });
  // Let the initial fit settle before selecting: the viewport transform is
  // still animating while cards mount (the canvas culls to the viewport since
  // T-239), and a click that lands mid-fit can end up on a card the fit then
  // pans out of view: unmounted, so `.selected` counts zero.
  const vp = page.locator(".react-flow__viewport");
  let lastTransform = "";
  await expect
    .poll(
      async () => {
        const t = (await vp.getAttribute("style")) ?? "";
        const settled = t !== "" && t === lastTransform;
        lastTransform = t;
        return settled;
      },
      { timeout: 10000 },
    )
    .toBe(true);

  // The precondition: a non-empty selection.
  await page.locator(".react-flow__node").first().click();
  await expect(page.locator(".react-flow__node.selected")).toHaveCount(1);

  // Drag the bottom-right corner grip inward: inside the leaf → split mode.
  const box = await page.locator(".react-flow").first().boundingBox();
  expect(box).not.toBeNull();
  const sx = box!.x + box!.width - 6;
  const sy = box!.y + box!.height - 6;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(sx - 70, sy - 35, { steps: 5 });
  await page.mouse.up();

  await expect(page.locator(".react-flow")).toHaveCount(2, { timeout: 10000 });
  expect(errors.filter((e) => /Maximum update depth/i.test(e))).toEqual([]);
});

// Each split pane must show its OWN path (T-245): the bar read the shared
// selection, so after touching one pane every bar mirrored the last-touched
// one: the "known quirk" the restore (PR #577) documented.
test("each split pane shows its own breadcrumb path (T-245)", async ({ page }) => {
  await page.goto("/app?tier=pro");
  await loadSample(page);
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 15000 });

  // Let the initial fit settle so the src header click lands on the card.
  const vp = page.locator(".react-flow__viewport");
  let lastTransform = "";
  await expect
    .poll(
      async () => {
        const t = (await vp.getAttribute("style")) ?? "";
        const settled = t !== "" && t === lastTransform;
        lastTransform = t;
        return settled;
      },
      { timeout: 10000 },
    )
    .toBe(true);

  // Pane 1 selects src → its bar reads fewer › src.
  await srcHeader(page).click();
  const pane1 = page.locator("[data-leaf-id]").first();
  const pane2 = page.locator("[data-leaf-id]").nth(1);
  const bar1 = pane1.getByTestId("breadcrumb-bar");
  await expect(bar1).toBeVisible();
  await expect(bar1).toContainText("src");

  // Split via the bottom-right corner grip (Pro: panelWorkspace).
  const box = await page.locator(".react-flow").first().boundingBox();
  expect(box).not.toBeNull();
  const sx = box!.x + box!.width - 6;
  const sy = box!.y + box!.height - 6;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(sx - 70, sy - 35, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator(".react-flow")).toHaveCount(2, { timeout: 10000 });

  // Pane 1 keeps its own path; pane 2 has no selection of its own → no bar
  // (pre-T-245 both bars mirrored the shared src selection).
  await expect(bar1).toContainText("src");
  await expect(pane2.getByTestId("breadcrumb-bar")).toHaveCount(0);

  // Select the App card inside PANE 2 → it grows its own path… (file labels
  // drop their extension in treeToGraph: "App.tsx" → "App".)
  await pane2.locator(".react-flow__node").filter({ hasText: "App.tsx" }).first().click();
  const bar2 = pane2.getByTestId("breadcrumb-bar");
  await expect(bar2).toBeVisible();
  await expect(bar2).toContainText("App");
  await expect(bar2.locator("button")).toHaveCount(3);

  // …and pane 1 still shows its own, unchanged (fewer › src, no App).
  await expect(bar1).toContainText("src");
  await expect(bar1).not.toContainText("App");
  await expect(bar1.locator("button")).toHaveCount(2);
});

// Changing the layout direction or running Organize re-fits the view to the
// whole graph (#286). Zoom in first, otherwise the fit is a geometric no-op and
// the assertion would be vacuous: the point is that a user working close to a
// card gets the whole graph back after the re-flow.
async function zoomIntoTheGraph(page: import("@playwright/test").Page) {
  const flow = page.locator(".react-flow").first();
  await flow.hover({ position: { x: 200, y: 200 } });
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -900);
  await page.keyboard.up("Control");
  await page.waitForTimeout(400);
  return page.locator(".react-flow__viewport").first().getAttribute("style");
}

test("Organize re-fits the view to the whole graph (#286)", async ({ page }) => {
  await page.goto("/app");
  await loadSample(page);
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 15000 });

  const zoomedIn = await zoomIntoTheGraph(page);

  await openSidebarSection(page, "Layout");
  await page.getByRole("button", { name: "Organize" }).click();
  // The fit runs 120ms after the re-flow so it targets the settled layout.
  await page.waitForTimeout(900);

  const after = await page.locator(".react-flow__viewport").first().getAttribute("style");
  expect(after).not.toBe(zoomedIn);
});

test("changing the layout direction re-fits the view to the whole graph (#286)", async ({ page }) => {
  await page.goto("/app");
  await loadSample(page);
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 15000 });

  const zoomedIn = await zoomIntoTheGraph(page);

  // LayoutPicker: "Vertical" (TB) → "Horizontal" (LR).
  await openSidebarSection(page, "Layout");
  await page.getByRole("button", { name: /Horizontal/ }).first().click();
  await page.waitForTimeout(900);

  const after = await page.locator(".react-flow__viewport").first().getAttribute("style");
  expect(after).not.toBe(zoomedIn);
});

// Below zoom 0.3 every folder drops its child rows and paints as the same
// one-line pill a user-collapsed folder shows (T-250 LOD). The flip is
// deferred 250ms past the zoom animation, so each step waits it out. Zooming
// back past the seam brings the rows back: the flip is purely visual and
// writes no collapse state.
test("zooming out past the LOD seam collapses folders to pills and back (T-250)", async ({ page }) => {
  await openCanvas(page);

  const src = srcHeader(page);
  await expect(src).toBeVisible({ timeout: 10000 });
  // The expanded card lists its children as rows.
  await expect(src.getByText("components")).toHaveCount(1);

  // Zoom out button step is ×2 per click; three land below the 0.3 seam from
  // any fit zoom (1 → 0.125, clamped at React Flow's minZoom 0.15).
  const zoomOut = page.getByRole("button", { name: "Zoom out (-)" });
  for (let i = 0; i < 3; i++) await zoomOut.click();
  await page.waitForTimeout(600); // 250ms animation + 250ms deferral + settle

  await expect(src.getByText("components")).toHaveCount(0); // rows gone
  await expect(src.getByText("7 items")).toHaveCount(1); // the pill's count survives

  const zoomIn = page.getByRole("button", { name: "Zoom in (+)" });
  for (let i = 0; i < 3; i++) await zoomIn.click();
  await page.waitForTimeout(600);

  await expect(src.getByText("components")).toHaveCount(1); // rows are back
});

test("sidebar sections and settings explain themselves on hover (T-173)", async ({ page }) => {
  // tier=pro: the Advanced tab's Layout Policy is a pro/basic-mode gate, and
  // the override is inlined into the build the webServer serves.
  await page.goto("/app?tier=pro");

  // Sidebar: each section carries an About tip; hovering it shows the sentence
  // without opening the section it explains. Connection Style sits in the More
  // panels group (T-407) and starts folded, so "still closed" is provable. The
  // header's accessible name carries its drag label, so it is found by its
  // section id.
  await openMorePanels(page);
  const sectionHeader = page
    .locator('[data-section-id="edges"] [role="button"][aria-expanded]')
    .first();
  await expect(sectionHeader).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("button", { name: "About Connection Style" }).hover();
  await expect(page.getByRole("tooltip")).toContainText(/solid, dashed or dotted/);
  await expect(sectionHeader).toHaveAttribute("aria-expanded", "false");

  // Settings: the explainers are off the panel - sr-only, wired to their
  // control - until their tip is engaged.
  await page.getByRole("button", { name: "Open settings" }).click();
  await page.getByRole("tab", { name: "Advanced" }).click();
  await expect(page.getByText(/Extra spacing between sibling branches/)).toHaveClass(/sr-only/);
  await expect(page.getByRole("switch", { name: "Auto-relayout" })).toHaveAttribute(
    "aria-describedby",
    "hint-auto-relayout",
  );
  await page.getByRole("button", { name: "About Crown Shyness" }).hover();
  await expect(page.getByRole("tooltip")).toContainText(/Extra spacing between sibling branches/);
});

// The brand mark + home link in the app header (T-209): #448 meant to drop
// the shell variant of the brand block and deleted the whole ternary, web
// branch included. Pin it so the header can never lose the mark silently.
test("the app header keeps the fewer brand link", async ({ page }) => {
  await page.goto("/app");
  const brand = page.getByRole("link", { name: "Fewer home" });
  await expect(brand).toBeVisible();
  await expect(brand.getByText("fewer")).toBeVisible();
  await expect(brand.locator("img[alt='fewer logo']")).toBeVisible();
});

// The pill kept shipping but lost its mount in the panel-split refactor
// (03166bb): `<BreadcrumbBar />` was a sibling of the old <main>-level canvas
// and TreeRenderer never got it, while README/docs still promised it. Pin the
// mount plus the selection → path behaviour (T-244 / #576).
test("the canvas breadcrumb bar shows the selected card's path (T-244)", async ({ page }) => {
  await openCanvas(page);

  // Nothing selected → the component returns null, no pill at all.
  const bar = page.getByTestId("breadcrumb-bar");
  await expect(bar).toHaveCount(0);

  // Select the src folder → root-to-card path appears.
  await srcHeader(page).click();
  await expect(bar).toBeVisible();
  await expect(bar).toContainText("fewer");
  await expect(bar).toContainText("src");

  // The crumb buttons navigate: picking the root leaves root alone.
  const viewport = page.locator(".react-flow__viewport");
  const before = await viewport.getAttribute("style");
  await bar.getByRole("button", { name: "fewer" }).click();
  await expect(bar.getByRole("button")).toHaveCount(1);
  await expect(bar).toContainText("fewer");

  // …and it frames that card, not just selects it (T-327): the viewport
  // transform has to move, the way a search hit does.
  await expect.poll(() => viewport.getAttribute("style"), { timeout: 5000 }).not.toBe(before);
});

