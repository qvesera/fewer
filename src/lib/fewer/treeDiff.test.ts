import { describe, expect, test } from "bun:test";
import type { TreeEntry } from "./types";
import { COMPARE_STATES, diffTrees, type CompareState } from "./treeDiff";

// The 8-state compare model (T-290): every path in either tree gets exactly one
// state, and `added` / `removed` keep the path-set semantics the watch digest
// already reads.

const file = (name: string, size?: number): TreeEntry => ({ name, type: "file", size });
const folder = (name: string, children: TreeEntry[] = []): TreeEntry => ({
  name,
  type: "folder",
  children,
});

/** A pair of trees that exercises all 8 states in one compare. */
const prevTree = folder("root", [
  file("keep.txt", 10),
  file("edit.txt", 10),
  file("unknowns.txt"),
  file("gone.txt", 5),
  folder("goneDir"),
  file("becameDir", 3),
  folder("becameFile"),
  folder("folderBoth", [file("childA.txt", 1)]),
]);

const nextTree = folder("root", [
  file("keep.txt", 10),
  file("edit.txt", 12),
  file("unknowns.txt"),
  file("fresh.txt", 7),
  folder("freshDir"),
  folder("becameDir"),
  file("becameFile", 4),
  folder("folderBoth", [file("childA.txt", 1), file("childB.txt", 2)]),
]);

describe("diffTrees: 8-state compare model", () => {
  const diff = diffTrees(prevTree, nextTree);

  test("the state union has exactly 8 distinct states", () => {
    expect(COMPARE_STATES).toHaveLength(8);
    expect(new Set(COMPARE_STATES).size).toBe(8);
  });

  test("every path in either tree maps to one state, and all 8 states occur", () => {
    const expected: Array<[string, CompareState]> = [
      ["root", "same"],
      ["root/keep.txt", "same"],
      ["root/edit.txt", "modified"],
      // No size on either side: a change cannot be proven, so it stays same.
      ["root/unknowns.txt", "same"],
      ["root/gone.txt", "removed-file"],
      ["root/goneDir", "removed-folder"],
      ["root/becameDir", "file-to-folder"],
      ["root/becameFile", "folder-to-file"],
      // A folder on both sides is same here: its children carry the states.
      ["root/folderBoth", "same"],
      ["root/folderBoth/childA.txt", "same"],
      ["root/folderBoth/childB.txt", "added-file"],
      ["root/fresh.txt", "added-file"],
      ["root/freshDir", "added-folder"],
    ];
    expect(diff.states.size).toBe(expected.length);
    for (const [path, state] of expected) {
      expect(diff.states.get(path)).toBe(state as CompareState);
    }
    // All 8 states are reachable: no state is defined but never produced.
    const seen = new Set(diff.states.values());
    expect([...COMPARE_STATES].every((s) => seen.has(s))).toBe(true);
  });

  test("added and removed keep path-set semantics, sorted", () => {
    expect(diff.added).toEqual([
      "root/folderBoth/childB.txt",
      "root/fresh.txt",
      "root/freshDir",
    ]);
    expect(diff.removed).toEqual(["root/gone.txt", "root/goneDir"]);
    // A type change is not an add plus a remove: the path exists on both sides.
    expect(diff.added).not.toContain("root/becameDir");
    expect(diff.removed).not.toContain("root/becameDir");
    expect(diff.added).not.toContain("root/becameFile");
    expect(diff.removed).not.toContain("root/becameFile");
  });

  test("modified lists only the files whose reported sizes differ", () => {
    expect(diff.modified).toEqual(["root/edit.txt"]);
  });

  test("a null baseline makes every path added, by kind", () => {
    const first = diffTrees(null, nextTree);
    expect(first.removed).toEqual([]);
    expect(first.modified).toEqual([]);
    expect(first.added).toContain("root/freshDir");
    expect(first.states.get("root/freshDir")).toBe("added-folder");
    expect(first.states.get("root/fresh.txt")).toBe("added-file");
    expect(first.states.get("root")).toBe("added-folder");
    // added is sorted and holds every path of the single tree
    expect(first.added).toHaveLength(first.states.size);
    expect([...first.added].sort((a, b) => a.localeCompare(b))).toEqual(first.added);
  });

  test("identical trees are all same with no changes", () => {
    const same = diffTrees(prevTree, prevTree);
    expect(same.added).toEqual([]);
    expect(same.removed).toEqual([]);
    expect(same.modified).toEqual([]);
    expect(same.states.size).toBe(10);
    expect([...same.states.values()].every((s) => s === "same")).toBe(true);
  });

  test("a size on one side only is not a modification", () => {
    const a = diffTrees(folder("r", [file("x", 10)]), folder("r", [file("x")]));
    const b = diffTrees(folder("r", [file("x")]), folder("r", [file("x", 10)]));
    expect(a.states.get("r/x")).toBe("same");
    expect(b.states.get("r/x")).toBe("same");
  });
});

// T-424: the compare also reads the reported last-modified date, and pairs
// what looks like one file renamed.
const stamped = (name: string, size: number, mtime: number): TreeEntry => ({
  name,
  type: "file",
  size,
  mtime,
});

describe("diffTrees: mtime and the rename heuristic (T-424)", () => {
  test("a date change with the same size is a modification", () => {
    const diff = diffTrees(
      folder("r", [stamped("a.exr", 10, 1000)]),
      folder("r", [stamped("a.exr", 10, 2000)]),
    );
    expect(diff.states.get("r/a.exr")).toBe("modified");
    expect(diff.modified).toEqual(["r/a.exr"]);
  });

  test("a size change with the same date is still a modification", () => {
    const diff = diffTrees(
      folder("r", [stamped("a.exr", 10, 1000)]),
      folder("r", [stamped("a.exr", 12, 1000)]),
    );
    expect(diff.modified).toEqual(["r/a.exr"]);
  });

  test("a date on one side only proves nothing (old baselines carry no mtime)", () => {
    const diff = diffTrees(
      folder("r", [file("a.exr", 10)]),
      folder("r", [stamped("a.exr", 10, 2000)]),
    );
    expect(diff.states.get("r/a.exr")).toBe("same");
    expect(diff.modified).toEqual([]);
  });

  test("identical size and date across a new name pairs as a rename", () => {
    const diff = diffTrees(
      folder("r", [stamped("old.exr", 10, 1000)]),
      folder("r", [stamped("new.exr", 10, 1000)]),
    );
    expect(diff.renamed).toEqual([{ from: "r/old.exr", to: "r/new.exr" }]);
    // A pairing, not a state: both paths keep their own state and list entry.
    expect(diff.states.get("r/old.exr")).toBe("removed-file");
    expect(diff.states.get("r/new.exr")).toBe("added-file");
    expect(diff.removed).toEqual(["r/old.exr"]);
    expect(diff.added).toEqual(["r/new.exr"]);
    expect(diff.modified).toEqual([]);
  });

  test("a move to another folder under the same name is not a rename", () => {
    const diff = diffTrees(
      folder("r", [folder("a", [stamped("x.exr", 10, 1000)])]),
      folder("r", [folder("b", [stamped("x.exr", 10, 1000)])]),
    );
    expect(diff.renamed).toEqual([]);
  });

  test("an ambiguous signature claims no rename", () => {
    const diff = diffTrees(
      folder("r", [stamped("a.exr", 10, 1000), stamped("b.exr", 10, 1000)]),
      folder("r", [stamped("c.exr", 10, 1000)]),
    );
    expect(diff.renamed).toEqual([]);
  });

  test("no date means no rename, however well the sizes match", () => {
    const diff = diffTrees(
      folder("r", [file("old.exr", 10)]),
      folder("r", [file("new.exr", 10)]),
    );
    expect(diff.renamed).toEqual([]);
  });

  test("sizes differ, dates match: no rename, the paths stay add and remove", () => {
    const diff = diffTrees(
      folder("r", [stamped("old.exr", 10, 1000)]),
      folder("r", [stamped("new.exr", 11, 1000)]),
    );
    expect(diff.renamed).toEqual([]);
  });
});