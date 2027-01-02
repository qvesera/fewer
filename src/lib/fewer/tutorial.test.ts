import { test, expect } from "bun:test";
import {
  CONTEXTUAL_TIPS,
  CORE_STEP_IDS,
  getBeginnerChecklist,
  getGoalGroups,
  getTutorialGroups,
} from "./tutorial";

const ids = (isTouch: boolean) => getBeginnerChecklist(isTouch).map((i) => i.id);

test("the shortcuts goal is only offered with a keyboard", () => {
  const desktop = getGoalGroups(false, true).flatMap((g) => g.items.map((i) => i.id));
  const touch = getGoalGroups(true, true).flatMap((g) => g.items.map((i) => i.id));
  expect(desktop).toContain("shortcuts");
  expect(touch).not.toContain("shortcuts");
});

test("the core tour is four steps on every device (T-430)", () => {
  expect(ids(true)).toEqual(["load-sample", "right-click", "search", "export"]);
  expect(ids(false)).toEqual(["load-sample", "right-click", "search", "export"]);
  // The two steps that moved out are goals now, not core moves.
  const goals = getGoalGroups(false, true).flatMap((g) => g.items.map((i) => i.id));
  expect(goals).toContain("explore-nodes");
  expect(goals).toContain("shortcuts");
});

test("CORE_STEP_IDS is the wizard's list, on every device", () => {
  expect(CORE_STEP_IDS).toEqual(ids(false));
  for (const id of ids(true)) expect(CORE_STEP_IDS).toContain(id);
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

test("every group carries the blurb its goal row shows", () => {
  for (const group of getTutorialGroups(false)) {
    expect(group.blurb.trim().length).toBeGreaterThan(0);
  }
});

test("the goal browser excludes the core and drops desktop-only goals on touch", () => {
  const desktop = getGoalGroups(false, true);
  expect(desktop.map((g) => g.id)).toEqual(["shape", "keep"]);
  const desktopIds = desktop.flatMap((g) => g.items.map((i) => i.id));
  for (const id of CORE_STEP_IDS) expect(desktopIds).not.toContain(id);
  expect(desktopIds).not.toContain("keyboard-nav");

  const touchIds = getGoalGroups(true, true).flatMap((g) => g.items.map((i) => i.id));
  expect(touchIds).not.toContain("shortcuts");
});

test("Pro goals show for Pro users and are hidden from everyone else", () => {
  const all = getTutorialGroups(false).flatMap((g) => g.items);
  const proIds = all
    .filter((i) => i.tier === "pro")
    .map((i) => i.id)
    .sort();
  expect(proIds).toEqual(["panes", "rules", "tags", "watch"]);

  const proGoalIds = getGoalGroups(false, true).flatMap((g) => g.items.map((i) => i.id));
  for (const id of proIds) expect(proGoalIds).toContain(id);

  const freeGoalIds = getGoalGroups(false, false).flatMap((g) => g.items.map((i) => i.id));
  for (const id of proIds) expect(freeGoalIds).not.toContain(id);
});

test("when predicates are ever-state signals, not baseline diffs", () => {
  const items = getTutorialGroups(false).flatMap((g) => g.items);
  const byId = new Map(items.map((i) => [i.id, i]));

  // Own data imported: any dataSource other than the built-in sample.
  expect(byId.get("import-source")!.when!({ dataSource: "directory" })).toBe(true);
  expect(byId.get("import-source")!.when!({ dataSource: "sample" })).toBe(false);
  expect(byId.get("import-source")!.when!({ dataSource: null })).toBe(false);
  expect(byId.get("import-source")!.when!({ dataSource: "" })).toBe(false);

  // Action-only rows carry no tick.
  expect(byId.get("edit-card")!.when).toBeUndefined();
  expect(byId.get("layout-organize")!.when).toBeUndefined();

  expect(byId.get("command-palette")!.when!({ commandPaletteOpen: true })).toBe(true);
  expect(byId.get("groups")!.when!({ groups: [{}] })).toBe(true);
  expect(byId.get("hide-show")!.when!({ independentlyHiddenIds: ["a"] })).toBe(true);
  expect(byId.get("tags")!.when!({ nodes: [{ data: { tagIds: ["t1"] } }] })).toBe(true);
  expect(byId.get("tags")!.when!({ nodes: [{ data: { tagIds: [] } }] })).toBe(false);
  expect(byId.get("export-script")!.when!({ exportSettings: { format: "changes" } })).toBe(true);
  expect(byId.get("export-script")!.when!({ exportSettings: { format: "svg" } })).toBe(false);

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