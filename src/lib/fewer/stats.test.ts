import { test, expect } from "bun:test";
import { computeStats, formatBytes } from "./stats";
import type { FewerNode } from "./types";

function makeNode(id: string, data: Partial<FewerNode["data"]>): FewerNode {
  return { id, position: { x: 0, y: 0 }, data: { label: id, path: id, type: "file", ...data } } as FewerNode;
}

test("formatBytes keeps the sidebar's 0 B and shares the app scale past TB", () => {
  // The sidebar prints a grand total, so "nothing" is a number, not a blank.
  expect(formatBytes(0)).toBe("0 B");
  expect(formatBytes(1048576)).toBe("1.0 MB");
  expect(formatBytes(2 * 1024 ** 3)).toBe("2.0 GB");
  expect(formatBytes(2 * 1024 ** 4)).toBe("2.0 TB");
  // The old table stopped at TB: a PB total indexed `undefined`.
  expect(formatBytes(2 * 1024 ** 5)).toBe("2.0 PB");
});

test("computeStats counts symlink nodes separately from files/folders", () => {
  const stats = computeStats(
    [
      makeNode("root", { type: "folder" }),
      makeNode("v012", { type: "folder" }),
      makeNode("latest", { type: "folder", symlink: { target: "v012", insideTree: true } }),
      makeNode("readme.md", { type: "file", size: 5 }),
      makeNode("alias.md", { type: "file", size: 5, symlink: { target: "readme.md", insideTree: true } }),
    ],
    [],
  );
  expect(stats.totalFolders).toBe(3); // links to dirs count as folders
  expect(stats.totalFiles).toBe(2);  // links to files count as files
  expect(stats.totalSymlinks).toBe(2);
});

test("computeStats reports bytes per category and skips excluded ids", () => {
  const nodes = [
    makeNode("root", { type: "folder" }),
    makeNode("a.ts", { category: "code", size: 800 }),
    makeNode("b.png", { category: "image", size: 150 }),
    makeNode("c.ts", { category: "code", size: 50 }),
  ];
  const all = computeStats(nodes, []);
  expect(all.bytesByCategory.code).toBe(850);
  expect(all.bytesByCategory.image).toBe(150);

  // `exclude` is what a filtered pane hides: the same call answers "what is
  // shown right now" (T-411).
  const visible = computeStats(nodes, [], new Set(["b.png"]));
  expect(visible.totalFiles).toBe(2);
  expect(visible.totalSize).toBe(850);
  expect(visible.byCategory.image).toBe(0);
  expect(visible.bytesByCategory.image).toBe(0);
  expect(visible.totalFolders).toBe(1);
});