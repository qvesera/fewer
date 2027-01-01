import type { TreeEntry } from "@/lib/fewer/types";

/** What a path is on one side of a compare. */
export type EntryKind = "file" | "folder";

/**
 * The 8 states of a directory compare (T-290). Every path that exists in
 * either tree falls into exactly one of them, decided by its kind on each side
 * (`undefined` = absent):
 *
 * | prev   | next   | state            |
 * | ------ | ------ | ---------------- |
 * | absent | file   | `added-file`     |
 * | absent | folder | `added-folder`   |
 * | file   | absent | `removed-file`   |
 * | folder | absent | `removed-folder` |
 * | file   | file   | `modified` when the reported size or last-modified date differs, else `same` |
 * | folder | folder | `same` (children carry their own states) |
 * | file   | folder | `file-to-folder` |
 * | folder | file   | `folder-to-file` |
 */
export type CompareState =
  | "same"
  | "modified"
  | "added-file"
  | "added-folder"
  | "removed-file"
  | "removed-folder"
  | "file-to-folder"
  | "folder-to-file";

/** All 8 states, in a stable order for legends and summary tables. */
export const COMPARE_STATES: readonly CompareState[] = [
  "same",
  "modified",
  "added-file",
  "added-folder",
  "removed-file",
  "removed-folder",
  "file-to-folder",
  "folder-to-file",
];

export interface TreeDiff {
  /** Paths present in `next` but not `prev` (files and folders). */
  added: string[];
  /** Paths present in `prev` but not `next` (files and folders). */
  removed: string[];
  /** Files on both sides whose reported size or last-modified date differs. */
  modified: string[];
  /**
   * Removed/added file pairs that look like one file renamed (T-424): equal
   * reported size and last-modified date, different basename. A pairing kept
   * beside the 8 states, not a state of its own: both paths keep their own
   * state and stay in `added` / `removed`.
   */
  renamed: { from: string; to: string }[];
  /** Every path in `prev` or `next` mapped to its one compare state. */
  states: Map<string, CompareState>;
}

/** What one path carries on one side: the facts the compare decisions need. */
interface FlatEntry {
  kind: EntryKind;
  size?: number;
  mtime?: number;
}

/**
 * Flatten a tree into path -> (kind, size, mtime). Paths are "/"-joined from
 * the root name, e.g. "root/src/index.ts".
 */
function flatten(entry: TreeEntry, prefix: string, out: Map<string, FlatEntry>): void {
  const path = prefix ? `${prefix}/${entry.name}` : entry.name;
  out.set(path, {
    kind: entry.type === "folder" ? "folder" : "file",
    size: entry.size,
    mtime: entry.mtime,
  });
  if (entry.children) {
    for (const child of entry.children) flatten(child, path, out);
  }
}

/** Both sides report the value and it differs; a value missing on one side proves nothing. */
function differs(a: number | undefined, b: number | undefined): boolean {
  return a !== undefined && b !== undefined && a !== b;
}

/** The 8-state decision for one path; `undefined` on a side means absent. */
function stateOf(prev: FlatEntry | undefined, next: FlatEntry | undefined): CompareState {
  if (!prev) return next?.kind === "folder" ? "added-folder" : "added-file";
  if (!next) return prev.kind === "folder" ? "removed-folder" : "removed-file";
  if (prev.kind !== next.kind) return prev.kind === "file" ? "file-to-folder" : "folder-to-file";
  if (prev.kind === "file" && (differs(prev.size, next.size) || differs(prev.mtime, next.mtime))) {
    return "modified";
  }
  // A folder on both sides is `same` here: its children carry their own states.
  // A size or date reported on one side only cannot prove a change, so it stays
  // `same` instead of claiming something nobody can see (a baseline stored
  // before dates existed carries no mtime, and must not flood the digest).
  return "same";
}

/** Basename of a flattened path. */
function basename(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

/** A file's "same bytes, same date" identity for the rename heuristic. */
function signature(entry: FlatEntry): string | null {
  return entry.size !== undefined && entry.mtime !== undefined
    ? `${entry.size}:${entry.mtime}`
    : null;
}

/**
 * Pair removed and added files that carry the same (size, mtime) signature
 * under a different basename (T-424). Only a 1:1 signature counts: when two
 * files share it there is no telling which became which, so nothing is claimed.
 * Same basename under another folder is a move, not a rename, and is left out.
 */
function pairRenames(
  prevEntries: Map<string, FlatEntry>,
  nextEntries: Map<string, FlatEntry>,
  added: string[],
  removed: string[],
): { from: string; to: string }[] {
  const bySignature = (paths: string[], entries: Map<string, FlatEntry>) => {
    const map = new Map<string, string[]>();
    for (const path of paths) {
      const entry = entries.get(path);
      if (!entry || entry.kind !== "file") continue;
      const sig = signature(entry);
      if (!sig) continue;
      const list = map.get(sig);
      if (list) list.push(path);
      else map.set(sig, [path]);
    }
    return map;
  };

  const removedBySig = bySignature(removed, prevEntries);
  const addedBySig = bySignature(added, nextEntries);
  const renamed: { from: string; to: string }[] = [];
  for (const [sig, froms] of removedBySig) {
    const tos = addedBySig.get(sig);
    if (!tos || froms.length !== 1 || tos.length !== 1) continue;
    const from = froms[0]!;
    const to = tos[0]!;
    if (basename(from) === basename(to)) continue;
    renamed.push({ from, to });
  }
  renamed.sort((a, b) => a.from.localeCompare(b.from));
  return renamed;
}

/**
 * Compare two directory trees. `added` / `removed` are the path-set difference
 * the watch digest reads (unchanged semantics, sorted alphabetically); `states`
 * carries the 8-state compare model for every path in either tree, `modified`
 * lists the files whose size or date differs, and `renamed` pairs what looks
 * like one file moved to a new name.
 */
export function diffTrees(prev: TreeEntry | null, next: TreeEntry): TreeDiff {
  const prevEntries = new Map<string, FlatEntry>();
  const nextEntries = new Map<string, FlatEntry>();
  if (prev) flatten(prev, "", prevEntries);
  flatten(next, "", nextEntries);

  const states = new Map<string, CompareState>();
  const added: string[] = [];
  const removed: string[] = [];
  const modified: string[] = [];

  for (const [path, nextEntry] of nextEntries) {
    const prevEntry = prevEntries.get(path);
    const state = stateOf(prevEntry, nextEntry);
    states.set(path, state);
    if (!prevEntry) added.push(path);
    else if (state === "modified") modified.push(path);
  }
  for (const [path, prevEntry] of prevEntries) {
    if (nextEntries.has(path)) continue;
    states.set(path, stateOf(prevEntry, undefined));
    removed.push(path);
  }

  added.sort((a, b) => a.localeCompare(b));
  removed.sort((a, b) => a.localeCompare(b));
  modified.sort((a, b) => a.localeCompare(b));
  const renamed = pairRenames(prevEntries, nextEntries, added, removed);
  return { added, removed, modified, renamed, states };
}