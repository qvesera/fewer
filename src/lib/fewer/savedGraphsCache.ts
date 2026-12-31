import type { GraphsBackend } from "./graphsData";
import type { SavedGraph, SharedGraph } from "./savedGraphs";

/**
 * In-memory cache for the Saved pane's listings (T-413).
 *
 * `SavedGraphsPanel` used to reload the live list, Trash and the shared list
 * on every mount: a Saved-tab switch, docking the Saved section out of the
 * sidebar, a closed-and-reopened pane, and each of the two mounted shells all
 * ran the same requests again. This holds one snapshot per cache key (the tier)
 * in module scope, shared by every mounted copy and every remount:
 *
 * - a fresh snapshot answers without a request (TTL below bounds staleness);
 * - concurrent loads share one in-flight pair of requests (`listAll` + Trash);
 * - local mutations write their result back (`writeSavedGraphsSnapshot`, which
 *   notifies the other mounted copies), so they never read a stale list;
 * - membership changes and encryption transitions invalidate and refetch.
 */
export const SAVED_GRAPHS_TTL_MS = 30_000;

export interface SavedGraphsSnapshot {
  graphs: SavedGraph[];
  shared: SharedGraph[];
  trash: SavedGraph[];
}

interface Entry {
  snap: SavedGraphsSnapshot;
  fetchedAt: number;
}

const cache = new Map<string, Entry>();
const inflight = new Map<string, Promise<SavedGraphsSnapshot>>();
const listeners = new Set<(key: string) => void>();

/** The cached snapshot, fresh or stale, for a synchronous paint. */
export function peekSavedGraphs(key: string): SavedGraphsSnapshot | undefined {
  return cache.get(key)?.snap;
}

export function savedGraphsAreFresh(key: string, now = Date.now()): boolean {
  const entry = cache.get(key);
  return !!entry && now - entry.fetchedAt < SAVED_GRAPHS_TTL_MS;
}

/** Store a snapshot (a mutation's result, or a freshly fetched one) and let
 *  every mounted copy re-read it. */
export function writeSavedGraphsSnapshot(key: string, snap: SavedGraphsSnapshot): void {
  cache.set(key, { snap, fetchedAt: Date.now() });
  for (const listener of listeners) listener(key);
}

/** Subscribe to snapshot writes; returns the unsubscribe function. */
export function subscribeSavedGraphs(listener: (key: string) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function invalidateSavedGraphsCache(key?: string): void {
  if (key === undefined) cache.clear();
  else cache.delete(key);
}

/**
 * Read the cache or fetch it: one `GET /api/graphs` (live + shared) and one
 * Trash request, deduped across every mounted copy. `force` skips the fresh
 * cache (membership and encryption changes).
 */
export function loadSavedGraphs(
  backend: GraphsBackend,
  key: string,
  opts: { force?: boolean } = {},
): Promise<SavedGraphsSnapshot> {
  if (!opts.force && savedGraphsAreFresh(key)) return Promise.resolve(cache.get(key)!.snap);
  const existing = inflight.get(key);
  if (existing) return existing;

  const promise = (async () => {
    const [all, trash] = await Promise.all([backend.listAll(), backend.listTrash()]);
    const snap: SavedGraphsSnapshot = { graphs: all.graphs, shared: all.shared, trash };
    cache.set(key, { snap, fetchedAt: Date.now() });
    return snap;
  })();
  inflight.set(key, promise);
  return promise.finally(() => { inflight.delete(key); });
}
