/**
 * Gallery panel (T-413): a folded section costs no request, opening it loads
 * each tab once, folding and reopening refetches nothing, a remount inside the
 * TTL paints from the shared page cache, and a gallery change event forces a
 * reload of the open tab.
 *
 * No mock.module on shared modules except the single-hook toast (per the
 * component-test isolation rule); fetch is stubbed on globalThis.
 */
import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const toast = mock(() => {});
mock.module("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));

const { GalleryPanel } = await import("@/components/fewer/GalleryPanel");
const { CollapsibleSection } = await import("@/components/fewer/CollapsibleSection");
const { GALLERY_CHANGED_EVENT, invalidateGalleryCache } = await import("@/lib/fewer/galleryData");

let calls: string[] = [];
const originalFetch = globalThis.fetch;

const graphPage = () => ({
  items: [{ id: "g1", title: "React workspace", node_count: 1, created_at: "2026-01-01T00:00:00Z" }],
  hasMore: false,
});

beforeEach(() => {
  invalidateGalleryCache();
  calls = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.startsWith("/api/gallery/themes")) return Response.json({ items: [], hasMore: false });
    return Response.json(graphPage());
  }) as typeof fetch;
});

afterEach(() => {
  cleanup();
  globalThis.fetch = originalFetch;
  invalidateGalleryCache();
});

const count = (pred: (url: string) => boolean) => calls.filter(pred).length;

describe("GalleryPanel (T-413)", () => {
  test("a folded section costs nothing; opening loads once; refolding never refetches Themes", async () => {
    render(
      <CollapsibleSection title="Saved" icon={() => null}>
        <GalleryPanel />
      </CollapsibleSection>,
    );
    expect(calls).toHaveLength(0);

    fireEvent.click(screen.getByText("Saved").closest('[role="button"]')!);
    await waitFor(() => expect(count((u) => u.startsWith("/api/gallery?"))).toBe(1));

    fireEvent.click(screen.getByRole("button", { name: "Themes" }));
    await waitFor(() => expect(count((u) => u.startsWith("/api/gallery/themes"))).toBe(1));

    // Fold and reopen: neither tab refetches (Themes used to reload on every open).
    const header = screen.getByText("Saved").closest('[role="button"]')!;
    fireEvent.click(header);
    fireEvent.click(header);
    await act(async () => { await Promise.resolve(); });
    expect(count((u) => u.startsWith("/api/gallery?"))).toBe(1);
    expect(count((u) => u.startsWith("/api/gallery/themes"))).toBe(1);
  });

  test("a remount inside the TTL paints from the cache and makes no request", async () => {
    const first = render(<GalleryPanel />);
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(screen.getByText("React workspace")).toBeDefined();
    first.unmount();
    cleanup();

    calls = [];
    render(<GalleryPanel />);
    await waitFor(() => expect(screen.getAllByText("React workspace")).toHaveLength(1));
    expect(calls).toHaveLength(0);
  });

  test("a gallery change event invalidates the cache and reloads the open tab", async () => {
    render(<GalleryPanel />);
    await waitFor(() => expect(calls).toHaveLength(1));
    act(() => { window.dispatchEvent(new Event(GALLERY_CHANGED_EVENT)); });
    await waitFor(() => expect(calls).toHaveLength(2));
  });
});
