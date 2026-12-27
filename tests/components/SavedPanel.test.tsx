/**
 * Saved pane tabs (T-413): the Saved Graphs, Gallery and Recently Deleted tabs
 * stay mounted once visited, so switching between them keeps what each loaded
 * and fires no request; the shared listing cache serves a remount inside the
 * TTL, so docking the Saved pane or reopening it costs nothing either.
 *
 * No mock.module on shared modules except the single-hook toast (per the
 * component-test isolation rule); fetch is stubbed on globalThis.
 */
import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const toast = mock(() => {});
mock.module("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));

const { SavedPanel } = await import("@/components/fewer/SavedPanel");
const { useGraphStore } = await import("@/store/graphStore");
const { invalidateGalleryCache } = await import("@/lib/fewer/galleryData");
const { invalidateSavedGraphsCache } = await import("@/lib/fewer/savedGraphsCache");
const initial = useGraphStore.getInitialState();

const calls: string[] = [];
const originalFetch = globalThis.fetch;

beforeEach(() => {
  invalidateGalleryCache();
  invalidateSavedGraphsCache();
  calls.length = 0;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url === "/api/graphs") return Response.json({ graphs: [], shared: [] });
    if (url === "/api/graphs?trash=1") return Response.json({ graphs: [] });
    if (url.startsWith("/api/gallery/themes")) return Response.json({ items: [], hasMore: false });
    if (url.startsWith("/api/gallery?")) {
      return Response.json({
        items: [{ id: "g1", title: "React workspace", node_count: 1, created_at: "2026-01-01T00:00:00Z" }],
        hasMore: false,
      });
    }
    return Response.json({}, { status: 401 });
  }) as typeof fetch;
  act(() =>
    useGraphStore.setState({ ...initial, tier: "free", nodes: [], edges: [], clearedSnapshots: [] }, true),
  );
});

afterEach(() => {
  cleanup();
  globalThis.fetch = originalFetch;
  invalidateGalleryCache();
  invalidateSavedGraphsCache();
  useGraphStore.setState(initial, true);
});

const count = (pred: (url: string) => boolean) => calls.filter(pred).length;

describe("SavedPanel tabs (T-413)", () => {
  test("switching Saved <-> Gallery mounts each tab once and never refetches on return", async () => {
    const { container } = render(<SavedPanel onRequireAuth={() => {}} />);
    // Saved Graphs is the default tab: one live read and one Trash read.
    await waitFor(() => expect(count((u) => u === "/api/graphs")).toBe(1));
    expect(count((u) => u === "/api/graphs?trash=1")).toBe(1);
    expect(count((u) => u.startsWith("/api/gallery"))).toBe(0);

    fireEvent.click(screen.getByRole("button", { name: "Gallery" }));
    await waitFor(() => expect(count((u) => u.startsWith("/api/gallery?"))).toBe(1));
    // The Saved Graphs panel stayed mounted, hidden, so its rows survive.
    const hiddenOnGallery = container.querySelectorAll("div[hidden]");
    expect(hiddenOnGallery).toHaveLength(1);
    expect(hiddenOnGallery[0].querySelector('[aria-label="Gallery view"]')).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Saved Graphs" }));
    const hiddenOnGraphs = container.querySelectorAll("div[hidden]");
    expect(hiddenOnGraphs).toHaveLength(1);
    expect(hiddenOnGraphs[0].querySelector('[aria-label="Gallery view"]')).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Gallery" }));
    expect(count((u) => u === "/api/graphs")).toBe(1);
    expect(count((u) => u.startsWith("/api/gallery?"))).toBe(1);
  });

  test("the Gallery inner Graphs/Themes switch keeps both tabs and does not refetch", async () => {
    render(<SavedPanel onRequireAuth={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Gallery" }));
    await waitFor(() => expect(count((u) => u.startsWith("/api/gallery?"))).toBe(1));

    fireEvent.click(screen.getByRole("button", { name: "Themes" }));
    await waitFor(() => expect(count((u) => u.startsWith("/api/gallery/themes"))).toBe(1));

    fireEvent.click(screen.getByRole("button", { name: "Graphs" }));
    fireEvent.click(screen.getByRole("button", { name: "Themes" }));
    expect(count((u) => u.startsWith("/api/gallery?"))).toBe(1);
    expect(count((u) => u.startsWith("/api/gallery/themes"))).toBe(1);
  });

  test("a remount inside the TTL (dock, undock, reopen) uses the shared cache", async () => {
    const first = render(<SavedPanel onRequireAuth={() => {}} />);
    await waitFor(() => expect(count((u) => u === "/api/graphs")).toBe(1));
    fireEvent.click(screen.getByRole("button", { name: "Gallery" }));
    await waitFor(() => expect(count((u) => u.startsWith("/api/gallery?"))).toBe(1));
    first.unmount();

    calls.length = 0;
    render(<SavedPanel onRequireAuth={() => {}} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Saved Graphs" })).toBeDefined());
    fireEvent.click(screen.getByRole("button", { name: "Gallery" }));
    await waitFor(() => expect(screen.getByText("React workspace")).toBeDefined());
    // Only listing traffic counts: the shared cache must answer both the Saved
    // Graphs and Gallery mounts. Unrelated probes (e.g. /api/e2ee/keys after a
    // signed-in auth mock leaked from an earlier suite in this process) are not
    // listing calls.
    expect(
      calls.filter((u) => u.startsWith("/api/graphs") || u.startsWith("/api/gallery")),
    ).toEqual([]);
  });

  test("focusTrigger returns the pane to the Saved Graphs tab", async () => {
    const { container, rerender } = render(<SavedPanel onRequireAuth={() => {}} focusTrigger={0} />);
    await waitFor(() => expect(count((u) => u === "/api/graphs")).toBe(1));
    fireEvent.click(screen.getByRole("button", { name: "Gallery" }));
    expect(container.querySelectorAll("div[hidden]")[0].querySelector('[aria-label="Gallery view"]')).toBeNull();

    rerender(<SavedPanel onRequireAuth={() => {}} focusTrigger={1} />);
    const hidden = container.querySelectorAll("div[hidden]");
    expect(hidden).toHaveLength(1);
    expect(hidden[0].querySelector('[aria-label="Gallery view"]')).not.toBeNull();
  });
});
