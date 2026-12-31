import { describe, expect, it } from "bun:test";
import {
  DEPTH_HUE_STEP,
  depthColorsFor,
  depthColorsForBody,
  depthLevelColor,
  generatedCardLevelColor,
} from "./depthRamp";
import { hexToOklch } from "./colorSpace";
import { CARD_LEVEL_SLOTS, DEFAULT_CUSTOM_THEME, type CustomTheme } from "./types";

const body = { color: "#fab387", opacity: 0.15 };
const hueDelta = (a: number, b: number): number => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

describe("depth ramps (hue rotation only)", () => {
  it("level 0 is the body verbatim", () => {
    const ramp = depthColorsForBody(body);
    expect(ramp.length).toBe(CARD_LEVEL_SLOTS);
    expect(ramp[0]).toEqual(body);
  });

  it("turns the hue 24 degrees a level and leaves opacity, lightness and chroma alone", () => {
    expect(DEPTH_HUE_STEP).toBe(24);
    const ramp = depthColorsForBody(body);
    const base = hexToOklch(body.color)!;
    ramp.forEach((slot, level) => {
      // no alpha ladder: every level keeps the flat body's opacity
      expect(slot.opacity).toBe(body.opacity);
      const o = hexToOklch(slot.color)!;
      expect(hueDelta(o.h, base.h + DEPTH_HUE_STEP * level)).toBeLessThan(1);
      expect(o.l).toBeCloseTo(base.l, 2);
      expect(o.c).toBeCloseTo(base.c, 2);
    });
    // the concrete ladder for this body
    expect(ramp.map((s) => s.color)).toEqual(["#fab387", "#ebbd78", "#d4c778", "#b7d187", "#97d8a1"]);
  });

  it("turns a gradient's stops with the fill and keeps the angle", () => {
    const gradient = { ...body, gradientTo: "#2244ff", gradientAngle: 45 };
    const ramp = depthColorsForBody(gradient);
    expect(ramp[0]).toEqual(gradient);
    expect(ramp[1].color).toBe("#ebbd78");
    expect(ramp[1].gradientTo).not.toBe("#2244ff");
    expect(ramp[1].gradientTo).toBe(depthLevelColor(gradient, 1).gradientTo);
    expect(ramp[4].gradientAngle).toBe(45);
    expect(ramp[4].opacity).toBe(body.opacity);
  });

  it("a grey body has no hue to turn, so it comes back untouched", () => {
    const ramp = depthColorsForBody({ color: "#808080", opacity: 0.15 });
    expect(ramp.map((s) => s.color)).toEqual(["#808080", "#808080", "#808080", "#808080", "#808080"]);
    expect(ramp.every((s) => s.opacity === 0.15)).toBe(true);
  });

  it("is pure: same input, same ramp, and the input is untouched", () => {
    const input = { ...body };
    const first = depthColorsForBody(input);
    expect(depthColorsForBody(input)).toEqual(first);
    expect(input).toEqual(body);
    expect(depthLevelColor(body, 0)).toEqual(body);
  });

  it("depthColorsFor builds both kinds from the theme", () => {
    const theme: CustomTheme = { ...DEFAULT_CUSTOM_THEME, folderBg: body };
    const ramp = depthColorsFor(theme);
    expect(ramp.folder?.[0]).toEqual(body);
    expect(ramp.file?.[0]).toEqual(theme.fileBg);
    expect(ramp.folder?.[1]?.opacity).toBe(body.opacity);
  });

  it("generatedCardLevelColor only answers while auto is on, and for real slots", () => {
    const theme: CustomTheme = { ...DEFAULT_CUSTOM_THEME, folderBg: body, cardBgByLevel: { auto: true } };
    expect(generatedCardLevelColor(theme, "folder", 2)).toEqual(depthColorsForBody(body)[2]);
    expect(generatedCardLevelColor(theme, "folder", CARD_LEVEL_SLOTS)).toBeNull();
    expect(generatedCardLevelColor(theme, "folder", -1)).toBeNull();
    expect(generatedCardLevelColor(DEFAULT_CUSTOM_THEME, "folder", 2)).toBeNull();
    expect(generatedCardLevelColor(null, "folder", 2)).toBeNull();
  });
});
