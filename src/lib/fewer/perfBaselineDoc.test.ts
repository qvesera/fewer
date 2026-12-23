import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BROWSER_PERF_ROWS } from "./perfBrowserBudgets";

/**
 * Drift guard for the perf baseline doc (T-286): docs/perf-baseline.md mirrors
 * the browser budget table in perfBrowserBudgets.ts, and this test fails the
 * moment the two disagree. Same discipline as the compare-squiggle drift test:
 * the doc is parsed, not trusted.
 */

const DOC_PATH = join(import.meta.dir, "../../../docs/perf-baseline.md");
const doc = readFileSync(DOC_PATH, "utf8");

interface DocRow {
  id: string;
  budget: number;
  unit: string;
  notMeasuring: string;
}

function parseBrowserRows(text: string): DocRow[] {
  const rows: DocRow[] = [];
  for (const line of text.split("\n")) {
    const m = /^\|\s*`([a-z0-9-]+)`\s*\|\s*(\d+)\s*\|\s*(ms|cards|MB)\s*\|\s*(.+?)\s*\|\s*$/.exec(line);
    if (m) rows.push({ id: m[1]!, budget: Number(m[2]), unit: m[3]!, notMeasuring: m[4]! });
  }
  return rows;
}

describe("perf baseline doc (T-286)", () => {
  test("the doc's browser rows match the code budget table row for row", () => {
    const rows = parseBrowserRows(doc);
    expect(rows.map((r) => r.id)).toEqual(BROWSER_PERF_ROWS.map((r) => r.id));
    for (const code of BROWSER_PERF_ROWS) {
      const row = rows.find((r) => r.id === code.id)!;
      expect(row.budget).toBe(code.budget);
      expect(row.unit).toBe(code.unit);
      expect(row.notMeasuring).toBe(code.notMeasuring);
    }
  });

  test("every row states what it is not measuring", () => {
    for (const row of BROWSER_PERF_ROWS) {
      expect(row.notMeasuring.trim().length).toBeGreaterThan(10);
    }
  });

  test("the doc names the desktop rows this repo does not carry", () => {
    expect(doc).toContain("electron.launch");
    expect(doc).toContain("/proc");
    expect(doc).toContain("not carried");
  });

  test("the browser harness is documented as not a CI gate", () => {
    expect(doc).toContain("not a CI gate");
    expect(doc).toContain("bun run perf:e2e");
  });
});