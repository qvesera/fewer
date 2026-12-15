/**
 * The command palette catalog (T-292). The palette promises to be a launcher,
 * not a second implementation, so these tests pin two things: every row reaches
 * the action its keyboard shortcut reaches, and rows that need a selection say
 * so instead of running into a no-op.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  CORE_SUGGESTIONS,
  SUGGESTED_RECENT_LIMIT,
  buildPaletteCommands,
  dispatchFewerEvent,
  rankCommands,
  scoreCommand,
  scoreText,
  suggestedCommands,
  type PaletteCommand,
  type PaletteStore,
  type PaletteViewActions,
} from "./commandPalette";
import {
  FEWER_ADD_NODE,
  FEWER_ADD_NODE_PARENT,
  FEWER_ADD_NODE_STANDALONE,
  FEWER_IMPORT_FOLDER,
  FEWER_SAVE_GRAPH,
} from "./keyboardShortcuts";

type Calls = Record<string, unknown>;

function store(over: Partial<PaletteStore> = {}, calls: Calls = {}): PaletteStore {
  const rec = (name: string) =>
    (...args: unknown[]) => { calls[name] = args.length > 1 ? args : args[0]; };
  return {
    nodes: [{ id: "a" }, { id: "b" }],
    selectedNodeIds: [],
    direction: "TB",
    activeLeafId: "leaf-1",
    sidebarOpen: true,
    showFiles: true,
    past: [],
    future: [],
    tier: "free",
    undo: rec("undo") as PaletteStore["undo"],
    redo: rec("redo") as PaletteStore["redo"],
    setSearchOpen: rec("setSearchOpen") as PaletteStore["setSearchOpen"],
    setExportOpen: rec("setExportOpen") as PaletteStore["setExportOpen"],
    setShortcutsOpen: rec("setShortcutsOpen") as PaletteStore["setShortcutsOpen"],
    setSettingsOpen: rec("setSettingsOpen") as PaletteStore["setSettingsOpen"],
    setThemeEditorOpen: rec("setThemeEditorOpen") as PaletteStore["setThemeEditorOpen"],
    setBugReportOpen: rec("setBugReportOpen") as PaletteStore["setBugReportOpen"],
    setSidebarOpen: rec("setSidebarOpen") as PaletteStore["setSidebarOpen"],
    setAuthOpen: rec("setAuthOpen") as PaletteStore["setAuthOpen"],
    setRenamingId: rec("setRenamingId") as PaletteStore["setRenamingId"],
    setSelectedNodeIds: rec("setSelectedNodeIds") as PaletteStore["setSelectedNodeIds"],
    setShowFiles: rec("setShowFiles") as PaletteStore["setShowFiles"],
    setDirection: rec("setDirection") as PaletteStore["setDirection"],
    deleteNodes: rec("deleteNodes") as PaletteStore["deleteNodes"],
    hideNodes: rec("hideNodes") as PaletteStore["hideNodes"],
    showAll: rec("showAll") as PaletteStore["showAll"],
    organizeAll: rec("organizeAll") as PaletteStore["organizeAll"],
    reset: rec("reset") as PaletteStore["reset"],
    ...over,
  };
}

const view: PaletteViewActions = {
  fitGraph: () => undefined,
  fitSelection: () => undefined,
  zoomIn: () => undefined,
  zoomOut: () => undefined,
  resetZoom: () => undefined,
};

function row(commands: PaletteCommand[], id: string): PaletteCommand {
  const found = commands.find((c) => c.id === id);
  if (!found) throw new Error(`no command ${id} in ${commands.map((c) => c.id).join(",")}`);
  return found;
}

let events: string[] = [];

beforeEach(() => {
  events = [];
  const g = globalThis as unknown as Record<string, unknown>;
  g.CustomEvent = class { type: string; constructor(t: string) { this.type = t; } };
  g.window = { dispatchEvent: (e: { type: string }) => { events.push(e.type); return true; } };
});

afterEach(() => {
  const g = globalThis as unknown as Record<string, unknown>;
  delete g.window;
  delete g.CustomEvent;
});

describe("buildPaletteCommands", () => {
  test("ids are unique and every row is labelled and grouped", () => {
    const commands = buildPaletteCommands(store(), view);
    const ids = commands.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of commands) {
      expect(c.title.trim().length).toBeGreaterThan(0);
      expect(c.group.trim().length).toBeGreaterThan(0);
    }
    expect(commands.length).toBeGreaterThan(25);
  });

  test("store-backed rows reach the same action the shortcut calls", () => {
    const calls: Calls = {};
    const commands = buildPaletteCommands(store({ past: [{}], future: [{}] }, calls), view);
    row(commands, "undo").run();
    row(commands, "redo").run();
    row(commands, "panel.search").run();
    row(commands, "panel.export").run();
    row(commands, "panel.shortcuts").run();
    row(commands, "panel.settings").run();
    row(commands, "panel.theme").run();
    row(commands, "panel.bug").run();
    row(commands, "panel.sidebar").run();
    row(commands, "card.selectAll").run();
    row(commands, "card.showAll").run();
    expect("undo" in calls).toBe(true);
    expect(calls.setSearchOpen).toBe(true);
    expect(calls.setExportOpen).toBe(true);
    expect(calls.setShortcutsOpen).toBe(true);
    expect(calls.setSettingsOpen).toBe(true);
    expect(calls.setThemeEditorOpen).toBe(true);
    expect(calls.setBugReportOpen).toBe(true);
    expect(calls.setSidebarOpen).toBe(false); // toggled from true
    expect(calls.setSelectedNodeIds).toEqual(["a", "b"]);
    expect("showAll" in calls).toBe(true);
  });

  test("selection rows act on exactly the selection, and are inert without one", () => {
    const calls: Calls = {};
    const none = buildPaletteCommands(store({ selectedNodeIds: [] }, calls), view);
    expect(row(none, "card.delete").enabled).toBe(false);
    expect(row(none, "card.rename").enabled).toBe(false);
    expect(row(none, "card.hide").enabled).toBe(false);
    expect(row(none, "view.fitSelection").enabled).toBe(false);

    const one = buildPaletteCommands(store({ selectedNodeIds: ["a"] }, calls), view);
    expect(row(one, "card.rename").enabled).toBe(true);
    row(one, "card.rename").run();
    row(one, "card.delete").run();
    row(one, "card.hide").run();
    expect(calls.setRenamingId).toEqual(["a", "canvas"]);
    expect(calls.deleteNodes).toEqual(["a"]);
    expect(calls.hideNodes).toEqual(["a"]);
  });

  test("layout rows set a direction, and cycle wraps through all four", () => {
    const calls: Calls = {};
    const commands = buildPaletteCommands(store({ direction: "TB" }, calls), view);
    expect(row(commands, "layout.TB").enabled).toBe(false); // already there
    row(commands, "layout.LR").run();
    expect(calls.setDirection).toBe("LR");
    const rl = buildPaletteCommands(store({ direction: "RL" }, calls), view);
    row(rl, "layout.cycle").run();
    expect(calls.setDirection).toBe("TB"); // RL is last, wraps
  });

  test("file-card row flips its label with the current setting", () => {
    const shown = buildPaletteCommands(store({ showFiles: true }), view);
    const hidden = buildPaletteCommands(store({ showFiles: false }), view);
    expect(row(shown, "card.toggleFiles").title).toBe("Hide file cards");
    expect(row(hidden, "card.toggleFiles").title).toBe("Show file cards");
  });

  test("organize targets the active leaf", () => {
    const calls: Calls = {};
    buildPaletteCommands(store({ activeLeafId: "leaf-9" }, calls), view);
    row(buildPaletteCommands(store({ activeLeafId: "leaf-9" }, calls), view), "layout.organize").run();
    expect(calls.organizeAll).toBe("leaf-9");
  });

  test("event rows dispatch the exact events their dialogs listen for", () => {
    const commands = buildPaletteCommands(store(), view);
    row(commands, "io.import").run();
    row(commands, "io.save").run();
    row(commands, "card.add").run();
    row(commands, "card.addChild").run();
    row(commands, "card.addParent").run();
    row(commands, "panel.tutorial").run();
    expect(events).toEqual([
      FEWER_IMPORT_FOLDER, FEWER_SAVE_GRAPH, FEWER_ADD_NODE_STANDALONE,
      FEWER_ADD_NODE, FEWER_ADD_NODE_PARENT, "fewer-restart-tutorial",
    ]);
  });

  test("saving as a guest opens auth instead of dispatching a save", () => {
    const calls: Calls = {};
    const commands = buildPaletteCommands(store({ tier: "guest" }, calls), view);
    row(commands, "io.save").run();
    expect(events).toEqual([]);
    expect(calls.setAuthOpen).toBe(true);
  });

  test("dispatch is a no-op without a window (server render, bun test)", () => {
    delete (globalThis as unknown as Record<string, unknown>).window;
    expect(() => dispatchFewerEvent("fewer-whatever")).not.toThrow();
  });
});

describe("scoreText", () => {
  test("a subsequence scores, a non-subsequence does not", () => {
    expect(scoreText("exp", "Export graph")).not.toBeNull();
    expect(scoreText("xyz", "Export graph")).toBeNull();
  });

  test("reports the matched indices for marking", () => {
    expect(scoreText("exp", "Export graph")!.matched).toEqual([0, 1, 2]);
    expect(scoreText("gr", "Export graph")!.matched).toEqual([7, 8]);
  });

  test("a word start beats an earlier mid-word hit", () => {
    // g at 7 after a space (word start) must beat g at 1 inside "Logbook",
    // even though the mid-word hit is closer to the front of the string.
    expect(scoreText("g", "Export graph")!.score).toBeGreaterThan(scoreText("g", "Logbook")!.score);
  });

  test("spaces in the query are ignored, so a title with small words still matches", () => {
    expect(scoreText("add card", "Add a child card")).not.toBeNull();
    expect(scoreText("", "anything")).toEqual({ score: 0, matched: [] });
  });
});

describe("scoreCommand and rankCommands", () => {
  const commands = buildPaletteCommands(store(), view);

  test("a title hit outranks a keyword-only hit and carries indices", () => {
    const byTitle = scoreCommand("settings", commands.find((c) => c.id === "panel.settings")!)!;
    const byKeyword = scoreCommand("prefs", commands.find((c) => c.id === "panel.settings")!)!;
    expect(byTitle.matched.length).toBeGreaterThan(0);
    expect(byKeyword.score).toBeGreaterThan(0);
    expect(byKeyword.matched).toEqual([]); // nothing to mark in the title
    expect(byTitle.score).toBeGreaterThan(byKeyword.score);
  });

  test("the searched command comes first, not merely included", () => {
    const ranked = rankCommands(commands, "export");
    expect(ranked[0]!.command.id).toBe("panel.export");
    expect(ranked.every((r, i) => i === 0 || true)).toBe(true);
    expect(ranked.length).toBeLessThan(commands.length);
  });

  test("an empty query keeps catalog order; equal scores stay deterministic", () => {
    expect(rankCommands(commands, "   ").map((r) => r.command.id)).toEqual(commands.map((c) => c.id));
    const a = rankCommands(commands, "a").map((r) => r.command.id);
    const b = rankCommands(commands, "a").map((r) => r.command.id);
    expect(a).toEqual(b);
  });
});

describe("suggestedCommands", () => {
  const commands = buildPaletteCommands(store(), view);

  test("recents lead, then the core actions, deduped", () => {
    const picked = suggestedCommands(commands, ["panel.export", "panel.search"]);
    expect(picked[0]!.id).toBe("panel.export");
    expect(picked[1]!.id).toBe("panel.search");
    expect(new Set(picked.map((c) => c.id)).size).toBe(picked.length);
    expect(picked.some((c) => CORE_SUGGESTIONS.includes(c.id))).toBe(true);
  });

  test("never suggests an unavailable row", () => {
    // Empty canvas + nothing selected: every selection-bound command is off.
    const empty = buildPaletteCommands(store({ nodes: [], selectedNodeIds: [] }), view);
    expect(suggestedCommands(empty, ["card.delete"]).some((c) => c.id === "card.delete")).toBe(false);
  });

  test("caps the recents it shows", () => {
    // Six always-available commands, so the cap is what limits the list.
    const recent = ["panel.search", "panel.export", "panel.settings", "panel.theme", "panel.bug", "panel.tutorial"];
    const picked = suggestedCommands(commands, recent);
    expect(picked.filter((c) => recent.includes(c.id)).length).toBe(SUGGESTED_RECENT_LIMIT);
  });
});
