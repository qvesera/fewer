/**
 * Card results for the launcher (T-343, widened by T-344).
 *
 * The launcher does not grow a second matcher: card rows come from
 * `searchNodes`, the same model the retired Ctrl+F panel used, so a query finds
 * the same cards in both modes. What lives here is only what the launcher adds:
 * the hidden-card rule, the result cap, and the reveal plan for a hidden hit.
 */
import type { FewerEdge, FewerNode } from "./types";
import { searchNodes } from "./searchModel";
import { ancestorChainOf, parentMapOf } from "./validation";

/** How many card rows the launch mode shows under the command groups. */
export const PALETTE_CARD_LIMIT = 5;

/**
 * Cards matching `query`, best first, capped.
 *
 * Launch mode lists visible cards only (a launcher takes you to what you can
 * see); filter mode sets `includeHidden` so a hidden card is still reachable,
 * the way the old panel listed it with a `hidden` badge (T-344).
 */
export function cardRows(
  nodes: readonly FewerNode[],
  query: string,
  hiddenIds: ReadonlySet<string>,
  limit: number = PALETTE_CARD_LIMIT,
  includeHidden = false,
): FewerNode[] {
  const q = query.trim();
  if (!q) return [];
  return searchNodes(nodes as FewerNode[], q, [])
    .filter((n) => includeHidden || !hiddenIds.has(n.id))
    .slice(0, limit);
}

/**
 * The ids to reveal before jumping to `nodeId`: the card itself and any hidden
 * ancestor. Selecting a hit outranks every hide mechanism, but revealing only
 * the child left it orphaned under a hidden parent (the T-134 lesson from the
 * retired Ctrl+F panel), so the chain is walked here once and reused.
 */
export function cardJumpReveal(
  nodeId: string,
  edges: readonly FewerEdge[],
  hiddenIds: ReadonlySet<string>,
): string[] {
  const chain = [nodeId, ...ancestorChainOf(nodeId, parentMapOf(edges as FewerEdge[]))];
  return chain.filter((id) => hiddenIds.has(id));
}
