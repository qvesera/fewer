import type { CardBgLevels, CustomTheme, CustomThemeColor } from "./types";
import { CARD_LEVEL_SLOTS } from "./types";
import { rotateHue } from "./colorSpace";

/**
 * Depth ramps (T-409, T-410): how a card body turns into per-level card
 * colours. Shared by the presets and by a user's own auto depth colours, so
 * both produce exactly the same colours.
 *
 * Only the hue moves: each level turns the base colour by a fixed angle in
 * OKLCH (constant perceptual lightness and chroma), and the gradient stops and
 * the border turn with it. Opacity is left exactly as the base sets it, so a
 * theme's card weight never changes with depth.
 */

/** Hue rotation per level, in OKLCH degrees (constant lightness and chroma). */
export const DEPTH_HUE_STEP = 24;

/**
 * The colour of one level: the base colour with its hue turned `DEPTH_HUE_STEP`
 * degrees per level (level 0 untouched). Gradient stops turn with it and the
 * angle is kept, so a gradient on the base deepens into the same hue band.
 */
export function depthLevelColor(body: CustomThemeColor, level: number): CustomThemeColor {
  if (level <= 0) return { ...body };
  const turn = DEPTH_HUE_STEP * level;
  const slot: CustomThemeColor = { ...body, color: rotateHue(body.color, turn) };
  if (body.gradientTo) slot.gradientTo = rotateHue(body.gradientTo, turn);
  return slot;
}

/**
 * The ramp for one card body: level 0 is the body verbatim (gradient included),
 * and each level deeper turns the hue, keeping opacity and gradient angle. A
 * near-grey base has no hue to turn, so it comes back unchanged.
 */
export function depthColorsForBody(body: CustomThemeColor): CustomThemeColor[] {
  return Array.from({ length: CARD_LEVEL_SLOTS }, (_, level) => depthLevelColor(body, level));
}

/** The depth ramp for a theme: folders and files both turn with level. */
export function depthColorsFor(theme: CustomTheme): CardBgLevels {
  return {
    folder: depthColorsForBody(theme.folderBg),
    file: depthColorsForBody(theme.fileBg),
  };
}

const rampCache = new WeakMap<CustomTheme, { folder: CustomThemeColor[]; file: CustomThemeColor[] }>();

function rampOf(theme: CustomTheme): { folder: CustomThemeColor[]; file: CustomThemeColor[] } {
  const hit = rampCache.get(theme);
  if (hit) return hit;
  const ramp = {
    folder: depthColorsForBody(theme.folderBg),
    file: depthColorsForBody(theme.fileBg),
  };
  rampCache.set(theme, ramp);
  return ramp;
}

/**
 * The generated slot for one level while the theme has depth colours on auto
 * (T-410), or null when auto is off or the index is out of range. Cached per
 * theme object, like the ink derivation, so a selector can call it freely.
 */
export function generatedCardLevelColor(
  theme: CustomTheme | null | undefined,
  kind: "folder" | "file",
  slot: number,
): CustomThemeColor | null {
  if (!theme?.cardBgByLevel?.auto) return null;
  if (!Number.isInteger(slot) || slot < 0 || slot >= CARD_LEVEL_SLOTS) return null;
  return rampOf(theme)[kind][slot] ?? null;
}
