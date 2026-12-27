import type { CardBgLevels, CustomTheme, CustomThemeColor } from "./types";
import { CARD_LEVEL_SLOTS } from "./types";
import { clampOpacity, mixHex } from "./themeColors";

/**
 * Depth ramps (T-409, T-410): how a card body turns into per-level card
 * colours. Shared by the presets and by a user's own auto depth colours, so
 * both produce exactly the same colours.
 */

/** How far each deeper level's body moves toward the canvas. */
export const DEPTH_TINT_STEP = 0.12;
/** How much of the flat body's opacity each deeper level gives up. */
export const DEPTH_OPACITY_FADE = 0.1;

/**
 * The ramp for one card body: level 0 is the body verbatim (gradient included),
 * and each level deeper keeps the same hue, fading it toward the canvas and
 * giving up a little opacity, so nesting reads as distance without changing the
 * theme's character. A gradient on the base is carried through: both stops fade
 * the same way and the angle is kept. The rule works on light and dark themes
 * because it always mixes toward that theme's own background.
 */
export function depthColorsForBody(body: CustomThemeColor, background: CustomThemeColor): CustomThemeColor[] {
  return Array.from({ length: CARD_LEVEL_SLOTS }, (_, level) => {
    if (level === 0) return { ...body };
    const step = DEPTH_TINT_STEP * level;
    const slot: CustomThemeColor = {
      color: mixHex(body.color, background.color, step),
      opacity: clampOpacity(body.opacity * (1 - DEPTH_OPACITY_FADE * level)),
    };
    if (body.gradientTo) {
      slot.gradientTo = mixHex(body.gradientTo, background.color, step);
      if (body.gradientAngle !== undefined) slot.gradientAngle = body.gradientAngle;
    }
    return slot;
  });
}

/** The depth ramp for a theme: folders and files both fade with depth. */
export function depthColorsFor(theme: CustomTheme): CardBgLevels {
  return {
    folder: depthColorsForBody(theme.folderBg, theme.background),
    file: depthColorsForBody(theme.fileBg, theme.background),
  };
}

const rampCache = new WeakMap<CustomTheme, { folder: CustomThemeColor[]; file: CustomThemeColor[] }>();

function rampOf(theme: CustomTheme): { folder: CustomThemeColor[]; file: CustomThemeColor[] } {
  const hit = rampCache.get(theme);
  if (hit) return hit;
  const ramp = {
    folder: depthColorsForBody(theme.folderBg, theme.background),
    file: depthColorsForBody(theme.fileBg, theme.background),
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
