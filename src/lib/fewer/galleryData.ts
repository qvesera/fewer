import type { GalleryGraphItem, GalleryThemeItem } from "./galleryThemes";

/**
 * In-memory cache for the public gallery listings (T-413).
 *
 * The Gallery tab used to refetch `/api/gallery` and `/api/gallery/themes` on
 * every mount (a Saved-tab switch, a Graphs/Themes switch, a dock or a reopen).
 * Here the pages live in module scope, shared by every mounted copy (sidebar,
 * docked Saved pane, the desktop and mobile shells), so a remount paints at once
 * and revalidates in the background only when the page is older than the TTL.
 *
 * Pure client module: no React, no DOM state (window events are dispatched by
 * the callers that change the gallery, see `GALLERY_CHANGED_EVENT`).
 */
export const GALLERY_CHANGED_EVENT = "fewer-gallery-changed";

/** How long a page is served without a request; a remount after this revalidates. */
export const GALLERY_PAGE_TTL_MS = 60_000;

export interface GalleryPage<T> {
  items: T[];
  hasMore: boolean;
}

interface Entry<T> {
  page: GalleryPage<T>;
  fetchedAt: number;
}

// Bumped on invalidate, so a response that lands afterwards cannot repopulate
// a cache that was just cleared (publish/unshare while a page is in flight).
let generation = 0;
const graphPages = new Map<string, Entry<GalleryGraphItem>>();
const themePages = new Map<string, Entry<GalleryThemeItem>>();
const inflight = new Map<string, Promise<GalleryPage<unknown>>>();

const graphKey = (limit: number, offset: number) => `g:${limit}:${offset}`;
const themeKey = (limit: number, offset: number, q: string) => `t:${limit}:${offset}:${q}`;

function isFresh(entry: Entry<unknown> | undefined, now = Date.now()): boolean {
  return !!entry && now - entry.fetchedAt < GALLERY_PAGE_TTL_MS;
}

/** The cached graphs page, if any (fresh or stale), for a synchronous paint. */
export function peekGalleryGraphs(limit: number, offset: number): GalleryPage<GalleryGraphItem> | undefined {
  return graphPages.get(graphKey(limit, offset))?.page;
}

/** The cached themes page for a query, if any. */
export function peekGalleryThemes(limit: number, offset: number, q: string): GalleryPage<GalleryThemeItem> | undefined {
  return themePages.get(themeKey(limit, offset, q))?.page;
}

/** Is that page still within the TTL (no request needed)? */
export function isGalleryPageFresh(kind: "graphs" | "themes", limit: number, offset: number, q = ""): boolean {
  const entry = kind === "graphs" ? graphPages.get(graphKey(limit, offset)) : themePages.get(themeKey(limit, offset, q));
  return isFresh(entry);
}

/** Drop every cached page; the next read goes back to the network. */
export function invalidateGalleryCache(): void {
  generation += 1;
  graphPages.clear();
  themePages.clear();
}

async function fetchPage<T>(url: string): Promise<GalleryPage<T>> {
  const res = await fetch(url);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `Failed to load (${res.status})`);
  const items = Array.isArray(json.items) ? (json.items as T[]) : [];
  return { items, hasMore: !!json.hasMore };
}

/**
 * One page through the cache. A fresh entry answers without a request; a stale
 * one is refetched; concurrent callers for the same key share one request
 * (which is what makes the sidebar and a docked pane share a fetch). `force`
 * revalidates even inside the TTL, e.g. after a publish or a Retry.
 */
async function cachedPage<T>(
  key: string,
  store: Map<string, Entry<T>>,
  url: string,
  force: boolean,
): Promise<GalleryPage<T>> {
  const entry = store.get(key);
  if (!force && isFresh(entry)) return entry!.page;

  const existing = inflight.get(key) as Promise<GalleryPage<T>> | undefined;
  if (existing) return existing;

  const gen = generation;
  const promise = (async () => {
    const page = await fetchPage<T>(url);
    if (gen === generation) store.set(key, { page, fetchedAt: Date.now() });
    return page;
  })();
  inflight.set(key, promise as Promise<GalleryPage<unknown>>);
  try {
    return await promise;
  } finally {
    inflight.delete(key);
  }
}

export function getGalleryGraphs(limit: number, offset: number, opts: { force?: boolean } = {}): Promise<GalleryPage<GalleryGraphItem>> {
  return cachedPage(graphKey(limit, offset), graphPages, `/api/gallery?limit=${limit}&offset=${offset}`, !!opts.force);
}

export function getGalleryThemes(limit: number, offset: number, q: string, opts: { force?: boolean } = {}): Promise<GalleryPage<GalleryThemeItem>> {
  return cachedPage(
    themeKey(limit, offset, q),
    themePages,
    `/api/gallery/themes?limit=${limit}&offset=${offset}&q=${encodeURIComponent(q)}`,
    !!opts.force,
  );
}
