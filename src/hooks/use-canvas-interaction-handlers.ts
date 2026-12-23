import { useCallback, useState } from "react";
import type { Edge } from "@xyflow/react";
import { useGraphStore } from "@/store/graphStore";

interface MenuPosition { x: number; y: number; }
export type CanvasMenu = MenuPosition & { kind: "pane" | "edge" | "selection" };

interface InteractionDeps {
  setRenamingId: (id: string | null) => void;
  leafId?: string;
  screenToFlowPosition: (p: { x: number; y: number }) => { x: number; y: number };
}

export function useCanvasInteractionHandlers({
  setRenamingId,
  leafId,
  screenToFlowPosition,
}: InteractionDeps) {
  const [canvasMenu, setCanvasMenu] = useState<CanvasMenu | null>(null);
  const [lastClickedEdgeId, setLastClickedEdgeId] = useState<string | null>(null);

  const onPaneClick = useCallback(() => {
    setRenamingId(null);
    if (leafId) useGraphStore.getState().setActiveLeaf(leafId);
    // Clicking empty canvas IS "deselect everything in this view". React Flow
    // clears its own flags (the rings go away), but the STORE is what the
    // canvas re-stamps from, and onSelectionChange drops that empty report
    // once the pointer is up (the #285 loop guard), so nothing else cleared
    // it. The next push then repainted the old selection, and a later Ctrl+click
    // resurrected it. setSelectedNodeIds also mirrors into the active leaf.
    useGraphStore.getState().setSelectedNodeIds([]);
  }, [setRenamingId, leafId]);

  const onEdgeContextMenu = useCallback(
    (event: unknown, edge: Edge) => {
      const e = event as { preventDefault: () => void; clientX: number; clientY: number };
      e.preventDefault();
      setLastClickedEdgeId(edge.id);
      setCanvasMenu({ x: e.clientX, y: e.clientY, kind: "edge" });
    },
    [],
  );

  const onPaneContextMenu = useCallback(
    (e: unknown) => {
      const ev = e as { preventDefault: () => void; clientX: number; clientY: number };
      ev.preventDefault();
      setCanvasMenu({ x: ev.clientX, y: ev.clientY, kind: "pane" });
      setLastClickedEdgeId(null);
      useGraphStore.getState().setRightClickDetected();
      if (leafId) useGraphStore.getState().setActiveLeaf(leafId);
    },
    [leafId],
  );

  const onSelectionContextMenu = useCallback((e: unknown) => {
    const ev = e as { preventDefault: () => void; clientX: number; clientY: number };
    ev.preventDefault();
    setCanvasMenu({ x: ev.clientX, y: ev.clientY, kind: "selection" });
    setLastClickedEdgeId(null);
    useGraphStore.getState().setRightClickDetected();
  }, []);

  const onNodeContextMenu = useCallback((event: unknown) => {
    (event as { preventDefault: () => void }).preventDefault();
  }, []);

  const onMouseMove = useCallback(
    (e: unknown) => {
      const ev = e as { clientX: number; clientY: number };
      const point = screenToFlowPosition({ x: ev.clientX, y: ev.clientY });
      // Tagged with this canvas: paste reads it as a cursor position, so it has
      // to reach store space before it is used (T-346).
      useGraphStore.getState().setMousePosition({ x: point.x, y: point.y, viewId: leafId });
    },
    [screenToFlowPosition, leafId],
  );

  const closeMenu = useCallback(() => setCanvasMenu(null), []);

  return {
    canvasMenu,
    lastClickedEdgeId,
    setLastClickedEdgeId,
    onPaneClick,
    onEdgeContextMenu,
    onPaneContextMenu,
    onSelectionContextMenu,
    onNodeContextMenu,
    onMouseMove,
    closeMenu,
  };
}
