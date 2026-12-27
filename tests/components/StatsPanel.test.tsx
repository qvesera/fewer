/**
 * Graph Stats pane (T-411): the merged single-column panel (stats + disk
 * usage) with a Folders | Files | Categories tab block. Pins:
 *   - summary card (Total size, Folders, Files, filter line) stays separate,
 *   - the tabbed card: sizing switch, three tabs, Folders/Files ranking by
 *     bytes, Categories holding By category and By tag,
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
const clickTab = (name: "Folders" | "Files" | "Categories") =>
  fireEvent.click(screen.getByRole("button", { name }));
/** Ranking rows carry a `path · bytes (pct)` title; tab buttons do not. */
const rowTitles = () =>
  screen
    .getAllByRole("button")
    .map((b) => b.getAttribute("title") ?? "")
    .filter((t) => t.includes(" · "));

beforeEach(() => seed());
afterEach(() => {
  cleanup();
  useGraphStore.setState(initial, true);
});

describe("StatsPanel: summary card and the tabbed block", () => {
  test("keeps the summary card separate and offers Folders, Files and Categories as tabs", () => {
    const { container } = render(<StatsPanel />);
    // Summary card: Total size + counts, above the tabs.
    expect(screen.getByText("Total size")).toBeDefined();
    expect(screen.getAllByText("1000 B").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("Folders").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("Files").length).toBeGreaterThanOrEqual(1);
    expect(container.querySelector(".grid-cols-2")).toBeNull();
    // Tabbed card: three tabs, Folders selected by default (folder ranking).
    expect(screen.getByRole("button", { name: "Folders" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Files" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Categories" })).toBeDefined();
    expect(rowTitles().some((t) => t.startsWith("/root/big ·"))).toBe(true);
    // Category rows live inside the Categories tab, not beside the summary.
    expect(screen.queryByText("By category")).toBeNull();

    clickTab("Categories");
    expect(screen.getByText("By category")).toBeDefined();
    expect(screen.getByTitle("Add Code to filter")).toBeDefined();
    // Each category row carries its own bytes.
    expect(screen.getAllByText("800 B").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("150 B").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("50 B").length).toBeGreaterThanOrEqual(1);
  });

  test("ranks folders by subtree bytes and names the graph total", () => {
    render(<StatsPanel />);
    const titles = rowTitles();
    const order = ["/root ·", "/root/big ·", "/root/small ·"].map((needle) => titles.findIndex((t) => t.startsWith(needle)));
    expect(order[0]).toBeGreaterThanOrEqual(0);
    expect(order[0]).toBeLessThan(order[1]);
    expect(order[1]).toBeLessThan(order[2]);
  });

  test("the Files tab lists files by their own size", () => {
    render(<StatsPanel />);
    clickTab("Files");
    const titles = rowTitles();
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

  test("a graph with no sizes keeps Categories usable and tells the ranking tabs there are no bytes", () => {
    seed({
      nodes: [node("root", "folder", "/root"), node("a", "file", "/root/a.ts", { category: "code" })],
      edges: [{ id: "e1", source: "root", target: "a" }],
    });
    render(<StatsPanel />);

    expect(screen.getByText("No folder holds any bytes.")).toBeDefined();
    clickTab("Files");
    expect(screen.getByText("No file reports a size.")).toBeDefined();
    clickTab("Categories");
    expect(screen.getByText("By category")).toBeDefined();
    expect(screen.getByTitle("Add Code to filter")).toBeDefined();
  });
});

describe("StatsPanel: the focused pane's filters drive the Categories tab", () => {
  test("a category row in the active pane toggles on and back off, and shows as Filtering", () => {
    const leaf = primaryLeaf();
    seed({ activeLeafId: leaf });
    render(<StatsPanel />);
    clickTab("Categories");

    fireEvent.click(screen.getByTitle("Add Code to filter"));
    expect(useGraphStore.getState().viewSettings[leaf]?.categoryFilter).toEqual(["code"]);
    // The store's default layer is untouched: the pane owns the filter.
    expect(useGraphStore.getState().categoryFilter).toEqual([]);
    expect(screen.getByText("Filtering")).toBeDefined();
    expect(screen.getByText("Clear filter")).toBeDefined();
    // The summary counts the filter's effect, on every tab.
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

    // The canvas paints only Code files; the summary says so before any click.
    expect(screen.getByText("Showing 1 of 3 files, 800 B of 1000 B")).toBeDefined();

    clickTab("Categories");
    expect(screen.getByText("Filtering")).toBeDefined();
    fireEvent.click(screen.getByTitle("Add Images to filter"));
    expect(useGraphStore.getState().viewSettings[leaf]?.categoryFilter).toEqual(["code", "image"]);
    expect(screen.getByText("Showing 2 of 3 files, 950 B of 1000 B")).toBeDefined();
  });

  test("Clear filter empties the active pane's category filter", () => {
    const leaf = primaryLeaf();
    seed({ activeLeafId: leaf, viewSettings: { [leaf]: { categoryFilter: ["image"] } } });
    render(<StatsPanel />);
    clickTab("Categories");

    fireEvent.click(screen.getByText("Clear filter"));
    expect(useGraphStore.getState().viewSettings[leaf]?.categoryFilter).toEqual([]);
    expect(screen.queryByText("Filtering")).toBeNull();
  });

  test("switching tabs keeps the active filter and its Filtering badge", () => {
    const leaf = primaryLeaf();
    seed({ activeLeafId: leaf });
    render(<StatsPanel />);
    clickTab("Categories");
    fireEvent.click(screen.getByTitle("Add Code to filter"));

    clickTab("Folders");
    expect(screen.queryByText("Filtering")).toBeNull();
    expect(screen.getByText("Showing 1 of 3 files, 800 B of 1000 B")).toBeDefined();

    clickTab("Categories");
    expect(screen.getByText("Filtering")).toBeDefined();
    expect(screen.getByTitle("Code: click to remove from filter")).toBeDefined();
  });

  test("a tag chip in the Categories tab filters the focused pane and shows as Filtering", () => {
    const leaf = primaryLeaf();
    seed({
      activeLeafId: leaf,
      tags: [{ id: "t1", label: "work", color: "#f00" }],
      nodes: NODES.map((n) => (n.id === "f1" ? { ...n, data: { ...n.data, tagIds: ["t1"] } } : { ...n, data: { ...n.data, tagIds: [] } })),
    });
    render(<StatsPanel />);
    clickTab("Categories");

    expect(screen.getByText("By tag")).toBeDefined();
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
