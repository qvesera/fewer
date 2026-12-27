import { describe, expect, it } from "bun:test";
import { THEME_PRESETS } from "./themePresets";
import { depthColorsForBody, generatedCardLevelColor } from "./depthRamp";
import { CARD_LEVEL_SLOTS, THEME_COLOR_META, type CustomTheme, type CustomThemeColor } from "./types";
import { deriveCardInk, effectiveCardLevelColor, INK_GLYPH_TARGET, INK_TEXT_TARGET } from "./cardLevels";
import { lumaHex, migrateCustomTheme } from "./themeColors";

/** Depth colours every preset ships (T-409), now generated from the flat bodies (T-410). */
describe("preset depth colours", () => {
  it("every preset switches depth colours on", () => {
    expect(THEME_PRESETS.length).toBeGreaterThan(20);
    for (const { name, theme } of THEME_PRESETS) {
      expect(theme.cardBgByLevel?.auto, name).toBe(true);
    }
  });

  it("generates five folder and five file levels, level 0 verbatim", () => {
    for (const { theme } of THEME_PRESETS) {
      for (const kind of ["folder", "file"] as const) {
        const flat = kind === "folder" ? theme.folderBg : theme.fileBg;
        const ramp = depthColorsForBody(flat, theme.background);
        expect(ramp.length).toBe(CARD_LEVEL_SLOTS);
        expect(ramp[0]).toEqual(flat);
        // the effective colour of a preset level is the generated one
        expect(effectiveCardLevelColor(theme, kind, 2)).toEqual(ramp[2]);
      }
    }
  });

  it("levels stay valid colours, fade with depth, and move toward the canvas", () => {
    for (const { name, theme } of THEME_PRESETS) {
      for (const kind of ["folder", "file"] as const) {
        const flat = kind === "folder" ? theme.folderBg : theme.fileBg;
        const ramp = depthColorsForBody(flat, theme.background);
        const base = lumaHex(flat.color) ?? 0;
        const canvas = lumaHex(theme.background.color) ?? 0;
        for (let level = 0; level < CARD_LEVEL_SLOTS; level++) {
          const slot = ramp[level] as CustomThemeColor;
          expect(slot.color, `${name} ${kind} L${level}`).toMatch(/^#[0-9a-fA-F]{6}$/);
          expect(slot.opacity, `${name} ${kind} L${level}`).toBeGreaterThan(0);
          if (level > 0) {
            expect(slot.opacity, `${name} ${kind} L${level}`).toBeLessThanOrEqual(ramp[level - 1].opacity);
            const moved = Math.abs((lumaHex(slot.color) ?? 0) - base);
            expect(moved, `${name} ${kind} L${level}`).toBeLessThanOrEqual(Math.abs(canvas - base) + 1);
          }
        }
        // deeper is closer to the canvas than shallow
        const near = Math.abs((lumaHex(ramp[1].color) ?? 0) - canvas);
        const deep = Math.abs((lumaHex(ramp[CARD_LEVEL_SLOTS - 1].color) ?? 0) - canvas);
        expect(deep).toBeLessThanOrEqual(near);
      }
    }
  });

  it("derived ink still clears its targets at every generated level", () => {
    for (const { name, theme } of THEME_PRESETS) {
      for (const kind of ["folder", "file"] as const) {
        const flat = kind === "folder" ? theme.folderBg : theme.fileBg;
        const ramp = depthColorsForBody(flat, theme.background);
        for (let level = 0; level < CARD_LEVEL_SLOTS; level++) {
          const ink = deriveCardInk({
            body: ramp[level] as CustomThemeColor,
            text: kind === "folder" ? theme.folderText : theme.fileText,
            subtle: kind === "folder" ? theme.folderSubtleText : theme.fileSubtleText,
            icon: kind === "folder" ? theme.folderIcon : theme.fileIcon,
            canvas: theme.background.color,
          });
          expect(ink.ratios.text, `${name} ${kind} L${level} text`).toBeGreaterThanOrEqual(INK_TEXT_TARGET);
          expect(ink.ratios.icon, `${name} ${kind} L${level} icon`).toBeGreaterThanOrEqual(INK_GLYPH_TARGET);
        }
      }
    }
  });

  it("migration keeps the auto flag, and a pinned override on top of it", () => {
    const preset = THEME_PRESETS[0];
    expect(migrateCustomTheme(preset.theme).cardBgByLevel).toEqual({ auto: true });

    const pinned: CustomTheme = {
      ...preset.theme,
      cardBgByLevel: { auto: true, folder: [null, { color: "#112233", opacity: 0.5 }] },
    };
    const migrated = migrateCustomTheme(pinned);
    expect(migrated.cardBgByLevel?.auto).toBe(true);
    expect(migrated.cardBgByLevel?.folder?.[1]).toEqual({ color: "#112233", opacity: 0.5 });
    // and the pinned level still wins over the generated ramp
    expect(effectiveCardLevelColor(migrated, "folder", 1)).toEqual({ color: "#112233", opacity: 0.5 });
  });

  it("nothing is generated while auto is off", () => {
    const off: CustomTheme = { ...THEME_PRESETS[0].theme, cardBgByLevel: { folder: [{ color: "#123456", opacity: 0.5 }] } };
    expect(generatedCardLevelColor(off, "folder", 1)).toBeNull();
    expect(effectiveCardLevelColor(off, "folder", 1)).toBeNull();
  });

  it("every preset still defines all 17 slots", () => {
    for (const { theme } of THEME_PRESETS) {
      for (const meta of THEME_COLOR_META) expect(theme[meta.key]).toBeDefined();
    }
  });
});
