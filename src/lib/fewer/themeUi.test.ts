import { describe, expect, it } from "bun:test";
import {
  EMPTY_THEME_HISTORY,
  PREVIEW_PARTS,
  THEME_HISTORY_COALESCE_MS,
  THEME_HISTORY_LIMIT,
  THEME_TABS,
  contrastAudit,
  fixAllContrast,
  levelSlotId,
  parseLevelSlotId,
  previewDim,
  previewKeep,
  pushThemeHistory,
  redoTheme,
  slotLabel,
  slotPreviewParts,
  swapGradientStops,
  themeIdentity,
  themeIdentityLabel,
  themeKey,
  undoTheme,
  type PreviewPart,
  type ThemeHistory,
} from "./themeUi";
import { DEFAULT_CUSTOM_THEME, THEME_COLOR_META, type CustomTheme } from "./types";
import { THEME_PRESETS } from "./themePresets";

const theme = (over: Partial<CustomTheme> = {}): CustomTheme => ({
  ...DEFAULT_CUSTOM_THEME,
  ...over,
});

describe("slot ids", () => {
  it("round-trips a depth slot and rejects nonsense", () => {
    expect(parseLevelSlotId(levelSlotId("folder", 2))).toEqual({ kind: "folder", slot: 2 });
    expect(parseLevelSlotId(levelSlotId("file", 4))).toEqual({ kind: "file", slot: 4 });
    expect(parseLevelSlotId(levelSlotId("file", 5))).toBeNull(); // past the overflow slot
    expect(parseLevelSlotId("level:other:1")).toBeNull();
    expect(parseLevelSlotId("background")).toBeNull();
  });

  it("names a slot for the editor header", () => {
    expect(slotLabel("folderText")).toBe("Folder Text");
    expect(slotLabel(levelSlotId("folder", 0))).toBe("Folder cards, level 0");
    expect(slotLabel(levelSlotId("file", 4))).toBe("File cards, level 4+");
  });
});

describe("THEME_TABS", () => {
  it("lists every editable slot in exactly one tab", () => {
    const keys = THEME_TABS.flatMap((t) => t.keys.map((m) => m.key));
    expect([...keys].sort()).toEqual(THEME_COLOR_META.map((m) => m.key).sort());
    expect(new Set(keys).size).toBe(keys.length);
    expect(THEME_TABS.map((t) => t.title)).toEqual(["Canvas", "Folder cards", "File cards", "Depth"]);
    expect(THEME_TABS.find((t) => t.id === "depth")?.keys).toEqual([]);
  });
});

describe("slotPreviewParts", () => {
  it("maps a flat slot to the preview pieces it paints", () => {
    expect(slotPreviewParts("background")).toEqual(["canvas"]);
    expect(slotPreviewParts("folderText")).toEqual(["folder0Title", "folder1Title"]);
    expect(slotPreviewParts("fileIcon")).toEqual(["fileIcon"]);
  });

  it("maps a depth slot to the preview card at that depth", () => {
    expect(slotPreviewParts(levelSlotId("folder", 0))).toEqual(["folder0"]);
    expect(slotPreviewParts(levelSlotId("folder", 1))).toEqual(["folder1"]);
    expect(slotPreviewParts(levelSlotId("file", 2))).toEqual(["file"]);
    // deeper than the preview goes: nothing to ring
    expect(slotPreviewParts(levelSlotId("file", 0))).toEqual([]);
  });
});

describe("themeKey and identity", () => {
  it("ignores key order and unsaved leftovers", () => {
    const a = theme();
    const b: CustomTheme = { ...a };
    expect(themeKey(a)).toBe(themeKey(b));
    expect(themeKey(theme({ folderText: { color: "#ff0000", opacity: 1 } }))).not.toBe(themeKey(a));
    // a legacy plain-string field is not part of the edited theme
    expect(themeKey({ ...a, nodeBg: "#000" })).toBe(themeKey(a));
  });

  it("names a preset, a saved theme, and the default", () => {
    const preset = THEME_PRESETS[0];
    expect(themeIdentity(preset.theme)).toEqual({ name: preset.name, kind: "preset" });
    expect(themeIdentity(theme(), [], [])).toEqual({ name: null, kind: "default" });
    const saved = { id: "s1", name: "Rainy City", theme: theme({ background: { color: "#010203", opacity: 1 } }) };
    expect(themeIdentity(saved.theme, [saved], [])).toEqual({ name: "Rainy City", kind: "saved" });
    expect(themeIdentity(saved.theme, [], [])).toEqual({ name: null, kind: "custom" });
  });

  it("treats auto and a level gradient as changes (T-410)", () => {
    expect(themeKey(theme({ cardBgByLevel: { auto: true } }))).not.toBe(themeKey(theme()));
    const solidLevel = theme({ cardBgByLevel: { folder: [null, { color: "#123456", opacity: 0.4 }] } });
    const gradientLevel = theme({
      cardBgByLevel: { folder: [null, { color: "#123456", opacity: 0.4, gradientTo: "#654321" }] },
    });
    expect(themeKey(gradientLevel)).not.toBe(themeKey(solidLevel));
  });

  it("labels the header", () => {
    expect(themeIdentityLabel({ name: "Ocean", kind: "preset" })).toBe("Ocean");
    expect(themeIdentityLabel({ name: null, kind: "default" })).toBe("Default theme");
    expect(themeIdentityLabel({ name: null, kind: "custom" })).toBe("Custom theme");
  });
});

describe("theme history", () => {
  const t0 = theme();
  const t1 = theme({ folderText: { color: "#111111", opacity: 1 } });
  const t2 = theme({ folderText: { color: "#222222", opacity: 1 } });

  it("pushes a step, coalesces a burst, and starts a new step after a pause", () => {
    const first = pushThemeHistory(EMPTY_THEME_HISTORY, t0, 1000, 0);
    expect(first.history.past).toEqual([t0]);
    expect(first.lastAt).toBe(1000);

    const during = pushThemeHistory(first.history, t1, 1000 + THEME_HISTORY_COALESCE_MS - 1, first.lastAt);
    expect(during.history.past).toEqual([t0]); // the drag is still one step
    expect(during.lastAt).toBe(1000 + THEME_HISTORY_COALESCE_MS - 1);

    const after = pushThemeHistory(during.history, t1, during.lastAt + THEME_HISTORY_COALESCE_MS + 1, during.lastAt);
    expect(after.history.past).toEqual([t0, t1]);
  });

  it("caps the stack and drops the redo branch on a new edit", () => {
    let history: ThemeHistory = { past: [], future: [t2] };
    let lastAt = 0;
    for (let i = 0; i < THEME_HISTORY_LIMIT + 5; i++) {
      const next = pushThemeHistory(
        history,
        theme({ folderText: { color: `#00000${i % 10}`, opacity: 1 } }),
        1000 * (i + 1),
        lastAt,
      );
      history = next.history;
      lastAt = next.lastAt;
    }
    expect(history.past.length).toBe(THEME_HISTORY_LIMIT);
    expect(history.future).toEqual([]);
  });

  it("undoes and redoes", () => {
    const history: ThemeHistory = { past: [t0], future: [] };
    const undone = undoTheme(history, t1);
    expect(undone?.theme).toBe(t0);
    expect(undone?.history.past).toEqual([]);
    expect(undone?.history.future).toEqual([t1]);

    const redone = redoTheme(undone!.history, t0);
    expect(redone?.theme).toBe(t1);
    expect(redone?.history.past).toEqual([t0]);
    expect(redone?.history.future).toEqual([]);
  });

  it("returns null at either end", () => {
    expect(undoTheme(EMPTY_THEME_HISTORY, t0)).toBeNull();
    expect(redoTheme(EMPTY_THEME_HISTORY, t0)).toBeNull();
  });
});

describe("contrast audit", () => {
  it("reports a failing pair with a fix", () => {
    // the shipped custom default: dark folder text on the dark folder canvas
    const findings = contrastAudit(theme());
    const folderText = findings.find((f) => f.id === "folderText");
    expect(folderText?.ratio).toBeLessThan(4.5);
    expect(folderText?.fix).toBeTruthy();
  });

  it("Fix all clears every finding that has a fix", () => {
    const fixed = fixAllContrast(theme());
    expect(fixed.fixed).toBeGreaterThan(0);
    expect(contrastAudit(fixed.theme).filter((f) => f.fix !== null)).toEqual([]);
  });

  it("sorts worst first", () => {
    const findings = contrastAudit(theme());
    const scores = findings.map((f) => f.ratio / f.target);
    expect([...scores].sort((a, b) => a - b)).toEqual(scores);
  });
});


describe("preview highlighting (keep and dim)", () => {
  const P = (...parts: PreviewPart[]) => parts;

  it("keeps the highlighted parts and every ancestor", () => {
    expect([...previewKeep(P("folder0Title"))].sort()).toEqual(["canvas", "folder0", "folder0Title"]);
    expect([...previewKeep(P("folder0RowLabel"))].sort()).toEqual([
      "canvas",
      "folder0",
      "folder0Row",
      "folder0RowLabel",
    ]);
  });

  it("dims only the top-most parts outside the keep set", () => {
    // Folder Text paints both titles: the canvas, both folder cards and the
    // titles stay lit; everything else fades, once, at the top of its subtree.
    expect(previewDim(slotPreviewParts("folderText")).sort()).toEqual([
      "edge",
      "file",
      "folder0Footer",
      "folder0Icon",
      "folder0Path",
      "folder0Row",
      "folder1Icon",
      "folder1Path",
      "handle",
      "selectRing",
    ]);
  });

  it("never dims the canvas, and never dims a part inside an already dimmed one", () => {
    for (const slot of ["folderText", "folderBg", "handle", "fileIcon", "selectRing", "background"]) {
      const parts = slotPreviewParts(slot);
      const dim = previewDim(parts);
      const keep = previewKeep(parts);
      expect(dim).not.toContain("canvas");
      expect(dim.some((id) => keep.has(id))).toBe(false);
      // the fade sits at one step: no dimmed part is an ancestor of another
      for (const outer of dim) {
        for (const inner of dim) {
          if (inner === outer) continue;
          expect(previewKeep(P(inner)).has(outer)).toBe(false);
        }
      }
    }
  });

  it("dims nothing when there is nothing to highlight", () => {
    expect(previewDim([])).toEqual([]);
    // a depth slot deeper than the preview has no parts at all
    expect(previewDim(slotPreviewParts(levelSlotId("file", 4)))).toEqual([]);
  });

  it("keeps every part in the tree, so nothing the dialog can point at is unreachable", () => {
    const all = new Set(PREVIEW_PARTS);
    for (const m of THEME_COLOR_META) {
      for (const p of slotPreviewParts(m.key)) expect(all.has(p)).toBe(true);
    }
    for (const kind of ["folder", "file"] as const) {
      for (let slot = 0; slot < 5; slot++) {
        for (const p of slotPreviewParts(levelSlotId(kind, slot))) expect(all.has(p)).toBe(true);
      }
    }
  });
});

describe("swapGradientStops", () => {
  it("exchanges the two stops and leaves opacity and angle alone", () => {
    const slot = { color: "#112233", opacity: 0.4, gradientTo: "#aabbcc", gradientAngle: 90 };
    expect(swapGradientStops(slot)).toEqual({ color: "#aabbcc", gradientTo: "#112233" });
  });

  it("does nothing for a slot with no gradient", () => {
    expect(swapGradientStops({ color: "#112233", opacity: 1 })).toEqual({});
  });
});
