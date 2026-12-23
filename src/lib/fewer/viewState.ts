/**
 * Per-graph-view settings resolution.
 * Pure, DOM-free, unit-testable with bun test.
 *
 * Every graph leaf can override global defaults (edge style, theme, showFiles,
 * minimap visibility). Resolved settings = leaf override ?? global value.
 */
import {
  COLLAPSED_PILL_HEIGHT,
  type EdgeStyle,
  type EdgeStrokeStyle,
  type FewerEdge,
  type FewerNode,
  type FileCategory,
  type LayoutDirection,
} from "./types";
import { layoutGraphContour, type LayoutOptions } from "./layout";
import type { SortDir, SortKey } from "./sorting";
import { boxesOverlap, cardRect, findClearSpot } from "./creationPosition";
import { replaceFilterLayers } from "./viewFilters";
import { collapsedGroupMembers, type Group, type GroupBounds } from "./groups";
import { collapseToLayoutBlocks, injectGroupPillNodes, viewMemberNodes } from "./groupLayout";

// ── Types ──

/** Per-view override fields. All optional: absent means "use global default". */
export interface HideLayers {
  /** Per-node hides (H key, node menu, batch hide). */
  individual: string[];
  /** folderId → hidden descendant ids (Hide Children). Per-folder so Show Children targets one folder. */
  subtrees: Record<string, string[]>;
  /** "Hide Files" bulk layer active. */
  filesBulkActive: boolean;
  /** Files eye-revealed while bulk layer is on (subset exemption). */
  filesBulkExempt: string[];
}

export interface ViewSettings {
  hideLayers?: HideLayers;
  /** Per-leaf collapsed folder ids: descendants are pruned from this leaf's canvas. */
  collapsedFolderIds?: string[];
  /** Per-leaf collapsed GROUP ids (T-164). The members' hidden-ness derives
   *  from this list (see `resolveViewSettings`), never written into hiddenIds,
   *  so the pill and the hidden set cannot drift apart, and a reveal that
   *  brings the cards back can reopen the group in this view only. */
  collapsedGroupIds?: string[];
  minimapHidden?: boolean;
  edgeStyle?: EdgeStyle;
  edgeAnimated?: boolean;
  edgeAnimatedSelectedOnly?: boolean;
  edgeStrokeStyle?: EdgeStrokeStyle;
  edgeWidth?: number;
  direction?: "TB" | "LR" | "BT" | "RL";
  positions?: Record<string, { x: number; y: number }>;
  /** Per-leaf sibling order for THIS view's layout pass (T-353). Absent = the
   *  store's sort, which stays the global default and the export fallback. */
  sortKey?: SortKey;
  sortDir?: SortDir;
  /** Per-leaf Crown Shyness intensity (T-353): the gaps are part of an
   *  arrangement, so a pane that wants looser spacing no longer forces it on
   *  every other view. Absent = the store's intensity. */
  shynessScale?: number;
  /** Per-leaf FILTER overrides (T-355). Each one REPLACES the global layer for
   *  this view (see `viewFilters.replaceFilterLayers`), so a pane can look at
   *  images while another looks at code, instead of piling hides on top. */
  categoryFilter?: FileCategory[];
  tagFilter?: string[];
  /** 0 = unlimited, like the global setting. */
  maxDisplayDepth?: number;
}

/** Fully resolved settings: every field is present (no undefined). */
export interface ResolvedViewSettings {
  /** Derived: true if no files hidden via bulk layer. */
  showFiles: boolean;
  minimapHidden: boolean;
  edgeStyle: EdgeStyle;
  edgeAnimated: boolean;
  edgeAnimatedSelectedOnly: boolean;
  edgeStrokeStyle: EdgeStrokeStyle;
  edgeWidth: number;
  direction: "TB" | "LR" | "BT" | "RL";
  positions?: Record<string, { x: number; y: number }>;
  /** Effective hidden list computed from layers + global hiddenIds + allFileIds. */
  hiddenIds: string[];
  /** Descendants hidden by per-leaf folder collapse (folder itself stays visible). */
  collapsedFolderIds: string[];
  /** Layout order + spacing this view's own layout pass uses (T-353). */
  sortKey: SortKey;
  sortDir: SortDir;
  shynessScale: number;
  /** Resolved filter values (T-355): the view's own, else the store's. */
  categoryFilter: FileCategory[];
  tagFilter: string[];
  maxDisplayDepth: number;
}

/** Store-side inputs the filter replacement needs (T-355). */
export interface ViewFilterContext {
  nodes: FewerNode[];
  edges: FewerEdge[];
  independentlyHiddenIds: string[];
  autoHiddenIds: string[];
  searchHiddenIds: string[];
}

// ── Effective hidden computation ──

/**
 * Compute the effective hidden list from layers + global hiddenIds + all file ids.
 * Pure, DOM-free, testable.
 */
export function computeEffectiveHidden(
  globalHiddenIds: string[],
  layers: HideLayers | undefined,
  allFileIds: string[],
): string[] {
  if (!layers) return globalHiddenIds;
  // Start from global hidden ids
  const result = new Set(globalHiddenIds);
  // Add individual hides
  for (const id of layers.individual) result.add(id);
  // Add all subtree hides
  for (const ids of Object.values(layers.subtrees)) {
    for (const id of ids) result.add(id);
  }
  // Bulk files layer
  if (layers.filesBulkActive) {
    const exempt = new Set(layers.filesBulkExempt);
    for (const fid of allFileIds) {
      if (!exempt.has(fid)) result.add(fid);
    }
  }
  return [...result];
}

// ── Derivation predicate ──

/**
 * True when a leaf renders a layout of its own instead of the shared (store)
 * positions: its direction differs from the global one, it collapses folders,
 * its hide layers change the visible set, or it sorts/spaces its cards
 * differently (T-353: a per-view sort or Crown Shyness is a layout of its own,
 * otherwise the leaf would paint the shared order and the setting would read as
 * inert).
 *
 * A collapsed GROUP deliberately does NOT appear here: a compact block forces
 * its own pass inside `deriveViewLayout` (the only collapse that changes the
 * layout), and an anchor group's members already occupy their slots in the
 * shared layout: deriving for it too would re-lay the whole canvas out with
 * measured card sizes the store has never used, so every card jumps on collapse.
 *
 * This is the single source of truth for both the canvas (which then runs the
 * layout engine locally) and the Organize action (which knows that clearing a
 * view's card positions is enough: no global relayout needed). Keys explicitly
 * set to `undefined`, as `updateViewSettings` leaves behind when it clears
 * positions, are not overrides.
 */
export function needsLayoutDerivation(
  vs: ViewSettings | undefined,
  global: {
    direction: "TB" | "LR" | "BT" | "RL";
    hiddenIds: string[];
    /** Global layout order + spacing the leaf's own values are compared with. */
    sortKey?: SortKey;
    sortDir?: SortDir;
    shynessScale?: number;
  },
  allFileIds: string[],
): boolean {
  if (!vs) return false;
  if (vs.direction !== undefined && vs.direction !== global.direction) return true;
  if (vs.sortKey !== undefined && vs.sortKey !== global.sortKey) return true;
  if (vs.sortDir !== undefined && vs.sortDir !== global.sortDir) return true;
  if (vs.shynessScale !== undefined && vs.shynessScale !== global.shynessScale) return true;
  if ((vs.collapsedFolderIds?.length ?? 0) > 0) return true;
  // A view with filter layers of its own paints a different node set, so the
  // shared layout is not its layout (T-355). Conservative on purpose: the
  // predicate has no graph to recompute the filter's ids from, and a view that
  // overrides a filter is the rare case, not the steady state.
  if (vs.categoryFilter !== undefined || vs.tagFilter !== undefined || vs.maxDisplayDepth !== undefined) return true;
  return computeEffectiveHidden(global.hiddenIds, vs.hideLayers, allFileIds).length !== global.hiddenIds.length;
}

// ── Graph replacement ──

/**
 * One leaf's hide layers, minus every id the current graph does not contain.
 * Returns `undefined` when nothing survives, so the caller can drop the key
 * entirely: a leaf that has never hidden anything must not keep an empty
 * `hideLayers` around: presence is what the Shift+H rules and the layout
 * derivation read.
 *
 * `filesBulkActive` is a preference, not ids, so it survives.
 */
export function pruneHideLayers(layers: HideLayers, live: Set<string>): HideLayers | undefined {
  const individual = layers.individual.filter((id) => live.has(id));
  const filesBulkExempt = layers.filesBulkExempt.filter((id) => live.has(id));
  const subtrees: Record<string, string[]> = {};
  for (const [folderId, ids] of Object.entries(layers.subtrees)) {
    if (!live.has(folderId)) continue; // the folder itself is gone
    const kept = (ids as string[]).filter((id) => live.has(id));
    if (kept.length > 0) subtrees[folderId] = kept;
  }
  if (!layers.filesBulkActive && individual.length === 0 && filesBulkExempt.length === 0 && Object.keys(subtrees).length === 0) {
    return undefined;
  }
  return { individual, subtrees, filesBulkActive: layers.filesBulkActive, filesBulkExempt };
}

/**
 * Drop every per-view id that the incoming graph does not contain.
 *
 * Import mints fresh node ids, so the previous graph's hidden cards, collapsed
 * folders and dragged positions are all dead references. They still fed
 * `computeEffectiveHidden` (the Hidden Cards badge counted them while the panel
 * (which filters to live nodes) had no rows to show) and tripped
 * `needsLayoutDerivation`, forcing every view into its own layout pass. View
 * *preferences* (direction, edge style, theme, minimap) are untouched, and a
 * reload of the same graph keeps everything: its ids are the same ids.
 */
export function pruneViewSettingsForGraph(
  viewSettings: Record<string, ViewSettings>,
  liveIds: Iterable<string>,
): Record<string, ViewSettings> {
  const live = liveIds instanceof Set ? liveIds : new Set(liveIds);
  const out: Record<string, ViewSettings> = {};
  for (const [leafId, vs] of Object.entries(viewSettings)) {
    const next: ViewSettings = { ...vs };
    if (vs.hideLayers) {
      const pruned = pruneHideLayers(vs.hideLayers, live);
      if (pruned) next.hideLayers = pruned;
      else delete next.hideLayers;
    }
    if (vs.collapsedFolderIds) {
      const kept = vs.collapsedFolderIds.filter((id) => live.has(id));
      if (kept.length > 0) next.collapsedFolderIds = kept;
      else delete next.collapsedFolderIds;
    }
    if (vs.positions) {
      const positions: Record<string, { x: number; y: number }> = {};
      for (const [id, pos] of Object.entries(vs.positions)) {
        if (live.has(id)) positions[id] = pos;
      }
      if (Object.keys(positions).length > 0) next.positions = positions;
      else delete next.positions;
    }
    if (Object.keys(next).length > 0) out[leafId] = next;
  }
  return out;
}

// ── Collapsed-folder pill geometry ──

/**
 * Stamp the compact-pill height onto THIS leaf's copies of the folders it has
 * collapsed. The shared store node keeps its expanded height, so collapsing a
 * folder in one view can never squish the expanded card another view paints
 * (nor the slot a global relayout reserves for it).
 *
 * A pill keeps the shared node's `measured` height, so React Flow does re-report
 * the collapsed card's size; the canvas deliberately refuses to pin the pill
 * height into the shared node, and `applyDimensionChanges` drops that no-op batch
 * instead of handing every mounted canvas a new node array.
 *
 * Returns `nodes` by identity when the leaf collapses nothing.
 */
export function withCollapsedPillGeometry(
  nodes: FewerNode[],
  collapsedIds: string[],
): FewerNode[] {
  if (collapsedIds.length === 0) return nodes;
  const collapsed = new Set(collapsedIds);
  return nodes.map((n) =>
    n.data.type === "folder" && collapsed.has(n.id)
      ? { ...n, style: { ...n.style, height: COLLAPSED_PILL_HEIGHT } }
      : n,
  );
}

// ── View node resolution ──

/**
 * Stamp the canonical selection onto a node array, copy-on-write: only the cards
 * whose flag actually flips are cloned, so React Flow skips the rest.
 *
 * This is the ONLY place the selection reaches the canvas. It used to be written
 * back into the store's node array, which meant a click replaced every node
 * object: invalidating the identity-cached tree index, every mounted card's
 * child-list memo and the Hidden panel build. The id list stays canonical and the
 * canvas derives the flags from it, so a rebuild for any other reason (hide,
 * cut/paste, undo) can't resurrect a stale selection: the stamp runs on every
 * rebuild path, after the layout.
 */
/**
 * Paint the selection onto the node array React Flow will adopt.
 *
 * `prevStamped` is the previously stamped array (the canvas keeps it in a ref).
 * The comparison is against what RF currently paints, not against the bare
 * store node, because the store's nodes carry no `selected` flag at all: on a
 * CLEAR, returning the store node untouched left RF's internal `selected: true`
 * in place (adopt ignores a node that has no flag), so RF re-reported a
 * selection the store no longer held and the two sides drove each other, 
 * store → canvas → React Flow → store: until React hit its update-depth limit
 * (#285, splitting while a card is selected).
 *
 * Copy-on-write as before: a node whose flag already matches keeps its identity
 * (a drag re-stamps the whole array every frame, and cloning all of it handed
 * RF a new object per card, #281). Only nodes whose flag actually changes are
 * cloned: now including the `true → false` case, which is exactly the one that
 * has to reach RF explicitly.
 */
export function stampSelection(
  nodes: FewerNode[],
  selectedIds: ReadonlySet<string>,
  prevStamped?: readonly FewerNode[],
): FewerNode[] {
  const prevById = prevStamped ? new Map(prevStamped.map((n) => [n.id, n.selected])) : null;
  return nodes.map((n) => {
    const shouldSelect = selectedIds.has(n.id);
    // The node already carries the right flag: keep its identity (a drag
    // re-stamps the whole array every frame, and cloning all of it handed RF a
    // new object per card, #281).
    if (n.selected === shouldSelect) return n;
    // The node itself carries a flag that disagrees: fix it. This is the
    // rebuild path: a node rebuilt for another reason (hide, cut/paste, undo)
    // must not resurrect a selection the store no longer lists.
    if (n.selected !== undefined) return { ...n, selected: shouldSelect };
    // No flag on the node, and RF has never painted it: leave it untouched so a
    // selection-free drag costs nothing.
    if (!shouldSelect && prevById?.get(n.id) !== true) return n;
    // Otherwise the flag must reach RF EXPLICITLY: adopting a node that has no
    // flag at all leaves RF's internal selection to its own bookkeeping, which
    // is how a selection got dropped when a dimensions rewrite handed the canvas
    // a fresh object for a selected card (#285).
    return { ...n, selected: shouldSelect };
  });
}

/**
 * The node set + positions a leaf actually paints: explicit per-view card
 * positions win, otherwise the layout engine re-derives when the view diverges
 * (`needsLayoutDerivation`), otherwise the shared store positions pass through.
 *
 * Single source of truth for the canvas AND the image exporter, so exporting
 * `nodes` from the store is no longer what an export shows, a view that hides
 * nodes, overrides the direction or drags its own cards exports that way.
 *
 * `visibleNodes`/`visibleEdges` are the already-hidden-filtered graph; hidden
 * nodes stay in the caller's full list so folder child rows can still show them.
 */
export function resolveViewNodes(
  visibleNodes: FewerNode[],
  visibleEdges: FewerEdge[],
  raw: ViewSettings | undefined,
  resolved: ResolvedViewSettings,
  global: {
    direction: LayoutDirection;
    hiddenIds: string[];
    /** All file ids: needed by the derivation predicate (bulk files layer). */
    fileIds: string[];
    /** Global layout order + spacing, for the predicate's per-view comparison. */
    sortKey?: SortKey;
    sortDir?: SortDir;
    shynessScale?: number;
  },
  layout: LayoutOptions = {},
  groups: readonly Group[] = [],
  /** Where to find hidden members for an anchor pill, the store's full list
   *  (the export has one; a caller with only the painted set passes nothing and
   *  compact pills still arrive from the layout). */
  memberSource: readonly FewerNode[] = visibleNodes,
): FewerNode[] {
  const result = deriveViewLayout(visibleNodes, visibleEdges, raw, resolved, global, layout, groups);
  const laid = result?.nodes ?? visibleNodes;
  const collapsedIds = raw?.collapsedGroupIds ?? [];
  // Same order the canvas paints in: per-view positions, then the anchors' pill
  // nodes, so an exported image shows exactly the collapsed pills (and their
  // rect) the canvas does (T-180).
  const memberNodes = applyViewPositions(
    [...viewMemberNodes(result?.members, memberSource, groups, collapsedIds)],
    resolved.positions,
  );
  return injectGroupPillNodes(
    resolveUnpinnedOverlaps(applyViewPositions(laid, resolved.positions), resolved.positions),
    memberNodes,
    groups,
    collapsedIds,
    resolved.direction,
  );
}

/**
 * The expensive half of a view's node set: decide whether this view derives its
 * own layout, and if so run the layout engine.
 *
 * Returns the laid-out PAINTED nodes plus, when the view collapses a group, the
 * pill rects the layout reserved for them (T-179: a collapsed group becomes one
 * pill-sized synthetic node in the layout input, so its rect is in THIS view's
 * coordinates and its block is exactly the pill: no reserved hole, no stale
 * anchor). `null` when the shared store layout already paints this view.
 *
 * Its result is a function of the visible set, the direction, the derivation
 * predicate and the layout options, and deliberately NOT of the per-view
 * position overrides. Those are rewritten on every frame of a drag, so a canvas
 * that derived both in one memo re-ran the whole layout per frame: 193ms on a
 * 30k-node graph, in ANY view that diverges (hide layers, a collapsed folder,
 * a direction override), which is what made dragging in those views crawl.
 *
 * The caller memoises this on the leaf's *fields* the predicate reads
 * (hideLayers / direction / collapsedFolderIds / collapsedGroupIds) rather than
 * on the settings object, which a drag replaces wholesale.
 */
export function deriveViewLayout(
  layoutNodes: FewerNode[],
  layoutEdges: FewerEdge[],
  raw: ViewSettings | undefined,
  resolved: ResolvedViewSettings,
  global: {
    direction: LayoutDirection;
    hiddenIds: string[];
    /** All file ids: needed by the derivation predicate (bulk files layer). */
    fileIds: string[];
    /** Global layout order + spacing, for the predicate's per-view comparison. */
    sortKey?: SortKey;
    sortDir?: SortDir;
    shynessScale?: number;
  },
  layout: LayoutOptions = {},
  groups: readonly Group[] = [],
): { nodes: FewerNode[]; members?: FewerNode[] } | null {
  // 1. Direction override OR diverged visible set: derive this view's own
  //    layout. This runs BEFORE the per-view positions are applied, because a
  //    view's map only ever holds the cards the user dragged in that view, a
  //    card it has no entry for (created after the map was seeded by a drag,
  //    or inherited when the graph was re-flowed) has to land in the layout its
  //    siblings were placed by. Falling through to the shared store position
  //    instead put a new card at a coordinate from the *global* layout, which
  //    is how a card created in the primary view showed up in a dock pane in
  //    the wrong slot, and why Sort/Organize read as inert on that pane.
  const collapsedIds = raw?.collapsedGroupIds ?? [];
  // `layoutNodes` may still carry the collapsed groups' members (the canvas
  // hands them in on purpose): compact groups replace them with a pill block,
  // anchor groups keep them as invisible geometry (T-180).
  const blocks = collapseToLayoutBlocks(layoutNodes, layoutEdges, groups, collapsedIds);
  // A collapse forces its own pass only when it CHANGES the layout, that is,
  // at least one group compacts. An anchor group's members still occupy their
  // slots in the shared layout, so a collapse-only view can paint it as-is;
  // deriving anyway would re-lay every card out against measured card sizes the
  // store has never used (the whole canvas jumping on collapse).
  const collapsing = blocks.pillNodes.size > 0;
  if (!collapsing && !needsLayoutDerivation(raw, global, global.fileIds)) return null;
  const laid = layoutGraphContour(blocks.nodes, blocks.edges, resolved.direction, layout);
  // Members hide by derivation (T-164): they ride the layout only so the pill
  // can take their slot (compact) or so their subtrees keep their depth
  // (anchor), then drop out: nothing paints them. The PILL does paint (T-180):
  // it is a real node the edge layer attaches to, so the frame reads its rect
  // from `pillRectsFromNodes` after every overlay instead of from here.
  const memberIds = new Set(collapsedGroupMembers(groups, collapsedIds));
  const members = memberIds.size === 0 ? [] : laid.filter((n) => memberIds.has(n.id));
  return {
    nodes: laid.filter((n) => !memberIds.has(n.id)),
    // The members' LAID positions ride along: an anchor pill injects on the
    // block the VIEW laid out (never the store's, which diverges as soon as a
    // direction override, a hide layer or a compact sibling re-flows).
    ...(members.length > 0 ? { members } : {}),
  };
}

/**
 * The cheap half: explicit per-view card positions (set by drag) override, card
 * by card. With no derived layout the shared positions are already this view's
 * layout, so only the overridden cards are cloned and the rest keep identity.
 */
export function applyViewPositions(
  base: FewerNode[],
  positions: Record<string, { x: number; y: number }> | undefined,
): FewerNode[] {
  if (!positions) return base;
  // Copy-on-write, and identity-stable when nothing moved: only the overridden
  // cards are cloned. This runs on every drag frame (a drag rewrites the leaf's
  // map), so cloning the whole array handed React Flow a new object for every
  // card: it re-adopted and re-rendered the entire graph per frame, then
  // answered with its own reports, which is the store→canvas round trip behind
  // "Maximum update depth exceeded" (#281).
  let moved = false;
  const next = base.map((n) => {
    const pos = positions[n.id];
    if (!pos || (n.position.x === pos.x && n.position.y === pos.y)) return n;
    moved = true;
    return { ...n, position: pos };
  });
  return moved ? next : base;
}

/**
 * How far this leaf's painting of the graph is shifted from the shared (store)
 * positions, used to place a NEW card in that leaf's own coordinate space.
 *
 * A leaf's `positions` map is a dense snapshot: the first drag in a pane seeds
 * every painted card (`seedNodePositions`), so a card the map lacks is not
 * "unmoved", it is unknown. `applyViewPositions` would paint such a card at the
 * shared store position, which is the PRIMARY view's coordinate, not a slot in
 * this leaf's arrangement (T-345, follow-up to T-030 / #205). Creation
 * therefore writes an entry per leaf, and this is the offset it translates by.
 *
 * The anchor is the card the new one was placed relative to (its parent, or the
 * card a new parent folder wraps): the leaf's offset for that card is applied
 * as a rigid translation, so the new card lands next to its anchor the way the
 * leaf paints it. With no mapped anchor (a root card, or a sparse map) the mean
 * offset over the ids both sides know stands in for it.
 *
 * `null` means "write nothing": a leaf that has no map, or one that derives its
 * own layout (the layout pass must place the card), or a map sharing no ids.
 */
export function offsetForNewCard(
  positions: Record<string, { x: number; y: number }> | undefined,
  storePositions: ReadonlyMap<string, { x: number; y: number }>,
  anchorId: string | null,
): { x: number; y: number } | null {
  if (!positions) return null;
  const anchor = anchorId ? positions[anchorId] : undefined;
  const anchorStore = anchorId ? storePositions.get(anchorId) : undefined;
  if (anchor && anchorStore) return { x: anchor.x - anchorStore.x, y: anchor.y - anchorStore.y };
  // ponytail: mean over every shared id, O(map size), creation-time only. A map
  // whose cards drifted apart pairwise would want a median; the seeded maps are
  // one rigid snapshot plus a few drags, where the mean is already exact for
  // the far more common anchored case above.
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (const id of Object.keys(positions)) {
    const stored = storePositions.get(id);
    if (!stored) continue;
    const pos = positions[id]!;
    sx += pos.x - stored.x;
    sy += pos.y - stored.y;
    n++;
  }
  return n === 0 ? null : { x: sx / n, y: sy / n };
}

/** A screen-to-flow point, tagged with the graph view whose canvas produced it. */
export interface ViewPoint {
  x: number;
  y: number;
  /** The leaf whose canvas measured this point (absent for store-space callers). */
  viewId?: string;
}

/**
 * Translate a point a canvas measured into the store's coordinate space.
 *
 * `screenToFlowPosition` answers in THAT canvas's flow space, and a pane with
 * its own `positions` map paints its cards elsewhere than the store has them,
 * so a drop or paste read straight off the canvas would place the card one
 * pane-offset away from the cursor (T-346). The inverse of the translation
 * `offsetForNewCard` applies, with the same mean-offset estimate: the pane's
 * cards are a snapshot plus drags, so the mean is the only cheap whole-view
 * answer. A pane without a map paints the store layout already, so its points
 * are store points and pass through untouched.
 */
export function storePositionFromView(
  point: { x: number; y: number },
  positions: Record<string, { x: number; y: number }> | undefined,
  storePositions: ReadonlyMap<string, { x: number; y: number }>,
): { x: number; y: number } {
  const offset = offsetForNewCard(positions, storePositions, null);
  return offset ? { x: point.x - offset.x, y: point.y - offset.y } : { x: point.x, y: point.y };
}

/**
 * Move a card this view does not pin out of a pinned card's way (T-349).
 *
 * A view that derives its own layout (a direction override, hide layers, a
 * collapsed folder) places a card its `positions` map lacks with the layout
 * pass, and that pass knows nothing about the cards the user dragged in this
 * view. So a freshly created card could land exactly on a card that was moved
 * elsewhere, and looked lost rather than placed.
 *
 * Only unpinned cards can move, and only when they actually overlap something.
 * After the batch creation writer every pane with a map pins what it holds, so
 * `unpinned` is normally empty and this returns `nodes` by identity: the pass
 * costs one lookup per card and nothing else. A card that does move lands clear
 * of the new obstacle too (`findClearSpot`, the same search creation uses), and
 * pinned cards never move: where the user put them is theirs.
 */
export function resolveUnpinnedOverlaps(
  nodes: FewerNode[],
  positions: Record<string, { x: number; y: number }> | undefined,
  fallback: { width: number; height: number } = { width: 240, height: 200 },
): FewerNode[] {
  if (!positions) return nodes;
  let unpinnedCount = 0;
  for (const n of nodes) if (!positions[n.id]) unpinnedCount++;
  if (unpinnedCount === 0) return nodes;

  const obstacles: { id: string; rect: ReturnType<typeof cardRect> }[] = nodes.map((n) => {
    const rect = cardRect(n, fallback);
    const pinned = positions[n.id];
    return { id: n.id, rect: pinned ? { ...rect, x: pinned.x, y: pinned.y } : rect };
  });
  let moved: Map<string, { x: number; y: number }> | null = null;
  for (const n of nodes) {
    if (positions[n.id]) continue;
    const rect = cardRect(n, fallback);
    const others = obstacles.filter((o) => o.id !== n.id).map((o) => o.rect);
    if (!others.some((r) => boxesOverlap(rect.x, rect.y, rect.w, rect.h, r))) continue;
    const spot = findClearSpot(rect.x, rect.y, rect.w, rect.h, others);
    moved = moved ?? new Map();
    moved.set(n.id, spot);
    // A later card must see where this one went, not where it used to be.
    obstacles.find((o) => o.id === n.id)!.rect = { ...rect, x: spot.x, y: spot.y };
  }
  if (!moved) return nodes;
  return nodes.map((n) => {
    const spot = moved!.get(n.id);
    return spot ? { ...n, position: spot } : n;
  });
}

// ── Resolution ──

/** Resolve a single setting: leaf override takes precedence over global. */
function pick<T>(leaf: T | undefined, global: T): T {
  return leaf !== undefined ? leaf : global;
}

/**
 * Merge per-leaf overrides with global defaults into a fully resolved object.
 * `global` is the current store snapshot of the global settings.
 * `allFileIds` is the list of all file node ids (passed from CanvasInner for
 * computing the effective hidden list).
 */
export function resolveViewSettings(
  byLeaf: Record<string, ViewSettings>,
  leafId: string | null | undefined,
  global: ResolvedViewSettings,
  globalHiddenIds?: string[],
  allFileIds?: string[],
  groups?: readonly Group[],
  /** Nodes + the store's other hide layers, so a view's own filters can
   *  REPLACE the global ones instead of adding to them (T-355). Omitted by
   *  callers that resolve from a snapshot: they keep the union as before. */
  filters?: ViewFilterContext,
): ResolvedViewSettings {
  const vs: ViewSettings = leafId && byLeaf[leafId] ? byLeaf[leafId] : {};
  const globalHidden = globalHiddenIds ?? global.hiddenIds;
  const replaced = filters
    ? replaceFilterLayers(filters.nodes, filters.edges, {
        hiddenIds: globalHidden,
        independentlyHiddenIds: filters.independentlyHiddenIds,
        autoHiddenIds: filters.autoHiddenIds,
        searchHiddenIds: filters.searchHiddenIds,
        categoryFilter: global.categoryFilter,
        tagFilter: global.tagFilter,
        maxDisplayDepth: global.maxDisplayDepth,
      }, {
        categoryFilter: vs.categoryFilter,
        tagFilter: vs.tagFilter,
        maxDisplayDepth: vs.maxDisplayDepth,
      })
    : null;
  const hidden = computeEffectiveHidden(
    replaced ?? globalHidden,
    vs.hideLayers,
    allFileIds ?? [],
  );
  // A collapsed group's members hide HERE too (T-164): derived from the leaf's
  // collapsed set (like collapsedFolderIds) instead of a hiddenIds write, so
  // collapse is per-view and "reveal" can reopen the group by editing one list.
  // Fast path: the union only runs for a view that actually collapses a group.
  const groupHidden = vs.collapsedGroupIds?.length
    ? collapsedGroupMembers(groups ?? [], vs.collapsedGroupIds)
    : [];
  const merged = groupHidden.length > 0 ? [...new Set([...hidden, ...groupHidden])] : hidden;
  return {
    showFiles: !vs.hideLayers?.filesBulkActive && global.showFiles,
    minimapHidden: pick(vs.minimapHidden, global.minimapHidden),
    edgeStyle: pick(vs.edgeStyle, global.edgeStyle),
    edgeAnimated: pick(vs.edgeAnimated, global.edgeAnimated),
    edgeAnimatedSelectedOnly: pick(vs.edgeAnimatedSelectedOnly, global.edgeAnimatedSelectedOnly),
    edgeStrokeStyle: pick(vs.edgeStrokeStyle, global.edgeStrokeStyle),
    edgeWidth: pick(vs.edgeWidth, global.edgeWidth),
    direction: pick(vs.direction, global.direction),
    positions: vs.positions,
    sortKey: pick(vs.sortKey, global.sortKey),
    sortDir: pick(vs.sortDir, global.sortDir),
    shynessScale: pick(vs.shynessScale, global.shynessScale),
    categoryFilter: pick(vs.categoryFilter, global.categoryFilter),
    tagFilter: pick(vs.tagFilter, global.tagFilter),
    maxDisplayDepth: pick(vs.maxDisplayDepth, global.maxDisplayDepth),
    hiddenIds: merged,
    // Shared empty list, not a fresh `[]`: a view with no collapsed folder must
    // not hand every consumer a new array identity each time this runs, the
    // canvas re-resolves it on every drag frame, and the collapsed ids are a dep
    // of the pill-geometry and card memos (#281).
    collapsedFolderIds: vs.collapsedFolderIds ?? EMPTY_IDS,
  };
}

/** Identity-stable stand-in for "this view has no collapsed folder". */
const EMPTY_IDS: string[] = [];

// ── Persistence ──

interface LayoutViewSettingsSnapshot {
  viewSettings: Record<string, ViewSettings>;
}

/** Keep only the string entries of a possibly-untrusted array (else empty). */
function stringIds(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((x: unknown) => typeof x === "string") : [];
}

/** Validate a folderId → hidden-descendant-ids map, dropping malformed entries. */
function sanitizeSubtrees(raw: unknown): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  if (raw && typeof raw === "object") {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (Array.isArray(v)) out[k] = stringIds(v);
    }
  }
  return out;
}

function sanitizeHideLayers(raw: unknown): HideLayers | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const obj = raw as Record<string, unknown>;
  return {
    individual: stringIds(obj.individual),
    subtrees: sanitizeSubtrees(obj.subtrees),
    filesBulkActive: obj.filesBulkActive === true,
    filesBulkExempt: stringIds(obj.filesBulkExempt),
  };
}

/**
 * Recognised simple fields and the `typeof` that admits them. Fields needing
 * their own sanitising step (hideLayers, collapsedFolderIds, positions) are
 * handled explicitly below. `showFiles` is the v1 spelling that
 * migrateLegacyHideLayers still reads straight off the raw object.
 *
 * Key order is the order the fields land in the collected object.
 */
const SIMPLE_FIELD_TYPES: Record<string, "boolean" | "string" | "number"> = {
  showFiles: "boolean", // v1 compat: migrated into hideLayers below
  minimapHidden: "boolean",
  edgeStyle: "string",
  edgeAnimated: "boolean",
  edgeAnimatedSelectedOnly: "boolean",
  edgeStrokeStyle: "string",
  edgeWidth: "number",
  direction: "string",
  // Per-leaf layout order + spacing (T-353): stored like the rest, so a pane
  // that sorts by size keeps doing so across a reload.
  sortKey: "string",
  sortDir: "string",
  shynessScale: "number",
};

/** Copy the recognised ViewSettings fields off a raw object, applying the
 *  v1→v2 migrations (legacy `showFiles` / `hiddenIds` → hide layers). */
function collectViewSettings(raw: unknown): ViewSettings {
  const out: Record<string, unknown> = {};
  const obj = raw as Record<string, unknown>;
  if (obj.hideLayers) out.hideLayers = sanitizeHideLayers(obj.hideLayers);
  for (const [field, type] of Object.entries(SIMPLE_FIELD_TYPES)) {
    if (typeof obj[field] === type) out[field] = obj[field];
  }
  // Per-view filters (T-355): arrays and a number, so they need their own rows.
  if (Array.isArray(obj.categoryFilter)) out.categoryFilter = stringIds(obj.categoryFilter);
  if (Array.isArray(obj.tagFilter)) out.tagFilter = stringIds(obj.tagFilter);
  if (typeof obj.maxDisplayDepth === "number") out.maxDisplayDepth = obj.maxDisplayDepth;
  if (Array.isArray(obj.collapsedFolderIds)) out.collapsedFolderIds = stringIds(obj.collapsedFolderIds);
  if (Array.isArray(obj.collapsedGroupIds)) out.collapsedGroupIds = stringIds(obj.collapsedGroupIds);
  if (obj.positions && typeof obj.positions === "object") out.positions = obj.positions;
  migrateLegacyHideLayers(out, obj);
  return out as ViewSettings;
}

/** Preserve legacy precedence: explicit layers, then showFiles, then hiddenIds. */
function migrateLegacyHideLayers(
  out: Record<string, unknown>,
  obj: Record<string, unknown>,
): void {
  // v1→v2 migration: convert legacy showFiles boolean to filesBulkActive layer
  if (!out.hideLayers && typeof obj.showFiles === "boolean") {
    out.hideLayers = { ...emptyHideLayers(), filesBulkActive: !obj.showFiles };
  }
  // v1→v2 migration: convert legacy hiddenIds to individual layer
  if (!out.hideLayers && Array.isArray(obj.hiddenIds)) {
    out.hideLayers = { ...emptyHideLayers(), individual: obj.hiddenIds as string[] };
  }
}

function sanitizeViewSettings(raw: unknown): ViewSettings {
  if (!raw || typeof raw !== "object") return {};
  return collectViewSettings(raw);
}

/** Create an empty HideLayers with all arrays empty and bulk inactive. */
export function emptyHideLayers(): HideLayers {
  return { individual: [], subtrees: {}, filesBulkActive: false, filesBulkExempt: [] };
}

/** Parse viewSettings from a layout storage value (v3 format). */

export function parseViewSettings(raw: unknown): Record<string, ViewSettings> {
  if (!raw || typeof raw !== "object") return {};
  const obj = raw as Record<string, unknown>;
  const out: Record<string, ViewSettings> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === "object" && v !== null) {
      const clean = sanitizeViewSettings(v);
      if (Object.keys(clean).length > 0) out[k] = clean;
    }
  }
  return out;
}

/** Merge two view settings maps (for v1/v2 migration into v3). */
export function mergeViewSettings(
  showFilesByLeaf: Record<string, boolean> | undefined,
  minimapHiddenByIds: Set<string> | undefined,
  viewSettings: Record<string, ViewSettings> | undefined,
): Record<string, ViewSettings> {
  const out: Record<string, ViewSettings> = { ...(viewSettings ?? {}) };
  // v1 migration: convert showFiles booleans to filesBulkActive layers
  if (showFilesByLeaf) {
    for (const [k, v] of Object.entries(showFilesByLeaf)) {
      if (!out[k]) out[k] = {};
      if (!out[k].hideLayers) out[k].hideLayers = { ...emptyHideLayers(), filesBulkActive: !v };
      else out[k].hideLayers!.filesBulkActive = !v;
    }
  }
  if (minimapHiddenByIds) {
    for (const id of minimapHiddenByIds) {
      if (!out[id]) out[id] = {};
      out[id].minimapHidden = true;
    }
  }
  return out;
}