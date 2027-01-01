/**
 * Auto-organize into folders (T-273), end to end: a flat canvas of file cards
 * is grouped into folders from the command palette (the same store call the
 * menus make), a second run changes nothing, and one Ctrl+Z puts every card
 * back where it was.
 */
import { test, expect, type Page } from "@playwright/test";

test.describe.configure({ timeout: 90_000 });

interface StoreHandle {
  state: () => {
    nodes: { id: string; data: { type: string; label: string; path: string } }[];
    edges: { source: string; target: string }[];
    past: unknown[];
    setGraph: (nodes: unknown[], edges: unknown[], fit?: boolean) => void;
  };
}

/** Seed a flat canvas: two code cards and one image card, no folders. */
async function openSeededCanvas(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("fewer-tutorial-dismissed", "true");
    localStorage.setItem("fewer-tutorial-beginner-done", JSON.stringify([]));
  });
  await page.goto("/app");
  await page.getByRole("button", { name: "Load Sample" }).first().click();
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 15_000 });
  await page.waitForFunction(() => !!(window as unknown as { __fewer?: unknown }).__fewer);
  await page.evaluate(() => {
    const h = (window as unknown as { __fewer: StoreHandle }).__fewer;
    const file = (id: string, ext: string, category: string) => ({
      id,
      type: "file",
      position: { x: 0, y: 0 },
      data: {
        label: id,
        path: `${id}.${ext}`,
        type: "file",
        extension: ext,
        category,
        size: 10,
        depth: 0,
        isRoot: true,
      },
      style: { width: 200, height: 58 },
    });
    h.state().setGraph([file("a", "ts", "code"), file("b", "ts", "code"), file("c", "png", "image")], [], false);
  });
  // Readiness is asserted on the STORE, not the DOM: the canvas mounts with
  // onlyRenderVisibleElements (GraphCanvas.tsx), so the three seeded cards are
  // culled (zero nodes) whenever the sample graph's initial fit has already
  // moved the viewport past the layout origin. Every assertion below reads the
  // store too, so this is the gate that matches them.
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __fewer: StoreHandle }).__fewer.state().nodes.length,
      ),
    )
    .toBe(3);
}

const folderNames = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __fewer: StoreHandle })
      .__fewer.state()
      .nodes.filter((n) => n.data.type === "folder")
      .map((n) => n.data.label)
      .sort(),
  );

const placeOf = (page: Page, label: string) =>
  page.evaluate((want) => {
    const s = (window as unknown as { __fewer: StoreHandle }).__fewer.state();
    const node = s.nodes.find((n) => n.data.label === want);
    const edge = s.edges.find((e) => e.target === node?.id);
    const parent = edge ? s.nodes.find((n) => n.id === edge.source) : null;
    return { parent: parent?.data.label ?? null, path: node?.data.path ?? null };
  }, label);

async function runOrganizeCommand(page: Page, by: "tag" | "type") {
  await page.keyboard.press("Control+k");
  const input = page.getByRole("combobox");
  await expect(input).toBeVisible({ timeout: 10_000 });
  await input.fill(`organize into folders by ${by}`);
  const row = page.getByRole("option", { name: new RegExp(`Organize into folders by ${by}`) });
  await expect(row).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(input).toBeHidden();
}

test("organize by type from the palette creates the folders, and one Ctrl+Z puts the cards back", async ({
  page,
}) => {
  await openSeededCanvas(page);

  await runOrganizeCommand(page, "type");
  await expect.poll(() => folderNames(page)).toEqual(["Code", "Images"]);
  expect(await placeOf(page, "a")).toEqual({ parent: "Code", path: "Code/a.ts" });
  expect(await placeOf(page, "b")).toEqual({ parent: "Code", path: "Code/b.ts" });
  expect(await placeOf(page, "c")).toEqual({ parent: "Images", path: "Images/c.png" });

  // A second run is a no-op: same folders, no new history step.
  const pastAfterFirst = await page.evaluate(
    () => (window as unknown as { __fewer: StoreHandle }).__fewer.state().past.length,
  );
  await runOrganizeCommand(page, "type");
  expect(await folderNames(page)).toEqual(["Code", "Images"]);
  expect(
    await page.evaluate(
      () => (window as unknown as { __fewer: StoreHandle }).__fewer.state().past.length,
    ),
  ).toBe(pastAfterFirst);

  // One undo removes both folders and returns the three cards to the top level.
  await page.keyboard.press("Control+z");
  await expect.poll(() => folderNames(page)).toEqual([]);
  expect(await placeOf(page, "a")).toEqual({ parent: null, path: "a.ts" });
  expect(await placeOf(page, "c")).toEqual({ parent: null, path: "c.png" });
});
