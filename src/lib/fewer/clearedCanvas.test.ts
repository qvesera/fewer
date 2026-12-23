import { describe, expect, test } from "bun:test";
import {
  MAX_CLEARED_BYTES,
  MAX_CLEARED_ENTRIES,
  buildClearedSnapshot,
  clearedLabel,
  clearedRestorePatch,
  deleteClearedSnapshot,
  forgetAllClearedSnapshots,
  forgetClearedSnapshot,
  getClearedSnapshot,
  listClearedSnapshots,
  peekClearedSnapshot,
  planClearedEvictions,
  rememberClearedSnapshot,
  saveClearedSnapshot,
  type ClearedCanvasMeta,
} from "./clearedCanvas";
import type { FewerEdge, FewerNode } from "./types";

const folderNode = (id: string): FewerNode =>
  ({
    id,
    type: "folder",
    position: { x: 1, y: 2 },
    data: { label: id, path: `/${id}`, type: "folder" },
    selected: true,
    dragging: true,
    measured: { width: 10, height: 10 },
  }) as unknown as FewerNode;

const edge = (source: string, target: string): FewerEdge =>
  ({ id: `e-${source}-${target}`, source, target }) as unknown as FewerEdge;

const meta = (id: string, createdAt: string, bytes: number): ClearedCanvasMeta => ({
  id,
  createdAt,
  label: id,
  cardCount: 1,
  connectionCount: 0,
  bytes,
});

describe("clearedCanvas", () => {
  test("buildClearedSnapshot captures the canvas, its groups, tags, baseline, source and view", () => {
    const snap = buildClearedSnapshot(
      {
        nodes: [folderNode("a"), folderNode("b")],
        edges: [edge("a", "b")],
        tags: [{ id: "t1", label: "T", color: "#ff0000" }],
        groups: [{ id: "g1", title: "G", note: "", memberIds: ["a"] }],
        dataSource: "directory",
        localRootPath: "/work/project",
        currentDirectory: { id: "g-1", name: "My Project", role: "owner" },
        baseline: [{ id: "a", path: "project/a", type: "folder" }],
        hiddenIds: ["b"],
        showFiles: false,
        maxDisplayDepth: 4,
        autoHideThreshold: 12,
        autoHiddenIds: ["b"],
        categoryFilter: [],
        categoryHiddenIds: [],
        independentlyHiddenIds: ["b"],
        tagFilter: ["t1"],
        tagFilterHiddenIds: ["b"],
      },
      new Date("2026-12-23T10:00:00Z"),
    );

    expect(snap.meta.createdAt).toBe("2026-12-23T10:00:00.000Z");
    expect(snap.meta.label).toBe("My Project");
    expect(snap.meta.cardCount).toBe(2);
    expect(snap.meta.connectionCount).toBe(1);
    expect(snap.meta.bytes).toBeGreaterThan(0);
    // Transient React Flow fields are stripped, like every other save path.
    expect("selected" in snap.data.nodes[0]).toBe(false);
    expect("dragging" in snap.data.nodes[0]).toBe(false);
    expect("measured" in snap.data.nodes[0]).toBe(false);
    expect(snap.data.tags).toHaveLength(1);
    expect(snap.data.groups).toHaveLength(1);
    expect(snap.data.localRootPath).toBe("/work/project");
    expect(snap.data.baseline).toEqual([{ id: "a", path: "project/a", type: "folder" }]);
    expect(snap.dataSource).toBe("directory");
    expect(snap.currentDirectory?.name).toBe("My Project");
    expect(snap.view.hiddenIds).toEqual(["b"]);
    expect(snap.view.showFiles).toBe(false);
    expect(snap.view.maxDisplayDepth).toBe(4);
    expect(snap.view.tagFilter).toEqual(["t1"]);
    expect(snap.view.tagFilterHiddenIds).toEqual(["b"]);
  });

  test("clearedLabel names the canvas: saved directory, then root folder, then source", () => {
    expect(
      clearedLabel({
        currentDirectory: { id: "1", name: "Saved Dir", role: "owner" },
        localRootPath: "/x/y",
        dataSource: "saved",
      }),
    ).toBe("Saved Dir");
    expect(
      clearedLabel({ currentDirectory: null, localRootPath: "/work/project/", dataSource: "directory" }),
    ).toBe("project");
    expect(clearedLabel({ currentDirectory: null, localRootPath: null, dataSource: "sample" })).toBe(
      "Sample graph",
    );
    expect(clearedLabel({})).toBe("This canvas");
  });

  test("planClearedEvictions drops oldest entries first for the count and byte caps", () => {
    const a = meta("a", "2026-12-01T00:00:00Z", 100);
    const b = meta("b", "2026-12-02T00:00:00Z", 100);
    const c = meta("c", "2026-12-03T00:00:00Z", 100);

    // Count cap: one over the cap, so the oldest goes regardless of list order.
    expect(planClearedEvictions([c, a, b], { bytes: 100 }, { maxEntries: 3, maxBytes: 10_000 })).toEqual(["a"]);
    // Byte cap bites harder than the count: two have to go.
    expect(planClearedEvictions([a, b, c], { bytes: 900 }, { maxEntries: 10, maxBytes: 1000 })).toEqual([
      "a",
      "b",
    ]);
    // Nothing stored yet: nothing to evict.
    expect(planClearedEvictions([], { bytes: 1 })).toEqual([]);
    expect(MAX_CLEARED_ENTRIES).toBe(5);
    expect(MAX_CLEARED_BYTES).toBe(25 * 1024 * 1024);
  });

  test("clearedRestorePatch puts back data, source labels and view, never app settings", () => {
    const snap = buildClearedSnapshot(
      {
        nodes: [folderNode("a")],
        edges: [],
        dataSource: "saved",
        localRootPath: "/r",
        currentDirectory: { id: "g", name: "D", role: "owner" },
        hiddenIds: ["a"],
        showFiles: true,
        tagFilter: ["t1"],
        tagFilterHiddenIds: ["a"],
      },
      new Date("2026-12-23T10:00:00Z"),
    );

    const patch = clearedRestorePatch(snap, { graphVersion: 7, tier: "pro" });
    expect(patch.nodes).toEqual(snap.data.nodes);
    expect(patch.dataSource).toBe("saved");
    expect(patch.localRootPath).toBe("/r");
    expect((patch.currentDirectory as { name: string }).name).toBe("D");
    expect(patch.graphVersion).toBe(8);
    expect(patch.hiddenIds).toEqual(["a"]);
    expect(patch.tagFilter).toEqual(["t1"]);
    expect("direction" in patch).toBe(false);
    expect("customTheme" in patch).toBe(false);

    // Tag filters are Pro-gated, the same rule undo/redo applies.
    const free = clearedRestorePatch(snap, { graphVersion: 1, tier: "free" });
    expect("tagFilter" in free).toBe(false);
    expect("tagFilterHiddenIds" in free).toBe(false);
  });

  test("the in-process registry serves undo lookups and stays bounded", () => {
    forgetAllClearedSnapshots();
    const snaps = Array.from({ length: MAX_CLEARED_ENTRIES + 2 }, (_, i) =>
      buildClearedSnapshot(
        { nodes: [folderNode(`n${i}`)], edges: [] },
        new Date(Date.UTC(2026, 11, 1, 0, i)),
      ),
    );
    for (const s of snaps) rememberClearedSnapshot(s);
    // Only the newest MAX_CLEARED_ENTRIES stay reachable.
    expect(peekClearedSnapshot(snaps[0].meta.id)).toBeNull();
    const newest = snaps[snaps.length - 1];
    expect(peekClearedSnapshot(newest.meta.id)).toBe(newest);
    forgetClearedSnapshot(newest.meta.id);
    expect(peekClearedSnapshot(newest.meta.id)).toBeNull();
    forgetAllClearedSnapshots();
  });

  test("without IndexedDB the store degrades to memory and still feeds Ctrl+Z", async () => {
    forgetAllClearedSnapshots();
    const snap = buildClearedSnapshot({ nodes: [folderNode("a")], edges: [] });
    const saved = await saveClearedSnapshot(snap);
    expect(saved.stored).toBe(false);
    expect(saved.evictedIds).toEqual([]);
    expect(saved.metas).toEqual([]);
    expect(peekClearedSnapshot(snap.meta.id)).toBe(snap);
    expect(await listClearedSnapshots()).toEqual([]);
    expect(await getClearedSnapshot(snap.meta.id)).toBeNull();
    await deleteClearedSnapshot(snap.meta.id);
    expect(peekClearedSnapshot(snap.meta.id)).toBeNull();
  });
});
