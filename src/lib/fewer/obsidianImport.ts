/**
 * Obsidian vault note pass (T-417): the channel-aware half of the profile.
 *
 * The walk already skipped `.obsidian`/`.trash` and flagged the root; this pass
 * reads every Markdown note's text and parses it. Text comes from whatever the
 * channel left on the leaf: a File System Access handle, the Blob the entry
 * walker and `webkitdirectory` fallback keep, or the text the server walk put
 * there (it has no client-side bytes).
 *
 * Caps live in VAULT_NOTE_LIMITS: a vault bigger than the budget is imported as
 * a plain folder for the surplus, and the caller reports what was skipped.
 */
import type { TreeEntry } from "./types";
import { yieldToUI } from "./asyncYield";
import {
  VAULT_NOTE_LIMITS,
  isVaultNote,
  parseVaultNote,
  type VaultNote,
} from "./obsidianVault";

export interface VaultReadSummary {
  notes: VaultNote[];
  /** Notes left unparsed: too large, over the note count, or over the byte cap. */
  skipped: number;
  /** Notes whose bytes could not be read at all. */
  unreadable: number;
  /** Total characters read, for the summary toast. */
  bytes: number;
}

async function readLeafText(entry: TreeEntry): Promise<string | null> {
  const handle = entry.fsHandle as FileSystemFileHandle | null | undefined;
  if (handle && handle.kind === "file") {
    try {
      return await (await handle.getFile()).text();
    } catch {
      return null;
    }
  }
  if (entry.archiveBlob) {
    try {
      return await entry.archiveBlob.text();
    } catch {
      return null;
    }
  }
  return entry.noteText ?? null;
}

interface NoteLeaf {
  entry: TreeEntry;
  /** Path relative to the vault root, e.g. "Notes/Foo.md". */
  relPath: string;
}

function collectNoteLeaves(root: TreeEntry): NoteLeaf[] {
  const out: NoteLeaf[] = [];
  const walk = (entry: TreeEntry, prefix: string) => {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.type === "file") {
      if (isVaultNote(entry.name)) out.push({ entry, relPath: rel });
      return;
    }
    for (const child of entry.children ?? []) walk(child, rel);
  };
  for (const child of root.children ?? []) walk(child, "");
  return out;
}

/** Read and parse every note in the tree, within VAULT_NOTE_LIMITS. */
export async function readVaultNotes(tree: TreeEntry): Promise<VaultReadSummary> {
  const leaves = collectNoteLeaves(tree);
  const notes: VaultNote[] = [];
  let bytes = 0;
  let skipped = 0;
  let unreadable = 0;
  const batchSize = 25;

  const readOne = async (leaf: NoteLeaf): Promise<{ leaf: NoteLeaf; text: string | null; over: boolean }> => {
    if ((leaf.entry.size ?? 0) > VAULT_NOTE_LIMITS.maxNoteBytes) {
      return { leaf, text: null, over: true };
    }
    const text = await readLeafText(leaf.entry);
    return { leaf, text, over: false };
  };

  for (let i = 0; i < leaves.length; i += batchSize) {
    const batch = leaves.slice(i, i + batchSize);
    const read = await Promise.all(batch.map(readOne));
    for (const item of read) {
      if (item.over) {
        skipped++;
        continue;
      }
      if (item.text === null) {
        unreadable++;
        continue;
      }
      if (
        item.text.length > VAULT_NOTE_LIMITS.maxNoteBytes ||
        notes.length >= VAULT_NOTE_LIMITS.maxNotes ||
        bytes + item.text.length > VAULT_NOTE_LIMITS.maxTotalBytes
      ) {
        skipped++;
        continue;
      }
      bytes += item.text.length;
      notes.push(parseVaultNote(item.leaf.relPath, item.text));
    }
    await yieldToUI();
  }

  return { notes, skipped, unreadable, bytes };
}
