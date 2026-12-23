/**
 * Clear Canvas confirmation (T-383): the copy is honest about recoverability
 * and the confirm runs the snapshot -> wipe -> undo-step path.
 */
import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const toast = mock(() => {});
mock.module("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));

const { ClearCanvasConfirmDialog } = await import("@/components/fewer/ClearCanvasConfirmDialog");
const { useGraphStore } = await import("@/store/graphStore");
const { forgetAllClearedSnapshots, peekClearedSnapshot } = await import("@/lib/fewer/clearedCanvas");

const initial = useGraphStore.getInitialState();

function seedCanvas() {
  act(() =>
    useGraphStore.setState({
      ...initial,
      nodes: [
        { id: "a", type: "folder", position: { x: 0, y: 0 }, data: { label: "a", path: "/a", type: "folder" } },
        { id: "b", type: "file", position: { x: 0, y: 0 }, data: { label: "b", path: "/b", type: "file" } },
      ],
      edges: [{ id: "e-a-b", source: "a", target: "b" }],
      past: [],
      future: [],
    }),
  );
}

beforeEach(() => {
  toast.mockClear();
  forgetAllClearedSnapshots();
  useGraphStore.setState({ ...initial });
  seedCanvas();
});
afterEach(cleanup);

describe("ClearCanvasConfirmDialog (T-383)", () => {
  test("says the copy is kept in Recently Deleted and Ctrl+Z restores it", () => {
    render(<ClearCanvasConfirmDialog open onOpenChange={() => {}} />);
    expect(screen.getByText(/2 cards and 1 connection/)).toBeDefined();
    expect(screen.getByText(/Recently Deleted/)).toBeDefined();
    expect(screen.getByText(/Ctrl\+Z restores it/)).toBeDefined();
    expect(screen.queryByText(/cannot be undone/i)).toBeNull();
  });

  test("confirming clears the canvas as one undo step, and undo brings it back", async () => {
    render(<ClearCanvasConfirmDialog open onOpenChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Clear Canvas" }));

    await waitFor(() => expect(useGraphStore.getState().nodes).toEqual([]));
    expect(useGraphStore.getState().edges).toEqual([]);
    expect(useGraphStore.getState().past).toHaveLength(1);
    const op = useGraphStore.getState().past[0].ops[0] as { type: string; snapshotId: string };
    expect(op.type).toBe("clear-canvas");
    // Remembered for this session even without IndexedDB (bun's env has none).
    expect(peekClearedSnapshot(op.snapshotId)?.meta.cardCount).toBe(2);
    expect(toast).toHaveBeenCalled();

    act(() => useGraphStore.getState().undo());
    expect(useGraphStore.getState().nodes).toHaveLength(2);
  });
});
