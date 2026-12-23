import type { FewerNode, FileCategory } from "@/lib/fewer/types";
import { keywordFieldsOf, keywordMatches } from "@/lib/fewer/keywordMatch";

/**
 * Highlight nodes whose label, path, extension or symlink target matches
 * `query`, dimming the rest. An empty query clears all highlight/dim flags.
 * The rule itself lives in keywordMatch, so a `/pattern/flags` query dims the
 * same cards the launcher's filter mode lists (T-329).
 *
 * ponytail: `categoryFilter` is accepted but unused: kept so every call site
 * keeps its shape. Upgrade path: category-aware matching when needed.
 */
export function applySearchHighlight(
  nodes: FewerNode[],
  query: string,
  _categoryFilter?: FileCategory[],
): FewerNode[] {
  if (!query.trim()) {
    return nodes.map((n) => ({
      ...n,
      data: { ...n.data, highlighted: false, dimmed: false },
    }));
  }
  return nodes.map((n) => {
    const matches = keywordMatches(keywordFieldsOf(n), query);
    return {
      ...n,
      data: { ...n.data, highlighted: matches, dimmed: !matches },
    };
  });
}
