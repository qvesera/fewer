// Drag clamping for the floating dialogs (tutorial card, welcome card, any
// DialogContent that opts into `useDialogDrag`). Kept pure and separate from the
// hook so the geometry is testable without a DOM: the rule is "never let the
// window shrink to less than EDGE px of the card inside the viewport".

/** How much of a dragged card must stay inside the viewport, in px. */
export const DIALOG_EDGE = 48;

export interface Offset {
  x: number;
  y: number;
}

/** The card's bounding box **measured with `offset` already applied**. */
export interface DialogRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Viewport {
  width: number;
  height: number;
}

/**
 * Offset that puts the card back inside the viewport, keeping `edge` px of it
 * visible on each axis. Returns `offset` (rounded) unchanged when the card is
 * already reachable — the common case, so a resize pass writes no state.
 */
export function clampDialogOffset(
  offset: Offset,
  rect: DialogRect,
  viewport: Viewport,
  edge: number = DIALOG_EDGE,
): Offset {
  let dx = 0;
  let dy = 0;
  if (rect.right < edge) dx = edge - rect.right;
  else if (rect.left > viewport.width - edge) dx = viewport.width - edge - rect.left;
  if (rect.bottom < edge) dy = edge - rect.bottom;
  else if (rect.top > viewport.height - edge) dy = viewport.height - edge - rect.top;
  return { x: Math.round(offset.x + dx), y: Math.round(offset.y + dy) };
}
