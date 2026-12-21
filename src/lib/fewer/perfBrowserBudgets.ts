/**
 * Browser perf budget table (T-286).
 *
 * One row per browser-measured budget asserted by `e2e/perf.spec.ts`, mirrored
 * verbatim into `docs/perf-baseline.md` (the drift test
 * `perfBaselineDoc.test.ts` fails when the two disagree).
 *
 * Every row carries `notMeasuring`: the doc discipline is that a number says
 * what it did not measure, so a green run is never read as more than it is.
 * Budgets are ~3-5x the measured values on the dev box (Chromium headless,
 * production build); they catch regressions, they do not measure precisely.
 *
 * Kept free of imports so the Playwright spec can import it directly.
 */
export interface BrowserPerfRow {
  /** Row id as written in docs/perf-baseline.md. */
  id: string;
  /** Budget: milliseconds, mounted cards, or megabytes, per `unit`. */
  budget: number;
  unit: "ms" | "cards" | "MB";
  /** What this row is NOT measuring. Required, never empty. */
  notMeasuring: string;
}

export const BROWSER_PERF_ROWS: readonly BrowserPerfRow[] = [
  {
    id: "open-5k",
    budget: 500, // measured 66ms
    unit: "ms",
    notMeasuring: "file import and disk walk; React commit and paint; only the synchronous setGraph + layout call",
  },
  {
    id: "open-25k",
    budget: 900, // measured 160ms
    unit: "ms",
    notMeasuring: "file import and disk walk; React commit and paint; only the synchronous setGraph + layout call",
  },
  {
    id: "relayout-25k",
    budget: 600, // measured 74ms
    unit: "ms",
    notMeasuring: "React commit and paint after the relayout; only the synchronous store relayout call",
  },
  {
    id: "mounted-cards-25k",
    budget: 400, // ceiling, not a measurement: observed 8 cards after culling
    unit: "cards",
    notMeasuring: "total nodes in the graph and paint cost: counts only the React Flow cards React actually mounts after culling",
  },
  {
    id: "heap-25k",
    budget: 500, // measured 78MB
    unit: "MB",
    notMeasuring: "the desktop host process PSS, GPU memory, or a leak over time: one CDP heap reading after GC on a fresh page",
  },
];

/** Lookup helper: the row id to its budget. */
export function browserPerfBudget(id: string): BrowserPerfRow {
  const row = BROWSER_PERF_ROWS.find((r) => r.id === id);
  if (!row) throw new Error(`unknown browser perf row: ${id}`);
  return row;
}