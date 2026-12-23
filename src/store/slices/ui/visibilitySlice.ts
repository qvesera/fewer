"use client";
import { StateCreator } from "zustand";
import type { GraphState } from "../types";
import { getDescendants } from "@/lib/fewer/validation";
import { captureViewState, viewStateOp } from "../historySlice";
import { collectRevealableFileIds, applyRevealLimits } from "./revealHelpers";
import { orderFromStore } from "@/lib/fewer/importMerge";
import { revealLeafId, withGroupReveal } from "../graph/revealGroups";
import type { FileCategory } from "@/lib/fewer/types";

export type VisibilitySliceCreator = StateCreator<
  GraphState,
  [],
  [],
  {
    hiddenIds: string[];

    setHiddenIds: (ids: string[]) => void;
    toggleHidden: (id: string) => void;
    hideSelected: () => void;
    showAll: () => void;
    setShowFiles: (show: boolean) => void;
  }
>;

export const createVisibilitySlice: VisibilitySliceCreator = (set, get) => ({
  hiddenIds: [],
  independentlyHiddenIds: [],

  setHiddenIds: (ids) => set({ hiddenIds: ids }),

  toggleHidden: (id) => {
    const before = captureViewState(get());
    const { hiddenIds, independentlyHiddenIds } = get();
    const hiding = !hiddenIds.includes(id);
    const next = hiding
      ? [...hiddenIds, id]
      : hiddenIds.filter((h) => h !== id);
    // User toggled this node directly: track it as independently hidden
    // so showSubtree won't auto-reveal it when a parent is shown.
    const nextIndie = hiding
      ? [...new Set([...independentlyHiddenIds, id])]
      : independentlyHiddenIds.filter((h) => h !== id);
    const after = { ...before, hiddenIds: next, independentlyHiddenIds: nextIndie };
    if (before.hiddenIds.join(",") !== after.hiddenIds.join(",")
        || before.independentlyHiddenIds.join(",") !== after.independentlyHiddenIds.join(",")) {
      get().pushOp(viewStateOp(before, after));
    }
    set((s) => ({
      hiddenIds: next,
      independentlyHiddenIds: nextIndie,
      autoHiddenIds: hiddenIds.includes(id) ? s.autoHiddenIds.filter((h) => h !== id) : s.autoHiddenIds,
      // Hidden by hand ⇒ drop the auto-hide exemption the reveal had earned,
      // otherwise a later reconcile would keep protecting a card the user hid.
      ...(hiding
        ? {
            revealedRootIds: s.revealedRootIds.filter((r) => r !== id),
            revealedFromHidden: s.revealedFromHidden.filter((r) => r !== id),
          }
        : {}),
    }));
  },

  hideSelected: () => {
    const { selectedNodeIds, edges, graphVersion } = get();
    if (selectedNodeIds.length === 0) return;
    // ponytail: getDescendants edges-filter scan is fine here (small edge list).
    const toHide = new Set<string>();
    for (const id of selectedNodeIds) {
      toHide.add(id);
      for (const d of getDescendants(id, edges)) toHide.add(d);
    }
    const before = captureViewState(get());
    const after = { ...before, hiddenIds: [...before.hiddenIds, ...toHide] as string[] };
    get().pushOp(viewStateOp(before, after));
    set((s) => ({
      hiddenIds: [...s.hiddenIds, ...toHide],
      independentlyHiddenIds: [...new Set([...s.independentlyHiddenIds, ...selectedNodeIds])],
      autoHiddenIds: s.autoHiddenIds.filter((h) => !toHide.has(h)),
      // See toggleHidden: a hand hide ends the auto-hide exemption.
      revealedRootIds: s.revealedRootIds.filter((r) => !toHide.has(r)),
      revealedFromHidden: s.revealedFromHidden.filter((r) => !toHide.has(r)),
      selectedNodeIds: [],
      graphVersion: graphVersion + 1,
    }));
  },

  showAll: () => {
    const s = get();
    const before = captureViewState(s);
    // Reveal All opens EVERY collapsed group in the target view (T-167): a
    // pill hides cards, and "reveal everything" means them, even when the
    // hide sets are already empty because the cards hide by derivation (the
    // per-view collapse, T-164). Other panes keep their own collapse.
    const leaf = revealLeafId(s);
    const collapsed = leaf ? s.viewSettings[leaf]?.collapsedGroupIds : undefined;
    const opensGroups = Boolean(leaf && collapsed?.length);
    // Reveal All also drops the filters the target VIEW applied itself (T-355),
    // otherwise the pane keeps hiding by its own layers with nothing to clear.
    const viewFilters = leaf ? s.viewSettings[leaf] : undefined;
    const clearsViewFilters = Boolean(
      leaf && viewFilters &&
      (viewFilters.categoryFilter !== undefined ||
        viewFilters.tagFilter !== undefined ||
        viewFilters.maxDisplayDepth !== undefined),
    );
    if (before.hiddenIds.length === 0 && before.categoryFilter.length === 0 && !opensGroups && !clearsViewFilters) return;
    if (before.hiddenIds.length > 0 || before.categoryFilter.length > 0) {
      const after = { ...before, hiddenIds: [], categoryFilter: [] as FileCategory[], categoryHiddenIds: [] };
      get().pushOp(viewStateOp(before, after));
    }
    set((st) => ({
      hiddenIds: [],
      independentlyHiddenIds: [],
      autoHiddenIds: [],
      revealedRootIds: [],
      categoryFilter: [],
      categoryHiddenIds: [],
      graphVersion: st.graphVersion + 1,
      ...(opensGroups || clearsViewFilters
        ? {
            viewSettings: (() => {
              const base = clearsViewFilters
                ? {
                    ...st.viewSettings,
                    [leaf!]: {
                      ...st.viewSettings[leaf!],
                      categoryFilter: undefined,
                      tagFilter: undefined,
                      maxDisplayDepth: undefined,
                    },
                  }
                : st.viewSettings;
              return opensGroups ? withGroupReveal(base, { leafId: leaf!, collapsedGroupIds: [], park: [] }) : base;
            })(),
          }
        : {}),
    }));
    if (opensGroups) get()._persistLayout();
  },

  setShowFiles: (show) => {
    const { nodes, edges, graphVersion, categoryFilter, maxDisplayDepth, autoHideThreshold, revealedRootIds, autoHiddenIds } = get();
    const before = captureViewState(get());
    const fileIds = nodes.filter((n) => n.data.type === "file").map((n) => n.id);
    if (show) {
      const revealIds = collectRevealableFileIds(nodes, edges, before.hiddenIds, categoryFilter);
      const revealedHidden = before.hiddenIds.filter((id) => id);
      const { hiddenIds: nextHidden, autoHiddenIds: nextAuto } = applyRevealLimits({
        nodes,
        edges,
        revealedHidden,
        autoHiddenIds,
        revealedRootIds,
        autoHideThreshold,
        maxDisplayDepth,
        independentlyHiddenIds: get().independentlyHiddenIds,
        revealIds,
        order: orderFromStore(get()),
      });
      const after = { ...before, showFiles: true, hiddenIds: nextHidden, autoHiddenIds: nextAuto };
      if (JSON.stringify(after) !== JSON.stringify(before)) get().pushOp(viewStateOp(before, after));
      set(() => ({ showFiles: true, hiddenIds: nextHidden, autoHiddenIds: nextAuto, graphVersion: graphVersion + 1 }));
    } else {
      const after = { ...before, showFiles: false, hiddenIds: [...new Set([...before.hiddenIds, ...fileIds])] };
      if (JSON.stringify(after) !== JSON.stringify(before)) get().pushOp(viewStateOp(before, after));
      set((s) => ({ showFiles: false, hiddenIds: [...new Set([...s.hiddenIds, ...fileIds])], graphVersion: graphVersion + 1 }));
    }
  },
});
