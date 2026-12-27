import { describe, expect, it } from "bun:test";
import {
  DEPTH_OPACITY_FADE,
  DEPTH_TINT_STEP,
  depthColorsFor,
  depthColorsForBody,
  generatedCardLevelColor,
} from "./depthRamp";
import { CARD_LEVEL_SLOTS, DEFAULT_CUSTOM_THEME, type CustomTheme } from "./types";

const bg = { color: "#000000", opacity: 1 };
const body = { color: "#ff8800", opacity: 0.5 };

describe("depth ramps", () => {
  it("level 0 is the body verbatim and levels fade toward the canvas", () => {
    const ramp = depthColorsForBody(body, bg);
    expect(ramp.length).toBe(CARD_LEVEL_SLOTS);
    expect(ramp[0]).toEqual(body);
    for (let level = 1; level < CARD_LEVEL_SLOTS; level++) {
      expect(ramp[level].opacity).toBeCloseTo(0.5 * (1 - DEPTH_OPACITY_FADE * level), 5);
      expect(ramp[level].color).not.toBe(body.color);
    }
    // step 1 moves 12% of the way from the body colour to the canvas colour
    expect(ramp[1].color).toBe("#e07800");
    expect(DEPTH_TINT_STEP).toBe(0.12);
  });

  it("carries a gradient on the base through: both stops fade, the angle stays", () => {
    const gradient = { ...body, gradientTo: "#2244ff", gradientAngle: 90 };
    const ramp = depthColorsForBody(gradient, bg);
    expect(ramp[0]).toEqual(gradient);
    expect(ramp[1].gradientTo).toBe("#1e3ce0");
    expect(ramp[1].gradientAngle).toBe(90);
  });

  it("is pure: same input, same ramp, and the input is untouched", () => {
    const input = { ...body };
    const first = depthColorsForBody(input, bg);
    const second = depthColorsForBody(input, bg);
    expect(second).toEqual(first);
    expect(input).toEqual(body);
  });

  it("depthColorsFor builds both kinds from the theme", () => {
    const theme: CustomTheme = { ...DEFAULT_CUSTOM_THEME, background: bg, folderBg: body };
    const ramp = depthColorsFor(theme);
    expect(ramp.folder?.[0]).toEqual(body);
    expect(ramp.file?.[0]).toEqual(theme.fileBg);
  });

  it("generatedCardLevelColor only answers while auto is on, and for real slots", () => {
    const theme: CustomTheme = { ...DEFAULT_CUSTOM_THEME, background: bg, folderBg: body, cardBgByLevel: { auto: true } };
    expect(generatedCardLevelColor(theme, "folder", 2)).toEqual(depthColorsForBody(body, bg)[2]);
    expect(generatedCardLevelColor(theme, "folder", CARD_LEVEL_SLOTS)).toBeNull();
    expect(generatedCardLevelColor(theme, "folder", -1)).toBeNull();
    expect(generatedCardLevelColor(DEFAULT_CUSTOM_THEME, "folder", 2)).toBeNull();
    expect(generatedCardLevelColor(null, "folder", 2)).toBeNull();
  });
});
