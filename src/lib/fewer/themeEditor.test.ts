import { describe, expect, it } from "bun:test";
import {
  slotContrast,
  fixSlotContrast,
  levelSlotContrast,
  cardSurface,
  DIALOG_WIDTH,
  TOP_OFFSET,
  clampDockRaw,
  clampPosition,
  colorOpacityToHexAlpha,
  dialogWidth,
  hexAlphaToColorOpacity,
  isGradientOn,
  normalizeGradientEnd,
  galleryPublishError,
  classifyThemeApiError,
  snapDockPosition,
} from "./themeEditor";
import { THEME_COLOR_META, type CustomTheme } from "./types";
import { hexToRgb } from "./themeColors";

// Canvas bounds used across the dock/clamp tests.
const B = { left: 100, top: 80, width: 800, height: 500 };

describe("dialogWidth", () => {
  it("returns the full dialog width on wide viewports", () => {
    expect(dialogWidth(1920)).toBe(DIALOG_WIDTH);
  });

  it("clamps to viewport minus margin on narrow screens", () => {
    expect(dialogWidth(300)).toBe(284);
    expect(dialogWidth(DIALOG_WIDTH + 16)).toBe(DIALOG_WIDTH); // exactly at the boundary
    expect(dialogWidth(200)).toBe(Math.max(0, 200 - 16));
  });
});

describe("clampPosition", () => {
  it("leaves in-bounds positions alone", () => {
    // Default height = min(85vh, 600) = 600 at vh=800, so maxY = 200.
    expect(clampPosition(100, 150, 1000, 800)).toEqual({ x: 100, y: 150 });
  });

  it("clamps x to [0, viewportWidth - dialogWidth]", () => {
    expect(clampPosition(-50, 300, 1000, 800).x).toBe(0);
    expect(clampPosition(999, 300, 1000, 800).x).toBe(1000 - DIALOG_WIDTH); // 640
  });

  it("clamps y to [TOP_OFFSET, viewportHeight - height]", () => {
    expect(clampPosition(100, 0, 1000, 800).y).toBe(TOP_OFFSET);
  });

  it("uses default height min(85vh, 600) for the y max bound", () => {
    // vh=800 -> h=600 -> maxY = max(80, 800-600) = 200
    expect(clampPosition(100, 1000, 1000, 800).y).toBe(200);
  });

  it("respects an explicit dialogHeight", () => {
    // h=100 -> maxY = max(80, 800-100) = 700
    expect(clampPosition(100, 750, 1000, 800, 100).y).toBe(700);
    expect(clampPosition(100, 500, 1000, 800, 100).y).toBe(500);
  });
});

describe("snapDockPosition", () => {
  it("snaps to the top edge when nearest", () => {
    const snapped = snapDockPosition(500, 90, B);
    expect(snapped.edge).toBe("top");
    expect(snapped.y).toBe(B.top + 12); // pad
  });

  it("snaps to the bottom edge when nearest", () => {
    const snapped = snapDockPosition(500, 570, B);
    expect(snapped.edge).toBe("bottom");
    expect(snapped.y).toBe(B.top + B.height - 12 - 26); // pad + pill height
  });

  it("snaps to the left edge when nearest", () => {
    const snapped = snapDockPosition(105, 550, B);
    expect(snapped.edge).toBe("left");
    expect(snapped.x).toBe(B.left + 12);
  });

  it("snaps to the right edge when nearest", () => {
    const snapped = snapDockPosition(895, 330, B);
    expect(snapped.edge).toBe("right");
    expect(snapped.x).toBe(B.left + B.width - 12 - 26); // pad + vertical pill width
  });

  it("keeps the perpendicular position clamped inside the edge", () => {
    // Near-top point whose pill would overhang the left edge: x clamps to left+pad.
    const snapped = snapDockPosition(105, 82, B);
    expect(snapped.edge).toBe("top");
    expect(snapped.x).toBe(B.left + 12);

    // Near-left point dragged past the bottom clamp: y clamps to bottom limit.
    const snappedLeft = snapDockPosition(105, 550, B);
    expect(snappedLeft.edge).toBe("left");
    expect(snappedLeft.y).toBe(B.top + B.height - 12 - 48); // pad + vertical pill height
  });

  it("keeps in-range perpendicular positions untouched", () => {
    expect(snapDockPosition(500, 90, B).x).toBe(460); // x - horizontalPillW/2 stays within bounds
  });
});

describe("clampDockRaw", () => {
  it("leaves positions inside the bounds untouched", () => {
    expect(clampDockRaw(500, 300, B)).toEqual({ x: 500, y: 300 });
  });

  it("clamps outside positions to bounds minus pill size", () => {
    expect(clampDockRaw(0, 0, B)).toEqual({ x: B.left, y: B.top });
    expect(clampDockRaw(2000, 2000, B)).toEqual({
      x: B.left + B.width - 36,
      y: B.top + B.height - 36,
    });
  });
});

describe("hexAlphaToColorOpacity", () => {
  it("parses #RRGGBBAA into color + rounded opacity", () => {
    expect(hexAlphaToColorOpacity("#fd7e1480")).toEqual({ color: "#fd7e14", opacity: 0.5 }); // 128/255 ≈ 0.502
    expect(hexAlphaToColorOpacity("#fd7e14ff")).toEqual({ color: "#fd7e14", opacity: 1 });
  });

  it("accepts input without the # prefix", () => {
    expect(hexAlphaToColorOpacity("ffa94dab")).toEqual({ color: "#ffa94d", opacity: 0.67 }); // 171/255 ≈ 0.671
  });

  it("preserves the fallback opacity when no alpha channel is present", () => {
    expect(hexAlphaToColorOpacity("#fd7e14", 0.25)).toEqual({ color: "#fd7e14", opacity: 0.25 });
    expect(hexAlphaToColorOpacity("#fd7e14")).toEqual({ color: "#fd7e14", opacity: 1 });
  });
});

describe("colorOpacityToHexAlpha", () => {
  it("appends a two-digit alpha channel", () => {
    expect(colorOpacityToHexAlpha("#fd7e14", 1)).toBe("#fd7e14ff"); // 255 -> "ff"
    expect(colorOpacityToHexAlpha("#fd7e14", 0)).toBe("#fd7e1400"); // 0 -> "00"
    expect(colorOpacityToHexAlpha("#fd7e14", 0.5)).toBe("#fd7e1480"); // round(127.5)=128 -> "80"
  });
});


// A minimal CustomTheme-shaped object for the contrast tests (only the fields
// they read). Cast via Partial<CustomTheme> where needed.
function makeTheme(overrides: Record<string, { color: string; opacity: number; gradientTo?: string | null; gradientAngle?: number }>): CustomTheme {
  const base: Record<string, { color: string; opacity: number; gradientTo?: string | null; gradientAngle?: number }> = {};
  for (const m of THEME_COLOR_META) base[m.key] = { color: m.defaultColor, opacity: m.defaultOpacity };
  return { ...base, ...overrides } as unknown as CustomTheme;
}


// ---------------------------------------------------------------------------
//  isGradientOn
// ---------------------------------------------------------------------------

describe("isGradientOn", () => {
  const slot = (gradientTo: string | null | undefined) =>
    ({ color: "#000", opacity: 1, gradientTo }) as import("./types").CustomThemeColor;

  it("returns true for a valid 6-digit hex color", () => {
    expect(isGradientOn(slot("#ff00aa"))).toBe(true);
  });

  it("returns true for a 6-digit hex without #", () => {
    expect(isGradientOn(slot("ff00aa"))).toBe(true);
  });

  it("returns false when gradientTo is null", () => {
    expect(isGradientOn(slot(null))).toBe(false);
  });

  it("returns false when gradientTo is empty string", () => {
    expect(isGradientOn(slot(""))).toBe(false);
  });

  it("returns false for a short hex value", () => {
    expect(isGradientOn(slot("#fff"))).toBe(false);
  });

  it("returns false for non-hex characters", () => {
    expect(isGradientOn(slot("#gggggg"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
//  normalizeGradientEnd
// ---------------------------------------------------------------------------

describe("normalizeGradientEnd", () => {
  it("adds a # prefix if missing", () => {
    expect(normalizeGradientEnd("ff0000")).toBe("#ff0000");
  });

  it("preserves an existing # prefix", () => {
    expect(normalizeGradientEnd("#ff0000")).toBe("#ff0000");
  });

  it("truncates to 7 characters", () => {
    expect(normalizeGradientEnd("#ff0000aa")).toBe("#ff0000");
  });

  it("handles a single character input", () => {
    expect(normalizeGradientEnd("a")).toBe("#a");
  });
});

// ---------------------------------------------------------------------------
//  galleryPublishError
// ---------------------------------------------------------------------------

describe("galleryPublishError", () => {
  it("returns null when both fields are non-blank", () => {
    expect(galleryPublishError("Ada", "ada")).toBeNull();
  });

  it("returns null when fields have surrounding whitespace", () => {
    expect(galleryPublishError(" Ada ", " ada ")).toBeNull();
  });

  it("returns an error when firstName is blank", () => {
    expect(typeof galleryPublishError("", "ada")).toBe("string");
  });

  it("returns an error when username is blank", () => {
    expect(typeof galleryPublishError("Ada", "")).toBe("string");
  });

  it("returns an error when both are blank", () => {
    expect(typeof galleryPublishError("", "")).toBe("string");
  });
});

// ---------------------------------------------------------------------------
//  classifyThemeApiError
// ---------------------------------------------------------------------------

describe("classifyThemeApiError", () => {
  const res = (status: number) =>
    new Response(null, { status }) as Response;

  const json = (error?: string) =>
    error ? ({ error } as Record<string, unknown>) : (null as unknown as Record<string, unknown>);

  it("returns ok: true for a 200", () => {
    expect(classifyThemeApiError(res(200), json())).toEqual({ ok: true });
  });

  it("returns ok: false with server error message for a 400", () => {
    const result = classifyThemeApiError(res(400), json("Name required"));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.description).toBe("Name required");
    }
  });

  it("falls back to status-based message when json has no error field", () => {
    const result = classifyThemeApiError(res(500), json());
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.description).toContain("500");
    }
  });

  it("handles null json body", () => {
    const result = classifyThemeApiError(res(403), null as unknown as Record<string, unknown>);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.description).toContain("403");
    }
  });
});

// ─── contrast pairs (T-215 / #514) ─────────────────────────────────────────

it("slotContrast measures a text slot against its own surface", () => {
  const theme = makeTheme({
    defaultText: { color: "#ffffff", opacity: 1 },
    background: { color: "#000000", opacity: 1 },
  });
  const measured = slotContrast(theme, "defaultText");
  expect(measured?.against).toBe("background");
  expect(measured?.target).toBe(4.5);
  expect(measured?.ratio).toBeCloseTo(21, 5);

  // Folder text is judged against the folder body, never the canvas behind it.
  const folder = makeTheme({
    folderText: { color: "#000000", opacity: 1 },
    folderBg: { color: "#ffffff", opacity: 1 },
  });
  expect(slotContrast(folder, "folderText")?.against).toBe("folderBg");

  // Non-text pairs carry the 3:1 threshold (WCAG 1.4.11).
  expect(slotContrast(makeTheme({}), "folderIcon")?.target).toBe(3);

  // Slots with no meaningful counterpart report nothing (no chip rendered).
  expect(slotContrast(makeTheme({}), "background")).toBeNull();
  expect(slotContrast(makeTheme({}), "itemHover")).toBeNull();
});

// ─── contrast as PAINTED (T-248) ─────────────────────────────────────────
// A card body is a tint over the canvas, never the opaque accent swatch. The
// old model measured the swatch: it called light text on a dark card ~1.2:1
// and "Fix" darkened it into the very ink you could no longer read.

it("slotContrast measures the card as painted, not the opaque swatch", () => {
  const theme = makeTheme({
    background: { color: "#0a0a0b", opacity: 1 },
    folderBg: { color: "#22d3ee", opacity: 0.15 },
    folderText: { color: "#67e8f9", opacity: 1 },
  });
  const measured = slotContrast(theme, "folderText")!;
  // Against the opaque accent this text reads ~1.2:1; on the card it is fine.
  expect(measured.ratio).toBeGreaterThan(4.5);
  expect(measured.surface).not.toBe("#22d3ee");
  // Nothing to repair for text that is already legible where it is drawn.
  expect(fixSlotContrast(theme, "folderText")!.color).toBe("#67e8f9");
});

it("fixSlotContrast repairs real failures by lightening away from the card", () => {
  const theme = makeTheme({
    background: { color: "#0a0a0b", opacity: 1 },
    folderBg: { color: "#22d3ee", opacity: 0.15 },
    folderText: { color: "#1e293b", opacity: 1 }, // dark slate on a dark card
  });
  const low = slotContrast(theme, "folderText")!;
  expect(low.ratio).toBeLessThan(4.5);

  const fix = fixSlotContrast(theme, "folderText")!;
  expect(fix.reached).toBe(true);
  expect(fix.ratio).toBeGreaterThanOrEqual(4.5);
  const rgb = hexToRgb(fix.color)!;
  const before = hexToRgb("#1e293b")!;
  expect(rgb.r + rgb.g + rgb.b).toBeGreaterThan(before.r + before.g + before.b); // lightened
});

it("cardSurface averages a gradient body and composites over the canvas", () => {
  const flat = makeTheme({
    background: { color: "#000000", opacity: 1 },
    fileBg: { color: "#000000", opacity: 0.5 },
  });
  expect(cardSurface(flat, "fileBg")).toBe("#000000");

  const gradient = makeTheme({
    background: { color: "#000000", opacity: 1 },
    fileBg: { color: "#000000", opacity: 1, gradientTo: "#ffffff" },
  });
  expect(cardSurface(gradient, "fileBg")).toBe("#808080"); // endpoints averaged
});

it("levelSlotContrast reports the ink the card actually draws (T-385)", () => {
  const base = makeTheme({ folderText: { color: "#ffffff", opacity: 1 } });
  // Unset level: nothing to report, the flat body's own chip covers it.
  expect(levelSlotContrast(base, "folder", 1)).toBeNull();

  const dark: CustomTheme = {
    ...makeTheme({
      background: { color: "#000000", opacity: 1 },
      folderText: { color: "#ffffff", opacity: 1 },
    }),
    cardBgByLevel: { folder: [null, { color: "#000000", opacity: 1 }] },
  };
  const good = levelSlotContrast(dark, "folder", 1);
  expect(good?.against).toBe("folderBg");
  expect(good?.target).toBe(4.5);
  expect(good?.ratio).toBeGreaterThanOrEqual(4.5);

  // White text on a white body: the flat token fails, so the card's ink is
  // repaired (see deriveCardInk) and the badge reports the repaired ratio, not
  // the raw 1:1 the user would have seen before T-385.
  const washed: CustomTheme = {
    ...makeTheme({
      background: { color: "#000000", opacity: 1 },
      folderText: { color: "#ffffff", opacity: 1 },
    }),
    cardBgByLevel: { folder: [null, { color: "#ffffff", opacity: 1 }] },
  };
  expect(levelSlotContrast(washed, "folder", 1)?.ratio).toBeGreaterThanOrEqual(4.5);
});

it("levelSlotContrast measures a generated level while auto is on (T-410)", () => {
  const auto: CustomTheme = {
    ...makeTheme({
      background: { color: "#000000", opacity: 1 },
      folderText: { color: "#ffffff", opacity: 1 },
      folderBg: { color: "#ff8800", opacity: 0.4 },
    }),
    cardBgByLevel: { auto: true },
  };
  const measured = levelSlotContrast(auto, "folder", 2);
  expect(measured).not.toBeNull();
  expect(measured!.ratio).toBeGreaterThanOrEqual(4.5);
});
