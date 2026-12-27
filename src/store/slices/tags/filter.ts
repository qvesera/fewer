/**
 * Tag filter methods: setTagFilter, toggleTagFilter, clearTagFilter.
 */
import type { GraphState } from "../types";
import { captureViewState, leafViewStateOp, viewStateOp } from "../historySlice";
import { filterWriteTarget } from "@/lib/fewer/panelTree";
import { clearViewTagFilters, tagFilterHiddenNodeIds, mergeTagHiddenLayers } from "./shared";

export function buildFilterMethods(
  set: (partial: Partial<GraphState>) => void,
  get: () => GraphState,
) {
  return {
    setTagFilter: (ids: string[]) => {
      // A pane can filter by tag on its own (T-355): the view keeps the layer and
      // the resolver replaces the global one with it, so this writes the view and
      // never the store's hiddenIds.
      const leafId = filterWriteTarget(get(), "tagFilter");
      if (leafId) {
        get().pushOp(
          leafViewStateOp(
            leafId,
            { tagFilter: get().viewSettings[leafId]?.tagFilter },
            { tagFilter: ids },
          ),
          leafId,
        );
        get().updateViewSettings(leafId, { tagFilter: ids });
        return;
      }
      const {
        nodes,
        hiddenIds,
        tagFilterHiddenIds,
        independentlyHiddenIds,
        autoHiddenIds,
        categoryHiddenIds,
        searchHiddenIds,
      } = get();
      const nextTagHidden = tagFilterHiddenNodeIds(nodes, get().edges, ids);
      const finalHidden = mergeTagHiddenLayers(
        hiddenIds,
        tagFilterHiddenIds,
        [...independentlyHiddenIds, ...autoHiddenIds, ...categoryHiddenIds, ...searchHiddenIds],
        nextTagHidden,
      );
      const before = captureViewState(get());
      const after = {
        ...before,
        hiddenIds: finalHidden,
        tagFilter: ids,
        tagFilterHiddenIds: nextTagHidden,
      };
      const filterChanged = (before.tagFilter ?? []).join(",") !== ids.join(",");
      if (JSON.stringify(after.hiddenIds) !== JSON.stringify(before.hiddenIds) || filterChanged) {
        get().pushOp(viewStateOp(before, after));
      }
      set({
        tagFilter: ids,
        tagFilterHiddenIds: nextTagHidden,
        hiddenIds: finalHidden,
        graphVersion: get().graphVersion + 1,
      });
    },

    toggleTagFilter: (id: string) => {
      // Toggle against what the pane shows right now (its own override, else the
      // store's layer): an active pane keeps its tag filter in viewSettings.
      const state = get();
      const target = filterWriteTarget(state, "tagFilter");
      const cur = target
        ? state.viewSettings[target]?.tagFilter ?? state.tagFilter
        : state.tagFilter;
      const next = cur.includes(id) ? cur.filter((t) => t !== id) : [...cur, id];
      state.setTagFilter(next);
    },

    clearTagFilter: () => {
      get().setTagFilter([]);
    },

    /**
     * Drop the tag filter without recording an undo op, used when the tier
     * downgrades (Pro → free/guest) so a non-Pro user can't Ctrl+Z back to
     * a hidden state with no chip to clear it.
     */
    dropTagFilter: () => {
      const {
        nodes,
        hiddenIds,
        tagFilterHiddenIds,
        independentlyHiddenIds,
        autoHiddenIds,
        categoryHiddenIds,
        searchHiddenIds,
      } = get();
      const nextTagHidden = tagFilterHiddenNodeIds(nodes, get().edges, []);
      const finalHidden = mergeTagHiddenLayers(
        hiddenIds,
        tagFilterHiddenIds,
        [...independentlyHiddenIds, ...autoHiddenIds, ...categoryHiddenIds, ...searchHiddenIds],
        nextTagHidden,
      );
      set({
        tagFilter: [],
        tagFilterHiddenIds: nextTagHidden,
        hiddenIds: finalHidden,
        // Per-pane tag filters (T-355) follow: a non-Pro account must not keep
        // filtering by a tag it can no longer clear from any UI.
        viewSettings: clearViewTagFilters(get().viewSettings),
        graphVersion: get().graphVersion + 1,
      });
      // ponytail: no pushOp: this is a gate-driven reset, not user intent.
    },
  };
}
