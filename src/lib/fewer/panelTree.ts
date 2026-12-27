/**
 * Binary split tree for Blender-style panel areas.
 * DOM-free, unit-testable with bun test.
 *
 * The workspace is a tree of splits (horizontal or vertical) whose leaves are
 * PanelArea nodes. The main graph canvas is a leaf: it can be split into
 * multiple side-by-side viewports of the same data.
 */
// ─ Area primitives ─
// Declared here, in the base module of the split-tree data structure, so that
// panelLayout depends on panelTree and not the reverse. (They used to live in
// panelLayout, which made the two modules import each other.)

export type AreaEditor =
  | "graph"
  | "file"
  | "directories"
  | "layout"
  | "hidden"
  | "tags"
  | "rules"
  | "analytics";

export interface PanelArea {
  id: string;
  width: number;
  editor: AreaEditor;
}

export const DEFAULT_SECTION_WIDTH = 280;
export const DEFAULT_GRAPH_WIDTH = 480;

/** Preferred smallest a pane may get when the tree is laid out (px for columns,
 *  px for rows). Panes keep these when the workspace can fit them; a layout too
 *  crowded for that scales them down proportionally (see dockMinWidthVar) so the
 *  tree always ends at the workspace edge instead of overflowing it. */
export const MIN_PANE_WIDTH = 200;
export const MIN_PANE_HEIGHT = 140;

/** Width of a split divider (`w-1` / `h-1` in TreeRenderer), counted into the
 *  minimum-size maths so the sum of child minimums plus dividers fits exactly. */
export const DIVIDER_SIZE = 4;

/** The four edges of a leaf a dragged sidebar section can dock onto. */
export type DockEdge = "left" | "right" | "top" | "bottom";

let _counter = 0;
/** Globally unique id for areas (works across SSR: increments only in browser). */
export function generateAreaId(): string {
  return `area-${Date.now()}-${++_counter}`;
}

/** Create a new PanelArea with sane defaults for the editor type. */
export function createArea(editor: AreaEditor, width?: number): PanelArea {
  return {
    id: generateAreaId(),
    width: width ?? (editor === "graph" ? DEFAULT_GRAPH_WIDTH : DEFAULT_SECTION_WIDTH),
    editor,
  };
}

// ── Node types ──

export interface PanelLeaf {
  kind: "leaf";
  area: PanelArea;
  primary?: boolean;
}

export interface PanelSplit {
  kind: "split";
  dir: "h" | "v";
  ratio: number;
  first: PanelNode;
  second: PanelNode;
}

export type PanelNode = PanelLeaf | PanelSplit;

// ── Guards ──

export const isLeaf = (n: PanelNode): n is PanelLeaf => n.kind === "leaf";
export const isSplit = (n: PanelNode): n is PanelSplit => n.kind === "split";

// ── Ratio clamping ──

const MIN_RATIO = 0.15;
const MAX_RATIO = 0.85;
export const clampRatio = (r: number) => Math.max(MIN_RATIO, Math.min(MAX_RATIO, r));

// ── Constructors ──

export function defaultTree(): PanelLeaf {
  return { kind: "leaf", area: createArea("graph"), primary: true };
}

export function makeLeaf(area: PanelArea, primary?: boolean): PanelLeaf {
  return { kind: "leaf", area, primary };
}

export function makeSplit(dir: "h" | "v", first: PanelNode, second: PanelNode, ratio = 0.5): PanelSplit {
  return { kind: "split", dir, ratio: clampRatio(ratio), first, second };
}

// ── Tree queries ──

export function leafList(root: PanelNode): PanelLeaf[] {
  const out: PanelLeaf[] = [];
  (function walk(n: PanelNode) {
    if (isLeaf(n)) { out.push(n); return; }
    walk(n.first); walk(n.second);
  })(root);
  return out;
}

export function findLeaf(root: PanelNode, id: string): PanelLeaf | null {
  if (isLeaf(root)) return root.area.id === id ? root : null;
  return findLeaf(root.first, id) ?? findLeaf(root.second, id);
}

export const leafCount = (root: PanelNode): number =>
  isLeaf(root) ? 1 : leafCount(root.first) + leafCount(root.second);

export const hasLeaf = (root: PanelNode, id: string) => findLeaf(root, id) !== null;

export function getPrimary(root: PanelNode): PanelLeaf | null {
  for (const l of leafList(root)) if (l.primary) return l;
  return null;
}

export function sectionsDockedInTree(root: PanelNode): Set<string> {
  const s = new Set<string>();
  for (const l of leafList(root)) if (l.area.editor !== "graph") s.add(l.area.editor);
  return s;
}

// ── Internal helpers ──

function patchLeaf(root: PanelNode, id: string, patch: (l: PanelLeaf) => PanelLeaf): PanelNode {
  if (isLeaf(root)) return root.area.id === id ? patch(root) : root;
  const f = patchLeaf(root.first, id, patch);
  const s = patchLeaf(root.second, id, patch);
  return f === root.first && s === root.second ? root : { ...root, first: f, second: s };
}

function replaceChild(root: PanelNode, leafId: string, replacement: PanelNode): PanelNode {
  if (isLeaf(root)) return root.area.id === leafId ? replacement : root;
  const f = replaceChild(root.first, leafId, replacement);
  if (f !== root.first) return { ...root, first: f };
  const s = replaceChild(root.second, leafId, replacement);
  if (s !== root.second) return { ...root, second: s };
  return root;
}

// ── Set leaf editor ──

export function setLeafEditor(root: PanelNode, id: string, editor: AreaEditor): PanelNode {
  const target = findLeaf(root, id);
  if (!target || target.primary) return root;
  return patchLeaf(root, id, (l) => ({ ...l, area: { ...l.area, editor } }));
}

// ── Split a leaf ──

/**
 * Split a leaf in two. Existing leaf keeps position; new sibling appears beside
 * or above it. `dir` = "h" → side-by-side. `side` = "end" (default) places the
 * new sibling after the target (right / bottom); `side` = "start" places it
 * before (left / top). `ratio` is the first child's share in both cases, so
 * the divider always tracks the pointer. `editor` is the new sibling's editor
 * (default: the target's, which is what the corner grip expects).
 */
export function splitLeaf(
  root: PanelNode,
  targetId: string,
  dir: "h" | "v",
  ratio = 0.5,
  side: "start" | "end" = "end",
  editor?: AreaEditor,
): PanelNode {
  const target = findLeaf(root, targetId);
  if (!target) return root;
  const sibling: PanelLeaf = { kind: "leaf", area: createArea(editor ?? target.area.editor) };
  const first = side === "start" ? sibling : { ...target };
  const second = side === "start" ? { ...target } : sibling;
  const splitNode = makeSplit(dir, first, second, ratio);
  if (isLeaf(root) && root.area.id === targetId) return splitNode;
  return replaceChild(root, targetId, splitNode);
}

// ── Dock a dragged section onto a leaf edge ──

/**
 * Dock `editor` on one edge of the target leaf: `left`/`right` split that leaf
 * horizontally, `top`/`bottom` vertically, and the new pane is the first child
 * for left/top. Only the target leaf is split, so the open-leaf order is kept
 * and no unrelated column changes size. `newShare` is the new pane's share of
 * the target leaf (clamped like any split ratio); the default matches the
 * top-level dock share the sidebar drag used before (0.3).
 */
export function dockLeaf(
  root: PanelNode,
  targetId: string,
  edge: DockEdge,
  editor: AreaEditor,
  opts: { newShare?: number } = {},
): PanelNode {
  const target = findLeaf(root, targetId);
  if (!target) return root;
  const dir: "h" | "v" = edge === "left" || edge === "right" ? "h" : "v";
  const side: "start" | "end" = edge === "left" || edge === "top" ? "start" : "end";
  const share = clampRatio(opts.newShare ?? 0.3);
  const ratio = side === "end" ? 1 - share : share;
  return splitLeaf(root, targetId, dir, ratio, side, editor);
}

/**
 * Which edge of a leaf a pointer is docking onto. Normalised distance to the
 * four edges (so a wide pane and a tall one behave alike); `null` inside the
 * central band (nothing happens there, an accidental pass-over never splits).
 */
export function dockEdgeAtPoint(
  clientX: number,
  clientY: number,
  rect: { left: number; right: number; top: number; bottom: number },
  band = 0.25,
): DockEdge | null {
  const width = rect.right - rect.left;
  const height = rect.bottom - rect.top;
  if (width <= 0 || height <= 0) return null;
  const distances: [DockEdge, number][] = [
    ["left", (clientX - rect.left) / width],
    ["right", (rect.right - clientX) / width],
    ["top", (clientY - rect.top) / height],
    ["bottom", (rect.bottom - clientY) / height],
  ];
  const nearest = distances.reduce((a, b) => (b[1] < a[1] ? b : a));
  return nearest[1] <= band ? nearest[0] : null;
}

/** The preview band for an edge: a strip of the leaf on that side. */
export function dockBandRect(
  edge: DockEdge,
  rect: { left: number; right: number; top: number; bottom: number },
  band = 0.25,
): { left: number; top: number; width: number; height: number } {
  const width = rect.right - rect.left;
  const height = rect.bottom - rect.top;
  if (edge === "left") return { left: rect.left, top: rect.top, width: width * band, height };
  if (edge === "right") {
    return { left: rect.right - width * band, top: rect.top, width: width * band, height };
  }
  if (edge === "top") return { left: rect.left, top: rect.top, width, height: height * band };
  return { left: rect.left, top: rect.bottom - height * band, width, height: height * band };
}

// ── Minimum sizes: cumulative per subtree, bounded by the workspace ──

export interface DockGrid {
  /** Most panes side by side anywhere in the tree. */
  cols: number;
  /** Most panes stacked anywhere in the tree. */
  rows: number;
}

/**
 * The guillotine grid of a tree: a leaf is 1x1, an h split adds its children's
 * columns and keeps the taller row count, a v split adds rows and keeps the
 * wider column count. Dividers along a run always number count - 1, which is
 * why the minimum-size maths only needs these two numbers.
 */
export function dockGrid(node: PanelNode): DockGrid {
  if (isLeaf(node)) return { cols: 1, rows: 1 };
  const a = dockGrid(node.first);
  const b = dockGrid(node.second);
  return node.dir === "h"
    ? { cols: a.cols + b.cols, rows: Math.max(a.rows, b.rows) }
    : { cols: Math.max(a.cols, b.cols), rows: a.rows + b.rows };
}

/**
 * One pane's smallest width, as a CSS expression: the preferred minimum while
 * it fits, else the workspace split by the column count (minus the dividers),
 * so the minimums always sum to about `100cqi - DIVIDER_SIZE`. `cqi` resolves
 * against the workspace, which TreeRenderer makes a size container.
 */
export function dockMinWidthVar(cols: number): string {
  const c = Math.max(1, cols);
  return `min(${MIN_PANE_WIDTH}px, calc(100cqi / ${c} - ${DIVIDER_SIZE}px))`;
}

/** Same as dockMinWidthVar for stacked rows (`cqb` = workspace height). */
export function dockMinHeightVar(rows: number): string {
  const r = Math.max(1, rows);
  return `min(${MIN_PANE_HEIGHT}px, calc(100cqb / ${r} - ${DIVIDER_SIZE}px))`;
}

/**
 * A subtree's smallest width as a CSS expression, `cols` panes side by side:
 * `cols * min + (cols - 1) * divider`. Every split child carries its subtree
 * minimum (not just a leaf's), so a nested split can never demand more than the
 * flexbox gave its parent wrapper and overflow the workspace.
 */
export function dockSubtreeMinWidth(cols: number): string {
  const c = Math.max(1, cols);
  return c === 1
    ? "var(--dock-min-w)"
    : `calc(${c} * var(--dock-min-w) + ${(c - 1) * DIVIDER_SIZE}px)`;
}

/** Same as dockSubtreeMinWidth for `rows` stacked panes. */
export function dockSubtreeMinHeight(rows: number): string {
  const r = Math.max(1, rows);
  return r === 1
    ? "var(--dock-min-h)"
    : `calc(${r} * var(--dock-min-h) + ${(r - 1) * DIVIDER_SIZE}px)`;
}

// ── Join (remove) a leaf ──

/** Replace a specific split node anywhere in the tree with a new subtree. */
function replaceSplitNode(root: PanelNode, split: PanelSplit, replacement: PanelNode): PanelNode {
  if (root === split) return replacement;
  if (isLeaf(root)) return root;
  const f = replaceSplitNode(root.first, split, replacement);
  const s = replaceSplitNode(root.second, split, replacement);
  if (f === root.first && s === root.second) return root;
  return { ...root, first: f, second: s };
}

/**
 * Remove a leaf: its sibling subtree takes over the parent split's space.
 * Cannot remove the last leaf. Cannot remove a primary leaf unless another
 * primary exists elsewhere.
 */
export function joinLeaf(root: PanelNode, targetId: string): PanelNode {
  const target = findLeaf(root, targetId);
  if (!target) return root;
  if (isLeaf(root) && root.area.id === targetId) return root;

  const parent = findParentSplit(root, targetId);
  if (!parent) return root;

  const targetIsFirst = isLeaf(parent.first) && parent.first.area.id === targetId;
  const sibling = targetIsFirst ? parent.second : parent.first;

  if (target.primary) {
    const siblingHasPrimary = isLeaf(sibling) ? !!sibling.primary : getPrimary(sibling) !== null;
    if (!siblingHasPrimary) return root;
  }
  // Replace the parent split with the sibling, collapses the split
  return replaceSplitNode(root, parent, sibling);
}

export function findParentSplit(root: PanelNode, childId: string): PanelSplit | null {
  if (isLeaf(root)) return null;
  if (
    (isLeaf(root.first) && root.first.area.id === childId) ||
    (isLeaf(root.second) && root.second.area.id === childId)
  ) return root;
  return findParentSplit(root.first, childId) ?? findParentSplit(root.second, childId);
}

// ── Adjust split ratio (divider drag) ──

export function setDividerRatio(
  root: PanelNode,
  firstId: string,
  secondId: string,
  ratio: number,
): PanelNode {
  if (isLeaf(root)) return root;
  if (hasLeaf(root.first, firstId) && hasLeaf(root.second, secondId)) {
    return { ...root, ratio: clampRatio(ratio) };
  }
  if (hasLeaf(root.first, secondId) && hasLeaf(root.second, firstId)) {
    return { ...root, ratio: clampRatio(1 - ratio) };
  }
  const f = setDividerRatio(root.first, firstId, secondId, ratio);
  const s = setDividerRatio(root.second, firstId, secondId, ratio);
  return f === root.first && s === root.second ? root : { ...root, first: f, second: s };
}

// ── Serialization ──

export function serializeTree(root: PanelNode): object {
  if (isLeaf(root)) return { kind: "leaf", area: root.area, primary: root.primary };
  return { kind: "split", dir: root.dir, ratio: root.ratio, first: serializeTree(root.first), second: serializeTree(root.second) };
}

// Every non-graph editor the tree can hold. Kept in step with AreaEditor:
// parseTree drops the whole layout when one leaf names an editor it does not
// know, so a missing id silently resets saved workspaces.
const VALID_EDITORS: Set<string> = new Set([
  "graph", "file", "directories", "layout", "hidden", "tags", "rules", "analytics",
]);

/**
 * Editors that used to be their own section and now fold into another one:
 * a stored workspace naming one opens the surviving panel instead of being
 * dropped (`parseTree` rejects a layout with an unknown editor). Connection
 * Style moved into Layout, Disk Usage into Graph Stats, and Gallery and
 * Recently Deleted into the Saved pane (T-412).
 */
const LEGACY_EDITORS: Record<string, AreaEditor> = {
  edges: "layout",
  usage: "analytics",
  gallery: "directories",
  deleted: "directories",
};

function parseNode(v: unknown): PanelNode | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (o.kind === "leaf") {
    const a = o.area as Record<string, unknown> | undefined;
    if (!a || typeof a !== "object") return null;
    if (typeof a.id !== "string" || typeof a.width !== "number" || typeof a.editor !== "string") return null;
    const editor = LEGACY_EDITORS[a.editor] ?? a.editor;
    if (!VALID_EDITORS.has(editor)) return null;
    return { kind: "leaf", area: { id: a.id, width: a.width, editor: editor as AreaEditor }, primary: !!o.primary };
  }
  if (o.kind === "split") {
    const first = parseNode(o.first);
    const second = parseNode(o.second);
    if (!first || !second) return null;
    return { kind: "split", dir: o.dir === "v" ? "v" : "h", ratio: clampRatio(typeof o.ratio === "number" ? o.ratio : 0.5), first, second };
  }
  return null;
}

export const parseTree = (v: unknown): PanelNode | null => {
  const parsed = parseNode(v);
  if (!parsed) return null;
  return dedupeLeafIds(parsed);
};

// ── Deduplicate leaf ids + ensure primary exists ──

export function dedupeLeafIds(root: PanelNode): PanelNode {
  const seen = new Set<string>();
  let hadDupe = false;
  const walk = (n: PanelNode): PanelNode => {
    if (isLeaf(n)) {
      if (seen.has(n.area.id)) {
        hadDupe = true;
        return { ...n, area: { ...n.area, id: generateAreaId() } };
      }
      seen.add(n.area.id);
      return n;
    }
    const f = walk(n.first);
    const s = walk(n.second);
    return f === n.first && s === n.second ? n : { ...n, first: f, second: s };
  };
  let out = walk(root);
  // Ensure a primary leaf exists: promote the first graph leaf if missing
  if (!getPrimary(out)) {
    const graphLeaf = leafList(out).find((l) => l.area.editor === "graph");
    if (graphLeaf) out = patchLeaf(out, graphLeaf.area.id, (l) => ({ ...l, primary: true }));
  }
  // The primary leaf is always the main graph viewport: pin its editor to graph.
  const primary = getPrimary(out);
  if (primary && primary.area.editor !== "graph") {
    out = patchLeaf(out, primary.area.id, (l) => ({ ...l, area: { ...l.area, editor: "graph" } }));
  }
  return out;
}

// ── v1 migration ──

export function migrateV1ToTree(data: Record<string, unknown>): PanelNode {
  const leftAreas = (Array.isArray(data.leftAreas) ? data.leftAreas : []) as PanelArea[];
  const rightAreas = (Array.isArray(data.rightAreas) ? data.rightAreas : []) as PanelArea[];
  let tree: PanelNode = { kind: "leaf", area: createArea("graph"), primary: true };
  for (const a of leftAreas) tree = makeSplit("h", makeLeaf(a), tree, 0.25);
  for (const a of rightAreas) tree = makeSplit("h", tree, makeLeaf(a), 0.75);
  return tree;
}

/** The view a filter change should land on: the active leaf, if it is a real
 *  pane (a stale activeLeafId from a closed pane falls back to the store). */
export function activeLeafTarget(state: { activeLeafId?: string | null; panelTree?: unknown }): string | null {
  const leafId = (state.activeLeafId ?? null) as string | null;
  if (!leafId) return null;
  return hasLeaf(state.panelTree as PanelNode, leafId) ? leafId : null;
}

/** Per-view filter keys a write can land on. */
export type FilterWriteKey = "categoryFilter" | "tagFilter";

/**
 * The view a category/tag filter write lands on.
 *
 * The active leaf when there is a live one (T-355: the pane filters on its own).
 * With no active leaf the store's own layer is what every pane reads, so the
 * write stays there, with one exception: a primary pane that already carries a
 * restored per-view override (a reload, or a keyboard-only session). That
 * override REPLACES the store layer in the pane the user is looking at, so a
 * store-layer write would be invisible; the edit goes to that pane instead, so
 * what the chips and the stats show is always what the next click changes.
 */
export function filterWriteTarget(
  state: {
    activeLeafId?: string | null;
    panelTree?: unknown;
    viewSettings?: Record<string, { categoryFilter?: string[]; tagFilter?: string[] } | undefined>;
  },
  key: FilterWriteKey,
): string | null {
  const active = activeLeafTarget(state);
  if (active) return active;
  const tree = state.panelTree as PanelNode | undefined;
  const primary = tree ? getPrimary(tree)?.area.id ?? null : null;
  if (!primary) return null;
  return state.viewSettings?.[primary]?.[key] !== undefined ? primary : null;
}
