import type { FewerNode, FewerEdge, DirectoryStats } from "../fewer/types";
import { formatBytes as formatBytesOrEmpty } from "./bytes";

export function computeStats(
  nodes: FewerNode[],
  edges: FewerEdge[],
): DirectoryStats {
  let totalFiles = 0;
  let totalFolders = 0;
  let totalSize = 0;
  let totalSymlinks = 0;
  const byCategory: DirectoryStats["byCategory"] = {
    code: 0,
    config: 0,
    image: 0,
    document: 0,
    archive: 0,
    data: 0,
    media: 0,
    binary: 0,
    text: 0,
  };

  for (const n of nodes) {
    if (n.data.symlink) totalSymlinks += 1;
    if (n.data.type === "folder") {
      totalFolders += 1;
    } else {
      totalFiles += 1;
      totalSize += n.data.size ?? 0;
      if (n.data.category) {
        byCategory[n.data.category] += 1;
      }
    }
  }

  return {
    totalFiles,
    totalFolders,
    totalSize,
    totalSymlinks,
    byCategory,
  };
}

/**
 * Sidebar-stats variant: a grand total of nothing is a number worth printing
 * ("0 B"), where a card with no size stays blank. Everything else shares the
 * app's one scale (bytes.ts, T-271) — including the PB range that the old
 * TB-only array left as `undefined`.
 */
export function formatBytes(bytes: number): string {
  return formatBytesOrEmpty(bytes) || "0 B";
}

/** Fuzzy match a query against a target string. Returns true if every char
 * of the query appears in order (case-insensitive) in the target. */
export function fuzzyMatch(query: string, target: string): boolean {
  if (!query) return true;
  const q = query.toLowerCase();
  const t = target.toLowerCase();
  let qi = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) qi++;
  }
  return qi === q.length;
}
