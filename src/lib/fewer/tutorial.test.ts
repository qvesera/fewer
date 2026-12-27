import { test, expect } from "bun:test";
import { CONTEXTUAL_TIPS, getBeginnerChecklist, getTutorialGroups } from "./tutorial";

const ids = (isTouch: boolean) => getBeginnerChecklist(isTouch).map((i) => i.id);

test("keyboard-shortcut step is only shown with a keyboard", () => {
  expect(ids(false)).toContain("shortcuts");
  expect(ids(true)).not.toContain("shortcuts");
});

test("touch devices keep the remaining core steps", () => {
  expect(ids(true)).toEqual([
    "load-sample",
    "explore-nodes",
    "right-click",
    "search",
    "export",
  ]);
});

test("groups: basics, shape, keep, in that order, with stable ids", () => {
  const groups = getTutorialGroups(false);
  expect(groups.map((g) => g.id)).toEqual(["basics", "shape", "keep"]);
  expect(groups[0].items.map((i) => i.id)).toEqual(ids(false));
  expect(groups[1].items.map((i) => i.id)).toContain("command-palette");
  expect(groups[2].items.map((i) => i.id)).toContain("share-link");
  // Every item carries its own group id.
  for (const group of groups) {
    for (const item of group.items) expect(item.group).toBe(group.id);
  }
});

test("optional groups drop desktop-only goals on touch", () => {
  const touchIds = getTutorialGroups(true).flatMap((g) => g.items.map((i) => i.id));
  expect(touchIds).not.toContain("keyboard-nav");
  expect(touchIds).not.toContain("shortcuts");
});

test("pro goals are present and marked", () => {
  const items = getTutorialGroups(false).flatMap((g) => g.items);
  expect(
    items
      .filter((i) => i.tier === "pro")
      .map((i) => i.id)
      .sort(),
  ).toEqual(["panes", "rules", "tags", "watch"]);
});

test("when predicates read the state they claim to read", () => {
  const items = getTutorialGroups(false).flatMap((g) => g.items);
  const byId = new Map(items.map((i) => [i.id, i]));
  const base = { tutorialBaseline: { dataSource: "sample", direction: "LR" } };

  expect(byId.get("import-source")!.when!({ ...base, dataSource: "sample" })).toBe(false);
  expect(byId.get("import-source")!.when!({ ...base, dataSource: "directory" })).toBe(true);
  // No baseline captured: never pre-tick.
  expect(byId.get("import-source")!.when!({ dataSource: "directory" })).toBe(false);

  expect(byId.get("layout-organize")!.when!({ ...base, direction: "LR" })).toBe(false);
  expect(byId.get("layout-organize")!.when!({ ...base, direction: "TB" })).toBe(true);

  expect(byId.get("command-palette")!.when!({ commandPaletteOpen: true })).toBe(true);
  expect(byId.get("groups")!.when!({ groups: [{}] })).toBe(true);
  expect(byId.get("hide-show")!.when!({ independentlyHiddenIds: ["a"] })).toBe(true);
  expect(byId.get("tags")!.when!({ nodes: [{ data: { tagIds: ["t1"] } }] })).toBe(true);
  expect(byId.get("tags")!.when!({ nodes: [{ data: { tagIds: [] } }] })).toBe(false);
  expect(byId.get("export-script")!.when!({ exportSettings: { format: "changes" } })).toBe(true);
  expect(byId.get("export-script")!.when!({ exportSettings: { format: "svg" } })).toBe(false);

  expect(byId.get("edit-card")!.when!({ renamingId: null, past: [] })).toBe(false);
  expect(byId.get("edit-card")!.when!({ renamingId: "x", past: [] })).toBe(true);
  expect(byId.get("edit-card")!.when!({ renamingId: null, past: [{}] })).toBe(true);

  expect(byId.get("save-account")!.when!({ currentDirectory: { id: "d" } })).toBe(true);
  expect(byId.get("save-account")!.when!({ currentDirectory: null })).toBe(false);
  expect(byId.get("theme")!.when!({ themeMode: "custom" })).toBe(true);
  expect(byId.get("theme")!.when!({ themeMode: "dark" })).toBe(false);
  expect(byId.get("rules")!.when!({ ruleSets: [{}] })).toBe(true);
});

test("contextual tips have unique ids and trip on their own trigger", () => {
  const tipIds = CONTEXTUAL_TIPS.map((t) => t.id);
  expect(new Set(tipIds).size).toBe(tipIds.length);

  const multi = CONTEXTUAL_TIPS.find((t) => t.id === "multi-select")!;
  expect(multi.when({ selectedNodeIds: ["a", "b"] })).toBe(true);
  expect(multi.when({ selectedNodeIds: ["a"] })).toBe(false);
  expect(multi.when({})).toBe(false);

  const guestShare = CONTEXTUAL_TIPS.find((t) => t.id === "share-link-guest")!;
  expect(guestShare.when({ shareOpen: true, tier: "guest" })).toBe(true);
  expect(guestShare.when({ shareOpen: true, tier: "free" })).toBe(false);
});