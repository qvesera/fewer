"use client";

import { useState } from "react";
import { useGraphStore } from "@/store/graphStore";
import { plural } from "@/lib/fewer/plural";
import { buildClearedSnapshot, saveClearedSnapshot } from "@/lib/fewer/clearedCanvas";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";

/**
 * Clearing the canvas is recoverable now (T-383): before the wipe the graph is
 * captured into the device-local Recently Deleted store, the wipe is pushed as
 * one undo step, and both messages say so. The save happens first on purpose:
 * the copy has to be in hand before the cards go away.
 */
export function ClearCanvasConfirmDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { toast } = useToast();
  const nodes = useGraphStore((s) => s.nodes);
  const edges = useGraphStore((s) => s.edges);
  const [busy, setBusy] = useState(false);

  const clear = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const snapshot = buildClearedSnapshot(useGraphStore.getState());
      const saved = await saveClearedSnapshot(snapshot);
      const store = useGraphStore.getState();
      store.setClearedSnapshots(saved.metas);
      store.clearCanvasWithUndo(snapshot.meta.id);
      onOpenChange(false);
      toast(
        saved.stored
          ? {
              title: "Canvas cleared",
              description:
                "A copy is in Recently Deleted on this device. Ctrl+Z restores it in this session.",
            }
          : {
              title: "Canvas cleared",
              description: "No copy could be kept on this device. Ctrl+Z restores it in this session.",
            },
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-sm font-medium">Clear canvas?</AlertDialogTitle>
          <AlertDialogDescription className="text-xs text-muted-foreground">
            This will remove all {plural(nodes.length, "card")} and{" "}
            {plural(edges.length, "connection")} from your current graph. A copy is kept on this
            device in Recently Deleted, and Ctrl+Z restores it in this session.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="text-xs text-muted-foreground">
            Keep Canvas
          </AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => {
              // Keep the dialog open until the copy is saved and the wipe ran.
              e.preventDefault();
              void clear();
            }}
            disabled={busy}
            className="bg-destructive text-white hover:bg-destructive/90 text-xs"
          >
            Clear Canvas
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

