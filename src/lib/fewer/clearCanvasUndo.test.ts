import { beforeEach, describe, expect, test } from "bun:test";
import { useGraphStore } from "@/store/graphStore";
import {
  buildClearedSnapshot,
  forgetAllClearedSnapshots,
  rememberClearedSnapshot,
} from "./clearedCanvas";
import type { FewerEdge, FewerNode } from "./types";

/**
 * Clear Canvas is one undo step (T-383): `clearCanvasWithUndo` pushes a
 * `clear-canvas` op and wipes, `undo` restores the snapshot the op names, and
 * `redo` wipes again. The snapshot lives in the in-process registry, so these
 * tests drive it directly instead of through IndexedDB.
 */

function folder(id: string, label: string, x = 0, y = 0): FewerNode {
  return { id, type: "folder", position: { x, y }, data: { label, path: `/${label}`, type: "folder" } } as FewerNode;
}
function file(id: string, label: string, x = 0, y = 0): FewerNode {
  return { id, type: "file", position: { x, y }, data: { label, path: `/${label}`, type: "file" } } as FewerNode;
}
function edge(source: string, target: string): FewerEdge {
  return { id: `e-${source}-${target}`, source, target } as FewerEdge;
}

beforeEach(() => {
  forgetAllClearedSnapshots();
  useGraphStore.setState({
    nodes: [],
    edges: [],
    past: [],
    future: [],
    leafHistories: {},
    activeLeafId: null,
    dataSource: null,
    localRootPath: null,
    currentDirectory: null,
    baseline: null,
    tags: [],
    groups: [],
    hiddenIds: [],
    showFiles: true,
    maxDisplayDepth: 6,
    autoHideThreshold: 10,
    selectedNodeIds: [],
    graphVersion: 1,
    tier: "free",
  });
});

function seedCanvas() {
  useGraphStore.setState({
    nodes: [folder("root", "root"), file("a", "a.txt")],
    edges: [edge("root", "a")],
    tags: [{ id: "t1", label: "Tag", color: "#ff0000" }] as never,
    groups: [{ id: "g1", title: "Group", note: "", memberIds: ["a"] }] as never,
    dataSource: "saved",
    localRootPath: "/work/project",
    currentDirectory: { id: "dir-1", name: "My Project", role: "owner" },
    baseline: [{ id: "root", path: "project/root", type: "folder" }] as never,
    hiddenIds: ["a"],
    showFiles: false,
    maxDisplayDepth: 4,
    graphVersion: 5,
  });
}

/** Clear the canvas the way the dialog does, returning the snapshot id. */
function clearWithSnapshot(): string {
  const store = useGraphStore.getState();
  const snap = buildClearedSnapshot(store);
  rememberClearedSnapshot(snap);
  store.clearCanvasWithUndo(snap.meta.id);
  return snap.meta.id;
}

describe("Clear Canvas undo (T-383)", () => {
  test("a clear is one undo step and Ctrl+Z restores the whole canvas", () => {
    seedCanvas();
    const id = clearWithSnapshot();

    const cleared = useGraphStore.getState();
    expect(cleared.nodes).toEqual([]);
    expect(cleared.edges).toEqual([]);
    expect(cleared.tags).toEqual([]);
    expect(cleared.groups).toEqual([]);
    expect(cleared.dataSource).toBeNull();
    expect(cleared.localRootPath).toBeNull();
    expect(cleared.currentDirectory).toBeNull();
    expect(cleared.baseline).toBeNull();
    expect(cleared.past).toHaveLength(1);
    expect(cleared.past[0].ops[0]).toEqual({ type: "clear-canvas", snapshotId: id });

    cleared.undo();
    const restored = useGraphStore.getState();
    expect(restored.nodes.map((n) => n.id).sort()).toEqual(["a", "root"]);
    expect(restored.edges).toHaveLength(1);
    expect(restored.tags).toHaveLength(1);
    expect(restored.groups).toHaveLength(1);
    expect(restored.dataSource).toBe("saved");
    expect(restored.localRootPath).toBe("/work/project");
    expect(restored.currentDirectory?.name).toBe("My Project");
    expect(restored.baseline).toHaveLength(1);
    expect(restored.hiddenIds).toEqual(["a"]);
    expect(restored.showFiles).toBe(false);
    expect(restored.maxDisplayDepth).toBe(4);
    expect(restored.past).toHaveLength(0);
    expect(restored.future).toHaveLength(1);
  });

  test("redo wipes again and a second undo restores again", () => {
    seedCanvas();
    clearWithSnapshot();
    useGraphStore.getState().undo();
    expect(useGraphStore.getState().nodes).toHaveLength(2);

    useGraphStore.getState().redo();
    const wiped = useGraphStore.getState();
    expect(wiped.nodes).toEqual([]);
    expect(wiped.edges).toEqual([]);
    expect(wiped.groups).toEqual([]);
    expect(wiped.past).toHaveLength(1);
    expect(wiped.future).toHaveLength(0);

    wiped.undo();
    expect(useGraphStore.getState().nodes).toHaveLength(2);
    expect(useGraphStore.getState().groups).toHaveLength(1);
  });

  test("a clear whose snapshot is gone drops the step instead of corrupting the canvas", () => {
    seedCanvas();
    // Never remembered: the state a history entry restored after a reload is in.
    useGraphStore.getState().clearCanvasWithUndo("missing-snapshot");
    useGraphStore.getState().undo();
    const after = useGraphStore.getState();
    expect(after.nodes).toEqual([]);
    expect(after.past).toHaveLength(0);
  });

  test("clearing twice walks back in order", () => {
    seedCanvas();
    const first = clearWithSnapshot();
    // Build a different canvas, then clear that one too.
    useGraphStore.setState({ nodes: [file("b", "b.txt")], edges: [], graphVersion: 9 });
    const second = clearWithSnapshot();
    expect(first).not.toBe(second);
    expect(useGraphStore.getState().past).toHaveLength(2);

    useGraphStore.getState().undo();
    expect(useGraphStore.getState().nodes.map((n) => n.id)).toEqual(["b"]);
    useGraphStore.getState().undo();
    expect(useGraphStore.getState().nodes.map((n) => n.id).sort()).toEqual(["a", "root"]);
  });

  test("a plain reset is not undoable and leaves no op behind (other callers)", () => {
    seedCanvas();
    useGraphStore.getState().reset();
    expect(useGraphStore.getState().past).toHaveLength(0);
    useGraphStore.getState().undo();
    expect(useGraphStore.getState().nodes).toEqual([]);
  });
});
