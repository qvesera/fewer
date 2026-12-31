import { beforeEach, describe, expect, test } from "bun:test";
import { useGraphStore } from "@/store/graphStore";
import { makeLeaf, makeSplit } from "./panelTree";
import { resolveViewSettings, type ResolvedViewSettings } from "./viewState";
import type { FewerEdge, FewerNode } from "./types";

/**
 * Per-view filter state (T-355): the category, tag and depth layers belong to a
 * view when a view is active. The behaviours worth pinning: the pane keeps the
 * layer (the store's `hiddenIds` is shared by every pane, so writing there could
 * never be undone per pane), the resolver replaces the global layer rather than
 * adding to it, undo touches only that pane, and Reveal All clears it.
 */

const FW = 240, FH = 200, CH = 58;

function mk(id: string, type: "folder" | "file", extra: Record<string, unknown> = {}, depth = 1): FewerNode {
  return {
    id,
    type,
    position: { x: 0, y: 0 },
    data: { label: id, path: `/${id}`, type, depth, ...extra },
    style: { width: FW, height: type === "folder" ? FH : CH },
  } as unknown as FewerNode;
}
const edge = (source: string, target: string): FewerEdge =>
  ({ id: `e-${source}-${target}`, source, target }) as unknown as FewerEdge;

const GLOBAL: ResolvedViewSettings = {
  showFiles: true,
  minimapHidden: false,
  edgeStyle: "curved",
  edgeAnimated: false,
  edgeAnimatedSelectedOnly: false,
  edgeStrokeStyle: "solid",
  edgeWidth: 2,
  direction: "TB",
  hiddenIds: [],
  collapsedFolderIds: [],
  sortKey: "name",
  sortDir: "asc",
  shynessScale: 1,
  categoryFilter: [],
  tagFilter: [],
  maxDisplayDepth: 0,
};

const s = () => useGraphStore.getState();

/** Two real panes: a filter writes a view only when that view is a live pane. */
const TWO_PANES = makeSplit(
  "h",
  makeLeaf({ id: "leafA", width: 280, editor: "graph" }, true),
  makeLeaf({ id: "leafB", width: 280, editor: "graph" }),
  0.5,
);

/** Resolve a leaf exactly as the canvas does, filter context included. */
function resolveHidden(leafId: string): string[] {
  const st = useGraphStore.getState();
  const global = {
    ...GLOBAL,
    hiddenIds: st.hiddenIds as string[],
    categoryFilter: st.categoryFilter as ResolvedViewSettings["categoryFilter"],
    tagFilter: st.tagFilter as string[],
    maxDisplayDepth: st.maxDisplayDepth as number,
  };
  return resolveViewSettings(st.viewSettings, leafId, global, st.hiddenIds as string[], [], undefined, {
    nodes: st.nodes,
    edges: st.edges,
    independentlyHiddenIds: st.independentlyHiddenIds as string[],
    autoHiddenIds: st.autoHiddenIds as string[],
    searchHiddenIds: st.searchHiddenIds as string[],
  }).hiddenIds;
}

beforeEach(() => {
  useGraphStore.setState({
    nodes: [
      mk("root", "folder"),
      mk("img", "file", { category: "image" }),
      mk("code", "file", { category: "code" }),
      mk("deep", "file", { category: "code" }, 4),
      mk("tagged", "file", { category: "code", tagIds: ["t1"] }),
    ],
    edges: [edge("root", "img"), edge("root", "code"), edge("root", "deep"), edge("root", "tagged")],
    viewSettings: {},
    panelTree: TWO_PANES,
    activeLeafId: null,
    hiddenIds: [],
    independentlyHiddenIds: [],
    autoHiddenIds: [],
    searchHiddenIds: [],
    categoryFilter: [],
    categoryHiddenIds: [],
    tagFilter: [],
    tagFilterHiddenIds: [],
    maxDisplayDepth: 0,
    selectedNodeIds: [],
    past: [],
    future: [],
    leafHistories: {},
    graphVersion: 0,
  });
});

describe("per-view filters", () => {
  test("a category filter on an active pane writes that pane, never the store", () => {
    useGraphStore.setState({ activeLeafId: "leafB" });
    s().setCategoryFilter(["code"] as never, );

    const st = s();
    expect(st.viewSettings.leafB?.categoryFilter).toEqual(["code"]);
    // The store's own layer is untouched, so the other panes keep their view.
    expect(st.categoryFilter).toEqual([]);
    expect(st.hiddenIds).toEqual([]);
  });

  test("the pane's own filter replaces the global layer in that pane only", () => {
    // The store filters to images: everything else is hidden everywhere.
    s().setCategoryFilter(["image"] as never);
    expect(resolveHidden("leafA")).toContain("code");

    useGraphStore.setState({ activeLeafId: "leafB" });
    s().setCategoryFilter(["code"] as never);
    // Pane B now looks at code, so the images come back there instead.
    expect(resolveHidden("leafB")).toEqual(["img"]);
    expect(resolveHidden("leafB")).toContain("img");
    // Pane A keeps the store's filter.
    expect(resolveHidden("leafA")).toContain("code");
  });

  test("undo restores only the pane that changed its filter", () => {
    s().setCategoryFilter(["image"] as never);
    useGraphStore.setState({ activeLeafId: "leafB" });
    s().setCategoryFilter(["code"] as never);

    s().undo();
    const st = s();
    expect(st.viewSettings.leafB?.categoryFilter).toBeUndefined();
    // The store's layer and the other pane are untouched by that undo.
    expect(st.categoryFilter).toEqual(["image"]);
  });

  test("Reveal All drops the active pane's own filters", () => {
    useGraphStore.setState({ activeLeafId: "leafB" });
    s().setCategoryFilter(["code"] as never);
    s().setMaxDisplayDepth(2, "leafB");

    s().showAll();
    const leaf = s().viewSettings.leafB;
    expect(leaf?.categoryFilter).toBeUndefined();
    expect(leaf?.maxDisplayDepth).toBeUndefined();
  });

  test("a per-view depth hides deep cards in that pane only", () => {
    s().setMaxDisplayDepth(2, "leafB");
    expect(resolveHidden("leafB")).toEqual(["deep"]);
    expect(resolveHidden("leafA")).toEqual([]);
    // 0 is "unlimited", like the global setting.
    s().setMaxDisplayDepth(0, "leafB");
    expect(resolveHidden("leafB")).toEqual([]);
  });
});

describe("T-411: filter toggles and reads agree with the pane", () => {
  test("toggling the same category twice on an active pane turns it off", () => {
    useGraphStore.setState({ activeLeafId: "leafB" });
    s().toggleCategoryFilter("image");
    expect(s().viewSettings.leafB?.categoryFilter).toEqual(["image"]);
    s().toggleCategoryFilter("image");
    expect(s().viewSettings.leafB?.categoryFilter).toEqual([]);
  });

  test("toggling a second category keeps the first", () => {
    useGraphStore.setState({ activeLeafId: "leafB" });
    s().toggleCategoryFilter("image");
    s().toggleCategoryFilter("code");
    expect(s().viewSettings.leafB?.categoryFilter).toEqual(["image", "code"]);
  });

  test("toggling tags on an active pane is symmetric too", () => {
    useGraphStore.setState({ activeLeafId: "leafB" });
    s().toggleTagFilter("t1");
    s().toggleTagFilter("t9");
    expect(s().viewSettings.leafB?.tagFilter).toEqual(["t1", "t9"]);
    s().toggleTagFilter("t1");
    expect(s().viewSettings.leafB?.tagFilter).toEqual(["t9"]);
    s().toggleTagFilter("t9");
    expect(s().viewSettings.leafB?.tagFilter).toEqual([]);
  });

  test("a restored primary-pane filter is edited when no leaf is active", () => {
    // Reload shape: the override came back from storage, activeLeafId is null.
    useGraphStore.setState({ viewSettings: { leafA: { categoryFilter: ["code"] } }, activeLeafId: null });
    s().toggleCategoryFilter("image");
    expect(s().viewSettings.leafA?.categoryFilter).toEqual(["code", "image"]);
    s().toggleCategoryFilter("image");
    expect(s().viewSettings.leafA?.categoryFilter).toEqual(["code"]);
  });

  test("undo of a filter edit on the primary pane works before any click", () => {
    useGraphStore.setState({
      viewSettings: { leafA: { categoryFilter: ["code"] } },
      activeLeafId: null,
      past: [],
      future: [],
      leafHistories: {},
    });
    s().toggleCategoryFilter("image");
    expect(s().past.length).toBe(1);
    s().undo();
    expect(s().viewSettings.leafA?.categoryFilter).toEqual(["code"]);
  });

  test("deleting a tag strips it from every pane's own tag filter", () => {
    const tag = s().createTag("Gone");
    useGraphStore.setState({ viewSettings: { leafA: { tagFilter: [tag.id] } } });
    s().deleteTag(tag.id);
    expect(s().viewSettings.leafA?.tagFilter).toEqual([]);
  });
});
