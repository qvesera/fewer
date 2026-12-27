import { describe, it, expect } from "bun:test";
import {
  DEFAULT_SIDEBAR_ORDER,
  isMorePanel,
  moveSection,
  moveSectionInGroup,
  normalizeSidebarOrder,
  partitionSidebarOrder,
  insertIndexForY,
  type SectionRect,
  type AreaEditor,
} from "./sidebarOrder";

describe("sidebarOrder", () => {
  describe("normalizeSidebarOrder", () => {
    it("returns default for undefined input", () => {
      expect(normalizeSidebarOrder(undefined)).toEqual(DEFAULT_SIDEBAR_ORDER);
    });

    it("returns default for non-array input", () => {
      expect(normalizeSidebarOrder("bad")).toEqual(DEFAULT_SIDEBAR_ORDER);
    });

    it("drops unknown ids", () => {
      const result = normalizeSidebarOrder(["file", "nope", "layout"]);
      // Every missing id lands after its default predecessor, so the result
      // comes back in full default order with the unknown id gone.
      expect(result).toEqual(DEFAULT_SIDEBAR_ORDER);
      expect(result).not.toContain("nope");
    });

    it("collapses duplicates", () => {
      const result = normalizeSidebarOrder(["file", "file", "layout"]);
      expect(result.filter((id) => id === "file")).toHaveLength(1);
    });

    it("keeps the user's relative order and adds the missing ids", () => {
      const result = normalizeSidebarOrder(["hidden", "tags"]);
      // User placed hidden before tags, that order is preserved.
      expect(result.indexOf("hidden")).toBeLessThan(result.indexOf("tags"));
      // Missing ids all appear.
      expect(result).toContain("file");
      expect(result).toContain("layout");
      expect(result.length).toBe(DEFAULT_SIDEBAR_ORDER.length);
    });

    it("places a newly introduced section next to its default neighbour (gallery after directories, rules after tags)", () => {
      const legacy: AreaEditor[] = [
        "file",
        "directories",
        "layout",
        "tags",
        "analytics",
        "hidden",
        "deleted",
      ];
      expect(normalizeSidebarOrder(legacy)).toEqual([
        "file",
        "directories",
        "gallery",
        "layout",
        "tags",
        "rules",
        "analytics",
        "hidden",
        "deleted",
      ]);
    });

    it("drops retired editors from a saved order (edges, usage)", () => {
      const saved = ["file", "layout", "edges", "tags", "analytics", "usage", "hidden"];
      const result = normalizeSidebarOrder(saved);
      expect(result).toEqual(DEFAULT_SIDEBAR_ORDER);
      expect(result).not.toContain("edges");
      expect(result).not.toContain("usage");
    });

    it("includes the gallery section in the default order", () => {
      expect(DEFAULT_SIDEBAR_ORDER).toContain("gallery");
      expect(DEFAULT_SIDEBAR_ORDER.indexOf("gallery")).toBe(DEFAULT_SIDEBAR_ORDER.indexOf("directories") + 1);
    });
  });

  describe("moveSection", () => {
    const order = ["file", "layout", "tags", "hidden"] as AreaEditor[];

    it("moves item to a new index", () => {
      const result = moveSection([...order], "layout", 3);
      expect(result).toEqual(["file", "tags", "hidden", "layout"]);
    });

    it("returns same reference if index unchanged", () => {
      // When fromIndex === toIndex, moveSection returns the original array
      const result2 = moveSection(order, "layout", 1);
      expect(result2).toBe(order);
    });

    it("clamps negative index to 0", () => {
      const result = moveSection(order, "file", -5);
      expect(result[0]).toBe("file");
    });

    it("downward move using filtered index", () => {
      // [file,layout,tags,hidden] → drag layout → rawIndex 2 among others [file,tags,hidden] → [file,tags,layout,hidden]
      const order = ["file", "layout", "tags", "hidden"] as AreaEditor[];
      const result = moveSection(order, "layout", 2);
      expect(result).toEqual(["file", "tags", "layout", "hidden"]);
    });

    it("returns original if id not found", () => {
      const result = moveSection(order, "nope" as AreaEditor, 0);
      expect(result).toEqual([...order]);
    });
  });

  describe("insertIndexForY", () => {
    const rects: SectionRect[] = [
      { id: "file", top: 0, bottom: 100 },
      { id: "layout", top: 100, bottom: 200 },
      { id: "edges", top: 200, bottom: 300 },
    ];

    it("returns 0 when above first midpoint", () => {
      expect(insertIndexForY(rects, 40)).toBe(0);
    });

    it("returns insertion index between sections", () => {
      expect(insertIndexForY(rects, 140)).toBe(1); // below layout midpoint (150? no: rect[1] mid=150, y=140 < 150 → return 1)
    });

    it("returns rects.length when below last midpoint", () => {
      expect(insertIndexForY(rects, 280)).toBe(3);
    });
  });
});

describe("sidebar groups (T-407)", () => {
  it("keeps the Pro tools in More panels and the essentials primary", () => {
    for (const id of ["tags", "rules", "analytics"] as AreaEditor[]) {
      expect(isMorePanel(id)).toBe(true);
    }
    for (const id of ["file", "directories", "gallery", "layout", "hidden", "deleted"] as AreaEditor[]) {
      expect(isMorePanel(id)).toBe(false);
    }
  });

  it("partitions the order and keeps the user's order inside each group", () => {
    const order: AreaEditor[] = ["rules", "file", "analytics", "layout", "tags"];
    expect(partitionSidebarOrder(order)).toEqual({
      primary: ["file", "layout"],
      more: ["rules", "analytics", "tags"],
    });
  });

  it("moves inside a group without disturbing the other group's slots", () => {
    const order: AreaEditor[] = ["file", "analytics", "layout", "tags", "rules", "gallery"];
    const moved = moveSectionInGroup(order, "rules", 0);
    expect(moved).toEqual(["file", "rules", "layout", "analytics", "tags", "gallery"]);
  });

  it("keeps primary reorder inside primary slots", () => {
    const order: AreaEditor[] = ["file", "analytics", "layout", "tags", "gallery"];
    const moved = moveSectionInGroup(order, "gallery", 0);
    expect(moved).toEqual(["gallery", "analytics", "file", "tags", "layout"]);
  });

  it("returns the same array for an unknown id or unchanged index", () => {
    const order: AreaEditor[] = ["file", "analytics"];
    expect(moveSectionInGroup(order, "rules", 0)).toBe(order);
    expect(moveSectionInGroup(order, "file", 0)).toBe(order);
  });
});
