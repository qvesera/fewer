import type { Node, Edge } from "@xyflow/react";
import type { Group } from "./groups";

/** A reusable label+color marker that can be assigned to any number of nodes. */
export interface Tag {
  id: string;
  label: string;
  /** Hex color (e.g. "#f87171"). Used for the assignment dot + the card ring. */
  color: string;
}

/** Type of filesystem entry */
export type EntryType = "folder" | "file";

/**
 * Symlink metadata captured at walk time. A link node keeps its honest
 * `type` (a link to a dir is a folder everywhere: counts, layout, sorting);
 * `data.symlink` carries everything that makes it a link.
 */
export interface SymlinkInfo {
  /** Raw readlink() value: may be relative ("../v012") or absolute. */
  target: string;
  /** Resolved absolute path of the target, when computable at walk time. */
  resolvedPath?: string;
  /** True when the resolved target lies inside the imported root: enables "Go to target". */
  insideTree?: boolean;
  /** Dangling link: the target does not exist on disk. */
  broken?: boolean;
  /** True when the walk recursed into the target's content ("follow" mode). */
  followed?: boolean;
}

/** Result status returned by `refreshFolderFromDisk`. */
export type RefreshStatus = "ok" | "no-handle" | "not-found" | "error";

/** Categories used for icon + color selection */
/**
 * File-type bucket a card carries (T-003: the studio set, geo through audio,
 * joins the original web-dev buckets). `image` keeps the web raster formats;
 * DCC formats land in `geo`, `texture`, `cache`, `scene`, `editorial` or
 * `audio`.
 */
export type FileCategory =
  | "code"
  | "config"
  | "image"
  | "document"
  | "archive"
  | "data"
  | "media"
  | "geo"
  | "texture"
  | "cache"
  | "scene"
  | "editorial"
  | "audio"
  | "binary"
  | "text";

export interface FewerNodeData {
  /** Display label (file/folder name) */
  label: string;
  /** Absolute path inside the loaded tree */
  path: string;
  /** Folder vs file */
  type: EntryType;
  /** File extension (e.g. "ts", "tsx"). Empty for folders. */
  extension?: string;
  /** High-level category for icon/color */
  category?: FileCategory;
  /** Approx size in bytes (files only) */
  size?: number;
  /** Frame sequence this card stands for (T-004); absent on ordinary files. */
  frames?: FrameSequence;
  /** Whether this entry is currently matched by the search query */
  highlighted?: boolean;
  /** Whether this entry is dimmed because it's NOT matched (search active) */
  dimmed?: boolean;
  /** Read-only flag derived from the tree */
  readonly?: boolean;
  /** Depth in the tree (0 = root) */
  depth?: number;
  /** Whether this node is the root of the loaded tree */
  isRoot?: boolean;
  /** Provider web URL for cloud-imported entries (open in a new tab) */
  webUrl?: string;
  /** Symlink metadata when this node is a symlink (see SymlinkInfo). */
  symlink?: SymlinkInfo;
  /** True when this node is an expanded archive (see TreeEntry.isArchive). */
  isArchive?: boolean;
  /** Layout direction stored at layout time, used by the node component */
  layoutDirection?: "TB" | "LR" | "RL" | "BT";
  isHorizontal?: boolean;
  /** Whether folder is collapsed */
  collapsed?: boolean;
  /** Parent node id (for tree navigation) */
  parentId?: string | null;
  /** Ids of tags assigned to this node (see src/lib/fewer/tags.ts). */
  tagIds?: string[];
  /**
   * Id of the card this one was duplicated from. The changes script uses it
   * to replay a duplicate as a real copy instead of an empty file.
   */
  copyOf?: string;
  /** Allow arbitrary extra fields (required by React Flow Node type) */
  [key: string]: unknown;
}

export type FewerNode = Node<FewerNodeData, "folder" | "file" | "groupPill">;
export type FewerEdge = Edge<{ label?: string; relation?: "link" }, "default" | "smoothstep" | "straight">;

export type LayoutDirection = "TB" | "LR" | "RL" | "BT";

export type EdgeStyle = "curved" | "angled" | "straight";
export type EdgeStrokeStyle = "solid" | "dashed" | "dotted";

/** Height a collapsed folder card renders at: one-line pill (canvas + export). */
export const COLLAPSED_PILL_HEIGHT = 38;

/** Row height for virtual-scrolling child lists inside folder cards. */
export const NODE_ITEM_HEIGHT = 28;

/**
 * SVG `stroke-dasharray` for a stroke style. Used for BOTH the plain edges and
 * the animated edges (which need an explicit pattern so the shared dash clock's
 * wrap distance is a common multiple of every period in play, see dashClock).
 */
export function edgeDashPattern(style: EdgeStrokeStyle): string | undefined {
  switch (style) {
    case "dashed": return "8 4";
    case "dotted": return "2 4";
    case "solid":
    default: return undefined;
  }
}

/**
 * The stroke style that stays readable against a view whose global edge style
 * is `style`: used for symlink edges so they never match their siblings.
 * Two dot-family styles (dashed vs dotted) are near-indistinguishable at
 * canvas zoom levels, so the mapping collapses to the solid↔dashed axis:
 * solid → dashed, dashed → solid, dotted → solid.
 */
export function contrastStroke(style: EdgeStrokeStyle): EdgeStrokeStyle {
  return style === "solid" ? "dashed" : "solid";
}

/**
 * React Flow edge renderer type for a Settings edge style. Single source of
 * truth shared by the graph and layout slices (curved → built-in "default"
 * renderer, angled → "smoothstep", straight → "straight").
 */
export function edgeTypeFromStyle(style: EdgeStyle): FewerEdge["type"] {
  switch (style) {
    case "curved": return "default";
    case "angled": return "smoothstep";
    case "straight": return "straight";
    default: return "default";
  }
}

export interface GraphSnapshot {
  nodes: FewerNode[];
  edges: FewerEdge[];
}

export interface DirectoryStats {
  totalFiles: number;
  totalFolders: number;
  totalSize: number;
  /** Nodes whose data.symlink is set (links to dirs count as folders, files as files). */
  totalSymlinks: number;
  byCategory: Record<FileCategory, number>;
  /** Sum of file sizes per category (same buckets as `byCategory`). */
  bytesByCategory: Record<FileCategory, number>;
}

export interface ExportSettings {
  format: "svg" | "png" | "json" | "csv" | "dot" | "script" | "changes" | "tree" | "fwr";
  quality: number; // 1-100
  transparentBackground: boolean;
  includeStats: boolean;
  includeBranding: boolean; // append "Created with fewer" credit / watermark
  /** "Export Changes": replay the edits as a script, include the deletions? */
  includeDeletions?: boolean;
}

/** A collapsed frame sequence (T-004): what one card stands for. */
export interface FrameSequence {
  /** "frame" for a plain counter, "udim" for a UDIM tile range (1001..1099). */
  kind: "frame" | "udim";
  /** First frame (or lowest tile) in the range. */
  start: number;
  /** Last frame (or highest tile) in the range. */
  end: number;
  /** Files the card stands for (end - start + 1 minus missing). */
  count: number;
  /** Numbers missing between start and end. */
  missing: number[];
  /** Digits as written (`0001` → 4), for the padded range label. */
  width: number;
}

/** A simplified serializable file-tree entry used to build the graph */
export interface TreeEntry {
  name: string;
  type: EntryType;
  size?: number;
  /**
   * Last-modified time in epoch milliseconds (UTC), when the source reports one
   * (T-424): the auto-index crawl reads the listing's date column, the
   * server-side walk could take it from stat. Absent means unknown, and
   * diffTrees never claims a change from a date only one side carries.
   */
  mtime?: number;
  children?: TreeEntry[];
  /** Set on a synthetic entry that stands for a whole frame sequence (T-004). */
  frames?: FrameSequence;
  /** File System Access handle (if loaded from disk) */
  fsHandle?: FileSystemHandle | null;
  /** Provider web URL for cloud-imported entries (open in a new tab) */
  webUrl?: string;
  /** Symlink metadata when this entry is a symlink (server-side walk only). */
  symlink?: SymlinkInfo;
  /**
   * True when this node is an archive whose listing was expanded into its
   * children (the "Look Inside Archives" import option). It renders as a
   * container but is NOT a directory on disk, so disk actions must be skipped.
   */
  isArchive?: boolean;
  /**
   * Bytes already in hand for this file (browser walkers only), so the
   * archive-expansion reader never has to re-acquire them. Transient: never
   * copied into graph nodes or serialized.
   */
  archiveBlob?: Blob;
  /**
   * True when the walk saw an `.obsidian` directory at the root (T-417). The
   * raw listing knows before the hidden-files filter drops it, so the vault
   * profile's "auto" decision reads this flag.
   */
  vaultDetected?: boolean;
  /**
   * Markdown text of a note, read by the server-side walk (the only channel
   * that has no File handle or Blob for the leaf). Transient, like
   * archiveBlob: the browser channels read the text through their own handle.
   */
  noteText?: string;
}

/** Optional File System Access handle stored on each node/item */
export interface FSHandle {
  /** directory or file handle from the File System Access API */
  handle?: FileSystemHandle;
  /** relative path from the root */
  relativePath?: string;
}

/** A single theme color: hex value + independent opacity (0..1). */
export interface CustomThemeColor {
  /** Hex color, e.g. "#fd7e14". */
  color: string;
  /** Opacity 0..1 applied to the color. */
  opacity: number;
  /**
   * Optional linear-gradient end color (hex). When set, this slot renders as a
   * linear gradient from `color` to `gradientTo` at `gradientAngle`; the CSS
   * variable for gradient-capable slots then exposes a companion `<var>-gradient`
   * custom property (the main var keeps its solid value so `background-color`
   * consumers like the minimap/SVG export stay intact).
   */
  gradientTo?: string | null;
  /** Gradient angle in degrees (0..360); only used when `gradientTo` is set. */
  gradientAngle?: number;
}

/**
 * Custom theme: structured color overrides with per-color opacity.
 * When themeMode === "custom", these values are injected as inline CSS variables
 * on document.documentElement.
 */
/**
 * Per-hierarchy-level card backgrounds (T-385). Index = level (0 is the top
 * level), and the last index is the overflow slot: it paints that level and
 * everything deeper. An absent (null / missing) slot falls back to the flat
 * `folderBg` / `fileBg`, so a theme that never set them looks exactly as it
 * did before.
 *
 * `auto` (T-410) generates every level from the flat body instead: level 0 is
 * the flat body itself and each level deeper keeps the hue while fading toward
 * the canvas (a gradient on the base is carried through and faded the same
 * way). Explicit slots in `folder` / `file` still win over the generated ones,
 * so a theme can run auto and pin single levels.
 */
export interface CardBgLevels {
  auto?: boolean;
  folder?: (CustomThemeColor | null)[];
  file?: (CustomThemeColor | null)[];
}

/** Editable per-level card background slots (T-385). The last one overflows:
 *  it paints that level and everything deeper. */
export const CARD_LEVEL_SLOTS = 5;

export interface CustomTheme {
  background: CustomThemeColor;
  defaultText: CustomThemeColor;
  subtleText: CustomThemeColor;
  itemHover: CustomThemeColor;
  handle: CustomThemeColor;
  edge: CustomThemeColor;
  // Outline around the currently selected node card
  selectRing: CustomThemeColor;
  // Folder-specific colors
  folderBg: CustomThemeColor;
  folderBorder: CustomThemeColor;
  folderText: CustomThemeColor;
  folderSubtleText: CustomThemeColor;
  folderIcon: CustomThemeColor;
  // File-specific colors
  fileBg: CustomThemeColor;
  fileBorder: CustomThemeColor;
  fileText: CustomThemeColor;
  fileSubtleText: CustomThemeColor;
  fileIcon: CustomThemeColor;
  // Optional per-level card backgrounds; absent means "use the flat body"
  cardBgByLevel?: CardBgLevels;
  // Legacy fields retained for runtime migration from old plain-string schema
  nodeBg?: string;
  nodeBorder?: string;
  headerBg?: string;
  headerText?: string;
  icon?: string;
  accent?: string;
}

export type ThemeMode = "light" | "dark" | "custom";

/** A custom theme the signed-in user has saved to their Supabase account. */
export interface SavedTheme {
  id: string;
  name: string;
  theme: CustomTheme;
  created_at: string;
  updated_at: string;
}


/** Metadata for each editable color slot. */
export interface ThemeColorMeta {
  key: keyof Omit<CustomTheme, "nodeBg" | "nodeBorder" | "headerBg" | "headerText" | "icon" | "accent" | "cardBgByLevel">;
  label: string;
  cssVar: string;
  description: string;
  defaultColor: string;
  defaultOpacity: number;
  /** Open Color palette used for this slot in the dark theme. */
  openColor: { family: string; index: number };
  /**
   * Companion CSS variable that receives the `linear-gradient(...)` form when
   * the slot has a `gradientTo`. Consumers opt in via
   * `background: var(<gradientCssVar>, var(<cssVar>))`. Absent on solid-only slots.
   */
  gradientCssVar?: string;
}

export const THEME_COLOR_META: ThemeColorMeta[] = [
  { key: "background", label: "Canvas Background", cssVar: "--fewer-background", gradientCssVar: "--fewer-background-gradient", description: "Graph canvas background", defaultColor: "#0b0b13", defaultOpacity: 1, openColor: { family: "black", index: 0 } },
  { key: "defaultText", label: "Primary Text", cssVar: "--fewer-text", description: "Node titles and file names", defaultColor: "#f8f9fa", defaultOpacity: 1, openColor: { family: "gray", index: 0 } },
  { key: "subtleText", label: "Secondary Text", cssVar: "--fewer-text-subtle", description: "Paths, sizes, and meta text", defaultColor: "#adb5bd", defaultOpacity: 1, openColor: { family: "gray", index: 5 } },
  { key: "itemHover", label: "Child Row Hover", cssVar: "--fewer-item-hover", description: "Hover background on folder children", defaultColor: "#adb5bd", defaultOpacity: 0.15, openColor: { family: "gray", index: 5 } },
  { key: "handle", label: "Connection Handle", cssVar: "--fewer-handle", description: "React Flow handle dots", defaultColor: "#868e96", defaultOpacity: 1, openColor: { family: "gray", index: 6 } },
  { key: "edge", label: "Connection Line", cssVar: "--fewer-edge", description: "Default card connections", defaultColor: "#adb5bd", defaultOpacity: 0.5, openColor: { family: "gray", index: 5 } },
  { key: "selectRing", label: "Selection Ring", cssVar: "--fewer-select-ring", description: "Outline around the selected card", defaultColor: "#22d3ee", defaultOpacity: 1, openColor: { family: "cyan", index: 6 } },
  { key: "folderBg", label: "Folder Body", cssVar: "--fewer-folder-bg", gradientCssVar: "--fewer-folder-bg-gradient", description: "Main folder card background", defaultColor: "#fd7e14", defaultOpacity: 0.12, openColor: { family: "orange", index: 6 } },
  { key: "folderText", label: "Folder Text", cssVar: "--fewer-folder-text", description: "Folder title text", defaultColor: "#1e293b", defaultOpacity: 1, openColor: { family: "gray", index: 8 } },
  { key: "folderSubtleText", label: "Folder Secondary", cssVar: "--fewer-folder-subtle-text", description: "Folder path and footer text", defaultColor: "#adb5bd", defaultOpacity: 1, openColor: { family: "gray", index: 5 } },
  { key: "folderIcon", label: "Folder Icon", cssVar: "--fewer-folder-icon", description: "Folder/root icon color", defaultColor: "#ffa94d", defaultOpacity: 1, openColor: { family: "orange", index: 4 } },
  { key: "fileBg", label: "File Body", cssVar: "--fewer-file-bg", gradientCssVar: "--fewer-file-bg-gradient", description: "File card background", defaultColor: "#be4bdb", defaultOpacity: 0.18, openColor: { family: "grape", index: 6 } },
  { key: "fileText", label: "File Text", cssVar: "--fewer-file-text", description: "File name text", defaultColor: "#f8f9fa", defaultOpacity: 1, openColor: { family: "gray", index: 0 } },
  { key: "fileSubtleText", label: "File Secondary", cssVar: "--fewer-file-subtle-text", description: "File extension and size text", defaultColor: "#adb5bd", defaultOpacity: 1, openColor: { family: "gray", index: 5 } },
  { key: "fileIcon", label: "File Icon", cssVar: "--fewer-file-icon", description: "File type icon color", defaultColor: "#e599f7", defaultOpacity: 1, openColor: { family: "grape", index: 4 } },
];

/** Default custom theme (Open Color gray + orange + grape palette) */
export const DEFAULT_CUSTOM_THEME: CustomTheme = Object.fromEntries(
  THEME_COLOR_META.map((m) => [m.key, { color: m.defaultColor, opacity: m.defaultOpacity }]),
) as unknown as CustomTheme;

/**
 * Operation-based history: each undo/redo step stores a diff instead of
 * cloning the full nodes/edges arrays. This is critical for 10K+ node graphs.
 */
export interface AddNodeOp {
  type: "add-node";
  node: FewerNode;
  edge: FewerEdge | null;
}

export interface RemoveNodeOp {
  type: "remove-node";
  node: FewerNode;
  edge: FewerEdge | null;
  children: FewerNode[];
  childEdges: FewerEdge[];
}

export interface MoveNodeOp {
  type: "move-node";
  nodeId: string;
  from: { parentId: string | null; x: number; y: number };
  to: { parentId: string | null; x: number; y: number };
}

export interface RenameOp {
  type: "rename";
  nodeId: string;
  oldLabel: string;
  newLabel: string;
}

export interface BulkImportOp {
  type: "bulk-import";
  nodes: FewerNode[];
  edges: FewerEdge[];
}

export interface ToggleCollapseOp {
  type: "toggle-collapse";
  nodeId: string;
  wasCollapsed: boolean;
}

/** Auxiliary graph/view state some ops must restore on undo/redo (beyond nodes+edges). */
export interface ViewState {
  hiddenIds: string[];
  showFiles: boolean;
  maxDisplayDepth: number;
  autoHideThreshold: number;
  autoHiddenIds: string[];
  /** Active file-type filters (OR semantics; empty = no filter). Restored with the view state. */
  categoryFilter: FileCategory[];
  /** Ids that the category filter added to hiddenIds in this view state. */
  categoryHiddenIds: string[];
  /** Ids the user hid directly (toggleHidden / hideSelected roots), 
   *  showSubtree must not reveal them or their descendants. */
  independentlyHiddenIds: string[];
  /** Active tag filter (tag ids) and the ids it added to hiddenIds, so undo
   *  also turns the filter chip off instead of leaving it stale. Optional:
   *  ops cached before the tag layer was recorded carry no tag state to
   *  restore, and a missing key is skipped rather than treated as empty. */
  tagFilter?: string[];
  tagFilterHiddenIds?: string[];
  /** Tag registry (id → Tag) as it stood for this snapshot. Optional and set
   *  only by ops that change the registry (deleteTag): the rest of the ops skip
   *  the key, so undoing an unrelated view-state op can never resurrect or drop
   *  a tag. A missing key is skipped rather than treated as "no tags". */
  tags?: Tag[];
  /** Canvas groups (T-124) as they stood for this snapshot. Optional for the
   *  same reason as `tags`: only ops that change the group list carry the key,
   *  so undoing an unrelated op can neither drop a group nor invent one. */
  groups?: Group[];
}

/** Any group mutation (create / rename / note / membership / collapse / delete).
 *  Undo restores `before`, redo re-applies `after`. Groups carry their own
 *  before/after (like `view-state`), so the node tables treat the op as a
 *  passthrough: collapsing also toggles `hiddenIds`, which the same snapshot
 *  restores. */
export interface GroupsOp {
  type: "groups";
  before: ViewState;
  after: ViewState;
}

/** Delete/cut a node + its subtree. Undo restores them. */
export interface RemoveSubtreeOp {
  type: "remove-subtree";
  node: FewerNode;
  edge: FewerEdge | null;
  children: FewerNode[];
  childEdges: FewerEdge[];
  before: ViewState;
  after: ViewState;
}

/** Connect two nodes (add edge + rewrite child/descendant paths). Undo removes edge + restores paths. */
export interface ConnectOp {
  type: "connect";
  edge: FewerEdge;
  prevPaths: { nodeId: string; path: string }[];
  nextPaths: { nodeId: string; path: string }[];
}

/** Delete edges / remove edges from a handle. Undo re-adds them and restores paths. */
export interface RemoveEdgesOp {
  type: "remove-edges";
  edges: FewerEdge[];
  /** Path rewrites caused by unparenting (child + descendants). Undo restores prevPath. */
  pathChanges?: { nodeId: string; prevPath: string; nextPath: string }[];
}

/** Node drag (single or multi-selection). Undo restores original positions. */
export interface MovePositionsOp {
  type: "move-positions";
  moves: { nodeId: string; from: { x: number; y: number }; to: { x: number; y: number } }[];
  /**
   * Canvas that recorded the drag. A leaf canvas keeps per-view positions
   * (`viewSettings[leafId].positions`) and never writes shared `nodes[].position`,
   * so undo/redo of a tagged op must leave the shared positions alone, they are
   * the layout seed every view without a map of its own renders from, and
   * relocating them smuggles this view's private coordinates into those views.
   *
   * Untagged ops (legacy history, drags on a canvas without a leaf) keep
   * relocating shared nodes: those drags really did move them.
   */
  leafId?: string;
}

/** Node resize. Undo restores original dimensions. */
export interface ResizeOp {
  type: "resize";
  changes: { nodeId: string; from: { w: number; h: number }; to: { w: number; h: number } }[];
}

export interface CollapseBatchOp {
  type: "collapse-batch";
  changes: { nodeId: string; wasCollapsed: boolean; willCollapse: boolean }[];
}

/** Per-node `tagIds` rewrite (assign / unassign / strip-on-delete).
 *  Undo restores `from` on each listed node, redo re-applies `to`. */
export interface SetNodeTagsOp {
  type: "set-node-tags";
  changes: { nodeId: string; from: string[]; to: string[] }[];
}

/** Pure view-state change (hide/show, show-files, max-depth, auto-hide-threshold). */
export interface ViewStateOp {
  type: "view-state";
  before: ViewState;
  after: ViewState;
  /** When set, the patch lands on THAT view's settings instead of the store's
   *  global fields (T-355: a per-view filter change undoes in its own pane). */
  leafId?: string;
}

/**
 * Clear Canvas (T-383). Wiping the whole canvas is ONE undo step, but the graph
 * it removed is far too big to ride inside a history entry (the stacks are
 * persisted to sessionStorage and capped at 50 steps). The op therefore carries
 * only the id of the local snapshot the clear saved; the store's history slice
 * resolves it from the in-process snapshot registry and applies the whole-state
 * restore itself. The node/edge tables treat it as a passthrough.
 */
export interface ClearCanvasOp {
  type: "clear-canvas";
  snapshotId: string;
}

/** Replace a folder's on-disk subtree after a re-scan.
 *  Undo restores the pre-refresh children; redo re-applies the new ones.
 *  The folder node itself (nodeId) is never part of oldNodes/newNodes. */
export interface RefreshSubtreeOp {
  type: "refresh-subtree";
  nodeId: string;
  /** Descendants of the folder before the refresh (for undo). */
  oldNodes: FewerNode[];
  oldEdges: FewerEdge[];
  /** Descendants of the folder after the refresh (for redo). */
  newNodes: FewerNode[];
  newEdges: FewerEdge[];
  before: ViewState;
  after: ViewState;
}

/**
 * A card that changed shape: a folder COMPRESSED into an archive, or an
 * archive EXTRACTED into a folder. The whole subtree travels with it, so
 * every changed path is recorded once: undo restores the paths and the flag.
 */
export interface ArchiveToggleOp {
  type: "archive-toggle";
  nodeId: string;
  wasArchive: boolean;
  willArchive: boolean;
  wasLabel: string;
  willLabel: string;
  paths: { nodeId: string; from: string; to: string }[];
}

export type HistoryOp =
  | AddNodeOp
  | RemoveNodeOp
  | MoveNodeOp
  | RenameOp
  | BulkImportOp
  | ToggleCollapseOp
  | RemoveSubtreeOp
  | ConnectOp
  | RemoveEdgesOp
  | MovePositionsOp
  | ResizeOp
  | CollapseBatchOp
  | SetNodeTagsOp
  | RefreshSubtreeOp
  | ArchiveToggleOp
  | GroupsOp
  | ViewStateOp
  | ClearCanvasOp;

/**
 * Separate store for FileSystem handles: these are live browser API objects
 * that are not serializable and bloat memory when stored on every node.
 * Using a WeakMap-like Map keyed by nodeId keeps them out of the main store.
 */
export const fsHandleStore = new Map<string, FileSystemHandle | null>();
