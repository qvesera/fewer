/**
 * Setting controls in the launcher (T-365).
 *
 * A query that names a setting renders that setting's control in a strip under
 * the field: a slider for Crown Shyness and Max Depth, a toggle for the sort
 * rows and the layout direction. The strip follows the highlighted row, writes
 * the same target the sidebar Layout controls edit, and stays out of filter mode.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { CommandPalette } from "@/components/fewer/CommandPalette";
import { useGraphStore } from "@/store/graphStore";
import { getPrimary } from "@/lib/fewer/panelTree";

const initial = useGraphStore.getInitialState();

const NODES = [
  { id: "folder", position: { x: 0, y: 0 }, data: { label: "src", path: "src", type: "folder", depth: 0 } },
  { id: "file", position: { x: 0, y: 0 }, data: { label: "main.ts", path: "src/main.ts", type: "file", depth: 1 } },
] as never;

function open(over: Record<string, unknown> = {}) {
  useGraphStore.setState({
    ...initial,
    commandPaletteOpen: true,
    nodes: NODES,
    edges: [],
    tags: [],
    hiddenIds: [],
    sortKey: "name",
    sortDir: "asc",
    shynessScale: 1,
    maxDisplayDepth: 0,
    tier: "pro",
    ...over,
  }, true);
  return render(
    <ReactFlowProvider>
      <TooltipProvider>
        <CommandPalette />
      </TooltipProvider>
    </ReactFlowProvider>,
  );
}

const input = () => screen.getByRole("combobox") as HTMLInputElement;
const type = (value: string) => fireEvent.change(input(), { target: { value } });
/** The pane the controls resolve to: the active leaf, or the primary one. */
const leafId = (): string | null => {
  const st = useGraphStore.getState();
  return st.activeLeafId ?? getPrimary(st.panelTree)?.area.id ?? null;
};

beforeEach(() => {
  useGraphStore.setState({ ...initial, commandPaletteOpen: false, searchOpen: false }, true);
});

afterEach(() => {
  cleanup();
  useGraphStore.setState(initial, true);
});

describe("launcher setting controls", () => {
  test("typing a setting name shows its row and a slider at the current value", () => {
    open();
    type("crown shyness");

    expect(screen.getAllByRole("option").some((row) => row.textContent?.includes("Crown Shyness"))).toBe(true);
    expect(screen.queryByText(/No action matches/)).toBeNull();
    expect(screen.getByRole("slider")).toBeTruthy();
    expect(screen.getByText("1.0×")).toBeTruthy();
  });

  test("Enter on a setting row focuses the control instead of closing", () => {
    open();
    type("crown");
    const slider = screen.getByRole("slider");

    fireEvent.keyDown(input(), { key: "Enter" });

    expect(useGraphStore.getState().commandPaletteOpen).toBe(true);
    expect(document.activeElement).toBe(slider);
  });

  test("a slider step writes the active view, not the global default", () => {
    open();
    const leaf = leafId();
    type("crown");

    fireEvent.keyDown(screen.getByRole("slider"), { key: "ArrowRight" });

    const s = useGraphStore.getState();
    expect(s.viewSettings[leaf!]?.shynessScale).toBeCloseTo(1.1);
    expect(s.shynessScale).toBe(1);
  });

  test("Max Depth reads Unlimited at zero and steps to one level", () => {
    open();
    const leaf = leafId();
    type("max depth");

    expect(screen.getByText("Unlimited")).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("slider"), { key: "ArrowRight" });

    expect(useGraphStore.getState().viewSettings[leaf!]?.maxDisplayDepth).toBe(1);
  });

  test("a toggle row writes the picked option", () => {
    open();
    const leaf = leafId();
    type("sort cards");

    fireEvent.click(screen.getByRole("button", { name: "Size" }));

    expect(useGraphStore.getState().viewSettings[leaf!]?.sortKey).toBe("size");
  });

  test("arrow keys move the highlight and the strip switches control with it", () => {
    open();
    type("sort");

    expect(screen.getByRole("button", { name: "Name" })).toBeTruthy();
    fireEvent.keyDown(input(), { key: "ArrowDown" });

    expect(screen.queryByRole("button", { name: "Name" })).toBeNull();
    expect(screen.getByRole("button", { name: "Desc" })).toBeTruthy();
  });

  test("the layout direction row carries a four-way toggle", () => {
    open();
    const leaf = leafId();
    type("orientation");

    fireEvent.click(screen.getByRole("button", { name: "Horizontal" }));

    expect(useGraphStore.getState().viewSettings[leaf!]?.direction).toBe("LR");
    expect(useGraphStore.getState().direction).toBe("TB");
  });

  test("filter mode never shows the strip", () => {
    open({ commandPaletteOpen: false, searchOpen: true });

    type("crown");

    expect(screen.queryByRole("slider")).toBeNull();
  });
});
