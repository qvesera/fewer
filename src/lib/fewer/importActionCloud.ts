/**
 * Cloud import action: step 3 of the unified 3-step import flow.
 * Plain async function: no React, no toasts. Caller surfaces the result.
 * Ported from handleImport in CloudBrowserDialog.tsx.
 */
import type { ImportOptions } from "@/lib/fewer/importOptions";
import type { ImportActionResult, ImportProgressFn, OriginSource } from "@/lib/fewer/importFlow";
import { buildProgress, collectAutoHideNotes, importFailure } from "@/lib/fewer/importFlow";
import { buildCloudTree } from "@/hooks/use-cloud";
import { chunkTreeToGraph, filterTree } from "@/lib/fewer/treeToGraph";
import { frameSummaryNote } from "@/lib/fewer/naming";
import type { TreeEntry } from "@/lib/fewer/types";
import { useGraphStore } from "@/store/graphStore";

export async function runCloudImport(
  source: Extract<OriginSource, { origin: "cloud" }>,
  options: ImportOptions,
  onProgress?: ImportProgressFn,
): Promise<ImportActionResult> {
  try {
    if (!source.connectionId || !source.ref) {
      return {
        ok: false,
        title: "Nothing selected",
        error: "Pick a cloud folder first.",
      };
    }

    onProgress?.({ phase: "Listing files" });
    const tree = await buildFilteredCloudTree(source, options);
    if (!tree) {
      return {
        ok: false,
        title: "Nothing to import",
        error: "All entries were filtered out by the import options.",
      };
    }

    const { nodes, edges, hiddenFileIds, frames } = await chunkTreeToGraph(
      tree,
      {
        idPrefix: `cloud-${source.provider}`,
        includeFiles: options.includeFiles,
      },
      buildProgress(onProgress),
    );

    useGraphStore.setState({
      dataSource: `cloud:${source.provider}`,
      maxDisplayDepth: options.displayMaxDepth,
      localRootPath: null,
    });
    useGraphStore.getState().setGraph(nodes, edges, false, hiddenFileIds);

    const notes = await collectAutoHideNotes();
    const frameNote = frameSummaryNote(frames);
    if (frameNote) notes.push(frameNote);

    return {
      ok: true,
      title: "Imported from cloud",
      description: `${source.name || tree.name}: ${nodes.length} entries`,
      notes,
    };
  } catch (err) {
    return importFailure(err);
  }
}

/** Fetch the provider tree for a cloud source and apply the shared import
 *  filters. Throws on empty (caller's catch maps it to a failure result). */
async function buildFilteredCloudTree(
  source: Extract<OriginSource, { origin: "cloud" }>,
  options: ImportOptions,
): Promise<TreeEntry | null> {
  // Honor the shared scan-depth option. 0 = unlimited on the panel, but the
  // provider API needs a bound: 10 covers the slider's full range.
  const depth = options.maxDepth > 0 ? options.maxDepth : 10;
  const raw = await buildCloudTree(source.connectionId!, source.provider, source.ref!, depth);
  if (!raw) throw new Error("Empty tree");
  return filterTree(raw, options);
}