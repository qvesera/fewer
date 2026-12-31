/**
 * Folder import action: step 3 of the unified 3-step import flow.
 * Plain async function: no React, no toasts. Caller surfaces the result.
 * Ported from handleConfirmImport in FewerApp.tsx.
 */
import type { ImportOptions } from "@/lib/fewer/importOptions";
import type { ImportActionResult, ImportProgressFn } from "@/lib/fewer/importFlow";
import { buildProgress, collectAutoHideNotes } from "@/lib/fewer/importFlow";
import { pickDirectoryTree } from "@/lib/fewer/fileSystem";
import {
  buildTreeFromEntry,
  buildTreeFromHandle,
  setStoredRootHandle,
} from "@/lib/fewer/fileSystem";
import { chunkTreeToGraph } from "@/lib/fewer/treeToGraph";
import { frameSummaryNote } from "@/lib/fewer/naming";
import { resolveRootLocalPath } from "@/lib/fewer/fileOps";
import type { TreeEntry } from "@/lib/fewer/types";
import type { DroppedDirectorySource } from "@/lib/fewer/dropImport";
import { applyVaultMetadata } from "@/lib/fewer/obsidianVault";
import { AUTO_PROFILE_ID } from "@/lib/fewer/importProfiles";
import { readVaultNotes, type VaultReadSummary } from "@/lib/fewer/obsidianImport";
import { useGraphStore } from "@/store/graphStore";
/** Produce the tree for a dropped folder through whichever channel delivered it. */
async function treeFromDropped(
  source: DroppedDirectorySource,
  options: ImportOptions,
): Promise<TreeEntry | null> {
  switch (source.kind) {
    case "handle":
      setStoredRootHandle(source.handle);
      return await buildTreeFromHandle(source.handle, 0, options);
    case "entry":
      return await buildTreeFromEntry(source.entry, 0, options);
    default:
      return null;
  }
}

/** Ask the local dev server to walk a dropped directory path (applies the same
 * ImportOptions the browser-side walk would). Falls back to browser drag APIs. */
async function fetchLocalTree(
  dirPath: string,
  options: ImportOptions,
): Promise<TreeEntry | null> {
  const res = await fetch("/api/list-directory", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: dirPath, options }),
  });
  const json = await res.json().catch(() => null) as { tree?: TreeEntry | null; error?: string } | null;
  if (!res.ok) {
    throw new Error(json?.error ?? `Server returned ${res.status}`);
  }
  return json?.tree ?? null;
}

/**
 * @param options Saved import settings from the store.
 * @param dropped Optional pre-obtained directory (e.g. from a native
 *   drag-and-drop). When provided the native folder picker is skipped.
 * @param onProgress Optional live progress (phase + done/total when known).
 */
export async function runFolderImport(
  options: ImportOptions,
  dropped?: DroppedDirectorySource,
  onProgress?: ImportProgressFn,
): Promise<ImportActionResult> {
  try {
    // Desktop shell: ALWAYS walk via the shell's list_dir RPC. Import is a
    // core capability (plan: desktop free = import + canvas), and the
    // webview fallback (<input webkitdirectory>) presents a file-only chooser
    // in WebKitGTK: no folder selection at all (reported 2026-10-03). The
    // native dialog is folder-only and the walk needs no server. Absolute
    // paths survive, so localRootPath is known exactly and Open-in-Explorer /
    // saved graphs resolve without a filesystem search.
    let tree: TreeEntry | null = null;
    if (dropped) {
      tree = await treeFromDropped(dropped, options);
    } else {
      tree = await pickDirectoryTree(options, undefined, onProgress);
    }
    if (!tree) {
      return { ok: false, cancelled: true, title: "Import cancelled" };
    }

    // Obsidian vault profile (T-417, T-419): the vault pass runs when the
    // profile is the Obsidian one, or when "auto" resolved to it at the walk
    // root. `vaultDetected` is the walk's own finding: it saw `.obsidian`
    // before its filters dropped the folder, so the tree itself no longer
    // carries the evidence.
    const vaultActive =
      options.profile === "obsidian" ||
      (options.profile === AUTO_PROFILE_ID && tree.vaultDetected === true);
    let vault: VaultReadSummary | null = null;
    if (vaultActive) {
      onProgress?.({ phase: "Reading notes" });
      vault = await readVaultNotes(tree);
      onProgress?.({ phase: "Resolving links" });
    }

    const { nodes: builtNodes, edges, hiddenFileIds, frames } = await chunkTreeToGraph(
      tree,
      { includeFiles: options.includeFiles },
      buildProgress(onProgress),
    );

    // Tags stamped onto the note cards and wikilinks as link edges, computed
    // before the store write: setGraph replaces the node array, so the tag ids
    // have to be on the nodes it receives.
    const meta = vault
      ? applyVaultMetadata(builtNodes, vault.notes, useGraphStore.getState().tags ?? [], tree.name)
      : null;
    const nodes = meta ? meta.nodes : builtNodes;

    useGraphStore.setState({
      dataSource: "directory",
      includeFiles: options.includeFiles,
      maxDisplayDepth: options.displayMaxDepth,
      ...(meta ? { tags: meta.tags } : {}),
    });
    useGraphStore.getState().setGraph(
      nodes,
      edges,
      false,
      hiddenFileIds,
      meta ? { vaultLinks: meta.linkEdges } : undefined,
    );

    // Resolve the imported root to its absolute path on the dev machine once,
    // so later opens (and saved graphs) use it directly instead of searching.
    onProgress?.({ phase: "Finishing up" });
    await resolveRootLocalPath();

    const notes = await collectAutoHideNotes();
    // Collapsed frame sequences and version gaps (T-004): one toast line.
    const frameNote = frameSummaryNote(frames);
    if (frameNote) notes.push(frameNote);

    // "Look Inside Archives": tell the user what was expanded, and why
    // anything was not. The walkers own the bytes, so they report via
    // takeLastExpansion().
    if (options.expandArchives) {
      const { takeLastExpansion, expandNotes } = await import("./archiveExpand");
      const expansion = takeLastExpansion();
      if (expansion && expansion.expanded > 0) {
        notes.push({
          title: `Expanded ${expansion.expanded} archive${expansion.expanded === 1 ? "" : "s"}`,
          description: `${expansion.members.toLocaleString()} entries read from inside the folder.`,
        });
      }
      if (expansion) notes.push(...expandNotes(expansion));
    }

    // Obsidian vault profile: say what the notes gave us, and what the caps
    // left out, so a skipped note is never a silent surprise (T-417).
    if (vault && meta) {
      const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
      const parts: string[] = [];
      if (meta.tagsCreated > 0) parts.push(plural(meta.tagsCreated, "tag", "tags"));
      if (meta.linkCount > 0) parts.push(plural(meta.linkCount, "link", "links"));
      if (vault.skipped > 0) parts.push(`${plural(vault.skipped, "note", "notes")} skipped (size or read cap)`);
      if (vault.unreadable > 0) parts.push(`${plural(vault.unreadable, "note", "notes")} unreadable`);
      notes.push({
        title: "Obsidian vault read",
        description: parts.length > 0 ? parts.join(", ") : "No frontmatter tags or wikilinks found.",
      });
    }

    return {
      ok: true,
      title: "Directory loaded",
      description: `${tree.name}: ${nodes.length} entries`,
      notes,
    };
  } catch (err) {
    return {
      ok: false,
      title: "Could not open directory",
      error: err instanceof Error ? err.message : "Unknown error",
    };
  }
}