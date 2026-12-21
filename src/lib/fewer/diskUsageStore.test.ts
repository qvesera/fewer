import { describe, expect, it, beforeEach, afterEach } from "bun:test";
// No mock.module here: bun's registry is process-wide and leaks across files.
import { useGraphStore } from "@/store/graphStore";
import type { FewerEdge, FewerNode } from "./types";
import { applyUserSettings, captureUserSettings } from "./userSettings";
import { USAGE_SCALE_MAX, USAGE_SCALE_MIN } from "./diskUsage";

function node(id: string, type: "folder" | "file", size?: number): FewerNode {
  return {
    id,
    type: type === "folder" ? "folder" : "file",
    position: { x: 0, y: 0 },
    data: { label: id, path: `/${id}`, type, parentId: null, size },
    style: { width: 240, height: type === "folder" ? 200 : undefined },
  } as FewerNode;
}

function edge(source: string, target: string): FewerEdge {
  return { id: `e-${source}-${target}`, source, target, type: "smoothstep" } as FewerEdge;
}

const byId = (id: string) => useGraphStore.getState().nodes.find((n) => n.id === id)!;

function seed() {
  useGraphStore.setState({
    nodes: [
      node("root", "folder"),
      node("big", "folder"),
      node("small", "folder"),
      node("f1", "file", 900),
      node("f2", "file", 100),
    ],
    edges: [edge("root", "big"), edge("root", "small"), edge("big", "f1"), edge("small", "f2")],
    nodeWidth: 240,
    nodeHeight: 200,
    diskUsageSizing: false,
    direction: "TB",
    shynessScale: 1,
    sortKey: "name",
    sortDir: "asc",
    activeLeafId: null,
    viewSettings: {},
    selectedNodeIds: [],
  });
}

let originalRelayout: (() => void) | undefined;
let relayouts = 0;

beforeEach(() => {
  seed();
  relayouts = 0;
  originalRelayout = useGraphStore.getState().relayout;
  useGraphStore.setState({ relayout: () => { relayouts++; } });
});

afterEach(() => {
  if (originalRelayout) useGraphStore.setState({ relayout: originalRelayout });
});

const s = () => useGraphStore.getState();

describe("setDiskUsageSizing", () => {
  it("stamps folder cards from the subtree bytes and leaves files alone", () => {
    const before = byId("f1");
    s().setDiskUsageSizing(true);

    expect(s().diskUsageSizing).toBe(true);
    // root holds all 1000 bytes: it reaches the max.
    expect(byId("root").style?.width).toBe(Math.round(240 * USAGE_SCALE_MAX));
    expect(byId("root").style?.height).toBe(Math.round(200 * USAGE_SCALE_MAX));
    // 900 vs 100 bytes: big far above small, small never under the minimum.
    expect(Number(byId("big").style?.width)).toBeGreaterThan(Number(byId("small").style?.width));
    expect(Number(byId("small").style?.width)).toBeGreaterThanOrEqual(Math.round(240 * USAGE_SCALE_MIN));
    // Files keep their identity and footprint.
    expect(byId("f1")).toBe(before);
    // Turning it on re-flows, like Crown Shyness does.
    expect(relayouts).toBeGreaterThan(0);
  });

  it("turning it off restores the configured footprint", () => {
    s().setDiskUsageSizing(true);
    s().setDiskUsageSizing(false);
    expect(s().diskUsageSizing).toBe(false);
    for (const id of ["root", "big", "small"]) {
      expect(byId(id).style?.width).toBe(240);
      expect(byId(id).style?.height).toBe(200);
    }
  });

  it("a second call with the same value writes nothing", () => {
    s().setDiskUsageSizing(true);
    const snapshot = s().nodes;
    s().setDiskUsageSizing(true);
    expect(s().nodes).toBe(snapshot);
  });

  it("keeps the flag on a graph with no sizes, and leaves the cards alone", () => {
    useGraphStore.setState({ nodes: [node("root", "folder"), node("f", "file", 0)], edges: [edge("root", "f")] });
    const before = s().nodes;
    s().setDiskUsageSizing(true);
    expect(s().diskUsageSizing).toBe(true);
    expect(s().nodes).toBe(before);
  });

  it("setNodeDimensions restamps at the new base instead of flattening the cards", () => {
    s().setDiskUsageSizing(true);
    s().setNodeDimensions(300, 220);
    // root keeps the max scale off the NEW base, small keeps its own scale
    // (over 1x, since its share is ~10%): not flattened to 300.
    expect(byId("root").style?.width).toBe(Math.round(300 * USAGE_SCALE_MAX));
    expect(Number(byId("small").style?.width)).toBeGreaterThan(300);
    expect(Number(byId("small").style?.width)).toBeLessThan(Math.round(300 * USAGE_SCALE_MAX));
  });

  it("relayout restamps after a file's size changes", () => {
    s().setDiskUsageSizing(true);
    const smallBefore = Number(byId("small").style?.width);
    // The small branch grows past the big one (relayout is stubbed above, so
    // call the real one the way the store does).
    useGraphStore.setState({
      nodes: s().nodes.map((n) => (n.id === "f1" ? { ...n, data: { ...n.data, size: 10 } } : n.id === "f2" ? { ...n, data: { ...n.data, size: 5000 } } : n)),
    });
    originalRelayout!();
    expect(Number(byId("small").style?.width)).toBeGreaterThan(smallBefore);
    expect(Number(byId("big").style?.width)).toBeLessThan(Number(byId("small").style?.width));
  });
});

describe("diskUsageSizing persistence", () => {
  it("rides UserSettings in and out", () => {
    s().setDiskUsageSizing(true);
    expect(captureUserSettings().diskUsageSizing).toBe(true);

    // A fresh store without the flag takes it from the settings blob.
    useGraphStore.setState({ diskUsageSizing: false });
    applyUserSettings({ diskUsageSizing: true });
    expect(s().diskUsageSizing).toBe(true);
    expect(byId("root").style?.width).toBe(Math.round(240 * USAGE_SCALE_MAX));
  });
});
