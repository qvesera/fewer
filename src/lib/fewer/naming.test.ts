import { describe, expect, test } from "bun:test";
import type { TreeEntry } from "./types";
import {
  collapseSiblingFrames,
  emptyCollapseSummary,
  frameBadgeText,
  frameRangeLabel,
  frameSummaryNote,
  frameTooltip,
  mergeCollapseSummary,
  padFrame,
  parseFrameName,
  parsePlaceholderToken,
  parseShotPrefix,
  parseVersionToken,
  versionRuns,
} from "./naming";

const file = (name: string, size = 1): TreeEntry => ({ name, type: "file", size });
const frames = (n: number, from = 1) =>
  Array.from({ length: n }, (_, i) => file(`shot.${String(from + i).padStart(4, "0")}.exr`, 10));

describe("parseFrameName", () => {
  test("reads a padded frame token after a separator", () => {
    expect(parseFrameName("shot.0001.exr")).toEqual({
      base: "shot",
      separator: ".",
      extension: "exr",
      frame: 1,
      width: 4,
      kind: "frame",
    });
    expect(parseFrameName("tex_0012.png")?.frame).toBe(12);
    expect(parseFrameName("plate-0042.jpg")?.base).toBe("plate");
  });

  test("a stem that is only the number is a frame too", () => {
    expect(parseFrameName("0001.exr")).toMatchObject({ base: "", frame: 1, width: 4 });
  });

  test("a number glued to a letter is not a frame (S01E01, image2)", () => {
    expect(parseFrameName("S01E01.mkv")).toBeNull();
    expect(parseFrameName("image2.png")).toBeNull();
  });

  test("a trailing v### token is a version, never a frame", () => {
    expect(parseFrameName("comp_v001.exr")).toBeNull();
    expect(parseFrameName("comp_V12.nk")).toBeNull();
  });

  test("a UDIM tile token (1001..1099, four digits) is kind udim", () => {
    expect(parseFrameName("tex.1001.exr")).toMatchObject({ base: "tex", frame: 1001, kind: "udim" });
    expect(parseFrameName("tex.1099.exr")).toMatchObject({ frame: 1099, kind: "udim" });
    // 1000 and 1100 are outside the UDIM range; 3 digits never is one.
    expect(parseFrameName("tex.1000.exr")).toMatchObject({ kind: "frame" });
    expect(parseFrameName("tex.1100.exr")).toMatchObject({ kind: "frame" });
  });

  test("a version token in the base is kept in the base", () => {
    expect(parseFrameName("shot_0010_comp_v001.1001.exr")).toMatchObject({
      base: "shot_0010_comp_v001",
      frame: 1001,
      kind: "udim",
    });
  });

  test("names without a number, or with a placeholder, parse as null", () => {
    expect(parseFrameName("shot.####.exr")).toBeNull();
    expect(parseFrameName("shot.%04d.exr")).toBeNull();
    expect(parseFrameName("readme.md")).toBeNull();
  });
});

describe("parsePlaceholderToken", () => {
  test("reads #### and %04d widths", () => {
    expect(parsePlaceholderToken("shot.####.exr")).toEqual({ width: 4, text: "####", index: 5 });
    expect(parsePlaceholderToken("shot.%04d.exr")).toEqual({ width: 4, text: "%04d", index: 5 });
    expect(parsePlaceholderToken("shot.%d.exr")).toEqual({ width: 1, text: "%d", index: 5 });
  });

  test("no placeholder, no token", () => {
    expect(parsePlaceholderToken("shot.0001.exr")).toBeNull();
  });
});

describe("parseVersionToken", () => {
  test("the last v### token wins", () => {
    expect(parseVersionToken("shot_v001.exr")).toEqual({ version: 1, width: 3, text: "v001", index: 5 });
    expect(parseVersionToken("shot_v001_comp_v012.nk")?.version).toBe(12);
  });

  test("no token, or a v glued to letters, is null", () => {
    expect(parseVersionToken("shot.exr")).toBeNull();
    expect(parseVersionToken("logo.svg")).toBeNull();
    expect(parseVersionToken("myVersion.exr")).toBeNull();
  });
});

describe("parseShotPrefix", () => {
  test("reads sq/ep and sh/sc prefixes", () => {
    expect(parseShotPrefix("sq010_sh020_comp_v001.nk")).toEqual({ sequence: "sq010", shot: "sh020" });
    expect(parseShotPrefix("EP02_SQ010_SH020.exr")).toEqual({ sequence: "ep02", shot: "sh020" });
    expect(parseShotPrefix("sh030_anim.ma")).toEqual({ shot: "sh030" });
  });

  test("a word starting with sh is not a shot token", () => {
    expect(parseShotPrefix("shot_0010_comp.exr")).toBeNull();
  });
});

describe("range labels and badges", () => {
  test("pads to the written width", () => {
    expect(padFrame(7, 4)).toBe("0007");
    expect(frameRangeLabel(1, 48, 4)).toBe("0001-0048");
    expect(frameRangeLabel(1001, 1048, 4)).toBe("1001-1048");
    expect(frameRangeLabel(5, 5, 1)).toBe("5");
  });

  test("badge says frames or tiles, and calls out gaps", () => {
    const seq = {
      kind: "frame" as const,
      start: 1,
      end: 48,
      count: 48,
      missing: [],
      width: 4,
    };
    expect(frameBadgeText(seq)).toBe("48 frames");
    expect(frameBadgeText({ ...seq, count: 46, missing: [10, 11] })).toBe("46 frames, 2 missing");
    expect(frameBadgeText({ ...seq, kind: "udim", start: 1001, end: 1006, count: 6 })).toBe("6 tiles");
    expect(frameTooltip({ ...seq, count: 2, end: 3, missing: [2] })).toContain("0001-0003");
    expect(frameTooltip({ ...seq, count: 2, end: 3, missing: [2] })).toContain("Missing 2.");
  });
});
describe("collapseSiblingFrames", () => {
  test("collapses a padded frame sequence into one entry with summed size", () => {
    const { entries, groups } = collapseSiblingFrames(frames(4));
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      name: "shot.0001-0004.exr",
      type: "file",
      size: 40,
      frames: { kind: "frame", start: 1, end: 4, count: 4, missing: [], width: 4 },
    });
    expect(groups).toHaveLength(1);
    expect(groups[0].members.map((m) => m.name)).toEqual([
      "shot.0001.exr",
      "shot.0002.exr",
      "shot.0003.exr",
      "shot.0004.exr",
    ]);
  });

  test("one frame is not a sequence", () => {
    const { entries, groups } = collapseSiblingFrames([file("shot.0001.exr")]);
    expect(groups).toHaveLength(0);
    expect(entries).toHaveLength(1);
  });

  test("a gap is allowed and recorded in missing", () => {
    const list = [file("shot.0001.exr"), file("shot.0002.exr"), file("shot.0004.exr")];
    const { entries } = collapseSiblingFrames(list);
    expect(entries).toHaveLength(1);
    expect(entries[0].frames).toEqual({
      kind: "frame",
      start: 1,
      end: 4,
      count: 3,
      missing: [3],
      width: 4,
    });
    expect(entries[0].name).toBe("shot.0001-0004.exr");
  });

  test("too sparse is not a sequence (spread out numbers stay separate)", () => {
    const { entries, groups } = collapseSiblingFrames([
      file("shot.0001.exr"),
      file("shot.0010.exr"),
    ]);
    expect(groups).toHaveLength(0);
    expect(entries).toHaveLength(2);
  });

  test("UDIM tiles collapse as tiles", () => {
    const list = [file("tex.1001.exr"), file("tex.1002.exr"), file("tex.1003.exr")];
    const { entries, groups } = collapseSiblingFrames(list);
    expect(entries).toHaveLength(1);
    expect(entries[0].name).toBe("tex.1001-1003.exr");
    expect(entries[0].frames).toMatchObject({ kind: "udim", count: 3 });
    expect(groups[0].kind).toBe("udim");
  });

  test("different extensions or bases never merge", () => {
    const list = [
      file("shot.0001.exr"),
      file("shot.0002.exr"),
      file("shot.0001.png"),
      file("shot.0002.png"),
      file("plate.0001.exr"),
    ];
    const { entries } = collapseSiblingFrames(list);
    const names = entries.map((e) => e.name);
    expect(names).toContain("shot.0001-0002.exr");
    expect(names).toContain("shot.0001-0002.png");
    expect(names).toContain("plate.0001.exr");
  });

  test("versions are not frames: comp_v001/v002 stay two entries", () => {
    const { entries, groups } = collapseSiblingFrames([
      file("comp_v001.exr"),
      file("comp_v002.exr"),
    ]);
    expect(groups).toHaveLength(0);
    expect(entries).toHaveLength(2);
  });

  test("icon sizes and episode names are not sequences", () => {
    const iconSizes = collapseSiblingFrames([file("mark-512.png"), file("mark-1024.png")]);
    expect(iconSizes.groups).toHaveLength(0);
    const episodes = collapseSiblingFrames([file("S01E01.mkv"), file("S01E02.mkv")]);
    expect(episodes.groups).toHaveLength(0);
  });

  test("a long contiguous unpadded run collapses even though widths grow", () => {
    const list = Array.from({ length: 12 }, (_, i) => file(`render_${i + 1}.exr`));
    const { entries } = collapseSiblingFrames(list);
    expect(entries).toHaveLength(1);
    expect(entries[0].name).toBe("render_01-12.exr");
    expect(entries[0].frames).toMatchObject({ start: 1, end: 12, count: 12, width: 2 });
  });

  test("folders, symlinks and expanded archives are never collapsed", () => {
    const folder: TreeEntry = { name: "shot.0001.exr", type: "folder", children: [] };
    const link: TreeEntry = {
      name: "shot.0002.exr",
      type: "file",
      size: 1,
      symlink: { target: "a", resolvedPath: "/a", insideTree: true, followed: false },
    };
    const archive = { ...file("shot.0003.exr"), isArchive: true } as TreeEntry;
    const { entries, groups } = collapseSiblingFrames([folder, link, archive]);
    expect(groups).toHaveLength(0);
    expect(entries).toHaveLength(3);
  });

  test("the collapsed entry keeps its first member's slot and other files stay put", () => {
    const list = [
      file("notes.txt"),
      file("shot.0001.exr"),
      file("shot.0002.exr"),
      file("readme.md"),
    ];
    const { entries } = collapseSiblingFrames(list);
    expect(entries.map((e) => e.name)).toEqual(["notes.txt", "shot.0001-0002.exr", "readme.md"]);
  });
});

describe("versions and the import summary", () => {
  test("versionRuns reports gaps between the lowest and highest version", () => {
    const runs = versionRuns(["comp_v001.exr", "comp_v003.exr", "comp_v004.exr", "other.exr"]);
    expect(runs).toHaveLength(1);
    expect(runs[0].versions).toEqual([1, 3, 4]);
    expect(runs[0].missing).toEqual([2]);
    expect(versionRuns(["comp_v001.exr", "comp_v002.exr"])[0].missing).toEqual([]);
  });

  test("the summary note reports sequences, gaps and version gaps", () => {
    const summary = emptyCollapseSummary();
    const { groups } = collapseSiblingFrames([
      file("shot.0001.exr"),
      file("shot.0002.exr"),
      file("shot.0004.exr"),
    ]);
    mergeCollapseSummary(summary, groups);
    summary.versionGaps = 1;
    const note = frameSummaryNote(summary);
    expect(note?.title).toBe("Frame sequences collapsed");
    expect(note?.description).toContain("3 files shown as 1 sequence card");
    expect(note?.description).toContain("1 with gaps");
    expect(note?.description).toContain("1 version gap");
    expect(note?.description).toContain("shot.0001-0004.exr");
  });

  test("no sequences means no note", () => {
    expect(frameSummaryNote(undefined)).toBeNull();
    expect(frameSummaryNote(emptyCollapseSummary())).toBeNull();
  });
});

