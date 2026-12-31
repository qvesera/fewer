import { describe, expect, it } from "bun:test";
import { hexToOklch, oklchToHex, rotateHue } from "./colorSpace";
import { hexToRgb } from "./themeColors";

const hueDelta = (a: number, b: number): number => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

describe("OKLCH colour space", () => {
  it("maps the anchors: white at L 1, black at L 0, pure red at L 0.628 / C 0.258 / H 29", () => {
    const white = hexToOklch("#ffffff")!;
    expect(white.l).toBeCloseTo(1, 5);
    expect(white.c).toBeCloseTo(0, 4);
    expect(hexToOklch("#000000")!.l).toBeCloseTo(0, 4);
    const red = hexToOklch("#ff0000")!;
    expect(red.l).toBeCloseTo(0.628, 3);
    expect(red.c).toBeCloseTo(0.2577, 3);
    expect(red.h).toBeCloseTo(29.23, 1);
  });

  it("rejects anything that is not a six-digit hex", () => {
    expect(hexToOklch("nope")).toBeNull();
    expect(hexToOklch("#fff")).toBeNull();
  });

  it("round-trips a hex colour within one 8-bit step", () => {
    for (const hex of ["#fab387", "#2244ff", "#808080", "#000000", "#ffffff", "#4fb71f", "#e5c890"]) {
      const back = oklchToHex(hexToOklch(hex)!);
      const a = hexToRgb(hex)!;
      const b = hexToRgb(back)!;
      expect(Math.abs(a.r - b.r)).toBeLessThanOrEqual(1);
      expect(Math.abs(a.g - b.g)).toBeLessThanOrEqual(1);
      expect(Math.abs(a.b - b.b)).toBeLessThanOrEqual(1);
    }
  });

  it("rotating by 0 or 360 degrees leaves the colour as it was", () => {
    for (const hex of ["#fab387", "#2244ff", "#808080", "#ff8800"]) {
      expect(rotateHue(hex, 0)).toBe(hex);
      expect(rotateHue(hex, 360)).toBe(hex);
    }
  });

  it("rotates the hue by the asked angle and keeps lightness and chroma", () => {
    const base = hexToOklch("#fab387")!;
    const turned = hexToOklch(rotateHue("#fab387", 24))!;
    expect(rotateHue("#fab387", 24)).toBe("#ebbd78");
    expect(hueDelta(base.h, turned.h)).toBeCloseTo(24, 0);
    expect(turned.l).toBeCloseTo(base.l, 2);
    expect(turned.c).toBeCloseTo(base.c, 2);
  });

  it("gives up chroma, not lightness or hue, when a rotation leaves the sRGB gamut", () => {
    // red at its own lightness and chroma has no cyan sibling in sRGB
    const base = hexToOklch("#ff0000")!;
    const turned = hexToOklch(rotateHue("#ff0000", 180))!;
    expect(rotateHue("#ff0000", 180)).toBe("#009aac");
    expect(turned.l).toBeCloseTo(base.l, 2);
    expect(hueDelta(base.h, turned.h)).toBeCloseTo(180, 0);
    expect(turned.c).toBeLessThan(base.c);
  });

  it("leaves a grey untouched (there is no hue to turn) and passes junk through", () => {
    expect(rotateHue("#808080", 96)).toBe("#808080");
    expect(rotateHue("not-a-colour", 24)).toBe("not-a-colour");
  });
});
