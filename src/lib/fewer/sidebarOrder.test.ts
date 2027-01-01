import { describe, it, expect } from "bun:test";
import {
  DEFAULT_SIDEBAR_ORDER,
  moveSection,
  normalizeSidebarOrder,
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

    it("inserts a missing section next to its default neighbour (rules after tags)", () => {
      const legacy: AreaEditor[] = [
        "file",
        "directories",
        "layout",
        "tags",
        "analytics",
        "hidden",
      ];
      expect(normalizeSidebarOrder(legacy)).toEqual([
        "file",
        "directories",
        "layout",
        "tags",
        "rules",
        "analytics",
        "hidden",
      ]);
    });

    it("drops retired editors from a saved order (edges, usage, gallery, deleted)", () => {
      const saved = ["file", "layout", "edges", "gallery", "tags", "analytics", "usage", "deleted", "hidden"];
      const result = normalizeSidebarOrder(saved);
      expect([...result].sort()).toEqual([...DEFAULT_SIDEBAR_ORDER].sort());
      for (const gone of ["edges", "usage", "gallery", "deleted"]) {
        expect(result).not.toContain(gone);
      }
    });

    it("the default order is the flat seven sections, no More panels members left", () => {
      expect(DEFAULT_SIDEBAR_ORDER).toEqual([
        "file",
        "layout",
        "directories",
        "analytics",
        "tags",
        "rules",
        "hidden",
      ]);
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
      { id: "tags", top: 200, bottom: 300 },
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
