/**
 * Beginner-friendly sidebar (T-407): the essentials stay in the sidebar and the
 * Pro tools fold under "More panels", with a remembered disclosure, a flat
 * "Show all" escape hatch, a first-run card on an empty canvas and a tour link.
 */
import { test, expect, type Page } from "@playwright/test";
import { openMorePanels } from "./morePanels";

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

const moreHeader = (page: Page) =>
  sidebar(page).locator('[data-sidebar-sections] [role="button"][aria-expanded]').filter({ hasText: "More panels" }).first();

test("the sidebar keeps the essentials in front and folds the Pro tools under More panels", async ({ page }) => {
  await openApp(page);
  await page.getByRole("button", { name: "Load Sample" }).first().click();
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 15_000 });

  // Primary rows stay visible; the secondary ones are folded away.
  for (const id of ["file", "layout", "directories", "gallery"]) {
    await expect(sidebar(page).locator(`[data-section-id="${id}"]`)).toBeVisible();
  }
  await expect(moreHeader(page)).toHaveAttribute("aria-expanded", "false");
  await expect(moreHeader(page)).toContainText("More panels");

  // Opening More reveals the tools: the Connection Style disclosure inside it
  // becomes clickable (a clipped child would swallow the click).
  await openMorePanels(page);
  await expect(moreHeader(page)).toHaveAttribute("aria-expanded", "true");
  const styleHeader = sidebar(page).locator('[data-section-id="edges"] [role="button"][aria-expanded]').first();
  await styleHeader.click();
  await expect(styleHeader).toHaveAttribute("aria-expanded", "true");

  // The open choice survives a reload.
  await page.reload();
  await page.waitForFunction(() => !!(window as unknown as { __fewer?: unknown }).__fewer);
  await expect(moreHeader(page)).toHaveAttribute("aria-expanded", "true");

  // Show all flattens the list (no More group); Group panels restores it.
  await sidebar(page).getByRole("button", { name: "Show all" }).click();
  await expect(moreHeader(page)).toHaveCount(0);
  await expect(sidebar(page).getByRole("button", { name: "Group panels" })).toBeVisible();
  await sidebar(page).getByRole("button", { name: "Group panels" }).click();
  await expect(moreHeader(page)).toHaveCount(1);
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
  await expect(page.getByRole("button", { name: "Start Tutorial" })).toBeVisible();
});
