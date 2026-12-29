"use client";

// ── Filter utilities ─────────────────────────────────────────────
// Shared by handle walker, entry walker, and webkitdirectory fallback.

import type { ImportOptions } from "./importOptions";
import { VENDORED_DIRS } from "./importOptions";
import type { ResolvedImportProfile } from "./importProfiles";

/**
 * Should the walk drop this entry?
 *
 * `profile` is the resolved import profile (T-419): its unconditional skips
 * (the Obsidian vault's `.obsidian` and `.trash`) apply whatever the hidden
 * option says, and its own ignore patterns apply wherever VENDORED_DIRS does,
 * i.e. unless includeVendored is on. `isDir` picks which ignore list applies:
 * a directory pattern never drops a file and a file pattern never drops a
 * folder.
 */
export function isSkipped(
  name: string,
  options: ImportOptions,
  profile: ResolvedImportProfile,
  isDir = true,
): boolean {
  if (profile.skipAlways(name)) return true;
  if (!options.includeHidden && name.startsWith(".")) return true;
  if (!options.includeVendored) {
    if (VENDORED_DIRS.has(name)) return true;
    if (isDir ? profile.skipDirs(name) : profile.skipFiles(name)) return true;
  }
  return false;
}

export function isExtAllowed(filename: string, options: ImportOptions): boolean {
  if (options.extensions.length === 0) return true;
  const ext = filename.split(".").pop() ?? "";
  const extToCompare = options.caseSensitiveExtensions ? ext : ext.toLowerCase();
  const allowedExts = options.caseSensitiveExtensions
    ? options.extensions
    : options.extensions.map((e) => e.toLowerCase());
  return allowedExts.includes(extToCompare);
}

// Shared empty-folder decision across handle and entry walkers.
// hasDiskEntries is the real on-disk check; childCount is the import result.
// ponytail: if includeFiles is false we MUST probe disk, no shortcut.
export function shouldKeepEmpty(
  childCount: number,
  hasDiskEntries: boolean,
  options: ImportOptions
): boolean {
  if (!options.skipEmptyFolders) return true;
  if (childCount > 0) return true;
  if (options.includeFiles) return false; // no children + files tracked = truly empty
  return hasDiskEntries; // keep folders that only contain un-imported files
}