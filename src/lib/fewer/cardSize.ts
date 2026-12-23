import { COLLAPSED_PILL_HEIGHT, type FewerNode } from "./types";

/**
 * The one card-geometry contract (T-285).
 *
 * Four chains used to answer "how big is this card": the layout
 * (`layout.ts`), the SVG/PNG export renderer (`graphRenderer.ts`), the minimap
 * painter and the selection-bounds math (`groups.ts`), each with its own
 * fallbacks. An unmeasured graph (a share link, a saved `.fwr`, or an export
 * straight from the store) therefore exported at sizes the canvas never drew,
 * and a selected card with no measured box contributed a 0x0 rectangle to
 * zoom-to-selection.
 *
 * Everything resolves a card's footprint here now. Pure: no DOM, no store.
 */
export const CARD_SIZE = {
  folder: { width: 240, height: 200 },
  file: { width: 220, height: 58 },
} as const;

/** A collapsed folder card is a one-line pill (CustomNode renders height auto). */
export const COLLAPSED_CARD_HEIGHT = COLLAPSED_PILL_HEIGHT;

export interface CardSizeOptions {
  /** Store default for this kind (o.nodeWidth/o.nodeHeight), when the caller
   *  has one: the export renderer does, the pure layout does not. */
  defaultWidth?: number;
  defaultHeight?: number;
  /** This card paints as a collapsed pill, whatever its stored height says. */
  collapsed?: boolean;
}

export function isFolderCard(node: FewerNode): boolean {
  return node.data?.type === "folder" || node.type === "folder";
}

/**
 * A card's on-canvas footprint.
 *
 * Width is the styled box first (both older chains did that). Height trusts the
 * measured DOM box first, because a folder card grows past its nominal height
 * once it lists children and a stale `style` height made group frames too short
 * (the bug `nodeRenderedSize` was fixed for). The one exception is a collapsed
 * pill: its 38px style height IS the product truth, because React Flow keeps the
 * last measurement (200px) after the card shrinks to one line.
 */
export function cardSize(node: FewerNode, o: CardSizeOptions = {}): { w: number; h: number } {
  const folder = isFolderCard(node);
  const base = folder ? CARD_SIZE.folder : CARD_SIZE.file;
  const styleW = typeof node.style?.width === "number" ? node.style.width : undefined;
  const styleH = typeof node.style?.height === "number" ? node.style.height : undefined;
  const w = styleW || node.measured?.width || node.width || o.defaultWidth || base.width;
  if (o.collapsed) return { w, h: COLLAPSED_CARD_HEIGHT };
  const h = styleH === COLLAPSED_CARD_HEIGHT
    ? styleH
    : node.measured?.height || styleH || node.height || o.defaultHeight || base.height;
  return { w, h };
}
