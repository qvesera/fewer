/**
 * Recently Deleted panel (T-383): rows from the store, Restore (empty canvas
 * restores at once, a live canvas asks first), Delete forever confirms. The
 * IndexedDB layer is replaced with an in-memory fake; everything else in the
 * module (snapshot building, the restore patch) stays real.
 */
import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const toast = mock(() => {});
mock.module("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));

const cleared = await import("@/lib/fewer/clearedCanvas");

const folderNode = (id: string) => ({
  id,
  type: "folder",
  position: { x: 0, y: 0 },
  data: { label: id, path: `/${id}`, type: "folder" },
});

const snapshot = cleared.buildClearedSnapshot({
  nodes: [folderNode("cleared") as never],
  edges: [],
  dataSource: "sample",
  localRootPath: null,
});

let stored = [snapshot.meta];
mock.module("@/lib/fewer/clearedCanvas", () => ({
  ...cleared,
  listClearedSnapshots: async () => stored,
  getClearedSnapshot: async (id: string) => (id === snapshot.meta.id ? snapshot : null),
  deleteClearedSnapshot: async (id: string) => {
    stored = stored.filter((m) => m.id !== id);
  },
  saveClearedSnapshot: async (snap: { meta: typeof snapshot.meta }) => {
    stored = [snap.meta, ...stored];
    return { stored: true, evictedIds: [], metas: stored };
  },
}));

const { RecentlyDeletedPanel } = await import("@/components/fewer/RecentlyDeletedPanel");
const { useGraphStore } = await import("@/store/graphStore");
const initial = useGraphStore.getInitialState();

function seedStore(extra: Record<string, unknown> = {}) {
  act(() =>
    useGraphStore.setState({
      ...initial,
      nodes: [],
      edges: [],
      groups: [],
      tags: [],
      past: [],
      future: [],
      clearedSnapshots: stored,
      ...extra,
    }),
  );
}

beforeEach(() => {
  toast.mockClear();
  stored = [snapshot.meta];
  seedStore();
});
afterEach(cleanup);

describe("RecentlyDeletedPanel (T-383)", () => {
  test("lists the kept canvas with its counts and the device-only note", () => {
    render(<RecentlyDeletedPanel />);
    expect(screen.getByText("Sample graph")).toBeDefined();
    expect(screen.getByText(/1 card · 0 connections/)).toBeDefined();
    expect(screen.getByText("Kept on this device only. Nothing is uploaded.")).toBeDefined();
  });

  test("Restore puts the canvas back and takes the copy off the list", async () => {
    render(<RecentlyDeletedPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Restore Sample graph" }));
    await waitFor(() => expect(useGraphStore.getState().nodes).toHaveLength(1));
    expect(useGraphStore.getState().nodes[0].id).toBe("cleared");
    expect(useGraphStore.getState().dataSource).toBe("sample");
    await waitFor(() => expect(useGraphStore.getState().clearedSnapshots).toEqual([]));
    expect(toast).toHaveBeenCalled();
  });

  test("Restore over a live canvas asks first and keeps what was on it", async () => {
    seedStore({ nodes: [folderNode("live")] });
    render(<RecentlyDeletedPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Restore Sample graph" }));
    expect(screen.getByText("Restore this canvas?")).toBeDefined();
    expect(screen.getByText(/replaces the 1 card/)).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    await waitFor(() => expect(useGraphStore.getState().nodes[0]?.id).toBe("cleared"));
    // The canvas that was in front of the reader went to Recently Deleted, and
    // the restored copy left the list (a restore is a move, not a copy).
    expect(stored).toHaveLength(1);
    expect(stored[0].label).toBe("This canvas");
    expect(stored[0].cardCount).toBe(1);
  });

  test("Delete forever confirms, then drops the copy", async () => {
    render(<RecentlyDeletedPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Delete Sample graph forever" }));
    expect(screen.getByText("Delete this copy forever?")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Delete forever" }));
    await waitFor(() => expect(useGraphStore.getState().clearedSnapshots).toEqual([]));
    expect(stored).toEqual([]);
    expect(useGraphStore.getState().nodes).toEqual([]);
  });
});
