import { describe, expect, it } from "bun:test";
import { THEME_PRESETS } from "./themePresets";
import { depthColorsForBody, generatedCardLevelColor } from "./depthRamp";
import { CARD_LEVEL_SLOTS, THEME_COLOR_META, type CustomTheme, type CustomThemeColor } from "./types";
import { deriveCardInk, effectiveCardLevelColor, INK_GLYPH_TARGET, INK_TEXT_TARGET } from "./cardLevels";
import { migrateCustomTheme } from "./themeColors";
import { hexToOklch } from "./colorSpace";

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
        const ramp = depthColorsForBody(flat);
        expect(ramp.length).toBe(CARD_LEVEL_SLOTS);
        expect(ramp[0]).toEqual(flat);
        // the effective colour of a preset level is the generated one
        expect(effectiveCardLevelColor(theme, kind, 2)).toEqual(ramp[2]);
      }
    }
  });

  it("levels turn the hue 24 degrees each and keep the flat opacity (no alpha ladder)", () => {
    for (const { name, theme } of THEME_PRESETS) {
      for (const kind of ["folder", "file"] as const) {
        const flat = kind === "folder" ? theme.folderBg : theme.fileBg;
        const ramp = depthColorsForBody(flat);
        const base = hexToOklch(flat.color)!;
        for (let level = 0; level < CARD_LEVEL_SLOTS; level++) {
          const slot = ramp[level] as CustomThemeColor;
          expect(slot.color, `${name} ${kind} L${level}`).toMatch(/^#[0-9a-fA-F]{6}$/);
          // opacity is untouched at every level
          expect(slot.opacity, `${name} ${kind} L${level} opacity`).toBe(flat.opacity);
          const o = hexToOklch(slot.color)!;
          // lightness survives the rotation (and the gamut clamp)
          expect(Math.abs(o.l - base.l), `${name} ${kind} L${level} L`).toBeLessThan(0.01);
          // chroma never rises; it gives way only when the hue leaves sRGB
          expect(o.c, `${name} ${kind} L${level} C`).toBeLessThanOrEqual(base.c + 0.01);
          // a chromatic base turns by exactly 24 degrees a level (grey bases
          // have no hue to turn, so their hue reading is noise)
          if (base.c >= 0.02) {
            const expected = base.h + 24 * level;
            const diff = Math.abs((((o.h - expected) % 360) + 540) % 360 - 180);
            expect(diff, `${name} ${kind} L${level} hue`).toBeLessThan(2);
          }
        }
      }
    }
  });

  it("derived ink still clears its targets at every generated level", () => {
    for (const { name, theme } of THEME_PRESETS) {
      for (const kind of ["folder", "file"] as const) {
        const flat = kind === "folder" ? theme.folderBg : theme.fileBg;
        const ramp = depthColorsForBody(flat);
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
