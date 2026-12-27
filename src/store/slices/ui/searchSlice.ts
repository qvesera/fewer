"use client";
import { StateCreator } from "zustand";
import type { GraphState } from "../types";
import type { FileCategory } from "@/lib/fewer/types";
import { categoryHiddenNodeIds } from "@/lib/fewer/categorize";
import { SEARCH_HISTORY_KEY, withSearchEntry } from "@/lib/fewer/searchHistory";
import { searchHiddenNodeIds } from "@/lib/fewer/searchModel";
import { captureViewState, leafViewStateOp, viewStateOp } from "../historySlice";
import { filterWriteTarget } from "@/lib/fewer/panelTree";
// The layer merge is generic (one layer's ids in, the rest untouched), the tag
// filter named it first; the search filter is a second caller.
import { mergeTagHiddenLayers } from "../tags/shared";

export type SearchSliceCreator = StateCreator<
  GraphState,
  [],
  [],
  {
    searchQuery: string;
    searchHistory: string[];
    /** When on, non-matching files are HIDDEN instead of dimmed. */
    searchFilter: boolean;
    /** Ids the search filter has added to hiddenIds. */
    searchHiddenIds: string[];
    /** Active file-type filters (OR semantics; empty = no filter). */
    categoryFilter: FileCategory[];
    /** Ids that the active category filter has added to hiddenIds. */
    categoryHiddenIds: string[];

    setSearchQuery: (q: string) => void;
    commitSearch: (q: string) => void;
    clearSearchHistory: () => void;
    setSearchFilter: (on: boolean) => void;
    toggleSearchFilter: () => void;
    setCategoryFilter: (cats: FileCategory[]) => void;
    toggleCategoryFilter: (cat: FileCategory) => void;
    clearCategoryFilter: () => void;
  }
>;

export const createSearchSlice: SearchSliceCreator = (set, get) => ({
  searchQuery: "",
  searchHistory: [] as string[],
  searchFilter: false,
  searchHiddenIds: [],
  categoryFilter: [],
  categoryHiddenIds: [],

  setSearchQuery: (query) => {
    set({ searchQuery: query });
    get().applySearch();
    // The filter layer derives from the query, so it has to follow every
    // keystroke, and go away entirely once there is nothing to filter by.
    if (get().searchFilter) get().setSearchFilter(query.trim() !== "");
  },
  commitSearch: (q) => {
    const next = withSearchEntry(get().searchHistory, q);
    set({ searchHistory: next });
    if (typeof window === "undefined") return;
    try { sessionStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  },
  /**
   * Toggle "filter" mode for the search box: matching files stay on the canvas,
   * everything else is hidden instead of merely dimmed. The layer is rebuilt
   * from the current query and released on the way out, and it records no undo
   * op: a transient view filter, not an edit (a per-keystroke history entry
   * would swamp the stack).
   */
  setSearchFilter: (on) => {
    const {
      nodes,
      hiddenIds,
      searchHiddenIds,
      searchQuery,
      independentlyHiddenIds,
      autoHiddenIds,
      categoryHiddenIds,
      tagFilterHiddenIds,
    } = get();
    const active = on && searchQuery.trim() !== "";
    const nextHidden = active ? searchHiddenNodeIds(nodes, searchQuery) : [];
    const finalHidden = mergeTagHiddenLayers(hiddenIds, searchHiddenIds, [
      ...independentlyHiddenIds,
      ...autoHiddenIds,
      ...categoryHiddenIds,
      ...tagFilterHiddenIds,
    ], nextHidden);
    set({
      searchFilter: active,
      searchHiddenIds: nextHidden,
      hiddenIds: finalHidden,
      graphVersion: get().graphVersion + 1,
    });
  },
  toggleSearchFilter: () => get().setSearchFilter(!get().searchFilter),
  clearSearchHistory: () => {
    set({ searchHistory: [] });
    if (typeof window === "undefined") return;
    try { sessionStorage.removeItem(SEARCH_HISTORY_KEY); } catch { /* ignore */ }
  },
  setCategoryFilter: (cats) => {
    // A pane can filter by category on its own (T-355): the view keeps the layer
    // and the resolver replaces the global one with it, so this writes the view
    // and never the store's hiddenIds.
    const leafId = filterWriteTarget(get(), "categoryFilter");
    if (leafId) {
      get().pushOp(
        leafViewStateOp(
          leafId,
          { categoryFilter: get().viewSettings[leafId]?.categoryFilter },
          { categoryFilter: cats },
        ),
        leafId,
      );
      get().updateViewSettings(leafId, { categoryFilter: cats });
      return;
    }
    const {
      nodes,
      hiddenIds,
      categoryHiddenIds,
      searchHiddenIds,
      independentlyHiddenIds,
      autoHiddenIds,
      tagFilterHiddenIds,
    } = get();
    const nextCatHidden = categoryHiddenNodeIds(nodes, cats);
    const prevCatSet = new Set(categoryHiddenIds);
    // Drop the ids the previous category filter hid, then add the ids this one
    // hides. A node can be hidden by more than one layer, so an id the category
    // filter added is only dropped when no other layer still owns it, manual
    // hides (Hidden panel), auto-hide, the tag filter and the search filter all
    // survive a category-filter change.
    const otherLayers = new Set([
      ...independentlyHiddenIds,
      ...autoHiddenIds,
      ...tagFilterHiddenIds,
      ...searchHiddenIds,
    ]);
    const baseHidden = hiddenIds.filter((id) => !prevCatSet.has(id) || otherLayers.has(id));
    const finalHidden = [...new Set([...baseHidden, ...nextCatHidden])];
    const before = captureViewState(get());
    const after = { ...before, hiddenIds: finalHidden, categoryFilter: cats, categoryHiddenIds: nextCatHidden };
    if (JSON.stringify(after.hiddenIds) !== JSON.stringify(before.hiddenIds) || after.categoryFilter.length !== before.categoryFilter.length) {
      get().pushOp(viewStateOp(before, after));
    }
    set({ categoryFilter: cats, categoryHiddenIds: nextCatHidden, hiddenIds: finalHidden, graphVersion: get().graphVersion + 1 });
  },
  toggleCategoryFilter: (cat) => {
    // Toggle against what the pane shows right now (its own override, else the
    // store's layer), not the store's value: an active pane keeps its filter in
    // viewSettings, so reading the store here could never turn a chip off.
    const state = get();
    const target = filterWriteTarget(state, "categoryFilter");
    const cur = target
      ? state.viewSettings[target]?.categoryFilter ?? state.categoryFilter
      : state.categoryFilter;
    const next = cur.includes(cat) ? cur.filter((c) => c !== cat) : [...cur, cat];
    state.setCategoryFilter(next);
  },
  clearCategoryFilter: () => { get().setCategoryFilter([]); },
});
