import { describe, expect, test } from "bun:test";
import { DEFAULT_IMPORT_OPTIONS, type ImportOptions } from "./importOptions";
import {
  AUTO_PROFILE_ID,
  BUILTIN_PROFILE_IDS,
  BUILT_IN_PROFILES,
  MAX_IGNORE_PATTERN_LEN,
  MAX_IGNORE_PATTERNS,
  applyProfile,
  builtinProfile,
  compileNameMatcher,
  detectProfileId,
  matchesIgnoreName,
  parseIgnoreList,
  profileLabel,
  resolveImportProfile,
  type ProfileRootEntry,
} from "./importProfiles";

const opts = (over: Partial<ImportOptions> = {}): ImportOptions => ({
  ...DEFAULT_IMPORT_OPTIONS,
  ...over,
});

const dir = (name: string): ProfileRootEntry => ({ name, isDir: true });
const file = (name: string): ProfileRootEntry => ({ name, isDir: false });

describe("built-in catalogue", () => {
  test("ids are unique and declared in the catalogue's own order", () => {
    const ids = BUILT_IN_PROFILES.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([...BUILTIN_PROFILE_IDS]);
  });

  test("profiles are named after software, not an industry or a job", () => {
    expect([...BUILTIN_PROFILE_IDS]).toEqual([
      "generic",
      "obsidian",
      "unity",
      "unreal",
      "godot",
      "blender",
      "maya",
      "houdini",
      "nuke",
    ]);
  });

  test("every profile has a label and blurb, and presets only real option keys", () => {
    const realKeys = new Set(Object.keys(DEFAULT_IMPORT_OPTIONS));
    for (const profile of BUILT_IN_PROFILES) {
      expect(profile.label.trim().length).toBeGreaterThan(0);
      expect(profile.blurb.trim().length).toBeGreaterThan(0);
      for (const key of Object.keys(profile.options ?? {})) {
        expect(realKeys.has(key)).toBe(true);
        // The profile id and the ignore lists are not base settings.
        expect(["profile", "ignoreFolders", "ignoreFiles"]).not.toContain(key);
      }
    }
  });

  test("the Obsidian profile is the one with the vault pass and the unconditional skips", () => {
    const obsidian = builtinProfile("obsidian")!;
    expect(obsidian.vaultNotePass).toBe(true);
    expect([...(obsidian.unconditionalSkips ?? [])].sort()).toEqual([".obsidian", ".trash"]);
    for (const profile of BUILT_IN_PROFILES.filter((p) => p.id !== "obsidian")) {
      expect(profile.vaultNotePass ?? false).toBe(false);
      expect(profile.unconditionalSkips ?? []).toEqual([]);
    }
  });

  test("plain folder adds no skips, so the generic behaviour is today's", () => {
    const generic = builtinProfile("generic")!;
    expect(generic.ignoreFolders ?? []).toEqual([]);
    expect(generic.ignoreFiles ?? []).toEqual([]);
    expect(generic.options).toBeUndefined();
  });
});

describe("parseIgnoreList", () => {
  test("splits on commas and newlines, trims, drops empties", () => {
    expect(parseIgnoreList(" Library , Temp \n Obj ,,")).toEqual(["Library", "Temp", "Obj"]);
    expect(parseIgnoreList(["*.bak", " *.tmp "])).toEqual(["*.bak", "*.tmp"]);
  });

  test("drops a leading ./ and trailing slashes so a pasted path still matches", () => {
    expect(parseIgnoreList("./Library/, renders/")).toEqual(["Library", "renders"]);
  });

  test("dedupes case-insensitively, first spelling wins", () => {
    expect(parseIgnoreList("Library, library, LIBRARY")).toEqual(["Library"]);
  });

  test("caps the pattern count and the pattern length", () => {
    const many = Array.from({ length: MAX_IGNORE_PATTERNS + 20 }, (_, i) => `p${i}`);
    expect(parseIgnoreList(many)).toHaveLength(MAX_IGNORE_PATTERNS);
    const long = "x".repeat(MAX_IGNORE_PATTERN_LEN + 50);
    expect(parseIgnoreList([long])[0]).toHaveLength(MAX_IGNORE_PATTERN_LEN);
  });

  test("anything else is an empty list, never a throw", () => {
    expect(parseIgnoreList(undefined)).toEqual([]);
    expect(parseIgnoreList(null)).toEqual([]);
    expect(parseIgnoreList(42)).toEqual([]);
    expect(parseIgnoreList({ x: 1 })).toEqual([]);
  });
});

describe("name matching", () => {
  test("exact names match case-insensitively and nothing else", () => {
    expect(matchesIgnoreName("Library", "Library")).toBe(true);
    expect(matchesIgnoreName("library", "Library")).toBe(true);
    expect(matchesIgnoreName("Library2", "Library")).toBe(false);
    expect(matchesIgnoreName("MyLibrary", "Library")).toBe(false);
  });

  test("* and ? are the only wildcards", () => {
    expect(matchesIgnoreName("scene.bak", "*.bak")).toBe(true);
    expect(matchesIgnoreName("scene.bak2", "*.bak")).toBe(false);
    expect(matchesIgnoreName("v1", "v?")).toBe(true);
    expect(matchesIgnoreName("v12", "v?")).toBe(false);
  });

  test("regex metacharacters in a pattern are literal", () => {
    expect(matchesIgnoreName("a.b", "a.b")).toBe(true);
    expect(matchesIgnoreName("axb", "a.b")).toBe(false);
    expect(matchesIgnoreName("a+b", "a+b")).toBe(true);
  });

  test("an empty list matches nothing", () => {
    expect(compileNameMatcher([])("Library")).toBe(false);
    expect(compileNameMatcher(["", "  "])("Library")).toBe(false);
  });
});

describe("detectProfileId (auto sniffing)", () => {
  test("an .obsidian directory is a vault", () => {
    expect(detectProfileId([dir(".obsidian"), dir("Notes")])).toBe("obsidian");
  });

  test("a file named .obsidian is not a vault directory", () => {
    expect(detectProfileId([file(".obsidian")])).toBeNull();
  });

  test("Assets plus ProjectSettings is a Unity project, Assets alone is not", () => {
    expect(detectProfileId([dir("Assets"), dir("ProjectSettings")])).toBe("unity");
    expect(detectProfileId([dir("Assets")])).toBeNull();
    expect(detectProfileId([dir("ProjectSettings")])).toBeNull();
  });

  test("a *.uproject file at the root is Unreal", () => {
    expect(detectProfileId([file("MyGame.uproject"), dir("Content")])).toBe("unreal");
    expect(detectProfileId([file("MyGame.uproject.bak")])).toBeNull();
  });

  test("the catalogue order breaks ties (a vault inside a Unity project is a vault)", () => {
    expect(detectProfileId([dir(".obsidian"), dir("Assets"), dir("ProjectSettings")])).toBe(
      "obsidian",
    );
  });

  test("a plain folder detects nothing", () => {
    expect(detectProfileId([dir("src"), file("package.json")])).toBeNull();
    expect(detectProfileId([])).toBeNull();
  });

  test("each application's root marker resolves its own profile", () => {
    expect(detectProfileId([file("project.godot")])).toBe("godot");
    expect(detectProfileId([file("scene.blend")])).toBe("blender");
    expect(detectProfileId([file("workspace.mel")])).toBe("maya");
    expect(detectProfileId([file("shot.ma")])).toBe("maya");
    expect(detectProfileId([file("geo.hip")])).toBe("houdini");
    expect(detectProfileId([file("comp.nk")])).toBe("nuke");
  });
});

describe("resolveImportProfile", () => {
  test("auto with no markers is the neutral generic profile", () => {
    const resolved = resolveImportProfile(AUTO_PROFILE_ID, [dir("src")]);
    expect(resolved.id).toBe("generic");
    expect(resolved.vaultNotePass).toBe(false);
    expect(resolved.skipDirs("Library")).toBe(false);
    expect(resolved.skipAlways(".obsidian")).toBe(false);
  });

  test("auto resolves Unity and skips its folders, case-insensitively", () => {
    const resolved = resolveImportProfile(AUTO_PROFILE_ID, [
      dir("Assets"),
      dir("ProjectSettings"),
    ]);
    expect(resolved.id).toBe("unity");
    expect(resolved.skipDirs("Library")).toBe(true);
    expect(resolved.skipDirs("library")).toBe(true);
    expect(resolved.skipDirs("Intermediate")).toBe(false);
    expect(resolved.skipFiles("scene.unity")).toBe(false);
  });

  test("an explicit built-in id stands even when the root says otherwise", () => {
    const resolved = resolveImportProfile("unreal", [dir(".obsidian")]);
    expect(resolved.id).toBe("unreal");
    expect(resolved.skipDirs("Intermediate")).toBe(true);
    expect(resolved.vaultNotePass).toBe(false);
    expect(resolved.skipAlways(".obsidian")).toBe(false);
  });

  test("obsidian skips .obsidian and .trash unconditionally and runs the note pass", () => {
    const resolved = resolveImportProfile(AUTO_PROFILE_ID, [dir(".obsidian")]);
    expect(resolved.id).toBe("obsidian");
    expect(resolved.vaultNotePass).toBe(true);
    expect(resolved.skipAlways(".obsidian")).toBe(true);
    expect(resolved.skipAlways(".trash")).toBe(true);
    expect(resolved.skipAlways("Notes")).toBe(false);
  });

  test("a custom or unknown id carries no built-in skips, only the options' extras", () => {
    for (const id of ["custom:abc123", "not-a-profile"]) {
      const resolved = resolveImportProfile(id, [dir("Assets"), dir("ProjectSettings")], {
        ignoreFolders: ["Tmp", "*.cache"],
        ignoreFiles: ["*.bak"],
      });
      expect(resolved.id).toBe(id);
      expect(resolved.vaultNotePass).toBe(false);
      expect(resolved.skipDirs("Library")).toBe(false);
      expect(resolved.skipDirs("Tmp")).toBe(true);
      expect(resolved.skipDirs("foo.cache")).toBe(true);
      expect(resolved.skipFiles("notes.bak")).toBe(true);
      // A folder pattern never matches a file, and a file pattern never a folder.
      expect(resolved.skipFiles("Tmp")).toBe(false);
      expect(resolved.skipDirs("notes.bak")).toBe(false);
    }
  });

  test("the options' extras add to a built-in profile's own lists", () => {
    const resolved = resolveImportProfile("unity", [dir("Assets")], {
      ignoreFolders: ["MyNoise"],
      ignoreFiles: ["*.orig"],
    });
    expect(resolved.skipDirs("Library")).toBe(true);
    expect(resolved.skipDirs("MyNoise")).toBe(true);
    expect(resolved.skipFiles("scene.orig")).toBe(true);
    expect(resolved.skipDirs("MyNoise2")).toBe(false);
  });
});

describe("applyProfile", () => {
  test("Unreal raises the scan depth and remembers the id", () => {
    const applied = applyProfile(opts({ maxDepth: 6 }), "unreal");
    expect(applied.maxDepth).toBe(8);
    expect(applied.profile).toBe("unreal");
  });

  test("a software profile skips its own noise folders and files", () => {
    const godot = resolveImportProfile("godot");
    expect(godot.skipDirs(".godot")).toBe(true);
    expect(godot.skipDirs(".import")).toBe(true);
    expect(godot.skipDirs("scenes")).toBe(false);

    const blender = resolveImportProfile("blender");
    expect(blender.skipDirs("blendcache_show")).toBe(true);
    expect(blender.skipFiles("shot.blend1")).toBe(true);
    expect(blender.skipFiles("shot.blend")).toBe(false);

    const maya = resolveImportProfile("maya");
    expect(maya.skipDirs("swatches")).toBe(true);
    expect(maya.skipDirs("autosave")).toBe(true);
    expect(maya.skipFiles("mayaRenderLog.txt")).toBe(true);

    const houdini = resolveImportProfile("houdini");
    expect(houdini.skipDirs("backup")).toBe(true);

    const nuke = resolveImportProfile("nuke");
    expect(nuke.skipDirs(".autosave")).toBe(true);
    expect(nuke.skipFiles("comp.nk.autosave")).toBe(true);
  });

  test("auto and custom ids only set the id", () => {
    const base = opts({ maxDepth: 7, includeHidden: true });
    expect(applyProfile(base, AUTO_PROFILE_ID)).toEqual({ ...base, profile: AUTO_PROFILE_ID });
    expect(applyProfile(base, "custom:abc")).toEqual({ ...base, profile: "custom:abc" });
  });

  test("never mutates its input", () => {
    const base = opts({ profile: "generic" });
    const snapshot = { ...base };
    const applied = applyProfile(base, "unity");
    expect(base).toEqual(snapshot);
    expect(applied).not.toBe(base);
    expect(applyProfile(base, "generic")).toEqual(base);
  });
});

describe("profileLabel", () => {
  test("names built-ins, Auto and custom profiles", () => {
    expect(profileLabel(AUTO_PROFILE_ID)).toBe("Auto");
    expect(profileLabel("unity")).toBe("Unity");
    expect(profileLabel("custom:abc123")).toBe("Custom profile");
  });
});
