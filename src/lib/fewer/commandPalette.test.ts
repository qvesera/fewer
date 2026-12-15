/**
 * The command palette catalog (T-292). The palette promises to be a launcher,
 * not a second implementation, so these tests pin two things: every row reaches
 * the action its keyboard shortcut reaches, and rows that need a selection say
 * so instead of running into a no-op.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  buildPaletteCommands,
  dispatchFewerEvent,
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
