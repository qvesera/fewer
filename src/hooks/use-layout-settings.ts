/**
 * Per-view layout settings, resolved leaf-over-global (T-365).
 *
 * Two surfaces edit the same five values: the sidebar Layout controls and the
 * command palette's setting strip. Keeping the leaf-over-global rule here means
 * they cannot drift: with a pane active the write goes to that pane's
 * ViewSettings (and the pane re-flows), with none it goes to the workspace
 * default.
 */
"use client";

import { useCallback, useMemo } from "react";
import { useGraphStore } from "@/store/graphStore";
import { useActiveLeaf } from "@/hooks/use-active-leaf";
import type { SortDir, SortKey } from "@/lib/fewer/sorting";
import type { EdgeStyle, LayoutDirection } from "@/lib/fewer/types";
import type { ViewSettings } from "@/lib/fewer/viewState";

export interface LayoutSettingValues {
  direction: LayoutDirection;
  /** How connections are drawn (T-411: folded into Layout from its own section). */
  edgeStyle: EdgeStyle;
  sortKey: SortKey;
  sortDir: SortDir;
  shynessScale: number;
  maxDisplayDepth: number;
}

export interface LayoutSettingActions {
  setDirection(direction: LayoutDirection): void;
  setEdgeStyle(style: EdgeStyle): void;
  setSortKey(key: SortKey): void;
  setSortDir(dir: SortDir): void;
  setShynessScale(scale: number): void;
  setMaxDisplayDepth(depth: number): void;
}

export function useLayoutSettings(): { values: LayoutSettingValues; actions: LayoutSettingActions } {
  const activeLeaf = useActiveLeaf();
  const updateViewSettings = useGraphStore((s) => s.updateViewSettings);
  const organize = useGraphStore((s) => s.organize);
  const setSortKeyGlobal = useGraphStore((s) => s.setSortKey);
  const setSortDirGlobal = useGraphStore((s) => s.setSortDir);
  const setShynessScaleGlobal = useGraphStore((s) => s.setShynessScale);
  const setMaxDisplayDepthStore = useGraphStore((s) => s.setMaxDisplayDepth);
  const directionGlobal = useGraphStore((s) => s.direction);
  const edgeStyleGlobal = useGraphStore((s) => s.edgeStyle);
  const sortKeyGlobal = useGraphStore((s) => s.sortKey);
  const sortDirGlobal = useGraphStore((s) => s.sortDir);
  const shynessGlobal = useGraphStore((s) => s.shynessScale);
  const maxDisplayDepthGlobal = useGraphStore((s) => s.maxDisplayDepth);

  const leafId = activeLeaf?.leafId ?? null;
  const direction = activeLeaf?.resolved.direction ?? directionGlobal;
  const edgeStyle = activeLeaf?.resolved.edgeStyle ?? edgeStyleGlobal;
  const sortKey = activeLeaf?.resolved.sortKey ?? sortKeyGlobal;
  const sortDir = activeLeaf?.resolved.sortDir ?? sortDirGlobal;
  const shynessScale = activeLeaf?.resolved.shynessScale ?? shynessGlobal;
  const maxDisplayDepth = activeLeaf?.resolved.maxDisplayDepth ?? maxDisplayDepthGlobal;

  // A view that sorts or spaces differently re-derives its own layout, and its
  // hand-placed cards are dropped with organize(leaf): they were spaced for the
  // old order/intensity. Only that view re-flows, never the others.
  const applyLeafLayout = useCallback((patch: Partial<ViewSettings>) => {
    if (!leafId) return false;
    updateViewSettings(leafId, patch);
    organize(leafId);
    return true;
  }, [leafId, organize, updateViewSettings]);

  const actions = useMemo<LayoutSettingActions>(() => ({
    setDirection: (next) => {
      if (leafId) updateViewSettings(leafId, { direction: next });
      else useGraphStore.getState().setDirection(next);
    },
    // Connections follow the same rule, but never re-flow: a style change only
    // repaints the edges (updateViewSettings bumps graphVersion for the sync).
    setEdgeStyle: (style) => {
      if (leafId) updateViewSettings(leafId, { edgeStyle: style });
      else useGraphStore.getState().setEdgeStyle(style);
    },
    setSortKey: (key) => {
      if (key === sortKey) return;
      if (!applyLeafLayout({ sortKey: key })) setSortKeyGlobal(key);
    },
    setSortDir: (dir) => {
      if (dir === sortDir) return;
      if (!applyLeafLayout({ sortDir: dir })) setSortDirGlobal(dir);
    },
    setShynessScale: (scale) => {
      if (scale === shynessScale) return;
      if (!applyLeafLayout({ shynessScale: scale })) setShynessScaleGlobal(scale);
    },
    setMaxDisplayDepth: (depth) => setMaxDisplayDepthStore(depth, leafId),
  }), [
    applyLeafLayout, leafId, setShynessScaleGlobal, setMaxDisplayDepthStore,
    setSortDirGlobal, setSortKeyGlobal, shynessScale, sortDir, sortKey, updateViewSettings,
  ]);

  const values = useMemo<LayoutSettingValues>(() => ({
    direction, edgeStyle, sortKey, sortDir, shynessScale, maxDisplayDepth,
  }), [direction, edgeStyle, maxDisplayDepth, shynessScale, sortDir, sortKey]);

  return { values, actions };
}
