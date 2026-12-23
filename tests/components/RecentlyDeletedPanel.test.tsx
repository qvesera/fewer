/**
 * Recently Deleted panel (T-383): rows from the store, Restore (empty canvas
 * restores at once, a live canvas asks first), Delete forever confirms.
 *
 * No module mock: bun's mock.module registry is process-wide and a partial mock
 * of the cleared-canvas store would leak into the sibling dialog suite. The
 * snapshot goes into the real in-process registry instead (the same copy Ctrl+Z
 * reads), and this env has no IndexedDB, so list/delete degrade to the memory
 * paths the component already handles.
 */
import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const toast = mock(() => {});
mock.module("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));

const cleared = await import("@/lib/fewer/clearedCanvas");
const { RecentlyDeletedPanel } = await import("@/components/fewer/RecentlyDeletedPanel");
const { useGraphStore } = await import("@/store/graphStore");
const initial = useGraphStore.getInitialState();

const folderNode = (id: string) => ({
  id,
  type: "folder",
  position: { x: 0, y: 0 },
  data: { label: id, path: `/${id}`, type: "folder" },
});

let snapshot = cleared.buildClearedSnapshot({
  nodes: [folderNode("cleared") as never],
  edges: [],
  dataSource: "sample",
  localRootPath: null,
});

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
      clearedSnapshots: [snapshot.meta],
      ...extra,
    }),
  );
}

beforeEach(() => {
  toast.mockClear();
  cleared.forgetAllClearedSnapshots();
  snapshot = cleared.buildClearedSnapshot({
    nodes: [folderNode("cleared") as never],
    edges: [],
    dataSource: "sample",
    localRootPath: null,
  });
  cleared.rememberClearedSnapshot(snapshot);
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
    expect(cleared.peekClearedSnapshot(snapshot.meta.id)).toBeNull();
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
  });

  test("Delete forever confirms, then drops the copy", async () => {
    render(<RecentlyDeletedPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Delete Sample graph forever" }));
    expect(screen.getByText("Delete this copy forever?")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Delete forever" }));
    await waitFor(() => expect(useGraphStore.getState().clearedSnapshots).toEqual([]));
    expect(cleared.peekClearedSnapshot(snapshot.meta.id)).toBeNull();
    expect(useGraphStore.getState().nodes).toEqual([]);
  });
});
