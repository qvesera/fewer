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
  isArgumentPending,
  parseArgumentQuery,
  resolveArgument,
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
  FEWER_SAVE_GRAPH_AS,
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
    sortKey: "name",
    sortDir: "asc",
    shynessScale: 1,
    maxDisplayDepth: 0,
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
    autoOrganizeGraph: rec("autoOrganizeGraph") as PaletteStore["autoOrganizeGraph"],
    triggerRulesPanelExpand: rec("triggerRulesPanelExpand") as PaletteStore["triggerRulesPanelExpand"],
    reset: rec("reset") as PaletteStore["reset"],
    setClearCanvasConfirmOpen: rec("setClearCanvasConfirmOpen") as PaletteStore["setClearCanvasConfirmOpen"],
    setSortKey: rec("setSortKey") as PaletteStore["setSortKey"],
    setSortDir: rec("setSortDir") as PaletteStore["setSortDir"],
    setShynessScale: rec("setShynessScale") as PaletteStore["setShynessScale"],
    setMaxDisplayDepth: rec("setMaxDisplayDepth") as PaletteStore["setMaxDisplayDepth"],
    setExportSettings: rec("setExportSettings") as PaletteStore["setExportSettings"],
    ...over,
  };
}

const view: PaletteViewActions = {
  fitGraph: () => undefined,
  fitSelection: () => undefined,
  zoomIn: () => undefined,
  zoomOut: () => undefined,
  resetZoom: () => undefined,
  zoomTo: () => undefined,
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

  test("layout direction is one command with a value, and cycle still wraps", () => {
    const calls: Calls = {};
    const commands = buildPaletteCommands(store({ direction: "TB" }, calls), view);
    const direction = row(commands, "layout.direction");
    expect(direction.arg?.kind).toBe("enum");
    direction.run("lr");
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

  test("organize into folders reaches autoOrganizeGraph with its grouping (T-273)", () => {
    const calls: Calls = {};
    row(buildPaletteCommands(store({}, calls), view), "layout.organizeByTag").run();
    expect(calls.autoOrganizeGraph).toBe("tag");
    row(buildPaletteCommands(store({}, calls), view), "layout.organizeByType").run();
    expect(calls.autoOrganizeGraph).toBe("type");
  });

  test("rules rows are Pro-only: run dispatches the event, manage opens the panel (T-272)", () => {
    const calls: Calls = {};
    const pro = buildPaletteCommands(store({ tier: "pro" }, calls), view);
    row(pro, "rules.manage").run();
    expect(calls.setSidebarOpen).toBe(true);
    expect("triggerRulesPanelExpand" in calls).toBe(true);
    // The run row hands off to the app-wide listener (the toast lives there).
    row(pro, "rules.run").run();
    expect(events).toContain("fewer-rules-run");

    const free = buildPaletteCommands(store({ tier: "free" }, calls), view);
    expect(row(free, "rules.run").enabled).toBe(false);
    expect(row(free, "rules.manage").disabledReason).toBe("needs Pro");
  });

  test("event rows dispatch the exact events their dialogs listen for", () => {
    const commands = buildPaletteCommands(store(), view);
    row(commands, "io.import").run();
    row(commands, "io.save").run();
    row(commands, "io.saveAs").run();
    row(commands, "card.add").run();
    row(commands, "card.addChild").run();
    row(commands, "card.addParent").run();
    row(commands, "panel.tutorial").run();
    expect(events).toEqual([
      FEWER_IMPORT_FOLDER, FEWER_SAVE_GRAPH, FEWER_SAVE_GRAPH_AS, FEWER_ADD_NODE_STANDALONE,
      FEWER_ADD_NODE, FEWER_ADD_NODE_PARENT, "fewer-restart-tutorial",
    ]);
  });

  test("the goals row dispatches the goal browser event", () => {
    const commands = buildPaletteCommands(store(), view);
    row(commands, "panel.tutorialGoals").run();
    expect(events).toEqual(["fewer-open-tutorial-goals"]);
  });

  test("saving as a guest opens auth instead of dispatching a save", () => {
    const calls: Calls = {};
    const commands = buildPaletteCommands(store({ tier: "guest" }, calls), view);
    row(commands, "io.save").run();
    row(commands, "io.saveAs").run();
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

  test("a query cannot scatter letters across unrelated keyword words", () => {
    // "expo" used to hit Layout direction via orientation + axis + top + bottom.
    const ranked = rankCommands(commands, "expo").map((r) => r.command.id);
    expect(ranked).toContain("panel.export");
    expect(ranked).not.toContain("layout.direction");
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

describe("inline arguments", () => {
  const commands = buildPaletteCommands(store(), view);

  test("the trigger word opens the form, the rest is the value", () => {
    expect(parseArgumentQuery(commands, "zoom 150")?.command.id).toBe("view.zoomTo");
    expect(parseArgumentQuery(commands, "zoom 150")?.raw).toBe("150");
    expect(parseArgumentQuery(commands, "layout lr")?.command.id).toBe("layout.direction");
    expect(parseArgumentQuery(commands, "layout lr")?.raw).toBe("lr");
    // Bare trigger: the form is open with nothing typed yet.
    expect(parseArgumentQuery(commands, "export")?.raw).toBe("");
    // No space, no trigger.
    expect(parseArgumentQuery(commands, "exports")).toBeNull();
    expect(parseArgumentQuery(commands, "undo")).toBeNull();
  });

  test("a number clamps to the command's range and says so", () => {
    const zoom = row(commands, "view.zoomTo");
    expect(resolveArgument(zoom, "150")).toEqual({ ok: true, value: "150", label: "Zoom to 150%", clamped: false });
    expect(resolveArgument(zoom, "9000")).toEqual({ ok: true, value: "400", label: "Zoom to 400%", clamped: true });
    expect(resolveArgument(zoom, "0").ok && resolveArgument(zoom, "0")).toMatchObject({ value: "25" });
    expect(resolveArgument(zoom, "").ok).toBe(false);
    expect(resolveArgument(zoom, "abc").ok).toBe(false);
  });

  test("an enum takes an exact or unique prefix match, and offers options otherwise", () => {
    const exp = row(commands, "panel.export");
    expect(resolveArgument(exp, "png")).toMatchObject({ ok: true, value: "png" });
    expect(resolveArgument(exp, "PNG")).toMatchObject({ ok: true, value: "png" });
    expect(resolveArgument(exp, "p")).toMatchObject({ ok: true, value: "png" });
    const ambiguous = resolveArgument(exp, "c"); // csv / changes
    expect(ambiguous.ok).toBe(false);
    expect(!ambiguous.ok && ambiguous.options).toEqual(["csv", "changes"]);
    const unknown = resolveArgument(exp, "tiff");
    expect(unknown.ok).toBe(false);
    expect(!unknown.ok && unknown.hint).toContain("no format matches");
  });

  test("running with a value reaches the same action as the shortcut", () => {
    const calls: Calls = {};
    const zoomCalls: number[] = [];
    const withSpies: PaletteViewActions = { ...view, zoomTo: (p) => { zoomCalls.push(p); } };
    const local = buildPaletteCommands(store({}, calls), withSpies);

    row(local, "panel.export").run("png");
    expect(calls.setExportSettings).toEqual({ format: "png" });
    expect(calls.setExportOpen).toBe(true);

    row(local, "layout.direction").run("BT");
    expect(calls.setDirection).toBe("BT");

    row(local, "view.zoomTo").run("150");
    expect(zoomCalls).toEqual([150]);
  });

  test("a trigger word only takes the field while a value is pending", () => {
    const exp = row(commands, "panel.export");
    const zoom = row(commands, "view.zoomTo");
    expect(isArgumentPending(exp, "")).toBe(true);
    expect(isArgumentPending(exp, "png")).toBe(true);
    expect(isArgumentPending(exp, "p")).toBe(true);
    // Not a format and not a prefix of one: the query belongs to the results.
    expect(isArgumentPending(exp, "graph")).toBe(false);
    expect(isArgumentPending(zoom, "150")).toBe(true);
    expect(isArgumentPending(zoom, "15%")).toBe(true);
    expect(isArgumentPending(zoom, "abc")).toBe(false);
    expect(isArgumentPending(row(commands, "undo"), "anything")).toBe(false);
  });

  test("the option list is labelled for the user, not raw codes", () => {
    const dir = row(commands, "layout.direction");
    expect(dir.arg?.optionLabel?.("LR")).toBe("Layout: left to right");
    expect(dir.arg?.label("LR")).toBe("Layout: left to right");
  });
});

describe("setting controls (T-365)", () => {
  test("a setting query finds its row instead of the empty state", () => {
    const commands = buildPaletteCommands(store(), view);
    expect(rankCommands(commands, "crown shyness")[0]!.command.id).toBe("setting.crownShyness");
    expect(rankCommands(commands, "max depth")[0]!.command.id).toBe("setting.maxDepth");
    expect(rankCommands(commands, "ascending")[0]!.command.id).toBe("setting.sortDir");
    expect(rankCommands(commands, "orientation")[0]!.command.id).toBe("layout.direction");
  });

  test("each control reads the snapshot value and writes through its setter", () => {
    const calls: Calls = {};
    const commands = buildPaletteCommands(store(
      { sortKey: "size", sortDir: "desc", shynessScale: 1.5, maxDisplayDepth: 4 },
      calls,
    ), view);
    const shy = row(commands, "setting.crownShyness").control!;
    expect(shy.value).toBe(1.5);
    shy.apply(2.5);
    expect(calls.setShynessScale).toBe(2.5);
    const depth = row(commands, "setting.maxDepth").control!;
    expect(depth.value).toBe(4);
    depth.apply(7);
    expect(calls.setMaxDisplayDepth).toBe(7);
    const key = row(commands, "setting.sortKey").control!;
    expect(key.value).toBe("size");
    key.apply("type");
    expect(calls.setSortKey).toBe("type");
    const dir = row(commands, "setting.sortDir").control!;
    expect(dir.value).toBe("desc");
    dir.apply("asc");
    expect(calls.setSortDir).toBe("asc");
    const layout = row(commands, "layout.direction").control!;
    expect(layout.value).toBe("TB");
    layout.apply("lr");
    expect(calls.setDirection).toBe("LR");
  });

  test("ranges and options match the sidebar controls", () => {
    const commands = buildPaletteCommands(store(), view);
    const shy = row(commands, "setting.crownShyness").control!;
    expect([shy.kind, shy.min, shy.max, shy.step]).toEqual(["number", 0, 3, 0.1]);
    const depth = row(commands, "setting.maxDepth").control!;
    expect([depth.kind, depth.min, depth.max, depth.step]).toEqual(["number", 0, 10, 1]);
    expect(row(commands, "setting.sortKey").control!.options!.map((o) => o.value)).toEqual(["name", "size", "type"]);
    expect(row(commands, "setting.sortDir").control!.options!.map((o) => o.value)).toEqual(["asc", "desc"]);
    expect(row(commands, "layout.direction").control!.options!.map((o) => o.value)).toEqual(["TB", "LR", "BT", "RL"]);
  });

  test("number readouts format like the sidebar", () => {
    const commands = buildPaletteCommands(store(), view);
    expect(row(commands, "setting.crownShyness").control!.format!(1)).toBe("1.0×");
    expect(row(commands, "setting.maxDepth").control!.format!(0)).toBe("Unlimited");
    expect(row(commands, "setting.maxDepth").control!.format!(6)).toBe("6 lvl");
  });

  test("a setting row does not depend on a card selection, layout direction still does", () => {
    const empty = buildPaletteCommands(store({ nodes: [], selectedNodeIds: [] }), view);
    expect(row(empty, "setting.crownShyness").enabled).toBeUndefined();
    expect(row(empty, "setting.sortKey").enabled).toBeUndefined();
    expect(row(empty, "layout.direction").enabled).toBe(false);
    expect(row(empty, "layout.direction").control).toBeDefined();
  });

  test("the typed grammar still works beside the control", () => {
    const commands = buildPaletteCommands(store(), view);
    expect(parseArgumentQuery(commands, "layout lr")?.command.id).toBe("layout.direction");
    expect(parseArgumentQuery(commands, "crown shyness")).toBeNull();
  });
});
