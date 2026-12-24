import { beforeEach, describe, expect, test } from "bun:test";
import { useGraphStore } from "@/store/graphStore";
import type { FewerEdge, FewerNode } from "@/lib/fewer/types";

/**
 * Auto-organize (T-273): one store call builds the folders and moves the cards
 * in ONE history entry, so Ctrl+Z puts the graph back exactly as it was and a
 * second run is a no-op.
 */
const FW = 240, FH = 200, CH = 58;

function mk(id: string, type: "folder" | "file", data: Partial<FewerNode["data"]> = {}): FewerNode {
  return {
    id,
    type,
    position: { x: 0, y: 0 },
    data: { label: id, path: id, type, size: 0, depth: 1, ...data },
    style: { width: FW, height: type === "folder" ? FH : CH },
  } as unknown as FewerNode;
}
const code = (id: string) => mk(id, "file", { label: id, extension: "ts", category: "code", path: `${id}.ts` });
const image = (id: string) => mk(id, "file", { label: id, extension: "png", category: "image", path: `${id}.png` });
const edge = (source: string, target: string): FewerEdge =>
  ({ id: `e-${source}-${target}`, source, target }) as unknown as FewerEdge;

const s = () => useGraphStore.getState();
const parentOf = (id: string) => s().edges.find((e) => e.target === id)?.source;
const nodeOf = (id: string) => s().nodes.find((n) => n.id === id);
const folderNamed = (label: string) =>
  s().nodes.find((n) => n.data.type === "folder" && n.data.label === label);

beforeEach(() => {
  useGraphStore.setState({
    nodes: [],
    edges: [],
    tags: [],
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

describe("autoOrganizeGraph", () => {
  test("by type: creates the folders, moves the cards, and one undo restores everything", () => {
    useGraphStore.setState({ nodes: [code("a"), code("b"), image("c")], edges: [] });

    expect(s().autoOrganizeGraph("type")).toEqual({ ok: true, moved: 3, folders: 2, unscoped: 0 });

    const codeFolder = folderNamed("Code")!;
    const imagesFolder = folderNamed("Images")!;
    expect(codeFolder.data.path).toBe("Code");
    expect(imagesFolder.data.path).toBe("Images");
    expect(parentOf("a")).toBe(codeFolder.id);
    expect(parentOf("b")).toBe(codeFolder.id);
    expect(parentOf("c")).toBe(imagesFolder.id);
    expect(nodeOf("a")!.data.path).toBe("Code/a.ts");
    expect(nodeOf("c")!.data.path).toBe("Images/c.png");
    expect(s().past).toHaveLength(1);
    expect(s().graphVersion).toBeGreaterThan(0);

    s().undo();
    expect(s().nodes.map((n) => n.id).sort()).toEqual(["a", "b", "c"]);
    expect(s().edges).toHaveLength(0);
    expect(nodeOf("a")!.data.path).toBe("a.ts");
    expect(parentOf("a")).toBeUndefined();
    expect(s().past).toHaveLength(0);

    s().redo();
    expect(folderNamed("Code")).toBeTruthy();
    expect(nodeOf("a")!.data.path).toBe("Code/a.ts");
    expect(parentOf("a")).toBe(folderNamed("Code")!.id);
  });

  test("scopes to the selection when there is one", () => {
    useGraphStore.setState({
      nodes: [code("a"), code("b"), image("c")],
      edges: [],
      selectedNodeIds: ["a"],
    });

    expect(s().autoOrganizeGraph("type")).toEqual({ ok: true, moved: 1, folders: 1, unscoped: 0 });
    expect(parentOf("a")).toBe(folderNamed("Code")!.id);
    expect(parentOf("b")).toBeUndefined();
    expect(folderNamed("Images")).toBeUndefined();
  });

  test("by tag: groups tagged cards under the tag label", () => {
    useGraphStore.setState({
      nodes: [mk("a", "file", { tagIds: ["t1"] }), mk("b", "file", { tagIds: ["t1"] })],
      edges: [],
      tags: [{ id: "t1", label: "Work", color: "#f87171" }],
    });

    expect(s().autoOrganizeGraph("tag")).toEqual({ ok: true, moved: 2, folders: 1, unscoped: 0 });
    expect(parentOf("a")).toBe(folderNamed("Work")!.id);
    expect(nodeOf("a")!.data.path).toBe("Work/a");
  });

  test("reuses an existing folder named after the group", () => {
    useGraphStore.setState({
      nodes: [
        mk("code", "folder", { label: "Code", path: "Code" }),
        code("a"),
        code("b"),
      ],
      edges: [edge("code", "a")],
    });
    s().nodes.find((n) => n.id === "a")!.data.path = "Code/a";

    expect(s().autoOrganizeGraph("type")).toEqual({ ok: true, moved: 1, folders: 0, unscoped: 0 });
    expect(s().nodes.filter((n) => n.data.type === "folder")).toHaveLength(1);
    expect(parentOf("b")).toBe("code");
  });

  test("a second run changes nothing and adds no history step", () => {
    useGraphStore.setState({ nodes: [code("a"), code("b")], edges: [] });
    expect(s().autoOrganizeGraph("type").ok).toBe(true);
    const nodesAfterFirst = s().nodes;
    const pastAfterFirst = s().past.length;

    const second = s().autoOrganizeGraph("type");
    expect(second).toMatchObject({ ok: false, moved: 0, folders: 0 });
    expect(s().nodes).toBe(nodesAfterFirst);
    expect(s().past).toHaveLength(pastAfterFirst);
  });

  test("nothing to group by reports the reason and leaves the graph alone", () => {
    useGraphStore.setState({ nodes: [mk("plain", "file")], edges: [], tags: [] });
    const result = s().autoOrganizeGraph("tag");
    expect(result).toMatchObject({ ok: false, moved: 0, folders: 0, unscoped: 1 });
    expect(result.reason).toContain("no tag");
    expect(s().past).toHaveLength(0);
  });
});
