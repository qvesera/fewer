import { describe, expect, test } from "bun:test";
import { DEFAULT_IMPORT_OPTIONS, type ImportOptions } from "./importOptions";
import {
  MAX_IMPORT_PROFILES,
  MAX_PROFILE_NAME_LEN,
  buildCustomProfile,
  buildImportProfileDocument,
  customProfileId,
  importProfileDocumentFilename,
  mergeImportProfiles,
  parseImportProfileDocument,
  sanitizeImportProfiles,
  sanitizeProfileOptions,
  type CustomImportProfile,
  type NamedImportProfile,
} from "./importProfileDoc";
import { applyProfile } from "./importProfiles";

const opts = (over: Partial<ImportOptions> = {}): ImportOptions => ({
  ...DEFAULT_IMPORT_OPTIONS,
  ...over,
});

const named = (over: Partial<NamedImportProfile> = {}): NamedImportProfile => ({
  name: "My profile",
  options: { maxDepth: 8 },
  ignoreFolders: ["cache"],
  ignoreFiles: ["*.bak"],
  ...over,
});

const saved = (id: string, over: Partial<CustomImportProfile> = {}): CustomImportProfile => ({
  ...named(),
  id,
  ...over,
});

/** 100 patterns of ~120 chars: one profile's ignore list alone is ~12k of JSON. */
const heavyFolders = (tag: string): string[] =>
  Array.from({ length: 100 }, (_, i) => `${tag}${i}-${"x".repeat(110)}`);

describe("customProfileId", () => {
  test("mints a prefixed, lowercase slug", () => {
    expect(customProfileId(() => "AbC-123")).toBe("custom:abc-123");
  });

  test("strips punctuation and never returns an empty id", () => {
    expect(customProfileId(() => "my profile!!")).toBe("custom:myprofile");
    expect(customProfileId(() => "!!!")).toBe("custom:profile");
  });
});

describe("sanitizeProfileOptions", () => {
  test("keeps only real base settings and drops unknown keys", () => {
    const clean = sanitizeProfileOptions({
      maxDepth: 7,
      includeHidden: true,
      symlinks: "follow",
      profile: "unity",
      ignoreFolders: ["Library"],
      bogus: 1,
    });
    expect(clean).toEqual({ maxDepth: 7, includeHidden: true, symlinks: "follow" });
  });

  test("clamps depths and the archive limit, rounds numbers", () => {
    expect(sanitizeProfileOptions({ maxDepth: 99 }).maxDepth).toBe(10);
    expect(sanitizeProfileOptions({ maxDepth: -3 }).maxDepth).toBe(0);
    expect(sanitizeProfileOptions({ displayMaxDepth: 3.6 }).displayMaxDepth).toBe(4);
    expect(sanitizeProfileOptions({ archiveReadLimitMb: 1 }).archiveReadLimitMb).toBe(8);
    expect(sanitizeProfileOptions({ archiveReadLimitMb: "not a number" })).toEqual({});
  });

  test("rejects wrong-typed values", () => {
    expect(
      sanitizeProfileOptions({
        includeHidden: "yes",
        maxDepth: "deep",
        symlinks: "teleport",
        extensions: "ts,js",
      }),
    ).toEqual({});
  });

  test("cleans and caps extensions", () => {
    const clean = sanitizeProfileOptions({
      extensions: [".TS", "ts", " ts ", "", 5, "tsx"],
    });
    expect(clean.extensions).toEqual(["ts", "tsx"]);
    const many = Array.from({ length: 80 }, (_, i) => `e${i}`);
    expect(sanitizeProfileOptions({ extensions: many }).extensions).toHaveLength(60);
  });

  test("a non-object is an empty override set", () => {
    expect(sanitizeProfileOptions(null)).toEqual({});
    expect(sanitizeProfileOptions([])).toEqual({});
    expect(sanitizeProfileOptions("x")).toEqual({});
  });
});

describe("buildCustomProfile", () => {
  test("captures the form and materialises the active built-in's ignores", () => {
    const profile = buildCustomProfile(
      "Unity setup",
      opts({ profile: "unity", maxDepth: 7, ignoreFolders: ["MyNoise"], ignoreFiles: ["*.orig"] }),
      "custom:u1",
    );
    expect(profile.name).toBe("Unity setup");
    expect(profile.options.maxDepth).toBe(7);
    // Unity's own list comes along, plus the form's extra.
    expect(profile.ignoreFolders).toContain("Library");
    expect(profile.ignoreFolders).toContain("MyNoise");
    expect(profile.ignoreFiles).toEqual(["*.orig"]);
  });

  test("the vault's unconditional skips are captured as ignores too", () => {
    const profile = buildCustomProfile("Notes", opts({ profile: "obsidian" }), "custom:o1");
    expect(profile.ignoreFolders).toEqual([".obsidian", ".trash"]);
  });

  test("a custom id active adds no built-in list of its own", () => {
    const profile = buildCustomProfile(
      "Mine",
      opts({ profile: "custom:old", ignoreFolders: ["tmp"] }),
      "custom:new",
    );
    expect(profile.ignoreFolders).toEqual(["tmp"]);
  });

  test("names default and are capped", () => {
    expect(buildCustomProfile("   ", opts(), "custom:a").name).toBe("Untitled profile");
    expect(buildCustomProfile("x".repeat(200), opts(), "custom:a").name).toHaveLength(
      MAX_PROFILE_NAME_LEN,
    );
  });
});

describe("sanitizeImportProfiles", () => {
  test("keeps valid ids, mints missing ones and never repeats an id", () => {
    const list = sanitizeImportProfiles(
      [saved("custom:one"), saved("custom:one", { name: "Copy" }), { name: "No id" }],
      { makeId: () => "custom:fixed" },
    );
    const ids = list.map((p) => p.id);
    expect(ids[0]).toBe("custom:one");
    // A duplicate id is re-minted, and a second mint of the same generator is suffixed.
    expect(ids).toEqual(["custom:one", "custom:fixed", "custom:fixed-2"]);
  });

  test("a non-array or junk entries come back as an empty list", () => {
    expect(sanitizeImportProfiles(null)).toEqual([]);
    expect(sanitizeImportProfiles([null, 5, "x"])).toEqual([]);
  });

  test("caps the count", () => {
    const many = Array.from({ length: MAX_IMPORT_PROFILES + 5 }, (_, i) =>
      saved(`custom:p${i}`, { name: `P${i}` }),
    );
    expect(sanitizeImportProfiles(many, { makeId: () => "custom:x" })).toHaveLength(
      MAX_IMPORT_PROFILES,
    );
  });

  test("drops trailing profiles past the payload budget unless told not to", () => {
    // One profile with 100 x 120-char patterns is ~12k chars of JSON, so three
    // of them overflow the 32k budget and only two survive the trim.
    const heavy = Array.from({ length: 6 }, (_, i) =>
      saved(`custom:h${i}`, { name: `H${i}`, ignoreFolders: heavyFolders(`h${i}`) }),
    );
    const trimmed = sanitizeImportProfiles(heavy, { makeId: () => "custom:x" });
    expect(trimmed).toHaveLength(2);
    const kept = sanitizeImportProfiles(heavy, { makeId: () => "custom:x", enforceBudget: false });
    expect(kept).toHaveLength(heavy.length);
  });
});

describe("share document", () => {
  test("build wraps the profile with kind and version", () => {
    const doc = buildImportProfileDocument(saved("custom:one"));
    expect(doc).toMatchObject({
      kind: "fewer-import-profile",
      version: 1,
      name: "My profile",
      ignoreFolders: ["cache"],
      ignoreFiles: ["*.bak"],
      options: { maxDepth: 8 },
    });
  });

  test("parse round-trips a built document", () => {
    const doc = buildImportProfileDocument(saved("custom:one"));
    const result = parseImportProfileDocument(JSON.parse(JSON.stringify(doc)));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.profile).toEqual({
      name: "My profile",
      options: { maxDepth: 8 },
      ignoreFolders: ["cache"],
      ignoreFiles: ["*.bak"],
    });
  });

  test("parse refuses a wrong kind, a bad version, a non-object and junk", () => {
    expect(parseImportProfileDocument({ kind: "fewer-rules", version: 1 }).ok).toBe(false);
    expect(parseImportProfileDocument({ kind: "fewer-import-profile", version: 9 }).ok).toBe(false);
    expect(parseImportProfileDocument([]).ok).toBe(false);
    expect(parseImportProfileDocument("nope").ok).toBe(false);
  });

  test("parse refuses an oversized document", () => {
    const huge = {
      kind: "fewer-import-profile",
      version: 1,
      name: "Huge",
      options: {},
      ignoreFolders: [],
      ignoreFiles: [],
      pad: "x".repeat(40_000),
    };
    expect(parseImportProfileDocument(huge).ok).toBe(false);
  });

  test("the download filename slugs the profile name", () => {
    expect(importProfileDocumentFilename("My Pipeline v2!")).toBe(
      "fewer-import-profile-my-pipeline-v2.json",
    );
    expect(importProfileDocumentFilename("   ")).toBe("fewer-import-profile-profile.json");
  });
});

describe("mergeImportProfiles", () => {
  test("adds a new profile and is idempotent on a second import", () => {
    const first = mergeImportProfiles([], [named()], { makeId: () => "custom:m1" });
    expect(first.added).toBe(1);
    expect(first.profiles[0].id).toBe("custom:m1");
    const second = mergeImportProfiles(first.profiles, [named()], { makeId: () => "custom:m2" });
    expect(second.added).toBe(0);
    expect(second.profiles).toHaveLength(1);
  });

  test("keeps both when the same name has different settings", () => {
    const merged = mergeImportProfiles([saved("custom:a")], [named({ options: { maxDepth: 3 } })], {
      makeId: () => "custom:b",
    });
    expect(merged.added).toBe(1);
    expect(merged.profiles.map((p) => p.name)).toEqual(["My profile", "My profile"]);
  });

  test("reports the limit when the list is full", () => {
    const existing = Array.from({ length: MAX_IMPORT_PROFILES }, (_, i) =>
      saved(`custom:p${i}`, { name: `P${i}` }),
    );
    const merged = mergeImportProfiles(existing, [named()], { makeId: () => "custom:new" });
    expect(merged.added).toBe(0);
    expect(merged.rejected).toEqual({ count: 1, reason: "limit" });
  });

  test("reports the payload budget when a profile does not fit", () => {
    const heavy = Array.from({ length: 2 }, (_, i) =>
      saved(`custom:h${i}`, { name: `H${i}`, ignoreFolders: heavyFolders(`h${i}`) }),
    );
    const merged = mergeImportProfiles(
      heavy,
      [named({ name: "Overflow", ignoreFolders: heavyFolders("n") })],
      { makeId: () => "custom:o" },
    );
    expect(merged.added).toBe(0);
    expect(merged.rejected?.reason).toBe("size");
  });
});

describe("applyProfile with a custom profile", () => {
  test("copies its settings and ignore lists into the form", () => {
    const custom = saved("custom:one", {
      options: { maxDepth: 9, includeHidden: true },
      ignoreFolders: ["cache", "temp"],
      ignoreFiles: ["*.tmp"],
    });
    const applied = applyProfile(opts({ profile: "unity", maxDepth: 6 }), "custom:one", [custom]);
    expect(applied.maxDepth).toBe(9);
    expect(applied.includeHidden).toBe(true);
    expect(applied.ignoreFolders).toEqual(["cache", "temp"]);
    expect(applied.ignoreFiles).toEqual(["*.tmp"]);
    expect(applied.profile).toBe("custom:one");
  });

  test("an unknown custom id only sets the id", () => {
    const applied = applyProfile(opts(), "custom:gone", [saved("custom:other")]);
    expect(applied.profile).toBe("custom:gone");
    expect(applied.ignoreFolders).toEqual([]);
  });
});
