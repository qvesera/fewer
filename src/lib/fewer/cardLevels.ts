import type { CustomTheme, CustomThemeColor, FewerEdge } from "./types";
import { CARD_LEVEL_SLOTS } from "./types";
import { parentIndexOf } from "./graphIndex";
import {
  canvasSurfaceHex,
  compositeColor,
  contrastRatio,
  ensureContrastTinted,
  mixHex,
  parseCssColor,
  toCssColor,
  toCssValue,
  toGradientCss,
} from "./themeColors";
import { generatedCardLevelColor } from "./depthRamp";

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

/** The color of one slot as an EXPLICIT override, or null when it is unset. */
export function cardLevelColor(
  theme: CustomTheme | null | undefined,
  kind: "folder" | "file",
  slot: number,
): CustomThemeColor | null {
  const list = theme?.cardBgByLevel?.[kind];
  const entry = Array.isArray(list) ? list[slot] : null;
  return entry && typeof entry.color === "string" ? entry : null;
}

/**
 * The color a card at this level actually paints: the explicit override, else
 * the generated ramp slot while depth colours are on auto (T-410), else null
 * (the flat body wins). Every consumer paints and measures from this one.
 */
export function effectiveCardLevelColor(
  theme: CustomTheme | null | undefined,
  kind: "folder" | "file",
  slot: number,
): CustomThemeColor | null {
  if (!theme) return null;
  return cardLevelColor(theme, kind, slot) ?? generatedCardLevelColor(theme, kind, slot);
}

/** Whether depth colours do anything at all: auto on, or any slot overridden. */
export function hasCardLevelColors(theme: CustomTheme | null | undefined): boolean {
  if (theme?.cardBgByLevel?.auto) return true;
  for (const kind of ["folder", "file"] as const) {
    for (let i = 0; i < CARD_LEVEL_SLOTS; i++) {
      if (cardLevelColor(theme, kind, i)) return true;
    }
  }
  return false;
}

/** CSS value for one slot's solid color, or null when the slot paints nothing. */
export function cardLevelSlotCss(
  theme: CustomTheme | null | undefined,
  kind: "folder" | "file",
  slot: number,
): string | null {
  const c = effectiveCardLevelColor(theme, kind, slot);
  return c ? toCssColor(c.color, c.opacity) : null;
}

/** The `background` value for one card, resolved from the theme: its level's
 *  effective color (gradient included) when there is one, else the flat body
 *  variables. Cards paint from this directly, so auto depth colours (T-410)
 *  need nothing pre-computed at boot. */
export function cardBodyCss(theme: CustomTheme, kind: "folder" | "file", slot: number | null): string {
  if (slot !== null) {
    const effective = effectiveCardLevelColor(theme, kind, slot);
    if (effective) return toCssValue(effective);
  }
  return `var(--fewer-${kind}-bg-gradient, var(--fewer-${kind}-bg))`;
}

/** Companion variable carrying a level slot's gradient (T-409); only set while
 *  that level has a gradient, like the flat `-gradient` variables. */
export function cardLevelGradientVar(kind: "folder" | "file", slot: number): string {
  return `${cardLevelVar(kind, slot)}-gradient`;
}

/** A level slot's gradient (override or generated), or null when it is solid. */
export function cardLevelGradientCss(
  theme: CustomTheme | null | undefined,
  kind: "folder" | "file",
  slot: number,
): string | null {
  const c = effectiveCardLevelColor(theme, kind, slot);
  return c ? toGradientCss(c) : null;
}

/** The tint a card body paints as: its colour, or the average of a gradient's
 *  two ends (the rule the editor's contrast badges already use). */
export function cardBodyTint(body: CustomThemeColor): string {
  return body.gradientTo && toGradientCss(body) ? mixHex(body.color, body.gradientTo, 0.5) : body.color;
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

/* ------------------------- per-card ink derivation ------------------------- */

/** Text on a card: WCAG AA 4.5:1. Icons and borders: WCAG 1.4.11, 3:1. */
export const INK_TEXT_TARGET = 4.5;
export const INK_GLYPH_TARGET = 3;

/** The ink one card body needs. CSS strings, ready to paint. */
export interface CardInk {
  text: string;
  subtle: string;
  icon: string;
  border: string;
  /** Contrast each token reached against the body as painted. */
  ratios: { text: number; subtle: number; icon: number };
}

/** A token as painted on `surface`, lightened or darkened (hue kept) only when
 *  it misses its target. A token that already passes is returned untouched, so
 *  a level body close to the flat one does not drift the theme's look. */
function legibleInk(token: CustomThemeColor, surface: string, target: number): { css: string; ratio: number } {
  const painted = compositeColor(token.color, token.opacity, surface);
  const ratio = contrastRatio(painted, surface) ?? 0;
  if (ratio >= target) return { css: toCssColor(token.color, token.opacity), ratio };
  const fixed = ensureContrastTinted(token.color, token.opacity, surface, target);
  return { css: toCssColor(fixed.color, token.opacity), ratio: fixed.reached ? fixed.ratio : ratio };
}

/**
 * Derive the ink a card body needs (T-385). A user picks card *bodies*; the
 * text, secondary text, icons and border have to follow, or a dark level body
 * gets the theme's dark folder ink (the default custom theme shipped 1.16:1
 * that way).
 */
export function deriveCardInk(args: {
  body: CustomThemeColor;
  text: CustomThemeColor;
  subtle: CustomThemeColor;
  icon: CustomThemeColor;
  /** The canvas as painted (opaque hex). */
  canvas: string;
}): CardInk {
  const surface = compositeColor(cardBodyTint(args.body), args.body.opacity, args.canvas);
  const text = legibleInk(args.text, surface, INK_TEXT_TARGET);
  const subtle = legibleInk(args.subtle, surface, INK_TEXT_TARGET);
  const icon = legibleInk(args.icon, surface, INK_GLYPH_TARGET);
  return {
    text: text.css,
    subtle: subtle.css,
    icon: icon.css,
    // The same rule applyCustomThemeToDOM uses for the flat border: the body
    // colour at 45%, so a level card's border follows its own (rotated) hue.
    border: toCssColor(args.body.color, 0.45),
    ratios: { text: text.ratio, subtle: subtle.ratio, icon: icon.ratio },
  };
}

const inkCache = new WeakMap<CustomTheme, Map<string, CardInk>>();

/**
 * The ink for one card body: the level's own colour when it has one, else the
 * flat body. Cached by theme identity (setCustomTheme always stores a new
 * object), so a store selector can return it without re-rendering every card.
 */
export function levelInkOf(theme: CustomTheme, kind: "folder" | "file", slot: number): CardInk {
  let bySlot = inkCache.get(theme);
  if (!bySlot) {
    bySlot = new Map();
    inkCache.set(theme, bySlot);
  }
  const key = `${kind}:${slot}`;
  const hit = bySlot.get(key);
  if (hit) return hit;
  const ink = deriveCardInk({
    body: effectiveCardLevelColor(theme, kind, slot) ?? theme[kind === "folder" ? "folderBg" : "fileBg"],
    text: theme[kind === "folder" ? "folderText" : "fileText"],
    subtle: theme[kind === "folder" ? "folderSubtleText" : "fileSubtleText"],
    icon: theme[kind === "folder" ? "folderIcon" : "fileIcon"],
    canvas: canvasSurfaceHex(theme),
  });
  bySlot.set(key, ink);
  return ink;
}

/**
 * Theme variables to set on a card element so its whole subtree follows one
 * derived ink: the card's children already read these names (title, path, icon
 * box, child rows, footer), and custom properties inherit, so overriding them
 * on the card repaints every descendant without touching a class. Folder cards
 * also carry the shared text tokens: their child rows are painted with them.
 */
export function cardInkVars(kind: "folder" | "file", ink: CardInk): Record<string, string> {
  const vars: Record<string, string> =
    kind === "folder"
      ? {
          "--fewer-folder-text": ink.text,
          "--fewer-folder-subtle-text": ink.subtle,
          "--fewer-folder-icon": ink.icon,
          "--fewer-folder-border": ink.border,
        }
      : {
          "--fewer-file-text": ink.text,
          "--fewer-file-subtle-text": ink.subtle,
          "--fewer-file-icon": ink.icon,
          "--fewer-file-border": ink.border,
        };
  return { ...vars, "--fewer-text": ink.text, "--fewer-text-subtle": ink.subtle };
}

/**
 * The same derivation for the export palette, where colours arrive as resolved
 * CSS strings read off the DOM. Null when one cannot be parsed: the renderer
 * then keeps the flat palette instead of guessing.
 */
export function levelInkFromPalette(args: {
  body: string;
  canvas: string;
  text: string;
  subtle: string;
  icon: string;
}): CardInk | null {
  const body = parseCssColor(args.body);
  const canvas = parseCssColor(args.canvas);
  const text = parseCssColor(args.text);
  const subtle = parseCssColor(args.subtle);
  const icon = parseCssColor(args.icon);
  if (!body || !canvas || !text || !subtle || !icon) return null;
  return deriveCardInk({
    body,
    text,
    subtle,
    icon,
    canvas: compositeColor(canvas.color, canvas.opacity, "#000000"),
  });
}
