import type { FewerNode } from "./types";

/**
 * Node pruning lives in its own module (T-383) so the cleared-canvas snapshot
 * store can reuse it without importing `snapshot.ts`, which pulls in the
 * Zustand store and would close an import cycle back into the store slices.
 */

/** Fields that React Flow adds at runtime but must not ride into cloud/sessionStorage. */
const STRIP_NODE_KEYS = new Set(["selected", "dragging", "measured"]);

/**
 * Strip transient RF fields from a node before serialization.
 * Keeps the node's typed `data` intact; only removes runtime UI flags
 * that inflate payloads and trigger false diffs in version dedup.
 */
export function pruneNodeForSave(node: FewerNode): FewerNode {
  const pruned: Record<string, unknown> = {};
  for (const k of Object.keys(node)) {
    if (STRIP_NODE_KEYS.has(k)) continue;
    pruned[k] = node[k as keyof FewerNode];
  }
  // Also strip transient search-highlight flags from node.data
  const data = pruned.data as Record<string, unknown> | undefined;
  if (data) {
    const d = { ...data };
    delete d.highlighted;
    delete d.dimmed;
    pruned.data = d;
  }
  return pruned as unknown as FewerNode;
}
