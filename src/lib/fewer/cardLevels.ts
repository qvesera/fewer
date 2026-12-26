import type { CustomTheme, CustomThemeColor, FewerEdge } from "./types";
import { CARD_LEVEL_SLOTS } from "./types";
import { parentIndexOf } from "./graphIndex";
import { toCssColor } from "./themeColors";

/**
 * Card colors by hierarchy level (T-385).
 *
 * Pure helpers shared by everything that paints a card: the canvas
 * (CustomNode), the SVG/PNG export (graphRenderer), the DOM var pump
 * (themeSlice) and the theme editor. The level is read from the EDGE tree, not
 * from `node.data.depth`: `moveNode` never recomputes depth for a moved
 * subtree, so a card would keep its old level's color after a reparent.
 */

export { CARD_LEVEL_SLOTS };

/** Which slot paints a card at `level`: clamped so deep hierarchies reuse the
 *  overflow slot instead of inventing a variable that does not exist. */
export function cardLevelSlot(level: number): number {
  if (!Number.isFinite(level) || level < 0) return 0;
  return Math.min(Math.floor(level), CARD_LEVEL_SLOTS - 1);
}

/** How many parents a card has (0 = top level). Bounded by the nodes it has
 *  seen, so a cyclic import cannot hang the walk. */
export function cardLevelOf(id: string, edges: FewerEdge[]): number {
  const parents = parentIndexOf(edges);
  let level = 0;
  const seen = new Set<string>([id]);
  let cursor = parents.get(id);
  while (cursor !== undefined && !seen.has(cursor)) {
    seen.add(cursor);
    level++;
    cursor = parents.get(cursor);
  }
  return level;
}

/** Level slot of every card in one pass, for the export renderer. */
export function cardLevelsOf(nodes: { id: string }[], edges: FewerEdge[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const n of nodes) out.set(n.id, cardLevelSlot(cardLevelOf(n.id, edges)));
  return out;
}

/** CSS custom property that carries one (kind, slot) color. */
export function cardLevelVar(kind: "folder" | "file", slot: number): string {
  return `--fewer-${kind}-bg-l${slot}`;
}

/** The color of one slot, or null when it is unset (the flat body wins). */
export function cardLevelColor(
  theme: CustomTheme | null | undefined,
  kind: "folder" | "file",
  slot: number,
): CustomThemeColor | null {
  const list = theme?.cardBgByLevel?.[kind];
  const entry = Array.isArray(list) ? list[slot] : null;
  return entry && typeof entry.color === "string" ? entry : null;
}

/** CSS value for one slot, or null when it is unset. */
export function cardLevelSlotCss(
  theme: CustomTheme | null | undefined,
  kind: "folder" | "file",
  slot: number,
): string | null {
  const c = cardLevelColor(theme, kind, slot);
  return c ? toCssColor(c.color, c.opacity) : null;
}

/** Whether any level color is set. Cheap guard for the canvas render path: no
 *  theme uses them by default, and the per-card level walk is skipped then. */
export function hasCardLevelColors(theme: CustomTheme | null | undefined): boolean {
  for (const kind of ["folder", "file"] as const) {
    for (let i = 0; i < CARD_LEVEL_SLOTS; i++) {
      if (cardLevelColor(theme, kind, i)) return true;
    }
  }
  return false;
}

/** The `background` value for one card: its level's variable when the theme
 *  sets one, else the flat body (keeping that slot's gradient fallback chain). */
export function cardBgCss(kind: "folder" | "file", slot: number | null): string {
  const flat = `var(--fewer-${kind}-bg-gradient, var(--fewer-${kind}-bg))`;
  return slot === null ? flat : `var(${cardLevelVar(kind, slot)}, ${flat})`;
}

/** Fill for the export renderer: the level's resolved color, else the flat
 *  body color read from the DOM. */
export function cardFillFrom(
  levels: (string | null | undefined)[] | undefined,
  flat: string,
  slot: number,
): string {
  const hit = levels?.[slot];
  return typeof hit === "string" && hit.length > 0 ? hit : flat;
}
