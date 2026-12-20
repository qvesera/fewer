import type { FewerNode } from "./types";
import { fuzzyMatch } from "./stats";
import {
  compileKeyword,
  keywordFieldsOf,
  keywordMatches,
  matchesKeywordFields,
} from "./keywordMatch";

/**
 * Pure model for the card search: the launcher's filter mode (Ctrl+F) and the
 * palette's Cards rows both read it (T-344 retired the standalone panel).
 *
 * Filtering, result ordering and the cap live here so they can be unit-tested
 * without a DOM. The store wiring, focus handling and rendering stay in the
 * component.
 *
 * `fuzzyMatch` is reused from stats.ts: the old panel inlined the same ranking
 * twice and the same slice limit four times.
 */

/** How many results the filter mode renders: the one cap both card sources use. */
export const SEARCH_RESULT_LIMIT = 50;

/**
 * Match-quality rank for ordering: exact label beats a label prefix, which
 * beats an in-order fuzzy match anywhere in the label; everything else is the
 * catch-all rank. Compared case-insensitively.
 */
export function labelMatchRank(label: string, query: string): number {
  const q = query.toLowerCase();
  const l = label.toLowerCase();
  if (l === q) return 0;
  if (l.startsWith(q)) return 1;
  return fuzzyMatch(query, label) ? 2 : 3;
}

/**
 * Order two results: better label match first, then files before folders, then
 * alphabetically by label.
 */
export function compareSearchResults(a: FewerNode, b: FewerNode, query: string): number {
  const rankA = labelMatchRank(a.data.label, query);
  const rankB = labelMatchRank(b.data.label, query);
  if (rankA !== rankB) return rankA - rankB;

  // Files before folders
  if (a.data.type !== b.data.type) return a.data.type === "file" ? -1 : 1;

  return a.data.label.toLowerCase().localeCompare(b.data.label.toLowerCase());
}

/**
 * Category filter predicate: an active filter keeps every folder (so a file's
 * container is still reachable) plus the files whose category is listed.
 */
export function matchesCategoryFilter(node: FewerNode, categoryFilter: string[]): boolean {
  return (
    !categoryFilter.length ||
    node.data.type === "folder" ||
    categoryFilter.includes(node.data.category!)
  );
}

/**
 * Query predicate: an empty query matches everything; otherwise the query must
 * fuzzily match the label or the path, appear in the extension, or match a
 * symlink's target (so searching "v012" finds the `latest → v012` link).
 *
 * A `/pattern/flags` query or a `*.svg` glob is a compiled RegExp instead and
 * has to match one of those fields literally: fuzzy ranking cannot be applied
 * to a pattern, and the canvas dims/filters by the same rule (T-329).
 */
export function matchesQuery(node: FewerNode, query: string): boolean {
  if (!query) return true;
  const re = compileKeyword(query);
  if (re) return matchesKeywordFields(keywordFieldsOf(node), re);
  const q = query.toLowerCase();
  return (
    fuzzyMatch(query, node.data.label) ||
    fuzzyMatch(query, node.data.path) ||
    (node.data.extension ?? "").toLowerCase().includes(q) ||
    fuzzyMatch(query, node.data.symlink?.target ?? "")
  );
}

/**
 * Ids a "filter" search hides: every file the query does not match. Folders
 * stay: they are the anchors a filtered canvas is read through, the same rule
 * the category filter follows. The match rule is the canvas's own
 * (`keywordMatches`), so "hidden" and "dimmed" are always the same set.
 */
export function searchHiddenNodeIds(nodes: FewerNode[], query: string): string[] {
  if (!query.trim()) return [];
  return nodes
    .filter((n) => n.data.type !== "folder" && !keywordMatches(keywordFieldsOf(n), query))
    .map((n) => n.id);
}

/**
 * The panel's result list: category- and query-filtered, then ordered by
 * `compareSearchResults`. Filtering into a new array means the in-place sort
 * never touches the store's node list.
 */
export function searchNodes(nodes: FewerNode[], query: string, categoryFilter: string[]): FewerNode[] {
  return nodes
    .filter((n) => matchesCategoryFilter(n, categoryFilter) && matchesQuery(n, query))
    .sort((a, b) => compareSearchResults(a, b, query));
}

/** The results a source actually renders: the one place the cap is applied. */
export function visibleMatches<T>(matches: T[]): T[] {
  return matches.slice(0, SEARCH_RESULT_LIMIT);
}

