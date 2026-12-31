import { describe, expect, test } from "bun:test";
import { categorizeByExtension, getFileExtension } from "./categorize";
import { CATEGORY_META, FILE_CATEGORIES } from "./categoryMeta";
import { CATEGORY_ICON } from "./nodeVisuals";
import type { FileCategory } from "./types";

describe("categorizeByExtension: studio buckets (T-003)", () => {
  const cases: [string, FileCategory][] = [
    // geometry
    ["usd", "geo"],
    ["usda", "geo"],
    ["usdc", "geo"],
    ["usdz", "geo"],
    ["fbx", "geo"],
    ["obj", "geo"],
    ["gltf", "geo"],
    ["glb", "geo"],
    ["bgeo", "geo"],
    // textures
    ["exr", "texture"],
    ["tif", "texture"],
    ["tiff", "texture"],
    ["psd", "texture"],
    ["tx", "texture"],
    ["rat", "texture"],
    ["sbsar", "texture"],
    ["mtlx", "texture"],
    ["hdr", "texture"],
    // caches
    ["vdb", "cache"],
    ["abc", "cache"],
    ["sim", "cache"],
    // scenes
    ["hip", "scene"],
    ["hipnc", "scene"],
    ["hiplc", "scene"],
    ["nk", "scene"],
    ["ma", "scene"],
    ["mb", "scene"],
    ["blend", "scene"],
    ["max", "scene"],
    ["c4d", "scene"],
    ["aep", "scene"],
    // editorial
    ["edl", "editorial"],
    ["ale", "editorial"],
    ["otio", "editorial"],
    ["otioz", "editorial"],
    ["rv", "editorial"],
    ["aaf", "editorial"],
    // audio
    ["wav", "audio"],
    ["mp3", "audio"],
    ["flac", "audio"],
    ["ogg", "audio"],
    ["aif", "audio"],
    ["aiff", "audio"],
    ["m4a", "audio"],
  ];

  for (const [ext, expected] of cases) {
    test(`.${ext} is ${expected}`, () => {
      expect(categorizeByExtension(ext)).toBe(expected);
    });
  }

  test("audio no longer falls under media, and video still does", () => {
    expect(categorizeByExtension("wav")).not.toBe("media");
    expect(categorizeByExtension("mp4")).toBe("media");
    expect(categorizeByExtension("mov")).toBe("media");
  });

  test("bare web-dev buckets are unchanged", () => {
    expect(categorizeByExtension("ts")).toBe("code");
    expect(categorizeByExtension("png")).toBe("image");
    expect(categorizeByExtension("md")).toBe("document");
    expect(categorizeByExtension("zip")).toBe("archive");
    expect(categorizeByExtension("csv")).toBe("data");
    expect(categorizeByExtension("exe")).toBe("binary");
    expect(categorizeByExtension("log")).toBe("text");
    expect(categorizeByExtension("")).toBe("text");
    expect(categorizeByExtension("nope-not-an-ext")).toBe("text");
  });

  test("extensions compare case-insensitively and ignore a leading dot", () => {
    expect(categorizeByExtension("USD")).toBe("geo");
    expect(categorizeByExtension(".EXR")).toBe("texture");
    expect(categorizeByExtension(".Nk")).toBe("scene");
  });

  test("getFileExtension feeds categorizeByExtension", () => {
    expect(categorizeByExtension(getFileExtension("shot_0010_comp_v001.exr"))).toBe("texture");
    expect(categorizeByExtension(getFileExtension("hero_geo.usdc"))).toBe("geo");
  });
});

describe("category taxonomy stays in lockstep", () => {
  test("every FileCategory has meta, an icon and a stable display order", () => {
    expect([...FILE_CATEGORIES].sort()).toEqual(
      Object.keys(CATEGORY_ICON).sort() as FileCategory[],
    );
    expect([...FILE_CATEGORIES].sort()).toEqual(
      Object.keys(CATEGORY_META).sort() as FileCategory[],
    );
    for (const cat of FILE_CATEGORIES) {
      expect(CATEGORY_META[cat]?.label.length).toBeGreaterThan(0);
      expect(CATEGORY_META[cat]?.color.length).toBeGreaterThan(0);
      expect(CATEGORY_ICON[cat]).toBeTruthy();
    }
  });

  test("the studio buckets are part of the taxonomy", () => {
    for (const cat of ["geo", "texture", "cache", "scene", "editorial", "audio"]) {
      expect(FILE_CATEGORIES).toContain(cat as FileCategory);
    }
  });

  test("category labels are unique", () => {
    const labels = FILE_CATEGORIES.map((c) => CATEGORY_META[c].label);
    expect(new Set(labels).size).toBe(labels.length);
  });
});
