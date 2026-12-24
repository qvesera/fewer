/**
 * Auto-organize into folders by tag or by type (T-273).
 *
 * One-shot action: group the leaf cards in scope (the selection when there is
 * one, otherwise every leaf card) by the tag label or by the file category,
 * then move each into a folder named after its group. A folder that already
 * sits under the target parent with that name is reused, and a card already in
 * a folder of its group's name is left alone, so a second run is a no-op.
 *
 * Pure (no store, no React) so the grouping, naming and parent rules are
 * unit-testable; the store action turns the plan into a single undo step.
 */
import type { FewerEdge, FewerNode, Tag } from "./types";
import { CATEGORY_META, FILE_CATEGORIES } from "./categoryMeta";
import { categorizeByExtension } from "./categorize";
import { parentIndexOf } from "./graphIndex";

export type AutoOrganizeBy = "tag" | "type";

export interface AutoOrganizeFolder {
  /** Group key: the tag id (by tag) or the file category (by type). */
  key: string;
  /** Folder name, unique among the target parent's children. */
  label: string;
  /** Where the folder lives: the shared parent of its cards, or the top level. */
  parentId: string | null;
  /** Set when a folder with that label already exists there: reuse it. */
  existingId?: string;
}

export interface AutoOrganizePlan {
  by: AutoOrganizeBy;
  /** Folders to reuse or create, in order (categories in FILE_CATEGORIES order, tags alphabetically). */
  folders: AutoOrganizeFolder[];
  /** Leaf cards to move into `folder.key`. */
  moves: { nodeId: string; key: string }[];
  /** Leaf cards in scope with nothing to group by (untagged, or no known category). */
  unscoped: number;
  /** Folders in scope: organizing only groups leaf cards, so they are untouched. */
  foldersSkipped: number;
}

/** What the store action reports back for the toast copy. */
export interface AutoOrganizeResult {
  ok: boolean;
  /** Cards that moved into a folder. */
  moved: number;
  /** Folders created (a reused folder is not counted). */
  folders: number;
  /** Leaf cards in scope with no tag / no category to group by. */
  unscoped: number;
  reason?: string;
}

const ROOT_SOURCE = "root";

const fullLabel = (n: FewerNode) =>
  n.data.extension ? `${n.data.label}.${n.data.extension}` : n.data.label;

/**
 * Plan the organize action for `nodes` / `edges` / `tags`. `selectedIds` scopes
 * it to the selection; empty or omitted scopes it to every leaf card.
 */
export function planAutoOrganize(
  nodes: FewerNode[],
  edges: FewerEdge[],
  tags: Tag[],
  opts: { by: AutoOrganizeBy; selectedIds?: string[] },
): AutoOrganizePlan {
  const { by } = opts;
  const selected = new Set(opts.selectedIds ?? []);
  const inScope = (n: FewerNode) => selected.size === 0 || selected.has(n.id);

  const tagById = new Map(tags.map((t) => [t.id, t] as const));
  const leafCards = nodes.filter((n) => n.data.type === "file" && inScope(n));
  const foldersSkipped = nodes.filter((n) => n.data.type === "folder" && inScope(n)).length;

  // Group key -> cards. A card with several tags goes under its alphabetically
  // first tag; an id missing from the registry is ignored (shared graphs carry
  // tag ids without their tags).
  const groups = new Map<string, FewerNode[]>();
  const labelByKey = new Map<string, string>();
  let unscoped = 0;
  for (const card of leafCards) {
    let key: string | null = null;
    if (by === "tag") {
      const found = (card.data.tagIds ?? [])
        .map((id) => tagById.get(id))
        .filter((t): t is Tag => !!t)
        .sort((a, b) => a.label.localeCompare(b.label));
      if (found.length > 0) {
        key = found[0].id;
        labelByKey.set(key, found[0].label);
      }
    } else {
      const ext = card.data.extension ?? "";
      const raw = (card.data.category as string | undefined) ?? (ext ? categorizeByExtension(ext) : "");
      if (raw && raw in CATEGORY_META) {
        key = raw;
        labelByKey.set(key, CATEGORY_META[raw as keyof typeof CATEGORY_META].label);
      }
    }
    if (key === null) {
      unscoped++;
      continue;
    }
    const list = groups.get(key);
    if (list) list.push(card);
    else groups.set(key, [card]);
  }

  // Group order: file categories in their rail order, tags alphabetically.
  const keys = [...groups.keys()].sort((a, b) => {
    if (by === "type") {
      return FILE_CATEGORIES.indexOf(a as never) - FILE_CATEGORIES.indexOf(b as never);
    }
    return (labelByKey.get(a) ?? "").localeCompare(labelByKey.get(b) ?? "");
  });

  const { folders, moves } = planFolderMoves(
    nodes,
    edges,
    keys.map((key) => ({ key, label: labelByKey.get(key) ?? key, cards: groups.get(key)! })),
  );

  return { by, folders, moves, unscoped, foldersSkipped };
}

/** One group of cards that should end up in a folder named `label`. */
export interface FolderGroup {
  /** Stable key the plan's `moves` refer to (tag id, category, rule id). */
  key: string;
  /** Folder name to create or reuse. */
  label: string;
  /** Cards that belong in it. Only leaf file cards ever move; folders are skipped. */
  cards: FewerNode[];
}

/** Where each group's folder goes and which cards move into it. */
export interface FolderMovePlan {
  folders: AutoOrganizeFolder[];
  moves: { nodeId: string; key: string }[];
}

/**
 * Turn card groups into a folder plan: one folder per group, inside the parent
 * its cards share (top level when they do not), reusing a folder of that name
 * (matched case-insensitively, keeping the existing folder's spelling) that
 * already sits there, and naming a clash `Name (2)`. A card already in a
 * folder named after its group stays where it is, so a re-run changes nothing.
 *
 * Shared by Organize into folders (T-273) and the rules engine's
 * move-to-folder action (T-272), so both place folders the same way.
 */
export function planFolderMoves(
  nodes: FewerNode[],
  edges: FewerEdge[],
  groups: FolderGroup[],
): FolderMovePlan {
  const parentIndex = parentIndexOf(edges);
  const parentIdOf = (id: string): string | null => {
    const p = parentIndex.get(id);
    return !p || p === ROOT_SOURCE ? null : p;
  };
  const nodesById = new Map(nodes.map((n) => [n.id, n] as const));
  const labelOfFolder = (id: string | null) =>
    id ? nodesById.get(id)?.data.label ?? null : null;

  // Sibling names per parent, so a new folder never collides with a sibling.
  const siblings = new Map<string | null, { names: Set<string>; folders: Map<string, string> }>();
  const bucketFor = (parentId: string | null) => {
    let bucket = siblings.get(parentId);
    if (!bucket) {
      bucket = { names: new Set(), folders: new Map() };
      siblings.set(parentId, bucket);
    }
    return bucket;
  };
  for (const n of nodes) {
    const bucket = bucketFor(parentIdOf(n.id));
    bucket.names.add(fullLabel(n));
    // Folders are looked up case-insensitively: a rule or a tag spelled
    // "Shots" reuses an existing "shots" folder instead of making a second one.
    if (n.data.type === "folder") {
      const key = n.data.label.trim().toLowerCase();
      if (!bucket.folders.has(key)) bucket.folders.set(key, n.id);
    }
  }
  const sameName = (a: string | null | undefined, b: string) =>
    (a ?? "").trim().toLowerCase() === b.trim().toLowerCase();

  const folders: AutoOrganizeFolder[] = [];
  const moves: { nodeId: string; key: string }[] = [];

  for (const { key, label, cards } of groups) {
    const leafCards = cards.filter((c) => c.data.type === "file");
    if (leafCards.length === 0) continue;
    // The parent the whole group shares; mixed parents fall back to the top
    // level so no card is pulled out of a folder some of its group lives in.
    const sharedParents = new Set(leafCards.map((c) => parentIdOf(c.id)));
    const parentId = sharedParents.size === 1 ? [...sharedParents][0] : null;

    // Already organized: the group's cards all sit in a folder named after it.
    if (sharedParents.size === 1 && parentId !== null && sameName(labelOfFolder(parentId), label)) continue;

    const bucket = bucketFor(parentId);
    const existing = bucket.folders.get(label.trim().toLowerCase());
    let folderLabel = label;
    if (!existing) {
      let counter = 2;
      while (bucket.names.has(folderLabel)) folderLabel = `${label} (${counter++})`;
      bucket.names.add(folderLabel);
      bucket.folders.set(folderLabel.trim().toLowerCase(), ""); // reserve: no later group may take it
    }
    folders.push(existing ? { key, label, parentId, existingId: existing } : { key, label: folderLabel, parentId });

    for (const card of leafCards) {
      // Already in a folder named after its group (a re-run, or one the user
      // made by hand): leave it where it is.
      if (sameName(labelOfFolder(parentIdOf(card.id)), label)) continue;
      moves.push({ nodeId: card.id, key });
    }
  }

  return { folders, moves };
}

/** Toast copy for a finished run, shared by the menu and the palette command. */
export function autoOrganizeToast(
  result: AutoOrganizeResult,
  by: AutoOrganizeBy,
): { title: string; description: string } {
  const noun = by === "tag" ? "tag" : "type";
  if (!result.ok) {
    return {
      title: "Nothing to organize",
      description:
        result.unscoped > 0
          ? `${result.unscoped} ${result.unscoped === 1 ? "card has" : "cards have"} no ${noun} to group by.`
          : "Those cards are already organized.",
    };
  }
  const parts = [
    `${result.moved} ${result.moved === 1 ? "card" : "cards"} moved into ${result.folders} ${result.folders === 1 ? "folder" : "folders"}`,
  ];
  if (result.unscoped > 0) parts.push(`${result.unscoped} without a ${noun} left alone`);
  return {
    title: by === "tag" ? "Organized by tag" : "Organized by type",
    description: `${parts.join(", ")}: Ctrl+Z undoes it`,
  };
}
