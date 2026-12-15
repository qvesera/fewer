import type { LayoutDirection } from "./types";
import {
  FEWER_ADD_NODE,
  FEWER_ADD_NODE_PARENT,
  FEWER_ADD_NODE_STANDALONE,
  FEWER_IMPORT_FOLDER,
  FEWER_SAVE_GRAPH,
} from "./keyboardShortcuts";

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
  run: () => void;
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
  reset(): void;
}

/** Canvas operations that need React Flow, supplied by the component. */
export interface PaletteViewActions {
  fitGraph: () => void;
  fitSelection: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
}

const DIRECTIONS: LayoutDirection[] = ["TB", "LR", "BT", "RL"];
const DIRECTION_TITLE: Record<LayoutDirection, string> = {
  TB: "Layout: top to bottom",
  LR: "Layout: left to right",
  BT: "Layout: bottom to top",
  RL: "Layout: right to left",
};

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
    { id: "panel.search", title: "Search cards", group: "Panels", shortcut: ["⌘", "F"], keywords: "find filter",
      run: () => s.setSearchOpen(true) },
    { id: "panel.export", title: "Export graph", group: "Panels", shortcut: ["⌘", "E"], keywords: "svg png json csv dot download",
      run: () => s.setExportOpen(true) },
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

    // ── Import and save ──────────────────────────────────────────────────
    { id: "io.import", title: "Import a folder, file or URL", group: "Import and save", shortcut: ["Alt", "I"], keywords: "open load zip archive cloud",
      run: () => dispatchFewerEvent(FEWER_IMPORT_FOLDER) },
    { id: "io.save", title: "Save graph to your account", group: "Import and save", shortcut: ["Alt", "S"], keywords: "cloud sync persist",
      run: saveGraph },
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

    // ── Layout ───────────────────────────────────────────────────────────
    { id: "layout.organize", title: "Organize the graph", group: "Layout", shortcut: ["Alt", "R"], keywords: "tidy relayout arrange",
      enabled: s.nodes.length > 0, disabledReason: "no cards", run: () => s.organizeAll(s.activeLeafId) },
    { id: "layout.cycle", title: "Cycle the layout direction", group: "Layout", shortcut: ["⌘", "L"], keywords: "rotate axis",
      enabled: s.nodes.length > 0, disabledReason: "no cards",
      run: () => s.setDirection(DIRECTIONS[(DIRECTIONS.indexOf(s.direction) + 1) % DIRECTIONS.length]) },
    ...DIRECTIONS.map((d): PaletteCommand => ({
      id: `layout.${d}`, title: DIRECTION_TITLE[d], group: "Layout", keywords: "direction orientation axis",
      enabled: s.direction !== d, disabledReason: "already set", run: () => s.setDirection(d),
    })),
    { id: "canvas.clear", title: "Clear the canvas", group: "Layout", shortcut: ["Alt", "⇧", "N"], keywords: "reset empty start over",
      enabled: s.nodes.length > 0, disabledReason: "no cards", run: () => s.reset() },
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

/** A command's best score across title, keywords and group, title first. */
export function scoreCommand(query: string, cmd: PaletteCommand): CommandScore | null {
  const title = scoreText(query, cmd.title);
  if (title) return { score: title.score * 3 + 2, matched: title.matched };
  const kw = cmd.keywords ? scoreText(query, cmd.keywords) : null;
  if (kw) return { score: kw.score * 2, matched: [] };
  const group = scoreText(query, cmd.group);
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
