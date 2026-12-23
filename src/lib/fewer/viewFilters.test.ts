import { describe, expect, test } from "bun:test";
import { replaceFilterLayers, type GlobalFilterState } from "./viewFilters";
import type { FewerEdge, FewerNode } from "./types";

/**
 * Per-view filter replacement (T-355). The case that made this necessary: a pane
 * switching its category filter must UN-hide what the global filter hid, which a
 * union (the store's old model) can never do.
 */

const node = (id: string, type: "folder" | "file", extra: Record<string, unknown> = {}, depth = 1): FewerNode =>
  ({
    id,
    type,
    position: { x: 0, y: 0 },
    data: { label: id, path: `/${id}`, type, depth, ...extra },
  }) as unknown as FewerNode;
const edge = (source: string, target: string): FewerEdge =>
  ({ id: `e-${source}-${target}`, source, target }) as unknown as FewerEdge;

const nodes = [
  node("root", "folder"),
  node("img", "file", { category: "image" }),
  node("code", "file", { category: "code" }),
  node("deep", "file", { category: "code" }, 4),
  node("tagged", "file", { category: "code", tagIds: ["t1"] }),
];
const edges = [edge("root", "img"), edge("root", "code"), edge("root", "deep"), edge("root", "tagged")];

const GLOBAL: GlobalFilterState = {
  hiddenIds: [],
  independentlyHiddenIds: [],
  autoHiddenIds: [],
  searchHiddenIds: [],
  categoryFilter: [],
  tagFilter: [],
  maxDisplayDepth: 0,
};

describe("replaceFilterLayers", () => {
  test("a view that overrides nothing keeps the global set, by identity signal (null)", () => {
    expect(replaceFilterLayers(nodes, edges, GLOBAL, {})).toBeNull();
  });

  test("a category override replaces the global category layer instead of adding to it", () => {
    // Global: only images are kept, so the store hid the three code files.
    const global: GlobalFilterState = {
      ...GLOBAL,
      categoryFilter: ["image"],
      hiddenIds: ["code", "deep", "tagged"],
    };
    const out = replaceFilterLayers(nodes, edges, global, { categoryFilter: ["code"] })!;
    // The images come back (the replaced layer no longer owns them) and only the
    // non-code file is hidden: exactly what a union could never do.
    expect(out.sort()).toEqual(["img"]);
  });

  test("a node another layer still owns stays hidden", () => {
    const global: GlobalFilterState = {
      ...GLOBAL,
      categoryFilter: ["image"],
      independentlyHiddenIds: ["code"],
      hiddenIds: ["code", "deep", "tagged"],
    };
    const out = replaceFilterLayers(nodes, edges, global, { categoryFilter: ["code"] })!;
    // `code` is manually hidden as well, so replacing the category layer keeps it.
    expect(out.sort()).toEqual(["code", "img"]);
  });

  test("a layer the view does not override survives untouched", () => {
    const global: GlobalFilterState = {
      ...GLOBAL,
      categoryFilter: ["image"],
      tagFilter: ["t1"],
      // Union of both layers: the three code files (category) plus the three
      // files without the tag (tag). `tagged` is in both, `img` only in the tag.
      hiddenIds: ["code", "deep", "tagged", "img"],
    };
    const out = replaceFilterLayers(nodes, edges, global, { categoryFilter: ["code"] })!;
    // The tag layer still hides code/deep in this view, the replaced category
    // layer no longer hides `tagged`, and the view's own filter hides `img`.
    expect(out.sort()).toEqual(["code", "deep", "img"]);
  });

  test("a depth override replaces the global depth layer", () => {
    const global: GlobalFilterState = {
      ...GLOBAL,
      maxDisplayDepth: 2,
      hiddenIds: ["deep"], // depth 4 > 2
    };
    // Show everything in this view.
    expect(replaceFilterLayers(nodes, edges, global, { maxDisplayDepth: 0 })).toEqual([]);
    // And a stricter depth hides the same node the global did.
    expect(replaceFilterLayers(nodes, edges, global, { maxDisplayDepth: 1 })).toContain("deep");
  });
});
