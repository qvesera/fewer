import { describe, expect, test } from "bun:test";
import type { FewerEdge, FewerNode } from "./types";
import {
  applyDiskUsage,
  folderBytesOf,
  hasDiskSizes,
  rollupBytes,
  usageScale,
  USAGE_SCALE_MAX,
  USAGE_SCALE_MIN,
} from "./diskUsage";

function node(id: string, type: "folder" | "file", size?: number): FewerNode {
  return {
    id,
    type: type === "folder" ? "folder" : "file",
    position: { x: 0, y: 0 },
    data: { label: id, path: `/${id}`, type, size },
    style: { width: 240, height: 200 },
  } as FewerNode;
}

function edge(source: string, target: string): FewerEdge {
  return { id: `e-${source}-${target}`, source, target } as FewerEdge;
}

describe("rollupBytes", () => {
  test("a folder sums its whole subtree; a file is its own size", () => {
    const nodes = [
      node("root", "folder"),
      node("a", "folder"),
      node("f1", "file", 100),
      node("f2", "file", 50),
      node("b", "file", 25),
    ];
    const edges = [edge("root", "a"), edge("root", "b"), edge("a", "f1"), edge("a", "f2")];
    const bytes = rollupBytes(nodes, edges);
    expect(bytes.get("root")).toBe(175);
    expect(bytes.get("a")).toBe(150);
    expect(bytes.get("f1")).toBe(100);
    expect(bytes.get("b")).toBe(25);
  });

  test("missing and negative sizes count as 0, never NaN", () => {
    const nodes = [node("root", "folder"), node("x", "file"), node("y", "file", -5)];
    const edges = [edge("root", "x"), edge("root", "y")];
    expect(rollupBytes(nodes, edges).get("root")).toBe(0);
  });

  test("an empty folder is 0", () => {
    const nodes = [node("empty", "folder")];
    expect(rollupBytes(nodes, []).get("empty")).toBe(0);
  });

  test("an imported cycle terminates and counts each node once", () => {
    const nodes = [node("a", "folder"), node("b", "folder"), node("f", "file", 10)];
    const edges = [edge("a", "b"), edge("b", "a"), edge("b", "f")];
    const bytes = rollupBytes(nodes, edges);
    expect(bytes.get("a")).toBeGreaterThanOrEqual(10);
    expect(bytes.get("b")).toBeGreaterThanOrEqual(10);
    expect(Number.isFinite(bytes.get("a")!)).toBe(true);
  });

  test("memoises per nodes+edges identity and re-derives on a new graph", () => {
    const nodes = [node("root", "folder"), node("f", "file", 7)];
    const edges = [edge("root", "f")];
    expect(rollupBytes(nodes, edges)).toBe(rollupBytes(nodes, edges));
    const nextNodes = [node("root", "folder"), node("f", "file", 9)];
    expect(rollupBytes(nextNodes, edges).get("root")).toBe(9);
  });
});

describe("folderBytesOf", () => {
  test("returns the subtree bytes and 0 for an unknown id", () => {
    const nodes = [node("root", "folder"), node("f", "file", 12)];
    const edges = [edge("root", "f")];
    expect(folderBytesOf("root", nodes, edges)).toBe(12);
    expect(folderBytesOf("nope", nodes, edges)).toBe(0);
  });
});

describe("hasDiskSizes", () => {
  test("false with no files, folders only, or zero sizes", () => {
    expect(hasDiskSizes([])).toBe(false);
    expect(hasDiskSizes([node("root", "folder")])).toBe(false);
    expect(hasDiskSizes([node("f", "file", 0)])).toBe(false);
  });

  test("true once any file carries bytes", () => {
    expect(hasDiskSizes([node("root", "folder"), node("f", "file", 1)])).toBe(true);
  });
});

describe("usageScale", () => {
  test("no bytes or no maximum stays at 1", () => {
    expect(usageScale(0, 100)).toBe(1);
    expect(usageScale(100, 0)).toBe(1);
  });

  test("the largest folder reaches the max, a clover never exceeds it", () => {
    expect(usageScale(100, 100)).toBeCloseTo(USAGE_SCALE_MAX, 5);
    expect(usageScale(500, 100)).toBeCloseTo(USAGE_SCALE_MAX, 5);
  });

  test("area-proportional: a quarter of the bytes is twice the linear size of a sixteenth", () => {
    const quarter = usageScale(25, 100) - USAGE_SCALE_MIN;
    const sixteenth = usageScale(100 / 16, 100) - USAGE_SCALE_MIN;
    expect(quarter / sixteenth).toBeCloseTo(2, 5);
    expect(usageScale(25, 100)).toBeGreaterThan(usageScale(1, 100));
  });
});

describe("applyDiskUsage", () => {
  const base = () => ({
    nodes: [
      node("root", "folder"),
      node("big", "folder"),
      node("small", "folder"),
      node("empty", "folder"),
      node("f1", "file", 900),
      node("f2", "file", 100),
    ],
    edges: [
      edge("root", "big"),
      edge("root", "small"),
      edge("root", "empty"),
      edge("big", "f1"),
      edge("small", "f2"),
    ],
  });

  test("scales folders by subtree bytes and leaves files alone", () => {
    const { nodes, edges } = base();
    const out = applyDiskUsage(nodes, edges, { width: 240, height: 200, on: true });
    const byId = new Map(out.map((n) => [n.id, n]));
    const root = byId.get("root")!;
    const big = byId.get("big")!;
    const small = byId.get("small")!;

    // root is the largest rollup: it reaches the max.
    expect(root.style?.width).toBe(Math.round(240 * USAGE_SCALE_MAX));
    expect(root.style?.height).toBe(Math.round(200 * USAGE_SCALE_MAX));
    // 90% vs 10% of the bytes: big stays far above small.
    expect(Number(big.style?.width)).toBeGreaterThan(Number(small.style?.width));
    expect(Number(small.style?.width)).toBeGreaterThanOrEqual(Math.round(240 * USAGE_SCALE_MIN));

    // files keep their identity and their size.
    expect(byId.get("f1")).toBe(nodes.find((n) => n.id === "f1")!);
    expect(byId.get("f2")!.style?.width).toBe(240);
  });

  test("an empty folder keeps its current size instead of shrinking", () => {
    const { nodes, edges } = base();
    const out = applyDiskUsage(nodes, edges, { width: 240, height: 200, on: true });
    expect(out.find((n) => n.id === "empty")).toBe(nodes.find((n) => n.id === "empty")!);
  });

  test("off restores the configured folder footprint", () => {
    const { nodes, edges } = base();
    const on = applyDiskUsage(nodes, edges, { width: 240, height: 200, on: true });
    const off = applyDiskUsage(on, edges, { width: 240, height: 200, on: false });
    for (const n of off) {
      if (n.data.type === "folder") {
        expect(n.style?.width).toBe(240);
        expect(n.style?.height).toBe(200);
        expect(n.measured).toBeUndefined();
      }
    }
  });

  test("a graph with no sizes is left exactly as it was", () => {
    const nodes = [node("root", "folder"), node("f", "file", 0)];
    const edges = [edge("root", "f")];
    expect(applyDiskUsage(nodes, edges, { width: 240, height: 200, on: true })).toBe(nodes);
  });
});
