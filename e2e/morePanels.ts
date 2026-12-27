import { expect, type Page } from "@playwright/test";

/**
 * Open a named sidebar section disclosure (Layout and Rules start folded).
 * The "More panels" group is gone (T-412): every section is a top-level row,
 * so this is the only helper specs need. Scoped to the visible sidebar: the
 * app mounts a second copy inside the mobile overlay.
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
