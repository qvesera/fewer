"use client";

import { useGraphStore } from "@/store/graphStore";
import { plural } from "@/lib/fewer/plural";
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
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";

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
  const reset = useGraphStore((s) => s.reset);

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-sm font-medium">Clear canvas?</AlertDialogTitle>
          <AlertDialogDescription className="text-xs text-muted-foreground">
            This will remove all {plural(nodes.length, "card")} and{" "}
            {plural(edges.length, "connection")} from your current graph.{" "}
            <strong>This action cannot be undone.</strong>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="text-xs text-muted-foreground">
            Keep Canvas
          </AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              reset();
              onOpenChange(false);
              toast({ title: "Canvas cleared" });
            }}
            className="bg-destructive text-white hover:bg-destructive/90 text-xs"
          >
            Clear Canvas
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
