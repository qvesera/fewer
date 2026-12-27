import { expect, type Page } from "@playwright/test";

/**
 * T-407: open the sidebar's "More panels" group so a secondary section
 * (Tags, Rules, Graph Stats) is on screen. Connection Style folded into
 * Layout and Disk Usage into Graph Stats (T-411).
 * No-op when the group is not rendered (e.g. a saved layout hides every child).
 */
export async function openMorePanels(page: Page): Promise<void> {
  await openSidebarSection(page, "More panels");
}

/**
 * T-407: open a named sidebar section disclosure (Layout and the More group
 * start folded). Scoped to the visible sidebar: the app mounts a second copy
 * inside the mobile overlay.
 */
export async function openSidebarSection(page: Page, title: string): Promise<void> {
  // The SSR markup paints before React hydrates; a click that lands first is
  // lost. The e2e store hook is installed on mount, so it marks hydration done.
  await page
    .waitForFunction(() => !!(window as unknown as { __fewer?: unknown }).__fewer, undefined, { timeout: 10_000 })
    .catch(() => {});
  const header = page
    .locator('aside:visible [data-sidebar-sections] [role="button"][aria-expanded]')
    .filter({ hasText: title })
    .first();
  if ((await header.count()) === 0) return;
  if ((await header.getAttribute("aria-expanded")) === "true") return;
  for (let attempt = 0; attempt < 3; attempt++) {
    await header.click();
    try {
      await expect(header).toHaveAttribute("aria-expanded", "true", { timeout: 1_000 });
      return;
    } catch {
      // Not hydrated yet: try the click again.
    }
  }
}
