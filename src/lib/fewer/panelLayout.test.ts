import { describe, it, expect } from "bun:test";
import { createArea, accessibleLayout, saveLayoutToStorage, loadLayoutFromStorage, clearLayoutStorage } from "./panelLayout";
import {
  defaultTree, makeLeaf, leafList, leafCount,
  getPrimary, splitLeaf, joinLeaf, findLeaf,
  serializeTree, parseTree, migrateV1ToTree, isLeaf, isSplit, dedupeLeafIds, setLeafEditor,
  insertLeafAtEdge,
  dropSideForX,
  type PanelLeaf,
  type PanelSplit,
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

describe("insertLeafAtEdge", () => {
  it("left → new editor is first in leafList", () => {
    const root = defaultTree();
    const tree = insertLeafAtEdge(root, "left", "tags");
    const list = leafList(tree);
    expect(list.length).toBe(2);
    expect(list[0].area.editor).toBe("tags");
    expect(list[0].area.id).not.toBe(root.area.id);
  });
  it("right → new editor is last in leafList", () => {
    const root = defaultTree();
    const tree = insertLeafAtEdge(root, "right", "analytics");
    const list = leafList(tree);
    expect(list.length).toBe(2);
    expect(list[1].area.editor).toBe("analytics");
  });
});

describe("T-291: the disk-usage editor is dockable", () => {
  it("a saved layout with a Disk Usage pane survives parseTree", () => {
    const saved = {
      kind: "split",
      dir: "h",
      ratio: 0.75,
      first: { kind: "leaf", area: { id: "primary", width: 480, editor: "graph" }, primary: true },
      second: { kind: "leaf", area: { id: "usage-1", width: 280, editor: "usage" } },
    };
    const tree = parseTree(saved as never)!;
    expect(tree).not.toBeNull();
    expect(leafList(tree).map((l) => l.area.editor)).toEqual(["graph", "usage"]);
  });

  it("insertLeafAtEdge accepts it like any other section", () => {
    const tree = insertLeafAtEdge(defaultTree(), "right", "usage");
    expect(leafList(tree)[1].area.editor).toBe("usage");
  });
});

describe("dropSideForX", () => {
  it("returns left when pointer is in the left half", () => {
    expect(dropSideForX(300, { left: 200, right: 1000 })).toBe("left");
  });
  it("returns right when pointer is in the right half", () => {
    expect(dropSideForX(700, { left: 200, right: 1000 })).toBe("right");
  });
  it("returns right when pointer is exactly at the midpoint", () => {
    expect(dropSideForX(600, { left: 200, right: 1000 })).toBe("right");
  });
});
