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
 * | file   | file   | `modified` when the reported sizes differ, else `same` |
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
  /** Files on both sides whose reported sizes differ. */
  modified: string[];
  /** Every path in `prev` or `next` mapped to its one compare state. */
  states: Map<string, CompareState>;
}

/** One path on one side: the only two facts the 8-state decision needs. */
interface FlatEntry {
  kind: EntryKind;
  size?: number;
}

/**
 * Flatten a tree into path -> (kind, size). Paths are "/"-joined from the root
 * name, e.g. "root/src/index.ts".
 */
function flatten(entry: TreeEntry, prefix: string, out: Map<string, FlatEntry>): void {
  const path = prefix ? `${prefix}/${entry.name}` : entry.name;
  out.set(path, { kind: entry.type === "folder" ? "folder" : "file", size: entry.size });
  if (entry.children) {
    for (const child of entry.children) flatten(child, path, out);
  }
}

/** The 8-state decision for one path; `undefined` on a side means absent. */
function stateOf(prev: FlatEntry | undefined, next: FlatEntry | undefined): CompareState {
  if (!prev) return next?.kind === "folder" ? "added-folder" : "added-file";
  if (!next) return prev.kind === "folder" ? "removed-folder" : "removed-file";
  if (prev.kind !== next.kind) return prev.kind === "file" ? "file-to-folder" : "folder-to-file";
  if (
    prev.kind === "file" &&
    prev.size !== undefined &&
    next.size !== undefined &&
    prev.size !== next.size
  ) {
    return "modified";
  }
  // A folder on both sides is `same` here: its children carry their own states.
  // A file whose size is missing on either side cannot be proven to differ, so
  // it stays `same` instead of claiming a change nobody can see.
  return "same";
}

/**
 * Compare two directory trees. `added` / `removed` are the path-set difference
 * the watch digest reads (unchanged semantics, sorted alphabetically); `states`
 * carries the 8-state compare model for every path in either tree, and
 * `modified` lists the files whose sizes differ.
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
  return { added, removed, modified, states };
}