import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { groupBatchActions } from "./menuSections";
import { buildBatchActions } from "./batchActions";
import { useGraphStore } from "@/store/graphStore";

const ids = ["a", "b", "c"];
const build = () => groupBatchActions({ toast: () => {}, selectedIds: ids });

/**
 * Guest (the default) has no `nodeGroups`; `free` does: flip it back after.
 * The store's graph is cleared too: `buildBatchActions` offers the organize
 * actions when the selection holds a file card, and another suite's leaked
 * nodes with ids a/b/c must not leak into this file's fixture selection.
 */
function withTier<Tier extends string>(tier: Tier, run: () => void): void {
  const before = useGraphStore.getState().tier;
  useGraphStore.setState({ tier } as never);
  try {
    run();
  } finally {
    useGraphStore.setState({ tier: before } as never);
  }
}

beforeEach(() => {
  useGraphStore.setState({ nodes: [], edges: [], tags: [], selectedNodeIds: [] } as never);
});

afterEach(() => useGraphStore.setState({ tier: "guest" } as never));

describe("groupBatchActions", () => {
  test("partitions every batch action exactly once: no junk drawer, no loss", () => {
    withTier("pro", () => {
      const g = build();
      const all = buildBatchActions({ toast: () => {}, selectedIds: ids });
      const grouped = [...g.edit, ...g.structure, ...g.visibility];
      if (g.delete) grouped.push(g.delete);

      expect(grouped.length).toBe(all.length);
      expect(new Set(grouped.map((a) => a.id))).toEqual(new Set(all.map((a) => a.id)));
    });
  });

  test("edit comes first, with Rename leading it (the primary action)", () => {
    expect(build().edit.map((a) => a.id)).toEqual(["rename", "copy", "cut", "duplicate"]);
  });

  test("structure reads Move to Folder → Unparent → Group N Items", () => {
    withTier("pro", () => {
      expect(build().structure.map((a) => a.id)).toEqual([
        "move-to-folder",
        "unparent",
        "group",
      ]);
    });
  });

  test("organize into folders lands in the structure cluster when the selection has a file card", () => {
    withTier("pro", () => {
      const fileIds = ["f1"];
      useGraphStore.setState({
        nodes: [
          {
            id: "f1",
            type: "file",
            position: { x: 0, y: 0 },
            data: { label: "f1", path: "f1.png", type: "file", extension: "png", category: "image" },
          },
        ] as never,
        edges: [],
        viewSettings: {},
      });
      try {
        const g = groupBatchActions({ toast: () => {}, selectedIds: fileIds });
        expect(g.structure.map((a) => a.id)).toEqual([
          "move-to-folder",
          "organize-by-tag",
          "organize-by-type",
          "unparent",
          "group",
        ]);
      } finally {
        useGraphStore.setState({ nodes: [], edges: [] } as never);
      }
    });
  });

  test("visibility pairs Hide with Show instead of splitting them", () => {
    expect(build().visibility.map((a) => a.id)).toEqual([
      "hide",
      "show",
      "collapse",
      "expand",
    ]);
  });

  test("a guest tier simply has no group action: the cluster still aligns", () => {
    expect(build().structure.map((a) => a.id)).toEqual(["move-to-folder", "unparent"]);
  });

  test("delete is the danger action, kept out of the clusters for the renderer", () => {
    const g = build();
    expect(g.delete?.danger).toBe(true);
    expect(g.delete?.id).toBe("delete");
    for (const cluster of [g.edit, g.structure, g.visibility]) {
      expect(cluster.some((a) => a.danger)).toBe(false);
    }
  });

  test("selection helpers stay in their own submenu list", () => {
    expect(build().select.map((a) => a.id)).toEqual([
      "select-descendants",
      "select-same-extension",
      "select-same-category",
    ]);
  });
});
