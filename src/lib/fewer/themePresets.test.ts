import { describe, expect, it } from "bun:test";
import { THEME_PRESETS, depthColorsFor, depthColorsForBody } from "./themePresets";
import { CARD_LEVEL_SLOTS, THEME_COLOR_META, type CustomThemeColor } from "./types";
import { deriveCardInk, INK_GLYPH_TARGET, INK_TEXT_TARGET } from "./cardLevels";
import { hexToRgb, lumaHex, migrateCustomTheme } from "./themeColors";

/** Depth colours every preset ships (T-409). */
describe("preset depth ramps", () => {
  it("every preset brings five folder and five file levels", () => {
    expect(THEME_PRESETS.length).toBeGreaterThan(20);
    for (const preset of THEME_PRESETS) {
      const levels = preset.theme.cardBgByLevel;
      expect(levels?.folder?.length).toBe(CARD_LEVEL_SLOTS);
      expect(levels?.file?.length).toBe(CARD_LEVEL_SLOTS);
    }
  });

  it("level 0 is the preset's flat body, so top-level cards look unchanged", () => {
    for (const { theme } of THEME_PRESETS) {
      expect(theme.cardBgByLevel?.folder?.[0]).toEqual({
        color: theme.folderBg.color,
        opacity: theme.folderBg.opacity,
      });
      expect(theme.cardBgByLevel?.file?.[0]).toEqual({
        color: theme.fileBg.color,
        opacity: theme.fileBg.opacity,
      });
    }
  });

  it("levels stay valid colours, fade with depth, and never rotate hue", () => {
    for (const { name, theme } of THEME_PRESETS) {
      for (const kind of ["folder", "file"] as const) {
        const ramp = theme.cardBgByLevel![kind]!;
        const flat = kind === "folder" ? theme.folderBg : theme.fileBg;
        const baseLuma = lumaHex(flat.color) ?? 0;
        let previousOpacity = flat.opacity;
        for (let level = 0; level < CARD_LEVEL_SLOTS; level++) {
          const slot = ramp[level] as CustomThemeColor;
          expect(slot.color, `${name} ${kind} L${level}`).toMatch(/^#[0-9a-fA-F]{6}$/);
          expect(slot.opacity, `${name} ${kind} L${level}`).toBeGreaterThan(0);
          expect(slot.opacity, `${name} ${kind} L${level}`).toBeLessThanOrEqual(previousOpacity);
          previousOpacity = slot.opacity;
          if (level > 0) {
            // fading toward the canvas moves the colour toward the background,
            // it does not jump to another hue family
            const bgLuma = lumaHex(theme.background.color) ?? 0;
            const moved = Math.abs((lumaHex(slot.color) ?? 0) - baseLuma);
            expect(moved, `${name} ${kind} L${level}`).toBeLessThanOrEqual(Math.abs(bgLuma - baseLuma) + 1);
            expect(hexToRgb(slot.color)).not.toBeNull();
          }
        }
      }
    }
  });

  it("derived ink still clears its targets at every depth level", () => {
    for (const { name, theme } of THEME_PRESETS) {
      for (const kind of ["folder", "file"] as const) {
        const ramp = theme.cardBgByLevel![kind]!;
        for (let level = 0; level < CARD_LEVEL_SLOTS; level++) {
          const body = ramp[level] as CustomThemeColor;
          const ink = deriveCardInk({
            body,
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

  it("the ramp survives the theme migration round-trip", () => {
    for (const { theme } of THEME_PRESETS) {
      const migrated = migrateCustomTheme(theme);
      expect(migrated.cardBgByLevel?.folder?.length).toBe(CARD_LEVEL_SLOTS);
      expect(migrated.cardBgByLevel?.folder?.[2]).toEqual(theme.cardBgByLevel?.folder?.[2]);
    }
  });

  it("depthColorsForBody is pure and keeps level 0 exact", () => {
    const body = { color: "#ff8800", opacity: 0.2 };
    const bg = { color: "#101010", opacity: 1 };
    const ramp = depthColorsForBody(body, bg);
    expect(ramp[0]).toEqual(body);
    expect(depthColorsForBody(body, bg)).toEqual(ramp); // same input, same ramp
    // deeper levels sit between the body and the background
    const base = lumaHex(body.color)!;
    const canvas = lumaHex(bg.color)!;
    const deep = lumaHex(ramp[CARD_LEVEL_SLOTS - 1].color)!;
    expect(Math.abs(deep - canvas)).toBeLessThan(Math.abs(base - canvas));
  });

  it("each preset gets its own ramp, not a shared one", () => {
    const a = THEME_PRESETS[0].theme.cardBgByLevel?.folder;
    const b = THEME_PRESETS[1].theme.cardBgByLevel?.folder;
    expect(a).not.toBe(b);
    expect(a?.[1]).not.toEqual(b?.[1]);
    expect(depthColorsFor(THEME_PRESETS[0].theme).folder?.length).toBe(CARD_LEVEL_SLOTS);
  });

  it("every preset still defines all 17 slots", () => {
    for (const { theme } of THEME_PRESETS) {
      for (const meta of THEME_COLOR_META) expect(theme[meta.key]).toBeDefined();
    }
  });
});
