/**
 * Per-view filter layers (T-355).
 *
 * Category, tag and display depth are filters, not edits: each computes a set of
 * ids from the graph it is looking at. They used to be merged into the store's
 * one global `hiddenIds`, which is why a pane could not filter differently: a
 * pane's own layer could only ADD hides, never replace the global one (switching
 * a pane from "images" to "code" left the images hidden).
 *
 * `replaceFilterLayers` rebuilds the set from layer provenance instead: the
 * global filter layers the view overrides are dropped, the ids any surviving
 * layer still owns stay (a node can be hidden by more than one layer: manual,
 * auto, search, or a filter the view did not override), and the view's own
 * layers are added. `null` means "this view overrides nothing", so the caller
 * keeps using the global set by identity and pays nothing.
 */
import type { FewerEdge, FewerNode, FileCategory } from "./types";
import { categoryHiddenNodeIds } from "./categorize";
import { computeDisplayDepthHiddenIds } from "./importMerge";
import { tagFilterHiddenNodeIds } from "./tagFilter";

/** The store's hide state as the global layers see it. */
export interface GlobalFilterState {
  /** Today's union: every layer plus the reveal/park adjustments. */
  hiddenIds: readonly string[];
  independentlyHiddenIds: readonly string[];
  autoHiddenIds: readonly string[];
  searchHiddenIds: readonly string[];
  categoryFilter: readonly FileCategory[];
  tagFilter: readonly string[];
  maxDisplayDepth: number;
}

/** What one view overrides. Absent = follow the global layer. */
export interface ViewFilterOverrides {
  categoryFilter?: FileCategory[];
  tagFilter?: string[];
  maxDisplayDepth?: number;
}

export function replaceFilterLayers(
  nodes: FewerNode[],
  edges: FewerEdge[],
  global: GlobalFilterState,
  overrides: ViewFilterOverrides,
): string[] | null {
  const replacesCategory = overrides.categoryFilter !== undefined;
  const replacesTag = overrides.tagFilter !== undefined;
  const replacesDepth = overrides.maxDisplayDepth !== undefined;
  if (!replacesCategory && !replacesTag && !replacesDepth) return null;

  const category = global.categoryFilter as FileCategory[];
  const tags = global.tagFilter as string[];
  const globalCategoryIds = categoryHiddenNodeIds(nodes, category);
  const globalTagIds = tagFilterHiddenNodeIds(nodes, edges, tags);
  const globalDepthIds = computeDisplayDepthHiddenIds(nodes, global.maxDisplayDepth);

  // What the replaced global layers own, and what still owns an id afterwards.
  const replacedOwned = new Set<string>([
    ...(replacesCategory ? globalCategoryIds : []),
    ...(replacesTag ? globalTagIds : []),
    ...(replacesDepth ? globalDepthIds : []),
  ]);
  const survives = new Set<string>([
    ...global.independentlyHiddenIds,
    ...global.autoHiddenIds,
    ...global.searchHiddenIds,
    ...(replacesCategory ? [] : globalCategoryIds),
    ...(replacesTag ? [] : globalTagIds),
    ...(replacesDepth ? [] : globalDepthIds),
  ]);

  const base = global.hiddenIds.filter((id) => !replacedOwned.has(id) || survives.has(id));

  const own = new Set<string>();
  if (replacesCategory) for (const id of categoryHiddenNodeIds(nodes, overrides.categoryFilter!)) own.add(id);
  if (replacesTag) for (const id of tagFilterHiddenNodeIds(nodes, edges, overrides.tagFilter!)) own.add(id);
  if (replacesDepth) for (const id of computeDisplayDepthHiddenIds(nodes, overrides.maxDisplayDepth ?? 0)) own.add(id);

  return [...new Set([...base, ...own])];
}
