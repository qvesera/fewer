import { describe, expect, test, beforeEach } from "bun:test";
import { useGraphStore } from "@/store/graphStore";
import {
  resolveViewNodes,
  resolveViewSettings,
  type ResolvedViewSettings,
  type ViewSettings,
} from "./viewState";
import type { FewerNode, FewerEdge } from "./types";

/**
 * Regression cover for the per-view position precedence.
 *
 * A view's `positions` map only ever holds the cards the user dragged in that
 * view. `resolveViewNodes` used to check "does this view have a map?" rather
 * than "does this view have a position for THIS card?", so a card created after
 * the map was seeded (handle drag, add-node dialog, a new child in a dock pane)
 * had no entry and silently fell through to the shared store position, a
 * coordinate from the *global* layout, sitting among siblings that a view with
 * its own direction/collapse/hide had placed with the contour engine. That is
 * the wrong-slot-in-the-secondary-pane report, and the same early return is why
 * Sort and Organize looked inert on a per-view canvas.
 *
 * The fix inverts the order: derive the view's own layout when the view derives
 * one, then let explicit per-view positions override it card by card.
 */

const FW = 240, FH = 200, CW = 220, CH = 58;

function makeNode(id: string, type: "folder" | "file", size = 0, position = { x: 0, y: 0 }): FewerNode {
  return {
    id,
    type,
    position,
    data: { label: id, path: `/${id}`, type, size, depth: 1 },
    style: type === "folder" ? { width: FW, height: FH } : { width: CW, height: CH },
  } as unknown as FewerNode;
}

function makeEdge(source: string, target: string): FewerEdge {
  return { id: `e-${source}-${target}`, source, target } as unknown as FewerEdge;
}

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
  categoryFilter: [], tagFilter: [], maxDisplayDepth: 0,
};

function fileIds(nodes: FewerNode[]): string[] {
  return nodes.filter((n) => n.data.type === "file").map((n) => n.id);
}

/** The layout options the canvas hands resolveViewNodes: the VIEW's resolved
 *  order and spacing (T-353), not the store's defaults. */
function layoutOptions(resolved: ResolvedViewSettings) {
  return {
    shynessScale: resolved.shynessScale,
    sortKey: resolved.sortKey,
    sortDir: resolved.sortDir,
  };
}

/** The global triple the resolver and Organize both take. */
function globals() {
  const s = useGraphStore.getState();
  return {
    direction: s.direction,
    hiddenIds: s.hiddenIds as string[],
    fileIds: fileIds(s.nodes),
    sortKey: s.sortKey,
    sortDir: s.sortDir,
    shynessScale: s.shynessScale,
  };
}

/** Resolve a leaf exactly as the canvas does, from current store state. */
function resolve(leafId: string): FewerNode[] {
  const s = useGraphStore.getState();
  const resolved = resolveViewSettings(s.viewSettings, leafId, GLOBAL);
  return resolveViewNodes(
    s.nodes,
    s.edges,
    s.viewSettings[leafId],
    resolved,
    globals(),
    layoutOptions(resolved),
  );
}

/** Resolve with the view's positions removed, same view settings otherwise,
 *  so the comparison isolates the positions map and nothing else. */
function resolveDerived(leafId: string): FewerNode[] {
  const s = useGraphStore.getState();
  const raw = s.viewSettings[leafId];
  const resolved = resolveViewSettings(s.viewSettings, leafId, GLOBAL);
  return resolveViewNodes(
    s.nodes,
    s.edges,
    raw ? { ...raw, positions: undefined } : raw,
    { ...resolved, positions: undefined },
    globals(),
    layoutOptions(resolved),
  );
}

const posOf = (nodes: FewerNode[], id: string) => nodes.find((n) => n.id === id)!.position;

beforeEach(() => {
  useGraphStore.setState({
    nodes: [],
    edges: [],
    viewSettings: {},
    activeLeafId: null,
    hiddenIds: [],
    selectedNodeIds: [],
    direction: "TB",
    hiddenFileIds: [],
    tagFilter: null,
    shynessScale: 1,
    sortKey: "name",
    sortDir: "asc",
    tags: [],
    past: [],
    future: [],
  });
});

describe("per-view positions over a derived layout", () => {
  test("a card the view has no position for lands where the view's own layout puts it", () => {
    // root → dir0, painted in a view that overrides direction (so the view
    // derives its own layout) and already holds a dragged position for root.
    useGraphStore.setState({
      nodes: [makeNode("root", "folder"), makeNode("dir0", "folder")],
      edges: [makeEdge("root", "dir0")],
      viewSettings: { leafA: { direction: "LR", positions: { root: { x: 777, y: 888 } } } },
    });

    // dir0 is not in the map: it must still take the LR contour slot, not its
    // store position (which the shared TB layout produced).
    expect(posOf(resolve("leafA"), "dir0")).toEqual(posOf(resolveDerived("leafA"), "dir0"));
  });

  test("an explicit per-view position still overrides the derived slot", () => {
    useGraphStore.setState({
      nodes: [makeNode("root", "folder"), makeNode("dir0", "folder")],
      edges: [makeEdge("root", "dir0")],
      viewSettings: {
        leafA: {
          direction: "LR",
          positions: { root: { x: 777, y: 888 }, dir0: { x: 42, y: 43 } },
        },
      },
    });

    expect(posOf(resolve("leafA"), "root")).toEqual({ x: 777, y: 888 });
    expect(posOf(resolve("leafA"), "dir0")).toEqual({ x: 42, y: 43 });
  });

  test("a view that does not derive keeps the shared position for an unmapped card", () => {
    // No direction/collapse/hide divergence: the shared layout already is the
    // view's layout, and resolveViewNodes must not pay for a second layout pass.
    const nodes = [makeNode("root", "folder"), makeNode("dir0", "folder", 0, { x: 600, y: 0 })];
    useGraphStore.setState({
      nodes,
      edges: [makeEdge("root", "dir0")],
      viewSettings: { leafA: { positions: { root: { x: 5, y: 5 } } } },
    });

    const out = resolve("leafA");
    expect(posOf(out, "root")).toEqual({ x: 5, y: 5 });
    // Identity is preserved for every card the map does not override.
    expect(out.find((n) => n.id === "dir0")).toBe(
      useGraphStore.getState().nodes.find((n) => n.id === "dir0"),
    );
  });
});

describe("card created after a view was seeded", () => {
  test("a new child shows up in the view's layout slot, not the shared one", () => {
    useGraphStore.setState({
      nodes: [makeNode("root", "folder")],
      edges: [],
      viewSettings: { leafA: { direction: "LR", positions: { root: { x: 0, y: 0 } } } },
    });
    const id = useGraphStore.getState().addNode("root", "added", "file", { x: 5000, y: 5000 });

    // The new card has no entry in leafA's map (the map is only written on
    // drag), and the shared store put it wherever addNode dropped it.
    expect(posOf(resolve("leafA"), id)).toEqual(posOf(resolveDerived("leafA"), id));
  });
});

describe("sort on a per-view canvas", () => {
  test("Sort by Size re-derives a view that holds manual positions", () => {
    // Names and sizes disagree on order: name = a,b,c / size asc = b,c,a.
    useGraphStore.setState({
      nodes: [
        makeNode("root", "folder"),
        makeNode("a", "file", 1000),
        makeNode("b", "file", 10),
        makeNode("c", "file", 100),
      ],
      edges: [makeEdge("root", "a"), makeEdge("root", "b"), makeEdge("root", "c")],
      // State the direction this case's geometry depends on (siblings spread
      // along x) rather than inheriting whatever an earlier test file left in
      // the store: userSettings' cases install an LR direction.
      direction: "TB",
      sortKey: "name",
      viewSettings: { leafA: { direction: "TB", positions: { root: { x: 0, y: 0 } } } },
    });

    // Siblings of a TB tree share a y and are spread along x.
    const siblingOrder = (leafId: string) =>
      resolve(leafId)
        .filter((n) => n.data.type === "file")
        .sort((p, q) => p.position.x - q.position.x || p.position.y - q.position.y)
        .map((n) => n.id);

    expect(siblingOrder("leafA")).toEqual(["a", "b", "c"]);

    useGraphStore.getState().setSortKey("size");
    expect(siblingOrder("leafA")).toEqual(["b", "c", "a"]);
  });
});

describe("card created while another pane is in charge", () => {
  /** Does any card the view paints, other than `id`, sit on top of it? */
  function overlapsAnother(nodes: FewerNode[], id: string): boolean {
    const me = nodes.find((n) => n.id === id)!;
    const mw = Number(me.style?.width ?? CW);
    const mh = Number(me.style?.height ?? CH);
    return nodes.some((n) => {
      if (n.id === id) return false;
      const w = Number(n.style?.width ?? FW);
      const h = Number(n.style?.height ?? FH);
      return (
        me.position.x < n.position.x + w &&
        me.position.x + mw > n.position.x &&
        me.position.y < n.position.y + h &&
        me.position.y + mh > n.position.y
      );
    });
  }

  test("a view that keeps its own positions gets the card next to its parent, not at the shared coordinate", () => {
    useGraphStore.setState({
      nodes: [makeNode("root", "folder"), makeNode("dir0", "folder", 0, { x: 600, y: 0 })],
      edges: [makeEdge("root", "dir0")],
      // Same direction, so this view never derives a layout: its map IS its
      // arrangement, and it is the whole (shifted) snapshot.
      viewSettings: { leafB: { positions: { root: { x: 40, y: 10 }, dir0: { x: 900, y: 10 } } } },
      activeLeafId: "primary",
    });

    const id = useGraphStore.getState().addNode("root", "kid", "file");
    const storePos = useGraphStore.getState().nodes.find((n) => n.id === id)!.position;

    // Before T-345 the view had no entry for the new card, so it painted the
    // store position: the primary's coordinate, next to none of its siblings.
    expect(posOf(resolve("leafB"), id)).toEqual({ x: storePos.x + 40, y: storePos.y + 10 });
  });

  test("a view that derives its layout is never pinned, even when it is the active one", () => {
    useGraphStore.setState({
      nodes: [makeNode("root", "folder"), makeNode("dir0", "folder", 0, { x: 600, y: 0 })],
      edges: [makeEdge("root", "dir0")],
      viewSettings: { leafB: { direction: "LR", positions: { root: { x: 0, y: 0 }, dir0: { x: 900, y: 0 } } } },
      // Creating from the sidebar/dialog while this pane was last clicked is
      // what used to write the store coordinate into ITS map (#205's leftover).
      activeLeafId: "leafB",
    });

    const id = useGraphStore.getState().addNode("root", "kid", "file");

    expect(useGraphStore.getState().viewSettings.leafB?.positions?.[id]).toBeUndefined();
    // The view's own layout places it, so it lands where its LR siblings are.
    expect(posOf(resolve("leafB"), id)).toEqual(posOf(resolveDerived("leafB"), id));
  });

  test("a view with no positions map is left alone", () => {
    useGraphStore.setState({
      nodes: [makeNode("root", "folder")],
      edges: [],
      viewSettings: { leafB: {} },
    });

    useGraphStore.getState().addNode("root", "kid", "file");

    expect(useGraphStore.getState().viewSettings.leafB?.positions).toBeUndefined();
  });

  test("every view with a map is translated in one pass, one graphVersion bump", () => {
    useGraphStore.setState({
      nodes: [makeNode("root", "folder"), makeNode("dir0", "folder", 0, { x: 600, y: 0 })],
      edges: [makeEdge("root", "dir0")],
      viewSettings: {
        leafA: { positions: { root: { x: 5, y: 5 }, dir0: { x: 900, y: 5 } } },
        leafB: { positions: { root: { x: 40, y: 10 }, dir0: { x: 900, y: 10 } } },
      },
      graphVersion: 0,
    });

    const id = useGraphStore.getState().addNode("root", "kid", "file");
    const s = useGraphStore.getState();
    const storePos = s.nodes.find((n) => n.id === id)!.position;

    expect(s.graphVersion).toBe(1);
    expect(s.viewSettings.leafA?.positions?.[id]).toEqual({ x: storePos.x + 5, y: storePos.y + 5 });
    expect(s.viewSettings.leafB?.positions?.[id]).toEqual({ x: storePos.x + 40, y: storePos.y + 10 });
  });

  test("the entry clears the cards the view actually paints", () => {
    useGraphStore.setState({
      // dir0 is stored under root, but this view dragged it where the new child
      // of root lands, so the shared layout would call the spot free.
      nodes: [makeNode("root", "folder"), makeNode("dir0", "folder")],
      edges: [makeEdge("root", "dir0")],
      viewSettings: { leafB: { positions: { root: { x: 0, y: 0 }, dir0: { x: 282, y: 80 } } } },
      activeLeafId: "primary",
    });

    const id = useGraphStore.getState().addNode("root", "kid", "file");
    const painted = resolve("leafB");

    expect(posOf(painted, id)).not.toEqual({ x: 282, y: 80 });
    expect(overlapsAnother(painted, id)).toBe(false);
  });

  test("a standalone card lands at the view's mean offset", () => {
    useGraphStore.setState({
      nodes: [makeNode("root", "folder"), makeNode("dir0", "folder", 0, { x: 600, y: 0 })],
      edges: [makeEdge("root", "dir0")],
      viewSettings: { leafB: { positions: { root: { x: 40, y: 10 }, dir0: { x: 640, y: 10 } } } },
    });

    const id = useGraphStore.getState().addStandaloneNode("solo", "file", { x: 4000, y: 4000 });
    const storePos = useGraphStore.getState().nodes.find((n) => n.id === id)!.position;

    // No parent to anchor to: every mapped card is offset by the same (40, 10).
    expect(posOf(resolve("leafB"), id)).toEqual({ x: storePos.x + 40, y: storePos.y + 10 });
  });

  test("a cursor point tagged with a shifted pane lands ON the cursor there", () => {
    useGraphStore.setState({
      nodes: [makeNode("root", "folder"), makeNode("dir0", "folder", 0, { x: 600, y: 0 })],
      edges: [makeEdge("root", "dir0")],
      // This pane paints everything 400 right of the store layout.
      viewSettings: { leafB: { positions: { root: { x: 400, y: 0 }, dir0: { x: 1000, y: 0 } } } },
    });

    // What `use-canvas-drop` hands over: the pane's own flow point, tagged.
    const cursor = { x: 900, y: 300 };
    const id = useGraphStore.getState().addStandaloneNode("solo", "file", { ...cursor, viewId: "leafB" });

    // Read as store space, the drop would land one pane offset off the cursor.
    expect(posOf(resolve("leafB"), id)).toEqual(cursor);
    // The store position is the cursor minus that offset, so a pane WITHOUT a
    // map shows the card at the same spot in its own layout.
    expect(useGraphStore.getState().nodes.find((n) => n.id === id)!.position).toEqual({ x: 500, y: 300 });
  });

  test("a pasted subtree lands under the pointer in every pane, geometry intact", () => {
    useGraphStore.setState({
      nodes: [makeNode("root", "folder"), makeNode("dir0", "folder", 0, { x: 600, y: 0 })],
      edges: [makeEdge("root", "dir0")],
      // This pane paints everything 400 right of the store layout.
      viewSettings: { leafB: { positions: { root: { x: 400, y: 0 }, dir0: { x: 1000, y: 0 } } } },
    });
    const s = () => useGraphStore.getState();
    s().setClipboard("copy", ["root"]);
    s().setPastePosition({ x: 900, y: 300, viewId: "leafB" });
    s().pasteFromClipboard();

    const pasted = s().nodes.filter((n) => n.id.startsWith("n-paste-"));
    // The pasted root is renamed to a unique sibling name ("root copy").
    const root = pasted.find((n) => n.data.label.startsWith("root"))!;
    const child = pasted.find((n) => n.data.label === "dir0")!;

    // Under the pointer, in the pane the pointer was in, and the child keeps the
    // offset it had from its parent in the store layout.
    expect(posOf(resolve("leafB"), root.id)).toEqual({ x: 900, y: 300 });
    expect(posOf(resolve("leafB"), child.id)).toEqual({ x: 1500, y: 300 });
  });

  test("a duplicate lands +40/+40 from the card as each pane paints it", () => {
    useGraphStore.setState({
      nodes: [makeNode("root", "folder"), makeNode("dir0", "folder", 0, { x: 600, y: 0 })],
      edges: [makeEdge("root", "dir0")],
      viewSettings: { leafB: { positions: { root: { x: 400, y: 0 }, dir0: { x: 1000, y: 0 } } } },
    });

    useGraphStore.getState().duplicateNodeUnderParent("dir0");
    const s = useGraphStore.getState();
    const copy = s.nodes.find((n) => n.id.startsWith("n-dup-"))!;

    // The pane paints the source at (1000, 0), so the copy belongs at (1040, 40).
    expect(posOf(resolve("leafB"), copy.id)).toEqual({ x: 1040, y: 40 });
    // The shared layout keeps the same relation to its own copy of the source.
    expect(copy.position).toEqual({ x: 640, y: 40 });
  });

  test("a pane with no positions map is left alone by a paste", () => {
    useGraphStore.setState({
      nodes: [makeNode("root", "folder"), makeNode("dir0", "folder", 0, { x: 600, y: 0 })],
      edges: [makeEdge("root", "dir0")],
      viewSettings: { leafB: {} },
    });
    const s = () => useGraphStore.getState();
    s().setClipboard("copy", ["dir0"]);
    s().setPastePosition({ x: 900, y: 300 });
    s().pasteFromClipboard();

    expect(s().viewSettings.leafB?.positions).toBeUndefined();
  });

  test("a card a pane's layout places steps aside instead of landing on a moved card", () => {
    // Pass 1: a layout view with no map, to learn where the layout puts a new
    // child of root (the pane's own slot, pinned siblings aside).
    useGraphStore.setState({
      nodes: [makeNode("root", "folder"), makeNode("dir0", "folder", 0, { x: 600, y: 0 })],
      edges: [makeEdge("root", "dir0")],
      viewSettings: { leafB: { direction: "LR" } },
    });
    const first = useGraphStore.getState().addNode("root", "kid", "file");
    const layoutSlot = posOf(resolve("leafB"), first);

    // Pass 2: same shape, but the user dragged dir0 exactly onto that slot in
    // this pane. The new card is unpinned (the pane derives), so without the
    // overlap pass it would be painted on top of dir0.
    useGraphStore.setState({
      nodes: [makeNode("root", "folder"), makeNode("dir0", "folder", 0, { x: 600, y: 0 })],
      edges: [makeEdge("root", "dir0")],
      viewSettings: { leafB: { direction: "LR", positions: { dir0: layoutSlot } } },
    });
    const second = useGraphStore.getState().addNode("root", "kid", "file");
    const painted = resolve("leafB");

    expect(posOf(painted, "dir0")).toEqual(layoutSlot); // the moved card stays put
    expect(posOf(painted, second)).not.toEqual(layoutSlot);
    expect(overlapsAnother(painted, second)).toBe(false);
  });
});

describe("per-view layout options (T-353)", () => {
  const files = () =>
    useGraphStore.getState().nodes.filter((n) => n.data.type === "file");
  const siblingOrder = (leafId: string) =>
    resolve(leafId)
      .filter((n) => n.data.type === "file")
      .sort((p, q) => p.position.x - q.position.x || p.position.y - q.position.y)
      .map((n) => n.id);

  test("a view that sorts differently re-orders only itself", () => {
    // Names and sizes disagree on order: name = a,b,c / size asc = b,c,a.
    useGraphStore.setState({
      nodes: [
        makeNode("root", "folder"),
        makeNode("a", "file", 1000),
        makeNode("b", "file", 10),
        makeNode("c", "file", 100),
      ],
      edges: [makeEdge("root", "a"), makeEdge("root", "b"), makeEdge("root", "c")],
      sortKey: "name",
      sortDir: "asc",
      // Pane B asks for size order; pane A keeps the store's name order.
      viewSettings: { leafB: { sortKey: "size" } },
    });

    expect(files()).toHaveLength(3);
    expect(siblingOrder("leafA")).toEqual(["a", "b", "c"]);
    expect(siblingOrder("leafB")).toEqual(["b", "c", "a"]);
    // Re-declaring the store's own sort is not a per-view layout: the view
    // keeps painting the shared nodes instead of paying for a derived pass.
    const nodes = useGraphStore.getState().nodes;
    const sameSort = resolveViewSettings({ leafC: { sortKey: "name" } }, "leafC", GLOBAL);
    const out = resolveViewNodes(
      nodes,
      useGraphStore.getState().edges,
      { sortKey: "name" },
      sameSort,
      { ...globals(), sortKey: "name", sortDir: "asc", shynessScale: 1 },
      layoutOptions(sameSort),
    );
    expect(out.find((n) => n.id === "a")).toBe(nodes.find((n) => n.id === "a"));
  });

  test("changing one view's layout options drops only that view's positions", () => {
    useGraphStore.setState({
      nodes: [makeNode("root", "folder"), makeNode("a", "file", 1000)],
      edges: [makeEdge("root", "a")],
      viewSettings: {
        leafA: { positions: { root: { x: 10, y: 10 } } },
        leafB: { positions: { root: { x: 20, y: 20 } } },
      },
    });

    useGraphStore.getState().updateViewSettings("leafB", { shynessScale: 2 });
    useGraphStore.getState().organize("leafB");

    const s = useGraphStore.getState();
    expect(s.viewSettings.leafA?.positions).toEqual({ root: { x: 10, y: 10 } });
    expect(s.viewSettings.leafB?.positions).toBeUndefined();
    expect(s.viewSettings.leafB?.shynessScale).toBe(2);
  });
});

describe("organizeAll", () => {
  test("re-flows every view that holds manual positions, not just the active one", () => {
    useGraphStore.setState({
      nodes: [makeNode("root", "folder"), makeNode("dir0", "folder")],
      edges: [makeEdge("root", "dir0")],
      activeLeafId: "leafA",
      viewSettings: {
        leafA: { positions: { root: { x: 10, y: 10 } } },
        leafB: { direction: "LR", positions: { root: { x: 20, y: 20 } } },
      },
    });

    (useGraphStore.getState() as unknown as { organizeAll: () => void }).organizeAll();

    const s = useGraphStore.getState();
    expect(s.viewSettings.leafA?.positions).toBeUndefined();
    expect(s.viewSettings.leafB?.positions).toBeUndefined();
    // The shared layout was re-flowed, so the leafB canvas re-derives LR from it.
    expect(posOf(resolve("leafB"), "root")).toEqual(posOf(resolveDerived("leafB"), "root"));
  });
});

