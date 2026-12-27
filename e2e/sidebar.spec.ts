/**
 * Sidebar (T-412): one flat list of collapsible sections, the Saved section
 * holding Saved Graphs, Gallery and Recently Deleted as tabs, a first-run card
 * on an empty canvas and a tour link.
 */
import { test, expect, type Page } from "@playwright/test";
import { openSidebarSection } from "./morePanels";

test.describe.configure({ timeout: 90_000 });

async function openApp(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("fewer-tutorial-dismissed", "true");
    localStorage.setItem("fewer-tutorial-beginner-done", JSON.stringify([]));
  });
  await page.goto("/app?tier=pro");
  await page.waitForFunction(() => !!(window as unknown as { __fewer?: unknown }).__fewer);
}

const sidebar = (page: Page) => page.locator("aside:visible").first();

test("the sidebar is one flat list of sections, with no More panels group and the Saved tabs", async ({ page }) => {
  await openApp(page);
  await page.getByRole("button", { name: "Load Sample" }).first().click();
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 15_000 });

  // Every section is a top-level row; the retired ids are gone.
  for (const id of ["file", "directories", "layout", "tags", "rules", "analytics"]) {
    await expect(sidebar(page).locator(`[data-section-id="${id}"]`)).toBeVisible();
  }
  await expect(sidebar(page).locator('[data-section-id="gallery"]')).toHaveCount(0);
  await expect(sidebar(page).locator('[data-section-id="deleted"]')).toHaveCount(0);
  await expect(sidebar(page).getByText("More panels")).toHaveCount(0);
  await expect(sidebar(page).getByRole("button", { name: "Show all" })).toHaveCount(0);
  await expect(sidebar(page).getByRole("button", { name: "Group panels" })).toHaveCount(0);

  // Rules is a top-level folded section: its disclosure opens it in place.
  const rulesHeader = sidebar(page).locator('[data-section-id="rules"] [role="button"][aria-expanded]').first();
  await expect(rulesHeader).toHaveAttribute("aria-expanded", "false");
  await rulesHeader.click();
  await expect(rulesHeader).toHaveAttribute("aria-expanded", "true");

  // The Saved section keeps Saved Graphs, Gallery and Recently Deleted as tabs.
  const saved = sidebar(page).locator('[data-section-id="directories"]');
  await openSidebarSection(page, "Saved");
  await expect(saved.getByRole("button", { name: "Saved Graphs" })).toBeVisible();
  await expect(saved.getByRole("button", { name: "Gallery" })).toBeVisible();
  await expect(saved.getByRole("button", { name: "Recently Deleted" })).toBeVisible();
});

test("an empty canvas offers a Start here card, and the footer opens the tour", async ({ page }) => {
  await openApp(page);

  const card = sidebar(page).locator("[data-quick-start]");
  await expect(card).toBeVisible();
  await expect(sidebar(page).getByRole("button", { name: /New here\? Take the tour/ })).toHaveCount(0);

  await card.getByRole("button", { name: "Load sample" }).click();
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 15_000 });
  await expect(card).toHaveCount(0);

  await sidebar(page).getByRole("button", { name: /New here\? Take the tour/ }).click();
  // Loading the sample already ticked the first core step (T-415 auto-detects
  // steps), so replaying the tour resumes at the next step, not the welcome.
  await expect(page.locator("[data-tutorial-card]")).toBeVisible();
});
