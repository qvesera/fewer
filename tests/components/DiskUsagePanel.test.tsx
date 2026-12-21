import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
// No mock.module in this suite: bun's registry is process-wide and leaks.
import { useGraphStore } from "@/store/graphStore";
import { DiskUsagePanel } from "@/components/fewer/DiskUsagePanel";

const initial = useGraphStore.getInitialState();

function seed(extra: Record<string, unknown> = {}) {
  act(() =>
    useGraphStore.setState({
      ...initial,
      nodes: [
        { id: "root", type: "folder", position: { x: 0, y: 0 }, data: { label: "root", path: "/root", type: "folder" } },
        { id: "big", type: "folder", position: { x: 0, y: 0 }, data: { label: "big", path: "/root/big", type: "folder" } },
        { id: "small", type: "folder", position: { x: 0, y: 0 }, data: { label: "small", path: "/root/small", type: "folder" } },
        { id: "f1", type: "file", position: { x: 0, y: 0 }, data: { label: "a.bin", path: "/root/big/a.bin", type: "file", size: 900 } },
        { id: "f2", type: "file", position: { x: 0, y: 0 }, data: { label: "b.bin", path: "/root/small/b.bin", type: "file", size: 100 } },
      ],
      edges: [
        { id: "e1", source: "root", target: "big" },
        { id: "e2", source: "root", target: "small" },
        { id: "e3", source: "big", target: "f1" },
        { id: "e4", source: "small", target: "f2" },
      ],
      diskUsageSizing: false,
      viewSettings: {},
      hiddenIds: [],
      ...extra,
    }),
  );
}

beforeEach(() => seed());
afterEach(() => {
  cleanup();
  useGraphStore.setState(initial, true);
});

describe("DiskUsagePanel", () => {
  test("ranks folders by subtree bytes and names the graph total", () => {
    render(<DiskUsagePanel />);
    // 1000 bytes total (the header total and the root row both read it).
    expect(screen.getAllByText("1000 B").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Total size")).toBeDefined();
    // Root holds all 1000, big 900, small 100: root first, small last.
    const labels = screen.getAllByRole("button").map((b) => b.getAttribute("title") ?? "");
    const order = ["/root ·", "/root/big ·", "/root/small ·"].map((needle) => labels.findIndex((t) => t.startsWith(needle)));
    expect(order[0]).toBeGreaterThanOrEqual(0);
    expect(order[0]).toBeLessThan(order[1]);
    expect(order[1]).toBeLessThan(order[2]);
  });

  test("the Files scope lists files by their own size", () => {
    render(<DiskUsagePanel />);
    fireEvent.click(screen.getByText("Files"));
    const titles = screen.getAllByRole("button").map((b) => b.getAttribute("title") ?? "").filter(Boolean);
    expect(titles.some((t) => t.startsWith("/root/big/a.bin"))).toBe(true);
    expect(titles.some((t) => t.startsWith("/root/big ·"))).toBe(false);
  });

  test("clicking a row selects the card and asks the canvas to zoom to it", () => {
    render(<DiskUsagePanel />);
    const row = screen.getAllByRole("button").find((b) => (b.getAttribute("title") ?? "").startsWith("/root/big ·"))!;
    fireEvent.click(row);
    expect(useGraphStore.getState().selectedNodeIds).toEqual(["big"]);
    expect(useGraphStore.getState().zoomToNode?.nodeId).toBe("big");
  });

  test("the sizing switch flips the overlay flag, and is disabled without sizes", () => {
    render(<DiskUsagePanel />);
    const control = document.getElementById("disk-usage-sizing") as HTMLButtonElement;
    expect(control.disabled).toBe(false);
    fireEvent.click(control);
    expect(useGraphStore.getState().diskUsageSizing).toBe(true);
    expect(control.getAttribute("aria-checked")).toBe("true");

    cleanup();
    seed({ nodes: [{ id: "only", type: "folder", position: { x: 0, y: 0 }, data: { label: "only", path: "/only", type: "folder" } }], edges: [], diskUsageSizing: false });
    render(<DiskUsagePanel />);
    expect((document.getElementById("disk-usage-sizing") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("No sizes")).toBeDefined();
  });
});
