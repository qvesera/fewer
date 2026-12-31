/**
 * In-app gallery panel (T-278): a sidebar section and a dockable pane that list
 * the public gallery from /api/gallery and /api/gallery/themes. The e2e stack has
 * no Supabase, so both listings (and the share payload a card opens) are
 * intercepted here; the panel logic itself is what is under test.
 */
import { test, expect, type Page } from "@playwright/test";
import { openSidebarSection } from "./morePanels";

test.describe.configure({ timeout: 90_000 });

const GRAPHS = [
  {
    id: "g1",
    title: "React workspace",
    description: "A component tree",
    node_count: 12,
    created_at: "2026-12-01T00:00:00Z",
    author_name: "Ada",
    author_username: "ada_dev",
    gallery_category: "code",
    gallery_categories: { code: 12 },
    gallery_preview: { root: "src", children: ["components", "hooks"], nodeCount: 12 },
  },
  {
    id: "g2",
    title: "Render farm",
    description: "Shared VFX folder",
    node_count: 8,
    created_at: "2026-11-20T00:00:00Z",
    author_name: "Ada",
    author_username: "ada_dev",
    gallery_category: "media",
    gallery_categories: null,
    gallery_preview: null,
  },
];

const THEME = {
  name: "Midnight",
  title: "Midnight Gallery",
  description: "A dark blue theme",
  author_name: "Ada",
  author_username: "ada_dev",
  created_at: "2026-12-01T00:00:00Z",
  theme: {
    background: { color: "#101014", opacity: 1 },
    folderBg: { color: "#1b2230", opacity: 1 },
    folderIcon: { color: "#7dd3fc", opacity: 1 },
    fileBg: { color: "#1f2937", opacity: 1 },
    fileIcon: { color: "#a7f3d0", opacity: 1 },
    defaultText: { color: "#e5e7eb", opacity: 1 },
  },
};

const SHARE_PAYLOAD = {
  data: {
    nodes: [
      { id: "n1", type: "folder", position: { x: 0, y: 0 }, data: { label: "src", path: "/src", type: "folder", depth: 0, parentId: null } },
      { id: "n2", type: "file", position: { x: 100, y: 0 }, data: { label: "index.ts", path: "/src/index.ts", type: "file", depth: 1, parentId: "n1" } },
    ],
    edges: [],
  },
};

async function openApp(page: Page, tier: "guest" | "free" | "pro") {
  await page.addInitScript(() => {
    localStorage.setItem("fewer-tutorial-dismissed", "true");
    localStorage.setItem("fewer-tutorial-beginner-done", JSON.stringify([]));
  });
  await page.route((url) => url.pathname === "/api/gallery", (route) =>
    route.fulfill({ json: { items: GRAPHS, total: GRAPHS.length, hasMore: false } }),
  );
  await page.route((url) => url.pathname === "/api/gallery/themes", (route) =>
    route.fulfill({ json: { items: [{ id: "t1", ...THEME }], total: 1, hasMore: false } }),
  );
  await page.route((url) => url.pathname.startsWith("/api/share/"), (route) =>
    route.fulfill({ json: SHARE_PAYLOAD }),
  );
  await page.goto(`/app?tier=${tier}`);
  await page.waitForFunction(() => !!(window as unknown as { __fewer?: unknown }).__fewer);
}

const storeState = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as { __fewer: any }).__fewer.state();
    return {
      nodes: s.nodes.length,
      dataSource: s.dataSource,
      themeMode: s.themeMode,
      background: s.customTheme?.background?.color,
      authOpen: s.authOpen,
    };
  });

test("the sidebar gallery lists graphs, filters them and opens one on the canvas", async ({ page }) => {
  await openApp(page, "pro");
  // T-412: the Gallery is a tab inside the Saved section.
  const section = page.locator('[data-section-id="directories"]:visible').first();
  await expect(section).toBeVisible();
  await openSidebarSection(page, "Saved");
  await section.getByRole("button", { name: "Gallery" }).click();

  await expect(section.getByRole("heading", { level: 3, name: "React workspace" })).toBeVisible();
  await expect(section.getByRole("heading", { level: 3, name: "Render farm" })).toBeVisible();

  await section.getByLabel("Search gallery graphs").fill("vfx");
  await expect(section.getByRole("heading", { level: 3, name: "Render farm" })).toBeVisible();
  await expect(section.getByRole("heading", { level: 3, name: "React workspace" })).toHaveCount(0);

  await section.getByRole("button", { name: "Open Render farm" }).click();
  await expect(page.getByText("Gallery graph opened").first()).toBeVisible();
  await expect.poll(async () => (await storeState(page)).nodes).toBe(2);
  const state = await storeState(page);
  expect(state.dataSource).toBe("shared");
});

test("a docked gallery pane applies a gallery theme and saves it to the account", async ({ page }) => {
  await openApp(page, "pro");
  const saved: unknown[] = [];
  await page.route((url) => url.pathname === "/api/themes", (route) => {
    saved.push(route.request().postDataJSON());
    return route.fulfill({ json: { id: "t-new" } });
  });

  const leaf = await page.evaluate(() => {
    const h = (window as unknown as { __fewer: any }).__fewer;
    const first = h.leaves()[0];
    h.state().splitArea(first, "h");
    const other = h.leaves().find((id: string) => id !== first) as string;
    h.state().setAreaEditor(other, "directories");
    return other;
  });
  const column = page.locator(`[data-leaf-id="${leaf}"]`);
  // The Saved pane opens on Saved Graphs; the Gallery is its second tab.
  await column.getByRole("button", { name: "Gallery" }).click();
  await expect(column.getByRole("heading", { level: 3, name: "React workspace" })).toBeVisible();

  await column.getByRole("button", { name: "Themes", exact: true }).click();
  await expect(column.getByRole("heading", { level: 3, name: "Midnight Gallery" })).toBeVisible();

  await column.getByRole("button", { name: "Apply Midnight Gallery" }).click();
  await expect.poll(async () => (await storeState(page)).themeMode).toBe("custom");
  expect((await storeState(page)).background).toBe("#101014");
  await expect(column.getByText("Applied")).toBeVisible();

  await column.getByRole("button", { name: "Save Midnight Gallery to my themes" }).click();
  await expect.poll(() => saved.length).toBe(1);
  expect(saved[0]).toMatchObject({ name: "Midnight Gallery" });
  await expect(page.getByText("Theme saved").first()).toBeVisible();
});

test("a signed-out visitor can browse themes but Apply asks them to sign in", async ({ page }) => {
  await openApp(page, "guest");
  // T-412: the Gallery tab inside the Saved section, open to signed-out visitors.
  const section = page.locator('[data-section-id="directories"]:visible').first();
  await openSidebarSection(page, "Saved");
  await section.getByRole("button", { name: "Gallery" }).click();
  await section.getByRole("button", { name: "Themes", exact: true }).click();
  await expect(section.getByRole("heading", { level: 3, name: "Midnight Gallery" })).toBeVisible();

  await section.getByRole("button", { name: "Apply Midnight Gallery" }).click();
  await expect.poll(async () => (await storeState(page)).authOpen).toBe(true);
  expect((await storeState(page)).themeMode).not.toBe("custom");
});
