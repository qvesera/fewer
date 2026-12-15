/**
 * Recent palette commands (T-341). The storage is injected, so these run in
 * bun's DOM-less environment and cannot touch a real browser store.
 */
import { describe, expect, test } from "bun:test";
import {
  PALETTE_RECENTS_KEY,
  PALETTE_RECENTS_MAX,
  readPaletteRecents,
  recordPaletteRecent,
} from "./paletteRecents";

function fakeStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (k: string) => data[k] ?? null,
    setItem: (k: string, v: string) => { data[k] = v; },
  };
}

describe("palette recents", () => {
  test("an empty or missing key reads as no recents", () => {
    expect(readPaletteRecents(fakeStorage())).toEqual([]);
    expect(readPaletteRecents(null)).toEqual([]);
  });

  test("recording puts the command first and dedupes", () => {
    const s = fakeStorage();
    recordPaletteRecent("panel.search", s);
    recordPaletteRecent("panel.export", s);
    const ids = recordPaletteRecent("panel.search", s);
    expect(ids).toEqual(["panel.search", "panel.export"]);
    expect(JSON.parse(s.data[PALETTE_RECENTS_KEY]!)).toEqual(ids);
  });

  test("caps the list, dropping the oldest", () => {
    const s = fakeStorage();
    const ids = Array.from({ length: PALETTE_RECENTS_MAX + 4 }, (_, i) => `cmd.${i}`);
    for (const id of ids) recordPaletteRecent(id, s);
    expect(readPaletteRecents(s)).toHaveLength(PALETTE_RECENTS_MAX);
    expect(readPaletteRecents(s)[0]).toBe(`cmd.${ids.length - 1}`);
  });

  test("malformed or non-string entries are ignored, not fatal", () => {
    expect(readPaletteRecents(fakeStorage({ [PALETTE_RECENTS_KEY]: "{not json" }))).toEqual([]);
    expect(readPaletteRecents(fakeStorage({ [PALETTE_RECENTS_KEY]: '{"a":1}' }))).toEqual([]);
    expect(readPaletteRecents(fakeStorage({ [PALETTE_RECENTS_KEY]: '["ok", 3, null, "ok", "two"]' })))
      .toEqual(["ok", "two"]);
  });

  test("a throwing store degrades to remembering nothing", () => {
    const hostile = {
      getItem: () => { throw new Error("blocked"); },
      setItem: () => { throw new Error("blocked"); },
    };
    expect(readPaletteRecents(hostile)).toEqual([]);
    expect(recordPaletteRecent("panel.export", hostile)).toEqual(["panel.export"]);
  });
});
