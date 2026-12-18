/**
 * The in-app card drag payload (T-354).
 *
 * Cross-pane re-parenting is a DOM-level drag: React Flow owns pointer drags
 * inside one canvas, so a card dragged OUT of its pane has to travel as an
 * HTML5 drag with an internal MIME. Only this MIME is ever read back, which is
 * also what keeps the canvas's `onDrop` from mistaking an OS file drop for it
 * (see `dropImport`).
 */
export const NODE_DRAG_MIME = "application/fewer-node";

export interface NodeDragPayload {
  id: string;
  label: string;
}

/** Put the dragged card on the DataTransfer. A browser may refuse (sandboxed
 *  iframes); the drag then simply does nothing rather than throwing mid-gesture. */
export function writeNodeDrag(dataTransfer: DataTransfer | null, payload: NodeDragPayload): void {
  if (!dataTransfer) return;
  try {
    dataTransfer.setData(NODE_DRAG_MIME, JSON.stringify(payload));
    dataTransfer.effectAllowed = "move";
  } catch {
    /* ignore: no cross-pane drag in this environment */
  }
}

/** The dragged card, or `null` when this drag is not an in-app card drag. */
export function readNodeDrag(dataTransfer: DataTransfer | null | undefined): NodeDragPayload | null {
  if (!dataTransfer) return null;
  try {
    const raw = dataTransfer.getData(NODE_DRAG_MIME);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<NodeDragPayload> | null;
    if (!parsed || typeof parsed.id !== "string" || !parsed.id) return null;
    return { id: parsed.id, label: typeof parsed.label === "string" ? parsed.label : parsed.id };
  } catch {
    return null;
  }
}

/** True when a drag carries a card, without parsing it (dragenter/dragover). */
export function hasNodeDrag(dataTransfer: DataTransfer | null | undefined): boolean {
  const types = dataTransfer?.types;
  if (!types) return false;
  // DataTransfer.types is a frozen array-like in most browsers.
  return Array.from(types).includes(NODE_DRAG_MIME);
}
