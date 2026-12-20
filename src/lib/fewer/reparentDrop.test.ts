import { beforeEach, describe, expect, test } from "bun:test";
import { useGraphStore } from "@/store/graphStore";
import type { FewerNode, FewerEdge } from "./types";

/**
 * Cross-pane drag (T-354): dropping a card on a folder in another pane
 * re-parents it. `moveNode` already rewrites the edge, the subtree paths and
 * the undo op, so what these pin is the guard in front of it (a folder into its
 * own contents cuts the tree) and the drop-point entry for the pane it landed
 * in.
 */

const FW = 240, FH = 200, CH = 58;

function mk(id: string, type: "folder" | "file", pos = { x: 0, y: 0 }): FewerNode {
  return {
    id,
    type,
    position: pos,
    data: { label: id, path: `/${id}`, type, size: 0, depth: 1 },
    style: { width: FW, height: type === "folder" ? FH : CH },
  } as unknown as FewerNode;
}
const edge = (source: string, target: string): FewerEdge =>
  ({ id: `e-${source}-${target}`, source, target }) as unknown as FewerEdge;

const s = () => useGraphStore.getState();
const parentOf = (id: string) => s().edges.find((e) => e.target === id)?.source;

beforeEach(() => {
  useGraphStore.setState({
    nodes: [],
    edges: [],
    viewSettings: {},
    activeLeafId: null,
    hiddenIds: [],
    selectedNodeIds: [],
    past: [],
    future: [],
    leafHistories: {},
    nodeWidth: FW,
    nodeHeight: FH,
    graphVersion: 0,
  });
});

describe("reparentNodeToDrop", () => {
  test("a folder dropped on another folder moves there with its subtree, and undo reverses it", () => {
    // Real paths, because the move rewrites the subtree relative to the old one.
    const folder = (id: string, path: string) => ({ ...mk(id, "folder"), data: { ...mk(id, "folder").data, path } });
    const file = (id: string, path: string) => ({ ...mk(id, "file"), data: { ...mk(id, "file").data, path } });
    useGraphStore.setState({
      nodes: [folder("src", "/src"), folder("sub", "/src/sub"), file("leaf", "/src/sub/leaf"), folder("dest", "/dest")],
      edges: [edge("src", "sub"), edge("sub", "leaf")],
    });

    expect(s().reparentNodeToDrop("sub", "dest")).toEqual({ ok: true });

    expect(parentOf("sub")).toBe("dest");
    expect(s().nodes.find((n) => n.id === "sub")!.data.path).toBe("/dest/sub");
    expect(s().nodes.find((n) => n.id === "leaf")!.data.path).toBe("/dest/sub/leaf");

    s().undo();
    expect(parentOf("sub")).toBe("src");
    expect(s().nodes.find((n) => n.id === "leaf")!.data.path).toBe("/src/sub/leaf");
  });

  test("the moves that would corrupt the tree are refused, with a reason", () => {
    useGraphStore.setState({
      nodes: [mk("src", "folder"), mk("sub", "folder"), mk("leaf", "file")],
      edges: [edge("src", "sub"), edge("sub", "leaf")],
    });

    // Onto itself.
    expect(s().reparentNodeToDrop("src", "src")).toMatchObject({ ok: false });
    // Into a file card.
    expect(s().reparentNodeToDrop("sub", "leaf")).toMatchObject({ ok: false, reason: expect.stringContaining("folder") });
    // Into its own descendant: the subtree would leave the tree.
    expect(s().reparentNodeToDrop("src", "sub")).toMatchObject({ ok: false, reason: expect.stringContaining("own contents") });
    // Already there.
    expect(s().reparentNodeToDrop("leaf", "sub")).toMatchObject({ ok: false, reason: expect.stringContaining("Already in") });
    // Already at the top level, and the graph is untouched by every rejection.
    expect(s().reparentNodeToDrop("src", null)).toMatchObject({ ok: false, reason: expect.stringContaining("top level") });
    expect(parentOf("sub")).toBe("src");
    expect(s().past).toHaveLength(0);
  });

  test("a tagged drop point pins the card in the pane it landed in, and only there", () => {
    useGraphStore.setState({
      nodes: [mk("src", "folder"), mk("loose", "file"), mk("dest", "folder")],
      edges: [edge("src", "loose"), edge("src", "dest")],
      viewSettings: {
        leafA: { positions: { dest: { x: 10, y: 10 } } },
        leafB: { positions: {} },
      },
    });

    expect(s().reparentNodeToDrop("loose", "dest", { x: 700, y: 400, viewId: "leafB" })).toEqual({ ok: true });

    // Centred on the pointer (a card position is its top-left).
    expect(s().viewSettings.leafB!.positions!.loose).toEqual({ x: 700 - FW / 2, y: 400 - CH / 2 });
    // The pane that did not receive the drop keeps the arrangement it had.
    expect(s().viewSettings.leafA!.positions).toEqual({ dest: { x: 10, y: 10 } });
    expect(parentOf("loose")).toBe("dest");
  });

  test("a drop with no point only re-parents", () => {
    useGraphStore.setState({
      nodes: [mk("src", "folder"), mk("loose", "file"), mk("dest", "folder")],
      edges: [edge("src", "loose"), edge("src", "dest")],
      viewSettings: { leafB: { positions: {} } },
    });

    expect(s().reparentNodeToDrop("loose", "dest")).toEqual({ ok: true });
    expect(s().viewSettings.leafB!.positions).toEqual({});
    expect(parentOf("loose")).toBe("dest");
  });
});

/**
 * Dragging a multi-selection (T-363). The batch work lives in `parentNodesTo` /
 * `unparentNodes`; what these pin is the wiring in front of them: whole-set
 * moves, one undo step, the drop point translating the group as a block, and
 * the cases where only part of the selection can travel.
 */
describe("reparentNodesToDrop", () => {
  test("the whole selection moves into the folder, in one undo step", () => {
    useGraphStore.setState({
      nodes: [mk("src", "folder"), mk("dest", "folder"), mk("a", "file"), mk("b", "file"), mk("c", "file")],
      edges: [edge("src", "a"), edge("src", "b"), edge("src", "c")],
    });

    expect(s().reparentNodesToDrop(["a", "b", "c"], "dest")).toMatchObject({ ok: true, moved: 3 });

    for (const id of ["a", "b", "c"]) expect(parentOf(id)).toBe("dest");
    expect(s().past).toHaveLength(1);

    s().undo();
    for (const id of ["a", "b", "c"]) expect(parentOf(id)).toBe("src");
  });

  test("a selected folder carries its selected child, so the child is not moved twice", () => {
    useGraphStore.setState({
      nodes: [mk("src", "folder"), mk("sub", "folder"), mk("leaf", "file"), mk("dest", "folder")],
      edges: [edge("src", "sub"), edge("sub", "leaf")],
    });

    // Both selected: only `sub` is a root, `leaf` travels with it.
    expect(s().reparentNodesToDrop(["sub", "leaf"], "dest")).toMatchObject({ ok: true, moved: 1, requested: 1 });
    expect(parentOf("sub")).toBe("dest");
    expect(parentOf("leaf")).toBe("sub");
    expect(s().past).toHaveLength(1);
  });

  test("a group dropped on empty canvas goes to the top level in one undo step", () => {
    useGraphStore.setState({
      nodes: [mk("src", "folder"), mk("a", "file"), mk("b", "file")],
      edges: [edge("src", "a"), edge("src", "b")],
    });

    expect(s().reparentNodesToDrop(["a", "b"], null)).toMatchObject({ ok: true, moved: 2 });
    expect(parentOf("a")).toBeUndefined();
    expect(parentOf("b")).toBeUndefined();
    expect(s().past).toHaveLength(1);

    s().undo();
    expect(parentOf("a")).toBe("src");
    expect(parentOf("b")).toBe("src");
  });

  test("the drop point anchors the dragged card and the rest keep their offsets", () => {
    useGraphStore.setState({
      nodes: [mk("src", "folder"), mk("dest", "folder"), mk("a", "file"), mk("b", "file"), mk("c", "file")],
      edges: [edge("src", "a"), edge("src", "b"), edge("src", "c")],
      viewSettings: {
        leafA: { positions: { a: { x: 1, y: 1 } } },
        leafB: { positions: { a: { x: 100, y: 100 }, b: { x: 300, y: 100 }, c: { x: 500, y: 100 } } },
      },
    });

    // "a" is the card whose grip was grabbed: it lands centred on the pointer.
    expect(s().reparentNodesToDrop(["a", "b", "c"], "dest", { x: 700, y: 400, viewId: "leafB" }))
      .toMatchObject({ ok: true, moved: 3 });

    const pos = s().viewSettings.leafB!.positions!;
    expect(pos.a).toEqual({ x: 700 - FW / 2, y: 400 - CH / 2 });
    // dx = 580 - 100 = 480, dy = 371 - 100 = 271: the block keeps its shape.
    expect(pos.b).toEqual({ x: 300 + 480, y: 100 + 271 });
    expect(pos.c).toEqual({ x: 500 + 480, y: 100 + 271 });
    // The pane that did not receive the drop is untouched.
    expect(s().viewSettings.leafA!.positions).toEqual({ a: { x: 1, y: 1 } });
  });

  test("a target inside the selection is refused before anything moves", () => {
    useGraphStore.setState({
      nodes: [mk("src", "folder"), mk("sub", "folder"), mk("dest", "folder")],
      edges: [edge("src", "sub")],
    });

    // The target IS in the selection.
    expect(s().reparentNodesToDrop(["src", "sub"], "sub")).toMatchObject({
      ok: false,
      reason: expect.stringContaining("itself"),
    });
    // The target is a descendant of a selected folder but not selected itself.
    expect(s().reparentNodesToDrop(["src", "dest"], "sub")).toMatchObject({
      ok: false,
      reason: expect.stringContaining("own contents"),
    });
    expect(s().past).toHaveLength(0);
  });

  test("cards already in the target are skipped, the rest still move", () => {
    useGraphStore.setState({
      nodes: [mk("src", "folder"), mk("dest", "folder"), mk("a", "file"), mk("b", "file")],
      edges: [edge("src", "b"), edge("dest", "a")],
    });

    expect(s().reparentNodesToDrop(["a", "b"], "dest")).toMatchObject({ ok: true, moved: 1 });
    expect(parentOf("b")).toBe("dest");
    expect(parentOf("a")).toBe("dest");
  });

  test("a single id delegates to the one-card path, refusals included", () => {
    useGraphStore.setState({
      nodes: [mk("src", "folder"), mk("sub", "folder"), mk("dest", "folder")],
      edges: [edge("src", "sub")],
    });

    expect(s().reparentNodesToDrop(["sub"], "dest")).toEqual({ ok: true });
    expect(parentOf("sub")).toBe("dest");
    // Same guard, same wording as a one-card drag.
    expect(s().reparentNodesToDrop(["dest"], "dest")).toMatchObject({
      ok: false,
      reason: expect.stringContaining("itself"),
    });
  });
});
