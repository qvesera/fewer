/**
 * Recently Deleted for the canvas (T-383).
 *
 * Clear Canvas is destructive, so before the wipe the graph is captured here
 * and kept ON THIS DEVICE ONLY, in IndexedDB: this module never fetches, never
 * touches Supabase, and holds no code path that could upload the snapshot.
 *
 * Two consumers read the same snapshot:
 *  - the store's history slice, through the in-process registry below, so
 *    Ctrl+Z restores a clear in the same session (synchronous lookup);
 *  - the Recently Deleted sidebar section, through the IndexedDB list, so a
 *    clear survives a reload, a crash and a closed tab.
 *
 * Kept apart from `snapshot.ts` on purpose: `snapshot.ts` imports the Zustand
 * store, and the history slice has to import this module.
 */
import { v4 as uuid } from "uuid";
import type { FewerEdge, FewerNode, FileCategory, ViewState } from "./types";
import type { SavedGraphData } from "./savedGraphs";
import type { CurrentDirectory } from "./savedGraphsModel";
import type { BaselineEntry } from "./importBaseline";
import { SNAPSHOT_VERSION } from "./savedGraphs";
import { pruneNodeForSave } from "./nodePrune";
import { sourceLabel } from "./menuInfo";
import { viewStatePatch } from "./history";

/** How many cleared canvases stay listed; the oldest is evicted first. */
export const MAX_CLEARED_ENTRIES = 5;
/** Total size the Recently Deleted store may hold. */
export const MAX_CLEARED_BYTES = 25 * 1024 * 1024;

export interface ClearedCanvasMeta {
  id: string;
  /** ISO timestamp of the clear. */
  createdAt: string;
  /** What the canvas was: the saved directory's name, the root folder, or its source. */
  label: string;
  cardCount: number;
  connectionCount: number;
  /** Rough serialized size, used for the caps. */
  bytes: number;
}

export interface ClearedCanvasSnapshot {
  meta: ClearedCanvasMeta;
  /** Nodes (pruned), edges, tags, groups, localRootPath, baseline. */
  data: SavedGraphData;
  dataSource: string | null;
  currentDirectory: CurrentDirectory | null;
  /** What the canvas was showing (hidden cards, depth, filters, tag filter). */
  view: ViewState;
}

/**
 * The store fields the capture reads. `useGraphStore.getState()` satisfies it.
 * Every field is optional so the loosely typed GraphState passes without a
 * cast; missing values fall back to the same defaults the store starts with.
 */
export interface ClearedCanvasSource {
  nodes?: FewerNode[];
  edges?: FewerEdge[];
  tags?: { id: string; label: string; color: string }[];
  groups?: SavedGraphData["groups"];
  dataSource?: string | null;
  localRootPath?: string | null;
  currentDirectory?: CurrentDirectory | null;
  baseline?: BaselineEntry[] | null;
  hiddenIds?: string[];
  showFiles?: boolean;
  maxDisplayDepth?: number;
  autoHideThreshold?: number;
  autoHiddenIds?: string[];
  categoryFilter?: FileCategory[];
  categoryHiddenIds?: string[];
  independentlyHiddenIds?: string[];
  tagFilter?: string[];
  tagFilterHiddenIds?: string[];
}

function captureView(source: ClearedCanvasSource): ViewState {
  const view: ViewState = {
    hiddenIds: source.hiddenIds ?? [],
    showFiles: source.showFiles ?? true,
    maxDisplayDepth: source.maxDisplayDepth ?? 6,
    autoHideThreshold: source.autoHideThreshold ?? 10,
    autoHiddenIds: source.autoHiddenIds ?? [],
    categoryFilter: source.categoryFilter ?? [],
    categoryHiddenIds: source.categoryHiddenIds ?? [],
    independentlyHiddenIds: source.independentlyHiddenIds ?? [],
  };
  if (source.tagFilter) view.tagFilter = source.tagFilter;
  if (source.tagFilterHiddenIds) view.tagFilterHiddenIds = source.tagFilterHiddenIds;
  return view;
}

/** Row title: the saved directory's name, else the root folder, else the source label. */
export function clearedLabel(
  source: Pick<ClearedCanvasSource, "currentDirectory" | "localRootPath" | "dataSource">,
): string {
  const dir = source.currentDirectory?.name?.trim();
  if (dir) return dir;
  const root = source.localRootPath?.replace(/[\\/]+$/, "").split(/[\\/]/).pop()?.trim();
  if (root) return root;
  return sourceLabel(source.dataSource);
}

function byteSizeOf(value: unknown): number {
  try {
    return JSON.stringify(value).length;
  } catch {
    return 0;
  }
}

/** Capture the canvas as it stands, ready to be kept locally and restored later. */
export function buildClearedSnapshot(
  source: ClearedCanvasSource,
  now: Date = new Date(),
): ClearedCanvasSnapshot {
  const nodes = (source.nodes ?? []).map(pruneNodeForSave);
  const edges = source.edges ?? [];
  const data: SavedGraphData = {
    dataVersion: SNAPSHOT_VERSION,
    nodes,
    edges,
    tags: source.tags ?? [],
    groups: source.groups ?? [],
    localRootPath: source.localRootPath ?? null,
    baseline: source.baseline ?? undefined,
  };
  const view = captureView(source);
  const dataSource = source.dataSource ?? null;
  const currentDirectory = source.currentDirectory ?? null;
  const meta: ClearedCanvasMeta = {
    id: uuid(),
    createdAt: now.toISOString(),
    label: clearedLabel({ currentDirectory, localRootPath: source.localRootPath ?? null, dataSource }),
    cardCount: nodes.length,
    connectionCount: edges.length,
    bytes: byteSizeOf({ data, dataSource, currentDirectory, view }),
  };
  return { meta, data, dataSource, currentDirectory, view };
}

/**
 * Which stored snapshots have to go so `incoming` fits the caps: oldest first,
 * by createdAt, until both the entry count and the byte total are inside them.
 */
export function planClearedEvictions(
  existing: ClearedCanvasMeta[],
  incoming: Pick<ClearedCanvasMeta, "bytes">,
  caps: { maxEntries?: number; maxBytes?: number } = {},
): string[] {
  const maxEntries = caps.maxEntries ?? MAX_CLEARED_ENTRIES;
  const maxBytes = caps.maxBytes ?? MAX_CLEARED_BYTES;
  const oldestFirst = [...existing].sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  );
  const drop: string[] = [];
  let count = oldestFirst.length + 1;
  let bytes = oldestFirst.reduce((sum, m) => sum + (m.bytes || 0), 0) + (incoming.bytes || 0);
  while ((count > maxEntries || bytes > maxBytes) && oldestFirst.length > 0) {
    const victim = oldestFirst.shift()!;
    drop.push(victim.id);
    count -= 1;
    bytes -= victim.bytes || 0;
  }
  return drop;
}

/**
 * The whole-state patch that puts a cleared canvas back on the canvas. Shared
 * by Ctrl+Z (history slice) and the Recently Deleted panel's Restore so both
 * bring back the same things: cards, connections, tags, groups, import
 * baseline, source labels and the view it was left in (hidden cards, depth,
 * filters). App settings (theme, direction, edge style) keep their current
 * values, exactly like loading a saved graph does.
 */
export function clearedRestorePatch(
  snapshot: ClearedCanvasSnapshot,
  state: { graphVersion?: number; tier?: string },
): Record<string, unknown> {
  return {
    nodes: snapshot.data.nodes,
    edges: snapshot.data.edges,
    tags: snapshot.data.tags ?? [],
    groups: snapshot.data.groups ?? [],
    baseline: snapshot.data.baseline ?? null,
    localRootPath: snapshot.data.localRootPath ?? null,
    dataSource: snapshot.dataSource,
    currentDirectory: snapshot.currentDirectory,
    graphVersion: (state.graphVersion ?? 0) + 1,
    ...viewStatePatch(state, snapshot.view),
  };
}

// ── In-process registry (synchronous lookup for Ctrl+Z) ──────────────────────

const memorySnapshots = new Map<string, ClearedCanvasSnapshot>();

/** Keep a snapshot reachable for this session's undo. Bounded like the store. */
export function rememberClearedSnapshot(snapshot: ClearedCanvasSnapshot): void {
  memorySnapshots.delete(snapshot.meta.id);
  memorySnapshots.set(snapshot.meta.id, snapshot);
  while (memorySnapshots.size > MAX_CLEARED_ENTRIES) {
    const oldest = memorySnapshots.keys().next().value;
    if (oldest === undefined) break;
    memorySnapshots.delete(oldest);
  }
}

export function peekClearedSnapshot(id: string): ClearedCanvasSnapshot | null {
  return memorySnapshots.get(id) ?? null;
}

export function forgetClearedSnapshot(id: string): void {
  memorySnapshots.delete(id);
}

/** Test hook: drop everything held in memory. */
export function forgetAllClearedSnapshots(): void {
  memorySnapshots.clear();
}

// ── Device-local IndexedDB store (survives a reload) ────────────────────────
// ponytail: plain IDB, two object stores (meta for the list, blobs for the
// graph) so rendering the panel never deserialises a whole canvas. No cache
// layer: every call opens, runs one transaction and closes.

const DB_NAME = "fewer-recently-deleted";
const DB_VERSION = 1;
const META_STORE = "meta";
const BLOB_STORE = "blobs";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(META_STORE)) db.createObjectStore(META_STORE);
      if (!db.objectStoreNames.contains(BLOB_STORE)) db.createObjectStore(BLOB_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function newestFirst(metas: ClearedCanvasMeta[]): ClearedCanvasMeta[] {
  return [...metas].sort(
    (a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
  );
}

/** Every kept snapshot's metadata, newest first. Empty without IndexedDB. */
export async function listClearedSnapshots(): Promise<ClearedCanvasMeta[]> {
  if (typeof indexedDB === "undefined") return [];
  try {
    const db = await openDb();
    try {
      const metas = await new Promise<ClearedCanvasMeta[]>((resolve, reject) => {
        const tx = db.transaction(META_STORE, "readonly");
        const req = tx.objectStore(META_STORE).getAll() as IDBRequest<ClearedCanvasMeta[]>;
        req.onsuccess = () => resolve(req.result ?? []);
        req.onerror = () => reject(req.error);
      });
      return newestFirst(metas);
    } finally {
      db.close();
    }
  } catch {
    return [];
  }
}

/** One kept snapshot's full payload, or null when it is not on this device. */
export async function getClearedSnapshot(id: string): Promise<ClearedCanvasSnapshot | null> {
  if (typeof indexedDB === "undefined") return null;
  try {
    const db = await openDb();
    try {
      return await new Promise<ClearedCanvasSnapshot | null>((resolve, reject) => {
        const tx = db.transaction(BLOB_STORE, "readonly");
        const req = tx.objectStore(BLOB_STORE).get(id) as IDBRequest<ClearedCanvasSnapshot | undefined>;
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export interface ClearedSaveResult {
  /** False when no durable copy could be kept (no IndexedDB, quota, or too big). */
  stored: boolean;
  evictedIds: string[];
  /** The list after this save, newest first. */
  metas: ClearedCanvasMeta[];
}

/**
 * Keep a cleared canvas on this device: evicts the oldest entries to stay
 * inside the caps, writes the meta + payload in one transaction. The snapshot
 * is always remembered in memory first, so Ctrl+Z works even when the durable
 * write cannot happen.
 */
export async function saveClearedSnapshot(snapshot: ClearedCanvasSnapshot): Promise<ClearedSaveResult> {
  rememberClearedSnapshot(snapshot);
  if (typeof indexedDB === "undefined" || snapshot.meta.bytes > MAX_CLEARED_BYTES) {
    return { stored: false, evictedIds: [], metas: await listClearedSnapshots() };
  }
  const existing = await listClearedSnapshots();
  const evictedIds = planClearedEvictions(existing, snapshot.meta);
  try {
    const db = await openDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([META_STORE, BLOB_STORE], "readwrite");
        const meta = tx.objectStore(META_STORE);
        const blobs = tx.objectStore(BLOB_STORE);
        for (const id of evictedIds) {
          meta.delete(id);
          blobs.delete(id);
          forgetClearedSnapshot(id);
        }
        meta.put(snapshot.meta, snapshot.meta.id);
        blobs.put(snapshot, snapshot.meta.id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
    const metas = newestFirst([
      ...existing.filter((m) => !evictedIds.includes(m.id)),
      snapshot.meta,
    ]);
    return { stored: true, evictedIds, metas };
  } catch {
    return { stored: false, evictedIds: [], metas: existing };
  }
}

/** Delete one kept snapshot forever (the panel's Delete forever, and a restore). */
export async function deleteClearedSnapshot(id: string): Promise<void> {
  forgetClearedSnapshot(id);
  if (typeof indexedDB === "undefined") return;
  try {
    const db = await openDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([META_STORE, BLOB_STORE], "readwrite");
        tx.objectStore(META_STORE).delete(id);
        tx.objectStore(BLOB_STORE).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    /* best effort: a failed delete leaves the entry listed, nothing lost */
  }
}
