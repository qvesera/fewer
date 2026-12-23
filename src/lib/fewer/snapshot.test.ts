import { test, expect } from "bun:test";
import { useGraphStore } from "@/store/graphStore";
import { buildSnapshot, applySnapshot, saveGraphLocal, loadGraphLocal } from "./snapshot";
import type { FewerNode, FewerEdge } from "./types";

// ─── Test harness ─────────────────────────────────────────────
// localStorage / sessionStorage not present in bun's test env;
// snapshot.ts gate-guards on `typeof window === "undefined"`, so stub both.
// Each test gets a fresh store.

function folder(id: string, label: string, x = 0, y = 0): FewerNode {
  return { id, type: "folder", position: { x, y }, data: { label, path: `/${label}`, type: "folder" } } as FewerNode;
}
function edge(source: string, target: string, id = `e-${source}-${target}`): FewerEdge {
  return { id, source, target } as FewerEdge;
}

function makeStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
    clear: () => store.clear(),
  };
}

const localStorage = makeStorage();
const sessionStorage = makeStorage();
(globalThis as Record<string, unknown>).window = globalThis;
(globalThis as Record<string, unknown>).localStorage = localStorage;
(globalThis as Record<string, unknown>).sessionStorage = sessionStorage;

function resetStore() {
  useGraphStore.setState({
    nodes: [],
    edges: [],
    dataSource: null,
    localRootPath: null,
    direction: "TB",
    edgeStyle: "curved",
    cornerRadius: 8,
    skipNextAutoLayout: false,
  });
  localStorage.clear();
  sessionStorage.clear();
}

// ─── buildSnapshot ────────────────────────────────────────────
test("buildSnapshot contains graph data only: no settings", () => {
  resetStore();
  useGraphStore.setState({
    nodes: [folder("a", "A", 10, 20)],
    edges: [],
    direction: "LR",
    edgeStyle: "straight",
    themeMode: "custom",
    showMiniMap: true,
    localRootPath: "/tmp/root",
    cornerRadius: 12,
    groups: [{ id: "g-1", title: "Assets", note: "", memberIds: ["a"] }],
  });

  const snap = buildSnapshot();
  expect(snap.nodes).toHaveLength(1);
  expect(snap.edges).toEqual([]);
  expect(snap.localRootPath).toBe("/tmp/root");
  // Groups are graph data (T-124), so they save, unlike the settings below.
  expect(snap.groups).toEqual([{ id: "g-1", title: "Assets", note: "", memberIds: ["a"] }]);
  // Settings must not ride along with the saved graph.
  expect(Object.keys(snap).sort()).toEqual([
    "baseline",
    "dataVersion",
    "edges",
    "groups",
    "localRootPath",
    "nodes",
    "tags",
  ]);
  expect("direction" in snap).toBe(false);
  expect("edgeStyle" in snap).toBe(false);
  expect("themeMode" in snap).toBe(false);
  expect("showMiniMap" in snap).toBe(false);
  expect("cornerRadius" in snap).toBe(false);
});

test("symlink metadata rides along with node data through buildSnapshot/applySnapshot", () => {
  resetStore();
  const linkNode = {
    ...folder("latest", "latest"),
    data: {
      label: "latest", path: "/latest", type: "folder",
      symlink: { target: "v012", resolvedPath: "/tmp/root/v012", insideTree: true, followed: false },
    },
  } as FewerNode;
  useGraphStore.setState({ nodes: [folder("r", "R"), linkNode], edges: [edge("r", "latest")] });
  const snap = buildSnapshot();
  expect(JSON.parse(JSON.stringify(snap)).nodes[1].data.symlink).toMatchObject({ target: "v012" });

  resetStore();
  applySnapshot(snap);
  const restored = useGraphStore.getState().nodes.find((n) => n.id === "latest")!;
  expect(restored.data.symlink).toMatchObject({ target: "v012", insideTree: true, followed: false });
});

// ─── applySnapshot ────────────────────────────────────────────
test("applySnapshot loads nodes/edges but never touches the viewer's settings", () => {
  resetStore();
  useGraphStore.setState({ direction: "LR", edgeStyle: "straight", themeMode: "dark", cornerRadius: 12 });

  applySnapshot({
    nodes: [folder("a", "A", 40, 60)],
    edges: [],
    localRootPath: "/app/root",
  });

  const s = useGraphStore.getState();
  expect(s.nodes).toHaveLength(1);
  expect(s.nodes[0].position).toEqual({ x: 40, y: 60 }); // positions preserved
  expect(s.dataSource).toBe("saved");
  expect(s.localRootPath).toBe("/app/root");
  // The viewer's settings survive the load untouched.
  expect(s.direction).toBe("LR");
  expect(s.edgeStyle).toBe("straight");
  expect(s.themeMode).toBe("dark");
  expect(s.cornerRadius).toBe(12);
});

test("applySnapshot honours an explicit source label", () => {
  resetStore();
  applySnapshot({ nodes: [folder("a", "A")], edges: [] }, { source: "smpd" });
  expect(useGraphStore.getState().dataSource).toBe("smpd");
});

test("applySnapshot preserves saved edge list", () => {
  resetStore();
  const nodes = [folder("a", "A"), folder("b", "B")];
  const edges = [edge("a", "b")];
  applySnapshot({ nodes, edges, localRootPath: null });
  const s = useGraphStore.getState();
  expect(s.edges).toHaveLength(1);
  expect(s.edges[0].source).toBe("a");
  expect(s.edges[0].target).toBe("b");
});

// ─── saveGraphLocal / loadGraphLocal ──────────────────────────
test("local save/load round-trips the graph, its dataSource and its groups", () => {
  resetStore();
  saveGraphLocal({
    nodes: [folder("a", "A", 5, 7)],
    edges: [edge("a", "b")],
    tags: [{ id: "tag-1", label: "Important", color: "#f87171" }],
    groups: [
      {
        id: "grp-1",
        title: "Core",
        note: "",
        memberIds: ["a", "b"],
        color: "#3b82f6",
      },
    ],
    dataSource: "sample",
    localRootPath: "/home/user/proj",
  });

  const loaded = loadGraphLocal();
  expect(loaded).not.toBeNull();
  expect(loaded!.data.nodes).toHaveLength(1);
  expect(loaded!.data.nodes[0].position).toEqual({ x: 5, y: 7 });
  expect(loaded!.data.edges).toHaveLength(1);
  expect(loaded!.data.localRootPath).toBe("/home/user/proj");
  expect(loaded!.data.tags).toEqual([{ id: "tag-1", label: "Important", color: "#f87171" }]);
  expect(loaded!.data.groups).toHaveLength(1);
  expect(loaded!.data.groups![0].id).toBe("grp-1");
  expect(loaded!.data.groups![0].memberIds).toEqual(["a", "b"]);
  expect(loaded!.dataSource).toBe("sample");
});

test("applySnapshot clears the current directory unless preserved (T-378)", () => {
  resetStore();
  const current = { id: "g1", name: "G", role: "owner" as const };
  useGraphStore.setState({ currentDirectory: current });
  applySnapshot({ nodes: [folder("a", "A")], edges: [] });
  expect(useGraphStore.getState().currentDirectory).toBeNull();

  useGraphStore.setState({ currentDirectory: current });
  applySnapshot({ nodes: [folder("a", "A")], edges: [] }, { preserveCurrent: true });
  expect(useGraphStore.getState().currentDirectory).toEqual(current);
});

test("the current saved directory rides the reload cache (T-378)", () => {
  resetStore();
  saveGraphLocal({
    nodes: [folder("a", "A")],
    edges: [],
    tags: [],
    dataSource: "saved",
    localRootPath: null,
    currentDirectory: { id: "g1", name: "Project", role: "owner", ownerName: null },
  });
  expect(loadGraphLocal()!.currentDirectory).toEqual({
    id: "g1",
    name: "Project",
    role: "owner",
    ownerName: null,
  });
});

test("a cache written before current-directory tracking loads with none", () => {
  resetStore();
  sessionStorage.setItem(
    "fewer-graph",
    JSON.stringify({
      version: 1,
      dataVersion: 2,
      nodes: [folder("a", "A")],
      edges: [],
      tags: [],
      dataSource: "saved",
      localRootPath: null,
    }),
  );
  expect(loadGraphLocal()!.currentDirectory).toBeNull();
});

test("a cache written before groups existed (T-144) still loads, groups normalize to []", () => {
  resetStore();
  // A pre-T-144 payload: no `groups` key at all.
  sessionStorage.setItem(
    "fewer-graph",
    JSON.stringify({
      version: 1,
      dataVersion: 2,
      nodes: [folder("a", "A")],
      edges: [],
      tags: [],
      dataSource: "sample",
      localRootPath: null,
    }),
  );
  const loaded = loadGraphLocal();
  expect(loaded).not.toBeNull();
  expect(loaded!.data.nodes).toHaveLength(1);
  expect(loaded!.data.groups).toEqual([]);
});

test("saving an empty graph clears the cached key", () => {
  resetStore();
  saveGraphLocal({ nodes: [folder("a", "A")], edges: [], tags: [], dataSource: "sample", localRootPath: null });
  expect(loadGraphLocal()).not.toBeNull();

  saveGraphLocal({ nodes: [], edges: [], tags: [], dataSource: "sample", localRootPath: null });
  expect(loadGraphLocal()).toBeNull();
});

test("loadGraphLocal returns null for corrupt/absent caches", () => {
  resetStore();
  expect(loadGraphLocal()).toBeNull();

  sessionStorage.setItem("fewer-graph", "{not json");
  expect(loadGraphLocal()).toBeNull();

  sessionStorage.setItem("fewer-graph", JSON.stringify({ version: 999, nodes: [], edges: [] }));
  expect(loadGraphLocal()).toBeNull();

  sessionStorage.setItem("fewer-graph", JSON.stringify({ version: 1, nodes: "nope", edges: [] }));
  expect(loadGraphLocal()).toBeNull();
});