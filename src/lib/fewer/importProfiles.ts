/**
 * Import profiles (T-419, child 1 of T-005 studio-aware import profiles).
 *
 * A profile is what an import is looking at: a bundle of base option values
 * plus the directory and file names that are noise in that kind of project.
 * Built-ins ship here as pure data, and every walker resolves the id once at
 * the folder root from the RAW listing (before any filter), so the server walk
 * and the browser walkers apply the same rules.
 *
 * Built-in ignore lists match the ENTRY NAME only (glob `*` and `?`, matched
 * case-insensitively) and are skipped wherever VENDORED_DIRS is, i.e. unless
 * "Include dependency & build folders" is on. The Obsidian vault is the one
 * exception: `.obsidian` and `.trash` are unconditional skips (T-417) and the
 * note pass still runs after the walk.
 *
 * A custom profile is data, not code. The import dialog copies its base
 * settings and its ignore lists into `ImportOptions.ignoreFolders/ignoreFiles`
 * and sets `profile: "custom:<id>"`; the walker resolves that id to no built-in
 * extras, so the lists on the options are what apply.
 */
import type { ImportOptions } from "./importOptions";
import { VAULT_SKIP_NAMES } from "./obsidianVault";

/** Ids of the profiles shipped in this module, in display and sniff order. */
export const BUILTIN_PROFILE_IDS = [
  "generic",
  "obsidian",
  "unity",
  "unreal",
  "godot",
  "blender",
  "maya",
  "houdini",
  "nuke",
] as const;

export type BuiltinProfileId = (typeof BUILTIN_PROFILE_IDS)[number];

/** The pseudo-profile: pick a built-in by sniffing the folder root. */
export const AUTO_PROFILE_ID = "auto";

/** Prefix of a user-defined profile id (see importProfileDoc.ts). */
export const CUSTOM_PROFILE_PREFIX = "custom:";

/** True for a user-defined profile id. */
export function isCustomProfileId(id: string): boolean {
  return id.startsWith(CUSTOM_PROFILE_PREFIX);
}

/** Caps shared by the ignore-list parser: UI, store, walkers and documents. */
export const MAX_IGNORE_PATTERNS = 100;
export const MAX_IGNORE_PATTERN_LEN = 120;

/** One entry of the root listing a walker hands to the resolver. */
export interface ProfileRootEntry {
  name: string;
  isDir: boolean;
}

/** What a profile sniffs for at the folder root, when "auto" is selected. */
export interface ProfileDetect {
  /** Every one of these must exist as a directory. */
  allDirs?: readonly string[];
  /** Any one of these directory names matches. */
  anyDirs?: readonly string[];
  /** Any one of these file-name globs matches a file entry. */
  anyFiles?: readonly string[];
}

/**
 * The option keys a profile may preset. `profile` names the profile itself
 * and the ignore lists belong to the profile's own catalogue, so neither is a
 * base setting copied into the form.
 */
export type ProfileOptionOverrides = Partial<
  Omit<ImportOptions, "profile" | "ignoreFolders" | "ignoreFiles">
>;

export interface ImportProfile {
  id: BuiltinProfileId;
  label: string;
  blurb: string;
  /** Base option values applied when the user picks this profile. */
  options?: ProfileOptionOverrides;
  /** Directory names (globs) skipped unless includeVendored is on. */
  ignoreFolders?: readonly string[];
  /** File names (globs) skipped unless includeVendored is on. */
  ignoreFiles?: readonly string[];
  /** Names never imported, whatever includeHidden and includeVendored say. */
  unconditionalSkips?: readonly string[];
  /** Root markers the "auto" profile sniffs, checked in catalogue order. */
  detect?: ProfileDetect;
  /** Runs the Obsidian note pass after the walk. */
  vaultNotePass?: boolean;
}

/**
 * The built-in catalogue. Everything here is data: a new application is one
 * object, no walker change. Profiles are named after the SOFTWARE that owns
 * the tree (Obsidian, Unity, Unreal Engine, Godot, Blender, Maya, Houdini,
 * Nuke), never after an industry or a job: generic build and dependency
 * caches belong in `VENDORED_DIRS`, not in a profile.
 *
 * `VENDORED_DIRS` (node_modules, dist, .git, ...) applies for every profile on
 * top of these lists.
 */
export const BUILT_IN_PROFILES: readonly ImportProfile[] = [
  {
    id: "generic",
    label: "Plain folder",
    blurb: "No extra skips: only the shared build and dependency folders",
    ignoreFolders: [],
    ignoreFiles: [],
  },
  {
    id: "obsidian",
    label: "Obsidian vault",
    blurb: "Skips the app config and trash, reads frontmatter tags and wikilinks",
    unconditionalSkips: [...VAULT_SKIP_NAMES],
    detect: { anyDirs: [".obsidian"] },
    vaultNotePass: true,
  },
  {
    id: "unity",
    label: "Unity",
    blurb: "Skips the folders Unity regenerates on import",
    ignoreFolders: [
      "Library",
      "Temp",
      "Obj",
      "Logs",
      "UserSettings",
      "MemoryCaptures",
      "Recordings",
      "Build",
      "Builds",
      ".vs",
      ".idea",
    ],
    detect: { allDirs: ["Assets", "ProjectSettings"] },
  },
  {
    id: "unreal",
    label: "Unreal Engine",
    blurb: "Skips binaries, intermediates and the derived data cache",
    ignoreFolders: ["Binaries", "Intermediate", "Saved", "DerivedDataCache", ".vs", ".idea"],
    // Unreal content trees run deep: content/show/seq/shot/task/step/app/version.
    options: { maxDepth: 8 },
    detect: { anyFiles: ["*.uproject"] },
  },
  {
    id: "godot",
    label: "Godot",
    blurb: "Skips the imported-asset and editor caches Godot writes into the project",
    ignoreFolders: [".godot", ".import", ".mono"],
    detect: { anyFiles: ["project.godot"] },
  },
  {
    id: "blender",
    label: "Blender",
    blurb: "Skips Cycles blend caches and the .blend1/.blend2 save backups",
    ignoreFolders: ["blendcache_*"],
    ignoreFiles: ["*.blend1", "*.blend2"],
    detect: { anyFiles: ["*.blend"] },
  },
  {
    id: "maya",
    label: "Maya",
    blurb: "Skips swatches, autosaves and the IPR images folder",
    ignoreFolders: ["swatches", ".mayaSwatches", "autosave", "ipimages"],
    ignoreFiles: ["mayaRenderLog.txt"],
    detect: { anyFiles: ["workspace.mel", "*.ma", "*.mb"] },
  },
  {
    id: "houdini",
    label: "Houdini",
    blurb: "Skips the backup copies Houdini keeps next to .hip files",
    ignoreFolders: ["backup"],
    detect: { anyFiles: ["*.hip", "*.hiplc", "*.hipnc"] },
  },
  {
    id: "nuke",
    label: "Nuke",
    blurb: "Skips autosave folders and files",
    ignoreFolders: [".autosave", "autosave"],
    ignoreFiles: ["*.autosave"],
    detect: { anyFiles: ["*.nk"] },
  },
];

/** The rows the picker offers: Auto first, then the built-ins in order. */
export const PROFILE_CHOICES: readonly { id: string; label: string; blurb: string }[] = [
  {
    id: AUTO_PROFILE_ID,
    label: "Auto",
    blurb: "Detects the application at the folder root (Obsidian, Unity, Unreal, Godot, Blender, Maya, Houdini, Nuke)",
  },
  ...BUILT_IN_PROFILES.map((p) => ({ id: p.id, label: p.label, blurb: p.blurb })),
];

const BUILTIN_BY_ID = new Map<string, ImportProfile>(BUILT_IN_PROFILES.map((p) => [p.id, p]));

/** One built-in profile by id, or undefined for "auto" / custom / unknown ids. */
export function builtinProfile(id: string): ImportProfile | undefined {
  return BUILTIN_BY_ID.get(id);
}

/** Display label for any profile id: built-in label, or the id as given. */
export function profileLabel(id: string): string {
  if (id === AUTO_PROFILE_ID) return "Auto";
  return BUILTIN_BY_ID.get(id)?.label ?? (isCustomProfileId(id) ? "Custom profile" : id);
}

// ── Name patterns ──────────────────────────────────────────────────

/** Escape one glob pattern into an anchored, case-insensitive RegExp. */
function globToRegExp(pattern: string): RegExp {
  // Escape every regex metacharacter except the two glob wildcards, then turn
  // the wildcards into their regex meaning. No nested quantifiers can arise
  // from `*`/`?` alone, so a pattern cannot backtrack catastrophically.
  const body = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*")
    .replace(/\?/g, ".");
  return new RegExp(`^${body}$`, "i");
}

/**
 * Compile a list of name patterns into one matcher. An exact name is a glob
 * with no wildcard, so `Library` matches `Library` and nothing else, while
 * `*.bak` matches any name ending in `.bak`. Matching is case-insensitive so
 * the same list behaves the same on case-insensitive and case-sensitive
 * filesystems.
 */
export function compileNameMatcher(patterns: readonly string[]): (name: string) => boolean {
  const compiled: RegExp[] = [];
  for (const raw of patterns) {
    const pattern = raw.trim();
    if (pattern) compiled.push(globToRegExp(pattern));
  }
  if (compiled.length === 0) return () => false;
  return (name: string) => compiled.some((re) => re.test(name));
}

/** Does one entry name match one pattern? Convenience for one-off checks. */
export function matchesIgnoreName(name: string, pattern: string): boolean {
  return compileNameMatcher([pattern])(name);
}

/**
 * Normalise an ignore list from the UI (comma or newline separated text), the
 * store (an array) or a document. Trims, drops a leading `./` and trailing
 * slashes, dedupes case-insensitively (first spelling wins), caps the length
 * and count, and drops empties. Never throws.
 */
export function parseIgnoreList(input: unknown): string[] {
  const raw: string[] =
    typeof input === "string"
      ? input.split(/[,\n]/)
      : Array.isArray(input)
        ? input.flatMap((v) => (typeof v === "string" ? v.split(/[,\n]/) : []))
        : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw) {
    const cleaned = part
      .trim()
      .replace(/^\.\//, "")
      .replace(/\/+$/, "")
      .slice(0, MAX_IGNORE_PATTERN_LEN);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= MAX_IGNORE_PATTERNS) break;
  }
  return out;
}

// ── Resolution ─────────────────────────────────────────────────────

/**
 * What a walk runs with, resolved once at the folder root. The matchers cover
 * both the built-in profile's own lists and the user's `ignoreFolders` /
 * `ignoreFiles` extras, so a per-entry check is a few regex tests.
 */
export interface ResolvedImportProfile {
  /** The resolved id: a built-in id, or the caller's id for a custom one. */
  id: string;
  /** True for the Obsidian profile: the post-walk note pass runs. */
  vaultNotePass: boolean;
  /** Unconditional name skips (the vault's `.obsidian` and `.trash`). */
  skipAlways: (name: string) => boolean;
  /** Directory-name ignores: the profile's list plus the options' extras. */
  skipDirs: (name: string) => boolean;
  /** File-name ignores: the profile's list plus the options' extras. */
  skipFiles: (name: string) => boolean;
}

/** The neutral profile: no skips at all (an unknown or custom id resolves here). */
export const GENERIC_RESOLVED_PROFILE: ResolvedImportProfile = {
  id: "generic",
  vaultNotePass: false,
  skipAlways: () => false,
  skipDirs: () => false,
  skipFiles: () => false,
};

/** The first built-in profile whose root markers match, in catalogue order. */
export function detectProfileId(root: readonly ProfileRootEntry[]): BuiltinProfileId | null {
  const dirs = new Set(root.filter((e) => e.isDir).map((e) => e.name));
  const files = root.filter((e) => !e.isDir).map((e) => e.name);
  for (const profile of BUILT_IN_PROFILES) {
    const d = profile.detect;
    if (!d) continue;
    if (d.allDirs && !d.allDirs.every((n) => dirs.has(n))) continue;
    if (d.anyDirs && !d.anyDirs.some((n) => dirs.has(n))) continue;
    if (d.anyFiles) {
      const matchers = d.anyFiles.map(globToRegExp);
      if (!files.some((name) => matchers.some((re) => re.test(name)))) continue;
    }
    return profile.id;
  }
  return null;
}

/**
 * Resolve the profile a walk runs with. "auto" sniffs the RAW root listing
 * (`.obsidian` -> obsidian, `Assets` + `ProjectSettings` -> unity, a
 * `*.uproject` file -> unreal, otherwise generic); an explicit built-in id
 * stands; a custom or unknown id carries no built-in extras, because its lists
 * travel on the options. `extra` is the options' own `ignoreFolders` /
 * `ignoreFiles`, compiled once per walk.
 */
export function resolveImportProfile(
  id: string,
  root: readonly ProfileRootEntry[] = [],
  extra: { ignoreFolders?: readonly string[]; ignoreFiles?: readonly string[] } = {},
): ResolvedImportProfile {
  let builtIn: ImportProfile | undefined;
  if (id === AUTO_PROFILE_ID) {
    const detected = detectProfileId(root);
    builtIn = detected ? BUILTIN_BY_ID.get(detected) : BUILTIN_BY_ID.get("generic");
  } else {
    builtIn = BUILTIN_BY_ID.get(id);
  }

  const extraDirs = compileNameMatcher(parseIgnoreList(extra.ignoreFolders ?? []));
  const extraFiles = compileNameMatcher(parseIgnoreList(extra.ignoreFiles ?? []));

  if (!builtIn) {
    return {
      id,
      vaultNotePass: false,
      skipAlways: () => false,
      skipDirs: extraDirs,
      skipFiles: extraFiles,
    };
  }

  const skipAlways = compileNameMatcher(builtIn.unconditionalSkips ?? []);
  const profileDirs = compileNameMatcher(builtIn.ignoreFolders ?? []);
  const profileFiles = compileNameMatcher(builtIn.ignoreFiles ?? []);
  return {
    id: builtIn.id,
    vaultNotePass: builtIn.vaultNotePass === true,
    skipAlways,
    skipDirs: (name: string) => profileDirs(name) || extraDirs(name),
    skipFiles: (name: string) => profileFiles(name) || extraFiles(name),
  };
}

/** Resolve using the options' own profile id and ignore lists. */
export function resolveProfileForOptions(
  options: ImportOptions,
  root: readonly ProfileRootEntry[] = [],
): ResolvedImportProfile {
  return resolveImportProfile(options.profile, root, options);
}

// ── Applying a profile to the options form ──────────────────────────

/**
 * What applying a custom profile needs: its base settings and its own ignore
 * lists. `CustomImportProfile` (importProfileDoc.ts) satisfies it, and the
 * minimal shape keeps this module free of a type cycle.
 */
export interface ApplicableCustomProfile {
  id: string;
  options: ProfileOptionOverrides;
  ignoreFolders: readonly string[];
  ignoreFiles: readonly string[];
}

/**
 * Apply a profile's settings to the current options, the way picking one in
 * the dialog does. A built-in merges its `options` overrides and sets the id;
 * a custom profile (T-420) also copies its own ignore lists into the form,
 * because the walker resolves a custom id to no built-in extras; "auto" only
 * sets the id. Never mutates; returns a new object.
 */
export function applyProfile(
  options: ImportOptions,
  id: string,
  custom: readonly ApplicableCustomProfile[] = [],
): ImportOptions {
  const customProfile = custom.find((p) => p.id === id);
  if (customProfile) {
    return {
      ...options,
      ...customProfile.options,
      ignoreFolders: [...customProfile.ignoreFolders],
      ignoreFiles: [...customProfile.ignoreFiles],
      profile: id,
    };
  }
  const profile = BUILTIN_BY_ID.get(id);
  if (!profile) return options.profile === id ? options : { ...options, profile: id };
  return { ...options, ...(profile.options ?? {}), profile: id };
}



