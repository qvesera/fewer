/**
 * Recently run palette commands (T-341).
 *
 * Ordered ids, most recent first, capped. Not frecency: no clock, no weights,
 * because an ordered list is all the "Recent" group needs and it is trivially
 * testable. Every storage access is guarded: the palette renders on the server
 * during a static export and in bun tests, where `localStorage` does not exist.
 */
export const PALETTE_RECENTS_KEY = "fewer-command-palette-recent";
export const PALETTE_RECENTS_MAX = 8;

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function defaultStorage(): StorageLike | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null; // privacy mode throws on access
  }
}

export function readPaletteRecents(storage: StorageLike | null = defaultStorage()): string[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(PALETTE_RECENTS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const ids: string[] = [];
    for (const item of parsed) {
      if (typeof item === "string" && item && !ids.includes(item)) ids.push(item);
      if (ids.length >= PALETTE_RECENTS_MAX) break;
    }
    return ids;
  } catch {
    return [];
  }
}

export function recordPaletteRecent(id: string, storage: StorageLike | null = defaultStorage()): string[] {
  const next = [id, ...readPaletteRecents(storage).filter((x) => x !== id)].slice(0, PALETTE_RECENTS_MAX);
  if (storage) {
    try {
      storage.setItem(PALETTE_RECENTS_KEY, JSON.stringify(next));
    } catch {
      /* quota or privacy mode: the palette still works, it just forgets */
    }
  }
  return next;
}
