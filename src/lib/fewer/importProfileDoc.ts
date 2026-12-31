/**
 * Custom import profiles and their share document (T-420, child 2 of T-005).
 *
 * A custom profile is a named snapshot of the import form: the base settings
 * plus the ignore lists that were in effect when it was saved. Sharing one is
 * a single JSON document:
 *
 *   { kind: "fewer-import-profile", version: 1, name,
 *     options: {...}, ignoreFolders: [...], ignoreFiles: [...] }
 *
 * Profiles are account-scoped (UserSettings.importProfiles, synced like
 * ruleSets) and pure data: applying one copies its settings and ignore lists
 * into the options and sets `profile: "custom:<id>"`, which the walkers
 * resolve to no built-in extras (see importProfiles.ts). Nothing here touches
 * the store or the DOM, so building, validating and merging stay unit-testable.
 */
import type { ImportOptions } from "./importOptions";
import { clampArchiveReadLimitMb } from "./importOptions";
import {
  CUSTOM_PROFILE_PREFIX,
  builtinProfile,
  parseIgnoreList,
  type ProfileOptionOverrides,
} from "./importProfiles";

/** Document kind + version, mirroring `fewer-rules` (ruleProfiles.ts). */
export const IMPORT_PROFILE_DOC_KIND = "fewer-import-profile";
export const IMPORT_PROFILE_DOC_VERSION = 1;

/** Caps shared by the store, the sanitizer and the shared document. */
export const MAX_IMPORT_PROFILES = 20;
export const MAX_IMPORT_PROFILES_JSON_CHARS = 32_000;
export const MAX_PROFILE_NAME_LEN = 60;
export const MAX_PROFILE_EXTENSIONS = 60;
/** Past the panel sliders' upper bound so a stored value cannot grow unbounded. */
export const MAX_PROFILE_DEPTH = 10;

/** A user-defined import profile: a named snapshot of the import form. */
export interface CustomImportProfile {
  /** Always `custom:<something>`; the walker treats it as no built-in. */
  id: string;
  name: string;
  /** The base settings captured from the form (never profile or ignore lists). */
  options: ProfileOptionOverrides;
  ignoreFolders: string[];
  ignoreFiles: string[];
}

/** The exported JSON document (one profile per file). */
export interface ImportProfileDocument {
  kind: typeof IMPORT_PROFILE_DOC_KIND;
  version: number;
  name: string;
  options: ProfileOptionOverrides;
  ignoreFolders: string[];
  ignoreFiles: string[];
}

/** A validated profile before an id is assigned (what an import carries). */
export type NamedImportProfile = Omit<CustomImportProfile, "id">;

const ID_PATTERN = /^custom:[a-z0-9][a-z0-9-]*$/;

/** Mint a fresh custom profile id. `makeId` is injectable for tests. */
export function customProfileId(makeId?: () => string): string {
  const raw = makeId ? makeId() : Math.random().toString(36).slice(2, 10);
  const slug = raw.toLowerCase().replace(/[^a-z0-9-]+/g, "").slice(0, 24) || "profile";
  return `${CUSTOM_PROFILE_PREFIX}${slug}`;
}

const cleanText = (value: unknown, cap: number): string =>
  typeof value === "string" ? value.trim().slice(0, cap) : "";

// ── Sanitizing ─────────────────────────────────────────────────────

function clampInt(value: unknown, min: number, max: number): number | undefined {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(n)) return undefined;
  return Math.min(max, Math.max(min, Math.round(n)));
}

/**
 * Coerce anything (a stored settings blob, a pasted document) into the base
 * settings a profile may carry. Only real option keys survive, types are
 * checked, numbers clamped to the panel's range, extensions cleaned and
 * capped. `profile`, `ignoreFolders` and `ignoreFiles` are never base settings.
 */
export function sanitizeProfileOptions(input: unknown): ProfileOptionOverrides {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const raw = input as Record<string, unknown>;
  const out: ProfileOptionOverrides = {};
  const maxDepth = clampInt(raw.maxDepth, 0, MAX_PROFILE_DEPTH);
  if (maxDepth !== undefined) out.maxDepth = maxDepth;
  const displayMaxDepth = clampInt(raw.displayMaxDepth, 0, MAX_PROFILE_DEPTH);
  if (displayMaxDepth !== undefined) out.displayMaxDepth = displayMaxDepth;
  if (typeof raw.includeHidden === "boolean") out.includeHidden = raw.includeHidden;
  if (typeof raw.includeVendored === "boolean") out.includeVendored = raw.includeVendored;
  if (typeof raw.skipEmptyFolders === "boolean") out.skipEmptyFolders = raw.skipEmptyFolders;
  if (typeof raw.includeFiles === "boolean") out.includeFiles = raw.includeFiles;
  if (typeof raw.caseSensitiveExtensions === "boolean") {
    out.caseSensitiveExtensions = raw.caseSensitiveExtensions;
  }
  if (typeof raw.expandArchives === "boolean") out.expandArchives = raw.expandArchives;
  if (raw.symlinks === "skip" || raw.symlinks === "leaf" || raw.symlinks === "follow") {
    out.symlinks = raw.symlinks;
  }
  if (raw.archiveReadLimitMb !== undefined) {
    const n = Number(raw.archiveReadLimitMb);
    if (Number.isFinite(n)) out.archiveReadLimitMb = clampArchiveReadLimitMb(n);
  }
  if (Array.isArray(raw.extensions)) {
    const exts: string[] = [];
    for (const value of raw.extensions) {
      if (typeof value !== "string") continue;
      const ext = value.trim().replace(/^\./, "").toLowerCase().slice(0, 20);
      if (ext && !exts.includes(ext)) exts.push(ext);
      if (exts.length >= MAX_PROFILE_EXTENSIONS) break;
    }
    out.extensions = exts;
  }
  return out;
}

/** The base settings that were in effect on the import form. */
export function optionsSnapshot(options: ImportOptions): ProfileOptionOverrides {
  return sanitizeProfileOptions({
    maxDepth: options.maxDepth,
    displayMaxDepth: options.displayMaxDepth,
    includeHidden: options.includeHidden,
    includeVendored: options.includeVendored,
    skipEmptyFolders: options.skipEmptyFolders,
    includeFiles: options.includeFiles,
    caseSensitiveExtensions: options.caseSensitiveExtensions,
    expandArchives: options.expandArchives,
    symlinks: options.symlinks,
    archiveReadLimitMb: options.archiveReadLimitMb,
    extensions: options.extensions,
  });
}

/**
 * A saved profile built from the form as it stands: the base settings, plus
 * the ignore lists in effect, which means the active built-in profile's own
 * lists merged with the form's extras. That makes the profile self-contained
 * (a custom id resolves to no built-in extras at walk time).
 */
export function buildCustomProfile(
  name: string,
  options: ImportOptions,
  id: string,
): CustomImportProfile {
  const builtIn = builtinProfile(options.profile);
  return {
    id,
    name: cleanText(name, MAX_PROFILE_NAME_LEN) || "Untitled profile",
    options: optionsSnapshot(options),
    ignoreFolders: parseIgnoreList([
      ...(builtIn?.unconditionalSkips ?? []),
      ...(builtIn?.ignoreFolders ?? []),
      ...options.ignoreFolders,
    ]),
    ignoreFiles: parseIgnoreList([...(builtIn?.ignoreFiles ?? []), ...options.ignoreFiles]),
  };
}

/**
 * Coerce one profile-shaped value. `id` stays when it is a valid, unused
 * custom id, otherwise `makeId` mints one (collisions are suffixed, never
 * overwritten). Unknown keys are dropped.
 */
export function sanitizeCustomProfile(
  input: unknown,
  opts: { makeId?: () => string; id?: string; seenIds?: Set<string> } = {},
): CustomImportProfile | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const raw = input as Record<string, unknown>;
  const seen = opts.seenIds ?? new Set<string>();
  const makeId = opts.makeId ?? (() => customProfileId());
  const given = opts.id ?? (typeof raw.id === "string" ? raw.id.trim() : "");
  let id = given && ID_PATTERN.test(given) && !seen.has(given) ? given : "";
  if (!id) {
    const base = makeId();
    const minted = ID_PATTERN.test(base) ? base : customProfileId(() => base);
    id = minted;
    let n = 2;
    while (seen.has(id)) id = `${minted}-${n++}`;
  }
  seen.add(id);
  const name = cleanText(raw.name, MAX_PROFILE_NAME_LEN) || "Untitled profile";
  return {
    id,
    name,
    options: sanitizeProfileOptions(raw.options),
    // Stored and shared profiles carry arrays only; a stray string (the UI's
    // comma-separated form) is malformed here and dropped rather than parsed.
    ignoreFolders: Array.isArray(raw.ignoreFolders) ? parseIgnoreList(raw.ignoreFolders) : [],
    ignoreFiles: Array.isArray(raw.ignoreFiles) ? parseIgnoreList(raw.ignoreFiles) : [],
  };
}

// ── The list, the budget and the share document ─────────────────────

/** Serialized size of the list (what the sync payload budget is measured on). */
export function importProfilesJsonSize(profiles: CustomImportProfile[]): number {
  return JSON.stringify(profiles).length;
}

/** True when the list would not fit in the settings payload. */
export function importProfilesOverBudget(profiles: CustomImportProfile[]): boolean {
  return importProfilesJsonSize(profiles) > MAX_IMPORT_PROFILES_JSON_CHARS;
}

/**
 * Coerce a stored list into valid custom profiles: capped at
 * MAX_IMPORT_PROFILES, ids unique, every option clamped. With the default
 * `enforceBudget` the trailing profiles that would overflow the payload are
 * dropped; a local edit passes `enforceBudget: false` so the store can refuse
 * the write instead of trimming behind the user's back.
 */
export function sanitizeImportProfiles(
  input: unknown,
  opts: { makeId?: () => string; enforceBudget?: boolean } = {},
): CustomImportProfile[] {
  if (!Array.isArray(input)) return [];
  const seenIds = new Set<string>();
  const out: CustomImportProfile[] = [];
  for (const raw of input.slice(0, MAX_IMPORT_PROFILES)) {
    const profile = sanitizeCustomProfile(raw, { ...opts, seenIds });
    if (profile) out.push(profile);
  }
  if (opts.enforceBudget === false) return out;
  const kept: CustomImportProfile[] = [];
  for (const profile of out) {
    if (importProfilesJsonSize([...kept, profile]) > MAX_IMPORT_PROFILES_JSON_CHARS) break;
    kept.push(profile);
  }
  return kept;
}

/** Build the share document for one profile. */
export function buildImportProfileDocument(profile: CustomImportProfile): ImportProfileDocument {
  const clean = sanitizeCustomProfile(profile, { seenIds: new Set() });
  return {
    kind: IMPORT_PROFILE_DOC_KIND,
    version: IMPORT_PROFILE_DOC_VERSION,
    name: clean?.name ?? "Untitled profile",
    options: clean?.options ?? {},
    ignoreFolders: clean?.ignoreFolders ?? [],
    ignoreFiles: clean?.ignoreFiles ?? [],
  };
}

/**
 * Validate a parsed JSON value as an import-profile document. Never throws:
 * every refusal comes back as `{ ok: false, error }` with a sentence the
 * dialog can show, and nothing is half-applied (the caller only gets a fully
 * sanitized profile).
 */
export function parseImportProfileDocument(
  input: unknown,
): { ok: true; profile: NamedImportProfile } | { ok: false; error: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "That file is not an import profile document." };
  }
  const doc = input as Record<string, unknown>;
  if (doc.kind !== IMPORT_PROFILE_DOC_KIND) {
    return { ok: false, error: `Expected a "${IMPORT_PROFILE_DOC_KIND}" document.` };
  }
  const version = typeof doc.version === "number" ? doc.version : NaN;
  if (!Number.isInteger(version) || version < 1 || version > IMPORT_PROFILE_DOC_VERSION) {
    return {
      ok: false,
      error: `Unsupported import profile version (this app reads version ${IMPORT_PROFILE_DOC_VERSION}).`,
    };
  }
  if (JSON.stringify(doc).length > MAX_IMPORT_PROFILES_JSON_CHARS) {
    return { ok: false, error: "That profile document is too large to import." };
  }
  const clean = sanitizeCustomProfile(doc, { seenIds: new Set() });
  if (!clean) return { ok: false, error: "The document carries no profile." };
  return {
    ok: true,
    profile: {
      name: clean.name,
      options: clean.options,
      ignoreFolders: clean.ignoreFolders,
      ignoreFiles: clean.ignoreFiles,
    },
  };
}

/** Why an incoming profile was not merged: list full, or payload budget. */
export interface ImportProfileRejection {
  /** Profiles left out, already-present duplicates not counted. */
  count: number;
  reason: "limit" | "size";
}

/** Id-free canonical form, so re-importing the same profile adds nothing. */
function canonicalProfile(profile: NamedImportProfile): string {
  const keys = Object.keys(profile.options).sort() as (keyof ProfileOptionOverrides)[];
  const options: Record<string, unknown> = {};
  for (const key of keys) options[key] = profile.options[key];
  return JSON.stringify({
    name: profile.name,
    options,
    ignoreFolders: profile.ignoreFolders,
    ignoreFiles: profile.ignoreFiles,
  });
}

/**
 * Merge incoming profiles into the stored ones: a profile that matches an
 * existing one (ignoring ids) is skipped, so importing the same file twice is
 * a no-op; an id collision is re-minted rather than overwritten. Respects
 * MAX_IMPORT_PROFILES and the payload budget: a profile that does not fit is
 * left out and reported in `rejected` rather than claimed as added.
 */
export function mergeImportProfiles(
  existing: CustomImportProfile[],
  incoming: readonly NamedImportProfile[],
  opts: { makeId?: () => string } = {},
): { profiles: CustomImportProfile[]; added: number; rejected: ImportProfileRejection | null } {
  const makeId = opts.makeId ?? (() => customProfileId());
  const known = new Set(existing.map((p) => canonicalProfile(p)));
  const usedIds = new Set(existing.map((p) => p.id));
  const out = [...existing];
  let added = 0;
  let rejectedCount = 0;
  let rejectedReason: ImportProfileRejection["reason"] | null = null;
  const reject = (reason: ImportProfileRejection["reason"]) => {
    rejectedCount++;
    rejectedReason ??= reason;
  };
  for (const raw of incoming) {
    const candidate = sanitizeCustomProfile(raw, { makeId, seenIds: new Set(usedIds) });
    if (!candidate) continue;
    const canon = canonicalProfile(candidate);
    if (known.has(canon)) continue;
    known.add(canon);
    if (out.length >= MAX_IMPORT_PROFILES) {
      reject("limit");
      continue;
    }
    if (importProfilesJsonSize([...out, candidate]) > MAX_IMPORT_PROFILES_JSON_CHARS) {
      reject("size");
      continue;
    }
    usedIds.add(candidate.id);
    out.push(candidate);
    added++;
  }
  return {
    profiles: out,
    added,
    rejected: rejectedCount > 0 ? { count: rejectedCount, reason: rejectedReason! } : null,
  };
}

/** File name for a downloaded document: `fewer-import-profile-<slug>.json`. */
export function importProfileDocumentFilename(profileName: string): string {
  const slug = profileName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `fewer-import-profile-${slug || "profile"}.json`;
}


