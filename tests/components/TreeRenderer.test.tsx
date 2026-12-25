/**
 * TreeRenderer leaf chrome: headers truncate instead of painting over the next
 * pane, panes never overflow their column, and every split child carries the
 * minimum pane size.
 */
import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";

mock.module("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mock(() => {}) }),
}));

const { TreeRenderer } = await import("@/components/fewer/TreeRenderer");
const { useGraphStore } = await import("@/store/graphStore");
const {
  createArea,
  makeLeaf,
  makeSplit,
  dockGrid,
  dockMinWidthVar,
  dockMinHeightVar,
  dockSubtreeMinWidth,
  dockSubtreeMinHeight,
} = await import("@/lib/fewer/panelTree");

const initial = useGraphStore.getInitialState();

beforeEach(() => {
  useGraphStore.setState({
    ...initial,
    nodes: [],
    edges: [],
    tags: [],
    tier: "pro",
    hiddenIds: [],
    clearedSnapshots: [],
    direction: "TB",
    edgeStyle: "curved",
    advancedModeEnabled: false,
  });
});
afterEach(cleanup);

const noop = () => {};

describe("TreeRenderer leaf chrome", () => {
  test("a leaf header truncates: min-w-0 chain, shrink override, title tooltip, clipped leaf", () => {
    const edges = makeLeaf(createArea("edges"));
    const tree = makeSplit("h", edges, makeLeaf(createArea("deleted")));
    render(<TreeRenderer tree={tree} onOpenImport={noop} onLoadSample={noop} />);

    const leaf = document.querySelector(`[data-leaf-id="${edges.area.id}"]`) as HTMLElement;
    expect(leaf).toBeTruthy();
    expect(leaf.className).toContain("overflow-hidden");

    const header = leaf.firstElementChild as HTMLElement;
    expect(header.className).toContain("min-w-0");
    expect(header.className).toContain("overflow-hidden");

    const trigger = leaf.querySelector('button[title="Connections & Style"]') as HTMLElement;
    expect(trigger).toBeTruthy();
    const tokens = trigger.className.split(/\s+/);
    expect(tokens).toContain("min-w-0");
    // flex-1 lets the trigger shrink; the button's own shrink-0 must be gone.
    expect(tokens).toContain("flex-1");
    expect(tokens).not.toContain("shrink-0");
    const titleSpan = trigger.querySelector("span") as HTMLElement;
    expect(titleSpan.className).toContain("truncate");
    expect(titleSpan.className).toContain("min-w-0");
  });

  test("split children carry the minimum pane size and the workspace clips", () => {
    const tree = makeSplit("h", makeLeaf(createArea("layout")), makeLeaf(createArea("deleted")));
    const { container } = render(<TreeRenderer tree={tree} onOpenImport={noop} onLoadSample={noop} />);
    const workspace = container.firstElementChild as HTMLElement;
    expect(workspace.className).toContain("overflow-hidden");
    // Size container so cqi/cqb in the min expressions resolve to the workspace.
    expect(workspace.style.containerType).toBe("size");

    const ws = container.querySelector("[data-panel-workspace]") as HTMLElement;
    expect(ws.style.getPropertyValue("--dock-min-w")).toBe(dockMinWidthVar(2));
    expect(ws.style.getPropertyValue("--dock-min-w")).toBe("min(200px, calc(100cqi / 2 - 4px))");
    expect(ws.style.getPropertyValue("--dock-min-h")).toBe(dockMinHeightVar(1));
    expect(ws.style.getPropertyValue("--dock-min-h")).toBe("min(140px, calc(100cqb / 1 - 4px))");

    const split = container.querySelector(".flex.h-full.w-full") as HTMLElement;
    const [first, , second] = [...split.children] as HTMLElement[];
    expect(first.style.minWidth).toBe(dockSubtreeMinWidth(1));
    expect(second.style.minWidth).toBe(dockSubtreeMinWidth(1));
    expect(first.style.minWidth).toBe("var(--dock-min-w)");

    // Vertical split: height shares with a minimum height.
    const vtree = makeSplit("v", makeLeaf(createArea("layout")), makeLeaf(createArea("deleted")));
    const rendered = render(<TreeRenderer tree={vtree} onOpenImport={noop} onLoadSample={noop} />);
    const vws = rendered.container.querySelector("[data-panel-workspace]") as HTMLElement;
    expect(vws.style.getPropertyValue("--dock-min-h")).toBe("min(140px, calc(100cqb / 2 - 4px))");
    const vsplit = rendered.container.querySelector(".flex.h-full.w-full") as HTMLElement;
    const [vfirst, , vsecond] = [...vsplit.children] as HTMLElement[];
    expect(vfirst.style.minHeight).toBe(dockSubtreeMinHeight(1));
    expect(vsecond.style.minHeight).toBe("var(--dock-min-h)");
  });

  test("nested splits carry their subtree minimum, so no leaf overflows its wrapper", () => {
    // graph | (file | directories): cols = 3, rows = 1.
    const tree = makeSplit(
      "h",
      makeLeaf(createArea("graph")),
      makeSplit("h", makeLeaf(createArea("file")), makeLeaf(createArea("directories"))),
    );
    const { container } = render(<TreeRenderer tree={tree} onOpenImport={noop} onLoadSample={noop} />);
    expect(dockGrid(tree)).toEqual({ cols: 3, rows: 1 });

    const ws = container.querySelector("[data-panel-workspace]") as HTMLElement;
    expect(ws.style.getPropertyValue("--dock-min-w")).toBe("min(200px, calc(100cqi / 3 - 4px))");

    const outer = container.querySelector(".flex.h-full.w-full") as HTMLElement;
    const [first, , second] = [...outer.children] as HTMLElement[];
    expect(first.style.minWidth).toBe("var(--dock-min-w)");
    // The nested subtree advertises two columns + one divider, not a flat 200px.
    expect(second.style.minWidth).toBe(dockSubtreeMinWidth(2));
    expect(second.style.minWidth).toBe("calc(2 * var(--dock-min-w) + 4px)");

    // Stacked rows: rows = 2 inside the right column, so its minHeight is cumulative.
    const stacked = makeSplit(
      "h",
      makeLeaf(createArea("graph")),
      makeSplit("v", makeLeaf(createArea("deleted")), makeLeaf(createArea("usage"))),
    );
    const r = render(<TreeRenderer tree={stacked} onOpenImport={noop} onLoadSample={noop} />);
    expect(dockGrid(stacked)).toEqual({ cols: 2, rows: 2 });
    const rws = r.container.querySelector("[data-panel-workspace]") as HTMLElement;
    expect(rws.style.getPropertyValue("--dock-min-w")).toBe("min(200px, calc(100cqi / 2 - 4px))");
    expect(rws.style.getPropertyValue("--dock-min-h")).toBe("min(140px, calc(100cqb / 2 - 4px))");
    const rsplit = r.container.querySelector(".flex.h-full.w-full") as HTMLElement;
    const [, , rsecond] = [...rsplit.children] as HTMLElement[];
    expect(rsecond.style.minWidth).toBe("var(--dock-min-w)");
  });
});
