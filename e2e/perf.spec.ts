/**
 * Browser perf harness (T-286): the browser half of the perf work, ported from
 * the desktop repo's harness v2 and run against the real production build.
 *
 * Deliberately NOT in playwright.config.ts: perf rows are noisy on a shared
 * runner, so they never gate an ordinary e2e run or CI. Run them on purpose:
 *
 *   bun run perf:e2e
 *
 * Every row asserts one entry of src/lib/fewer/perfBrowserBudgets.ts, which
 * docs/perf-baseline.md mirrors (drift-guarded by perfBaselineDoc.test.ts).
 * The Electron-only rows of the desktop harness (cold start via
 * electron.launch, PSS from /proc, --user-data-dir, installer size) are not
 * carried: this repo is the web app.
 */
import { test, expect, type Page } from "@playwright/test";
import { browserPerfBudget } from "../src/lib/fewer/perfBrowserBudgets";

test.describe.configure({ timeout: 180_000 });

const budget = (id: string) => browserPerfBudget(id).budget;

interface PerfHandle {
  __fewer: {
    loadPerfGraph: (folders: number) => Promise<{ buildMs: number; openMs: number; nodes: number }>;
  };
}

/** Load /app signed-out with the tutorial suppressed and wait for the hook. */
async function openApp(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem("fewer-tutorial-dismissed", "true");
    localStorage.setItem("fewer-tutorial-beginner-done", JSON.stringify([]));
  });
  await page.goto("/app?tier=pro");
  await page.waitForFunction(() => !!(window as unknown as { __fewer?: unknown }).__fewer);
}

/** Build the synthetic tree in the page and open it through the real setGraph. */
async function loadGraph(page: Page, folders: number) {
  return page.evaluate(
    (f) => (window as unknown as PerfHandle).__fewer.loadPerfGraph(f),
    folders,
  );
}

/** JS heap in bytes after a forced GC, read through CDP (Chromium only). */
async function heapUsedBytes(page: Page): Promise<number> {
  const client = await page.context().newCDPSession(page);
  try {
    await client.send("HeapProfiler.collectGarbage");
    const { usedSize } = (await client.send("Runtime.getHeapUsage")) as { usedSize: number };
    return usedSize;
  } finally {
    await client.detach();
  }
}

test("open-5k: setGraph + layout of 5k directories stays under budget", async ({ page }) => {
  await openApp(page);
  const res = await loadGraph(page, 5_000);
  console.log(`perf open-5k: openMs=${res.openMs.toFixed(0)} buildMs=${res.buildMs.toFixed(0)} nodes=${res.nodes}`);
  expect(res.nodes).toBeGreaterThan(5_000);
  expect(res.openMs).toBeLessThan(budget("open-5k"));
});

test("open-25k: setGraph + layout of 25k directories stays under budget", async ({ page }) => {
  await openApp(page);
  const res = await loadGraph(page, 25_000);
  console.log(`perf open-25k: openMs=${res.openMs.toFixed(0)} buildMs=${res.buildMs.toFixed(0)} nodes=${res.nodes}`);
  expect(res.nodes).toBeGreaterThan(25_000);
  expect(res.openMs).toBeLessThan(budget("open-25k"));
});

test("relayout-25k: an explicit relayout of the open 25k graph stays under budget", async ({ page }) => {
  await openApp(page);
  await loadGraph(page, 25_000);
  const relayoutMs = await page.evaluate(() => {
    const h = (window as unknown as { __fewer: { state: () => any } }).__fewer;
    const t0 = performance.now();
    h.state().relayout();
    return performance.now() - t0;
  });
  console.log(`perf relayout-25k: relayoutMs=${relayoutMs.toFixed(0)}`);
  expect(relayoutMs).toBeLessThan(budget("relayout-25k"));
});

test("mounted-cards-25k: culling keeps the mounted card count bounded", async ({ page }) => {
  await openApp(page);
  await loadGraph(page, 25_000);
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 30_000 });
  // Let the first fit settle so the count is of the steady viewport, not a pan.
  await page.waitForTimeout(500);
  const mounted = await page.locator(".react-flow__node").count();
  console.log(`perf mounted-cards-25k: mounted=${mounted}`);
  expect(mounted).toBeGreaterThan(0);
  expect(mounted).toBeLessThanOrEqual(budget("mounted-cards-25k"));
});

test("heap-25k: JS heap growth for the 25k open stays under budget", async ({ page }) => {
  await openApp(page);
  const before = await heapUsedBytes(page);
  await loadGraph(page, 25_000);
  const after = await heapUsedBytes(page);
  const mb = (after - before) / 1e6;
  console.log(`perf heap-25k: heapDeltaMb=${mb.toFixed(0)}`);
  expect(mb).toBeLessThan(budget("heap-25k"));
});