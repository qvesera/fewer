/**
 * Filter mode of the launcher (T-344): the same surface Ctrl+K opens, armed by
 * Ctrl+F. What this pins: the field starts in card mode, a card query dims the
 * canvas while a command match does not, the Filter chip escalates to hiding,
 * the category and tag chips reach the store, and no backdrop sits between the
 * field and the canvas it is filtering.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { CommandPalette } from "@/components/fewer/CommandPalette";
import { useGraphStore } from "@/store/graphStore";
import { getPrimary } from "@/lib/fewer/panelTree";

const initial = useGraphStore.getInitialState();

const node = (id: string, label: string, path: string, extra: Record<string, unknown> = {}) => ({
  id,
  position: { x: 0, y: 0 },
  data: { label, path, type: "file", ...extra },
});

const NODES = [
  node("src", "src", "src", { type: "folder" }),
  node("main", "main.ts", "src/main.ts", { extension: "ts", category: "code" }),
  node("logo", "logo.png", "assets/logo.png", { extension: "png", category: "image" }),
] as never;

function open(over: Record<string, unknown> = {}) {
  useGraphStore.setState({ ...initial, searchOpen: true, nodes: NODES, tier: "pro", ...over }, true);
  return render(
    <ReactFlowProvider>
      <TooltipProvider>
        <CommandPalette />
      </TooltipProvider>
    </ReactFlowProvider>,
  );
}

const input = () => screen.getByRole("combobox") as HTMLInputElement;
const items = () => screen.queryAllByRole("option");
const type = (value: string) => fireEvent.change(input(), { target: { value } });

beforeEach(() => {
  useGraphStore.setState({ ...initial, searchOpen: false }, true);
});

afterEach(() => {
  cleanup();
  useGraphStore.setState(initial, true);
});

describe("launcher filter mode", () => {
  test("Ctrl+F arms the card mode: the field says so and no backdrop covers the canvas", () => {
    open();
    expect(input().placeholder).toBe("Filter cards…");
    expect(document.querySelector('[data-slot="dialog-overlay"]')).toBeNull();
  });

  test("a card query dims the canvas through searchQuery", () => {
    open();
    type("main.ts");
    expect(useGraphStore.getState().searchQuery).toBe("main.ts");
    expect(useGraphStore.getState().searchFilter).toBe(false);
  });

  test("a query that matches a command never touches the canvas", () => {
    open();
    type("settings");
    expect(items().some((r) => r.textContent?.includes("Settings"))).toBe(true);
    expect(useGraphStore.getState().searchQuery).toBe("");
  });

  test("the Filter chip escalates the dim to hiding, and back", () => {
    open();
    type("main.ts");
    fireEvent.click(screen.getByRole("button", { name: /Filter/ }));
    expect(useGraphStore.getState().searchFilter).toBe(true);
    expect(useGraphStore.getState().hiddenIds).toContain("logo");
    fireEvent.click(screen.getByRole("button", { name: /Filtering/ }));
    expect(useGraphStore.getState().searchFilter).toBe(false);
    expect(useGraphStore.getState().hiddenIds).not.toContain("logo");
  });

  test("a category chip filters by file type", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: /Image/ }));
    expect(useGraphStore.getState().categoryFilter).toEqual(["image"]);
  });

  test("a tag chip filters by tag, and the row clears both", () => {
    const tag = { id: "t1", label: "work", color: "#fff" };
    open({ tags: [tag], tagFilter: [] });
    fireEvent.click(screen.getByRole("button", { name: /work/ }));
    expect(useGraphStore.getState().tagFilter).toEqual(["t1"]);
    fireEvent.click(screen.getByRole("button", { name: "Clear card filters" }));
    expect(useGraphStore.getState().tagFilter).toEqual([]);
    expect(useGraphStore.getState().categoryFilter).toEqual([]);
  });

  test("T-411: chips show the focused pane's own filter, and toggling twice turns it off", () => {
    const leaf = getPrimary(useGraphStore.getState().panelTree)!.area.id;
    open({ activeLeafId: leaf });

    fireEvent.click(screen.getByRole("button", { name: "Images" }));
    expect(useGraphStore.getState().viewSettings[leaf]?.categoryFilter).toEqual(["image"]);
    expect(useGraphStore.getState().categoryFilter).toEqual([]);
    expect(screen.getByRole("button", { name: "Images" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Clear card filters" })).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: "Images" }));
    expect(useGraphStore.getState().viewSettings[leaf]?.categoryFilter).toEqual([]);
    expect(screen.getByRole("button", { name: "Images" }).getAttribute("aria-pressed")).toBe("false");
  });

  test("T-411: a restored pane filter shows on the chip before any pane is clicked", () => {
    const leaf = getPrimary(useGraphStore.getState().panelTree)!.area.id;
    open({ activeLeafId: null, viewSettings: { [leaf]: { categoryFilter: ["code"] } } });

    expect(screen.getByRole("button", { name: "Code" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Images" }));
    expect(useGraphStore.getState().viewSettings[leaf]?.categoryFilter).toEqual(["code", "image"]);
  });

  test("a hidden card is listed with its badge and revealed when opened", () => {
    open({ hiddenIds: ["logo"] });
    type("logo");
    const row = items().find((r) => r.textContent?.includes("logo.png"));
    expect(row!.textContent).toContain("hidden");
    fireEvent.keyDown(input(), { key: "Enter" });
    const state = useGraphStore.getState();
    expect(state.hiddenIds).not.toContain("logo");
    expect(state.zoomToNode?.nodeId).toBe("logo");
    expect(state.searchOpen).toBe(false);
  });

  test("a glob query is card mode by construction and commits on open", () => {
    open();
    type("*.ts");
    expect(items().length).toBe(1);
    expect(items()[0]!.textContent).toContain("main.ts");
    fireEvent.keyDown(input(), { key: "Enter" });
    expect(useGraphStore.getState().selectedNodeIds).toEqual(["main"]);
    expect(useGraphStore.getState().searchHistory).toContain("*.ts");
  });

  test("`filter:` reaches card mode without typing a bare glob", () => {
    open();
    type("filter:main");
    expect(items().some((r) => r.textContent?.includes("main.ts"))).toBe(true);
    expect(useGraphStore.getState().searchQuery).toBe("main");
  });

  test("recent searches are one keystroke away on an empty field", () => {
    open({ searchHistory: ["readme", "config"] });
    expect(screen.getByText("Recent searches")).toBeTruthy();
    fireEvent.click(screen.getByRole("option", { name: /config/ }));
    expect(input().value).toBe("config");
  });

  test("Escape closes it and releases the query", () => {
    open();
    type("main.ts");
    fireEvent.keyDown(input(), { key: "Escape" });
    const state = useGraphStore.getState();
    expect(state.searchOpen).toBe(false);
    expect(state.searchQuery).toBe("");
  });

  test("an outside pointerdown dismisses it, a pointerdown inside does not", () => {
    open();
    fireEvent.pointerDown(input());
    expect(useGraphStore.getState().searchOpen).toBe(true);
    fireEvent.pointerDown(document.body);
    expect(useGraphStore.getState().searchOpen).toBe(false);
  });
});
