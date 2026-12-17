/**
 * Card placement primitives, pure and DOM-free.
 *
 * Shared by card creation (`_findCreationPosition`) and by the per-view paint
 * (`resolveUnpinnedOverlaps`), so a card the store places and a card a docked
 * pane keeps clear of its neighbours use one definition of "clear" (T-349).
 */
import type { FewerNode } from "./types";

/** Gutter kept between a card and its neighbours. */
export const CARD_GAP = 12;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * A card's collision box. A FILE card is one row tall whatever its style says,
 * which is how every creation path has always measured it; a folder uses its
 * own height when it has one (a collapsed pill in one view must not squish the
 * expanded card another view paints).
 */
export function cardRect(
  node: Pick<FewerNode, "position" | "data" | "style">,
  fallback: { width: number; height: number },
): Rect {
  return {
    x: node.position.x,
    y: node.position.y,
    w: Number(node.style?.width ?? fallback.width),
    h: node.data.type === "folder" ? Number(node.style?.height ?? fallback.height) : 58,
  };
}

/** AABB overlap including the card gutter: the one rule every placement uses. */
export function boxesOverlap(
  x: number,
  y: number,
  w: number,
  h: number,
  r: Rect,
  gap: number = CARD_GAP,
): boolean {
  return !(x + w + gap < r.x || x > r.x + r.w + gap || y + h + gap < r.y || y > r.y + r.h + gap);
}

/**
 * The nearest spot to (baseX, baseY) where a `w` by `h` box clears every box in
 * `boxes`: the base itself when it is already clear, else stepped along the
 * direction away from `origin` (the card it would land on, when there is one),
 * else a grid sweep.
 *
 * This is verbatim the search `_findCreationPosition` has always run, moved
 * here so the per-view paint cannot disagree with it about where "clear" is.
 */
export function findClearSpot(
  baseX: number,
  baseY: number,
  w: number,
  h: number,
  boxes: readonly Rect[],
  origin: { x: number | null; y: number | null } | null = null,
): { x: number; y: number } {
  const collides = (x: number, y: number) => boxes.some((r) => boxesOverlap(x, y, w, h, r));
  if (!collides(baseX, baseY)) return { x: baseX, y: baseY };
  const hit = boxes.find((r) => boxesOverlap(baseX, baseY, w, h, r));
  if (hit) {
    const cx = baseX + w / 2;
    const cy = baseY + h / 2;
    let dx = origin && origin.x != null ? cx - origin.x : 0;
    let dy = origin && origin.y != null ? cy - origin.y : 1;
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    dx /= len;
    dy /= len;
    // 15 steps of 20px: enough to clear the card it landed on, not a scan.
    for (let s = 1; s <= 15; s++) {
      const nx = baseX + dx * s * 20;
      const ny = baseY + dy * s * 20;
      if (!collides(nx, ny)) return { x: nx, y: ny };
    }
  }
  let x = baseX;
  let y = baseY;
  let attempts = 0;
  while (attempts < 50) {
    if (!collides(x, y)) return { x, y };
    x += w + CARD_GAP;
    if (x > baseX + w * 3) {
      x = baseX;
      y += h + CARD_GAP;
    }
    attempts++;
  }
  return { x, y };
}
