import type { FewerEdge, FewerNode } from "./types";
import { childrenIndexOf } from "./graphIndex";

/**
 * Disk-usage overlay model (T-291).
 *
 * Files already carry `data.size` bytes; folders never did. Everything that
 * wants a folder's weight (card footer, context menu, export footer, the Disk
 * Usage pane, proportional card sizing) asks this module, so the number is
 * computed one way. Pure: no DOM, no store, no React Flow.
 */

/** Sizing band the overlay stamps onto folder cards, as a multiple of the
 *  configured card size: the biggest folder reaches MAX, a folder holding a
 *  sliver of it bottoms out at MIN. Area-proportional (sqrt of the share). */
export const USAGE_SCALE_MIN = 0.75;
export const USAGE_SCALE_MAX = 1.75;

const isFolder = (n: FewerNode): boolean => (n.data?.type ?? n.type) === "folder";

/**
 * Subtree bytes per node id: a file is its own `data.size`, a folder is the
 * sum of its descendants. Missing/negative sizes count as 0.
 *
 * Memoised on the `nodes` array identity (the store replaces the array on
 * every write, and a drag rewrites viewSettings, not `nodes`), keyed with the
 * `edges` array it was built against.
 *
 * ponytail: on an imported cycle the walk is cut at the back-edge without
 * counting it twice, so one subtree's figure can depend on which node the
 * walk entered first. No infinite loop, no double count per chain; the
 * acyclic case (every real tree) is exact.
 */
const rollupCache = new WeakMap<FewerNode[], { edges: FewerEdge[]; map: Map<string, number> }>();

export function rollupBytes(nodes: FewerNode[], edges: FewerEdge[]): Map<string, number> {
  const hit = rollupCache.get(nodes);
  if (hit && hit.edges === edges) return hit.map;

  const byId = new Map<string, FewerNode>();
  for (const n of nodes) byId.set(n.id, n);
  const children = childrenIndexOf(edges);
  const bytes = new Map<string, number>();
  const visiting = new Set<string>();

  function sum(id: string): number {
    const cached = bytes.get(id);
    if (cached !== undefined) return cached;
    if (visiting.has(id)) return 0;
    visiting.add(id);
    const node = byId.get(id);
    let total = 0;
    if (node && !isFolder(node)) {
      total = Math.max(0, node.data?.size ?? 0);
    } else if (node) {
      for (const childId of children.get(id) ?? []) total += sum(childId);
    }
    visiting.delete(id);
    bytes.set(id, total);
    return total;
  }

  for (const n of nodes) sum(n.id);
  rollupCache.set(nodes, { edges, map: bytes });
  return bytes;
}

/** One node's subtree bytes (0 when unknown). Value-stable: safe in a selector. */
export function folderBytesOf(id: string, nodes: FewerNode[], edges: FewerEdge[]): number {
  return rollupBytes(nodes, edges).get(id) ?? 0;
}

/** Does any file in the graph carry a size at all? Script/JSON imports carry
 *  none, and the overlay must refuse rather than shrink every card to MIN. */
export function hasDiskSizes(nodes: FewerNode[]): boolean {
  for (const n of nodes) {
    if (!isFolder(n) && (n.data?.size ?? 0) > 0) return true;
  }
  return false;
}

/**
 * Card scale for `bytes` against the largest folder's `maxBytes`.
 * Area-proportional: scale = MIN + (MAX - MIN) * sqrt(share), so a folder
 * holding a quarter of the bytes reads twice the linear size of one holding a
 * sixteenth. A folder with no bytes (or a graph with no sizes) stays at 1.
 */
export function usageScale(bytes: number, maxBytes: number): number {
  if (!(bytes > 0) || !(maxBytes > 0)) return 1;
  const share = Math.min(1, bytes / maxBytes);
  return USAGE_SCALE_MIN + (USAGE_SCALE_MAX - USAGE_SCALE_MIN) * Math.sqrt(share);
}

export interface DiskUsageSizeOptions {
  /** The store's configured folder card footprint. */
  width: number;
  height: number;
  /** Off restores every folder card to the configured footprint. */
  on: boolean;
}

/**
 * Stamp (or clear) per-folder card sizes for the disk-usage overlay.
 *
 * Folder cards are scaled, files are never touched: the overlay answers "where
 * are the bytes", and a file card is a single leaf. A folder with no bytes
 * keeps whatever size it has, so an empty folder does not rattle down to MIN.
 * Only folder nodes are cloned; everything else keeps its identity.
 */
export function applyDiskUsage(
  nodes: FewerNode[],
  edges: FewerEdge[],
  o: DiskUsageSizeOptions,
): FewerNode[] {
  const stamp = (n: FewerNode, width: number, height: number): FewerNode => ({
    ...n,
    style: { ...n.style, width, height, minHeight: undefined },
    measured: undefined,
  });

  if (!o.on) {
    return nodes.map((n) =>
      isFolder(n) ? stamp(n, o.width, o.height) : n,
    );
  }

  const bytes = rollupBytes(nodes, edges);
  let max = 0;
  for (const n of nodes) {
    if (isFolder(n)) max = Math.max(max, bytes.get(n.id) ?? 0);
  }
  if (max <= 0) return nodes;

  return nodes.map((n) => {
    if (!isFolder(n)) return n;
    const b = bytes.get(n.id) ?? 0;
    if (b <= 0) return n;
    const s = usageScale(b, max);
    return stamp(n, Math.round(o.width * s), Math.round(o.height * s));
  });
}
