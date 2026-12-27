import type { ExportSettings, LayoutDirection } from "./types";
import type { SortDir, SortKey } from "./sorting";
import { can, type Tier } from "./tiers";
import {
  FEWER_ADD_NODE,
  FEWER_ADD_NODE_PARENT,
  FEWER_ADD_NODE_STANDALONE,
  FEWER_IMPORT_FOLDER,
  FEWER_SAVE_GRAPH,
  FEWER_SAVE_GRAPH_AS,
} from "./keyboardShortcuts";
import { FEWER_OPEN_TUTORIAL_GOALS } from "./tutorial";

/**
 * The command palette's catalog (T-292, ranked search in T-341).
 *
 * The palette is a launcher, not a second implementation: every entry calls the
 * same store action or window event the keyboard rule and the toolbar button
 * call. The list is pure (no React, no cmdk) so the bun test can assert that each
 * command really reaches its action, and so the scorer can be tested on its own.
 */
export interface PaletteCommand {
  id: string;
  title: string;
  /** Section header inside the palette. */
  group: string;
  /** Extra words the fuzzy matcher accepts ("prefs" for Settings). */
  keywords?: string;
  /** Keycap labels for the hint on the right. */
  shortcut?: string[];
  /** False renders the row as unavailable. */
  enabled?: boolean;
  /** Why a row is unavailable, shown in place of its keycaps. */
  disabledReason?: string;
  /** Present when the command takes an inline value ("zoom 150", "export png"). */
  arg?: PaletteArgument;
  /**
   * Present when the command edits a live setting (T-365). The palette renders
   * this row's control in a strip under the field: a slider for a number, a
   * toggle for an enum. The component focuses the strip on Enter instead of
   * closing, so `run` is a no-op for these rows.
   */
  control?: PaletteControl;
  /** Called with the resolved argument text, or with nothing from a plain row. */
  run: (arg?: string) => void;
}

/**
 * An inline value a command accepts (T-342). One grammar, parsed from the same
 * field: `<trigger> <value>`. Selecting the row without a value enters this form
 * instead of guessing a default.
 */
export interface PaletteArgument {
  /** The word that opens the form, e.g. "zoom", "export", "layout". */
  trigger: string;
  kind: "number" | "enum";
  /** What the value is called in hints ("percent", "format", "direction"). */
  name: string;
  options?: readonly string[];
  min?: number;
  max?: number;
  /** Preview copy for a resolved value. */
  label: (value: string) => string;
  /** Friendly name for an enum option in the option list. */
  optionLabel?: (option: string) => string;
}

/** One choice of an enum setting control, with its display label. */
export interface PaletteControlOption {
  value: string;
  label: string;
}

/**
 * A live setting the palette can edit inline (T-365). `value` and `apply` are
 * bound to the store snapshot the catalog was built with: the component rebuilds
 * the catalog when the resolved setting changes, so the strip always reads and
 * writes the same target the sidebar Layout controls do.
 */
export interface PaletteControl {
  kind: "number" | "enum";
  /** What the value is called in the strip's aria label ("intensity", "levels"). */
  name: string;
  min?: number;
  max?: number;
  step?: number;
  options?: readonly PaletteControlOption[];
  /** How the current number is shown ("1.0×", "6 lvl"). */
  format?: (value: number | string) => string;
  value: number | string;
  apply: (value: number | string) => void;
}

/** The slice of store state the catalog reads, plus the actions it fires. */
export interface PaletteStore {
  nodes: { id: string }[];
  selectedNodeIds: string[];
  direction: LayoutDirection;
  activeLeafId: string | null;
  sidebarOpen: boolean;
  showFiles: boolean;
  past: unknown[];
  future: unknown[];
  tier: string;
  sortKey: SortKey;
  sortDir: SortDir;
  shynessScale: number;
  maxDisplayDepth: number;
  undo(): void;
  redo(): void;
  setSearchOpen(open: boolean): void;
  setExportOpen(open: boolean): void;
  setShortcutsOpen(open: boolean): void;
  setSettingsOpen(open: boolean): void;
  setThemeEditorOpen(open: boolean): void;
  setBugReportOpen(open: boolean): void;
  setSidebarOpen(open: boolean): void;
  setAuthOpen(open: boolean): void;
  setRenamingId(id: string | null, source?: "canvas" | "folder"): void;
  setSelectedNodeIds(ids: string[]): void;
  setShowFiles(show: boolean): void;
  setDirection(d: LayoutDirection): void;
  deleteNodes(ids: string[]): void;
  hideNodes(ids: string[]): void;
  showAll(): void;
  organizeAll(leafId?: string | null): void;
  /** Auto-organize into folders by tag or by type (T-273). */
  autoOrganizeGraph(by: "tag" | "type"): unknown;
  reset(): void;
  setClearCanvasConfirmOpen(open: boolean): void;
  setSortKey(key: SortKey): void;
  setSortDir(dir: SortDir): void;
  setShynessScale(scale: number): void;
  setMaxDisplayDepth(depth: number): void;
  /** Preselect an export format, then the existing open action shows it (T-342). */
  setExportSettings(settings: { format: ExportSettings["format"] }): void;
  /** Bump the sidebar's Rules section open counter (T-272). */
  triggerRulesPanelExpand(): void;
}

/** Canvas operations that need React Flow, supplied by the component. */
export interface PaletteViewActions {
  fitGraph: () => void;
  fitSelection: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
  /** Absolute zoom in percent ("zoom 150"). */
  zoomTo: (percent: number) => void;
}

const DIRECTIONS: LayoutDirection[] = ["TB", "LR", "BT", "RL"];
/** The formats ExportSettings accepts, in the panel's order. */
export const EXPORT_FORMATS = ["svg", "png", "json", "csv", "dot", "script", "changes", "tree", "fwr"] as const;
const DIRECTION_TITLE: Record<LayoutDirection, string> = {
  TB: "Layout: top to bottom",
  LR: "Layout: left to right",
  BT: "Layout: bottom to top",
  RL: "Layout: right to left",
};
/** Short orientation labels for the palette's toggle, matching the sidebar's LayoutPicker. */
const DIRECTION_CONTROL: readonly PaletteControlOption[] = [
  { value: "TB", label: "Vertical" },
  { value: "LR", label: "Horizontal" },
  { value: "BT", label: "Upward" },
  { value: "RL", label: "Reverse" },
];
const SORT_KEY_CONTROL: readonly PaletteControlOption[] = [
  { value: "name", label: "Name" },
  { value: "size", label: "Size" },
  { value: "type", label: "Type" },
];
const SORT_DIR_CONTROL: readonly PaletteControlOption[] = [
  { value: "asc", label: "Asc" },
  { value: "desc", label: "Desc" },
];
/** Same range and step as the sidebar slider. */
export const SHYNESS_RANGE = { min: 0, max: 3, step: 0.1 } as const;
/** Same range and step as the sidebar slider; 0 means unlimited. */
export const MAX_DEPTH_RANGE = { min: 0, max: 10, step: 1 } as const;
export const formatShyness = (value: number | string): string => `${Number(value).toFixed(1)}×`;
export const formatMaxDepth = (value: number | string): string => (Number(value) === 0 ? "Unlimited" : `${value} lvl`);

export function dispatchFewerEvent(name: string): void {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(name));
}

export function buildPaletteCommands(s: PaletteStore, view: PaletteViewActions): PaletteCommand[] {
  const selected = s.selectedNodeIds;
  const one = selected.length === 1 ? selected[0] : null;
  const saveGraph = s.tier === "guest"
    ? () => s.setAuthOpen(true)
    : () => dispatchFewerEvent(FEWER_SAVE_GRAPH);

  return [
    // ── History ──────────────────────────────────────────────────────────
    { id: "undo", title: "Undo", group: "History", shortcut: ["⌘", "Z"], keywords: "back revert",
      enabled: s.past.length > 0, disabledReason: "nothing to undo", run: () => s.undo() },
    { id: "redo", title: "Redo", group: "History", shortcut: ["⌘", "Y"], keywords: "forward again",
      enabled: s.future.length > 0, disabledReason: "nothing to redo", run: () => s.redo() },

    // ── Panels ───────────────────────────────────────────────────────────
    { id: "panel.search", title: "Filter cards on the canvas", group: "Panels", shortcut: ["⌘", "F"], keywords: "search find filter dim hide",
      run: () => s.setSearchOpen(true) },
    { id: "panel.export", title: "Export graph", group: "Panels", shortcut: ["⌘", "E"], keywords: "svg png json csv dot download format",
      arg: {
        trigger: "export", kind: "enum", name: "format", options: EXPORT_FORMATS,
        label: (v) => `Export as ${v.toUpperCase()}`,
      },
      run: (arg) => {
        if (arg) s.setExportSettings({ format: arg as ExportSettings["format"] });
        s.setExportOpen(true);
      } },
    { id: "panel.shortcuts", title: "Keyboard shortcuts", group: "Panels", shortcut: ["⌘", "I"], keywords: "keys help",
      run: () => s.setShortcutsOpen(true) },
    { id: "panel.settings", title: "Settings", group: "Panels", keywords: "preferences prefs config account billing",
      run: () => s.setSettingsOpen(true) },
    { id: "panel.theme", title: "Theme editor", group: "Panels", keywords: "colors palette appearance dark light",
      run: () => s.setThemeEditorOpen(true) },
    { id: "panel.bug", title: "Report a bug", group: "Panels", keywords: "issue feedback problem",
      run: () => s.setBugReportOpen(true) },
    { id: "panel.sidebar", title: "Toggle the sidebar", group: "Panels", keywords: "rail hide show",
      run: () => s.setSidebarOpen(!s.sidebarOpen) },
    { id: "panel.tutorial", title: "Replay the tutorial", group: "Panels", keywords: "onboarding walkthrough help",
      run: () => dispatchFewerEvent("fewer-restart-tutorial") },
    { id: "panel.tutorialGoals", title: "What else I can do", group: "Panels", keywords: "goals features tutorial onboarding",
      run: () => dispatchFewerEvent(FEWER_OPEN_TUTORIAL_GOALS) },

    // ── Import and save ──────────────────────────────────────────────────
    { id: "io.import", title: "Import a folder, file or URL", group: "Import and save", shortcut: ["Alt", "I"], keywords: "open load zip archive cloud",
      run: () => dispatchFewerEvent(FEWER_IMPORT_FOLDER) },
    { id: "io.save", title: "Save graph to your account", group: "Import and save", shortcut: ["Alt", "S"], keywords: "cloud sync persist",
      run: saveGraph },
    { id: "io.saveAs", title: "Save a copy of the graph", group: "Import and save", shortcut: ["Alt", "Shift", "S"], keywords: "duplicate copy backup new version",
      run: s.tier === "guest" ? () => s.setAuthOpen(true) : () => dispatchFewerEvent(FEWER_SAVE_GRAPH_AS) },
    // ── Cards ────────────────────────────────────────────────────────────
    { id: "card.add", title: "Add a card", group: "Cards", keywords: "new node create",
      run: () => dispatchFewerEvent(FEWER_ADD_NODE_STANDALONE) },
    { id: "card.addChild", title: "Add a child card", group: "Cards", keywords: "new node inside folder",
      run: () => dispatchFewerEvent(FEWER_ADD_NODE) },
    { id: "card.addParent", title: "Parent the selected cards", group: "Cards", keywords: "group wrap nest",
      enabled: selected.length > 0, disabledReason: "select a card", run: () => dispatchFewerEvent(FEWER_ADD_NODE_PARENT) },
    { id: "card.rename", title: "Rename the selected card", group: "Cards", shortcut: ["F2"], keywords: "title name",
      enabled: one !== null, disabledReason: "select one card", run: () => one && s.setRenamingId(one, "canvas") },
    { id: "card.delete", title: "Delete the selected cards", group: "Cards", shortcut: ["Delete"], keywords: "remove trash",
      enabled: selected.length > 0, disabledReason: "select cards", run: () => s.deleteNodes(selected) },
    { id: "card.selectAll", title: "Select all cards", group: "Cards", shortcut: ["⌘", "A"], keywords: "everything",
      enabled: s.nodes.length > 0, disabledReason: "no cards", run: () => s.setSelectedNodeIds(s.nodes.map((n) => n.id)) },
    { id: "card.hide", title: "Hide the selected cards", group: "Cards", shortcut: ["H"], keywords: "filter out",
      enabled: selected.length > 0, disabledReason: "select cards", run: () => s.hideNodes(selected) },
    { id: "card.showAll", title: "Show all cards", group: "Cards", shortcut: ["⇧", "H"], keywords: "unhide reveal",
      run: () => s.showAll() },
    { id: "card.toggleFiles", title: s.showFiles ? "Hide file cards" : "Show file cards", group: "Cards",
      keywords: "files folders only", run: () => s.setShowFiles(!s.showFiles) },

    // ── View ─────────────────────────────────────────────────────────────
    { id: "view.fitGraph", title: "Fit the graph to the viewport", group: "View", shortcut: ["Space"], keywords: "zoom all",
      enabled: s.nodes.length > 0, disabledReason: "no cards", run: view.fitGraph },
    { id: "view.fitSelection", title: "Zoom to the selection", group: "View", shortcut: ["Alt", "F"], keywords: "focus selected",
      enabled: selected.length > 0, disabledReason: "select cards", run: view.fitSelection },
    { id: "view.zoomIn", title: "Zoom in", group: "View", shortcut: ["+"], run: view.zoomIn },
    { id: "view.zoomOut", title: "Zoom out", group: "View", shortcut: ["-"], run: view.zoomOut },
    { id: "view.resetZoom", title: "Reset zoom", group: "View", shortcut: ["0"], run: view.resetZoom },
    { id: "view.zoomTo", title: "Zoom to a level", group: "View", keywords: "percent scale absolute set",
      arg: {
        trigger: "zoom", kind: "number", name: "percent", min: 25, max: 400,
        label: (v) => `Zoom to ${v}%`,
      },
      run: (arg) => { if (arg) view.zoomTo(Number(arg)); } },

    // ── Layout ───────────────────────────────────────────────────────────
    { id: "layout.organize", title: "Organize the graph", group: "Layout", shortcut: ["Alt", "R"], keywords: "tidy relayout arrange",
      enabled: s.nodes.length > 0, disabledReason: "no cards", run: () => s.organizeAll(s.activeLeafId) },
    { id: "layout.organizeByTag", title: "Organize into folders by tag", group: "Layout", keywords: "folder group sort tag organize auto",
      enabled: s.nodes.length > 0, disabledReason: "no cards", run: () => s.autoOrganizeGraph("tag") },
    { id: "layout.organizeByType", title: "Organize into folders by type", group: "Layout", keywords: "folder group sort type category organize auto",
      enabled: s.nodes.length > 0, disabledReason: "no cards", run: () => s.autoOrganizeGraph("type") },

    // ── Rules (T-272, Pro) ───────────────────────────────────────────────
    { id: "rules.run", title: "Run rules on this graph", group: "Rules", keywords: "automation if then tag folder apply",
      enabled: can("rules", s.tier as Tier), disabledReason: "needs Pro", run: () => dispatchFewerEvent("fewer-rules-run") },
    { id: "rules.manage", title: "Manage rules", group: "Rules", keywords: "automation if then edit rules panel",
      enabled: can("rules", s.tier as Tier), disabledReason: "needs Pro",
      run: () => { s.setSidebarOpen(true); s.triggerRulesPanelExpand(); } },
    { id: "layout.cycle", title: "Cycle the layout direction", group: "Layout", shortcut: ["⌘", "L"], keywords: "rotate axis",
      enabled: s.nodes.length > 0, disabledReason: "no cards",
      run: () => s.setDirection(DIRECTIONS[(DIRECTIONS.indexOf(s.direction) + 1) % DIRECTIONS.length]) },
    { id: "layout.direction", title: "Layout direction", group: "Layout", keywords: "orientation axis top bottom left right",
      enabled: s.nodes.length > 0, disabledReason: "no cards",
      arg: {
        trigger: "layout", kind: "enum", name: "direction", options: DIRECTIONS,
        label: (v) => DIRECTION_TITLE[v as LayoutDirection] ?? `Layout ${v}`,
        optionLabel: (v) => DIRECTION_TITLE[v as LayoutDirection] ?? v,
      },
      control: {
        kind: "enum", name: "direction", options: DIRECTION_CONTROL,
        value: s.direction,
        apply: (v) => s.setDirection(String(v).toUpperCase() as LayoutDirection),
      },
      run: (arg) => { if (arg) s.setDirection(arg.toUpperCase() as LayoutDirection); } },

    // ── Settings, edited live (T-365) ─────────────────────────────────────
    // The palette focuses the strip's control on Enter; the control writes
    // through the same leaf-over-global setters the sidebar uses.
    { id: "setting.crownShyness", title: "Crown Shyness", group: "Layout", keywords: "crown shyness spacing gap spread branch intensity",
      control: {
        kind: "number", name: "intensity", ...SHYNESS_RANGE, format: formatShyness,
        value: s.shynessScale,
        apply: (v) => s.setShynessScale(Number(v)),
      },
      run: () => undefined },
    { id: "setting.maxDepth", title: "Max Depth", group: "Layout", keywords: "max depth levels nesting truncate deeper",
      control: {
        kind: "number", name: "levels", ...MAX_DEPTH_RANGE, format: formatMaxDepth,
        value: s.maxDisplayDepth,
        apply: (v) => s.setMaxDisplayDepth(Number(v)),
      },
      run: () => undefined },
    { id: "setting.sortKey", title: "Sort cards by", group: "Layout", keywords: "sort sorting order name size type sortkey",
      control: {
        kind: "enum", name: "order", options: SORT_KEY_CONTROL,
        value: s.sortKey,
        apply: (v) => s.setSortKey(String(v) as SortKey),
      },
      run: () => undefined },
    { id: "setting.sortDir", title: "Sort direction", group: "Layout", keywords: "sort ascending descending asc desc order",
      control: {
        kind: "enum", name: "direction", options: SORT_DIR_CONTROL,
        value: s.sortDir,
        apply: (v) => s.setSortDir(String(v) as SortDir),
      },
      run: () => undefined },
    { id: "canvas.clear", title: "Clear the canvas", group: "Layout", shortcut: ["Alt", "⇧", "N"], keywords: "reset empty start over",
      enabled: s.nodes.length > 0, disabledReason: "no cards", run: () => s.setClearCanvasConfirmOpen(true) },
  ];
}

/* ── Ranking (T-341) ──────────────────────────────────────────────────────── */

export interface CommandScore {
  score: number;
  /** Indices in the TITLE that the query matched, for marking. */
  matched: number[];
}

export interface RankedCommand {
  command: PaletteCommand;
  matched: number[];
}

/**
 * Subsequence match, weighted so a hit on a word start beats a hit mid-word and
 * adjacent letters beat scattered ones. Null when the query is not a
 * subsequence of the target at all.
 *
 * Deliberately not cmdk's internal scorer: the caller needs the matched indices
 * to mark the letters in the row, and cmdk does not report them.
 */
export function scoreText(query: string, target: string): CommandScore | null {
  const q = query.toLowerCase().replace(/\s+/g, "");
  if (!q) return { score: 0, matched: [] };
  const t = target.toLowerCase();
  const matched: number[] = [];
  let score = 0;
  let from = 0;
  let run = 0;
  for (const ch of q) {
    const at = t.indexOf(ch, from);
    if (at === -1) return null;
    const wordStart = at === 0 || !/[a-z0-9]/.test(t[at - 1] ?? "");
    run = at === from && matched.length > 0 ? run + 1 : 0;
    score += 1 + (wordStart ? 4 : 0) + run * 2;
    matched.push(at);
    from = at + 1;
  }
  // Word starts and adjacency dominate; absolute position is a tiebreak only,
  // because an early mid-word hit must not beat a later word start.
  score += Math.max(0, 4 - Math.floor((matched[0] ?? 0) / 2));
  score -= Math.min(6, Math.floor(t.length / 12)); // shorter target is better
  return { score, matched };
}

/**
 * Best match over the individual words of a keyword list. Matching the blob
 * instead let a query scatter letters across unrelated words ("expo" hit
 * "orientation axis top bottom"), which is the difference between a search
 * result and a coincidence.
 */
export function bestWordScore(query: string, words: string): CommandScore | null {
  let best: CommandScore | null = null;
  for (const word of words.split(/\s+/)) {
    const s = scoreText(query, word);
    if (s && (!best || s.score > best.score)) best = s;
  }
  return best;
}

/** A command's best score across title, keywords and group, title first. */
export function scoreCommand(query: string, cmd: PaletteCommand): CommandScore | null {
  const title = scoreText(query, cmd.title);
  if (title) return { score: title.score * 3 + 2, matched: title.matched };
  const kw = cmd.keywords ? bestWordScore(query, cmd.keywords) : null;
  if (kw) return { score: kw.score * 2, matched: [] };
  const group = bestWordScore(query, cmd.group);
  if (group) return { score: group.score, matched: [] };
  return null;
}

/** Commands for a query, best first; catalog order breaks ties. */
export function rankCommands(commands: readonly PaletteCommand[], query: string): RankedCommand[] {
  const q = query.trim();
  if (!q) return commands.map((command) => ({ command, matched: [] }));
  const scored: { hit: RankedCommand; score: number; index: number }[] = [];
  commands.forEach((command, index) => {
    const s = scoreCommand(q, command);
    if (s) scored.push({ hit: { command, matched: s.matched }, score: s.score, index });
  });
  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.map((x) => x.hit);
}

/* ── Suggestions on an empty query (T-341) ────────────────────────────────── */

/** The six actions worth one keystroke from a cold palette, most useful first. */
export const CORE_SUGGESTIONS = [
  "panel.search",
  "panel.export",
  "card.add",
  "layout.organize",
  "view.fitGraph",
  "panel.settings",
];

export const SUGGESTED_CORE_LIMIT = 6;
export const SUGGESTED_RECENT_LIMIT = 4;

/**
 * What a cold palette shows: the commands you last ran, then a short core set.
 * Unavailable rows are dropped, so nothing on the first screen is dead.
 */
export function suggestedCommands(
  commands: readonly PaletteCommand[],
  recentIds: readonly string[],
): PaletteCommand[] {
  const byId = new Map(commands.map((c) => [c.id, c]));
  const usable = (c: PaletteCommand | undefined): c is PaletteCommand => !!c && c.enabled !== false;
  const recent = recentIds
    .map((id) => byId.get(id))
    .filter(usable)
    .slice(0, SUGGESTED_RECENT_LIMIT);
  const core = CORE_SUGGESTIONS
    .map((id) => byId.get(id))
    .filter(usable)
    .filter((c) => !recent.includes(c))
    .slice(0, SUGGESTED_CORE_LIMIT);
  return [...recent, ...core];
}

/* ── Inline arguments (T-342) ─────────────────────────────────────────────── */

export interface ParsedPaletteArgument {
  command: PaletteCommand;
  /** The text after the trigger, unvalidated. */
  raw: string;
}

/**
 * `zoom 150` → the zoom command with "150". Only the trigger word is matched,
 * so the grammar is predictable: the value is everything after the trigger.
 */
export function parseArgumentQuery(
  commands: readonly PaletteCommand[],
  query: string,
): ParsedPaletteArgument | null {
  const text = query.trim();
  if (!text) return null;
  const lower = text.toLowerCase();
  for (const command of commands) {
    const arg = command.arg;
    if (!arg) continue;
    const trigger = arg.trigger.toLowerCase();
    if (lower === trigger) return { command, raw: "" };
    if (lower.startsWith(`${trigger} `)) return { command, raw: text.slice(arg.trigger.length).trim() };
  }
  return null;
}

export type ResolvedArgument =
  | { ok: true; value: string; label: string; clamped?: boolean }
  | { ok: false; hint: string; options?: readonly string[] };

/**
 * Validate the typed value. Numbers clamp to the command's range (and say so),
 * enums take an exact or unique-prefix match, and anything else comes back with
 * the options to show instead of running the wrong thing.
 */
export function resolveArgument(command: PaletteCommand, raw: string): ResolvedArgument {
  const arg = command.arg;
  if (!arg) return { ok: false, hint: "this command takes no value" };
  const text = raw.trim().toLowerCase();

  if (arg.kind === "number") {
    if (!text) return { ok: false, hint: `type a ${arg.name}, for example ${arg.min ?? 100}` };
    // A trailing % is natural to type ("zoom 150%"); anything else that is not a
    // number is a hint, not a silent 0.
    const cleaned = text.replace(/%/g, "").trim();
    const n = cleaned === "" ? Number.NaN : Number(cleaned);
    if (!Number.isFinite(n)) return { ok: false, hint: `enter a number for ${arg.name}` };
    const min = arg.min ?? -Infinity;
    const max = arg.max ?? Infinity;
    const rounded = Math.round(n);
    const value = String(Math.min(max, Math.max(min, rounded)));
    return { ok: true, value, label: arg.label(value), clamped: Number(value) !== rounded };
  }

  const options = arg.options ?? [];
  if (!text) return { ok: false, hint: `choose a ${arg.name}`, options };
  const exact = options.find((o) => o.toLowerCase() === text);
  if (exact) return { ok: true, value: exact, label: arg.label(exact) };
  const prefixed = options.filter((o) => o.toLowerCase().startsWith(text));
  if (prefixed.length === 1) return { ok: true, value: prefixed[0]!, label: arg.label(prefixed[0]!) };
  return prefixed.length > 1
    ? { ok: false, hint: `${prefixed.length} ${arg.name}s start with “${raw.trim()}”, keep typing`, options: prefixed }
    : { ok: false, hint: `no ${arg.name} matches “${raw.trim()}”`, options };
}

/**
 * Whether the field should stay in the argument form for what has been typed.
 *
 * A trigger word cannot hijack the field: "export graph" starts with the export
 * trigger but "graph" is not a format, so the query belongs to the ranked
 * results (which is how the command is found by name). The form opens when the
 * value is empty, resolves, or is still a prefix of an option or of a number.
 */
export function isArgumentPending(command: PaletteCommand, raw: string): boolean {
  const arg = command.arg;
  if (!arg) return false;
  const text = raw.trim().toLowerCase();
  if (!text) return true;
  if (resolveArgument(command, raw).ok) return true;
  if (arg.kind === "number") return /^[0-9]+%?$/.test(text);
  return (arg.options ?? []).some((option) => option.toLowerCase().startsWith(text));
}
