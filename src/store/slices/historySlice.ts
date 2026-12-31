"use client";
import { StateCreator } from "zustand";
import type { GraphState, HistoryEntry, LeafStacks } from "./types";
import type { HistoryOp, ViewState, FileCategory, ClearCanvasOp } from "@/lib/fewer/types";
import { applyOps, undoOps, getUndoViewState, getRedoViewState, leafPositionsFor, leafMoveOrigin, viewStatePatch } from "@/lib/fewer/history";
import { applySearchHighlight } from "./searchHighlight";
import { clearedRestorePatch, peekClearedSnapshot } from "@/lib/fewer/clearedCanvas";
import { resetCardChildSlots } from "@/lib/fewer/cardChildRows";
import { getPrimary } from "@/lib/fewer/panelTree";

const MAX_HISTORY = 50;
const EMPTY_STACK: LeafStacks = { past: [], future: [] };

/** Append an entry to a stack, keeping at most MAX_HISTORY steps. */
function cap(entries: HistoryEntry[]): HistoryEntry[] {
  return entries.slice(-MAX_HISTORY);
}

/**
 * Capture the current view-state fields from the store. Used to build
 * before/after sidecars on ops and to restore them on undo/redo.
 */
export function captureViewState(state: GraphState): ViewState {
  return {
    hiddenIds: (state.hiddenIds ?? []) as string[],
    showFiles: state.showFiles as boolean,
    maxDisplayDepth: state.maxDisplayDepth as number,
    autoHideThreshold: state.autoHideThreshold as number,
    autoHiddenIds: (state.autoHiddenIds ?? []) as string[],
    categoryFilter: (state.categoryFilter ?? []) as FileCategory[],
    categoryHiddenIds: (state.categoryHiddenIds ?? []) as string[],
    independentlyHiddenIds: (state.independentlyHiddenIds ?? []) as string[],
    tagFilter: (state.tagFilter ?? []) as string[],
    tagFilterHiddenIds: (state.tagFilterHiddenIds ?? []) as string[],
  };
}

/** Build a `view-state` history op from a before/after view snapshot. */
export function viewStateOp(before: ViewState, after: ViewState): { type: "view-state"; before: ViewState; after: ViewState } {
  return { type: "view-state", before, after };
}

/**
 * Merge a partial view-state diff into the store. Only provided keys are applied;
 * the key list, the Pro gate for tag filters and the groups rule live in
 * `viewStatePatch` (lib/fewer/history.ts) so a canvas restore (T-383) applies
 * exactly the same rules as undo/redo.
 */
function applyViewState(state: GraphState, view: Partial<ViewState> | null): Partial<GraphState> {
  return viewStatePatch(state, view);
}

export type HistorySliceCreator = StateCreator<
  GraphState,
  [],
  [],
  {
    past: HistoryEntry[];
    future: HistoryEntry[];
    /**
     * Undo/redo stacks for leaves that are NOT active. The active leaf's stacks
     * are the live `past`/`future` fields, so every reader (toolbar, shortcuts,
     * tests) sees the active leaf's history without knowing about leaves.
     */
    leafHistories: Record<string, LeafStacks>;
    pushOp: (op: HistoryOp | HistoryOp[], leafId?: string) => void;
    undo: () => void;
    redo: () => void;
  }
>;

/**
 * Move the live `past`/`future` stacks onto `nextLeafId`, stashing the outgoing
 * leaf's stack. Called from every path that activates a leaf, so the live stacks
 * always belong to the active leaf.
 *
 * Ops recorded before any leaf was active (fresh load, keyboard-only edit) ride
 * along into the first activated leaf instead of being silently dropped.
 */
export function swapLeafHistory(state: GraphState, nextLeafId: string | null): Partial<GraphState> {
  const current = (state.activeLeafId ?? null) as string | null;
  if (!nextLeafId || nextLeafId === current) return {};
  const stored = (state.leafHistories ?? {}) as Record<string, LeafStacks>;
  const live: LeafStacks = { past: state.past ?? [], future: state.future ?? [] };
  const leafHistories = { ...stored };
  let incoming: LeafStacks;
  if (current) {
    leafHistories[current] = live;
    incoming = stored[nextLeafId] ?? EMPTY_STACK;
  } else {
    const existing = stored[nextLeafId];
    incoming = existing
      ? {
          past: cap([...live.past, ...existing.past]),
          future: existing.future.length > 0 ? existing.future : live.future,
        }
      : live;
  }
  return { activeLeafId: nextLeafId, past: incoming.past, future: incoming.future, leafHistories };
}

/** Drop a closed leaf's stored stack (joinArea). */
export function dropLeafHistory(state: GraphState, leafId: string): Partial<GraphState> {
  const stored = (state.leafHistories ?? {}) as Record<string, LeafStacks>;
  if (!(leafId in stored)) return {};
  const next = { ...stored };
  delete next[leafId];
  return { leafHistories: next };
}

/**
 * Per-leaf position patch for a drag op: leaf canvases render from
 * `viewSettings[leafId].positions`, so undoing a move also has to rewrite the
 * recording leaf's map (patching shared `nodes[].position` alone looks like a
 * no-op in panel mode, and, worse, it plants one view's private coordinates
 * into the seed every other view renders from).
 */
function leafPositionPatch(
  leafId: string | null,
  viewSettings: GraphState["viewSettings"],
  ops: HistoryOp[],
  pick: "from" | "to",
): Partial<GraphState> {
  if (!leafId) return {};
  const leaf = viewSettings?.[leafId];
  // A leaf-tagged drag always has a view to restore. If that view's map is gone
  // (cleared, or the leaf was rebuilt), write just the cards it moved so the
  // drag still undoes in that view instead of silently doing nothing.
  const positions =
    leafPositionsFor(leaf?.positions, ops, pick) ??
    (leafMoveOrigin(ops) ? leafPositionsFor({}, ops, pick) : null);
  if (!positions) return {};
  return { viewSettings: { ...viewSettings, [leafId]: { ...leaf, positions } } };
}

/**
 * Per-leaf filter patch for a leaf-tagged view-state op (T-355): the keys land on
 * that view's settings, never on the store's globals, so undoing one pane's
 * filter change cannot reset every other pane's.
 */
function leafViewStatePatch(
  leafId: string,
  viewSettings: GraphState["viewSettings"],
  view: Partial<ViewState>,
): Partial<GraphState> {
  const leaf = (viewSettings?.[leafId] ?? {}) as Record<string, unknown>;
  const next: Record<string, unknown> = { ...leaf };
  // Every key the snapshot CARRIES is applied, including an explicit undefined:
  // that is how "this view had no override before" is restored.
  for (const key of ["categoryFilter", "tagFilter", "maxDisplayDepth"] as const) {
    if (key in view) next[key] = (view as Record<string, unknown>)[key];
  }
  return { viewSettings: { ...viewSettings, [leafId]: next } };
}

/** The view a view-state op restores, or null for the store's global fields. */
function opLeafId(op: unknown): string | null {
  const leafId = (op as { type?: string; leafId?: string })?.leafId;
  return (op as { type?: string })?.type === "view-state" && leafId ? leafId : null;
}

/**
 * A view-state op that patches ONE view's filter keys (T-355). `before`/`after`
 * carry only the keys the change touched, so an absent override is restored as
 * absent rather than as the store's current value.
 */
export function leafViewStateOp(
  leafId: string,
  before: Partial<ViewState>,
  after: Partial<ViewState>,
): HistoryOp {
  return { type: "view-state", before: before as ViewState, after: after as ViewState, leafId };
}

export const createHistorySlice: HistorySliceCreator = (set, get) => ({
  past: [],
  future: [],
  leafHistories: {},

  pushOp: (op, leafId) => {
    const state = get();
    const ops = Array.isArray(op) ? op : [op];
    const entry: HistoryEntry = { ops, timestamp: Date.now() };
    // The live stacks belong to the pane the user is looking at: the active
    // leaf, or the primary pane when none was clicked yet. A restored per-view
    // filter is edited on that pane before the first click, and its undo has to
    // land on the live stack like any other edit.
    const liveLeaf = (state.activeLeafId as string | null) ?? getPrimary(state.panelTree)?.area.id ?? null;
    const target = leafId ?? liveLeaf;
    if (target && target !== liveLeaf) {
      // Op completed in a leaf that isn't active (drag in a split viewport), 
      // append to that leaf's stored stack instead of the active one.
      const prev = (state.leafHistories?.[target] ?? EMPTY_STACK) as LeafStacks;
      set({
        leafHistories: {
          ...state.leafHistories,
          [target]: { past: cap([...prev.past, entry]), future: [] },
        },
      });
      return;
    }
    set({
      past: cap([...state.past, entry]),
      future: [],
    });
  },

  undo: () => {
    const { past, future, nodes, edges, searchQuery, categoryFilter, graphVersion, activeLeafId, viewSettings, selectedNodeIds } = get();
    if (past.length === 0) return;
    const entry = past[past.length - 1];
    // Clear Canvas is ONE whole-state step (T-383): the op only names the local
    // snapshot the clear kept, so the restore is applied here instead of through
    // the node/edge tables.
    const clearOp = entry.ops.find((op): op is ClearCanvasOp => op.type === "clear-canvas");
    if (clearOp) {
      const snapshot = peekClearedSnapshot(clearOp.snapshotId);
      if (!snapshot) {
        // The snapshot lives in this process' registry only, so a history entry
        // restored after a reload can no longer replay it: drop the step (the
        // canvas itself is still listed in Recently Deleted).
        set({ past: past.slice(0, -1) });
        return;
      }
      resetCardChildSlots();
      set({
        past: past.slice(0, -1),
        future: [entry, ...future].slice(0, MAX_HISTORY),
        ...clearedRestorePatch(snapshot, get()),
      });
      return;
    }
    const { nodes: prevNodes, edges: prevEdges } = undoOps(nodes, edges, entry.ops);
    // Restore view-state that the last op changed (e.g. hiddenIds after a delete/cut).
    let viewPatch: Partial<GraphState> = {};
    const lastOp = entry.ops[entry.ops.length - 1];
    const vs = getUndoViewState(lastOp);
    if (vs) {
      const opLeaf = opLeafId(lastOp);
      viewPatch = opLeaf ? leafViewStatePatch(opLeaf, viewSettings, vs) : applyViewState(get(), vs);
    }
    const prevSelection = selectedNodeIds.filter((id) => prevNodes.some((n) => n.id === id));
    set({
      past: past.slice(0, -1),
      future: [entry, ...future].slice(0, MAX_HISTORY),
      nodes: applySearchHighlight(prevNodes, searchQuery, categoryFilter),
      edges: prevEdges,
      graphVersion: graphVersion + 1,
      selectedNodeIds: prevSelection,
      ...viewPatch,
      ...leafPositionPatch(leafMoveOrigin(entry.ops) ?? (activeLeafId as string | null), viewSettings, entry.ops, "from"),
    });
  },

  redo: () => {
    const { past, future, nodes, edges, searchQuery, categoryFilter, graphVersion, activeLeafId, viewSettings } = get();
    if (future.length === 0) return;
    const entry = future[0];
    // Redoing a Clear Canvas wipes the canvas again; `reset()` bumps graphVersion.
    const clearOp = entry.ops.find((op): op is ClearCanvasOp => op.type === "clear-canvas");
    if (clearOp) {
      set({ future: future.slice(1), past: cap([...past, entry]) });
      get().reset();
      return;
    }
    const { nodes: nextNodes, edges: nextEdges } = applyOps(nodes, edges, entry.ops);
    let viewPatch: Partial<GraphState> = {};
    const lastOp = entry.ops[entry.ops.length - 1];
    const vs = getRedoViewState(lastOp);
    if (vs) {
      const opLeaf = opLeafId(lastOp);
      viewPatch = opLeaf ? leafViewStatePatch(opLeaf, viewSettings, vs) : applyViewState(get(), vs);
    }
    set({
      future: future.slice(1),
      past: cap([...past, entry]),
      nodes: applySearchHighlight(nextNodes, searchQuery, categoryFilter),
      edges: nextEdges,
      graphVersion: graphVersion + 1,
      ...viewPatch,
      ...leafPositionPatch(leafMoveOrigin(entry.ops) ?? (activeLeafId as string | null), viewSettings, entry.ops, "to"),
    });
  },
});