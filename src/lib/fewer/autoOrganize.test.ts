import { describe, expect, test } from "bun:test";
import type { FewerEdge, FewerNode, Tag } from "./types";
import { autoOrganizeToast, planAutoOrganize } from "./autoOrganize";

const node = (
  id: string,
  type: "folder" | "file",
  data: Partial<FewerNode["data"]> = {},
): FewerNode =>
  ({
    id,
    type,
    position: { x: 0, y: 0 },
    data: { label: id, path: `/${id}`, type, size: 0, depth: 1, ...data },
  }) as unknown as FewerNode;

const edge = (source: string, target: string): FewerEdge =>
  ({ id: `e-${source}-${target}`, source, target }) as unknown as FewerEdge;

const code = (id: string, extra: Partial<FewerNode["data"]> = {}) =>
  node(id, "file", { label: id, extension: "ts", category: "code", ...extra });
const image = (id: string, extra: Partial<FewerNode["data"]> = {}) =>
  node(id, "file", { label: id, extension: "png", category: "image", ...extra });

const TAGS: Tag[] = [
  { id: "t1", label: "Work", color: "#f87171" },
  { id: "t2", label: "Art", color: "#60a5fa" },
];

describe("planAutoOrganize by type", () => {
  test("groups leaf cards by category, in the rail's order, and skips folders", () => {
    const nodes = [node("src", "folder"), code("a"), code("b"), image("c"), node("sub", "folder")];
    const plan = planAutoOrganize(nodes, [], [], { by: "type" });
    expect(plan.folders.map((f) => [f.key, f.label, f.parentId])).toEqual([
      ["code", "Code", null],
      ["image", "Images", null],
    ]);
    expect(plan.moves).toEqual([
      { nodeId: "a", key: "code" },
      { nodeId: "b", key: "code" },
      { nodeId: "c", key: "image" },
    ]);
    expect(plan.unscoped).toBe(0);
    expect(plan.foldersSkipped).toBe(2);
  });

  test("puts the folder inside the parent its cards share, and under the root when they do not", () => {
    const shared = [node("src", "folder"), code("a", { path: "/src/a" }), code("b", { path: "/src/b" })];
    const sharedPlan = planAutoOrganize(shared, [edge("src", "a"), edge("src", "b")], [], { by: "type" });
    expect(sharedPlan.folders[0].parentId).toBe("src");

    const mixed = [node("src", "folder"), node("other", "folder"), code("a", { path: "/src/a" }), code("b", { path: "/other/b" })];
    const mixedPlan = planAutoOrganize(
      mixed,
      [edge("src", "a"), edge("other", "b")],
      [],
      { by: "type" },
    );
    expect(mixedPlan.folders[0].parentId).toBeNull();
  });

  test("reuses an existing folder with the group's name and leaves cards already in it", () => {
    const nodes = [
      node("code", "folder", { label: "Code" }),
      code("a", { path: "/Code/a" }),
      code("b"),
    ];
    const plan = planAutoOrganize(nodes, [edge("code", "a")], [], { by: "type" });
    expect(plan.folders).toEqual([{ key: "code", label: "Code", parentId: null, existingId: "code" }]);
    // a already sits in Code; only b moves.
    expect(plan.moves).toEqual([{ nodeId: "b", key: "code" }]);
  });

  test("a second run is a no-op once every card sits in its group's folder", () => {
    const nodes = [node("code", "folder", { label: "Code" }), code("a", { path: "/Code/a" })];
    const plan = planAutoOrganize(nodes, [edge("code", "a")], [], { by: "type" });
    expect(plan.folders).toEqual([]);
    expect(plan.moves).toEqual([]);
  });

  test("matches an existing folder's name case-insensitively, so no near-duplicate is made", () => {
    const nodes = [
      node("code", "folder", { label: "code" }),
      code("a", { path: "/code/a" }),
      code("b"),
    ];
    const plan = planAutoOrganize(nodes, [edge("code", "a")], [], { by: "type" });
    expect(plan.folders).toEqual([{ key: "code", label: "Code", parentId: null, existingId: "code" }]);
    expect(plan.moves).toEqual([{ nodeId: "b", key: "code" }]);
  });

  test("a sibling with the folder's name forces a numbered folder instead of a collision", () => {
    const nodes = [node("src", "folder"), code("a", { path: "/src/a", label: "Code", extension: "" })];
    // `a`'s full name is "Code": a folder "Code" beside it would clash.
    const plan = planAutoOrganize(nodes, [edge("src", "a")], [], { by: "type" });
    expect(plan.folders[0]).toMatchObject({ label: "Code (2)", parentId: "src" });
  });

  test("falls back to the extension when a card carries no category", () => {
    const nodes = [node("a", "file", { label: "a", extension: "png" }), node("b", "file", { label: "b" })];
    const plan = planAutoOrganize(nodes, [], [], { by: "type" });
    expect(plan.folders.map((f) => f.label)).toEqual(["Images"]);
    expect(plan.moves).toEqual([{ nodeId: "a", key: "image" }]);
    // An extensionless card with no category has nothing to group by.
    expect(plan.unscoped).toBe(1);
  });
});

describe("planAutoOrganize by tag", () => {
  test("groups by tag label; a card with several tags goes under its alphabetically first", () => {
    const nodes = [
      node("a", "file", { tagIds: ["t1"] }),
      node("b", "file", { tagIds: ["t2"] }),
      node("c", "file", { tagIds: ["t1", "t2"] }),
      node("d", "file"),
    ];
    const plan = planAutoOrganize(nodes, [], TAGS, { by: "tag" });
    // Art before Work; c belongs to both and lands under Art.
    expect(plan.folders.map((f) => [f.key, f.label])).toEqual([
      ["t2", "Art"],
      ["t1", "Work"],
    ]);
    expect(plan.moves).toEqual([
      { nodeId: "b", key: "t2" },
      { nodeId: "c", key: "t2" },
      { nodeId: "a", key: "t1" },
    ]);
    expect(plan.unscoped).toBe(1);
    expect(plan.foldersSkipped).toBe(0);
  });

  test("ignores tag ids that are not in the registry (shared graphs carry ids without tags)", () => {
    const nodes = [node("a", "file", { tagIds: ["gone"] })];
    const plan = planAutoOrganize(nodes, [], TAGS, { by: "tag" });
    expect(plan.folders).toEqual([]);
    expect(plan.moves).toEqual([]);
    expect(plan.unscoped).toBe(1);
  });

  test("a selected scope groups only the selected cards", () => {
    const nodes = [
      node("a", "file", { tagIds: ["t1"] }),
      node("b", "file", { tagIds: ["t1"] }),
      node("folder", "folder", { tagIds: ["t1"] }),
    ];
    const plan = planAutoOrganize(nodes, [], TAGS, { by: "tag", selectedIds: ["a", "folder"] });
    expect(plan.moves).toEqual([{ nodeId: "a", key: "t1" }]);
    expect(plan.folders).toEqual([{ key: "t1", label: "Work", parentId: null }]);
    expect(plan.foldersSkipped).toBe(1);
  });
});

describe("autoOrganizeToast", () => {
  test("reports what moved and what was left alone", () => {
    expect(autoOrganizeToast({ ok: true, moved: 4, folders: 2, unscoped: 0 }, "type")).toEqual({
      title: "Organized by type",
      description: "4 cards moved into 2 folders: Ctrl+Z undoes it",
    });
    expect(autoOrganizeToast({ ok: true, moved: 1, folders: 1, unscoped: 3 }, "tag")).toEqual({
      title: "Organized by tag",
      description: "1 card moved into 1 folder, 3 without a tag left alone: Ctrl+Z undoes it",
    });
  });

  test("says why nothing happened when the plan is empty", () => {
    expect(autoOrganizeToast({ ok: false, moved: 0, folders: 0, unscoped: 2 }, "tag")).toEqual({
      title: "Nothing to organize",
      description: "2 cards have no tag to group by.",
    });
    expect(autoOrganizeToast({ ok: false, moved: 0, folders: 0, unscoped: 0 }, "type")).toEqual({
      title: "Nothing to organize",
      description: "Those cards are already organized.",
    });
  });
});
