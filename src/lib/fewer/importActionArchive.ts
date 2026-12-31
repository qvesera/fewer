/**
 * Archive import action: step 3 of the unified 3-step import flow.
 * Plain async function: no React, no toasts. Caller surfaces the result.
 *
 * Reads the archive's listing only, then applies the shared ImportOptions
 * exactly like the file import does.
 */
import type { ImportOptions } from "@/lib/fewer/importOptions";
import type { ImportActionResult, ImportProgressFn } from "@/lib/fewer/importFlow";
import { buildProgress, collectAutoHideNotes, importFailure } from "@/lib/fewer/importFlow";
import { formatBytes } from "@/lib/fewer/stats";
import { chunkTreeToGraph, filterTree } from "@/lib/fewer/treeToGraph";
import { frameSummaryNote } from "@/lib/fewer/naming";
import { useGraphStore } from "@/store/graphStore";

export async function runArchiveImport(
  source: { file: File | null; name: string },
  options: ImportOptions,
  onProgress?: ImportProgressFn,
): Promise<ImportActionResult> {
  if (!source.file) {
    return {
      ok: false,
      title: "Nothing to import",
      error: "Choose an archive file first.",
    };
  }

  try {
    onProgress?.({ phase: "Reading archive" });

    // Dynamic import keeps the parser out of the startup bundle (same as
    // runFileImport's parsers import).
    const { listArchive, MAX_ARCHIVE_ENTRIES } = await import(
      "@/lib/fewer/archiveList"
    );
    const listing = await listArchive(source.file);

    const tree = filterTree(listing.tree, options);
    if (!tree) {
      return {
        ok: false,
        title: "Nothing to import",
        error: "All entries were filtered out by the import options.",
      };
    }
    // The root of an archive listing IS the archive (its children are the
    // entries inside it), so it is flagged as one: the changes script then
    // knows to replay into the archive rather than onto a folder.
    tree.isArchive = true;

    const { nodes, edges, hiddenFileIds, frames } = await chunkTreeToGraph(
      tree,
      {
        idPrefix: "archive-import",
        includeFiles: options.includeFiles,
      },
      buildProgress(onProgress),
    );

    useGraphStore.setState({
      dataSource: "file",
      includeFiles: options.includeFiles,
      maxDisplayDepth: options.displayMaxDepth,
      localRootPath: null,
    });
    useGraphStore.getState().setGraph(nodes, edges, false, hiddenFileIds);

    const notes = await collectAutoHideNotes();
    const frameNote = frameSummaryNote(frames);
    if (frameNote) notes.push(frameNote);
    if (listing.truncated) {
      const cap = MAX_ARCHIVE_ENTRIES.toLocaleString();
      notes.unshift({
        title: "Archive listing truncated",
        description: `The archive holds more than ${cap} entries: the first ${cap} were imported.`,
      });
    }

    return {
      ok: true,
      title: "Graph built from archive",
      description: `${source.name} (${formatBytes(source.file.size)}): ${nodes.length} entries`,
      notes,
    };
  } catch (err) {
    return importFailure(err, "Archive import failed");
  }
}