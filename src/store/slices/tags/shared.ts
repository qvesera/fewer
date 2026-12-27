/**
 * Pure helpers shared across tag-registry, tag-assignment, and tag-filter methods.
 */
import type { FewerEdge, FewerNode, SetNodeTagsOp } from "@/lib/fewer/types";
import type { GraphState } from "../types";
import { childrenMapOf } from "@/lib/fewer/validation";

/** Moved to lib (T-355) so the per-view resolver can share it; re-exported here. */
export { tagFilterHiddenNodeIds } from "@/lib/fewer/tagFilter";


/**
 * Rewrite `tagIds` on the nodes a predicate selects. Returns the new node array
 * plus the history diff for it, built in one pass so the recorded op and the
 * state it describes can never disagree. Nodes whose list is unchanged are left
 * alone, which is what makes a repeat assign a no-op that records nothing.
 */
export function withTagIds(
  nodes: FewerNode[],
  pick: (n: FewerNode) => boolean,
  next: (ids: string[]) => string[],
): { nodes: FewerNode[]; changes: SetNodeTagsOp["changes"] } {
  const changes: SetNodeTagsOp["changes"] = [];
  const out = nodes.map((n) => {
    if (!pick(n)) return n;
    const from = n.data.tagIds ?? [];
    const to = next(from);
    if (to.length === from.length && to.every((t, i) => t === from[i])) return n;
    changes.push({ nodeId: n.id, from, to });
    return { ...n, data: { ...n.data, tagIds: to } };
  });
  return { nodes: out, changes };
}

/**
 * Apply a tag-id rewrite to the nodes `pick` selects and record it as one
 * history entry. `withTagIds` reports no changes when the lists are equal, so a
 * repeat assign stays a no-op that also skips the node-array rebuild.
 */
export function writeTagIds(
  set: (partial: Pick<GraphState, "nodes" | "graphVersion">) => void,
  get: () => GraphState,
  pick: (n: FewerNode) => boolean,
  next: (ids: string[]) => string[],
): void {
  const { nodes, changes } = withTagIds(get().nodes, pick, next);
  if (changes.length > 0) get().pushOp({ type: "set-node-tags", changes });
  set({ nodes, graphVersion: get().graphVersion + 1 });
}

/** Idempotent list editors: a tag already present (or absent) keeps the array. */
export const addTagId = (tagId: string) => (ids: string[]) =>
  ids.includes(tagId) ? ids : [...ids, tagId];
export const removeTagId = (tagId: string) => (ids: string[]) => ids.filter((t) => t !== tagId);

/**
 * Merge the ids a tag layer hides back into `hiddenIds`. Ids the previous tag
 * filter hid are dropped unless another layer still owns them, so manual hides
 * (Hidden panel), auto-hide and the category filter all survive a tag-filter
 * change, and nothing stays hidden on behalf of a filter that is gone.
 */
export function mergeTagHiddenLayers(
  hiddenIds: string[],
  prevTagHiddenIds: string[],
  otherLayers: string[],
  nextTagHidden: string[],
): string[] {
  const prevTagSet = new Set(prevTagHiddenIds);
  const others = new Set(otherLayers);
  const baseHidden = hiddenIds.filter((id) => !prevTagSet.has(id) || others.has(id));
  return [...new Set([...baseHidden, ...nextTagHidden])];
}

/** The slice of a per-view settings map the tag filter helpers rewrite. */
type ViewTagFilters = Record<string, { tagFilter?: string[] } | undefined>;

/**
 * Rewrite every view's own tag filter (T-355) through `rewrite`; a view whose
 * list comes back unchanged keeps its object, and nothing touched returns the
 * map by identity.
 */
function rewriteViewTagFilters(
  viewSettings: ViewTagFilters,
  rewrite: (ids: string[]) => string[],
): ViewTagFilters {
  let changed = false;
  const out: ViewTagFilters = {};
  for (const [leafId, vs] of Object.entries(viewSettings ?? {})) {
    const cur = vs?.tagFilter;
    const next = cur ? rewrite(cur) : cur;
    if (!cur || next === cur) {
      out[leafId] = vs;
      continue;
    }
    changed = true;
    out[leafId] = { ...vs, tagFilter: next };
  }
  return changed ? out : viewSettings;
}

/**
 * Drop a deleted tag from every pane's own tag filter. Without this a pane that
 * filtered by that tag keeps its override, and the resolver hides every card on
 * behalf of a tag that no longer exists.
 */
export function stripTagFromViewSettings(
  viewSettings: ViewTagFilters,
  tagId: string,
): ViewTagFilters {
  return rewriteViewTagFilters(viewSettings, (ids) => (ids.includes(tagId) ? ids.filter((t) => t !== tagId) : ids));
}

/** Release every pane's own tag filter (tier downgrade: no chip left to clear). */
export function clearViewTagFilters(viewSettings: ViewTagFilters): ViewTagFilters {
  return rewriteViewTagFilters(viewSettings, (ids) => (ids.length > 0 ? [] : ids));
}
