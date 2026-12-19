/**
 * Returns the effective active leaf id (last-clicked view, or primary leaf as
 * fallback). Also provides the resolved ViewSettings for that leaf.
 */
"use client";

import { useMemo } from "react";
import { useGraphStore } from "@/store/graphStore";
import { resolveViewSettings, type ResolvedViewSettings } from "@/lib/fewer/viewState";
import { getPrimary, type PanelNode } from "@/lib/fewer/panelTree";
import { useStableHiddenIds } from "@/hooks/use-stable-hidden-ids";

export interface ActiveLeafResult {
  leafId: string;
  resolved: ResolvedViewSettings;
}

const NO_IDS: string[] = [];

export function useActiveLeaf(): ActiveLeafResult | null {
  const activeLeafId = useGraphStore((s) => s.activeLeafId);
  const panelTree = useGraphStore((s) => s.panelTree);
  const viewSettingsMap = useGraphStore((s) => s.viewSettings);
  const showFilesGlobal = useGraphStore((s) => s.showFiles);
  const edgeStyleGlobal = useGraphStore((s) => s.edgeStyle);
  const edgeAnimatedGlobal = useGraphStore((s) => s.edgeAnimated);
  const edgeAnimatedSelectedOnlyGlobal = useGraphStore((s) => s.edgeAnimatedSelectedOnly);
  const edgeStrokeStyleGlobal = useGraphStore((s) => s.edgeStrokeStyle);
  const edgeWidthGlobal = useGraphStore((s) => s.edgeWidth);
  const directionGlobal = useGraphStore((s) => s.direction);
  const sortKeyGlobal = useGraphStore((s) => s.sortKey);
  const sortDirGlobal = useGraphStore((s) => s.sortDir);
  const shynessScaleGlobal = useGraphStore((s) => s.shynessScale);
  const categoryFilterGlobal = useGraphStore((s) => s.categoryFilter);
  const tagFilterGlobal = useGraphStore((s) => s.tagFilter);
  const maxDisplayDepthGlobal = useGraphStore((s) => s.maxDisplayDepth);
  const independentlyHiddenIds = useGraphStore((s) => s.independentlyHiddenIds);
  const autoHiddenIds = useGraphStore((s) => s.autoHiddenIds);
  const searchHiddenIds = useGraphStore((s) => s.searchHiddenIds);
  const edges = useGraphStore((s) => s.edges);
  const hiddenIds = useGraphStore((s) => s.hiddenIds);
  const nodes = useGraphStore((s) => s.nodes);
  // Collapsed groups (T-164): the effective hidden list derives a group's
  // members from this view's collapsed set, so the resolver needs the list.
  const groups = useGraphStore((s) => s.groups);

  // Its own memo: this id list feeds the hide-layer union, and a fresh array
  // here would defeat the hidden-set identity the consumers rely on.
  const fileIds = useMemo(
    () => nodes.filter((n) => n.data.type === "file").map((n) => n.id),
    [nodes],
  );
  const leafId = activeLeafId ?? getPrimary(panelTree)?.area.id ?? null;

  const resolved = useMemo(() => {
    if (!leafId) return null;
    return resolveViewSettings(viewSettingsMap, leafId, {
      showFiles: showFilesGlobal,
      minimapHidden: false,
      edgeStyle: edgeStyleGlobal,
      edgeAnimated: edgeAnimatedGlobal,
      edgeAnimatedSelectedOnly: edgeAnimatedSelectedOnlyGlobal,
      edgeStrokeStyle: edgeStrokeStyleGlobal,
      edgeWidth: edgeWidthGlobal,
      direction: directionGlobal,
      hiddenIds,
      collapsedFolderIds: [],
      sortKey: sortKeyGlobal,
      sortDir: sortDirGlobal,
      shynessScale: shynessScaleGlobal,
      categoryFilter: categoryFilterGlobal,
      tagFilter: tagFilterGlobal,
      maxDisplayDepth: maxDisplayDepthGlobal,
    }, hiddenIds, fileIds, groups, {
      nodes, edges,
      independentlyHiddenIds, autoHiddenIds, searchHiddenIds,
    });
  }, [
    leafId, viewSettingsMap,
    showFilesGlobal, edgeStyleGlobal, edgeAnimatedGlobal,
    edgeAnimatedSelectedOnlyGlobal, edgeStrokeStyleGlobal, edgeWidthGlobal,
    directionGlobal, hiddenIds, fileIds, groups,
    sortKeyGlobal, sortDirGlobal, shynessScaleGlobal,
    categoryFilterGlobal, tagFilterGlobal, maxDisplayDepthGlobal,
    independentlyHiddenIds, autoHiddenIds, searchHiddenIds, edges,
  ]);

  // Content-stable, so consumers (the Hidden Cards panel) don't rebuild their
  // whole hidden tree when an unrelated store write, a drag's per-frame view
  // positions: replaces the resolved object.
  const stableHiddenIds = useStableHiddenIds(resolved?.hiddenIds ?? NO_IDS);

  return useMemo(() => {
    if (!leafId || !resolved) return null;
    if (stableHiddenIds === resolved.hiddenIds) return { leafId, resolved };
    return { leafId, resolved: { ...resolved, hiddenIds: stableHiddenIds } };
  }, [leafId, resolved, stableHiddenIds]);
}