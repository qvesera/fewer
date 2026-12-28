"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, startTransition } from "react";
import {
  ReactFlow,
  Background,
  BackgroundVariant,
  PanOnScrollMode,
  useReactFlow,
  useNodesState,
  useEdgesState,
  useUpdateNodeInternals,
  useStore,
  ReactFlowProvider,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import { BreadcrumbBar, CommandPalette, CustomNode, KeyboardShortcuts } from ".";
import { GroupFrames } from "./GroupFrames";
import { GroupPillNode } from "./GroupPillNode";
import { groupBatchActions } from "@/lib/fewer/menuSections";
import { selectByTag } from "@/lib/fewer/batchSelect";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuLabel,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
} from "@/components/ui/dropdown-menu";
import { edgeTypeFor } from "@/lib/fewer/edgeHighlight";
import { cn } from "@/lib/utils";
import { FolderOpen, Sparkles, EyeOff } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import type { EdgeStrokeStyle, FewerNode } from "@/lib/fewer/types";
import { useGraphStore } from "@/store/graphStore";
import { useGraphData, useLayoutConfig, useThemeConfig, useUiState, useViewState, useStoreActions } from "@/store/hooks";

// Hooks (Phase C extraction: each is a cohesive, single-concern unit).
import { useCanvasResize } from "@/hooks/use-canvas-resize";
import { useCanvasThemeColors, type CanvasThemeColors } from "@/hooks/use-canvas-theme-colors";
import { useCanvasVisibleGraph } from "@/hooks/use-canvas-visible-graph";
import { useCanvasGraphSync } from "@/hooks/use-canvas-graph-sync";
import { useCanvasDashClock } from "@/hooks/use-canvas-dash-clock";
import { useCanvasDirectionRemeasure } from "@/hooks/use-canvas-direction-remeasure";
import { useCanvasInitialFit } from "@/hooks/use-canvas-initial-fit";
import { withCollapsedPillGeometry, applyViewPositions, deriveViewLayout, resolveUnpinnedOverlaps, stampSelection } from "@/lib/fewer/viewState";
import { LOD_FOLDER_COLLAPSE_ZOOM } from "@/lib/fewer/lodCollapse";
import { seedRfInternals } from "@/lib/fewer/rfInternals";
import { GraphMinimap } from "@/components/fewer/GraphMinimap";
import { collapsedGroupMembers } from "@/lib/fewer/groups";
import {
  collapsedGroupBlocks,
  groupPillNodeId,
  injectGroupPillNodes,
  pillRectsFromNodes,
  pillsForViewEdges,
  viewMemberNodes,
} from "@/lib/fewer/groupLayout";
import { makeTagLabelLookup } from "@/lib/fewer/tags";
import { useCanvasZoomToNode } from "@/hooks/use-canvas-zoom-to-node";
import { useCanvasMinimap } from "@/hooks/use-canvas-minimap";
import { useDarkBackground } from "@/hooks/use-dark-background";
import { useCanvasNodeDrag } from "@/hooks/use-canvas-node-drag";
import { useCanvasNodeChangeHandler } from "@/hooks/use-canvas-node-change-handler";
import { useCanvasBoxSelect } from "@/hooks/use-canvas-box-select";
import { useCanvasDrop } from "@/hooks/use-canvas-drop";
import { can } from "@/lib/fewer/tiers";
import { useCanvasCtrlWheelPan } from "@/hooks/use-canvas-ctrl-wheel-pan";
import { useCanvasEdges } from "@/hooks/use-canvas-edges";
import { useCanvasConnect } from "@/hooks/use-canvas-connect";
import { useCanvasSelection } from "@/hooks/use-canvas-selection";
import { resolveViewSettings } from "@/lib/fewer/viewState";
import type { ResolvedViewSettings } from "@/lib/fewer/viewState";
import { selectionForLeaf } from "@/lib/fewer/canvasSelection";
import { markLoop } from "@/lib/fewer/loopProbe";

import { GraphViewProvider } from "@/hooks/use-graph-view-context";
import { CanvasOverlays } from "./CanvasOverlays";
import { CanvasContextMenu } from "./CanvasContextMenu";
import { CanvasZoomControls } from "./CanvasZoomControls";
import { useCanvasDelete } from "@/hooks/use-canvas-delete";
import { useCanvasInteractionHandlers } from "@/hooks/use-canvas-interaction-handlers";
import { useCanvasDragRecording } from "@/hooks/use-canvas-drag-recording";
import { useCanvasCollapsedInternals } from "@/hooks/use-canvas-collapsed-internals";
import { useCanvasHiddenChip } from "@/hooks/use-canvas-hidden-chip";
import { useStableHiddenIds } from "@/hooks/use-stable-hidden-ids";

const nodeTypes = { folder: CustomNode, file: CustomNode, groupPill: GroupPillNode };
const PERF_NODE_LIMIT = 300;
// React Flow's `StoreUpdater` compares tracked props BY IDENTITY and writes its
// store for every field that differs (and re-renders everything reading it), so
// these must not be built inline: a fresh object each render wrote the RF store
// from an effect on every render of the canvas: a commit-phase write per render
// on the very path that chains into "Maximum update depth exceeded" (#281).
const FIT_VIEW_OPTIONS = { padding: 0.2, maxZoom: 1.0, minZoom: 0.35 };
const PRO_OPTIONS = { hideAttribution: true };

interface CanvasMenuPosition { x: number; y: number; }
interface CanvasEmptyActionsProps { onOpenImport: () => void; onLoadSample: () => void; primary?: boolean; leafId?: string; }
type CanvasMenu = CanvasMenuPosition & { kind: "pane" | "edge" | "selection" };
type CanvasToast = ReturnType<typeof useToast>["toast"];

/** Shared edge-animation configuration assembled from store state. */
function useEdgeAnimationOpts(
  edgeMotionEnabled: boolean,
  edgeAnimated: boolean,
  edgeAnimatedSelectedOnly: boolean,
  edgeAnimatedStrokeStyle: EdgeStrokeStyle,
  edgeStrokeStyle: EdgeStrokeStyle,
) {
  return useMemo(
    () => ({
      animated: edgeMotionEnabled && edgeAnimated,
      selectedOnly: edgeMotionEnabled && edgeAnimatedSelectedOnly,
      animatedStrokeStyle: edgeAnimatedStrokeStyle,
      baseStrokeStyle: edgeStrokeStyle,
    }),
    [edgeMotionEnabled, edgeAnimated, edgeAnimatedSelectedOnly, edgeAnimatedStrokeStyle, edgeStrokeStyle],
  );
}

function CanvasInner({ onOpenImport, onLoadSample, primary = true, leafId }: CanvasEmptyActionsProps) {
  const { nodes: allNodes, edges: allEdges, hiddenIds } = useGraphData();
  const { direction, edgeStyle: edgeStyleGlobal, edgeAnimated: edgeAnimatedGlobal, edgeAnimatedSelectedOnly: edgeAnimatedSelectedOnlyGlobal, edgeStrokeStyle: edgeStrokeStyleGlobal, edgeAnimatedStrokeStyle, edgeWidth: edgeWidthGlobal } = useLayoutConfig();
  const { themeMode: themeModeGlobal, customTheme } = useThemeConfig();
  const { selectedNodeIds, loading, showFiles: showFilesGlobal } = useUiState();
  const { activeLeafId, viewSettings: viewSettingsMap, zoomToNode, zoomToNodeIds } = useViewState();
  const leafSelections = useGraphStore((s) => s.leafSelections);
  const selectionVersion = useGraphStore((s) => s.selectionVersion);
  const { setSelectedNodeIds, deleteNodes, recordDragMoves, recordResize, connectNodes, addStandaloneNode, setRenamingId, setCanvasSize, setNodePositionForLeaf, setZoomToNodeIds } = useStoreActions();
  const shynessScale = useGraphStore((s) => s.shynessScale);
  const sortKey = useGraphStore((s) => s.sortKey);
  const sortDir = useGraphStore((s) => s.sortDir);
  // Per-view filters (T-355): the store's own layers, so a view that overrides
  // one can REPLACE it instead of adding to it.
  const categoryFilter = useGraphStore((s) => s.categoryFilter);
  const tagFilter = useGraphStore((s) => s.tagFilter);
  const maxDisplayDepth = useGraphStore((s) => s.maxDisplayDepth);
  const independentlyHiddenIds = useGraphStore((s) => s.independentlyHiddenIds);
  const autoHiddenIds = useGraphStore((s) => s.autoHiddenIds);
  const searchHiddenIds = useGraphStore((s) => s.searchHiddenIds);
  const tags = useGraphStore((s) => s.tags);
  // Vault wikilink edges (T-417): never in `allEdges`, merged at the edge hook.
  const vaultLinks = useGraphStore((s) => s.vaultLinks ?? []);
  const tier = useGraphStore((s) => s.tier);
  const graphVersion = useGraphStore((s) => s.graphVersion);
  const seedNodePositions = useGraphStore((s) => s.seedNodePositions);
  const hoverHighlightIds = useGraphStore((s) => s.hoverHighlightIds);
  // Collapsed groups (T-164): a view's effective hidden derives a group's
  // members from its collapsed set, so the resolver needs the group list.
  const groups = useGraphStore((s) => s.groups);

  const { toast } = useToast();
  const containerRef = useRef<HTMLDivElement>(null);

  // Per-view scope
  const isActive = leafId ? leafId === activeLeafId : true;

    // ── Resolve per-view settings ──
  // Memoized: a fresh array here would change the `vs` memo's deps every render,
  // producing new resolved objects and an infinite setRfEdges loop.
  const fileIds = useMemo(
    () => allNodes.filter((n) => n.data.type === "file").map((n) => n.id),
    [allNodes],
  );
  const vs = useMemo(
    () => resolveViewSettings(viewSettingsMap, leafId, {
      showFiles: showFilesGlobal, minimapHidden: false,
      edgeStyle: edgeStyleGlobal, edgeAnimated: edgeAnimatedGlobal,
      edgeAnimatedSelectedOnly: edgeAnimatedSelectedOnlyGlobal,
      edgeStrokeStyle: edgeStrokeStyleGlobal, edgeWidth: edgeWidthGlobal,
      direction, hiddenIds, collapsedFolderIds: [],
      sortKey, sortDir, shynessScale,
      categoryFilter, tagFilter, maxDisplayDepth,
    }, hiddenIds, fileIds, groups, {
      nodes: allNodes, edges: allEdges,
      independentlyHiddenIds, autoHiddenIds, searchHiddenIds,
    }),
    [viewSettingsMap, leafId, showFilesGlobal, edgeStyleGlobal, edgeAnimatedGlobal, edgeAnimatedSelectedOnlyGlobal, edgeStrokeStyleGlobal, edgeWidthGlobal, direction, hiddenIds, fileIds, groups, sortKey, sortDir, shynessScale, categoryFilter, tagFilter, maxDisplayDepth, allNodes, allEdges, independentlyHiddenIds, autoHiddenIds, searchHiddenIds],
  );

  // Surface polarity for the canvas chrome (theme colors, minimap panel/mask):
  // `themeModeGlobal === "dark"` reads EVERY custom theme as light, custom
  // themes strip both `light` and `dark` from <html>, so a dark custom theme
  // got light-mode chrome (white dim sheet on the minimap, near-invisible
  // panel border). `useDarkBackground` already resolves this for the dialogs
  // and toasts; the canvas now asks the same source of truth.
  const isDark = useDarkBackground();

  // ── Hook extractions ──
  useCanvasResize(containerRef, setCanvasSize);
  const themeColors = useCanvasThemeColors(themeModeGlobal, isDark, customTheme);

  // Effective hiddenIds come from resolveViewSettings (which already computed
  // layers + bulk files from allFileIds). No showFiles special-case needed.
  // Content-stable: a drag writes view settings every frame, and a fresh array
  // identity here would re-filter the node set and re-run every card's
  // child-list memo on each of those frames.
  const effectiveHiddenIds = useStableHiddenIds(vs.hiddenIds);

  const { visibleNodes, visibleEdges, hiddenCount } = useCanvasVisibleGraph(allNodes, allEdges, effectiveHiddenIds);

  // LOD collapse (T-250): zoom below the seam paints every folder as its
  // one-line pill. A BOOLEAN selector: this canvas re-renders only when zoom
  // crosses the threshold, never on every wheel tick.
  const lodNow = useStore((s) => s.transform[2] < LOD_FOLDER_COLLAPSE_ZOOM);
  const [lodCollapsed, setLodCollapsed] = useState(lodNow);
  // Defer the flip past the zoom animation (zoomIn/zoomOut run 250ms, see
  // CanvasZoomControls/keyboardShortcuts): reacting on the crossing frame
  // re-rendered every visible folder MID-ANIMATION: the zoom stutter. At rest
  // the swap is one clean commit; the delayed handle re-measure below keys off
  // this settled value too, and startTransition lets React yield the branch
  // swap instead of blocking the canvas.
  useEffect(() => {
    if (lodNow === lodCollapsed) return;
    const t = window.setTimeout(
      () => startTransition(() => setLodCollapsed(lodNow)),
      250,
    );
    return () => window.clearTimeout(t);
  }, [lodNow, lodCollapsed]);
  // PAINTED folders only: a hidden folder never flips, so it never asks for a
  // re-measure (measuring every store node (25k on large docs) blocked the
  // zoom-animation frame).
  const folderIds = useMemo(
    () => visibleNodes.filter((n) => n.data.type === "folder").map((n) => n.id),
    [visibleNodes],
  );
  // React Flow reports a dimension change per folder when the branch swaps
  // (expanded card ↔ pill). While the view is LOD-collapsed those reports must
  // be DROPPED: writing the pill size into the shared node, and the expanded
  // size back on the way up: is a store → render → push → measure LOOP (the
  // multi-second stall on large graphs). applyDimensionChanges already refuses
  // a collapsed id, so the union reuses that guard.
  const dropDimensionIds = useMemo(() => {
    if (!lodCollapsed) return vs.collapsedFolderIds;
    const union = new Set(vs.collapsedFolderIds);
    for (const id of folderIds) union.add(id);
    return [...union];
  }, [lodCollapsed, vs.collapsedFolderIds, folderIds]);

  // This leaf's own copies: folders it has collapsed paint as a compact pill.
  // Stamped before `resolveViewNodes` so the leaf's derived layout reserves a
  // pill-sized slot, and never written back: the shared store node keeps its
  // expanded height for every other view.
  const viewNodes = useMemo(
    () => withCollapsedPillGeometry(visibleNodes, vs.collapsedFolderIds),
    [visibleNodes, vs.collapsedFolderIds],
  );

  // ── Per-view positions: derive the layout once, overlay positions per change ──
  // Same predicate the Organize action uses (viewState.needsLayoutDerivation, via
  // deriveViewLayout) so a view never ends up half-organised, and the exporter
  // runs the identical resolution, so an image export mirrors the active view.
  //
  // The two halves are memoised apart on purpose. A drag rewrites this leaf's
  // `positions` on every frame, so deriving the layout in the same memo re-ran
  // the whole layout engine per frame in any view that diverges (hide layers, a
  // collapsed folder, a direction override): 193ms per frame at 30k nodes. The
  // layout memo therefore keys on the leaf's *fields* the derivation predicate
  // reads: a position write replaces the settings object but keeps those
  // references, and only the position overlay runs per frame.
  const rawLeaf = leafId ? viewSettingsMap[leafId] : undefined;
  const tagLookup = useMemo(() => makeTagLabelLookup(tags), [tags]);
  const layoutOpts = useMemo(
    () => ({ shynessScale: vs.shynessScale, sortKey: vs.sortKey, sortDir: vs.sortDir, tagLabelById: tagLookup }),
    [vs.shynessScale, vs.sortKey, vs.sortDir, tagLookup],
  );
  // What this view LAYS OUT (T-179): the painted set PLUS the collapsed groups'
  // member cards. Members hide by derivation (T-164), but the layout needs them
  // so a collapsed group can be replaced by ONE pill-sized block in this view's
  // own coordinates: deriveViewLayout drops them again before anything paints.
  // Their edges are pulled from the full edge set (the paint filter dropped
  // them); genuinely hidden cards stay out of the layout entirely.
  const layoutInput = useMemo(() => {
    const memberIds = new Set(collapsedGroupMembers(groups ?? [], rawLeaf?.collapsedGroupIds ?? []));
    if (memberIds.size === 0) return { nodes: viewNodes, edges: visibleEdges };
    const hidden = new Set(effectiveHiddenIds);
    const keep = (id: string) => !hidden.has(id) || memberIds.has(id);
    const members = allNodes.filter((n) => memberIds.has(n.id));
    return {
      nodes: withCollapsedPillGeometry([...viewNodes, ...members], vs.collapsedFolderIds),
      edges: allEdges.filter((e) => keep(e.source) && keep(e.target)),
    };
  }, [
    viewNodes, visibleEdges, allNodes, allEdges, effectiveHiddenIds,
    groups, rawLeaf?.collapsedGroupIds, vs.collapsedFolderIds,
  ]);
  const laid = useMemo(
    () => deriveViewLayout(
      layoutInput.nodes, layoutInput.edges, rawLeaf, vs,
      { direction, hiddenIds, fileIds, sortKey, sortDir, shynessScale },
      layoutOpts, groups,
    ),
    [
      layoutInput,
      rawLeaf?.hideLayers, rawLeaf?.direction, rawLeaf?.collapsedFolderIds, rawLeaf?.collapsedGroupIds,
      vs.direction, direction, hiddenIds, fileIds, layoutOpts, groups,
    ],
  );
  const positionedNodes = useMemo(() => {
    const overlaid = resolveUnpinnedOverlaps(applyViewPositions(laid?.nodes ?? viewNodes, vs.positions), vs.positions);
    const collapsedIds = rawLeaf?.collapsedGroupIds ?? [];
    if (collapsedIds.length === 0) return overlaid;
    // Anchor groups' pills (T-180): a COMPACT pill arrives from the layout, but
    // an anchor group never runs a pass (its members stay invisible geometry)
    // so its pill is injected on their block AFTER the per-view overlay. The
    // members themselves are hidden from the paint: the injection reads them
    // from the LAID set when a pass ran, else from the store, with this leaf's
    // positions overlaid either way (the frame's `anchorNodes` rule).
    const memberNodes = applyViewPositions(
      [...viewMemberNodes(laid?.members, allNodes, groups ?? [], collapsedIds)],
      vs.positions,
    );
    return injectGroupPillNodes(overlaid, memberNodes, groups ?? [], collapsedIds, vs.direction);
  }, [laid, viewNodes, vs.positions, vs.direction, groups, allNodes, rawLeaf?.collapsedGroupIds]);

  // The pills' inherited connections (T-180): every edge touching a hidden
  // member is re-pointed at that member's pill NODE, so a collapsed group's
  // connections render like any other edge: the same renderer, style, dash and
  // width: instead of a drawn stub layer. Derived from the edge list alone
  // (nothing enters the snapshot), and deliberately OUTSIDE the layout memo:
  // an anchor collapse paints the shared layout as-is, no pass runs.
  const viewEdges = useMemo(() => {
    const collapsedIds = rawLeaf?.collapsedGroupIds ?? [];
    if (collapsedIds.length === 0) return visibleEdges;
    const boundary = pillsForViewEdges(
      allEdges,
      groups ?? [],
      collapsedIds,
      new Set(effectiveHiddenIds),
      new Set(visibleNodes.map((n) => n.id)),
    );
    return boundary.length > 0 ? [...visibleEdges, ...boundary] : visibleEdges;
  }, [visibleNodes, visibleEdges, allEdges, groups, rawLeaf?.collapsedGroupIds, effectiveHiddenIds]);

  const pillEdgeColors = useMemo(() => {
    const out = new Map<string, string>();
    const collapsedIds = rawLeaf?.collapsedGroupIds ?? [];
    if (collapsedIds.length === 0 || !groups?.length) return out;
    // A coloured group tints its pill's edges (T-180), same rule the drawn
    // stubs had: group colour, else the default edge stroke (an empty entry).
    for (const g of collapsedGroupBlocks(groups, collapsedIds)) {
      if (g.color) out.set(groupPillNodeId(g.id), g.color);
    }
    return out;
  }, [groups, rawLeaf?.collapsedGroupIds]);

  // The pill rects, read from the PAINTED pill nodes (T-179): one source for
  // the frame shell and for zoom-to-selection, so a per-view position override
  // can never desynchronise them. `undefined` clears, a view that collapses
  // nothing (or unmounts) leaves no stale target behind.
  const pillRects = useMemo(
    () => pillRectsFromNodes(positionedNodes, groups ?? [], rawLeaf?.collapsedGroupIds ?? []),
    [positionedNodes, groups, rawLeaf?.collapsedGroupIds],
  );
  const setPillRectsForLeaf = useGraphStore((s) => s.setPillRectsForLeaf);
  useEffect(() => {
    setPillRectsForLeaf(leafId ?? "", pillRects.size > 0 ? pillRects : undefined);
    return () => setPillRectsForLeaf(leafId ?? "", undefined);
  }, [pillRects, leafId, setPillRectsForLeaf]);

  // ── Selection: derived, never stored on the store's nodes ──
  // The leaf's own ids, or (only while no leaf owns the shared list) the
  // global one (see selectionForLeaf; a brand-new leaf must not borrow another
  // view's selection, #285). Stamped AFTER the layout on purpose: doing it
  // before would make the layout memo depend on the selection and re-derive the
  // whole tree on every click.
  const leafSelection = selectionForLeaf(leafSelections, leafId, activeLeafId, selectedNodeIds);
  const selectionSet = useMemo(() => new Set<string>(leafSelection), [leafSelection]);
  // What RF currently paints for this leaf: the stamp compares against it, so
  // a clear can be pushed as an explicit `selected: false` instead of a node
  // that has no flag at all (RF would keep its internal selection and re-report
  // it forever, #285).
  const lastStampedRef = useRef<readonly FewerNode[] | undefined>(undefined);
  // Seed first-paint internals (measured + handles) onto unmeasured cards so
  // RF culls to the viewport on the first pass instead of force-rendering
  // every node (T-239: forceInitialRender = !handleBounds, and a zero-area
  // node reads as visible). Seeding happens HERE (the stamped array) never
  // on the store, so snapshots/saves never see it, and a node that has been
  // measured (store `measured`) drops back to the DOM-owned path by itself.
  const collapsedSet = useMemo(() => new Set(vs.collapsedFolderIds), [vs.collapsedFolderIds]);
  /* eslint-disable react-hooks/refs -- #285 stamp cache: the "store info from
     previous renders" ref pattern (React docs). stampSelection diffs against
     what RF last PAINTED so a clear can emit an explicit `selected: false`;
     a state write here would re-render inside the memo. */
  const stampedNodes = useMemo(() => {
    const seeded = seedRfInternals(positionedNodes, {
      direction: vs.direction,
      collapsedIds: collapsedSet,
    });
    const next = stampSelection(seeded, selectionSet, lastStampedRef.current);
    lastStampedRef.current = next;
    return next;
  }, [positionedNodes, selectionSet, vs.direction, collapsedSet]);
  /* eslint-enable react-hooks/refs */

  const graphsExists = allNodes.length > 0;

  const [rfNodes, setRfNodes, onNodesChange] = useNodesState(stampedNodes);
  const [rfEdges, setRfEdges, onEdgesChange] = useEdgesState(viewEdges);

  useCanvasGraphSync(graphVersion, stampedNodes, viewEdges, setRfNodes, setRfEdges);
  // A selection change paints new flags on the RF nodes (cheap, copy-on-write).
  // It is deliberately NOT a graphVersion change: that would rebuild everything.
  //
  // This push is deliberately UNGUARDED, and skipping it when "the flags already
  // match" is NOT safe: the array is also how React Flow's internals get resynced
  // after it reports its own changes (a re-measure carries a `measured` the store
  // copy has already settled). Skipping it let React Flow re-report the same
  // change forever: each report re-rendering the canvas, 50 nested updates,
  // "Maximum update depth exceeded" on a single card click. The cheapness lives
  // upstream instead: the store only hands out a new node array when a card
  // actually changed size or moved (see applyDimensionChanges / applyPositionChanges).
  useEffect(() => {
    markLoop("push:nodes");
    setRfNodes(stampedNodes);
  }, [stampedNodes, setRfNodes]);
  useEffect(() => {
    markLoop("render:canvas");
  });
  useCanvasDashClock(can("edgeMotion", tier), vs.edgeAnimated, vs.edgeAnimatedSelectedOnly);
  useCanvasDirectionRemeasure(vs.direction);

  const updateNodeInternals = useUpdateNodeInternals();
  // User collapse re-measures every card's handles (infrequent, one-time).
  useCanvasCollapsedInternals(vs.collapsedFolderIds, updateNodeInternals);
  // LOD flip (T-250): one SETTLED re-measure of the painted folders only, so
  // edges re-anchor to the pill. No immediate pass, it races the expanded↔pill
  // branch swap (wrong handle) and lands on the zoom frame for nothing.
  const prevLodRef = useRef(lodCollapsed);
  useEffect(() => {
    const flipped = prevLodRef.current !== lodCollapsed;
    prevLodRef.current = lodCollapsed;
    if (!flipped || folderIds.length === 0) return;
    const t = setTimeout(() => updateNodeInternals(folderIds), 250);
    return () => clearTimeout(t);
  }, [lodCollapsed, folderIds, updateNodeInternals]);
  const { fitView, zoomIn, zoomOut, screenToFlowPosition, setViewport, getViewport, getEdges } = useReactFlow();
  // User-requested re-flows (direction change, Organize) re-fit the view, see
  // useCanvasInitialFit, which reuses the same bounds computation (#286).
  const reflowVersion = useGraphStore((s) => s.reflowVersion);
  const reflowTarget = useGraphStore((s) => s.reflowTarget);
  useCanvasInitialFit(positionedNodes, containerRef, setViewport, reflowVersion, reflowTarget, leafId);
  useCanvasZoomToNode(isActive ? zoomToNode : null, isActive ? useGraphStore.getState().zoomToNodeIds : null, fitView, setZoomToNodeIds);
  const mini = useCanvasMinimap({ isDark, leafId });

  const { seedOnFirstDrag, effectiveRecordDragMoves } = useCanvasDragRecording({
    leafId, positionedNodes, seedNodePositions, setNodePositionForLeaf, recordDragMoves,
  });
  const { baseRef: boxSelectBaseRef, onPointerDownCapture: boxSelectOnPointerDown, onPointerUp: boxSelectOnPointerUp, onPointerCancel: boxSelectOnPointerCancel } = useCanvasBoxSelect({ selectedNodeIds, setRfNodes });
  const handleNodesChange = useCanvasNodeChangeHandler({ onNodesChange, fitView, recordResize, boxSelectBaseRef, leafId, collapsedIds: dropDimensionIds, onBeforePositionCommit: seedOnFirstDrag });
  const { onDrop, onDragOver } = useCanvasDrop({ screenToFlowPosition, addStandaloneNode, toast, leafId });
  // Activation belongs to input, not to selection echoes: a pointer landing in
  // this canvas makes it the active view before React Flow reports anything.
  // Without this, a card click in a background canvas relied on its selection
  // report to flip `activeLeafId`, and that report is now (deliberately) a
  // silent state sync: see setSelectionForLeaf (#285).
  //
  // The same ref tells useCanvasSelection whether RF's report can carry user
  // intent at all: only a live pointer gesture may change the store's selection,
  // because RF's subscription re-emits its own bookkeeping on every node push
  // (those echoes lag a frame and oscillated the selection, #285).
  const pointerActiveRef = useRef(false);
  const onPointerDownCapture = useCallback((e: React.PointerEvent) => {
    // A dialog surface (the launcher, panels) is app chrome, not a gesture in
    // this canvas: its clicks must not flip the active pane (T-344). The launcher
    // is mounted under the primary canvas, so a chip click there used to re-arm
    // the primary view and land the filter on the wrong pane. Radix Portal drops
    // unknown props, so the guard matches the content and overlay slots it does
    // render, not the portal wrapper.
    const target = e.target as HTMLElement | null;
    if (target?.closest?.('[data-slot="dialog-content"], [data-slot="dialog-overlay"]')) return;
    pointerActiveRef.current = true;
    if (leafId) useGraphStore.getState().setActiveLeaf(leafId);
    boxSelectOnPointerDown(e);
  }, [leafId, boxSelectOnPointerDown]);
  const onPointerUp = useCallback(() => {
    pointerActiveRef.current = false;
    boxSelectOnPointerUp();
  }, [boxSelectOnPointerUp]);
  const onPointerCancel = useCallback(() => {
    pointerActiveRef.current = false;
    boxSelectOnPointerCancel();
  }, [boxSelectOnPointerCancel]);
  useCanvasCtrlWheelPan(containerRef, mini.scrollAction === "zoom");

  const animation = useEdgeAnimationOpts(can("edgeMotion", tier), vs.edgeAnimated, vs.edgeAnimatedSelectedOnly, edgeAnimatedStrokeStyle, vs.edgeStrokeStyle);

  // Edge handling (selection tracking + highlight rebuild + static dash) lives
  // in useCanvasEdges so CanvasInner stays declarative. Effects/callbacks read
  // live store state to avoid unstable reference deps.
  const { handleEdgesChange, dashArray, selectedEdgeIdsRef } = useCanvasEdges({
    onEdgesChange, setRfEdges, graphVersion, selectionVersion, allNodes, allEdges, visibleEdges: viewEdges,
    linkEdges: vaultLinks,
    themeColors, vs, hiddenIds: effectiveHiddenIds, pillEdgeColors, animation, leafId, isActive,
  });

  // Leaf-aware select-all scope: only nodes visible in THIS view, not every
  // node in the store (which spans multiple leaves).
  const visibleNodeIds = useMemo(() => visibleNodes.map((n) => n.id), [visibleNodes]);

  const { onSelectionChange, onNodeClick, onNodeDoubleClick, fitToSelection, selectAll, seedSelectionForDrag, endSelectionDrag } = useCanvasSelection({
    setSelectedNodeIds, boxSelectBaseRef, selectedEdgeIdsRef, fitView, setViewport, containerRef, leafId, pointerActiveRef,
    visibleNodeIds,
  });

  // Drag handlers come after the selection hook: a drag seeds the store's
  // selection before React Flow's own select reports, so the canvas's next push
  // cannot paint the dragged cards unselected and bounce the selection back
  // (#281).
  const dragHandlers = useCanvasNodeDrag(effectiveRecordDragMoves, seedSelectionForDrag, endSelectionDrag);

  const defaultEdgeOptions = useMemo(
    () => ({
      type: edgeTypeFor(vs.edgeStyle),
      animated: can("edgeMotion", tier) && vs.edgeAnimated && !vs.edgeAnimatedSelectedOnly,
      style: { stroke: themeColors.edge, strokeWidth: vs.edgeWidth, ...(dashArray ? { strokeDasharray: dashArray } : {}) },
      zIndex: 0,
    }),
    [vs.edgeStyle, tier, vs.edgeAnimated, vs.edgeAnimatedSelectedOnly, themeColors.edge, vs.edgeWidth, dashArray],
  );

  const { onConnect, onConnectEnd } = useCanvasConnect({
    connectNodes, setRfEdges, edgeStyle: vs.edgeStyle, screenToFlowPosition, toast, leafId,
  });

  const onDelete = useCanvasDelete({
    deleteNodes,
    deleteEdges: (ids: string[]) => useGraphStore.getState().deleteEdges(ids),
    toast,
  });

  const {
    canvasMenu, lastClickedEdgeId, closeMenu,
    onPaneClick, onEdgeContextMenu, onPaneContextMenu,
    onSelectionContextMenu, onNodeContextMenu, onMouseMove,
  } = useCanvasInteractionHandlers({ setRenamingId, leafId, screenToFlowPosition });

  const hiddenChipStyle = useCanvasHiddenChip();

  // T-240: the scope carries the content-stable HIDDEN set, not the per-write
  // visible set. A visible-id Set gets a new identity on every store change
  // (every write re-derives `visibleNodes`), which changed the context value
  // and re-rendered EVERY mounted card per write regardless of selector
  // narrowness. `effectiveHiddenIds` is content-stable upstream
  // (`useStableHiddenIds`), so this Set keeps its identity through a whole
  // graph edit.
  const hiddenIdSet = useMemo(() => new Set(effectiveHiddenIds), [effectiveHiddenIds]);
  // Hover ring as a Set, built once per ring change instead of scanned by every
  // card and child row (see GraphViewScope.hoverIds).
  const hoverIds = useMemo(() => new Set<string>(hoverHighlightIds), [hoverHighlightIds]);
  // The cards read only these two fields from the scope (CustomNode), but they
  // read them through a context, and a drag rewrites `positions` on every frame.
  // Carrying the resolved object whole meant a new context value every frame, so
  // a drag re-rendered EVERY mounted card; with it pinned to the fields cards
  // actually use, a drag frame re-renders the dragged card alone (#281).
  const scopeResolved = useMemo(
    () => ({ ...vs, positions: undefined }),
    [
      vs.showFiles, vs.minimapHidden, vs.edgeStyle, vs.edgeAnimated, vs.edgeAnimatedSelectedOnly,
      vs.edgeStrokeStyle, vs.edgeWidth, vs.direction, vs.hiddenIds, vs.collapsedFolderIds,
    ],
  );
  const scope = useMemo(
    () => ({
      leafId: leafId ?? "primary",
      isActive: leafId ? leafId === activeLeafId : true,
      direction: vs.direction,
      resolved: scopeResolved,
      hiddenIds: hiddenIdSet,
      hoverIds,
      // Cards read this instead of subscribing to the zoom themselves: the
      // flip is deferred past the animation, so cards re-render only when it
      // lands (T-250).
      lodCollapsed,
    }),
    [leafId, activeLeafId, vs.direction, scopeResolved, hiddenIdSet, hoverIds, lodCollapsed],
  );
  return (
    <GraphViewProvider value={scope}>
    <div ref={containerRef} className={cn("relative h-full w-full select-none", allNodes.length > PERF_NODE_LIMIT && "gm-perf")} style={{ background: "var(--fewer-background-gradient, var(--fewer-background))" }} onDrop={onDrop} onDragOver={onDragOver}
      onPointerDownCapture={onPointerDownCapture}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onContextMenu={(e) => e.preventDefault()}>
      {/* Sits above ReactFlow: BreadcrumbBar carries its own absolute
          left-3 top-3 anchoring (same as the pre-panel-split placement).
          Pane-aware: reads THIS leaf's selection lens (T-245), so split views
          each show their own path. */}
      <BreadcrumbBar selectedIds={leafSelection} leafId={leafId} />
      <ReactFlow
        nodes={rfNodes} edges={rfEdges} nodeTypes={nodeTypes}
        onNodesChange={handleNodesChange as import("@xyflow/react").OnNodesChange}
        onEdgesChange={handleEdgesChange as import("@xyflow/react").OnEdgesChange}
        onConnect={onConnect}
        onConnectEnd={onConnectEnd as import("@xyflow/react").OnConnectEnd}
        onPaneClick={onPaneClick}
        onNodeDragStart={dragHandlers.onNodeDragStart} onNodeDragStop={dragHandlers.onNodeDragStop}
        onSelectionDragStart={dragHandlers.onSelectionDragStart} onSelectionDragStop={dragHandlers.onSelectionDragStop}
        onSelectionChange={onSelectionChange}
        onNodeClick={onNodeClick}
        onNodeDoubleClick={onNodeDoubleClick}
        onDelete={onDelete}
        onNodeContextMenu={onNodeContextMenu}
        onEdgeContextMenu={onEdgeContextMenu}
        onPaneContextMenu={onPaneContextMenu}
        onSelectionContextMenu={onSelectionContextMenu}
        onMouseMove={onMouseMove}
        deleteKeyCode={null}
        nodesDraggable nodesConnectable elementsSelectable
        onlyRenderVisibleElements
        zoomOnScroll={mini.scrollAction === "zoom"}
        panOnScroll={mini.scrollAction === "pan"}
        panOnScrollMode={PanOnScrollMode.Vertical}
        zoomActivationKeyCode={mini.scrollAction === "pan" ? "Control" : null}
        panActivationKeyCode={mini.scrollAction === "zoom" ? "Control" : null}
        fitViewOptions={FIT_VIEW_OPTIONS}
        minZoom={0.15} maxZoom={3}
        defaultEdgeOptions={defaultEdgeOptions}
        elevateNodesOnSelect
        proOptions={PRO_OPTIONS}
        className="bg-transparent h-full w-full"
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1.5} color={themeColors.bgDot} className="transition-colors" />
        {mini.showMiniMap && (
          <GraphMinimap
            nodes={stampedNodes}
            position={mini.rfMiniMapPosition}
            style={mini.minimapStyle}
            folderColor={themeColors.folderIcon}
            fileColor={themeColors.fileIcon}
            selectionColor={themeColors.selectRing}
            maskColor={themeColors.minimapMask}
            ariaLabel="Mini map"
          />
        )}
        <CanvasZoomControls zoomIn={zoomIn} zoomOut={zoomOut} fitView={fitView} fitToSelection={fitToSelection} />
        <CanvasOverlays
          loading={loading}
          rfNodesCount={rfNodes.length}
          graphsExists={graphsExists}
          vs={vs}
          leafId={leafId}
          onOpenImport={onOpenImport}
          onLoadSample={onLoadSample}
          hiddenCount={hiddenCount}
          hiddenChipStyle={hiddenChipStyle}
        />
        <GroupFrames
          leafId={leafId}
          nodes={positionedNodes}
          pillRects={pillRects}
        />
      </ReactFlow>

      {canvasMenu && (
        <CanvasContextMenu
          menu={canvasMenu}
          lastClickedEdgeId={lastClickedEdgeId}
          vs={vs}
          leafId={leafId}
          canvasAddChildEnabled={can("canvasAddChild", tier)}
          hiddenCount={hiddenCount}
          allNodes={allNodes}
          selectAll={selectAll}
          close={closeMenu}
        />
      )}
      {primary && <KeyboardShortcuts containerRef={containerRef} />}
      {/* Inside the provider like the shortcut handler: the palette drives this
          pane's React Flow instance, and one pane owns it (T-292). */}
      {primary && <CommandPalette />}
    </div>
    </GraphViewProvider>
  );
}

interface GraphCanvasProps {
  onOpenImport: () => void;
  onLoadSample: () => void;
  /** Primary viewport gets keyboard shortcuts; secondary viewports skip them. */
  primary?: boolean;
  /** Leaf id for per-view minimap visibility tracking. */
  leafId?: string;
}

export function GraphCanvas({ onOpenImport, onLoadSample, primary = true, leafId }: GraphCanvasProps) {
  return (
    <ReactFlowProvider>
      <CanvasInner onOpenImport={onOpenImport} onLoadSample={onLoadSample} primary={primary} leafId={leafId} />
    </ReactFlowProvider>
  );
}
