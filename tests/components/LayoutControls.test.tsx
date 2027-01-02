/**
 * LayoutControls (T-357): the per-view layout body shared by the sidebar's
 * Layout section and the dock-area Layout panel.
 *
 * The controls used to render only in the dock area, which needs the panel
 * workspace (Pro), so with the Layout section left in the sidebar they were
 * unreachable. These cases pin the behaviour that has to survive the move:
 * edits land on the ACTIVE pane, only that pane re-flows, and the readouts show
 * the resolved (leaf-over-global) values.
 */
import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

// Single-hook module: safe to mock (isolation rule).
const toast = mock(() => {});
mock.module("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));

const { LayoutControls } = await import("@/components/fewer/LayoutControls");
const { useGraphStore } = await import("@/store/graphStore");
const { createArea, makeLeaf, makeSplit } = await import("@/lib/fewer/panelTree");
const initial = useGraphStore.getInitialState();

const areaA = createArea("graph");
const areaB = createArea("graph");
const tree = makeSplit("h", makeLeaf(areaA, true), makeLeaf(areaB));

type Seed = Record<string, any>;

function seed(extra: Seed = {}) {
  act(() =>
    useGraphStore.setState({
      ...initial,
      nodes: [],
      edges: [],
      tags: [],
      hiddenIds: [],
      panelTree: tree,
      activeLeafId: areaB.id,
      viewSettings: {
        [areaA.id]: { positions: { keep: { x: 1, y: 2 } } },
        [areaB.id]: { positions: { drop: { x: 3, y: 4 } } },
      },
      sortKey: "name",
      sortDir: "asc",
      shynessScale: 1,
      maxDisplayDepth: 0,
      tier: "pro",
      ...extra,
    }),
  );
}

beforeEach(() => {
  toast.mockClear();
  seed();
});

afterEach(() => cleanup());

/** The tuning controls live behind the More options fold (T-429). */
function openMore() {
  fireEvent.click(screen.getByRole("button", { name: /More options/ }));
}

describe("LayoutControls", () => {
  test("the tuning controls start folded behind More options", () => {
    render(<LayoutControls />);
    expect(screen.queryByText("Sort")).toBeNull();
    expect(screen.queryByText("Crown Shyness")).toBeNull();
    expect(screen.queryByText("Max Depth")).toBeNull();
    openMore();
    expect(screen.getByText("Sort")).toBeDefined();
    expect(screen.getByText("Crown Shyness")).toBeDefined();
    expect(screen.getByText("Max Depth")).toBeDefined();
  });

  test("picking a sort key writes the active pane and re-flows only that pane", () => {
    render(<LayoutControls />);
    openMore();

    fireEvent.click(screen.getByRole("button", { name: "Size" }));

    const s = useGraphStore.getState();
    expect(s.viewSettings[areaB.id]?.sortKey).toBe("size");
    // The global default is not what a pane edit touches.
    expect(s.sortKey).toBe("name");
    // organize(leaf) dropped THIS pane's hand-placed cards, and only its own.
    expect(s.viewSettings[areaB.id]?.positions).toBeUndefined();
    expect(s.viewSettings[areaA.id]?.positions).toEqual({ keep: { x: 1, y: 2 } });
  });

  test("picking a sort direction writes the active pane, not the global", () => {
    render(<LayoutControls />);
    openMore();

    fireEvent.click(screen.getByRole("button", { name: "Desc" }));

    const s = useGraphStore.getState();
    expect(s.viewSettings[areaB.id]?.sortDir).toBe("desc");
    expect(s.sortDir).toBe("asc");
  });

  test("direction pick writes the active pane", () => {
    render(<LayoutControls />);

    fireEvent.click(screen.getByRole("button", { name: /Horizontal/ }));

    expect(useGraphStore.getState().viewSettings[areaB.id]?.direction).toBe("LR");
    expect(useGraphStore.getState().direction).toBe("TB");
  });

  test("readouts show the pane's own values over the global ones", () => {
    seed({
      activeLeafId: areaA.id,
      maxDisplayDepth: 0,
      shynessScale: 1,
      viewSettings: {
        [areaA.id]: { maxDisplayDepth: 2, shynessScale: 1.5 },
      },
    });
    render(<LayoutControls />);
    openMore();

    expect(screen.getByText("2 lvl")).toBeDefined();
    expect(screen.getByText("1.5×")).toBeDefined();
  });

  test("readouts fall back to the global defaults when the pane overrides nothing", () => {
    seed({ maxDisplayDepth: 3, viewSettings: {} });
    render(<LayoutControls />);
    openMore();

    expect(screen.getByText("3 lvl")).toBeDefined();
    expect(screen.getByText("1.0×")).toBeDefined();
  });

  test("T-411: picking a connection style writes the active pane, not the global default", () => {
    const globalStyle = useGraphStore.getState().edgeStyle;
    render(<LayoutControls />);

    fireEvent.click(screen.getByRole("button", { name: "Straight" }));

    const s = useGraphStore.getState();
    expect(s.viewSettings[areaB.id]?.edgeStyle).toBe("straight");
    expect(s.edgeStyle).toBe(globalStyle);
  });

  test("T-411: the connection style readout follows the pane's own value", () => {
    seed({ activeLeafId: areaA.id, viewSettings: { [areaA.id]: { edgeStyle: "angled" } } });
    render(<LayoutControls />);

    expect(screen.getByRole("button", { name: "Angled" }).className).toContain("text-primary");
    expect(screen.getByRole("button", { name: "Curved" }).className).not.toContain("text-primary");
  });

  test("Organize re-flows every pane and confirms", () => {
    render(<LayoutControls />);

    fireEvent.click(screen.getByRole("button", { name: /Organize/ }));

    const s = useGraphStore.getState();
    expect(s.viewSettings[areaA.id]?.positions).toBeUndefined();
    expect(s.viewSettings[areaB.id]?.positions).toBeUndefined();
    expect(toast).toHaveBeenCalled();
    expect((toast.mock.calls[0] as any[])[0]).toMatchObject({ title: "Graph organized" });
  });
});
