"use client";
import type { StateCreator } from "zustand";
import type { GraphState } from "./types";
import {
  clearedRestorePatch,
  type ClearedCanvasMeta,
  type ClearedCanvasSnapshot,
} from "@/lib/fewer/clearedCanvas";
import { resetCardChildSlots } from "@/lib/fewer/cardChildRows";
import type { ClearCanvasOp } from "@/lib/fewer/types";

/**
 * Canvas-level Recently Deleted state (T-383).
 *
 * The snapshots themselves live in the local `clearedCanvas` store (IndexedDB
 * plus an in-process registry for undo); this slice keeps only their metadata
 * so the sidebar section can show, and the section registry can answer
 * "available" without an async read.
 */
export type ClearedSliceCreator = StateCreator<GraphState, [], [], {
  /** Metadata of the canvases kept in Recently Deleted on this device, newest first. */
  clearedSnapshots: ClearedCanvasMeta[];
  setClearedSnapshots: (list: ClearedCanvasMeta[]) => void;
  /** Wipe the canvas as ONE undo step, pointing at the snapshot saved for it. */
  clearCanvasWithUndo: (snapshotId: string) => void;
  /** Put a kept snapshot back on the canvas (Recently Deleted -> Restore). */
  restoreClearedSnapshot: (snapshot: ClearedCanvasSnapshot) => void;
}>;

export const createClearedSlice: ClearedSliceCreator = (set, get) => ({
  clearedSnapshots: [],
  setClearedSnapshots: (list) => set({ clearedSnapshots: list }),
  clearCanvasWithUndo: (snapshotId) => {
    // The history step goes in BEFORE the wipe. `reset()` no longer drops the
    // history stacks (T-383), so Ctrl+Z pops this op and the history slice
    // restores the snapshot it names.
    const op: ClearCanvasOp = { type: "clear-canvas", snapshotId };
    get().pushOp(op);
    get().reset();
  },
  restoreClearedSnapshot: (snapshot) => {
    resetCardChildSlots();
    set(clearedRestorePatch(snapshot, get()) as Partial<GraphState>);
    // Per-view settings were pruned when the canvas was cleared; persist the
    // restored pruned map so storage cannot resurrect dead card ids.
    get()._persistLayout?.();
  },
});
