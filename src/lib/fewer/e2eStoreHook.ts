import { useGraphStore } from "@/store/graphStore";
import { leafList } from "./panelTree";

/**
 * E2E-only store handle (T-352).
 *
 * The split-pane guards assert per-view STATE, not pixels: React Flow culls a
 * pane's offscreen cards, so "did this pane re-sort / hide / place the new
 * card" cannot be read from the DOM, which is why the first attempt at this
 * coverage was parked. `window.__fewer` hands a Playwright case the store, so
 * it can read `viewSettings`, the pane list and the parent edges directly.
 *
 * Installed only when the build opts in with `NEXT_PUBLIC_E2E_STORE_HOOK=1`, a
 * flag the Playwright webServer sets and no other build does (same inlining
 * trick as the `?tier=` override, see devTier.ts). A normal build ships no
 * handle at all.
 */
export interface FewerE2EHandle {
  /** Live store state. */
  state: () => ReturnType<typeof useGraphStore.getState>;
  /** Area ids of the mounted panes, primary first. */
  leaves: () => string[];
  /**
   * Perf harness (T-286): build a deterministic perf tree in the page and open
   * it through the real `setGraph` path, returning the two synchronous timings
   * so the spec can assert against the budget table. The fixture generator is
   * imported dynamically, so a build that never calls this ships none of it.
   */
  loadPerfGraph: (folders: number) => Promise<{ buildMs: number; openMs: number; nodes: number }>;
}

/** Property the handle installs itself under. */
export const E2E_HANDLE = "__fewer";

export function installE2EStoreHook(): void {
  // Inlined at build time: "1" in the e2e build, undefined everywhere else.
  if (process.env.NEXT_PUBLIC_E2E_STORE_HOOK !== "1") return;
  if (typeof window === "undefined") return;
  (window as unknown as Record<string, FewerE2EHandle>)[E2E_HANDLE] = {
    state: () => useGraphStore.getState(),
    leaves: () => leafList(useGraphStore.getState().panelTree).map((l) => l.area.id),
    loadPerfGraph: async (folders: number) => {
      const t0 = performance.now();
      const { perfTree } = await import("./perfFixtures");
      const { nodes, edges } = perfTree({ folders, filesPerFolder: 2 });
      const buildMs = performance.now() - t0;
      const t1 = performance.now();
      // The real open path: setGraph styles, hides and lays out in one call.
      useGraphStore.getState().setGraph(nodes, edges, false);
      const openMs = performance.now() - t1;
      return { buildMs, openMs, nodes: nodes.length };
    },
  };
}
