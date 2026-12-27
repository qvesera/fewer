import { describe, it, expect } from "bun:test";
import { createArea, accessibleLayout, saveLayoutToStorage, loadLayoutFromStorage, clearLayoutStorage } from "./panelLayout";
import {
  defaultTree, makeLeaf, leafList, leafCount,
  getPrimary, splitLeaf, joinLeaf, findLeaf, makeSplit,
  serializeTree, parseTree, migrateV1ToTree, isLeaf, isSplit, dedupeLeafIds, setLeafEditor,
  dockLeaf,
  dockEdgeAtPoint,
  dockBandRect,
  dockGrid,
  dockMinWidthVar,
  dockMinHeightVar,
  dockSubtreeMinWidth,
  dockSubtreeMinHeight,
  MIN_PANE_WIDTH,
  MIN_PANE_HEIGHT,
  DIVIDER_SIZE,
  type PanelLeaf,
  type PanelNode,
  type PanelSplit,
  type AreaEditor,
} from "./panelTree";
import {
  computeEffectiveHidden, type HideLayers,
  type ResolvedViewSettings,
  resolveViewSettings,
} from "./viewState";

const FILE_IDS = ["f1", "f2", "f3", "f4", "f5"];
const GLOBAL_HIDDEN = ["g1", "g2"];
const DEFAULT_RESOLVED: ResolvedViewSettings = {
  showFiles: true, minimapHidden: false, edgeStyle: "curved",
  edgeAnimated: true, edgeAnimatedSelectedOnly: false, edgeStrokeStyle: "solid",
  edgeWidth: 1.5, direction: "TB", hiddenIds: [], collapsedFolderIds: [],
  sortKey: "name", sortDir: "asc", shynessScale: 1,
  categoryFilter: [], tagFilter: [], maxDisplayDepth: 0,
};

describe("panelTree", () => {
  it("split + round-trip", () => {
    const root = defaultTree();
    const t = splitLeaf(root, root.area.id, "h");
    expect(leafCount(t)).toBe(2);
    expect(leafCount(parseTree(serializeTree(t))!)).toBe(2);
  });
  it("join + round-trip", () => {
    const root = splitLeaf(defaultTree(), defaultTree().area.id, "h");
    const leaves = leafList(root);
    const result = joinLeaf(root, leaves[0].area.id);
    expect(leafCount(result)).toBe(1);
  });
  it("migrate v1", () => {
    const t = migrateV1ToTree({ leftAreas: [createArea("layout")], rightAreas: [] });
    expect(leafCount(t)).toBe(2);
  });
  it("dedupe renames duplicate ids", () => {
    const a = createArea("graph");
    const root = { kind: "split", dir: "h", ratio: 0.5,
      first: { kind: "leaf", area: a, primary: true },
      second: { kind: "leaf", area: { ...a, width: 999 }, primary: false },
    } as any;
    const ids = leafList(dedupeLeafIds(root)).map((l) => l.area.id);
    expect(ids[0]).not.toBe(ids[1]);
    expect(ids.length).toBe(2);
  });
  it("splitLeaf preserves primary", () => {
    const root = defaultTree();
    const result = splitLeaf(root, root.area.id, "h");
    const p = leafList(result).find((l) => l.primary);
    expect(p).not.toBeNull();
    expect(p!.area.id).toBe(root.area.id);
  });
  it("splitLeaf side=start places the new sibling on the left/top", () => {
    const base = defaultTree();
    const root = splitLeaf(base, base.area.id, "h", 0.25, "start");
    const splitNode = root as PanelSplit;
    const newLeaf = splitNode.first as PanelLeaf;
    const original = splitNode.second as PanelLeaf;
    expect(isSplit(root)).toBe(true);
    expect(newLeaf.area.editor).toBe("graph");
    expect(newLeaf.area.id).not.toBe(base.area.id);
    expect(original.area.id).toBe(base.area.id);
    // Primary stays on the ORIGINAL leaf (now the second/right child)
    const primary = leafList(root).find((l) => l.primary)!;
    expect(primary.area.id).toBe(base.area.id);
  });
  it("splitLeaf side=end keeps the target first (right/bottom placement)", () => {
    const base = defaultTree();
    const root = splitLeaf(base, base.area.id, "v", 0.3, "end");
    const splitNode = root as PanelSplit;
    const original = splitNode.first as PanelLeaf;
    const newLeaf = splitNode.second as PanelLeaf;
    expect(isSplit(root)).toBe(true);
    expect(original.area.id).toBe(base.area.id);
    expect(newLeaf.area.id).not.toBe(base.area.id);
  });
});

describe("primary leaf pinned to graph", () => {
  it("setLeafEditor cannot change the primary leaf", () => {
    const root = defaultTree();
    const changed = setLeafEditor(root, root.area.id, "tags");
    expect(changed).toBe(root);
    expect(getPrimary(changed)!.area.editor).toBe("graph");
  });
  it("setLeafEditor still works on non-primary leaves", () => {
    const base = defaultTree();
    const root = splitLeaf(base, base.area.id, "h");
    const secondary = leafList(root).find((l) => !l.primary)!;
    const changed = setLeafEditor(root, secondary.area.id, "tags");
    expect(changed).not.toBe(root);
    expect(findLeaf(changed, secondary.area.id)!.area.editor).toBe("tags");
  });
  it("dedupeLeafIds pins an existing primary leaf back to graph", () => {
    const root = makeLeaf({ id: "p1", width: 480, editor: "tags" }, true);
    const p = getPrimary(dedupeLeafIds(root))!;
    expect(p.area.editor).toBe("graph");
  });
});

describe("computeEffectiveHidden", () => {
  const layers: HideLayers = {
    individual: ["a", "b"],
    subtrees: { "parent": ["c", "d"] },
    filesBulkActive: false,
    filesBulkExempt: [],
  };
  it("returns global when no layers", () => {
    expect(computeEffectiveHidden(GLOBAL_HIDDEN, undefined, FILE_IDS)).toEqual(GLOBAL_HIDDEN);
  });
  it("individual + subtree layers overlay global", () => {
    const r = computeEffectiveHidden(GLOBAL_HIDDEN, layers, FILE_IDS);
    expect(r.sort()).toEqual(["a", "b", "c", "d", "g1", "g2"].sort());
  });
  it("bulk files layer adds all files", () => {
    const bulk = { ...layers, filesBulkActive: true };
    const r = computeEffectiveHidden(GLOBAL_HIDDEN, bulk, FILE_IDS);
    expect(r.length).toBe(11);
    expect(r).toContain("f1");
  });
  it("bulk exempt excludes files from bulk layer", () => {
    const bulk = { ...layers, filesBulkActive: true, filesBulkExempt: ["f1"] };
    const r = computeEffectiveHidden(GLOBAL_HIDDEN, bulk, FILE_IDS);
    expect(r).not.toContain("f1");
    expect(r).toContain("f2");
  });
  it("hide A then bulk show -> A still hidden", () => {
    const l: HideLayers = { individual: ["A"], subtrees: {}, filesBulkActive: false, filesBulkExempt: [] };
    expect(computeEffectiveHidden([], l, ["A","B","C"])).toContain("A");
  });
  it("hide A then bulk hide then eye A -> A visible", () => {
    const l: HideLayers = { individual: [], subtrees: {}, filesBulkActive: false, filesBulkExempt: ["A"] };
    expect(computeEffectiveHidden([], l, ["A","B","C"])).not.toContain("A");
  });
  it("subtree show/hide per folder", () => {
    const l: HideLayers = { individual: [], subtrees: { "F": ["c1","c2"] }, filesBulkActive: false, filesBulkExempt: [] };
    expect(computeEffectiveHidden([], l, [])).toContain("c1");
    const cleared: HideLayers = { ...l, subtrees: {} };
    expect(computeEffectiveHidden([], cleared, [])).toHaveLength(0);
  });
});

describe("resolveViewSettings with hideLayers", () => {
  it("no layers -> global defaults", () => {
    const r = resolveViewSettings({}, "x", DEFAULT_RESOLVED, GLOBAL_HIDDEN, FILE_IDS);
    expect(r.showFiles).toBe(true);
    expect(r.hiddenIds).toEqual(GLOBAL_HIDDEN);
  });
  it("bulk active -> showFiles false + files hidden", () => {
    const vs = { hideLayers: { individual: [], subtrees: {}, filesBulkActive: true, filesBulkExempt: [] } };
    const r = resolveViewSettings({ "x": vs }, "x", DEFAULT_RESOLVED, [], FILE_IDS);
    expect(r.showFiles).toBe(false);
    expect(r.hiddenIds).toContain("f1");
    expect(r.hiddenIds).toContain("f5");
  });
  it("bulk active with exempt -> exempt file visible", () => {
    const vs = { hideLayers: { individual: [], subtrees: {}, filesBulkActive: true, filesBulkExempt: ["f1"] } };
    const r = resolveViewSettings({ "x": vs }, "x", DEFAULT_RESOLVED, [], FILE_IDS);
    expect(r.hiddenIds).not.toContain("f1");
    expect(r.hiddenIds).toContain("f2");
  });
});

// ── accessibleLayout + keepStoredTree ───────────────────────

describe("accessibleLayout", () => {
  it("pro workspace returns the tree unchanged", () => {
    const root = defaultTree();
    const tree = splitLeaf(root, root.area.id, "h");
    expect(leafCount(tree)).toBe(2);
    expect(accessibleLayout(tree, true)).toBe(tree); // same reference
  });

  it("non-pro workspace returns the default single-graph leaf", () => {
    const root = defaultTree();
    const tree = splitLeaf(root, root.area.id, "h");
    const result = accessibleLayout(tree, false);
    expect(leafCount(result)).toBe(1);
    expect(isLeaf(result)).toBe(true);
    expect(result.kind === "leaf" && result.area.editor).toBe("graph");
    expect(result.kind === "leaf" && result.primary).toBe(true);
  });
});

describe("saveLayoutToStorage keepStoredTree", () => {
  it("keepStoredTree preserves previously stored panelTree", () => {
    if (typeof window === "undefined") return; // SSR guard, no localStorage
    clearLayoutStorage();
    // Seed a stored tree (split with layout leaf).
    const stored = defaultTree();
    const splitStored = splitLeaf(stored, stored.area.id, "h");
    saveLayoutToStorage({ sidebarSide: "left", panelTree: splitStored });
    expect(leafCount(loadLayoutFromStorage()!.panelTree)).toBe(2);

    // Overwrite with a different tree but keepStoredTree=true.
    const newDefault = defaultTree();
    saveLayoutToStorage(
      { sidebarSide: "right", panelTree: newDefault },
      { keepStoredTree: true },
    );
    const after = loadLayoutFromStorage()!;
    expect(after.sidebarSide).toBe("right");
    // Tree should be the originally stored split, not the new default.
    expect(leafCount(after.panelTree)).toBe(2);
    clearLayoutStorage();
  });

  it("keepStoredTree=false overwrites the tree", () => {
    if (typeof window === "undefined") return;
    clearLayoutStorage();
    const root = defaultTree();
    const split = splitLeaf(root, root.area.id, "h");
    saveLayoutToStorage({ sidebarSide: "left", panelTree: split });
    expect(leafCount(loadLayoutFromStorage()!.panelTree)).toBe(2);

    saveLayoutToStorage({ sidebarSide: "right", panelTree: defaultTree() });
    expect(leafCount(loadLayoutFromStorage()!.panelTree)).toBe(1);
    clearLayoutStorage();
  });
});

describe("dockLeaf (drag a section onto a leaf edge)", () => {
  it("left → new leaf before the target", () => {
    const root = defaultTree();
    const tree = dockLeaf(root, root.area.id, "left", "tags");
    const list = leafList(tree);
    expect(list.map((l) => l.area.editor)).toEqual(["tags", "graph"]);
    expect(list[1].area.id).toBe(root.area.id);
    expect(isSplit(tree) && tree.dir).toBe("h");
  });

  it("right → new leaf after the target", () => {
    const root = defaultTree();
    const tree = dockLeaf(root, root.area.id, "right", "analytics");
    const list = leafList(tree);
    expect(list.map((l) => l.area.editor)).toEqual(["graph", "analytics"]);
    expect(isSplit(tree) && tree.dir).toBe("h");
  });

  it("top and bottom → vertical split, before and after the target", () => {
    const root = defaultTree();
    const top = dockLeaf(root, root.area.id, "top", "tags");
    expect(isSplit(top) && top.dir).toBe("v");
    expect(leafList(top).map((l) => l.area.editor)).toEqual(["tags", "graph"]);

    const bottom = dockLeaf(root, root.area.id, "bottom", "analytics");
    expect(isSplit(bottom) && bottom.dir).toBe("v");
    expect(leafList(bottom).map((l) => l.area.editor)).toEqual(["graph", "analytics"]);
  });

  it("splits only the target leaf: a middle leaf docks between its neighbours, the rest untouched", () => {
    const root = defaultTree();
    const graphId = root.area.id;
    const tree = dockLeaf(root, graphId, "right", "tags");
    const tagsId = leafList(tree)[1].area.id;
    const withRules = dockLeaf(tree, tagsId, "right", "rules");
    expect(leafList(withRules).map((l) => l.area.editor)).toEqual(["graph", "tags", "rules"]);
    expect(leafList(withRules)[0].area.id).toBe(graphId); // graph leaf untouched
    const before = dockLeaf(tree, tagsId, "left", "rules");
    expect(leafList(before).map((l) => l.area.editor)).toEqual(["graph", "rules", "tags"]);
  });

  it("new pane share: left/top puts the share on the new first child, right/bottom on the target", () => {
    const root = defaultTree();
    const left = dockLeaf(root, root.area.id, "left", "tags", { newShare: 0.3 });
    expect(isSplit(left) && left.ratio).toBeCloseTo(0.3, 5);
    const right = dockLeaf(root, root.area.id, "right", "tags", { newShare: 0.3 });
    expect(isSplit(right) && right.ratio).toBeCloseTo(0.7, 5);
  });

  it("keeps the primary flag on the original graph leaf", () => {
    const root = defaultTree();
    const tree = dockLeaf(root, root.area.id, "left", "tags");
    expect(getPrimary(tree)?.area.id).toBe(root.area.id);
  });

  it("an unknown target leaf leaves the tree unchanged", () => {
    const root = defaultTree();
    expect(dockLeaf(root, "nope", "right", "tags")).toBe(root);
  });
});

describe("dockEdgeAtPoint", () => {
  const rect = { left: 200, right: 1000, top: 0, bottom: 800 };
  it("picks the nearest edge inside the outer band", () => {
    expect(dockEdgeAtPoint(250, 400, rect)).toBe("left");
    expect(dockEdgeAtPoint(960, 400, rect)).toBe("right");
    expect(dockEdgeAtPoint(600, 50, rect)).toBe("top");
    expect(dockEdgeAtPoint(600, 780, rect)).toBe("bottom");
  });
  it("returns null in the central band", () => {
    expect(dockEdgeAtPoint(600, 400, rect)).toBeNull();
  });
  it("returns null for a degenerate rect", () => {
    expect(dockEdgeAtPoint(10, 10, { left: 0, right: 0, top: 0, bottom: 10 })).toBeNull();
  });
});

describe("dockGrid", () => {
  it("a single leaf is 1x1", () => {
    expect(dockGrid(defaultTree())).toEqual({ cols: 1, rows: 1 });
  });

  it("h splits add columns, v splits add rows; the other axis takes the max", () => {
    const leaf = () => makeLeaf(createArea("layout"));
    const h = makeSplit("h", leaf(), leaf());
    expect(dockGrid(h)).toEqual({ cols: 2, rows: 1 });
    const v = makeSplit("v", leaf(), leaf());
    expect(dockGrid(v)).toEqual({ cols: 1, rows: 2 });
    // leaf | (leaf | (leaf / leaf)): 3 columns, 2 rows.
    const nested = makeSplit("h", leaf(), makeSplit("h", leaf(), makeSplit("v", leaf(), leaf())));
    expect(dockGrid(nested)).toEqual({ cols: 3, rows: 2 });
  });

  it("the 8-pane right-edge docking chain is 8 columns and needs 1628px at the 200px minimum", () => {
    let tree: PanelNode = defaultTree();
    const editors = ["file", "directories", "tags", "rules", "hidden", "analytics", "directories"] as const;
    for (const editor of editors) {
      const leaves = leafList(tree);
      tree = dockLeaf(tree, leaves[leaves.length - 1].area.id, "right", editor);
    }
    const grid = dockGrid(tree);
    expect(grid).toEqual({ cols: 8, rows: 1 });
    // 8 * 200 + 7 * 4: fits the ~1705px workspace of a 1920px window.
    expect(grid.cols * MIN_PANE_WIDTH + (grid.cols - 1) * DIVIDER_SIZE).toBe(1628);
  });
});

describe("minimum-size CSS expressions", () => {
  it("a pane minimum is the preferred size while it fits, else workspace/count minus a divider", () => {
    expect(dockMinWidthVar(1)).toBe("min(200px, calc(100cqi / 1 - 4px))");
    expect(dockMinWidthVar(8)).toBe("min(200px, calc(100cqi / 8 - 4px))");
    expect(dockMinHeightVar(3)).toBe("min(140px, calc(100cqb / 3 - 4px))");
    expect(MIN_PANE_WIDTH).toBe(200);
    expect(MIN_PANE_HEIGHT).toBe(140);
  });

  it("a subtree minimum is count times the pane minimum plus its dividers", () => {
    expect(dockSubtreeMinWidth(1)).toBe("var(--dock-min-w)");
    expect(dockSubtreeMinWidth(3)).toBe("calc(3 * var(--dock-min-w) + 8px)");
    expect(dockSubtreeMinHeight(1)).toBe("var(--dock-min-h)");
    expect(dockSubtreeMinHeight(2)).toBe("calc(2 * var(--dock-min-h) + 4px)");
  });
});

describe("dockBandRect", () => {
  const rect = { left: 100, right: 500, top: 50, bottom: 450 }; // 400 x 400
  it("left and right strips are 25% wide, full height", () => {
    expect(dockBandRect("left", rect)).toEqual({ left: 100, top: 50, width: 100, height: 400 });
    expect(dockBandRect("right", rect)).toEqual({ left: 400, top: 50, width: 100, height: 400 });
  });
  it("top and bottom strips are 25% tall, full width", () => {
    expect(dockBandRect("top", rect)).toEqual({ left: 100, top: 50, width: 400, height: 100 });
    expect(dockBandRect("bottom", rect)).toEqual({ left: 100, top: 350, width: 400, height: 100 });
  });
});

describe("T-411: retired editors migrate into the merged panels", () => {
  it("a saved Disk Usage pane opens as Graph Stats", () => {
    const saved = {
      kind: "split",
      dir: "h",
      ratio: 0.75,
      first: { kind: "leaf", area: { id: "primary", width: 480, editor: "graph" }, primary: true },
      second: { kind: "leaf", area: { id: "usage-1", width: 280, editor: "usage" } },
    };
    const tree = parseTree(saved as never)!;
    expect(tree).not.toBeNull();
    expect(leafList(tree).map((l) => l.area.editor)).toEqual(["graph", "analytics"]);
  });

  it("a saved Connection Style pane opens as Layout", () => {
    const saved = {
      kind: "split",
      dir: "h",
      ratio: 0.75,
      first: { kind: "leaf", area: { id: "primary", width: 480, editor: "graph" }, primary: true },
      second: { kind: "leaf", area: { id: "edges-1", width: 280, editor: "edges" } },
    };
    const tree = parseTree(saved as never)!;
    expect(tree).not.toBeNull();
    expect(leafList(tree).map((l) => l.area.editor)).toEqual(["graph", "layout"]);
  });

  it("T-412: a saved Gallery pane opens as Saved", () => {
    const saved = {
      kind: "split",
      dir: "h",
      ratio: 0.75,
      first: { kind: "leaf", area: { id: "primary", width: 480, editor: "graph" }, primary: true },
      second: { kind: "leaf", area: { id: "gallery-1", width: 280, editor: "gallery" } },
    };
    const tree = parseTree(saved as never)!;
    expect(tree).not.toBeNull();
    expect(leafList(tree).map((l) => l.area.editor)).toEqual(["graph", "directories"]);
  });

  it("T-412: a saved Recently Deleted pane opens as Saved", () => {
    const saved = {
      kind: "split",
      dir: "h",
      ratio: 0.75,
      first: { kind: "leaf", area: { id: "primary", width: 480, editor: "graph" }, primary: true },
      second: { kind: "leaf", area: { id: "deleted-1", width: 280, editor: "deleted" } },
    };
    const tree = parseTree(saved as never)!;
    expect(tree).not.toBeNull();
    expect(leafList(tree).map((l) => l.area.editor)).toEqual(["graph", "directories"]);
  });

  it("dockLeaf accepts the merged editors like any other section", () => {
    const root = defaultTree();
    const tree = dockLeaf(root, root.area.id, "right", "analytics");
    expect(leafList(tree)[1].area.editor).toBe("analytics");
  });
});

describe("T-278: every catalog editor survives parseTree", () => {
  const savedWith = (editor: AreaEditor) => ({
    kind: "split",
    dir: "h",
    ratio: 0.75,
    first: { kind: "leaf", area: { id: "primary", width: 480, editor: "graph" }, primary: true },
    second: { kind: "leaf", area: { id: "other-1", width: 280, editor } },
  });

  // parseTree drops the whole layout for one unknown editor, so the allowlist
  // drifting from the AreaEditor union used to reset saved workspaces.
  const EDITORS: AreaEditor[] = [
    "file", "directories", "layout", "hidden", "tags", "rules", "analytics",
  ];
  for (const editor of EDITORS) {
    it(`keeps a ${editor} pane`, () => {
      const tree = parseTree(savedWith(editor) as never)!;
      expect(leafList(tree).map((l) => l.area.editor)).toEqual(["graph", editor]);
    });
  }

  it("dockLeaf accepts the Saved editor like any other section", () => {
    const root = defaultTree();
    const tree = dockLeaf(root, root.area.id, "right", "directories");
    expect(leafList(tree)[1].area.editor).toBe("directories");
  });
});
