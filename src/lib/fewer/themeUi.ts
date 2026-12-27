import {
  CARD_LEVEL_SLOTS,
  DEFAULT_CUSTOM_THEME,
  THEME_COLOR_META,
  type CustomTheme,
  type CustomThemeColor,
  type ThemeColorMeta,
} from "./types";
import { THEME_PRESETS, type ThemePreset } from "./themePresets";
import { cardLevelColor } from "./cardLevels";
import {
  fixSlotContrast,
  levelSlotContrast,
  slotContrast,
  type PaletteKey,
} from "./themeEditor";

/**
 * Pure logic for the rebuilt Custom Theme dialog (T-408): slot identity, the
 * tabs it shows, which part of the preview each slot paints, the active theme's
 * name and dirty state, theme-wide undo history, and the contrast audit.
 * No React, no DOM: everything here is unit-tested in themeUi.test.ts.
 */

/* ------------------------------- slot ids --------------------------------- */

/** A flat slot is its PaletteKey; a depth slot is `level:<kind>:<slot>`. */
export type SlotId = string;

const LEVEL_PREFIX = "level:";

export function levelSlotId(kind: "folder" | "file", slot: number): SlotId {
  return `${LEVEL_PREFIX}${kind}:${slot}`;
}

export function parseLevelSlotId(id: SlotId): { kind: "folder" | "file"; slot: number } | null {
  if (!id.startsWith(LEVEL_PREFIX)) return null;
  const [, kind, slot] = id.split(":");
  if (kind !== "folder" && kind !== "file") return null;
  const n = Number(slot);
  if (!Number.isInteger(n) || n < 0 || n >= CARD_LEVEL_SLOTS) return null;
  return { kind, slot: n };
}

/** Readable name for any slot id, flat or depth. */
export function slotLabel(id: SlotId): string {
  const level = parseLevelSlotId(id);
  if (level) {
    const kind = level.kind === "folder" ? "Folder" : "File";
    const name = level.slot === CARD_LEVEL_SLOTS - 1 ? `${CARD_LEVEL_SLOTS - 1}+` : String(level.slot);
    return `${kind} cards, level ${name}`;
  }
  return THEME_COLOR_META.find((m) => m.key === id)?.label ?? id;
}

/* --------------------------------- tabs ----------------------------------- */

export type ThemeTabId = "canvas" | "folders" | "files" | "depth";

export interface ThemeTab {
  id: ThemeTabId;
  title: string;
  /** Flat slots listed in this tab; empty for the depth tab. */
  keys: ThemeColorMeta[];
}

const CANVAS_KEYS = ["background", "defaultText", "subtleText", "itemHover", "edge", "handle", "selectRing"];

export const THEME_TABS: ThemeTab[] = [
  {
    id: "canvas",
    title: "Canvas",
    keys: THEME_COLOR_META.filter((m) => CANVAS_KEYS.includes(m.key as string)),
  },
  { id: "folders", title: "Folder cards", keys: THEME_COLOR_META.filter((m) => m.key.startsWith("folder")) },
  { id: "files", title: "File cards", keys: THEME_COLOR_META.filter((m) => m.key.startsWith("file")) },
  { id: "depth", title: "Depth", keys: [] },
];

/* --------------------- preview parts per slot ----------------------------- */

/** The pieces the preview mock draws; a slot highlights the ones it paints. */
export type PreviewPart =
  | "canvas"
  | "edge"
  | "handle"
  | "selectRing"
  | "folder0"
  | "folder0Title"
  | "folder0Path"
  | "folder0Icon"
  | "folder0Row"
  | "folder0RowLabel"
  | "folder0RowMeta"
  | "folder0Footer"
  | "folder1"
  | "folder1Title"
  | "folder1Path"
  | "folder1Icon"
  | "file"
  | "fileIcon"
  | "fileTitle"
  | "fileMeta";

const SLOT_PARTS: Record<PaletteKey, PreviewPart[]> = {
  background: ["canvas"],
  defaultText: ["folder0RowLabel"],
  subtleText: ["folder0RowMeta"],
  itemHover: ["folder0Row"],
  handle: ["handle"],
  edge: ["edge"],
  selectRing: ["selectRing"],
  folderBg: ["folder0", "folder1"],
  folderBorder: ["folder0", "folder1"],
  folderText: ["folder0Title", "folder1Title"],
  folderSubtleText: ["folder0Path", "folder0Footer", "folder1Path"],
  folderIcon: ["folder0Icon", "folder1Icon"],
  fileBg: ["file"],
  fileBorder: ["file"],
  fileText: ["fileTitle"],
  fileSubtleText: ["fileMeta"],
  fileIcon: ["fileIcon"],
};

/** The preview cards sit at these depths: folder 0, folder 1, file 2. */
export const PREVIEW_DEPTHS = { folder0: 0, folder1: 1, file: 2 } as const;

export function slotPreviewParts(id: SlotId): PreviewPart[] {
  const level = parseLevelSlotId(id);
  if (level) {
    if (level.kind === "folder") {
      if (level.slot === PREVIEW_DEPTHS.folder0) return ["folder0"];
      if (level.slot === PREVIEW_DEPTHS.folder1) return ["folder1"];
      return [];
    }
    return level.slot === PREVIEW_DEPTHS.file ? ["file"] : [];
  }
  return SLOT_PARTS[id as PaletteKey] ?? [];
}

/* --------------------- preview nesting and highlighting -------------------- */

/**
 * How the preview parts nest. Fading a part fades everything drawn inside it,
 * so a highlighted slot's ancestors have to stay lit: hovering Folder Text must
 * not fade the folder card (or the canvas) that holds the titles.
 */
const PREVIEW_PART_PARENT: Record<Exclude<PreviewPart, "canvas">, PreviewPart> = {
  folder0: "canvas",
  edge: "canvas",
  file: "canvas",
  selectRing: "canvas",
  folder0Icon: "folder0",
  folder0Title: "folder0",
  folder0Path: "folder0",
  folder0Row: "folder0",
  folder0Footer: "folder0",
  handle: "folder0",
  folder1: "folder0",
  folder0RowLabel: "folder0Row",
  folder0RowMeta: "folder0Row",
  folder1Icon: "folder1",
  folder1Title: "folder1",
  folder1Path: "folder1",
  fileIcon: "file",
  fileTitle: "file",
  fileMeta: "file",
};

export const PREVIEW_PARTS: PreviewPart[] = ["canvas", ...(Object.keys(PREVIEW_PART_PARENT) as PreviewPart[])];

/** What stays at full strength: the highlighted parts and every ancestor. */
export function previewKeep(parts: PreviewPart[]): Set<PreviewPart> {
  const keep = new Set<PreviewPart>();
  for (const p of parts) {
    let cur: PreviewPart | undefined = p;
    while (cur && !keep.has(cur)) {
      keep.add(cur);
      cur = cur === "canvas" ? undefined : PREVIEW_PART_PARENT[cur];
    }
  }
  return keep;
}

/**
 * What fades: the top-most parts outside the keep set. Fading only the top of a
 * subtree keeps the fade at one step (children inherit it once) and the canvas
 * root is never faded, so the rest of the preview stays readable.
 */
export function previewDim(parts: PreviewPart[]): PreviewPart[] {
  if (parts.length === 0) return [];
  const keep = previewKeep(parts);
  return PREVIEW_PARTS.filter((p) => {
    if (p === "canvas" || keep.has(p)) return false;
    return keep.has(PREVIEW_PART_PARENT[p]);
  });
}

/* --------------------------- theme identity ------------------------------- */

/** Canonical string for a theme: the slots the editor edits, nothing else. */
export function themeKey(theme: CustomTheme): string {
  const slots = THEME_COLOR_META.map((m) => {
    const c = theme[m.key];
    return [c?.color ?? null, c?.opacity ?? null, c?.gradientTo ?? null, c?.gradientAngle ?? null];
  });
  // Level overrides carry their gradient fields too, and `auto` is part of the
  // theme: flipping it (or a level's gradient) has to read as a change.
  const levels = (["folder", "file"] as const).map((kind) => {
    const out: unknown[] = [];
    for (let i = 0; i < CARD_LEVEL_SLOTS; i++) {
      const c = cardLevelColor(theme, kind, i);
      out.push(c ? [c.color, c.opacity, c.gradientTo ?? null, c.gradientAngle ?? null] : null);
    }
    return out;
  });
  return JSON.stringify({ slots, levels, auto: !!theme.cardBgByLevel?.auto });
}

export interface ThemeIdentity {
  /** Preset or saved-theme name, or null when the theme is an original. */
  name: string | null;
  kind: "preset" | "saved" | "default" | "custom";
}

/** What the header should call the theme on screen right now. */
export function themeIdentity(
  theme: CustomTheme,
  saved: { id: string; name: string; theme: CustomTheme }[] = [],
  presets: ThemePreset[] = THEME_PRESETS,
): ThemeIdentity {
  const key = themeKey(theme);
  const savedHit = saved.find((s) => themeKey(s.theme) === key);
  if (savedHit) return { name: savedHit.name, kind: "saved" };
  const presetHit = presets.find((p) => themeKey(p.theme) === key);
  if (presetHit) return { name: presetHit.name, kind: "preset" };
  if (key === themeKey(DEFAULT_CUSTOM_THEME)) return { name: null, kind: "default" };
  return { name: null, kind: "custom" };
}

/** Text shown in the header: the theme's name or a fallback description. */
export function themeIdentityLabel(identity: ThemeIdentity): string {
  if (identity.name) return identity.name;
  return identity.kind === "default" ? "Default theme" : "Custom theme";
}

/* ------------------------------ undo history ------------------------------ */

export interface ThemeHistory {
  past: CustomTheme[];
  future: CustomTheme[];
}

export const THEME_HISTORY_LIMIT = 50;
export const THEME_HISTORY_COALESCE_MS = 600;

export const EMPTY_THEME_HISTORY: ThemeHistory = { past: [], future: [] };

/**
 * Record the theme we are moving away from. Edits closer together than
 * `coalesce` keep collapsing into the step already recorded, so one picker
 * drag is one undo; a pause starts a new step. Any new edit drops the redo
 * branch.
 */
export function pushThemeHistory(
  history: ThemeHistory,
  prev: CustomTheme,
  now: number,
  lastAt: number,
  coalesce = THEME_HISTORY_COALESCE_MS,
  limit = THEME_HISTORY_LIMIT,
): { history: ThemeHistory; lastAt: number } {
  if (now - lastAt <= coalesce) return { history, lastAt: now };
  const past = [...history.past, prev];
  if (past.length > limit) past.shift();
  return { history: { past, future: [] }, lastAt: now };
}

/** Pop one step back. Null when there is nothing to undo. */
export function undoTheme(
  history: ThemeHistory,
  current: CustomTheme,
): { theme: CustomTheme; history: ThemeHistory } | null {
  const prev = history.past[history.past.length - 1];
  if (!prev) return null;
  return {
    theme: prev,
    history: { past: history.past.slice(0, -1), future: [current, ...history.future] },
  };
}

/** Re-apply one undone step. Null when there is nothing to redo. */
export function redoTheme(
  history: ThemeHistory,
  current: CustomTheme,
): { theme: CustomTheme; history: ThemeHistory } | null {
  const next = history.future[0];
  if (!next) return null;
  return {
    theme: next,
    history: { past: [...history.past, current], future: history.future.slice(1) },
  };
}

/* ---------------------------- contrast audit ------------------------------ */

export interface AuditFinding {
  id: SlotId;
  label: string;
  ratio: number;
  target: number;
  /** The surface the ratio was measured on, as painted. */
  surface: string;
  /** Replacement colour for a flat slot; null when nothing can fix it. */
  fix: string | null;
}

/**
 * Every pair below its target: the flat slots through `slotContrast`, then any
 * depth slot whose *derived* ink still misses (a very translucent body can put
 * every ink out of reach). Sorted worst first so the first Fix is the one that
 * matters most.
 */
export function contrastAudit(theme: CustomTheme): AuditFinding[] {
  const out: AuditFinding[] = [];
  for (const meta of THEME_COLOR_META) {
    const key = meta.key as PaletteKey;
    const measured = slotContrast(theme, key);
    if (!measured || measured.ratio >= measured.target) continue;
    const fix = fixSlotContrast(theme, key);
    out.push({
      id: meta.key,
      label: meta.label,
      ratio: measured.ratio,
      target: measured.target,
      surface: measured.surface,
      fix: fix?.reached ? fix.color : null,
    });
  }
  for (const kind of ["folder", "file"] as const) {
    for (let slot = 0; slot < CARD_LEVEL_SLOTS; slot++) {
      const measured = levelSlotContrast(theme, kind, slot);
      if (!measured || measured.ratio >= measured.target) continue;
      out.push({
        id: levelSlotId(kind, slot),
        label: slotLabel(levelSlotId(kind, slot)),
        ratio: measured.ratio,
        target: measured.target,
        surface: measured.surface,
        fix: null,
      });
    }
  }
  return out.sort((a, b) => a.ratio / a.target - b.ratio / b.target);
}

/** Apply every flat-slot Fix the audit offers. Returns the fixed theme. */
export function fixAllContrast(theme: CustomTheme): { theme: CustomTheme; fixed: number } {
  const next: Record<string, unknown> = { ...theme };
  let fixed = 0;
  for (const finding of contrastAudit(theme)) {
    if (!finding.fix) continue;
    const slot = theme[finding.id as PaletteKey];
    if (!slot) continue;
    next[finding.id] = { ...slot, color: finding.fix };
    fixed++;
  }
  return { theme: next as unknown as CustomTheme, fixed };
}

/* ----------------------------- gradient stops ------------------------------ */

/** Swap a slot's two gradient stops (the angle and the shared opacity stay). */
export function swapGradientStops(slot: CustomThemeColor): Partial<CustomThemeColor> {
  return slot.gradientTo ? { color: slot.gradientTo, gradientTo: slot.color } : {};
}
