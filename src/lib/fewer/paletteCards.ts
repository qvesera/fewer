/**
 * Card results for the command palette (T-343).
 *
 * The palette does not grow a second matcher: card rows come from
 * `searchNodes`, the same model the Ctrl+F panel uses, so a query finds the same
 * cards in both places. What lives here is only what the palette adds: the
 * visible-only filter, the result cap, and the reveal plan for a hidden hit.
 */
import type { FewerEdge, FewerNode } from "./types";
import { searchNodes } from "./searchModel";
import { ancestorChainOf, parentMapOf } from "./validation";

/** How many card rows the palette shows under the command groups. */
export const PALETTE_CARD_LIMIT = 5;

/** Cards matching `query`, visible ones only, best first, capped. */
export function cardRows(
  nodes: readonly FewerNode[],
  query: string,
  hiddenIds: ReadonlySet<string>,
  limit: number = PALETTE_CARD_LIMIT,
): FewerNode[] {
  const q = query.trim();
  if (!q) return [];
  return searchNodes(nodes as FewerNode[], q, [])
    .filter((n) => !hiddenIds.has(n.id))
    .slice(0, limit);
}

/**
 * The ids to reveal before jumping to `nodeId`: the card itself and any hidden
 * ancestor. Selecting a hit outranks every hide mechanism, but revealing only
 * the child left it orphaned under a hidden parent (the T-134 lesson in the
 * search panel), so the chain is walked here once and reused.
 */
export function cardJumpReveal(
  nodeId: string,
  edges: readonly FewerEdge[],
  hiddenIds: ReadonlySet<string>,
): string[] {
  const chain = [nodeId, ...ancestorChainOf(nodeId, parentMapOf(edges as FewerEdge[]))];
  return chain.filter((id) => hiddenIds.has(id));
}
