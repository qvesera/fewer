import { describe, expect, test } from "bun:test";
import {
  computeEffectiveHidden,
  emptyHideLayers,
  mergeViewSettings,
  needsLayoutDerivation,
  parseViewSettings,
  applyViewPositions,
  deriveViewLayout,
  offsetForNewCard,
  stampSelection,
  resolveViewNodes,
  resolveUnpinnedOverlaps,
  resolveViewSettings,
  storePositionFromView,
  withCollapsedPillGeometry,
  type ResolvedViewSettings,
  type ViewSettings,
} from "./viewState";
import { COLLAPSED_PILL_HEIGHT, type FewerEdge, type FewerNode } from "./types";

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

describe("computeEffectiveHidden", () => {
  test("no layers → global hidden ids unchanged", () => {
    expect(computeEffectiveHidden(["a", "b"], undefined, [])).toEqual(["a", "b"]);
  });

  test("layers union individual hides, subtree hides, and global ids", () => {
    const layers = emptyHideLayers();
    layers.individual = ["a"];
    layers.subtrees = { f1: ["c", "d"], f2: ["e"] };
    expect(computeEffectiveHidden(["b"], layers, []).sort()).toEqual(["a", "b", "c", "d", "e"]);
  });

  test("bulk files layer hides all files except exempt ones", () => {
    const layers = emptyHideLayers();
    layers.filesBulkActive = true;
    layers.filesBulkExempt = ["keep-me"];
    expect(computeEffectiveHidden([], layers, ["f1", "f2", "keep-me"])).toEqual(["f1", "f2"]);
  });
});

describe("resolveViewSettings: override resolution", () => {
  test("leaf override wins; global fills the rest", () => {
    const leaf: ViewSettings = { edgeStyle: "angled", edgeWidth: 4, minimapHidden: true };
    const r = resolveViewSettings({ leaf1: leaf }, "leaf1", GLOBAL);
    expect(r.edgeStyle).toBe("angled");
    expect(r.edgeWidth).toBe(4);
    expect(r.minimapHidden).toBe(true);
    // untouched fields fall back to global
    expect(r.direction).toBe("TB");
    expect(r.edgeAnimated).toBe(false);
    expect(r.edgeStrokeStyle).toBe("solid");
  });

  test("unknown leaf id → pure global resolution", () => {
    const r = resolveViewSettings({}, "missing", GLOBAL);
    expect(r).toEqual({ ...GLOBAL, hiddenIds: [], collapsedFolderIds: [] });
  });

  test("showFiles false when the leaf's bulk layer is active", () => {
    const leaf: ViewSettings = { hideLayers: { individual: [], subtrees: {}, filesBulkActive: true, filesBulkExempt: [] } };
    expect(resolveViewSettings({ l: leaf }, "l", GLOBAL).showFiles).toBe(false);
    expect(resolveViewSettings({}, "l", GLOBAL).showFiles).toBe(true);
  });

  test("collapsed folders pass through to the leaf list", () => {
    const leaf: ViewSettings = { collapsedFolderIds: ["f1", "f2"] };
    expect(resolveViewSettings({ l: leaf }, "l", GLOBAL).collapsedFolderIds).toEqual(["f1", "f2"]);
  });
});

describe("parseViewSettings: sanitize + v1→v2 migration", () => {
  test("non-object input yields an empty map", () => {
    expect(parseViewSettings(null)).toEqual({});
    expect(parseViewSettings("nope")).toEqual({});
    expect(parseViewSettings({ leaf: 42 })).toEqual({});
  });

  test("keeps only well-typed fields, drops garbage", () => {
    const out = parseViewSettings({
      leaf: {
        edgeStyle: "angled",
        edgeWidth: "not-a-number",
        minimapHidden: true,
        direction: 7,
        extra: "ignored",
      },
    });
    expect(out.leaf).toEqual({ edgeStyle: "angled", minimapHidden: true });
  });

  test("every typed field survives when well-typed and is dropped when not", () => {
    // The recognised fields live in one table (SIMPLE_FIELD_TYPES); this pins
    // each row's type guard so adding an option cannot silently skip it.
    const good = {
      showFiles: true,
      minimapHidden: true,
      edgeStyle: "angled",
      edgeAnimated: true,
      edgeAnimatedSelectedOnly: true,
      edgeStrokeStyle: "dashed",
      edgeWidth: 2,
      direction: "LR",
    } as const;
    const bad = {
      showFiles: "yes",
      minimapHidden: 1,
      edgeStyle: 7,
      edgeAnimated: "true",
      edgeAnimatedSelectedOnly: null,
      edgeStrokeStyle: false,
      edgeWidth: "2",
      direction: [],
    };
    // showFiles is the v1 spelling: kept as-is, and also migrated into a layer.
    expect(parseViewSettings({ leaf: good }).leaf).toEqual({
      ...good,
      hideLayers: { individual: [], subtrees: {}, filesBulkActive: false, filesBulkExempt: [] },
    });
    expect(parseViewSettings({ leaf: bad })).toEqual({});
  });

  test("sanitizeHideLayers drops non-string members and bogus subtrees", () => {
    const out = parseViewSettings({
      leaf: {
        hideLayers: {
          individual: ["a", 5, null, "b"],
          subtrees: { f: ["c", {}, "d"], bad: "nope" },
          filesBulkActive: "yes",
          filesBulkExempt: ["e", 1],
        },
      },
    });
    const hl = out.leaf!.hideLayers!;
    expect(hl.individual).toEqual(["a", "b"]);
    expect(hl.subtrees).toEqual({ f: ["c", "d"] });
    expect(hl.filesBulkActive).toBe(false);
    expect(hl.filesBulkExempt).toEqual(["e"]);
  });

  test("v1 compat: legacy showFiles boolean becomes a filesBulkActive layer", () => {
    const out = parseViewSettings({ leaf: { showFiles: false } });
    expect(out.leaf!.hideLayers).toEqual({
      individual: [],
      subtrees: {},
      filesBulkActive: true,
      filesBulkExempt: [],
    });
  });

  test("v1 compat: legacy hiddenIds array becomes the individual layer", () => {
    const out = parseViewSettings({ leaf: { hiddenIds: ["x", "y"] } });
    expect(out.leaf!.hideLayers).toEqual({
      individual: ["x", "y"],
      subtrees: {},
      filesBulkActive: false,
      filesBulkExempt: [],
    });
  });

  test("v1 compat: legacy showFiles wins over legacy hiddenIds", () => {
    const out = parseViewSettings({ leaf: { showFiles: false, hiddenIds: ["x", "y"] } });
    expect(out.leaf!.hideLayers).toEqual({
      individual: [],
      subtrees: {},
      filesBulkActive: true,
      filesBulkExempt: [],
    });
  });

  test("an explicit v2 layer beats both legacy fields", () => {
    const out = parseViewSettings({
      leaf: { hideLayers: emptyHideLayers(), showFiles: false, hiddenIds: ["x"] },
    });
    expect(out.leaf!.hideLayers).toEqual(emptyHideLayers());
  });

  test("empty leaves are dropped from the map", () => {
    expect(parseViewSettings({ empty: {}, real: { minimapHidden: true } })).toEqual({
      real: { minimapHidden: true },
    });
  });

  test("per-view sort order + spacing survive a reload (T-353)", () => {
    const out = parseViewSettings({ leaf: { sortKey: "size", sortDir: "desc", shynessScale: 2.5 } });
    expect(out.leaf).toEqual({ sortKey: "size", sortDir: "desc", shynessScale: 2.5 });
    // Same type guards as the rest: a wrong type is dropped, not coerced.
    expect(parseViewSettings({ leaf: { sortKey: 7, sortDir: true, shynessScale: "2" } })).toEqual({});
  });
});

describe("mergeViewSettings: v1/v2 → v3 migration", () => {
  test("converts showFiles booleans into filesBulkActive layers", () => {
    const out = mergeViewSettings({ l1: true, l2: false }, undefined, undefined);
    expect(out.l1!.hideLayers!.filesBulkActive).toBe(false);
    expect(out.l2!.hideLayers!.filesBulkActive).toBe(true);
  });

  test("flips filesBulkActive on an existing hideLayers without touching individual", () => {
    const existing: ViewSettings = {
      hideLayers: { individual: ["a"], subtrees: {}, filesBulkActive: false, filesBulkExempt: [] },
    };
    const out = mergeViewSettings({ l1: false }, undefined, { l1: existing });
    const hl = out.l1!.hideLayers!;
    expect(hl.filesBulkActive).toBe(true);
    expect(hl.individual).toEqual(["a"]);
  });

  test("applies minimap-hidden ids on top", () => {
    const out = mergeViewSettings(undefined, new Set(["l1", "l3"]), undefined);
    expect(out.l1!.minimapHidden).toBe(true);
    expect(out.l3!.minimapHidden).toBe(true);
  });
});

describe("resolveViewNodes", () => {
  const global = {
    direction: "TB" as const,
    hiddenIds: [] as string[],
    fileIds: [] as string[],
  };
  const node = (id: string, x: number, y: number): FewerNode =>
    ({
      id,
      position: { x, y },
      data: { label: id, path: `/${id}`, type: "folder" },
    }) as unknown as FewerNode;
  const resolved = (
    extra: Partial<ResolvedViewSettings> = {},
  ): ResolvedViewSettings => ({ ...GLOBAL, ...extra });
  const chain = (ids: string[]): FewerEdge[] =>
    ids.slice(1).map((id, i) => ({
      id: `e${i}`,
      source: ids[i],
      target: id,
    })) as FewerEdge[];
  const samePosition = (out: FewerNode[]) => out[1]!.position;

  test("no overrides → shared positions pass through untouched", () => {
    const nodes = [node("a", 1, 2)];
    expect(resolveViewNodes(nodes, [], undefined, resolved(), global)).toBe(nodes);
  });

  test("per-view card positions win over the shared ones", () => {
    const nodes = [node("a", 0, 0), node("b", 10, 10)];
    // Clear of a, so the overlap pass has nothing to say about this case.
    const positions = { b: { x: 5000, y: 5000 } };
    const out = resolveViewNodes(nodes, [], { positions }, resolved({ positions }), global);
    expect(out.find((n) => n.id === "b")!.position).toEqual({ x: 5000, y: 5000 });
    // A card the view has no position for keeps the shared one, and its identity.
    expect(out[0]).toBe(nodes[0]);
  });

  test("a direction override re-derives instead of reusing shared positions", () => {
    const nodes = [node("a", 5, 5), node("b", 5, 5)];
    const out = resolveViewNodes(
      nodes,
      chain(["a", "b"]),
      { direction: "LR" },
      resolved({ direction: "LR" }),
      global,
    );
    expect(samePosition(out)).not.toEqual({ x: 5, y: 5 });
  });

  test("a collapsed folder alone forces a derived layout too", () => {
    const nodes = [node("a", 5, 5), node("b", 5, 5)];
    const out = resolveViewNodes(
      nodes,
      chain(["a", "b"]),
      { collapsedFolderIds: ["a"] },
      resolved({ collapsedFolderIds: ["a"] }),
      global,
    );
    expect(samePosition(out)).not.toEqual({ x: 5, y: 5 });
  });

  test("derived layouts honour the global Crown Shyness intensity", () => {
    const nodes = [node("a", 0, 0), node("b", 0, 0), node("c", 0, 0)];
    const edges = [
      { id: "e0", source: "a", target: "b" },
      { id: "e1", source: "a", target: "c" },
    ] as FewerEdge[];
    const view = { direction: "LR" } as ViewSettings;
    // Siblings in an LR layout separate along Y.
    const span = (out: FewerNode[]) => {
      const ys = out.map((n) => n.position.y);
      return Math.max(...ys) - Math.min(...ys);
    };
    const tight = resolveViewNodes(nodes, edges, view, resolved({ direction: "LR" }), global, {
      shynessScale: 0,
    });
    const loose = resolveViewNodes(nodes, edges, view, resolved({ direction: "LR" }), global, {
      shynessScale: 3,
    });
    expect(span(loose)).toBeGreaterThan(span(tight));
  });
});

// The canvas memoise deriveViewLayout and applyViewPositions apart because a drag
// rewrites the leaf's `positions` every frame. These pin both halves of that
// contract: the composition is unchanged, and the derived layout is a function of
// everything EXCEPT the positions.
describe("deriveViewLayout / applyViewPositions split", () => {
  const global = { direction: "TB" as const, hiddenIds: [] as string[], fileIds: [] as string[] };
  const node = (id: string, x: number, y: number): FewerNode =>
    ({ id, position: { x, y }, data: { label: id, path: `/${id}`, type: "folder" } }) as unknown as FewerNode;
  const chain = (ids: string[]): FewerEdge[] =>
    ids.slice(1).map((id, i) => ({ id: `e${i}`, source: ids[i], target: id })) as FewerEdge[];
  const resolved = (extra: Partial<ResolvedViewSettings> = {}): ResolvedViewSettings =>
    ({ ...GLOBAL, ...extra });

  const cases: { name: string; raw?: ViewSettings; resolvedExtra?: Partial<ResolvedViewSettings> }[] = [
    { name: "no overrides" },
    { name: "direction override", raw: { direction: "LR" }, resolvedExtra: { direction: "LR" } },
    { name: "collapsed folder", raw: { collapsedFolderIds: ["a"] }, resolvedExtra: { collapsedFolderIds: ["a"] } },
    { name: "hide layers", raw: { hideLayers: { ...emptyHideLayers(), individual: ["a"] } }, resolvedExtra: { hiddenIds: ["a"] } },
    { name: "positions only", raw: { positions: { b: { x: 7, y: 8 } } }, resolvedExtra: { positions: { b: { x: 7, y: 8 } } } },
    { name: "direction + positions", raw: { direction: "LR", positions: { b: { x: 7, y: 8 } } }, resolvedExtra: { direction: "LR", positions: { b: { x: 7, y: 8 } } } },
  ];

  for (const { name, raw, resolvedExtra } of cases) {
    test(`the composition matches resolveViewNodes (${name})`, () => {
      const nodes = [node("a", 0, 0), node("b", 10, 10), node("c", 20, 20)];
      const edges = chain(["a", "b", "c"]);
      const r = resolved(resolvedExtra);
      const split = resolveUnpinnedOverlaps(
        applyViewPositions(
          deriveViewLayout(nodes, edges, raw, r, global)?.nodes ?? nodes,
          r.positions,
        ),
        r.positions,
      );
      expect(split).toEqual(resolveViewNodes(nodes, edges, raw, r, global));
    });
  }

  test("the derived layout ignores the per-view positions", () => {
    const nodes = [node("a", 0, 0), node("b", 0, 0)];
    const edges = chain(["a", "b"]);
    const raw = { collapsedFolderIds: ["a"], positions: { b: { x: 7, y: 8 } } };
    const withPos = deriveViewLayout(nodes, edges, raw, resolved({ positions: raw.positions }), global)!;
    const withoutPos = deriveViewLayout(
      nodes, edges, { collapsedFolderIds: ["a"] }, resolved({ collapsedFolderIds: ["a"] }), global,
    )!;
    expect(withPos).toEqual(withoutPos);
  });

  test("applyViewPositions is a no-op by identity when there are no overrides", () => {
    const nodes = [node("a", 1, 2)];
    expect(applyViewPositions(nodes, undefined)).toBe(nodes);
  });

  test("applyViewPositions only clones the cards it overrides", () => {
    const nodes = [node("a", 1, 2), node("b", 3, 4)];
    const out = applyViewPositions(nodes, { b: { x: 9, y: 9 } });
    expect(out[0]).toBe(nodes[0]);
    expect(out[1]!.position).toEqual({ x: 9, y: 9 });
  });

  test("applyViewPositions is identity-stable when every override already matches (#281)", () => {
    // A drag rewrites this map every frame; returning a fresh array for a
    // position that did not move handed React Flow a new node array to re-adopt,
    // and it answered with its own reports (the store → canvas round trip).
    const nodes = [node("a", 1, 2), node("b", 3, 4)];
    const positions = { a: { x: 1, y: 2 }, b: { x: 9, y: 9 } };
    const applied = applyViewPositions(nodes, positions);
    expect(applyViewPositions(applied, positions)).toBe(applied);
  });

  test("offsetForNewCard anchors the translation to the card the new one is next to", () => {
    const store = new Map([
      ["root", { x: 0, y: 0 }],
      ["dir0", { x: 600, y: 0 }],
    ]);
    // A rigidly shifted view: whichever id the anchor is, the offset is the same.
    const moved = { root: { x: 40, y: 10 }, dir0: { x: 640, y: 10 } };
    expect(offsetForNewCard(moved, store, "root")).toEqual({ x: 40, y: 10 });
    expect(offsetForNewCard(moved, store, "dir0")).toEqual({ x: 40, y: 10 });
    // Anchored to a card only this map has (a per-view drift): that card wins.
    expect(offsetForNewCard({ ...moved, dir0: { x: 900, y: 0 } }, store, "dir0")).toEqual({ x: 300, y: 0 });
  });

  test("offsetForNewCard falls back to the mean offset for a root card", () => {
    const store = new Map([
      ["root", { x: 0, y: 0 }],
      ["dir0", { x: 600, y: 0 }],
    ]);
    expect(offsetForNewCard({ root: { x: 40, y: 10 }, dir0: { x: 700, y: 30 } }, store, null)).toEqual({ x: 70, y: 20 });
  });

  test("storePositionFromView is the inverse of the pane's offset", () => {
    const store = new Map([
      ["root", { x: 0, y: 0 }],
      ["dir0", { x: 600, y: 0 }],
    ]);
    // Pane cards sit 100 right and 50 down of the store: a cursor at 500,500 is
    // a store point at 400,450, and the pane paints the card back at 500,500.
    const shifted = { root: { x: 100, y: 50 }, dir0: { x: 700, y: 50 } };
    expect(storePositionFromView({ x: 500, y: 500 }, shifted, store)).toEqual({ x: 400, y: 450 });
    // No map: the pane paints the store layout, so the point already is one.
    expect(storePositionFromView({ x: 500, y: 500 }, undefined, store)).toEqual({ x: 500, y: 500 });
  });

  test("resolveUnpinnedOverlaps leaves an unpinned card alone when nothing is in its way", () => {
    const nodes = [node("a", 0, 0), node("b", 5000, 5000)];
    const positions = { a: { x: 0, y: 0 } };
    // b is unpinned but clear: identity, and the pinned card is untouched.
    expect(resolveUnpinnedOverlaps(nodes, positions)).toBe(nodes);
    // No map at all: the layout already guarantees the spacing.
    expect(resolveUnpinnedOverlaps(nodes, undefined)).toBe(nodes);
  });

  test("resolveUnpinnedOverlaps moves only the card that would overlap a pinned one", () => {
    // b was placed by the view's layout exactly where a was dragged to.
    const nodes = [node("a", 0, 0), node("b", 0, 0)];
    const positions = { a: { x: 0, y: 0 } };
    const out = resolveUnpinnedOverlaps(nodes, positions);
    const a = out.find((n) => n.id === "a")!;
    const b = out.find((n) => n.id === "b")!;
    // Where the user put a stays put, whatever the layout thinks.
    expect(a.position).toEqual({ x: 0, y: 0 });
    expect(b.position).not.toEqual({ x: 0, y: 0 });
    expect(a).toBe(nodes[0]);
  });

  test("offsetForNewCard returns null when no view entry is possible", () => {
    const store = new Map([["root", { x: 0, y: 0 }]]);
    expect(offsetForNewCard(undefined, store, "root")).toBeNull();
    // The map holds only ids this graph no longer has (a stale snapshot).
    expect(offsetForNewCard({ gone: { x: 5, y: 5 } }, store, null)).toBeNull();
  });
});

describe("stampSelection", () => {
  const node = (id: string, selected?: boolean): FewerNode =>
    ({ id, position: { x: 0, y: 0 }, data: { label: id, path: `/${id}`, type: "folder" }, ...(selected === undefined ? {} : { selected }) }) as unknown as FewerNode;

  test("marks the selected cards and clears the rest", () => {
    const out = stampSelection([node("a"), node("b"), node("c")], new Set(["b"]));
    // Absent and `false` are the same to React Flow, and an untouched card is
    // left byte-identical rather than given an explicit `selected: false`.
    expect(out.map((n) => !!n.selected)).toEqual([false, true, false]);
    expect(out[1].selected).toBe(true);
  });

  test("only the cards whose flag flips are cloned", () => {
    // This is the property that keeps a click cheap: React Flow skips the
    // untouched nodes, and nothing downstream has to re-derive.
    const nodes = [node("a"), node("b", true), node("c")];
    const out = stampSelection(nodes, new Set(["b"]));
    expect(out[0]).toBe(nodes[0]);
    expect(out[1]).toBe(nodes[1]);
    expect(out[2]).toBe(nodes[2]);
  });

  test("clearing a selection clones only the cards that were selected", () => {
    const nodes = [node("a", true), node("b"), node("c", true)];
    const out = stampSelection(nodes, new Set());
    expect(out.map((n) => !!n.selected)).toEqual([false, false, false]);
    expect(out[0]).not.toBe(nodes[0]);
    expect(out[1]).toBe(nodes[1]);
    expect(out[2]).not.toBe(nodes[2]);
  });

  test("a stale flag cannot survive a rebuild: the stamp is the source", () => {
    // The bug this replaces: a node rebuilt for another reason (hide, cut/paste,
    // undo) kept a stale `selected: true` and resurrected the selection. The
    // canvas re-stamps from the canonical list on every rebuild, so a flag that
    // disagrees with the ids is always corrected.
    const stale = [node("a", true), node("b", false)];
    const out = stampSelection(stale, new Set());
    expect(out.map((n) => n.selected)).toEqual([false, false]);
  });

  test("an id that isn't in the array is ignored", () => {
    const nodes = [node("a")];
    expect(stampSelection(nodes, new Set(["nope"]))[0]).toBe(nodes[0]);
  });

  test("a clear reaches RF as an explicit false when the canvas restamps (#285)", () => {
    // The canvas path: the store's nodes carry NO flag, and RF holds whatever
    // the previous stamp pushed. Comparing only against the bare store node made
    // a clear a no-op: the node came back without a flag, RF kept its internal
    // `selected: true`, and it re-reported a selection the store no longer
    // listed (store → canvas → RF → store, #285).
    const storeNodes = [node("a"), node("b"), node("c")]; // no flags at all
    const prevStamped = stampSelection(storeNodes, new Set(["b"]));
    expect(prevStamped.map((n) => !!n.selected)).toEqual([false, true, false]);

    const cleared = stampSelection(storeNodes, new Set(), prevStamped);
    expect(cleared.map((n) => !!n.selected)).toEqual([false, false, false]);
    // The one RF painted selected must now carry an EXPLICIT false…
    expect(cleared[1].selected).toBe(false);
    // …and nothing else churns.
    expect(cleared[0]).toBe(storeNodes[0]);
    expect(cleared[2]).toBe(storeNodes[2]);

    // Restamping with the same ids changes nothing again (identity-stable).
    const again = stampSelection(storeNodes, new Set(), cleared);
    expect(again[0]).toBe(storeNodes[0]);
    expect(again[1]).toBe(storeNodes[1]);
    expect(again[2]).toBe(storeNodes[2]);
  });

  test("selecting after a clear still clones only the flipped cards (#285)", () => {
    const storeNodes = [node("a"), node("b")];
    const stamped = stampSelection(storeNodes, new Set(), undefined);
    expect(stamped[0]).toBe(storeNodes[0]);

    const selected = stampSelection(storeNodes, new Set(["a"]), stamped);
    expect(selected[0].selected).toBe(true);
    expect(selected[1]).toBe(storeNodes[1]);
  });
});

describe("needsLayoutDerivation", () => {
  const global = {
    direction: "TB" as const,
    hiddenIds: [] as string[],
    sortKey: "name" as const,
    sortDir: "asc" as const,
    shynessScale: 1,
  };
  const files = ["f1", "f2"];

  test("no view settings → shared layout", () => {
    expect(needsLayoutDerivation(undefined, global, files)).toBe(false);
    expect(needsLayoutDerivation({}, global, files)).toBe(false);
  });

  test("per-view card positions alone are not a derivation", () => {
    expect(needsLayoutDerivation({ positions: { n1: { x: 1, y: 2 } } }, global, files)).toBe(false);
  });

  test("a direction that differs from the global one derives", () => {
    expect(needsLayoutDerivation({ direction: "LR" }, global, files)).toBe(true);
    // Explicitly re-declaring the global direction is not a divergence.
    expect(needsLayoutDerivation({ direction: "TB" }, global, files)).toBe(false);
  });

  test("collapsed folders derive", () => {
    expect(needsLayoutDerivation({ collapsedFolderIds: ["a"] }, global, files)).toBe(true);
    expect(needsLayoutDerivation({ collapsedFolderIds: [] }, global, files)).toBe(false);
  });

  test("a per-view sort or spacing derives, re-declaring the global does not (T-353)", () => {
    expect(needsLayoutDerivation({ sortKey: "size" }, global, files)).toBe(true);
    expect(needsLayoutDerivation({ sortKey: "name" }, global, files)).toBe(false);
    expect(needsLayoutDerivation({ sortDir: "desc" }, global, files)).toBe(true);
    expect(needsLayoutDerivation({ sortDir: "asc" }, global, files)).toBe(false);
    expect(needsLayoutDerivation({ shynessScale: 2 }, global, files)).toBe(true);
    expect(needsLayoutDerivation({ shynessScale: 1 }, global, files)).toBe(false);
  });

  test("hide layers only derive when they actually change the visible set", () => {
    expect(needsLayoutDerivation({ hideLayers: emptyHideLayers() }, global, files)).toBe(false);
    expect(needsLayoutDerivation({ hideLayers: { ...emptyHideLayers(), individual: ["a"] } }, global, files)).toBe(true);
    expect(needsLayoutDerivation({ hideLayers: { ...emptyHideLayers(), filesBulkActive: true } }, global, files)).toBe(true);
    expect(needsLayoutDerivation({ hideLayers: { ...emptyHideLayers(), subtrees: { a: [] } } }, global, files)).toBe(false);
  });

  test("hiding an id that is globally hidden already does not derive", () => {
    const withGlobal: { direction: "TB"; hiddenIds: string[] } = { direction: "TB", hiddenIds: ["a"] };
    expect(needsLayoutDerivation({ hideLayers: { ...emptyHideLayers(), individual: ["a"] } }, withGlobal, files)).toBe(false);
  });
});

describe("withCollapsedPillGeometry", () => {
  const node = (id: string, type: "folder" | "file", height: number): FewerNode =>
    ({
      id,
      position: { x: 0, y: 0 },
      data: { label: id, path: `/${id}`, type },
      style: { width: 200, height },
    }) as unknown as FewerNode;

  test("leaf collapses nothing → same array identity", () => {
    const nodes = [node("a", "folder", 240)];
    expect(withCollapsedPillGeometry(nodes, [])).toBe(nodes);
  });

  test("only the collapsed folder takes the pill height; shared nodes stay untouched", () => {
    const nodes = [node("a", "folder", 240), node("b", "folder", 240), node("c", "file", 58)];
    const out = withCollapsedPillGeometry(nodes, ["a"]);
    expect(out[0]!.style?.height).toBe(COLLAPSED_PILL_HEIGHT);
    // A sibling folder in the SAME leaf keeps its expanded height…
    expect(out[1]).toBe(nodes[1]);
    expect(out[2]).toBe(nodes[2]);
    // …and the shared node the leaf copied from is never mutated.
    expect(nodes[0]!.style?.height).toBe(240);
  });

  test("a file id in the collapsed list is ignored", () => {
    const nodes = [node("c", "file", 58)];
    expect(withCollapsedPillGeometry(nodes, ["c"])[0]).toBe(nodes[0]);
  });

  test("a collapsed folder keeps the shared node's measured height", () => {
    // React Flow re-reports the collapsed card's size forever if the array we
    // hand it disagrees with the DOM: the canvas swallows that no-op batch
    // (applyDimensionChanges) instead of pinning the pill into the shared node.
    const measured = { ...node("a", "folder", 240), measured: { width: 240, height: 240 } } as FewerNode;
    const out = withCollapsedPillGeometry([measured], ["a"]);
    expect(out[0]!.style?.height).toBe(COLLAPSED_PILL_HEIGHT);
    expect(out[0]!.measured?.height).toBe(240);
  });

describe("per-view collapsed groups (T-164)", () => {
  const GROUPS = [{ id: "g-1", title: "G", note: "", memberIds: ["a", "b"] }];

  test("a leaf's collapsed group members join its effective hidden set", () => {
    const vs = { "leaf-1": { collapsedGroupIds: ["g-1"] } };
    expect(resolveViewSettings(vs, "leaf-1", GLOBAL, [], [], GROUPS).hiddenIds).toEqual(["a", "b"]);
    // Another view is untouched: collapse is per-leaf.
    expect(resolveViewSettings(vs, "leaf-2", GLOBAL, [], [], GROUPS).hiddenIds).toEqual([]);
    // A leaf with no collapse keeps the historical identity: no merge, no copy.
    expect(resolveViewSettings(vs, "leaf-3", GLOBAL, ["x"], [], GROUPS).hiddenIds).toEqual(["x"]);
  });

  test("parseViewSettings round-trips collapsedGroupIds and drops garbage", () => {
    const parsed = parseViewSettings({
      "leaf-1": { collapsedGroupIds: ["g-1", 42, null] },
      "leaf-2": { collapsedGroupIds: "nope" },
    });
    expect(parsed["leaf-1"]?.collapsedGroupIds).toEqual(["g-1"]);
    expect(parsed["leaf-2"]).toBeUndefined();
  });
});
});
