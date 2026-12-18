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
