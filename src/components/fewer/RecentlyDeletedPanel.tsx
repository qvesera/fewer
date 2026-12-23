"use client";

import { useState } from "react";
import { useGraphStore } from "@/store/graphStore";
import { useToast } from "@/hooks/use-toast";
import { plural } from "@/lib/fewer/plural";
import { timeAgo } from "@/lib/fewer/timeAgo";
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
import { RotateCcw, Trash2 } from "lucide-react";
import {
  buildClearedSnapshot,
  deleteClearedSnapshot,
  getClearedSnapshot,
  listClearedSnapshots,
  peekClearedSnapshot,
  saveClearedSnapshot,
  type ClearedCanvasMeta,
} from "@/lib/fewer/clearedCanvas";

/**
 * Recently Deleted (T-383): the canvases Clear Canvas removed, kept on this
 * device only (IndexedDB, never uploaded). Restore puts one back on the canvas
 * and takes it off the list; Delete forever drops the copy for good. A restore
 * that replaces a live canvas keeps what was on it here first, so the swap can
 * never lose cards.
 */
export function RecentlyDeletedPanel() {
  const { toast } = useToast();
  const snapshots = useGraphStore((s) => s.clearedSnapshots as ClearedCanvasMeta[]);
  /** Row awaiting confirmation: a restore over a live canvas, or a delete. */
  const [confirm, setConfirm] = useState<
    { kind: "restore" | "delete"; meta: ClearedCanvasMeta; replacing: number } | null
  >(null);

  const refresh = async () => {
    const list = await listClearedSnapshots();
    useGraphStore.getState().setClearedSnapshots(list);
  };

  const restore = async (meta: ClearedCanvasMeta) => {
    const store = useGraphStore.getState();
    // A copy cleared in this session is already in memory, so restoring it
    // skips the IndexedDB read (and still works when no durable copy could be
    // written). After a reload the registry is empty and the blob is read back.
    const snapshot = peekClearedSnapshot(meta.id) ?? (await getClearedSnapshot(meta.id));
    if (!snapshot) {
      await refresh();
      toast({ title: "That copy is no longer on this device", variant: "destructive" });
      return;
    }
    if (store.nodes.length > 0) {
      // The canvas in front of the reader is about to be replaced: keep it too.
      const saved = await saveClearedSnapshot(buildClearedSnapshot(store));
      store.setClearedSnapshots(saved.metas);
    }
    store.restoreClearedSnapshot(snapshot);
    await deleteClearedSnapshot(meta.id);
    await refresh();
    toast({
      title: "Canvas restored",
      description: `${plural(meta.cardCount, "card")} back on the canvas`,
    });
  };

  const removeForever = async (meta: ClearedCanvasMeta) => {
    await deleteClearedSnapshot(meta.id);
    await refresh();
    toast({ title: "Deleted forever", description: meta.label });
  };

  const askRestore = (meta: ClearedCanvasMeta) => {
    const count = useGraphStore.getState().nodes.length;
    if (count > 0) {
      setConfirm({ kind: "restore", meta, replacing: count });
      return;
    }
    void restore(meta);
  };

  return (
    <div className="flex flex-col gap-2 w-full min-w-0">
      {snapshots.length === 0 ? (
        <p className="px-1 py-2 text-xs text-muted-foreground/70">
          Nothing here. Clearing the canvas keeps a copy here.
        </p>
      ) : (
        <div className="flex flex-col gap-1.5 w-full min-w-0">
          {snapshots.map((meta) => (
            <div
              key={meta.id}
              data-cleared-snapshot={meta.id}
              className="flex items-start gap-1.5 rounded-lg border border-border/30 bg-muted/5 p-2 w-full min-w-0"
            >
              <div className="min-w-0 flex-1">
                <span className="block truncate text-xs text-foreground/90" title={meta.label}>
                  {meta.label}
                </span>
                <span className="block truncate text-2xs text-muted-foreground/60">
                  {plural(meta.cardCount, "card")} · {plural(meta.connectionCount, "connection")} ·
                  cleared {timeAgo(meta.createdAt)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => askRestore(meta)}
                className="h-6 w-6 shrink-0 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-foreground/10 cursor-pointer"
                title={`Restore ${meta.label}`}
                aria-label={`Restore ${meta.label}`}
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setConfirm({ kind: "delete", meta, replacing: 0 })}
                className="h-6 w-6 shrink-0 flex items-center justify-center rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer"
                title={`Delete ${meta.label} forever`}
                aria-label={`Delete ${meta.label} forever`}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
      <p className="px-0.5 text-2xs text-muted-foreground/60">
        Kept on this device only. Nothing is uploaded.
      </p>

      <AlertDialog open={confirm !== null} onOpenChange={(o) => { if (!o) setConfirm(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-sm font-medium">
              {confirm?.kind === "delete" ? "Delete this copy forever?" : "Restore this canvas?"}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs text-muted-foreground">
              {confirm?.kind === "delete"
                ? `“${confirm.meta.label}” (${plural(confirm.meta.cardCount, "card")}) will be dropped from this device for good.`
                : `“${confirm?.meta.label}” replaces the ${plural(confirm?.replacing ?? 0, "card")} on your canvas now. Those cards move to Recently Deleted first, so nothing is lost.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="text-xs text-muted-foreground">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const pending = confirm;
                setConfirm(null);
                if (!pending) return;
                if (pending.kind === "delete") void removeForever(pending.meta);
                else void restore(pending.meta);
              }}
              className={
                confirm?.kind === "delete"
                  ? "bg-destructive text-white hover:bg-destructive/90 text-xs"
                  : "text-xs"
              }
            >
              {confirm?.kind === "delete" ? "Delete forever" : "Restore"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
