import { describe, test, expect } from "bun:test";
import {
  CARD_LEVEL_SLOTS,
  cardBgCss,
  cardFillFrom,
  cardLevelColor,
  cardLevelOf,
  cardLevelSlot,
  cardLevelSlotCss,
  cardLevelVar,
  cardLevelsOf,
  hasCardLevelColors,
} from "./cardLevels";
import { DEFAULT_CUSTOM_THEME } from "./types";
import type { CustomTheme, FewerEdge } from "./types";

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

test("cardBgCss falls back to the flat body chain when no slot is given", () => {
  expect(cardBgCss("folder", null)).toBe("var(--fewer-folder-bg-gradient, var(--fewer-folder-bg))");
  expect(cardBgCss("file", 2)).toBe(
    `var(${cardLevelVar("file", 2)}, var(--fewer-file-bg-gradient, var(--fewer-file-bg)))`,
  );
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
