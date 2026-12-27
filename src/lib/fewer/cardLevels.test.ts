import { describe, test, expect } from "bun:test";
import {
  CARD_LEVEL_SLOTS,
  cardBodyCss,
  cardBodyTint,
  cardFillFrom,
  cardInkVars,
  cardLevelColor,
  cardLevelGradientCss,
  cardLevelGradientVar,
  cardLevelOf,
  cardLevelSlot,
  cardLevelSlotCss,
  cardLevelVar,
  cardLevelsOf,
  deriveCardInk,
  effectiveCardLevelColor,
  hasCardLevelColors,
  levelInkFromPalette,
  levelInkOf,
} from "./cardLevels";
import { hexToRgb, lumaHex, toCssColor, toCssValue } from "./themeColors";
import { rotateHue } from "./colorSpace";
import { DEFAULT_CUSTOM_THEME } from "./types";
import type { CustomTheme, CustomThemeColor, FewerEdge } from "./types";

const edge = (source: string, target: string): FewerEdge =>
  ({ id: `e-${source}-${target}`, source, target, type: "smoothstep" }) as FewerEdge;

/** T-385: card colors by hierarchy level. */
describe("cardLevelSlot", () => {
  test("clamps to the overflow slot", () => {
    expect(cardLevelSlot(0)).toBe(0);
    expect(cardLevelSlot(3)).toBe(3);
    expect(cardLevelSlot(CARD_LEVEL_SLOTS - 1)).toBe(CARD_LEVEL_SLOTS - 1);
    expect(cardLevelSlot(99)).toBe(CARD_LEVEL_SLOTS - 1);
  });

  test("treats nonsense as the top level", () => {
    expect(cardLevelSlot(-4)).toBe(0);
    expect(cardLevelSlot(NaN)).toBe(0);
    expect(cardLevelSlot(2.7)).toBe(2);
  });
});

describe("cardLevelOf", () => {
  const edges = [edge("root", "a"), edge("a", "b"), edge("b", "c")];

  test("counts parents up the edge tree", () => {
    expect(cardLevelOf("root", edges)).toBe(0);
    expect(cardLevelOf("a", edges)).toBe(1);
    expect(cardLevelOf("b", edges)).toBe(2);
    expect(cardLevelOf("c", edges)).toBe(3);
    expect(cardLevelOf("nobody", edges)).toBe(0);
  });

  test("reads the edges, so a stale data.depth cannot win", () => {
    const moved = [edge("root", "other"), edge("other", "a")];
    // `a` used to sit at level 1 under root; after the move its level is 2.
    expect(cardLevelOf("a", moved)).toBe(2);
  });

  test("stops on a cycle instead of hanging", () => {
    const cyclic = [edge("x", "y"), edge("y", "x")];
    expect(cardLevelOf("x", cyclic)).toBe(1);
  });
});

test("cardLevelsOf maps every node to its clamped slot", () => {
  const edges = [edge("r", "a"), edge("a", "b"), edge("b", "c"), edge("c", "d"), edge("d", "e")];
  const nodes = ["r", "a", "b", "c", "d", "e"].map((id) => ({ id }));
  const levels = cardLevelsOf(nodes, edges);
  expect(levels.get("r")).toBe(0);
  expect(levels.get("c")).toBe(3);
  expect(levels.get("e")).toBe(CARD_LEVEL_SLOTS - 1); // 5th level overflows into the last slot
});

test("cardBodyCss uses the flat body chain when no level colour exists", () => {
  const plain: CustomTheme = { ...DEFAULT_CUSTOM_THEME };
  expect(cardBodyCss(plain, "folder", null)).toBe("var(--fewer-folder-bg-gradient, var(--fewer-folder-bg))");
  expect(cardBodyCss(plain, "file", 2)).toBe("var(--fewer-file-bg-gradient, var(--fewer-file-bg))");
});

test("cardBodyCss resolves an explicit level override, gradient included", () => {
  const solid: CustomTheme = {
    ...DEFAULT_CUSTOM_THEME,
    cardBgByLevel: { folder: [null, { color: "#ff8800", opacity: 0.4 }] },
  };
  expect(cardBodyCss(solid, "folder", 1)).toBe("rgba(255, 136, 0, 0.4)");

  const gradient: CustomTheme = {
    ...DEFAULT_CUSTOM_THEME,
    cardBgByLevel: {
      folder: [null, { color: "#ff8800", opacity: 0.4, gradientTo: "#2244ff", gradientAngle: 90 }],
    },
  };
  expect(cardBodyCss(gradient, "folder", 1)).toBe(
    "linear-gradient(90deg, rgba(255, 136, 0, 0.4), rgba(34, 68, 255, 0.4))",
  );
  // an unset level still falls back to the flat chain
  expect(cardBodyCss(gradient, "folder", 2)).toBe("var(--fewer-folder-bg-gradient, var(--fewer-folder-bg))");
});

test("auto depth colours generate levels and explicit overrides still win (T-410)", () => {
  const auto: CustomTheme = {
    ...DEFAULT_CUSTOM_THEME,
    background: { color: "#000000", opacity: 1 },
    folderBg: { color: "#ff8800", opacity: 0.15 },
    cardBgByLevel: { auto: true, folder: [null, { color: "#00ff00", opacity: 1 }] },
  };
  expect(hasCardLevelColors(auto)).toBe(true);

  // level 0 is the flat body itself
  expect(effectiveCardLevelColor(auto, "folder", 0)).toEqual({ color: "#ff8800", opacity: 0.15 });
  // the explicit override wins on level 1
  expect(effectiveCardLevelColor(auto, "folder", 1)).toEqual({ color: "#00ff00", opacity: 1 });
  // level 2 is generated: the hue turned 48 degrees, opacity untouched
  const generated = effectiveCardLevelColor(auto, "folder", 2)!;
  expect(generated.color).toBe(rotateHue("#ff8800", 48));
  expect(generated.opacity).toBe(0.15);
  // the slot CSS and the card body both resolve that generated colour
  expect(cardLevelSlotCss(auto, "folder", 2)).not.toBeNull();
  expect(cardBodyCss(auto, "folder", 2)).toBe(toCssValue(generated));
  // the file body here stays solid and turns the same way
  expect(effectiveCardLevelColor(auto, "file", 3)).toBeTruthy();

  // auto off: the generated levels disappear, the override stays
  const off: CustomTheme = { ...auto, cardBgByLevel: { auto: false, folder: auto.cardBgByLevel!.folder } };
  expect(effectiveCardLevelColor(off, "folder", 2)).toBeNull();
  expect(effectiveCardLevelColor(off, "folder", 1)).toEqual({ color: "#00ff00", opacity: 1 });
  expect(cardBodyCss(off, "folder", 2)).toBe("var(--fewer-folder-bg-gradient, var(--fewer-folder-bg))");
});

test("a gradient on the base body has both stops turned, the angle kept and the opacity untouched (T-410)", () => {
  const auto: CustomTheme = {
    ...DEFAULT_CUSTOM_THEME,
    background: { color: "#000000", opacity: 1 },
    folderBg: { color: "#ff8800", opacity: 0.15, gradientTo: "#2244ff", gradientAngle: 45 },
    cardBgByLevel: { auto: true },
  };
  const level2 = effectiveCardLevelColor(auto, "folder", 2)!;
  expect(level2.color).toBe(rotateHue("#ff8800", 48));
  expect(level2.gradientTo).toBe(rotateHue("#2244ff", 48));
  expect(level2.gradientAngle).toBe(45);
  expect(level2.opacity).toBe(0.15);
  // the generated gradient reaches the level variables the export reads
  expect(cardLevelGradientCss(auto, "folder", 2)).toContain("linear-gradient(45deg");
});

test("the border turns with the card hue and keeps the flat 45% (T-410)", () => {
  const theme: CustomTheme = {
    ...DEFAULT_CUSTOM_THEME,
    folderBg: { color: "#ff8800", opacity: 0.15 },
    cardBgByLevel: { auto: true },
  };
  // level 0 keeps the flat body's border
  expect(levelInkOf(theme, "folder", 0).border).toBe("rgba(255, 136, 0, 0.45)");
  // deeper levels keep a 45% border of their turned hue
  expect(levelInkOf(theme, "folder", 2).border).toBe(toCssColor(rotateHue("#ff8800", 48), 0.45));
  expect(levelInkOf(theme, "folder", 4).border).toBe(toCssColor(rotateHue("#ff8800", 96), 0.45));
});

test("a level gradient is published as its own variable and resolves first (T-409)", () => {
  const themed: CustomTheme = {
    ...DEFAULT_CUSTOM_THEME,
    background: { color: "#000000", opacity: 1 },
    cardBgByLevel: { folder: [null, { color: "#ff8800", opacity: 0.4, gradientTo: "#2244ff", gradientAngle: 90 }] },
  };
  expect(cardLevelGradientVar("folder", 1)).toBe("--fewer-folder-bg-l1-gradient");
  expect(cardLevelGradientCss(themed, "folder", 1)).toBe(
    "linear-gradient(90deg, rgba(255, 136, 0, 0.4), rgba(34, 68, 255, 0.4))",
  );
  // a solid level has no gradient var, and the fallback keeps working
  expect(cardLevelGradientCss(themed, "folder", 0)).toBeNull();
  expect(cardLevelGradientCss(themed, "file", 1)).toBeNull();
});

test("cardBodyTint averages a gradient body and leaves a solid one alone", () => {
  expect(cardBodyTint({ color: "#112233", opacity: 1 })).toBe("#112233");
  // the midpoint of the two stops, which is what the contrast badges judge
  expect(cardBodyTint({ color: "#000000", opacity: 1, gradientTo: "#ffffff" })).toBe("#808080");
});

test("deriveCardInk judges a gradient body against its average tint", () => {
  const flat = deriveCardInk({
    body: { color: "#808080", opacity: 1 },
    text: { color: "#ffffff", opacity: 1 },
    subtle: { color: "#ffffff", opacity: 1 },
    icon: { color: "#ffffff", opacity: 1 },
    canvas: "#000000",
  });
  const gradient = deriveCardInk({
    body: { color: "#000000", opacity: 1, gradientTo: "#ffffff" },
    text: { color: "#ffffff", opacity: 1 },
    subtle: { color: "#ffffff", opacity: 1 },
    icon: { color: "#ffffff", opacity: 1 },
    canvas: "#000000",
  });
  expect(gradient.text).toBe(flat.text);
  expect(gradient.ratios.text).toBeCloseTo(flat.ratios.text, 5);
});

test("cardFillFrom keeps the flat fill when a level is unset or empty", () => {
  expect(cardFillFrom(undefined, "#111111", 2)).toBe("#111111");
  expect(cardFillFrom(["#aaaaaa", "", "#bbbbbb"], "#111111", 1)).toBe("#111111");
  expect(cardFillFrom(["#aaaaaa", "", "#bbbbbb"], "#111111", 2)).toBe("#bbbbbb");
});

describe("theme level slots", () => {
  const themed: CustomTheme = {
    ...DEFAULT_CUSTOM_THEME,
    cardBgByLevel: { folder: [null, { color: "#ff8800", opacity: 0.4 }] },
  };

  test("an untouched theme has no level colors", () => {
    expect(hasCardLevelColors(DEFAULT_CUSTOM_THEME)).toBe(false);
    expect(hasCardLevelColors(themed)).toBe(true);
  });

  test("reads one slot and reports an unset one as null", () => {
    expect(cardLevelColor(themed, "folder", 1)).toEqual({ color: "#ff8800", opacity: 0.4 });
    expect(cardLevelColor(themed, "folder", 0)).toBeNull();
    expect(cardLevelColor(themed, "file", 1)).toBeNull();
  });

  test("resolves the slot to a CSS color, null when unset", () => {
    expect(cardLevelSlotCss(themed, "folder", 1)).toBe("rgba(255, 136, 0, 0.4)");
    expect(cardLevelSlotCss(themed, "folder", 0)).toBeNull();
  });
});

describe("per-card ink (T-385)", () => {
  const ink = (o: {
    body: CustomThemeColor;
    text?: CustomThemeColor;
    subtle?: CustomThemeColor;
    icon?: CustomThemeColor;
    canvas?: string;
  }) =>
    deriveCardInk({
      body: o.body,
      text: o.text ?? { color: "#1e293b", opacity: 1 }, // the shipped dark folder ink
      subtle: o.subtle ?? { color: "#adb5bd", opacity: 1 },
      icon: o.icon ?? { color: "#ffa94d", opacity: 1 },
      canvas: o.canvas ?? "#0b0b13",
    });

  test("a dark body lifts a dark ink that would fail, and keeps its hue", () => {
    const dark = ink({ body: { color: "#341878", opacity: 0.85 } });
    expect(dark.ratios.text).toBeGreaterThanOrEqual(4.5);
    // lightened in place, not replaced by pure white: still a slate, not #fff
    expect(dark.text).not.toBe("#1e293b");
    expect(dark.text).not.toBe("#ffffff");
    const rgb = hexToRgb(dark.text)!;
    expect(rgb.b).toBeGreaterThan(rgb.r);
  });

  test("a light body darkens a light ink instead", () => {
    const light = ink({ body: { color: "#f1f3f5", opacity: 1 }, text: { color: "#f8f9fa", opacity: 1 } });
    expect(light.ratios.text).toBeGreaterThanOrEqual(4.5);
    // luma is 0..255 here; the repaired ink lands in the dark half
    expect(lumaHex(light.text) ?? 255).toBeLessThan(128);
    // the icon keeps its 3:1 budget, not the text 4.5:1
    expect(light.ratios.icon).toBeGreaterThanOrEqual(3);
  });

  test("an ink that already passes is left exactly as it was", () => {
    const ok = ink({
      body: { color: "#341878", opacity: 1 },
      text: { color: "#f8f9fa", opacity: 1 },
      subtle: { color: "#adb5bd", opacity: 1 },
      icon: { color: "#ffa94d", opacity: 1 },
    });
    expect(ok.text).toBe("#f8f9fa");
    expect(ok.subtle).toBe("#adb5bd");
    expect(ok.icon).toBe("#ffa94d");
  });

  test("the border follows the body hue at the flat 45%", () => {
    expect(ink({ body: { color: "#341878", opacity: 1 } }).border).toBe("rgba(52, 24, 120, 0.45)");
  });

  test("levelInkOf caches per theme object, so a selector stays referentially stable", () => {
    const theme: CustomTheme = {
      ...DEFAULT_CUSTOM_THEME,
      background: { color: "#0b0b13", opacity: 1 },
      cardBgByLevel: { folder: [null, { color: "#341878", opacity: 0.85 }] },
    };
    const a = levelInkOf(theme, "folder", 1);
    expect(levelInkOf(theme, "folder", 1)).toBe(a); // same object
    expect(a.ratios.text).toBeGreaterThanOrEqual(4.5);
    // a level with no color of its own uses the flat body's ink
    expect(levelInkOf(theme, "folder", 2).ratios.text).toBeGreaterThanOrEqual(4.5);
  });

  test("cardInkVars overrides the tokens the card's children read", () => {
    const vars = cardInkVars("folder", ink({ body: { color: "#341878", opacity: 1 } }));
    expect(Object.keys(vars).sort()).toEqual([
      "--fewer-folder-border",
      "--fewer-folder-icon",
      "--fewer-folder-subtle-text",
      "--fewer-folder-text",
      "--fewer-text",
      "--fewer-text-subtle",
    ]);
    const fileVars = cardInkVars("file", ink({ body: { color: "#341878", opacity: 1 } }));
    expect(fileVars["--fewer-file-text"]).toBeTruthy();
  });

  test("levelInkFromPalette reparses CSS strings and gives up on junk", () => {
    const fromPalette = levelInkFromPalette({
      body: "rgba(52, 24, 120, 0.85)",
      canvas: "#0b0b13",
      text: "#1e293b",
      subtle: "rgba(173, 181, 189, 1)",
      icon: "#ffa94d",
    });
    expect(fromPalette?.ratios.text).toBeGreaterThanOrEqual(4.5);
    expect(
      levelInkFromPalette({ body: "notacolor", canvas: "#000", text: "#fff", subtle: "#fff", icon: "#fff" }),
    ).toBeNull();
  });
});
