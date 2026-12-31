"use client";

import type { TreeEntry } from "./types";
import type { ImportOptions } from "./importOptions";
import { DEFAULT_IMPORT_OPTIONS } from "./importOptions";
import { isExtAllowed, isSkipped } from "./fsFilters";
import {
  GENERIC_RESOLVED_PROFILE,
  resolveImportProfile,
  type ProfileRootEntry,
  type ResolvedImportProfile,
} from "./importProfiles";
import { isArchiveName } from "./archiveExpand";
import { sortTreeFoldersFirst } from "./treeSort";
import type { ImportProgressFn } from "./importFlow";
import { yieldToUI } from "./asyncYield";

/** Files filtered per main-thread slice while reading a picked folder. */
const READ_CHUNK = 2000;

/**
 * Segment guard for a picked file's path: every directory on the way in gets
 * the same answer the walkers give (profile skips, hidden, VENDORED_DIRS,
 * depth, T-419). The file name itself is checked by `filterInputFiles`.
 */
function pathAllowed(
  parts: string[],
  options: ImportOptions,
  profile: ResolvedImportProfile = GENERIC_RESOLVED_PROFILE,
): boolean {
  for (let i = 0; i < parts.length - 1; i++) {
    if (isSkipped(parts[i]!, options, profile, true)) return false;
  }
  // Check depth (parts.length - 1 = depth from root)
  if (options.maxDepth > 0 && parts.length - 1 > options.maxDepth) return false;
  return true;
}

function filterInputFiles(
  allFiles: File[],
  options: ImportOptions,
  profile: ResolvedImportProfile = GENERIC_RESOLVED_PROFILE,
): File[] {
  return allFiles.filter((file) => {
    const parts = file.webkitRelativePath.split("/");
    if (!pathAllowed(parts, options, profile)) return false;
    if (isSkipped(file.name, options, profile, false)) return false;
    // Check extension (only when includeFiles is true). An archive passes even
    // when its extension is not whitelisted, because expanding it is the whole
    // point of the option: the filter then applies to the files INSIDE it.
    if (
      options.includeFiles &&
      !isExtAllowed(file.name, options) &&
      !(options.expandArchives && isArchiveName(file.name))
    ) {
      return false;
    }
    return true;
  });
}

/** Insert every directory along a picked file's path as a folder node. The
 *  picker only reports files, so this is how folders exist independently of
 *  whether any of their files survive the import filters. */
function insertFolderPath(tree: TreeEntry, parts: string[]) {
  let current = tree;
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i];
    current.children = current.children ?? [];
    let next = current.children.find(
      (c) => c.type === "folder" && c.name === part
    );
    if (!next) {
      next = { name: part, type: "folder", children: [] };
      current.children.push(next);
    }
    current = next;
  }
}

function insertInputPath(tree: TreeEntry, parts: string[], file: File) {
  let current = tree;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const isLast = i === parts.length - 1;
    if (isLast) {
      current.children = current.children ?? [];
      current.children.push({
        name: part,
        type: "file",
        size: file.size,
        // The picker already handed us a disk-backed Blob for every file;
        // keep it so the archive reader never has to re-acquire the bytes.
        archiveBlob: file,
      });
    } else {
      current.children = current.children ?? [];
      let next = current.children.find(
        (c) => c.type === "folder" && c.name === part
      );
      if (!next) {
        next = { name: part, type: "folder", children: [] };
        current.children.push(next);
      }
      current = next;
    }
  }
}

function buildTreeFromFileList(
  allFiles: File[],
  filteredFiles: File[],
  options: ImportOptions,
  profile: ResolvedImportProfile = GENERIC_RESOLVED_PROFILE,
  vaultDetected = false,
): TreeEntry {
  const rootName = allFiles[0].webkitRelativePath.split("/")[0] || "root";
  const tree: TreeEntry = {
    name: rootName,
    type: "folder",
    children: [],
    ...(vaultDetected ? { vaultDetected: true } : {}),
  };

  // Both passes sort by path so parents are processed first.
  const byPath = (a: File, b: File) =>
    a.webkitRelativePath.localeCompare(b.webkitRelativePath);

  // Pass 1: the folder skeleton from ALL picked paths (guarded by hidden /
  // vendored / depth only). A directory whose files are all filtered out by
  // extensions still exists on disk, so it must reach the skip-empty decision.
  for (const file of [...allFiles].sort(byPath)) {
    const parts = file.webkitRelativePath.split("/");
    if (!pathAllowed(parts, options, profile)) continue;
    insertFolderPath(tree, parts.slice(1)); // drop root
  }

  // Pass 2: attach the files that survived the filters.
  filteredFiles.sort(byPath);
  for (const file of filteredFiles) {
    const parts = file.webkitRelativePath.split("/").slice(1); // drop root
    insertInputPath(tree, parts, file);
  }
  return tree;
}

function removeEmptyFolders(entry: TreeEntry): boolean {
  if (!entry.children || entry.children.length === 0) {
    return entry.type === "file"; // keep files, mark folders for removal
  }
  entry.children = entry.children.filter((child) => {
    if (child.type === "folder") return removeEmptyFolders(child);
    return true; // always keep files
  });
  return entry.children.length > 0;
}

function showInputPicker(): Promise<FileList | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.setAttribute("webkitdirectory", "");
    input.style.position = "fixed";
    input.style.left = "-9999px";

    const settle = (value: FileList | null) => {
      input.remove();
      resolve(value);
    };

    input.onchange = () => settle(input.files);

    input.onerror = () => {
      input.remove();
      reject(new Error("Directory selection failed."));
    };

    // Dismissing the OS picker fires `cancel` and nothing else. Without this the
    // promise never settles: the import stays "in flight" forever and the dialog
    // (which refuses to close mid-import) wedges the whole app. Standard since
    // Chrome 113 / Safari 16.4 / Firefox.
    input.addEventListener("cancel", () => settle(null));

    document.body.appendChild(input);
    input.click();
  });
}

/**
 * The root listing a `webkitdirectory` pick implies: the first path segment is
 * the picked folder and the second is a top-level entry. Three or more segments
 * mean the entry is a directory (the picker only reports files), so
 * `root/Assets/Foo/x.png` lists `Assets` as a folder.
 */
function rootListingFromFiles(allFiles: File[]): ProfileRootEntry[] {
  const seen = new Map<string, boolean>();
  for (const file of allFiles) {
    const parts = file.webkitRelativePath.split("/");
    const name = parts[1];
    if (!name) continue;
    const isDir = parts.length > 2;
    if (isDir || !seen.has(name)) seen.set(name, isDir);
  }
  return [...seen].map(([name, isDir]) => ({ name, isDir }));
}

/**
 * Fallback method using <input type="file" webkitdirectory>.
 * Processes the flat file list and reconstructs the directory hierarchy
 * from webkitRelativePath. Applies the same ImportOptions filtering.
 */
export async function pickDirectoryViaInput(
  options: ImportOptions = DEFAULT_IMPORT_OPTIONS,
  onProgress?: ImportProgressFn,
): Promise<TreeEntry | null> {
  const files = await showInputPicker();
  const allFiles = Array.from(files ?? []);
  if (allFiles.length === 0) return null;

  // Profile detection (T-417, T-419): the raw list still holds `.obsidian/...`
  // paths, so "auto" resolves before the filter drops the hidden folders.
  const vaultDetected = allFiles.some(
    (file) => file.webkitRelativePath.split("/")[1] === ".obsidian",
  );
  const profile = resolveImportProfile(options.profile, rootListingFromFiles(allFiles), options);

  // Filter in chunks: one synchronous pass over 100k+ File objects blocks the
  // main thread for long enough that the dialog's progress bar would freeze at
  // 0%. filterInputFiles is per-file, so chunking changes nothing but the yields.
  const filteredFiles: File[] = [];
  const total = allFiles.length;
  for (let i = 0; i < total; i += READ_CHUNK) {
    const end = Math.min(i + READ_CHUNK, total);
    filteredFiles.push(...filterInputFiles(allFiles.slice(i, end), options, profile));
    onProgress?.({ phase: "Reading folder", processed: end, total });
    await yieldToUI();
  }

  const tree = buildTreeFromFileList(allFiles, filteredFiles, options, profile, vaultDetected);

  // Expand archives BEFORE pruning empty folders: an expanded archive holds
  // real children, and pruning first would treat it as an empty directory and
  // delete it. Only runs when the option is on (it is off by default).
  if (options.expandArchives) {
    onProgress?.({ phase: "Expanding archives" });
    const { expandArchives } = await import("./archiveExpand");
    await expandArchives(tree, async (leaf) => leaf.archiveBlob ?? null, options);
  }

  // When includeFiles is false, we can't tell if a folder had files
  // (webkitdirectory only gives us file paths), so skip this check
  if (options.skipEmptyFolders && options.includeFiles) {
    removeEmptyFolders(tree);
  }

  sortTreeFoldersFirst(tree);
  return tree;
}