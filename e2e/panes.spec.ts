/**
 * Split-pane per-view state, asserted through the e2e-only store handle
 * (T-352, covering the T-289 slices: per-view sort, per-view filters, cross-pane
 * drag, and per-view placement of a newly created card).
 *
 * Why the store and not geometry: React Flow culls a pane's offscreen cards, so
 * "did this pane re-sort / hide / place the new card" is not reliably readable
 * from the DOM. The first attempt at this coverage was parked on exactly that.
 * `window.__fewer` exists only in the build the Playwright webServer starts
 * (`NEXT_PUBLIC_E2E_STORE_HOOK=1`, see src/lib/fewer/e2eStoreHook.ts).
 *
 * The split gesture itself is covered by its own specs (#285, T-245), so these
 * cases split through `splitArea` and stay focused on what each pane keeps.
 */
import { test, expect, type Page } from "@playwright/test";
import { openSidebarSection } from "./morePanels";

// Page load, sample load and the split all happen inside each case; 30s is
// tight when four workers share one server.
test.describe.configure({ timeout: 90_000 });

interface Snapshot {
  activeLeafId: string | null;
  leaves: string[];
  sortKey: string;
  categoryFilter: string[];
  viewSettings: Record<string, any>;
  nodes: { id: string; label: string; path: string; type: string }[];
  edges: { source: string; target: string }[];
  pastLength: number;
}

async function snapshot(page: Page): Promise<Snapshot> {
  return page.evaluate(() => {
    const h = (window as unknown as { __fewer: any }).__fewer;
    const s = h.state();
    return {
      activeLeafId: s.activeLeafId,
      leaves: h.leaves(),
      sortKey: s.sortKey,
      categoryFilter: s.categoryFilter,
      viewSettings: s.viewSettings,
      nodes: s.nodes.map((n: any) => ({ id: n.id, label: n.data.label, path: n.data.path, type: n.data.type })),
      edges: s.edges.map((e: any) => ({ source: e.source, target: e.target })),
      pastLength: s.past.length,
    };
  });
}

/** Node ids a pane actually paints: React Flow culls the rest. */
async function paintedCards(page: Page, leafId: string): Promise<string[]> {
  return page
    .locator(`[data-leaf-id="${leafId}"] .react-flow__node[data-id]`)
    .evaluateAll((els) => els.map((e) => e.getAttribute("data-id") as string));
}

/** Load the sample graph in a single pane and return that pane's area id. */
async function openCanvas(page: Page): Promise<string> {
  await page.addInitScript(() => {
    localStorage.setItem("fewer-tutorial-dismissed", "true");
    localStorage.setItem("fewer-tutorial-beginner-done", JSON.stringify([]));
  });
  await page.goto("/app?tier=pro");
  await page.getByRole("button", { name: "Load Sample" }).first().click();
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 15000 });
  await page.waitForFunction(() => !!(window as unknown as { __fewer?: unknown }).__fewer);
  return (await snapshot(page)).leaves[0];
}

/** Load the sample graph, split the primary pane in two, return both area ids. */
async function openPanes(page: Page): Promise<[string, string]> {
  await openCanvas(page);

  await page.evaluate(() => {
    const h = (window as unknown as { __fewer: any }).__fewer;
    h.state().splitArea(h.leaves()[0], "h");
  });
  await expect(page.locator("[data-leaf-id]")).toHaveCount(2);

  const leaves = (await snapshot(page)).leaves;
  expect(leaves).toHaveLength(2);
  return [leaves[0], leaves[1]];
}

async function activatePane(page: Page, leafId: string) {
  // A pointerdown anywhere on a pane's canvas activates it (GraphCanvas's
  // pointerdown capture), so clicking a card is the real gesture. Empty canvas
  // is not usable here: the corner grips sit at all four corners.
  const card = page.locator(`[data-leaf-id="${leafId}"] .react-flow__node`).first();
  await expect(card).toBeVisible({ timeout: 15000 });
  await card.click({ position: { x: 20, y: 10 } });
  await expect(page.locator(`[data-leaf-id="${leafId}"]`)).toHaveAttribute("data-active-leaf", "true");
}

/**
 * The same for a single-pane workspace, which draws no active marker: there is
 * no choice to mark. Verified through the store, since that is what per-view
 * undo keys on.
 */
async function activateSinglePane(page: Page, leafId: string) {
  const card = page.locator(`[data-leaf-id="${leafId}"] .react-flow__node`).first();
  await expect(card).toBeVisible({ timeout: 15000 });
  await card.click({ position: { x: 20, y: 10 } });
  await expect.poll(async () => (await snapshot(page)).activeLeafId).toBe(leafId);
}

// A card's stored label drops the extension ("App" for App.tsx), and the sample
// tree holds several App.tsx files, so match on the full path.
const nodeByPath = (snap: Snapshot, suffix: string) =>
  snap.nodes.find((n) => n.path.endsWith(suffix))?.id as string;

/**
 * Pick, select and drop in ONE page evaluation: the sample load repaints after
 * its first fit, so anything derived in Node and applied later is racing a
 * re-render (and the ids come from the same store the drag reads).
 *
 * Returns what it picked, or a reason the sample offered no legal group.
 */
async function dragGroupOntoFolder(page: Page, leaf: string) {
  return page.evaluate(({ leafId }) => {
    const h = (window as unknown as { __fewer: any }).__fewer;
    const s = h.state();
    const parentOf = new Map<string, string>(s.edges.map((e: any) => [e.target, e.source]));
    const painted = new Set<string>(
      Array.from(document.querySelectorAll(`[data-leaf-id="${leafId}"] .react-flow__node[data-id]`))
        .map((el) => el.getAttribute("data-id") as string),
    );

    const byParent = new Map<string, string[]>();
    for (const n of s.nodes) {
      if (n.data.type !== "file" || !painted.has(n.id)) continue;
      const parent = parentOf.get(n.id);
      if (!parent || parent === "root") continue;
      byParent.set(parent, [...(byParent.get(parent) ?? []), n.id]);
    }
    const entry = [...byParent.entries()].find(([, list]) => list.length >= 2);
    if (!entry) return { ok: false as const, reason: "no parent with two painted files" };
    const [parent, files] = entry;
    const group = files.slice(0, 2);

    const withinSelection = (folderId: string) => {
      let cur: string | undefined = folderId;
      const seen = new Set<string>();
      while (cur && !seen.has(cur)) {
        if (group.includes(cur)) return true;
        seen.add(cur);
        cur = parentOf.get(cur);
      }
      return false;
    };
    // Not the current parent (that drop is a no-op) and not inside the group
    // (that drop is refused): a folder the move is actually legal into.
    const target = s.nodes.find(
      (n: any) =>
        n.data.type === "folder" &&
        painted.has(n.id) &&
        n.id !== parent &&
        !group.includes(n.id) &&
        !withinSelection(n.id),
    );
    if (!target) return { ok: false as const, reason: "no legal target folder painted" };

    s.setSelectedNodeIds(group);

    const cardSel = `[data-leaf-id="${leafId}"] .react-flow__node[data-id="${group[0]}"]`;
    const targetSel = `[data-leaf-id="${leafId}"] .react-flow__node[data-id="${target.id}"]`;
    const card = document.querySelector(cardSel) as HTMLElement | null;
    const dropOn = (document.querySelector(targetSel) as HTMLElement | null)?.firstElementChild as HTMLElement | null;
    if (!card || !dropOn) return { ok: false as const, reason: "cards not painted yet" };

    const grip = card.querySelector('[aria-label="Drag to move"]') as HTMLElement;
    const dt = new DataTransfer();
    grip.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer: dt }));
    for (const type of ["dragenter", "dragover", "drop"]) {
      dropOn.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
    }
    grip.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer: dt }));
    return { ok: true as const, group, target: target.id as string, parent: parent as string };
  }, { leafId: leaf });
}

test("dragging a multi-selection onto a folder moves every card, in one undo (T-363)", async ({ page }) => {
  const leaf = await openCanvas(page);
  // Click first: that is what makes the pane active, and undo is per view, so a
  // drop with no active leaf pushes its ops onto a stack nothing goes back to.
  await activateSinglePane(page, leaf);

  const pick = await dragGroupOntoFolder(page, leaf);
  expect(pick).toMatchObject({ ok: true });
  if (!pick.ok) return;
  const { group, target, parent } = pick;

  const movedAll = async () => {
    const snap = await snapshot(page);
    return group.every((id) => snap.edges.some((e) => e.source === target && e.target === id));
  };
  await expect.poll(movedAll, { timeout: 8000 }).toBe(true);
  // Both cards travelled in ONE history entry, which is what makes the undo
  // below a single step.
  expect((await snapshot(page)).pastLength).toBe(1);

  await page.keyboard.press("Control+z");
  await expect.poll(movedAll, { timeout: 8000 }).toBe(false);
  expect((await snapshot(page)).pastLength).toBe(0);
  const restored = await snapshot(page);
  for (const id of group) {
    expect(restored.edges.some((e) => e.source === parent && e.target === id)).toBe(true);
  }
});

test("the Layout controls edit only the pane you clicked (T-353, T-357)", async ({ page }) => {
  const [leafA, leafB] = await openPanes(page);
  await activatePane(page, leafB);

  // The sidebar's Layout section, the default surface: no docking needed.
  // Layout starts folded (T-407) and its tuning controls sit behind More
  // options (T-429), so open both before editing the pane's sort.
  await openSidebarSection(page, "Layout");
  await page.getByRole("button", { name: /More options/ }).first().click();
  await page.getByRole("button", { name: "Size", exact: true }).click();

  const after = await snapshot(page);
  expect(after.viewSettings[leafB]?.sortKey).toBe("size");
  expect(after.viewSettings[leafA]?.sortKey).toBeUndefined();
  // A pane edit never rewrites the workspace default.
  expect(after.sortKey).toBe("name");
});

test("a category filter belongs to the pane that set it, and Reveal All clears it (T-355)", async ({ page }) => {
  const [leafA, leafB] = await openPanes(page);
  await activatePane(page, leafB);

  // The file-type chips live in the launcher's filter mode now (T-344).
  await page.keyboard.press("Control+f");
  await expect(page.getByPlaceholder("Filter cards…")).toBeVisible();
  await page.getByRole("button", { name: "Code", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("combobox")).toBeHidden();

  const filtered = await snapshot(page);
  expect(filtered.viewSettings[leafB]?.categoryFilter).toContain("code");
  expect(filtered.viewSettings[leafA]?.categoryFilter ?? []).toHaveLength(0);
  expect(filtered.categoryFilter).toHaveLength(0);

  // Reveal All (Shift+H) in the focused pane drops that pane's own filter.
  await page.keyboard.press("Shift+H");
  const revealed = await snapshot(page);
  expect(revealed.viewSettings[leafB]?.categoryFilter ?? []).toHaveLength(0);
});

test("a card dragged into another pane's folder re-parents there, and undo restores it (T-354)", async ({ page }) => {
  const [leafA, leafB] = await openPanes(page);
  await activatePane(page, leafA);

  const before = await snapshot(page);
  // Pick from what each pane actually paints (culling hides the rest), a file
  // in this pane and a folder in the other that is not its current parent.
  const paintedA = await paintedCards(page, leafA);
  const paintedB = await paintedCards(page, leafB);
  const parentOf = new Map(before.edges.map((e) => [e.target, e.source] as const));
  const file = before.nodes.find((n) => n.type === "file" && paintedA.includes(n.id));
  const folder = before.nodes.find(
    (n) => n.type === "folder" && paintedB.includes(n.id) && n.id !== parentOf.get(file?.id ?? ""),
  );
  expect(file).toBeDefined();
  expect(folder).toBeDefined();

  // The cross-pane move is an HTML5 drag (a pointer drag belongs to React Flow),
  // so hand the app the real events with one shared DataTransfer. Dispatching on
  // the card's own element rather than at a screen point keeps this working
  // when two cards overlap at the current zoom.
  await page.evaluate(
    ({ cardSel, targetSel }) => {
      const dt = new DataTransfer();
      const card = document.querySelector(cardSel) as HTMLElement;
      const grip = card.querySelector('[aria-label="Drag to move"]') as HTMLElement;
      const target = document.querySelector(targetSel) as HTMLElement;
      const dropOn = (target.firstElementChild ?? target) as HTMLElement;
      grip.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer: dt }));
      for (const type of ["dragenter", "dragover", "drop"]) {
        dropOn.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
      }
      grip.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer: dt }));
    },
    {
      cardSel: `[data-leaf-id="${leafA}"] .react-flow__node[data-id="${file!.id}"]`,
      targetSel: `[data-leaf-id="${leafB}"] .react-flow__node[data-id="${folder!.id}"]`,
    },
  );

  const moved = async () =>
    (await snapshot(page)).edges.some((e) => e.source === folder!.id && e.target === file!.id);
  await expect.poll(moved, { timeout: 8000 }).toBe(true);

  await page.keyboard.press("Control+z");
  await expect.poll(moved, { timeout: 8000 }).toBe(false);
  expect(file!.label).toBeTruthy();
});

test("a card created in one pane lands in the other pane's own arrangement (T-352)", async ({ page }) => {
  const [leafA, leafB] = await openPanes(page);

  // Seed pane B's own arrangement: the first drag records the painted set.
  const card = page.locator(`[data-leaf-id="${leafB}"] .react-flow__node`).first();
  await expect(card).toBeVisible({ timeout: 15000 });
  const box = await card.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + 30, box!.y + 12);
  await page.mouse.down();
  await page.mouse.move(box!.x + 130, box!.y + 92, { steps: 12 });
  await page.mouse.up();
  await expect
    .poll(async () => Object.keys((await snapshot(page)).viewSettings[leafB]?.positions ?? {}).length, { timeout: 5000 })
    .toBeGreaterThan(0);

  // Create a child in pane A (store call: the Add Node dialog is auth gated).
  const src = nodeByPath(await snapshot(page), "/src");
  const newId = await page.evaluate(
    ([parentId]) => {
      const h = (window as unknown as { __fewer: any }).__fewer;
      h.state().setActiveLeaf(h.leaves()[0]);
      return h.state().addNode(parentId, "e2e-created.txt", "file");
    },
    [src],
  );

  // Pane B owns its arrangement, so it gets its own coordinate for the card
  // instead of falling through to the creating pane's position.
  const after = await snapshot(page);
  expect(after.viewSettings[leafB]?.positions?.[newId]).toBeDefined();
  expect(after.nodes.some((n) => n.id === newId)).toBe(true);
  expect(leafA).toBeTruthy();
});
