import {
  NODE_ITEM_HEIGHT,
  CARD_LEVEL_SLOTS,
  edgeDashPattern,
  type FewerNode,
  type FewerEdge,
  type FileCategory,
  type LayoutDirection,
} from "./types";
import { cardSize } from "./cardSize";
import { sortedChildRows } from "./nodeDisplay";
import { formatBytes as formatSize } from "./bytes";
import { isGroupPillNodeId } from "./groupLayout";
import { plural } from "./plural";
import { formatBytes } from "./bytes";
import { maxVisibleRows } from "./visibleRange";
import { symlinkBadgeText } from "./symlinkDisplay";
import { frameBadgeText } from "./naming";
import {
  getBezierPath,
  getSmoothStepPath,
  getStraightPath,
  Position,
} from "@xyflow/react";
import { FEWER_HOME_URL } from "./branding";
import { colorForTag, tagRingColors, TAG_RING_CAP, TAG_RING_WIDTH, type Tag } from "./tags";
import { lumaHex } from "./themeColors";
import { cardLevelVar, cardLevelsOf, cardFillFrom, levelInkFromPalette } from "./cardLevels";
import { ancestorPathHighlight, buildTreeLookups } from "./edgeHighlight";

/* -------------------------------------------------------------------------- */
/*  graphRenderer.ts - faithful vector scene builder for PNG/SVG export.      */
/*  Draws what the canvas actually renders: theme colors (CSS vars), real     */
/*  node dimensions, per-style edge geometry (curved/angled/straight),        */
/*  selection glow, search highlight/dim, folder child rows + footer.         */
/*  Pure function => unit-testable in bun without a DOM.                      */
/* -------------------------------------------------------------------------- */

export interface RenderPalette {
  background: string;
  text: string;
  subtle: string;
  edge: string;
  selectRing: string;
  folderBg: string;
  folderBorder: string;
  folderText: string;
  folderSubtle: string;
  folderIcon: string;
  fileBg: string;
  fileBorder: string;
  fileText: string;
  fileSubtle: string;
  fileIcon: string;
  /** Per-level card bodies (T-385), index = level slot; absent means the theme
   *  sets no level color and every card keeps `folderBg` / `fileBg`. */
  folderBgLevels?: string[];
  fileBgLevels?: string[];
  /** True while a custom theme is active: the canvas derives per-card ink there
   *  (text, icons, border follow the body), so the export derives it too. */
  cardInkAuto?: boolean;
}

export interface GraphRenderOptions {
  /** Materialized palette (see readThemePalette for the DOM variant). */
  palette: RenderPalette;
  /** CSS font-family stack, e.g. from computed body font. */
  fontFamily: string;
  /** Node ids to render with the selection glow. */
  selectedIds?: Set<string>;
  /** Cards excluded as hidden / outside the export scope. */
  hiddenIds?: Set<string>;
  transparentBackground?: boolean;
  includeBranding?: boolean;
  /** Node width/height fallbacks (store nodeWidth/nodeHeight). */
  nodeWidth?: number;
  nodeHeight?: number;
  /** Global edge-width fallback (store edgeWidth). */
  defaultEdgeWidth?: number;
  /** Smoothstep corner radius (store cornerRadius). */
  cornerRadius?: number;
  /** Live dash phase for animated edges (read from --gm-dash-offset). */
  dashOffset?: number;
  /** Folder ids the active view renders as a collapsed pill (not a full card). */
  collapsedIds?: Set<string>;
  /** Tag registry, so exported rings/dots use the same colors as the canvas. */
  tags?: Tag[];
  /** T-215: remap tag colours through the colour-blind-safe palette. The canvas
   *  reads the same preference off the store, so both sides stay in step. */
  a11yColorBlindSafe?: boolean;
  /** T-215: paint each tag's initial instead of a bare coloured dot (14px chip,
   *  18px pitch: the same geometry TagDots uses). */
  a11yInitials?: boolean;
  /**
   * The layout direction the exported view uses. The canvas places handles from
   * the VIEW's direction (GraphViewContext), not from each card's
   * `data.layoutDirection` stamp, so edges must anchor the same way, otherwise
   * a view that only overrides the direction draws lines out of the wrong sides
   * of correctly-placed cards. Falls back to the per-node stamp when omitted.
   */
  direction?: LayoutDirection;
  /**
   * T-221: `<style>` block with the app's `@font-face` inlined as data URIs,
   * emitted straight inside the root `<svg>`. An SVG drawn in an `<img>` (how
   * PNG rasterizes) cannot fetch external fonts, so without this the text falls
   * back to a system sans while the canvas shows the real face.
   */
  /**
   * T-291: folder subtree bytes, painted in the footer beside the item count
   * while the disk-usage overlay is on, exactly as the canvas card does. The
   * export entry computes the rollup once and hands the map over.
   */
  folderBytes?: Map<string, number>;
  fontFaceCss?: string;
}

export interface GraphScene {
  svg: string;
  width: number;
  height: number;
}

const FOLDER_RADIUS = 16; // rounded-2xl
const FILE_RADIUS = 12; // rounded-xl
const HEADER_HEIGHT = 52; // py-2 + h-9 icon box + border-b
const FOOTER_HEIGHT = 28; // item-count footer
const PADDING = 40;
/** `.gm-selected-ring`: `outline: 2px solid` with `outline-offset: 2px`, i.e. a
    2px accent band whose INNER edge sits 2px outside the card border. */
const SELECT_RING_WIDTH = 2;
const SELECT_RING_OFFSET = 2;

/* ------------------------------- helpers ---------------------------------- */

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/* Approximate advance width (in em) for a generic UI sans. Kept slightly
 * conservative vs Inter/Roboto/Segoe/DejaVu so the exported scene never lets
 * text spill past a card edge. */
function charEm(ch: string): number {
  if (ch >= "A" && ch <= "Z") return ch === "M" || ch === "W" ? 0.95 : 0.75;
  if (ch >= "a" && ch <= "z") return 0.62;
  if (ch >= "0" && ch <= "9") return 0.64;
  if (ch === " ") return 0.32;
  if (ch === "…") return 1.0;
  if (",.:;!'".includes(ch)) return 0.35;
  return 0.62;
}

/** Best-effort pixel width of a run of text at the given font size/weight. */
export function estimateTextWidth(text: string, fontSize: number, weight: number): number {
  const factor = weight >= 600 ? 1.05 : 1;
  let em = 0;
  for (const ch of text) em += charEm(ch);
  return em * fontSize * factor;
}

/**
 * Truncate `s` with an ellipsis so its estimated width fits within `maxPx`.
 * Pure: no DOM required, so it is deterministic and bun-testable.
 */
export function truncateToWidth(s: string, maxPx: number, fontSize: number, weight: number): string {
  const ellipsisW = charEm("…") * fontSize * (weight >= 600 ? 1.05 : 1);
  if (estimateTextWidth(s, fontSize, weight) <= maxPx) return s;
  let w = 0;
  let i = 0;
  for (; i < s.length; i++) {
    const cw = charEm(s[i]) * fontSize * (weight >= 600 ? 1.05 : 1);
    if (w + cw + ellipsisW > maxPx) break;
    w += cw;
  }
  const cut = i > 0 ? i : s.length;
  return `${s.slice(0, cut)}…`;
}

/** A folder the active view shows as a collapsed pill (legacy per-node flag or
 *  the leaf's per-view collapsed list). */
function isCollapsedNode(n: FewerNode, o: GraphRenderOptions): boolean {
  // A collapsed GROUP's pill (T-180): always the one-line pill shape, whatever
  // the proto member's data says.
  if (isGroupPillNodeId(n.id)) return true;
  if (n.data.type !== "folder") return false;
  return n.data.collapsed === true || (o.collapsedIds?.has(n.id) ?? false);
}

function nodeSize(n: FewerNode, o: GraphRenderOptions): { w: number; h: number } {
  return cardSize(n, {
    defaultWidth: o.nodeWidth,
    defaultHeight: o.nodeHeight,
    collapsed: isCollapsedNode(n, o),
  });
}

/* -------------------------------- icons ----------------------------------- */

type IconName =
  | "folder"
  | "folder-open"
  | "folder-symlink"
  | "chevron-right"
  | "file"
  | "file-symlink"
  | "file-code"
  | "file-json"
  | "file-image"
  | "file-text"
  | "file-archive"
  | "file-spreadsheet"
  | "file-video"
  | "file-type"
  | "box"
  | "layers"
  | "database"
  | "clapperboard"
  | "scissors"
  | "music";

/* Exact lucide v0.525 path data (ISC). Circles and ellipses are written as the
   equivalent closed arc path so every icon stays a list of `d` strings. */
const ICON_PATHS: Record<IconName, string[]> = {
  folder: ["M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"],
  "folder-open": ["m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"],
  "folder-symlink": ["M2 9V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H20a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h7", "m8 16 3-3-3-3"],
  "chevron-right": ["m9 18 6-6-6-6"],
  file: ["M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z", "M14 2v4a2 2 0 0 0 2 2h4"],
  "file-symlink": ["m10 18 3-3-3-3", "M14 2v4a2 2 0 0 0 2 2h4", "M4 11V4a2 2 0 0 1 2-2h9l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h7"],
  "file-code": ["M10 12.5 8 15l2 2.5", "m14 12.5 2 2.5-2 2.5", "M14 2v4a2 2 0 0 0 2 2h4", "M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z"],
  "file-json": ["M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z", "M14 2v4a2 2 0 0 0 2 2h4", "M10 12a1 1 0 0 0-1 1v1a1 1 0 0 1-1 1 1 1 0 0 1 1 1v1a1 1 0 0 0 1 1", "M14 18a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1 1 1 0 0 1-1-1v-1a1 1 0 0 0-1-1"],
  "file-image": ["M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z", "M14 2v4a2 2 0 0 0 2 2h4", "M10 13h2", "m20 17-1.296-1.296a2.41 2.41 0 0 0-3.408 0L9 22"],
  "file-text": ["M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z", "M14 2v4a2 2 0 0 0 2 2h4", "M10 9H8", "M16 13H8", "M16 17H8"],
  "file-archive": ["M10 12v-1", "M10 18v-2", "M10 7V6", "M14 2v4a2 2 0 0 0 2 2h4", "M15.5 22H18a2 2 0 0 0 2-2V7l-5-5H6a2 2 0 0 0-2 2v16a2 2 0 0 0 .274 1.01"],
  "file-spreadsheet": ["M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z", "M14 2v4a2 2 0 0 0 2 2h4", "M8 13h2", "M14 13h2", "M8 17h2", "M14 17h2"],
  "file-video": ["M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z", "M14 2v4a2 2 0 0 0 2 2h4", "m10 11 5 3-5 3v-6Z"],
  "file-type": ["M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z", "M14 2v4a2 2 0 0 0 2 2h4", "M9 13v-1h6v1", "M12 12v6", "M11 18h2"],
  box: ["M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z", "m3.3 7 8.7 5 8.7-5", "M12 22V12"],
  layers: ["M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z", "M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12", "M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17"],
  // ellipse cx=12 cy=5 rx=9 ry=3 as a closed arc path
  database: ["M3 5a9 3 0 1 0 18 0a9 3 0 1 0-18 0", "M3 5V19A9 3 0 0 0 21 19V5", "M3 12A9 3 0 0 0 21 12"],
  clapperboard: ["M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3Z", "m6.2 5.3 3.1 3.9", "m12.4 3.4 3.1 4", "M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"],
  // circles cx=6 cy=6 r=3 and cx=6 cy=18 r=3, as closed arc paths
  scissors: ["M3 6a3 3 0 1 0 6 0a3 3 0 1 0-6 0", "M8.12 8.12 12 12", "M20 4 8.12 15.88", "M3 18a3 3 0 1 0 6 0a3 3 0 1 0-6 0", "M14.8 14.8 20 20"],
  // circles cx=6 cy=18 r=3 and cx=18 cy=16 r=3, plus the note stem
  music: ["M9 18V5l12-2v13", "M3 18a3 3 0 1 0 6 0a3 3 0 1 0-6 0", "M15 16a3 3 0 1 0 6 0a3 3 0 1 0-6 0"],
};

const CATEGORY_ICON: Record<FileCategory, IconName> = {
  code: "file-code",
  config: "file-json",
  image: "file-image",
  document: "file-text",
  archive: "file-archive",
  data: "file-spreadsheet",
  media: "file-video",
  geo: "box",
  texture: "layers",
  cache: "database",
  scene: "clapperboard",
  editorial: "scissors",
  audio: "music",
  binary: "file",
  text: "file-type",
};

function iconSvg(name: IconName, size: number, color: string): string {
  const paths = ICON_PATHS[name].map((d) => `<path d="${d}"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${escapeXml(color)}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
}

/* -------------------------------- edges ----------------------------------- */

type LayoutDir = "TB" | "BT" | "LR" | "RL";

function anchor(dir: LayoutDir, w: number, h: number, isSource: boolean): { x: number; y: number } {
  switch (dir) {
    case "TB":
      return isSource ? { x: w / 2, y: h } : { x: w / 2, y: 0 };
    case "BT":
      return isSource ? { x: w / 2, y: 0 } : { x: w / 2, y: h };
    case "LR":
      return isSource ? { x: w, y: h / 2 } : { x: 0, y: h / 2 };
    default:
      return isSource ? { x: 0, y: h / 2 } : { x: w, y: h / 2 };
  }
}

function dirPositions(dir: LayoutDir): { source: Position; target: Position } {
  switch (dir) {
    case "TB":
      return { source: Position.Bottom, target: Position.Top };
    case "BT":
      return { source: Position.Top, target: Position.Bottom };
    case "LR":
      return { source: Position.Right, target: Position.Left };
    default:
      return { source: Position.Left, target: Position.Right };
  }
}

function dirOf(n: FewerNode): LayoutDir {
  const d = n.data?.layoutDirection;
  return d === "BT" || d === "LR" || d === "RL" ? d : "TB";
}

function renderEdge(
  e: FewerEdge,
  src: FewerNode,
  dst: FewerNode,
  srcSize: { w: number; h: number },
  dstSize: { w: number; h: number },
  o: GraphRenderOptions,
  /** Ancestor-path highlight for this edge (a selected card is on its path). */
  highlight?: { stroke: string; width: number },
): string {
  const dir = o.direction ?? dirOf(src);
  const sa = anchor(dir, srcSize.w, srcSize.h, true);
  const sxa = src.position.x + sa.x;
  const sya = src.position.y + sa.y;
  const da = anchor(dir, dstSize.w, dstSize.h, false);
  const txa = dst.position.x + da.x;
  const tya = dst.position.y + da.y;
  const { source, target } = dirPositions(dir);

  let path: string;
  const type = e.type ?? "default";
  if (type === "straight") {
    [path] = getStraightPath({ sourceX: sxa, sourceY: sya, targetX: txa, targetY: tya });
  } else if (type === "smoothstep") {
    [path] = getSmoothStepPath({
      sourceX: sxa,
      sourceY: sya,
      sourcePosition: source,
      targetX: txa,
      targetY: tya,
      targetPosition: target,
      borderRadius: o.cornerRadius ?? 8,
    });
  } else {
    [path] = getBezierPath({
      sourceX: sxa,
      sourceY: sya,
      sourcePosition: source,
      targetX: txa,
      targetY: tya,
      targetPosition: target,
    });
  }

  // A highlighted ancestor-path edge wins outright: the canvas's highlight
  // rebuild overwrites stroke + width on exactly these edges, so the image must
  // not fall back to the theme edge color for them.
  const stroke = highlight?.stroke ?? (typeof e.style?.stroke === "string" ? e.style.stroke : o.palette.edge);
  const strokeWidth = highlight?.width
    ?? (typeof e.style?.strokeWidth === "number" ? e.style.strokeWidth : o.defaultEdgeWidth ?? 2);
  // Symlink edges CONTRAST the current stroke: patterned siblings → solid link
  // edges, solid siblings → dashed ones (same contrastStroke rule as the
  // canvas), and they carry a target-end arrowhead ("points AT the link", not
  // containment). Derived here from node metadata, nothing extra is stored.
  const isLink = !!dst.data?.symlink;
  const siblingDash = typeof e.style?.strokeDasharray === "string" ? e.style.strokeDasharray : undefined;
  const dash = isLink
    ? (siblingDash ? undefined : edgeDashPattern("dashed"))
    : siblingDash;

  const attrs = [`d="${path}"`, `stroke="${escapeXml(stroke)}"`, `stroke-width="${strokeWidth}"`, "fill=\"none\""];
  if (dash) {
    attrs.push(`stroke-dasharray="${dash}"`);
    if (o.dashOffset !== undefined) attrs.push(`stroke-dashoffset="${o.dashOffset}"`);
  }
  // Arrowhead: a filled triangle at the target anchor pointing INTO the link
  // card, matching the canvas markerEnd orientation. Geometry-agnostic, the
  // entry direction comes from the same handle position the path anchored at.
  let arrow = "";
  if (isLink) {
    const t = 8; // triangle length; half-width 4, legible at export scale
    switch (target) {
      case Position.Top:    arrow = `M ${txa - 4} ${tya - t} L ${txa + 4} ${tya - t} L ${txa} ${tya} Z`; break;
      case Position.Bottom: arrow = `M ${txa - 4} ${tya + t} L ${txa + 4} ${tya + t} L ${txa} ${tya} Z`; break;
      case Position.Left:   arrow = `M ${txa - t} ${tya - 4} L ${txa - t} ${tya + 4} L ${txa} ${tya} Z`; break;
      case Position.Right:  arrow = `M ${txa + t} ${tya - 4} L ${txa + t} ${tya + 4} L ${txa} ${tya} Z`; break;
    }
    if (arrow) arrow = `<path d="${arrow}" fill="${escapeXml(stroke)}" stroke="none"/>`;
  }
  return `<path ${attrs.join(" ")}/>${arrow}`;
}

/* ------------------------------- nodes ------------------------------------ */

/** Metric shown on a folder child row: item count for folders, size for files. */
function childMetric(child: FewerNode, edges: FewerEdge[]): string {
  // A collapsed frame sequence shows its badge instead of a byte total (T-004).
  if (child.data.frames) return frameBadgeText(child.data.frames);
  if (child.data.type !== "folder") return formatSize(child.data.size ?? 0);
  const c = edges.filter((e) => e.source === child.id).length;
  return plural(c, "item");
}

function childRowIcon(child: FewerNode, p: RenderPalette): { icon: IconName; color: string } {
  const isFolder = child.data.type === "folder";
  // Link children swap their glyph: the row-level link signal (canvas twin
  // passes data.symlink to NodeIcon).
  if (child.data.symlink) {
    return { icon: isFolder ? "folder-symlink" : "file-symlink", color: isFolder ? p.folderIcon : p.fileIcon };
  }
  return {
    icon: isFolder ? (child.data.isRoot ? "folder-open" : "folder") : CATEGORY_ICON[child.data.category ?? "text"],
    color: isFolder ? p.folderIcon : p.fileIcon,
  };
}

/** Shared layout/palette context for folder child rows. */
interface FolderRowCtx {
  w: number;
  rowBase: number;
  selected: boolean;
  subtleColor: string;
  p: RenderPalette;
  edges: FewerEdge[];
  /** Hidden ids: hidden children stay listed but render desaturated (canvas behavior). */
  hidden?: Set<string>;
}

function renderChildRow(child: FewerNode, i: number, ctx: FolderRowCtx): string {
  const { w, rowBase, selected, subtleColor, p, edges } = ctx;
  const ry = rowBase + i * NODE_ITEM_HEIGHT;
  const isFolder = child.data.type === "folder";
  const { icon, color: iconColor } = childRowIcon(child, p);
  const labelColor = isFolder && !selected ? p.folderText : p.text;
  const label = truncateToWidth(child.data.label, w - 96, 12, 400);
  // Link children carry their target in the right-aligned metric slot (canvas
  // twin: SymlinkBadge inline next to the label); broken links warn in amber.
  const metric = child.data.symlink
    ? symlinkBadgeText(child.data.symlink)
    : childMetric(child, edges);
  const metricColor = child.data.symlink?.broken ? "#fbbf24" : subtleColor;
  const chevronX = w - 18;
  // A hidden child is still listed (the canvas lists every child) but faded, the
  // same way CustomNode desaturates hidden entries.
  const dim = ctx.hidden?.has(child.id) ? ' opacity="0.4"' : "";
  return `<g${dim}>
      <g transform="translate(16, ${ry + 7})">${iconSvg(icon, 14, iconColor)}</g>
      <text x="38" y="${ry + 18}" font-size="12" fill="${escapeXml(labelColor)}">${escapeXml(label)}</text>
      <text x="${chevronX - 10}" y="${ry + 17}" text-anchor="end" font-size="11" fill="${escapeXml(metricColor)}">${escapeXml(metric)}</text>
      <g transform="translate(${chevronX}, ${ry + 10})">${iconSvg("chevron-right", 12, subtleColor)}</g>
    </g>`;
}

/* --------------------------------- tags ----------------------------------- */

/** Card corner radius, mirroring the rounded-* class per node type. */
function cardRadius(n: FewerNode): number {
  return n.data.type === "folder" ? FOLDER_RADIUS : FILE_RADIUS;
}

/** Tag colors assigned to a node, in display order, the shared ring contract
 *  from tags.ts, so the export paints the same tags the canvas does. */
function tagColors(n: FewerNode, o: GraphRenderOptions): string[] {
  return tagRingColors(o.tags, n.data.tagIds, o.a11yColorBlindSafe);
}

/** Width the tag dots row needs (14px pitch + a 14px slack for the "+N"), or
 *  18px pitch in initials mode, matching TagDots' 14px chip + 4px gap. */
function tagDotsWidth(n: FewerNode, o: GraphRenderOptions): number {
  const count = n.data.tagIds?.length ?? 0;
  if (count === 0) return 0;
  const pitch = o.a11yInitials ? 18 : 14;
  return Math.min(count, TAG_RING_CAP) * pitch + (count > TAG_RING_CAP ? 14 : 0);
}

/**
 * Tag ring. The canvas paints `.gm-tag-ring` as a conic-gradient masked down to
 * the 3px band hugging the outside of the border. SVG has no conic-gradient, so
 * each tag is one stroke of the same rounded-rect outline, split into equal
 * arc-length bands with stroke-dasharray. Band order and the bottom-left seam
 * match `buildTagRingGradient` (first tag starts at the seam, clockwise).
 *
 * ponytail: the DOM splits the card's sharp rect by perimeter while this walks
 * the rounded outline of the band's outer rect, so the two perimeters differ by
 * the corner rounding and bands drift a few px apart away from the seam.
 * Upgrade path: emit explicit per-band path segments.
 */
function renderTagRing(
  n: FewerNode,
  size: { w: number; h: number },
  colors: string[],
): string {
  if (colors.length === 0) return "";
  const r = cardRadius(n) + TAG_RING_WIDTH / 2;
  // The band spans -3px…0px around the border, so its centreline sits at -1.5px.
  const pad = TAG_RING_WIDTH / 2;
  const x = n.position.x - pad;
  const y = n.position.y - pad;
  const w = size.w + TAG_RING_WIDTH;
  const h = size.h + TAG_RING_WIDTH;
  const d = [
    `M ${x + r} ${y}`,
    `H ${x + w - r}`,
    `A ${r} ${r} 0 0 1 ${x + w} ${y + r}`,
    `V ${y + h - r}`,
    `A ${r} ${r} 0 0 1 ${x + w - r} ${y + h}`,
    `H ${x + r}`,
    `A ${r} ${r} 0 0 1 ${x} ${y + h - r}`,
    `V ${y + r}`,
    `A ${r} ${r} 0 0 1 ${x + r} ${y}`,
    "Z",
  ].join(" ");
  const path = (color: string, dash?: string, offset?: string) =>
    `<path d="${d}" fill="none" stroke="${escapeXml(color)}" stroke-width="${TAG_RING_WIDTH}"` +
    (dash ? ` stroke-dasharray="${dash}" stroke-dashoffset="${offset}"/>` : "/>");

  if (colors.length === 1) return path(colors[0]);

  const a = w - 2 * r; // straight top/bottom edges
  const b = h - 2 * r; // straight left/right edges
  const perimeter = 2 * a + 2 * b + 2 * Math.PI * r;
  // Arc length from the path start (top edge, top-left) to the seam the canvas
  // starts from too: the BOTTOM-LEFT corner. Reading `d` above that is the top
  // edge, the top-right + bottom-right quarter arcs (πr), the right edge, the
  // bottom edge, then HALF the bottom-left arc (πr/4), the corner is that
  // fillet's midpoint, so running to the end of the arc instead would rotate
  // every band by the other πr/4.
  const seam = 2 * a + b + Math.PI * r + (Math.PI * r) / 4;
  const band = perimeter / colors.length;
  return colors
    .map((c, i) =>
      path(
        c,
        `${band.toFixed(2)} ${perimeter.toFixed(2)}`,
        (-(seam + i * band)).toFixed(2),
      ),
    )
    .join("");
}

/**
 * Selection ring, mirroring the canvas's `.gm-selected-ring`
 * (`outline: 2px solid var(--fewer-select-ring); outline-offset: 2px`). Drawn as a
 * rounded-rect outline stroke 2px outside the card border. Returns "" when the
 * node isn't selected, so unselected cards emit no extra element.
 *
 * ponytail: SVG has no `outline-offset`, so the band is approximated by a
 * stroked rounded rect (stroke centreline at -3px, spanning -4…-2px). Arc joins
 * are circular where the DOM's are mitered, so at a 2px width the corner drift
 * is sub-pixel.
 */
function renderSelectionRing(
  n: FewerNode,
  size: { w: number; h: number },
  color: string,
): string {
  const r = cardRadius(n) + SELECT_RING_OFFSET + SELECT_RING_WIDTH / 2;
  const x = n.position.x - SELECT_RING_OFFSET - SELECT_RING_WIDTH / 2;
  const y = n.position.y - SELECT_RING_OFFSET - SELECT_RING_WIDTH / 2;
  const w = size.w + (SELECT_RING_OFFSET + SELECT_RING_WIDTH / 2) * 2;
  const h = size.h + (SELECT_RING_OFFSET + SELECT_RING_WIDTH / 2) * 2;
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="none" stroke="${escapeXml(color)}" stroke-width="${SELECT_RING_WIDTH}"/>`;
}

/**
 * Tag assignment dots (canvas: TagDots): one 10px dot per tag, starting at `x`
 * and vertically centred on `y`; anything past the cap collapses to "+N".
 */
function renderTagDots(
  n: FewerNode,
  o: GraphRenderOptions,
  x: number,
  y: number,
): string {
  const ids = n.data.tagIds;
  if (!ids?.length || !o.tags?.length) return "";
  const tags = o.tags;
  const shown = ids.slice(0, TAG_RING_CAP);
  const initials = o.a11yInitials ?? false;
  const pitch = initials ? 18 : 14;
  const dots = shown
    .map((id, i) => {
      const color = colorForTag(tags, id, o.a11yColorBlindSafe);
      const cx = x + i * pitch + (initials ? 7 : 5);
      if (!initials) {
        return `<circle cx="${cx}" cy="${y}" r="5" fill="${escapeXml(color)}" stroke="rgba(255,255,255,0.4)" stroke-width="1"/>`;
      }
      // Initials mode: the label's first letter, coloured for contrast against
      // its own chip (same 128-luma split TagDots uses).
      const label = tags.find((t) => t.id === id)?.label ?? "";
      const ink = (lumaHex(color) ?? 0) > 128 ? "#111827" : "#ffffff";
      return `<g><circle cx="${cx}" cy="${y}" r="7" fill="${escapeXml(color)}" stroke="rgba(255,255,255,0.4)" stroke-width="1"/><text x="${cx}" y="${y + 4}" text-anchor="middle" font-size="11" font-weight="600" fill="${ink}">${escapeXml(label.slice(0, 1).toUpperCase())}</text></g>`;
    })
    .join("");
  const overflow = ids.length - shown.length;
  if (overflow <= 0) return dots;
  return `${dots}<text x="${x + shown.length * pitch + 2}" y="${y + 5}" font-size="11" font-weight="600" fill="${escapeXml(o.palette.subtle)}">+${overflow}</text>`;
}

/** Shared highlight/border ring logic for folder + file cards. `highlighted`
    (search/ancestor) wins over the plain border. Selection is NOT painted into
    the border: it is drawn as a separate ring OUTSIDE the card
    (`renderSelectionRing`), exactly like the canvas's `.gm-selected-ring`
    outline, so the card keeps its own themed border underneath. */
function cardStroke(
  n: FewerNode,
  border: string,
): { stroke: string; width: number } {
  return {
    stroke: n.data.highlighted ? "#fbbf24" : border,
    width: n.data.highlighted ? 2 : 1,
  };
}

/**
 * Collapsed folder: the one-line pill CustomNode renders instead of a full
 * card: icon box, label over the item count, tag dots and an expand chevron.
 * Child rows are dropped (they belong to the expanded card); the child cards
 * themselves stay on the canvas, exactly as the canvas draws them.
 */
function renderCollapsedFolderCard(
  n: FewerNode,
  childCount: number,
  size: { w: number; h: number },
  o: GraphRenderOptions,
  level: number,
): string {
  const p = o.palette;
  const x = n.position.x;
  const y = n.position.y;
  const w = size.w;
  const h = size.h;
  const selected = o.selectedIds?.has(n.id) ?? false;
  const textColor = selected ? p.text : p.folderText;
  const subtleColor = selected ? p.subtle : p.folderSubtle;
  const { stroke, width: strokeWidth } = cardStroke(n, p.folderBorder);
  const selRing = selected ? renderSelectionRing(n, size, p.selectRing) : "";
  const ring = selected ? "" : renderTagRing(n, size, tagColors(n, o));

  return `<g${n.data.dimmed ? " opacity=\"0.4\"" : ""}>
    ${selRing}
    ${ring}
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${FILE_RADIUS}" fill="${escapeXml(cardFillFrom(p.folderBgLevels, p.folderBg, level))}" stroke="${escapeXml(stroke)}" stroke-width="${strokeWidth}" filter="url(#filter-folder-shadow)"/>
    ${n.data.symlink?.broken ? `<rect x="${x + 1}" y="${y + 1}" width="${w - 2}" height="${h - 2}" rx="${FILE_RADIUS - 1}" fill="none" stroke="#fbbf24" stroke-width="1.5" opacity="0.55"/>` : ""}
    <g transform="translate(${x + 20}, ${y + (h - 20) / 2})">${iconSvg(n.data.symlink ? "folder-symlink" : n.data.isRoot ? "folder-open" : "folder", 20, p.folderIcon)}</g>
    <text x="${x + 60}" y="${y + 16}" font-size="14" font-weight="600" fill="${escapeXml(textColor)}">${escapeXml(truncateToWidth(n.data.label, w - 96, 14, 600))}</text>
    ${n.data.symlink
      ? `<text x="${x + 60}" y="${y + 29}" font-size="11" fill="${escapeXml(n.data.symlink.broken ? "#fbbf24" : subtleColor)}">${escapeXml(truncateToWidth(symlinkBadgeText(n.data.symlink), w - 96, 11, 400))}</text>`
      : `<text x="${x + 60}" y="${y + 29}" font-size="11" fill="${escapeXml(subtleColor)}">${escapeXml(plural(childCount, "item"))}</text>`}
    ${renderTagDots(n, o, x + w - 34 - Math.min(n.data.tagIds?.length ?? 0, TAG_RING_CAP) * 14, y + h / 2)}
    <g transform="translate(${x + w - 30}, ${y + 11})">${iconSvg("chevron-right", 16, subtleColor)}</g>
  </g>`;
}

function renderFolderCard(
  n: FewerNode,
  edges: FewerEdge[],
  nodes: FewerNode[],
  size: { w: number; h: number },
  o: GraphRenderOptions,
  level: number,
): string {
  const p = o.palette;
  const x = n.position.x;
  const y = n.position.y;
  const w = size.w;
  const h = size.h;
  const selected = o.selectedIds?.has(n.id) ?? false;

  const rows = sortedChildRows(n.id, nodes, edges);
  if (isCollapsedNode(n, o)) {
    return renderCollapsedFolderCard(n, rows.length, size, o, level);
  }
  const visibleRows = Math.min(rows.length, maxVisibleRows(h));

  const listTop = HEADER_HEIGHT;
  const footerTop = h - FOOTER_HEIGHT;
  const rowBase = listTop + 6;
  const textColor = selected ? p.text : p.folderText;
  const subtleColor = selected ? p.subtle : p.folderSubtle;
  const rootIcon = n.data.symlink ? "folder-symlink" : n.data.isRoot ? "folder-open" : "folder";
  // Canvas twin: SymlinkBadge inline before the path line (amber when broken).
  const badge = n.data.symlink ? symlinkBadgeText(n.data.symlink) : null;
  const badgeColor = n.data.symlink?.broken ? "#fbbf24" : subtleColor;
  const pathText = badge ? `${badge} · ${n.data.path}` : n.data.path;

  const listRowsHtml = rows
    .slice(0, visibleRows)
    .map((child, i) => renderChildRow(child, i, { w, rowBase, subtleColor, p, edges, selected, hidden: o.hiddenIds }))
    .join("");

  const bodyHtml =
    rows.length === 0
      ? `<text x="${w / 2}" y="${(listTop + footerTop) / 2 + 4}" text-anchor="middle" font-size="12" fill="${escapeXml(subtleColor)}">Empty folder</text>`
      : listRowsHtml;

  const { stroke, width: strokeWidth } = cardStroke(n, p.folderBorder);
  const rowsCount = plural(rows.length, "item");
  const folderBytes = o.folderBytes?.get(n.id) ?? 0;
  const footerText = folderBytes > 0 ? `${rowsCount} · ${formatBytes(folderBytes)}` : rowsCount;
  const selRing = selected ? renderSelectionRing(n, size, p.selectRing) : "";
  const ring = selected ? "" : renderTagRing(n, size, tagColors(n, o));
  // Header tag dots sit right-aligned (canvas: TagDots + chevron in the header
  // row), so the label keeps whatever width they don't use.
  const dotsW = tagDotsWidth(n, o);
  const dotsX = x + w - 14 - dotsW;

  return `<g${n.data.dimmed ? " opacity=\"0.4\"" : ""}>
    ${selRing}
    ${ring}
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${FOLDER_RADIUS}" fill="${escapeXml(cardFillFrom(p.folderBgLevels, p.folderBg, level))}" stroke="${escapeXml(stroke)}" stroke-width="${strokeWidth}" filter="url(#filter-folder-shadow)"/>
    ${n.data.symlink?.broken ? `<rect x="${x + 1}" y="${y + 1}" width="${w - 2}" height="${h - 2}" rx="${FOLDER_RADIUS - 1}" fill="none" stroke="#fbbf24" stroke-width="1.5" opacity="0.55"/>` : ""}
    <g transform="translate(${x + 12}, ${y + 18})">${iconSvg(rootIcon, 16, p.folderIcon)}</g>
    <text x="${x + 36}" y="${y + 20}" font-size="14" font-weight="600" fill="${escapeXml(textColor)}">${escapeXml(truncateToWidth(n.data.label, w - 48 - dotsW, 14, 600))}</text>
    <text x="${x + 36}" y="${y + 33}" font-size="11" fill="${escapeXml(badgeColor)}">${escapeXml(truncateToWidth(pathText, w - 48 - dotsW, 11, 400))}</text>
    ${renderTagDots(n, o, dotsX, y + 26)}
    <line x1="${x}" y1="${y + HEADER_HEIGHT}" x2="${x + w}" y2="${y + HEADER_HEIGHT}" stroke="${escapeXml(p.folderBorder)}" stroke-width="1"/>
    <g transform="translate(${x}, ${y})">${bodyHtml}</g>
    <line x1="${x}" y1="${y + footerTop}" x2="${x + w}" y2="${y + footerTop}" stroke="${escapeXml(p.folderBorder)}" stroke-width="1"/>
    <text x="${x + 12}" y="${y + footerTop + 18}" font-size="11" fill="${escapeXml(subtleColor)}">${escapeXml(footerText)}</text>
  </g>`;
}

function renderFileCard(n: FewerNode, size: { w: number; h: number }, o: GraphRenderOptions, level: number): string {
  const p = o.palette;
  const x = n.position.x;
  const y = n.position.y;
  const w = size.w;
  const h = size.h;
  const selected = o.selectedIds?.has(n.id) ?? false;
  const filterId = "filter-file-shadow";
  const icon = n.data.symlink ? "file-symlink" : CATEGORY_ICON[n.data.category ?? "text"];
  const textColor = selected ? p.text : p.fileText;
  const subtleColor = selected ? p.subtle : p.fileSubtle;
  const { stroke, width: strokeWidth } = cardStroke(n, p.fileBorder);
  // Canvas twin: SymlinkBadge leads the meta line for links (amber when broken).
  const meta = [
    ...(n.data.symlink ? [symlinkBadgeText(n.data.symlink)] : []),
    n.data.extension ? `.${n.data.extension}` : "file",
    ...(n.data.frames ? [frameBadgeText(n.data.frames)] : []),
    ...(n.data.size ? [formatSize(n.data.size)] : []),
  ].join(" · ");

  // Mirror the canvas file card layout: no horizontal padding (icon box sits
  // flush against the border), gap-3, and the two text lines vertically
  // centered as a block against the icon. Derived from measured height `h` so
  // it adapts instead of assuming a fixed 58px card.
  const boxX = 1;
  const boxW = 36;
  const gap = 12;
  const iconX = x + boxX + (boxW - 20) / 2; // icon (20px) centered in the 36px box
  const iconY = y + (h - 20) / 2;
  // Canvas: TagDots sit in a `shrink-0 pr-2` slot after the text column, so the
  // label's budget shrinks by whatever the dots need.
  const dotsW = tagDotsWidth(n, o);
  const textX = x + boxX + boxW + gap;
  const labelBudget = w - (textX - x) - 10 - dotsW;
  const label = truncateToWidth(n.data.label, labelBudget, 14, 600);
  const labelLH = 20;
  const metaLH = 14;
  const colTop = y + (h - (labelLH + metaLH)) / 2;
  const labelBaseline = colTop + 13;
  const metaBaseline = colTop + labelLH + 10;
  const ring = selected ? "" : renderTagRing(n, size, tagColors(n, o));
  const selRing = selected ? renderSelectionRing(n, size, p.selectRing) : "";

  return `<g${n.data.dimmed ? " opacity=\"0.4\"" : ""}>
    ${selRing}
    ${ring}
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${FILE_RADIUS}" fill="${escapeXml(cardFillFrom(p.fileBgLevels, p.fileBg, level))}" stroke="${escapeXml(stroke)}" stroke-width="${strokeWidth}" filter="url(#${filterId})"/>
    ${n.data.symlink?.broken ? `<rect x="${x + 1}" y="${y + 1}" width="${w - 2}" height="${h - 2}" rx="${FILE_RADIUS - 1}" fill="none" stroke="#fbbf24" stroke-width="1.5" opacity="0.55"/>` : ""}
    <g transform="translate(${iconX}, ${iconY})">${iconSvg(icon, 20, p.fileIcon)}</g>
    <text x="${textX}" y="${labelBaseline}" font-size="14" font-weight="600" fill="${escapeXml(textColor)}">${escapeXml(label)}</text>
    <text x="${textX}" y="${metaBaseline}" font-size="11" fill="${escapeXml(n.data.symlink?.broken ? "#fbbf24" : subtleColor)}">${escapeXml(meta)}</text>
    ${renderTagDots(n, o, x + w - 8 - dotsW, y + h / 2)}
  </g>`;
}

/* --------------------------- filters + assembly --------------------------- */

function filterDefs(o: GraphRenderOptions): string {
  const p = o.palette;
  return `<defs>
  <filter id="filter-folder-shadow" x="-80%" y="-80%" width="260%" height="260%"><feDropShadow dx="0" dy="3" stdDeviation="5" flood-color="${escapeXml(p.folderIcon)}" flood-opacity="0.28"/></filter>
  <filter id="filter-file-shadow" x="-80%" y="-80%" width="260%" height="260%"><feDropShadow dx="0" dy="3" stdDeviation="5" flood-color="${escapeXml(p.fileIcon)}" flood-opacity="0.28"/></filter>
</defs>`;
}

/* ------------------------ "made with fewer" watermark ----------------------- */

/** Inline vector mark (copied from `public/logo.svg`, the source of record:
    gradient defs and path transforms kept, ids renamed to `fewer-mark-*`), 
    embedded directly in the exported SVG so it survives rasterization (PNG)
    and opening the file offline. Natural size is ~130.7 × 117.7 units; callers
    scale it down. Exported only so brandAssets.test.ts can pin it to the asset
    it was copied from: the drift guard the squiggle earned. */
export const LOGO_MARK_PATHS = `<defs
     id="defs1"><linearGradient
       id="fewer-mark-grad"><stop
         style="stop-color:#f9771d;stop-opacity:1;"
         offset="0"
         id="stop38" /><stop
         style="stop-color:#fc9533;stop-opacity:1;"
         offset="1"
         id="stop40" /><stop
         style="stop-color:#ffb44a;stop-opacity:1;"
         offset="1"
         id="stop39" /></linearGradient><linearGradient
       xlink:href="#fewer-mark-grad"
       id="fewer-mark-grad-v"
       gradientUnits="userSpaceOnUse"
       x1="84.090965"
       y1="14.205962"
       x2="84.090965"
       y2="144.89882" /></defs><path
         style="fill:url(#fewer-mark-grad-v);fill-opacity:1;stroke:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:none;stroke-opacity:1"
         d="M 18.744535,116.66975 V 42.568358 A 21.890933,21.890933 135 0 1 40.635468,20.677425 h 21.114633 a 10.160205,10.160205 26.121466 0 1 8.032801,3.938961 l 4.482039,5.787159 a 10.160205,10.160205 26.121466 0 0 8.032801,3.938961 h 45.530038 a 21.609584,21.609584 45 0 1 21.60958,21.609584 v 60.86611 a 21.574914,21.574914 135.0739 0 1 -21.63057,21.57484 l -87.620365,-0.22602 a 21.497343,21.497343 45.073899 0 1 -21.44189,-21.49727 z"
         id="path196"
         transform="translate(405.97669,657.73399)" /><g
         id="g199"
         transform="translate(2.9602225,-1.6276061)"><path
           style="fill:#ffffff;fill-opacity:1;stroke:none;stroke-width:10;stroke-linecap:butt;stroke-linejoin:round;stroke-dasharray:none;stroke-opacity:1"
           d="m 93.095824,380.80204 h 13.247166 a 2.4028871,2.4028871 45 0 1 2.40289,2.40289 v 48.39943 a 16.01122,16.01122 135 0 1 -16.01122,16.01122 h -2.136394 l 0.09019,-64.40954 a 2.4073694,2.4073694 135.04011 0 1 2.407367,-2.404 z"
           id="path197"
           transform="matrix(0,1,1,0,74.943283,620.98695)" /><path
           style="fill:#ffffff;fill-opacity:1;stroke:none;stroke-width:10;stroke-linecap:butt;stroke-linejoin:round;stroke-dasharray:none;stroke-opacity:1"
           d="m 93.092541,380.80204 h 13.220689 a 2.4326522,2.4326522 45 0 1 2.43265,2.43265 v 21.36895 a 15.242365,15.242365 135 0 1 -15.242365,15.24237 h -0.344024 a 2.5550949,2.5550949 45.068646 0 1 -2.555088,-2.56122 l 0.08167,-34.08204 a 2.4064777,2.4064777 135.06865 0 1 2.406471,-2.40071 z"
           id="path198"
           transform="matrix(0,1,1,0,74.943283,647.17407)" /><path
           style="fill:#ffffff;fill-opacity:1;stroke:none;stroke-width:10;stroke-linecap:butt;stroke-linejoin:round;stroke-dasharray:none;stroke-opacity:1"
           d="m 99.640741,380.80204 a 9.1440697,9.1440697 45.24342 0 1 9.105139,9.18284 9.0970775,9.0970775 137.08177 0 1 -9.421532,8.76061 h -0.0038 a 8.6769501,8.6769501 45.149369 0 1 -8.676833,-8.72219 l 0.0014,-0.27246 a 8.9956994,8.9956994 135.14937 0 1 8.995577,-8.9488 z"
           id="path199"
           transform="rotate(-90,473.8331,398.88981)" /></g>`;

/** Display host of the homepage (e.g. "fewer.direct") instead of the full URL,
    so the badge stays compact even if NEXT_PUBLIC_HOME_URL overrides the domain. */
function brandingHost(): string {
  try {
    return new URL(FEWER_HOME_URL).host;
  } catch {
    return FEWER_HOME_URL;
  }
}

/** Corner badge: fewer logo mark + name + host on a translucent pill, linked to
    the homepage. Fixed size keeps it legible over any graph content; sits
    bottom-right like the old credit line. */
function renderBrandingMark(sceneW: number, sceneH: number): string {
  const BW = 118;
  const BH = 30;
  const bx = Math.max(8, sceneW - 14 - BW);
  const by = Math.max(8, sceneH - 14 - BH);
  const scale = 0.13; // 117.7-unit mark → ~15.3px tall in the badge
  return `<a href="${FEWER_HOME_URL}" target="_blank" rel="noopener"><g>
    <rect x="${bx}" y="${by}" width="${BW}" height="${BH}" rx="15" fill="rgba(11, 11, 19, 0.25)" stroke="rgba(255,255,255,0.16)" stroke-width="1"/>
    <g transform="translate(${bx + 10}, ${by + 7.4}) scale(${scale})"><g transform="translate(-1095.0421,-1128.6004)"><g transform="translate(670.32075,450.18898)">${LOGO_MARK_PATHS}</g></g></g>
    <text x="${bx + 47}" y="${by + 14}" font-size="11" font-weight="700" fill="#f8f9fa">fewer</text>
    <text x="${bx + 35}" y="${by + 25}" font-size="9" fill="rgba(248, 249, 250, 0.9)">${escapeXml(brandingHost())}</text>
  </g></a>`;
}

/** Edge markup for the export scene, including the ancestor-path highlight.
    The highlight is identical to the canvas's edge highlighting
    (`buildSelectedEdgeHighlight`): when cards are selected, every edge from a
    selected card up to its root parent lights up, stroked with the target
    node's themed folder/file color at width max(edgeWidth, 3). Without this the
    image showed selected cards with all edges still in the default theme color. */
function renderEdgesHtml(
  connectEdges: FewerEdge[],
  edges: FewerEdge[],
  nodes: FewerNode[],
  sizeByNode: Map<string, { w: number; h: number }>,
  o: GraphRenderOptions,
): string {
  const selectedIds = [...(o.selectedIds ?? [])];
  let edgeHighlight: Map<string, { stroke: string; width: number }> | undefined;
  if (selectedIds.length > 0) {
    const { typeByNodeId, parentEdgeOf } = buildTreeLookups(nodes, edges);
    edgeHighlight = ancestorPathHighlight(
      selectedIds,
      parentEdgeOf,
      typeByNodeId,
      (t) => (t === "folder" ? o.palette.folderIcon : o.palette.fileIcon),
      Math.max(o.defaultEdgeWidth ?? 2, 3),
    );
  }

  return connectEdges
    // Highlighted edges paint last so they sit above the rest, like the canvas
    // (which sorts highlighted edges to the end of the array).
    .slice()
    .sort((a, b) => (edgeHighlight?.has(a.id) ? 1 : 0) - (edgeHighlight?.has(b.id) ? 1 : 0))
    .map((e) => {
      const s = nodes.find((nn) => nn.id === e.source);
      const d = nodes.find((nn) => nn.id === e.target);
      if (!s || !d) return "";
      return renderEdge(e, s, d, sizeByNode.get(s.id)!, sizeByNode.get(d.id)!, o, edgeHighlight?.get(e.id));
    })
    .join("\n  ");
}

/** Build an SVG scene exactly reflecting current graph + theme state. */
export function buildGraphSVG(nodes: FewerNode[], edges: FewerEdge[], o: GraphRenderOptions): GraphScene {
  const hidden = o.hiddenIds ?? new Set<string>();
  const drawableNodes = hidden.size === 0 ? nodes : nodes.filter((n) => !hidden.has(n.id));
  const drawable = new Set(drawableNodes.map((n) => n.id));
  const connectEdges = edges.filter((e) => drawable.has(e.source) && drawable.has(e.target));

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const n of drawableNodes) {
    const s = nodeSize(n, o);
    minX = Math.min(minX, n.position.x);
    minY = Math.min(minY, n.position.y);
    maxX = Math.max(maxX, n.position.x + s.w);
    maxY = Math.max(maxY, n.position.y + s.h);
  }
  if (!isFinite(minX)) return { svg: "", width: 0, height: 0 };
  minX -= PADDING;
  minY -= PADDING;
  maxX += PADDING;
  maxY += PADDING;
  const width = maxX - minX;
  const height = maxY - minY;

  const sizeByNode = new Map<string, { w: number; h: number }>();
  for (const n of nodes) sizeByNode.set(n.id, nodeSize(n, o));
  // Card color by hierarchy level (T-385): one pass over the edge tree, so the
  // export paints the same level colors the canvas does. The ink (text, icons,
  // border) follows each card body the same way the canvas derives it.
  const levelByNode = cardLevelsOf(nodes, edges);
  const cardPalette = (kind: "folder" | "file", slot: number): RenderPalette => {
    const p = o.palette;
    if (!p.cardInkAuto) return p;
    const ink = levelInkFromPalette({
      body: kind === "folder" ? cardFillFrom(p.folderBgLevels, p.folderBg, slot) : cardFillFrom(p.fileBgLevels, p.fileBg, slot),
      canvas: p.background,
      text: kind === "folder" ? p.folderText : p.fileText,
      subtle: kind === "folder" ? p.folderSubtle : p.fileSubtle,
      icon: kind === "folder" ? p.folderIcon : p.fileIcon,
    });
    if (!ink) return p;
    return kind === "folder"
      ? { ...p, folderText: ink.text, folderSubtle: ink.subtle, folderIcon: ink.icon, folderBorder: ink.border }
      : { ...p, fileText: ink.text, fileSubtle: ink.subtle, fileIcon: ink.icon, fileBorder: ink.border };
  };

  const edgesHtml = renderEdgesHtml(connectEdges, edges, nodes, sizeByNode, o);

  const nodesHtml = drawableNodes
    .map((n) => {
      const slot = levelByNode.get(n.id) ?? 0;
      const isFolder = n.data.type === "folder";
      const cardOpts = { ...o, palette: cardPalette(isFolder ? "folder" : "file", slot) };
      return isFolder
        ? renderFolderCard(n, edges, nodes, sizeByNode.get(n.id)!, cardOpts, slot)
        : renderFileCard(n, sizeByNode.get(n.id)!, cardOpts, slot);
    })
    .join("\n  ");

  const font = o.fontFamily || "sans-serif";
  const brandingSvg = o.includeBranding ? renderBrandingMark(width, height) : "";

  // `xmlns:xlink` is not optional: LOGO_MARK_PATHS is copied from
  // `public/logo.svg` and carries `xlink:href` on its second gradient. Without
  // the declaration the emitted document is not well-formed XML, so the PNG
  // exporter's `<img>` refuses to decode it and downloads nothing at all
  // (T-219).
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${escapeXml(font)}">
  ${o.fontFaceCss ?? ""}
  ${filterDefs(o)}
  ${o.transparentBackground ? "" : `<rect x="0" y="0" width="${width}" height="${height}" fill="${escapeXml(o.palette.background)}"/>`}
  <g transform="translate(${-minX}, ${-minY})">
  ${edgesHtml}
  ${nodesHtml}
  </g>
  ${brandingSvg}
</svg>`;

  return { svg, width, height };
}

/* --------------------------- DOM theme snapshot --------------------------- */

/**
 * Resolve the live `--fewer-*` palette from whatever theme is active
 * (light `:root` defaults, `.dark`, or an inline custom theme). getComputedStyle
 * on documentElement accounts for all three. Falls back to the app's dark
 * defaults if a variable is somehow unset.
 */
export function readThemePalette(): RenderPalette {
  const root = document.documentElement;
  const cs = getComputedStyle(root);
  const varOr = (name: string, fallback: string): string => (cs.getPropertyValue(name) || "").trim() || fallback;
  // Per-level card bodies (T-385): read from the same CSS variables the canvas
  // reads, so an export matches what is on screen by construction.
  const levelVars = (kind: "folder" | "file"): string[] | undefined => {
    const out = Array.from({ length: CARD_LEVEL_SLOTS }, (_, slot) =>
      (cs.getPropertyValue(cardLevelVar(kind, slot)) || "").trim(),
    );
    return out.some(Boolean) ? out : undefined;
  };
  return {
    background: varOr("--fewer-background", "#0b0b13"),
    text: varOr("--fewer-text", "#f8f9fa"),
    subtle: varOr("--fewer-text-subtle", "#adb5bd"),
    edge: varOr("--fewer-edge", "rgba(173, 181, 189, 0.5)"),
    selectRing: varOr("--fewer-select-ring", "#22d3ee"),
    folderBg: varOr("--fewer-folder-bg", "rgba(253, 126, 20, 0.12)"),
    folderBorder: varOr("--fewer-folder-border", "rgba(253, 126, 20, 0.45)"),
    folderText: varOr("--fewer-folder-text", "#ffd8a8"),
    folderSubtle: varOr("--fewer-folder-subtle-text", "#adb5bd"),
    folderIcon: varOr("--fewer-folder-icon", "#ffa94d"),
    fileBg: varOr("--fewer-file-bg", "rgba(190, 75, 219, 0.18)"),
    fileBorder: varOr("--fewer-file-border", "rgba(190, 75, 219, 0.45)"),
    fileText: varOr("--fewer-file-text", "#f8f9fa"),
    fileSubtle: varOr("--fewer-file-subtle-text", "#adb5bd"),
    fileIcon: varOr("--fewer-file-icon", "#e599f7"),
    folderBgLevels: levelVars("folder"),
    fileBgLevels: levelVars("file"),
    cardInkAuto: document.documentElement.getAttribute("data-theme") === "custom",
  };
}

export function readBodyFont(): string {
  return getComputedStyle(document.body).fontFamily || "sans-serif";
}

/** Live animated-edge dash phase, if any. Used to keep static dash phase. */
export function readDashOffset(): number | undefined {
  const v = getComputedStyle(document.documentElement).getPropertyValue("--gm-dash-offset").trim();
  if (!v) return undefined;
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : undefined;
}
