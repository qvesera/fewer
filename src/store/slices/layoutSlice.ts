"use client";

import type { StateCreator } from "zustand";
import type { GraphState } from "./types";
import type { LayoutDirection, EdgeStyle, EdgeStrokeStyle, FewerEdge } from "@/lib/fewer/types";
import { edgeDashPattern, edgeTypeFromStyle } from "@/lib/fewer/types";
import type { SortKey, SortDir } from "@/lib/fewer/sorting";
import { DEFAULT_SORT_KEY, DEFAULT_SORT_DIR } from "@/lib/fewer/sorting";
import { normalizeUiScale, type UiScale } from "@/lib/fewer/settingsModel";
import { applyDiskUsage } from "@/lib/fewer/diskUsage";
import { A11Y_DEFAULTS, applyA11yToDom, normalizeA11y, type A11ySettings } from "@/lib/fewer/a11ySettings";

export type LayoutSliceCreator = StateCreator<
  GraphState,
  [],
  [],
  {
    direction: LayoutDirection;
    edgeStyle: EdgeStyle;
    edgeAnimated: boolean;
    /**
     * Animate only the ancestor-path edges of selected nodes. Standalone: it
     * implies animation is on for the selection path, whether or not
     * `edgeAnimated` is set. When both are on, this controls the selected
     * path; `edgeAnimated` drives the non-selected edges.
     */
    edgeAnimatedSelectedOnly: boolean;
    edgeStrokeStyle: EdgeStrokeStyle;
    /** Dash pattern for the animated selected-path edges only (dashed | dotted), owned by Settings. */
    edgeAnimatedStrokeStyle: EdgeStrokeStyle;
    edgeWidth: number;
    cornerRadius: number;
    nodeWidth: number;
    nodeHeight: number;
    /** Crown-shyness intensity: 0 = flat gaps, 1 = default, max 3. Read by
     *  relayout, so a change applies the next time Organize runs. */
    shynessScale: number;
    /** Interface scale multiplier: `null` = Auto, where the viewport media
     *  queries in globals.css decide (see settingsModel.UiScale). */
    uiScale: UiScale;
    /** Accessibility preferences (T-215): flags for the html classes in
     *  globals.css plus the two tag-painting flags. */
    a11y: A11ySettings;
    /** Sibling sort key read by relayout. */
    sortKey: SortKey;
    /** Sibling sort direction read by relayout. */
    sortDir: SortDir;
    /**
     * Whether show/hide and folder-collapse actions re-run the layout.
     * On (default) those actions re-flow the tree so a hidden branch closes
     * its gap; off, they only change what is visible and the arrangement the
     * user (or Organize) last set stays put. Explicit re-flows, the Organize
     * action, and Sort, which is itself a request to re-order, are never
     * gated, so a control the user clicked always takes effect.
     */
    autoRelayout: boolean;

    setDirection: (d: LayoutDirection) => void;
    setEdgeStyle: (s: EdgeStyle) => void;
    setEdgeAnimated: (v: boolean) => void;
    setEdgeAnimatedSelectedOnly: (v: boolean) => void;
    setEdgeStrokeStyle: (s: EdgeStrokeStyle) => void;
    setEdgeAnimatedStrokeStyle: (s: EdgeStrokeStyle) => void;
    setEdgeWidth: (w: number) => void;
    setCornerRadius: (r: number) => void;
    setNodeDimensions: (w: number, h: number) => void;
    setShynessScale: (scale: number) => void;
    setUiScale: (s: UiScale) => void;
    setA11y: (patch: Partial<A11ySettings>) => void;
    setSortKey: (key: SortKey) => void;
    setSortDir: (dir: SortDir) => void;
    setAutoRelayout: (v: boolean) => void;
    /** Disk-usage overlay (T-291): folder cards sized by their subtree bytes. */
    diskUsageSizing: boolean;
    setDiskUsageSizing: (on: boolean) => void;
  }
>;

/**
 * Responsive default layout direction: LR on screens smaller than 1.5k
 * (2560×1440) so the wide LR layout better fits the available horizontal
 * space, TB otherwise. Returns TB when there is no window (SSR/build).
 * The store initializes to the isomorphic "TB" to avoid an SSR/client
 * hydration mismatch; the Sidebar applies this responsive default once on
 * the client (see Sidebar). Saved graphs / the sidebar control can override.
 */
export function defaultDirection(): LayoutDirection {
  if (typeof window !== "undefined") {
    const { width, height } = window.screen;
    if (width > 0 && height > 0 && (width < 2560 || height < 1440)) return "LR";
  }
  return "TB";
}

/**
 * Write (or clear) the scale on `<html>`. Auto clears it so the viewport media
 * queries in globals.css take over again: an inline value would beat them.
 * Shared by the store setter and the settings-sync path (the store alone can't
 * re-apply a value loaded from another tab or the cloud).
 */
export function applyUiScaleToDom(scale: UiScale): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (scale === null) root.style.removeProperty("--ui-scale");
  else root.style.setProperty("--ui-scale", String(scale));
}

/**
 * Monotonic edge-id sequence for setDirection: ids are rewritten so React
 * Flow fully remounts edge components with the new handle orientation. A
 * counter keeps ids unique and deterministic, the previous
 * Date.now()+Math.random scheme could collide within one millisecond and
 * made the ids unassertable in tests. All edges are remapped in one write,
 * so no stale id can survive alongside a fresh one.
 */
let edgeIdSeq = 0;
const nextEdgeId = (source: string, target: string) => `e-${source}-${target}-${++edgeIdSeq}`;

/** Apply the base stroke style's dash to every edge, optionally setting the
 * animated motion flag. strokeDasharray is always written (undefined for
 * solid) so a previous pattern never survives a style switch. */
function withDashAndMotion(edges: FewerEdge[], strokeStyle: EdgeStrokeStyle, animated?: boolean): FewerEdge[] {
  return edges.map((e) => {
    const next: FewerEdge = { ...e, style: { ...e.style, strokeDasharray: edgeDashPattern(strokeStyle) } };
    if (animated !== undefined) next.animated = animated;
    return next;
  });
}

export const createLayoutSlice: LayoutSliceCreator = (set, get) => ({
  // Isomorphic default: the responsive LR default is applied client-side in
  // the Sidebar so SSR and hydration render the same initial state.
  direction: "TB",
  edgeStyle: "angled",
  edgeAnimated: false,
  edgeAnimatedSelectedOnly: false,
  edgeStrokeStyle: "solid",
  edgeAnimatedStrokeStyle: "dashed",
  edgeWidth: 2,
  cornerRadius: 8,
  nodeWidth: 240,
  nodeHeight: 200,
  shynessScale: 1,
  uiScale: null,
  a11y: A11Y_DEFAULTS,
  sortKey: DEFAULT_SORT_KEY,
  sortDir: DEFAULT_SORT_DIR,
  autoRelayout: true,
  diskUsageSizing: false,

  setDirection: (direction) => {
    // No automatic relayout: nodes keep their positions and edges re-route to
    // the new handle sides. Re-layout runs only via the Organize button/
    // shortcut. Ids regenerate in the same write so React Flow remounts the
    // edge components with the new orientation.
    set((s) => ({
      direction,
      edges: s.edges.map((e) => ({ ...e, id: nextEdgeId(e.source, e.target), type: edgeTypeFromStyle(s.edgeStyle) })),
    }));
    // The user just changed orientation: every mounted canvas fits the whole
    // graph so the new edge routing is visible (#286).
    get().bumpReflow();
  },

  setEdgeStyle: (style) => {
    set((s) => ({
      edgeStyle: style,
      edges: s.edges.map((e) => ({ ...e, type: edgeTypeFromStyle(style) })),
      graphVersion: s.graphVersion + 1,
    }));
  },

  setEdgeAnimated: (animated) => {
    set((s) => ({
      // Motion toggle: with "Animate Selected Edges Only" on this drives only
      // the NON-selected edges (the selected path always animates in its own
      // dialog-chosen pattern). Patterns use the base style; the canvas
      // edge-styling effect re-derives selected-path animated dashes.
      edgeAnimated: animated,
      edges: withDashAndMotion(s.edges, s.edgeStrokeStyle, animated),
      graphVersion: s.graphVersion + 1,
    }));
  },

  // Flips the flag only: per-edge animated/dash values are recomputed by the
  // canvas edge-styling effect (it knows the selection). Only the Settings
  // dialog owns this toggle.
  setEdgeAnimatedSelectedOnly: (selectedOnly) => {
    set((s) => ({ edgeAnimatedSelectedOnly: selectedOnly, graphVersion: s.graphVersion + 1 }));
  },

  setEdgeStrokeStyle: (strokeStyle) => {
    set((s) => ({
      // Applies to all edges; the canvas effect re-derives selected-path
      // animated dashes via the graphVersion bump (the dialog pattern wins for
      // highlighted edges when "Animate Selected Edges Only" is on).
      edgeStrokeStyle: strokeStyle,
      edges: withDashAndMotion(s.edges, strokeStyle),
      graphVersion: s.graphVersion + 1,
    }));
  },

  // Dash pattern for the animated SELECTED-path edges only (dashed | dotted),
  // owned solely by the Settings dialog. The canvas edge-styling effect applies
  // it to the highlighted edges; the graphVersion bump re-runs that effect.
  setEdgeAnimatedStrokeStyle: (strokeStyle) => {
    set((s) => ({ edgeAnimatedStrokeStyle: strokeStyle, graphVersion: s.graphVersion + 1 }));
  },

  setEdgeWidth: (width) => {
    const clamped = Math.max(0.5, Math.min(6, width));
    set((s) => ({
      edgeWidth: clamped,
      edges: s.edges.map((e) => ({ ...e, style: { ...e.style, strokeWidth: clamped } })),
      graphVersion: s.graphVersion + 1,
    }));
  },

  setCornerRadius: (radius) => {
    const clamped = Math.max(0, Math.min(20, radius));
    set((s) => ({
      cornerRadius: clamped,
      edges: s.edges.map((e) => ({ ...e, pathOptions: { borderRadius: clamped } })),
      graphVersion: s.graphVersion + 1,
    }));
  },

  setNodeDimensions: (w, h) => {
    const newW = Math.max(120, w);
    const newH = Math.max(40, h);
    set((s) => {
      const restyled = s.nodes.map((n) => ({
        ...n,
        style: { ...n.style, width: newW, height: n.data.type === "folder" ? newH : undefined, minHeight: undefined },
        measured: undefined,
      }));
      return {
        nodeWidth: newW,
        nodeHeight: newH,
        // The disk-usage overlay owns folder footprints (T-291): restamp at the
        // new base size instead of flattening every card back to it.
        nodes: s.diskUsageSizing
          ? applyDiskUsage(restyled, s.edges, { width: newW, height: newH, on: true })
          : restyled,
        graphVersion: s.graphVersion + 1,
      };
    });
  },

  setShynessScale: (scale) => {
    const clamped = Math.max(0, Math.min(3, scale));
    if (clamped === get().shynessScale) return;
    // Crown Shyness is layout policy, like sortKey/sortDir below: apply it now
    // rather than waiting for the next Organize, or the slider reads as inert.
    // Relayout alone is not enough for a dock pane, whose per-view positions
    // would keep winning over the engine's output, so go through organize, it
    // drops those stale positions (spaced for the old intensity) and re-derives.
    set({ shynessScale: clamped });
    get().organize(get().activeLeafId);
  },

  setUiScale: (scale) => {
    const next = normalizeUiScale(scale);
    if (next === get().uiScale) return;
    set({ uiScale: next });
    applyUiScaleToDom(next);
  },

  setA11y: (patch) => {
    const next = normalizeA11y({ ...get().a11y, ...patch });
    if (JSON.stringify(next) === JSON.stringify(get().a11y)) return;
    set({ a11y: next });
    applyA11yToDom(next);
  },

  setSortKey: (key) => {
    if (key === get().sortKey) return;
    set({ sortKey: key });
    // The auto-hide cap keeps the first N children in the CURRENT sort order,
    // so a new sort must re-pick them before the layout re-flows with them.
    get().autoHideLargeFolders();
    get().relayout();
  },

  setSortDir: (dir) => {
    if (dir === get().sortDir) return;
    set({ sortDir: dir });
    // Not gated by autoRelayout: Sort is itself a request to re-order, so it
    // must take effect even when the implicit re-flows are switched off.
    get().autoHideLargeFolders();
    get().relayout();
  },

  setAutoRelayout: (v) => set({ autoRelayout: v }),

  /**
   * Disk-usage overlay (T-291). Stamps every folder card's footprint from its
   * subtree bytes, or restores the configured footprint when turned off.
   * Re-flows through organize, the same door setShynessScale takes, because
   * the new footprints invalidate a view's hand-placed cards.
   *
   * The flag itself is always stored, even on a graph with no file sizes (a
   * script/JSON import, or the empty graph a synced setting lands on before
   * the file loads): `applyDiskUsage` leaves such a graph untouched, and the
   * UI is what disables the switch. Refusing here would drop the preference.
   */
  setDiskUsageSizing: (on) => {
    const s = get();
    if (on === s.diskUsageSizing) return;
    const nodes = applyDiskUsage(s.nodes, s.edges, {
      width: s.nodeWidth,
      height: s.nodeHeight,
      on,
    });
    set({ diskUsageSizing: on, nodes, graphVersion: s.graphVersion + 1 });
    if (s.nodes.length > 0) s.organize(s.activeLeafId);
  },
});