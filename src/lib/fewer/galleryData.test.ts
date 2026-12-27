import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  GALLERY_PAGE_TTL_MS,
  getGalleryGraphs,
  getGalleryThemes,
  invalidateGalleryCache,
  isGalleryPageFresh,
  peekGalleryGraphs,
  peekGalleryThemes,
} from "./galleryData";

const originalFetch = globalThis.fetch;
let calls: string[] = [];

function mockFetch(handler?: (url: string) => Response | Promise<Response>) {
  calls = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (handler) return handler(url);
    if (url.startsWith("/api/gallery/themes")) {
      return Response.json({ items: [{ id: "t1" }], hasMore: false });
    }
    return Response.json({ items: [{ id: "g1" }], hasMore: false });
  }) as typeof fetch;
}

beforeEach(() => {
  invalidateGalleryCache();
  mockFetch();
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  invalidateGalleryCache();
});

describe("galleryData cache (T-413)", () => {
  test("serves a page from cache inside the TTL", async () => {
    const first = await getGalleryGraphs(24, 0);
    const second = await getGalleryGraphs(24, 0);
    expect(calls).toHaveLength(1);
    expect(second).toBe(first);
    expect(isGalleryPageFresh("graphs", 24, 0)).toBe(true);
    expect(peekGalleryGraphs(24, 0)?.items.map((i) => i.id)).toEqual(["g1"]);
  });

  test("concurrent callers share one in-flight request", async () => {
    const [a, b] = await Promise.all([getGalleryGraphs(24, 0), getGalleryGraphs(24, 0)]);
    expect(calls).toHaveLength(1);
    expect(a).toBe(b);
  });

  test("force refetches inside the TTL", async () => {
    await getGalleryGraphs(24, 0);
    await getGalleryGraphs(24, 0, { force: true });
    expect(calls).toHaveLength(2);
  });

  test("a page older than the TTL is fetched again", async () => {
    await getGalleryGraphs(24, 0);
    const realNow = Date.now;
    Date.now = () => realNow() + GALLERY_PAGE_TTL_MS + 1;
    try {
      expect(isGalleryPageFresh("graphs", 24, 0)).toBe(false);
      await getGalleryGraphs(24, 0);
      expect(calls).toHaveLength(2);
    } finally {
      Date.now = realNow;
    }
  });

  test("themes are keyed by search query, and separate from graphs", async () => {
    await getGalleryGraphs(24, 0);
    await getGalleryThemes(24, 0, "");
    await getGalleryThemes(24, 0, "");
    await getGalleryThemes(24, 0, "vfx");
    expect(calls).toEqual([
      "/api/gallery?limit=24&offset=0",
      "/api/gallery/themes?limit=24&offset=0&q=",
      "/api/gallery/themes?limit=24&offset=0&q=vfx",
    ]);
    expect(peekGalleryThemes(24, 0, "vfx")).toBeDefined();
    expect(peekGalleryThemes(24, 0, "")).toBeDefined();
    expect(peekGalleryGraphs(24, 0)).toBeDefined();
  });

  test("errors are not cached, so a retry asks again", async () => {
    mockFetch(() => Response.json({ error: "boom" }, { status: 500 }));
    await expect(getGalleryGraphs(24, 0)).rejects.toThrow("boom");
    expect(peekGalleryGraphs(24, 0)).toBeUndefined();
    mockFetch();
    await getGalleryGraphs(24, 0);
    expect(calls).toHaveLength(1);
  });

  test("invalidateGalleryCache clears pages and blocks a late response", async () => {
    let release!: () => void;
    mockFetch(async () => {
      await new Promise<void>((resolve) => { release = resolve; });
      return Response.json({ items: [{ id: "late" }], hasMore: false });
    });
    const pending = getGalleryGraphs(24, 0);
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toHaveLength(1);
    invalidateGalleryCache();
    release();
    await pending;
    // The response that landed after the invalidation did not repopulate it.
    expect(peekGalleryGraphs(24, 0)).toBeUndefined();
  });
});
