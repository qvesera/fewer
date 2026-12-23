"use client";

import { useEffect } from "react";
import type { RefObject } from "react";
import { useGraphStore } from "@/store/graphStore";
import { isAnyDialogOpen, type GraphState } from "@/store/graphStore";
import { useAuth } from "@/hooks/use-auth";
import { useReactFlow } from "@xyflow/react";
import { useToast } from "@/hooks/use-toast";
import { LOCAL_FS_FEATURES } from "@/lib/fewer/features";
import {
  buildKeyboardRules,
  handleKeyboardShortcut,
  type ShortcutCtx,
} from "@/lib/fewer/keyboardShortcuts";
import { openNodeFile, openFolderInExplorer } from "@/lib/fewer/fileOps";

/**
 * Global keyboard shortcuts handler. Mounted at the app root.
 * Delegates all logic to the pure rule table in keyboardShortcuts.ts.
 */
export function KeyboardShortcuts({ containerRef }: { containerRef: RefObject<HTMLDivElement | null> }) {
  const reactFlow = useReactFlow();
  const { toast } = useToast();

  useEffect(() => {
    const getStore = () => useGraphStore.getState();

    const ctx: ShortcutCtx = {
      getState: () => getStore(),
      isAnyDialogOpen: (s: GraphState) => isAnyDialogOpen(s),
      undo: getStore().undo,
      redo: getStore().redo,
      setSearchOpen: getStore().setSearchOpen,
      setDirection: getStore().setDirection,
      setSelectedNodeIds: getStore().setSelectedNodeIds,
      deleteNodes: getStore().deleteNodes,
      setRenamingId: getStore().setRenamingId,
      setClipboard: getStore().setClipboard,
      clearClipboard: getStore().clearClipboard,
      setFocusedNodeId: getStore().setFocusedNodeId,
      hideNodes: getStore().hideNodes,
      showAll: getStore().showAll,
      setShowFiles: getStore().setShowFiles,
      hideNodesForLeaf: getStore().hideNodesForLeaf,
      revealAllForLeaf: getStore().revealAllForLeaf,
      setExportOpen: getStore().setExportOpen,
      setShortcutsOpen: getStore().setShortcutsOpen,
      setCommandPaletteOpen: getStore().setCommandPaletteOpen,
      reset: getStore().reset,
      setClearCanvasConfirmOpen: getStore().setClearCanvasConfirmOpen,
      pasteFromClipboard: getStore().pasteFromClipboard,
      moveNode: getStore().moveNode,
      connectNodes: getStore().connectNodes,
      removeEdgesFromHandle: getStore().removeEdgesFromHandle,
      unparentNodes: getStore().unparentNodes,
      deleteEdges: getStore().deleteEdges,
      duplicateNodeUnderParent: getStore().duplicateNodeUnderParent,
      setAuthOpen: getStore().setAuthOpen,
      organize: getStore().organizeAll,
      reactFlow,
      // Alt+F centers a bounds-based fit in the pane (T-143). Read through
      // the ref at press time so the closure always sees the live element.
      canvasSize: () => {
        const el = containerRef.current;
        return el && el.clientWidth > 0 ? { width: el.clientWidth, height: el.clientHeight } : null;
      },
      toast,
      localFs: LOCAL_FS_FEATURES,
      openNodeFile,
      openFolderInExplorer,
    };

    const rules = buildKeyboardRules();
    const handler = (e: KeyboardEvent) => {
      handleKeyboardShortcut(e, rules, ctx);
    };

    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [reactFlow, toast, containerRef]);

  return null;
}