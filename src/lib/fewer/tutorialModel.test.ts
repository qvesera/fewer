import { describe, test, expect } from "bun:test";
import {
  cardPlacement,
  clampBox,
  isStepComplete,
  nextStepId,
  pickSuggestion,
  pickTip,
  resolveStartStep,
  shouldAutoDismiss,
  splitTutorialProgress,
} from "./tutorialModel";
import type { TutorialChecklistItem } from "./tutorial";

const state: Record<string, unknown> = {
  selectedNodeIds: ["n1"],
  dataSource: "sample",
  hiddenIds: ["h1"],
};

const withWatch = {
  id: "select",
  group: "basics" as const,
  icon: null as any,
  label: "Select",
  description: "Click a node",
  watchState: { key: "selectedNodeIds", value: null as null },
};

const withValue = {
  id: "imported",
  group: "basics" as const,
  icon: null as any,
  label: "Import",
  description: "Import a directory",
  watchState: { key: "dataSource", value: "directory" as string },
};

const noWatch = {
  id: "manual",
  group: "basics" as const,
  icon: null as any,
  label: "Manual",
  description: "Do it manually",
};

const withWhen = {
  id: "groups",
  group: "shape" as const,
  icon: null as any,
  label: "Group",
  description: "Make a group",
  when: (s: Record<string, unknown>) => Array.isArray(s.groups) && s.groups.length > 0,
};

describe("isStepComplete", () => {
  test("already in done list", () => {
    expect(isStepComplete(state, withWatch, ["select"])).toBe(true);
  });
  test("no watchState → false", () => {
    expect(isStepComplete(state, noWatch, [])).toBe(false);
  });
  test("watchState null + selectedNodeIds has entries → true", () => {
    expect(isStepComplete(state, withWatch, [])).toBe(true);
  });
  test("watchState null + selectedNodeIds empty → false", () => {
    expect(isStepComplete({ selectedNodeIds: [] }, withWatch, [])).toBe(false);
  });
  test("watchState with value: exact match → true", () => {
    expect(isStepComplete({ dataSource: "directory" }, withValue, [])).toBe(true);
  });
  test("watchState with value: mismatch → false", () => {
    expect(isStepComplete(state, withValue, [])).toBe(false);
  });
  test("when predicate decides, and wins over watchState", () => {
    expect(isStepComplete({ groups: [{ id: "g" }] }, withWhen, [])).toBe(true);
    expect(isStepComplete({ groups: [] }, withWhen, [])).toBe(false);
    expect(isStepComplete({}, withWhen, ["groups"])).toBe(true);
  });
});

describe("shouldAutoDismiss", () => {
  test("dismissed + no restart → true", () => {
    expect(shouldAutoDismiss(true, 0)).toBe(true);
  });
  test("dismissed + restart → false", () => {
    expect(shouldAutoDismiss(true, 1)).toBe(false);
  });
  test("not dismissed → false", () => {
    expect(shouldAutoDismiss(false, 0)).toBe(false);
  });
});

describe("nextStepId / resolveStartStep", () => {
  const items = [withWatch, withValue, noWatch] as TutorialChecklistItem[];
  test("returns the next step id, null at the end", () => {
    expect(nextStepId(items, "select")).toBe("imported");
    expect(nextStepId(items, "imported")).toBe("manual");
    expect(nextStepId(items, "manual")).toBeNull();
    expect(nextStepId(items, "unknown")).toBeNull();
  });
  test("resume at the stored step when it still exists", () => {
    expect(resolveStartStep(items, "imported", [])).toBe("imported");
  });
  test("falls back to the first unfinished step", () => {
    expect(resolveStartStep(items, null, ["select"])).toBe("imported");
    expect(resolveStartStep(items, "stale-id", ["select"])).toBe("imported");
  });
  test("falls back to the first step when everything is done", () => {
    expect(resolveStartStep(items, null, ["select", "imported", "manual"])).toBe("select");
  });
});

describe("clampBox", () => {
  const viewport = { width: 1000, height: 800 };
  test("keeps a box inside the viewport", () => {
    expect(clampBox({ left: 10, top: 20, width: 100, height: 40 }, viewport)).toEqual({
      left: 10, top: 20, width: 100, height: 40,
    });
  });
  test("clamps an overflowing box", () => {
    expect(clampBox({ left: 950, top: 790, width: 200, height: 100 }, viewport)).toEqual({
      left: 950, top: 790, width: 50, height: 10,
    });
  });
  test("null for a collapsed or fully offscreen box", () => {
    expect(clampBox({ left: 10, top: 10, width: 0, height: 40 }, viewport)).toBeNull();
    expect(clampBox({ left: 1200, top: 10, width: 100, height: 40 }, viewport)).toBeNull();
    expect(clampBox({ left: -300, top: 10, width: 100, height: 40 }, viewport)).toBeNull();
  });
});

describe("pickSuggestion", () => {
  const goal = (id: string) => ({ id, group: "shape" as const, icon: null as any, label: id, description: id });
  const items = [goal("a"), goal("b"), goal("c")] as TutorialChecklistItem[];

  test("picks the first undone goal", () => {
    expect(pickSuggestion(items, [])?.id).toBe("a");
    expect(pickSuggestion(items, ["a"])?.id).toBe("b");
  });
  test("offset walks the undone list and wraps", () => {
    expect(pickSuggestion(items, [], 1)?.id).toBe("b");
    expect(pickSuggestion(items, [], 2)?.id).toBe("c");
    expect(pickSuggestion(items, [], 3)?.id).toBe("a");
    expect(pickSuggestion(items, ["b"], 1)?.id).toBe("c");
  });
  test("skips done goals when picking by offset", () => {
    expect(pickSuggestion(items, ["a", "c"], 0)?.id).toBe("b");
  });
  test("null when everything is done", () => {
    expect(pickSuggestion(items, ["a", "b", "c"])).toBeNull();
  });
});

describe("splitTutorialProgress", () => {
  test("keeps core ids in core and moves non-core ids into goals", () => {
    expect(splitTutorialProgress(["search", "groups", "export"], [])).toEqual({
      core: ["search", "export"],
      goals: ["groups"],
    });
  });
  test("merges moved ids with stored goals without duplicates", () => {
    expect(splitTutorialProgress(["load-sample", "tags", "search"], ["tags", "theme"])).toEqual({
      core: ["load-sample", "search"],
      goals: ["tags", "theme"],
    });
  });
  test("tolerates missing or malformed values", () => {
    expect(splitTutorialProgress(null, undefined)).toEqual({ core: [], goals: [] });
    expect(splitTutorialProgress(["search", 42], "nope")).toEqual({
      core: ["search"],
      goals: [],
    });
  });
});

describe("cardPlacement", () => {
  const viewport = { width: 1280, height: 800 };

  test("no target means no placement: the caller keeps the bottom card", () => {
    expect(cardPlacement(null, viewport)).toBeNull();
  });

  test("sits under the target when there is room for the card", () => {
    const placement = cardPlacement({ left: 100, top: 100, width: 120, height: 40 }, viewport);
    expect(placement).toEqual({ left: 100, top: 156, width: 400 });
  });

  test("flips above the target when the card would leave the viewport", () => {
    const placement = cardPlacement({ left: 100, top: 700, width: 120, height: 40 }, viewport);
    // 700 - 240 - 16 = 444, clamped inside the viewport.
    expect(placement?.top).toBe(444);
  });

  test("never leaves the viewport sideways, and narrows on a phone", () => {
    expect(cardPlacement({ left: 1200, top: 100, width: 40, height: 30 }, viewport)?.left).toBe(872);
    const phone = cardPlacement({ left: 0, top: 0, width: 40, height: 30 }, { width: 360, height: 640 });
    expect(phone?.width).toBe(344);
    expect(phone?.left).toBe(8);
  });

  test("a target at the very top never pushes the card off screen", () => {
    const placement = cardPlacement({ left: 0, top: 0, width: 0.5, height: 0.5 }, { width: 100, height: 100 });
    expect(placement?.top).toBe(8);
  });
});

describe("pickTip", () => {
  const tips = [
    { id: "a", title: "A", message: "a", featureSelector: null, when: (s: Record<string, unknown>) => s.a === true },
    { id: "b", title: "B", message: "b", featureSelector: null, when: (s: Record<string, unknown>) => s.b === true },
  ];
  test("returns the first tripped tip", () => {
    expect(pickTip(tips, { b: true }, [], false)?.id).toBe("b");
  });
  test("priority order wins when several are tripped", () => {
    expect(pickTip(tips, { a: true, b: true }, [], false)?.id).toBe("a");
  });
  test("skips seen tips", () => {
    expect(pickTip(tips, { a: true, b: true }, ["a"], false)?.id).toBe("b");
    expect(pickTip(tips, { a: true }, ["a"], false)).toBeNull();
  });
  test("blocked (tutorial card open) suppresses everything", () => {
    expect(pickTip(tips, { a: true }, [], true)).toBeNull();
  });
});
