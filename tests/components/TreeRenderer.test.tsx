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
  MIN_PANE_WIDTH,
  MIN_PANE_HEIGHT,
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

    const split = container.querySelector(".flex.h-full.w-full") as HTMLElement;
    const [first, , second] = [...split.children] as HTMLElement[];
    expect(first.style.minWidth).toBe(`${MIN_PANE_WIDTH}px`);
    expect(second.style.minWidth).toBe(`${MIN_PANE_WIDTH}px`);

    // Vertical split: height shares with a minimum height.
    const vtree = makeSplit("v", makeLeaf(createArea("layout")), makeLeaf(createArea("deleted")));
    const rendered = render(<TreeRenderer tree={vtree} onOpenImport={noop} onLoadSample={noop} />);
    const vsplit = rendered.container.querySelector(".flex.h-full.w-full") as HTMLElement;
    const [vfirst, , vsecond] = [...vsplit.children] as HTMLElement[];
    expect(vfirst.style.minHeight).toBe(`${MIN_PANE_HEIGHT}px`);
    expect(vsecond.style.minHeight).toBe(`${MIN_PANE_HEIGHT}px`);
  });
});
