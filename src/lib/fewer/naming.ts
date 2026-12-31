/**
 * Frame-sequence naming (T-004): the pure half of collapsing render/cache
 * sequences into one card.
 *
 * A render folder with 1,000 frames is 1,000 cards today. This module reads
 * the naming conventions those folders use and groups sibling files that are
 * the same picture at different numbers:
 *
 *  - a trailing number after a separator (`shot_comp.1001.exr`, `tex_0001.png`),
 *    or a stem that is only the number (`0001.exr`);
 *  - a UDIM tile token (four digits in 1001..1099) is `kind: "udim"`;
 *  - a `v###` token is a VERSION, never a frame, so `shot_v001.exr` is not a
 *    one-frame sequence;
 *  - `####` and `%04d` placeholders are parsed (`parsePlaceholderToken`) but
 *    never collapsed: they have no number to range.
 *
 * Collapsing is conservative: a group must be dense (few gaps), share one digit
 * width (unless it is a long unpadded run), and never contain a symlink or an
 * expanded archive. `mark-512.png` / `mark-1024.png` and `S01E01` / `S01E02`
 * stay separate cards.
 */
import type { FrameSequence, TreeEntry } from "./types";
import { getFileExtension } from "./categorize";

/** UDIM tile tokens run from 1001 (u=1, v=1) to 1099. */
export const UDIM_MIN = 1001;
export const UDIM_MAX = 1099;

/** Fewest files that may collapse into one card. */
export const MIN_SEQUENCE_FRAMES = 2;

/** An unpadded run (`1`..`100`) is accepted once it is this long and dense. */
export const UNPADDED_RUN_MIN = 10;

/** A version token as written: `v001`, `_v1`, `-v12`. */
export interface VersionToken {
  version: number;
  width: number;
  /** The literal token (`v001`). */
  text: string;
  index: number;
}

/** Parsed frame naming for one filename. */
export interface ParsedFrameName {
  /** Stem without the frame token (`shot_comp`); may be empty (`0001.exr`). */
  base: string;
  /** The separator before the token as written: `.`, `_`, `-`, or "" (digits-only stem). */
  separator: string;
  extension: string;
  frame: number;
  /** Digits as written (`0001` → 4); drives the padded range label. */
  width: number;
  kind: "frame" | "udim";
}

/** A `####` / `%04d` placeholder token: a width, and no number yet. */
export interface PlaceholderToken {
  width: number;
  /** The literal token as written. */
  text: string;
  index: number;
}

/** Shot/sequence prefixes such as `sq010` and `sh020`. */
export interface ShotPrefix {
  /** Episode/sequence token (`sq010`, `ep02`). */
  sequence?: string;
  /** Shot/scene token (`sh020`, `sc003`). */
  shot?: string;
}

const VERSION_RE = /(?:^|[._-])v(\d{1,3})(?=$|[._-])/gi;
const SEQUENCE_RE = /(?:^|[._-])((?:sq|ep)\d+)(?=$|[._-])/i;
const SHOT_RE = /(?:^|[._-])((?:sh|sc)\d+)(?=$|[._-])/i;

/** The last `v###` token in a name, or null. `v001` is a version, not a frame. */
export function parseVersionToken(name: string): VersionToken | null {
  let last: VersionToken | null = null;
  VERSION_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = VERSION_RE.exec(name)) !== null) {
    const digits = m[1] ?? "";
    const text = m[0].replace(/^[._-]/, "");
    last = {
      version: Number(digits),
      width: digits.length,
      text,
      index: m.index + (m[0].length - text.length),
    };
  }
  return last;
}

/** `sq010_sh020` style prefixes anywhere in a name: `{ sequence, shot }`. */
export function parseShotPrefix(name: string): ShotPrefix | null {
  const sequence = SEQUENCE_RE.exec(name)?.[1]?.toLowerCase();
  const shot = SHOT_RE.exec(name)?.[1]?.toLowerCase();
  if (!sequence && !shot) return null;
  return {
    ...(sequence ? { sequence } : {}),
    ...(shot ? { shot } : {}),
  };
}

/**
 * A frame token is the trailing number of the stem, after a `.`, `_` or `-`
 * separator (or the whole stem when it is only digits). A number glued to a
 * letter (`S01E01`, `image2`) or a `v###` version token is not one.
 */
export function parseFrameName(name: string): ParsedFrameName | null {
  const extension = getFileExtension(name);
  const stem = extension ? name.slice(0, -(extension.length + 1)) : name;
  if (!stem) return null;
  const m = /^(.*?)([._-]?)(\d+)$/.exec(stem);
  if (!m) return null;
  const base = m[1] ?? "";
  const separator = m[2] ?? "";
  const digits = m[3] ?? "";
  if (!digits) return null;
  // Pure digits ("0001.exr") are a frame; digits glued to a letter are not.
  if (base !== "" && separator === "") return null;
  // A trailing `v001` is a version, never a frame.
  if (/v$/i.test(base) && separator !== "") return null;
  const frame = Number(digits);
  if (!Number.isFinite(frame)) return null;
  const kind: "frame" | "udim" =
    digits.length === 4 && frame >= UDIM_MIN && frame <= UDIM_MAX ? "udim" : "frame";
  return { base, separator, extension, frame, width: digits.length, kind };
}

/** A literal `####` or `%04d` placeholder at the end of the stem. */
export function parsePlaceholderToken(name: string): PlaceholderToken | null {
  const extension = getFileExtension(name);
  const stem = extension ? name.slice(0, -(extension.length + 1)) : name;
  const hash = /^(.*?)(#+)$/.exec(stem);
  if (hash) {
    const text = hash[2] ?? "";
    return { width: text.length, text, index: stem.length - text.length };
  }
  const printf = /%(\d*)d$/.exec(stem);
  if (printf) {
    const text = printf[0];
    return { width: Number(printf[1] || "1") || 1, text, index: stem.length - text.length };
  }
  return null;
}

/** One collapsed group of sibling files. */
export interface FrameGroup {
  /** The collapsed entry name: `shot_comp.1001-1048.exr` (`0001-0100.exr` when base is empty). */
  name: string;
  base: string;
  extension: string;
  kind: "frame" | "udim";
  start: number;
  end: number;
  count: number;
  /** Numbers missing between `start` and `end`. */
  missing: number[];
  size: number;
  width: number;
  members: TreeEntry[];
}

/** Pad a frame number to the sequence's digit width. */
export function padFrame(frame: number, width: number): string {
  return String(frame).padStart(width, "0");
}

/** The label for a frame range: `"1001-1048"` (padded as written). */
export function frameRangeLabel(start: number, end: number, width: number): string {
  if (start === end) return padFrame(start, width);
  return `${padFrame(start, width)}-${padFrame(end, width)}`;
}

/** Badge text for a collapsed card: `"48 frames"`, `"6 tiles"`, `"48 frames, 2 missing"`. */
export function frameBadgeText(frames: FrameSequence): string {
  const noun = frames.kind === "udim" ? "tile" : "frame";
  const base = `${frames.count} ${noun}${frames.count === 1 ? "" : "s"}`;
  return frames.missing.length > 0 ? `${base}, ${frames.missing.length} missing` : base;
}

/** Longer tooltip: names the range and the missing numbers. */
export function frameTooltip(frames: FrameSequence): string {
  const noun = frames.kind === "udim" ? "tile" : "frame";
  const range = frameRangeLabel(frames.start, frames.end, frames.width);
  const missing =
    frames.missing.length > 0
      ? ` Missing ${frames.missing.slice(0, 8).join(", ")}${frames.missing.length > 8 ? ", ..." : ""}.`
      : "";
  return `${frames.count} ${noun}${frames.count === 1 ? "" : "s"} (${range}).${missing}`;
}

/** Does a run of sibling frames describe a sequence worth collapsing? */
function isSequence(run: { frame: number; width: number; kind: "frame" | "udim" }[]): boolean {
  const count = run.length;
  if (count < MIN_SEQUENCE_FRAMES) return false;
  const frames = run.map((r) => r.frame);
  const start = Math.min(...frames);
  const end = Math.max(...frames);
  const span = end - start + 1;
  if (span !== count) {
    // Gaps are allowed, but only a few: at least one, otherwise 20% of the run.
    if (span > count + Math.max(1, Math.floor(count / 5))) return false;
  }
  const widths = new Set(run.map((r) => r.width));
  if (widths.size === 1) return true;
  // Mixed widths only for a long, fully contiguous unpadded run (1..100).
  return run.every((r) => r.kind === "frame") && count >= UNPADDED_RUN_MIN && span === count;
}

export interface CollapseResult {
  /** The children to use: untouched entries plus one synthetic entry per group. */
  entries: TreeEntry[];
  groups: FrameGroup[];
}

/**
 * Collapse sibling files that form a frame sequence. Non-file entries,
 * symlinks and expanded archives are never collapsed; a group needs at least
 * two frames. The synthetic entry sits where its first member sat in the input
 * order, sums the member sizes, and carries the `frames` metadata the cards
 * and exports read.
 */
export function collapseSiblingFrames(entries: readonly TreeEntry[]): CollapseResult {
  const buckets = new Map<string, { entry: TreeEntry; parsed: ParsedFrameName }[]>();
  for (const entry of entries) {
    if (entry.type !== "file") continue;
    if (entry.symlink || entry.isArchive) continue;
    const parsed = parseFrameName(entry.name);
    if (!parsed) continue;
    const key = `${parsed.kind}\u0000${parsed.extension}\u0000${parsed.base}`;
    const list = buckets.get(key);
    if (list) list.push({ entry, parsed });
    else buckets.set(key, [{ entry, parsed }]);
  }

  const groups: FrameGroup[] = [];
  const grouped = new Map<TreeEntry, FrameGroup>();
  for (const members of buckets.values()) {
    if (!isSequence(members.map((m) => m.parsed))) continue;
    const frames = members.map((m) => m.parsed.frame);
    const start = Math.min(...frames);
    const end = Math.max(...frames);
    const width = Math.max(...members.map((m) => m.parsed.width));
    const { base, separator, extension, kind } = members[0]!.parsed;
    const present = new Set(frames);
    const missing: number[] = [];
    for (let n = start; n <= end; n++) if (!present.has(n)) missing.push(n);
    const sortedMembers = [...members]
      .sort((a, b) => a.parsed.frame - b.parsed.frame)
      .map((m) => m.entry);
    const range = frameRangeLabel(start, end, width);
    const name = `${base ? `${base}${separator || "."}` : ""}${range}${extension ? `.${extension}` : ""}`;
    const group: FrameGroup = {
      name,
      base,
      extension,
      kind,
      start,
      end,
      count: sortedMembers.length,
      missing,
      size: sortedMembers.reduce((sum, m) => sum + (m.size ?? 0), 0),
      width,
      members: sortedMembers,
    };
    groups.push(group);
    for (const m of sortedMembers) grouped.set(m, group);
  }

  const emitted = new Set<FrameGroup>();
  const out: TreeEntry[] = [];
  for (const entry of entries) {
    const group = grouped.get(entry);
    if (!group) {
      out.push(entry);
      continue;
    }
    if (emitted.has(group)) continue;
    emitted.add(group);
    out.push({
      name: group.name,
      type: "file",
      size: group.size,
      frames: {
        kind: group.kind,
        start: group.start,
        end: group.end,
        count: group.count,
        missing: group.missing,
        width: group.width,
      },
    });
  }
  return { entries: out, groups };
}

// ── Version runs (the "non-monotonic version" flag) ─────────────────

export interface VersionRun {
  /** The name with the version token blanked (`shot_comp_v#.exr`). */
  key: string;
  /** Version numbers present, ascending. */
  versions: number[];
  /** Versions missing between the lowest and the highest. */
  missing: number[];
}

/**
 * Version numbers per file base. A render folder that jumps v001 → v003 has a
 * gap, and that is what gets flagged after an import; a name with no `v###`
 * token is ignored. Two `ext`-sibling names share one run only when the rest
 * of the name matches exactly.
 */
export function versionRuns(names: readonly string[]): VersionRun[] {
  const byKey = new Map<string, Set<number>>();
  for (const name of names) {
    const token = parseVersionToken(name);
    if (!token) continue;
    const key = `${name.slice(0, token.index)}v#${name.slice(token.index + token.text.length)}`;
    const set = byKey.get(key);
    if (set) set.add(token.version);
    else byKey.set(key, new Set([token.version]));
  }
  const runs: VersionRun[] = [];
  for (const [key, set] of byKey) {
    const versions = [...set].sort((a, b) => a - b);
    const missing: number[] = [];
    for (let v = versions[0]!; v <= versions[versions.length - 1]!; v++) {
      if (!set.has(v)) missing.push(v);
    }
    runs.push({ key, versions, missing });
  }
  return runs.sort((a, b) => a.key.localeCompare(b.key));
}

/** What a collapse pass did, for the import summary note. */
export interface FrameCollapseSummary {
  /** Sequences collapsed into one card. */
  sequences: number;
  /** File entries folded into those cards. */
  frames: number;
  /** Collapsed sequences that have gaps. */
  gaps: number;
  /** Version runs with a missing version. */
  versionGaps: number;
  /** Up to three collapsed names, for the toast. */
  examples: string[];
}

export function emptyCollapseSummary(): FrameCollapseSummary {
  return { sequences: 0, frames: 0, gaps: 0, versionGaps: 0, examples: [] };
}

/** Fold one folder's collapsed groups into a running summary (mutates and returns it). */
export function mergeCollapseSummary(
  into: FrameCollapseSummary,
  groups: readonly FrameGroup[],
): FrameCollapseSummary {
  for (const group of groups) {
    into.sequences += 1;
    into.frames += group.count;
    if (group.missing.length > 0) into.gaps += 1;
    if (into.examples.length < 3) into.examples.push(group.name);
  }
  return into;
}

/** The import toast for a collapse pass, or null when nothing collapsed. */
export function frameSummaryNote(
  summary: FrameCollapseSummary | undefined,
): { title: string; description: string } | null {
  if (!summary || summary.sequences === 0) return null;
  const parts = [
    `${summary.frames} files shown as ${summary.sequences} sequence card${summary.sequences === 1 ? "" : "s"}`,
  ];
  if (summary.gaps > 0) parts.push(`${summary.gaps} with gaps`);
  if (summary.versionGaps > 0) {
    parts.push(`${summary.versionGaps} version gap${summary.versionGaps === 1 ? "" : "s"}`);
  }
  const examples = summary.examples.length > 0 ? ` (${summary.examples.join(", ")})` : "";
  return {
    title: "Frame sequences collapsed",
    description: `${parts.join(", ")}${examples}.`,
  };
}


