/**
 * Graph Stats pane (T-411): the merged single-column panel (stats + disk
 * usage) and its filter-aware reads. Pins:
 *   - one column of Folders / Files / category / tag rows (no 2-column grid),
 *   - the disk-usage ranking, sizing switch and scope toggle moved from the
 *     retired Disk Usage pane,
 *   - the ACTIVE pane's resolved filters drive the rings, "Filtering" badges,
 *     Clear button and "showing X of Y" line (not the store's default layer),
 *   - toggling a chip twice turns it off, and a restored pane override is
 *     edited instead of the invisible store layer.
 *
 * No mock.module in this suite: bun's registry is process-wide and leaks.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useGraphStore } from "@/store/graphStore";
import { StatsPanel } from "@/components/fewer/StatsPanel";
import { getPrimary } from "@/lib/fewer/panelTree";

const initial = useGraphStore.getInitialState();

const node = (id: string, type: "folder" | "file", path: string, extra: Record<string, unknown> = {}) => ({
  id,
  type,
  position: { x: 0, y: 0 },
  data: { label: id, path, type, ...extra },
});

const NODES = [
  node("root", "folder", "/root"),
  node("big", "folder", "/root/big"),
  node("small", "folder", "/root/small"),
  node("f1", "file", "/root/big/a.ts", { category: "code", size: 800 }),
  node("f2", "file", "/root/small/b.png", { category: "image", size: 150 }),
  node("f3", "file", "/root/small/c.json", { category: "config", size: 50 }),
];
const EDGES = [
  { id: "e1", source: "root", target: "big" },
  { id: "e2", source: "root", target: "small" },
  { id: "e3", source: "big", target: "f1" },
  { id: "e4", source: "small", target: "f2" },
  { id: "e5", source: "small", target: "f3" },
];

function seed(extra: Record<string, unknown> = {}) {
  act(() =>
    useGraphStore.setState({
      ...initial,
      nodes: NODES,
      edges: EDGES,
      diskUsageSizing: false,
      viewSettings: {},
      hiddenIds: [],
      independentlyHiddenIds: [],
      autoHiddenIds: [],
      searchHiddenIds: [],
      categoryFilter: [],
      tagFilter: [],
      tags: [],
      activeLeafId: null,
      tier: "pro",
      ...extra,
    }),
  );
}

const primaryLeaf = () => getPrimary(useGraphStore.getState().panelTree)!.area.id;

beforeEach(() => seed());
afterEach(() => {
  cleanup();
  useGraphStore.setState(initial, true);
});

describe("StatsPanel: merged single-column panel", () => {
  test("stacks Total size, Folders, Files and the category rows in one column", () => {
    const { container } = render(<StatsPanel />);
    expect(screen.getByText("Total size")).toBeDefined();
    expect(screen.getAllByText("1000 B").length).toBeGreaterThanOrEqual(1);
    // Folders and Files are rows now, not a two-column grid.
    expect(screen.getAllByText("Folders").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("Files").length).toBeGreaterThanOrEqual(1);
    expect(container.querySelector(".grid-cols-2")).toBeNull();
    expect(screen.getByText("By category")).toBeDefined();
    // Each category row carries its own bytes.
    expect(screen.getAllByText("800 B").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("150 B").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("50 B").length).toBeGreaterThanOrEqual(1);
  });

  test("ranks folders by subtree bytes and names the graph total", () => {
    render(<StatsPanel />);
    const titles = screen
      .getAllByRole("button")
      .map((b) => b.getAttribute("title") ?? "")
      .filter(Boolean);
    const order = ["/root ·", "/root/big ·", "/root/small ·"].map((needle) => titles.findIndex((t) => t.startsWith(needle)));
    expect(order[0]).toBeGreaterThanOrEqual(0);
    expect(order[0]).toBeLessThan(order[1]);
    expect(order[1]).toBeLessThan(order[2]);
  });

  test("the Files scope lists files by their own size", () => {
    render(<StatsPanel />);
    const filesToggle = screen.getAllByRole("button").find((b) => b.textContent?.trim() === "Files")!;
    fireEvent.click(filesToggle);
    const titles = screen.getAllByRole("button").map((b) => b.getAttribute("title") ?? "").filter(Boolean);
    expect(titles.some((t) => t.startsWith("/root/big/a.ts"))).toBe(true);
    expect(titles.some((t) => t.startsWith("/root/big ·"))).toBe(false);
  });

  test("clicking a row selects the card and asks the canvas to zoom to it", () => {
    render(<StatsPanel />);
    const row = screen.getAllByRole("button").find((b) => (b.getAttribute("title") ?? "").startsWith("/root/big ·"))!;
    fireEvent.click(row);
    expect(useGraphStore.getState().selectedNodeIds).toEqual(["big"]);
    expect(useGraphStore.getState().zoomToNode?.nodeId).toBe("big");
  });

  test("the sizing switch flips the overlay flag, and is disabled without sizes", () => {
    render(<StatsPanel />);
    const control = document.getElementById("disk-usage-sizing") as HTMLButtonElement;
    expect(control.disabled).toBe(false);
    fireEvent.click(control);
    expect(useGraphStore.getState().diskUsageSizing).toBe(true);
    expect(control.getAttribute("aria-checked")).toBe("true");

    cleanup();
    seed({ nodes: [node("only", "folder", "/only")], edges: [], diskUsageSizing: false });
    render(<StatsPanel />);
    expect((document.getElementById("disk-usage-sizing") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("No sizes")).toBeDefined();
  });
});

describe("StatsPanel: the focused pane's filters drive the panel", () => {
  test("a category chip in the active pane toggles on and back off, and shows as Filtering", () => {
    const leaf = primaryLeaf();
    seed({ activeLeafId: leaf });
    render(<StatsPanel />);

    fireEvent.click(screen.getByTitle("Add Code to filter"));
    expect(useGraphStore.getState().viewSettings[leaf]?.categoryFilter).toEqual(["code"]);
    // The store's default layer is untouched: the pane owns the filter.
    expect(useGraphStore.getState().categoryFilter).toEqual([]);
    expect(screen.getByText("Filtering")).toBeDefined();
    expect(screen.getByText("Clear filter")).toBeDefined();
    // The other categories are dimmed, and the summary counts the filter's effect.
    expect(screen.getByText("Showing 1 of 3 files, 800 B of 1000 B")).toBeDefined();

    // Second click turns it off (it used to read the store layer and stay on).
    fireEvent.click(screen.getByTitle("Code: click to remove from filter"));
    expect(useGraphStore.getState().viewSettings[leaf]?.categoryFilter).toEqual([]);
    expect(screen.queryByText("Filtering")).toBeNull();
  });

  test("a restored pane override (no active leaf yet) is edited, and adding a category keeps the first", () => {
    const leaf = primaryLeaf();
    seed({ viewSettings: { [leaf]: { categoryFilter: ["code"] } } });
    render(<StatsPanel />);

    // The canvas paints only Code files; the panel says so before any click.
    expect(screen.getByText("Filtering")).toBeDefined();
    expect(screen.getByText("Showing 1 of 3 files, 800 B of 1000 B")).toBeDefined();

    fireEvent.click(screen.getByTitle("Add Images to filter"));
    expect(useGraphStore.getState().viewSettings[leaf]?.categoryFilter).toEqual(["code", "image"]);
    expect(screen.getByText("Showing 2 of 3 files, 950 B of 1000 B")).toBeDefined();
  });

  test("Clear filter empties the active pane's category filter", () => {
    const leaf = primaryLeaf();
    seed({ activeLeafId: leaf, viewSettings: { [leaf]: { categoryFilter: ["image"] } } });
    render(<StatsPanel />);

    fireEvent.click(screen.getByText("Clear filter"));
    expect(useGraphStore.getState().viewSettings[leaf]?.categoryFilter).toEqual([]);
    expect(screen.queryByText("Filtering")).toBeNull();
  });

  test("a tag chip filters the focused pane and shows as Filtering (from its own override)", () => {
    const leaf = primaryLeaf();
    seed({
      activeLeafId: leaf,
      tags: [{ id: "t1", label: "work", color: "#f00" }],
      nodes: NODES.map((n) => (n.id === "f1" ? { ...n, data: { ...n.data, tagIds: ["t1"] } } : { ...n, data: { ...n.data, tagIds: [] } })),
    });
    render(<StatsPanel />);

    fireEvent.click(screen.getByTitle('Show only "work" cards'));
    expect(useGraphStore.getState().viewSettings[leaf]?.tagFilter).toEqual(["t1"]);
    expect(useGraphStore.getState().tagFilter).toEqual([]);
    expect(screen.getByText("Filtering")).toBeDefined();

    fireEvent.click(screen.getByTitle('Showing only "work": click to clear'));
    expect(useGraphStore.getState().viewSettings[leaf]?.tagFilter).toEqual([]);
  });

  test("the Hidden line counts the pane's resolved hidden set, not the store's", () => {
    const leaf = primaryLeaf();
    seed({
      activeLeafId: leaf,
      viewSettings: { [leaf]: { categoryFilter: ["code"] } },
    });
    render(<StatsPanel />);
    // Code keeps f1; f2 and f3 are hidden by the pane's filter.
    expect(screen.getByText("Hidden")).toBeDefined();
    expect(screen.getAllByText("2").length).toBeGreaterThanOrEqual(1);
  });
});
