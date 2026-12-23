import type { FewerNode, FewerEdge } from "./types";
import type { Tag } from "./tags";
import type { Group } from "./groups";

/**
 * Serializable snapshot of a graph for a saved graph row.
 *
 * Graph *data* only: app settings (direction, edge styling, node dims,
 * theme, minimap, display filters, scroll action) are per-account user
 * settings, synced separately, and must NOT ride along with the graph. On load
 * the viewer's current settings win, so restoring a graph never clobbers them.
 */
/** v2 (T-124): adds the optional `groups` array. Readers tolerate both, 
 *  `normalizeSnapshot` stamps the current version and a missing `groups` is
 *  treated as "no groups", so v1 documents keep loading unchanged. */
export const SNAPSHOT_VERSION = 2;

export interface SavedGraphData {
  /** Schema version for snapshot normalization. Absent = legacy (treated as v0). */
  dataVersion?: number;
  nodes: FewerNode[];
  edges: FewerEdge[];
  /** Tag registry (id → Tag) so assigned colors/labels survive save/load & share. */
  tags?: Tag[];
  /** Canvas groups (T-124): titled boxes with explicit membership. Optional, 
   *  absent means "no groups" for documents saved before the layer existed. */
  groups?: Group[];
  /** Absolute path of the graph's root folder on the originating dev machine
   *  (resolved at import time). Lets a graph opened later, including from the
   *  cloud: open files/folders directly when the path is still there, instead
   *  of searching the filesystem each time. Optional: null/absent when the
   *  graph didn't come from a locally-resolvable directory. */
  localRootPath?: string | null;
  /**
   * The tree as it was imported (see `importBaseline.ts`). The "Export
   * Changes" script diffs against it, so a saved graph keeps the edits the
   * user made since the import, across sessions and devices.
   */
  baseline?: import("./importBaseline").BaselineEntry[];
}

export interface SavedGraph {
  id: string;
  name: string;
  data: SavedGraphData;
  created_at: string;
  updated_at: string;
  /** Pinned to the top of the saved-graph list. */
  is_favorite?: boolean;
  /** Set when the graph is in Trash (T-283): the row is recoverable until the
   *  purge window (30 days) lapses. Absent/null on a live row. */
  deleted_at?: string | null;
  /** Active share for this graph (owner only), if any. */
  share?: { access: "public" | "invite" } | null;
  /** True when the row is end-to-end encrypted and this session has no key:
   *  the metadata is readable but `data` is empty and must not be applied or
   *  re-shared until the account is unlocked. */
  locked?: boolean;
}

export interface ShareInfo {
  id: string;
  access: "public" | "invite";
  invited_emails: string[];
}

/**
 * A saved graph another account shared with the caller (T-282 / T-370): the
 * same row plus the caller's role and the owner's display name.
 */
export interface SharedGraph extends SavedGraph {
  role: "viewer" | "editor";
  owner_name: string;
}

/** Build the share URL for a DB-backed share id (`#s:<id>[:<key>]`).
 *  Re-exported from share.ts so the id+key format has a single owner. */
export { buildDbShareUrl } from "./share";