/**
 * The palette rendered for real (T-341): the suggested list on open, the ranked
 * narrowing while typing, and Enter reaching the store. The pure ranking and
 * recents have their own suites; this pins the wiring into the DOM.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { CommandPalette } from "@/components/fewer/CommandPalette";
import { useGraphStore } from "@/store/graphStore";

function mount() {
  return render(
    <ReactFlowProvider>
      <TooltipProvider>
        <CommandPalette />
      </TooltipProvider>
    </ReactFlowProvider>,
  );
}

const items = () => screen.queryAllByRole("option");
const input = () => screen.getByPlaceholderText("Search actions…");

beforeEach(() => {
  useGraphStore.setState({
    ...useGraphStore.getInitialState(),
    commandPaletteOpen: true,
    nodes: [
      { id: "a", position: { x: 0, y: 0 }, data: { label: "src", path: "/src", type: "folder", depth: 0 } },
    ],
  });
});

afterEach(() => {
  cleanup();
  useGraphStore.setState(useGraphStore.getInitialState(), true);
});

describe("CommandPalette", () => {
  test("opens with a short suggested list and the footer legend", () => {
    mount();
    const rows = items();
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThanOrEqual(10);
    expect(screen.getByText(/command(s)?$/)).toBeTruthy();
    expect(screen.getByText("move")).toBeTruthy();
  });

  test("typing narrows to the ranked match and marks the letters", () => {
    mount();
    const before = items().length;
    fireEvent.change(input(), { target: { value: "expo" } });
    const rows = items();
    expect(rows.length).toBeLessThan(before);
    expect(rows[0]!.textContent).toContain("Export graph");
    // The matched letters are marked rather than the whole title.
    const bold = rows[0]!.querySelectorAll("span.font-semibold");
    expect(bold.length).toBe(4); // e x p o
  });

  test("Enter runs the highlighted command and closes the palette", () => {
    mount();
    fireEvent.change(input(), { target: { value: "expo" } });
    fireEvent.keyDown(input(), { key: "Enter" });
    expect(useGraphStore.getState().exportOpen).toBe(true);
    expect(useGraphStore.getState().commandPaletteOpen).toBe(false);
  });

  test("an unavailable row carries its reason", () => {
    mount();
    fireEvent.change(input(), { target: { value: "delete" } });
    const row = items().find((r) => r.textContent?.includes("Delete the selected cards"));
    expect(row).toBeTruthy();
    expect(row!.getAttribute("aria-disabled")).toBe("true");
    expect(row!.textContent).toContain("select cards");
  });
});
