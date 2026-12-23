/**
 * The tag filter's hide set (T-355): pure, so the per-view resolver can compute
 * it without touching the store. Lives in `lib` for that reason; the store's
 * `tags/shared` re-exports it so existing imports keep working.
 */
import type { FewerEdge, FewerNode } from "./types";
import { childrenMapOf } from "./validation";

/**
 * Node ids that the tag filter should hide. A file node is hidden when it
 * carries none of the selected tags (OR semantics). A folder is hidden only when
 * neither it nor any node in its subtree carries a selected tag, so folders that
 * contain a match stay visible as structural anchors while folders that are
 * entirely free of matches collapse away. Returns [] when no filter.
 */
export function tagFilterHiddenNodeIds(
  nodes: FewerNode[],
  edges: FewerEdge[],
  tagFilter: string[],
): string[] {
  if (tagFilter.length === 0) return [];
  const tagSet = new Set(tagFilter);
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const childrenMap = childrenMapOf(edges);
  const tagged = (n: FewerNode): boolean => {
    const nodeTags = n.data.tagIds ?? [];
    return nodeTags.some((t) => tagSet.has(t));
  };
  const cache = new Map<string, boolean>();
  function hasTaggedDescendant(id: string): boolean {
    const seen = cache.get(id);
    if (seen !== undefined) return seen;
    const node = nodeMap.get(id);
    if (!node) {
      cache.set(id, false);
      return false;
    }
    if (tagged(node)) {
      cache.set(id, true);
      return true;
    }
    for (const child of childrenMap.get(id) ?? []) {
      if (hasTaggedDescendant(child)) {
        cache.set(id, true);
        return true;
      }
    }
    cache.set(id, false);
    return false;
  }
  return nodes
    .filter((n) => {
      if (n.data.type === "file") return !tagged(n);
      if (n.data.type === "folder") return !hasTaggedDescendant(n.id);
      return false;
    })
    .map((n) => n.id);
}
