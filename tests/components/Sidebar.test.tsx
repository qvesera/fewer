/**
 * Characterization suite for Sidebar: written BEFORE refactoring.
 * Tests section visibility, badge counts, and layout logic.
 */
import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";

// Mocks: use-auth, use-toast are single-hook modules (safe per isolation rule).
// supabase and use-profile are spread-then-override (per isolation rule) because
// SavedGraphsPanel (rendered inside Sidebar) imports both.
const toast = mock(() => {});
mock.module("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));

// Import after mocks
const { Sidebar } = await import("@/components/fewer/Sidebar");
const { useGraphStore } = await import("@/store/graphStore");
const initial = useGraphStore.getInitialState();

function renderSidebar(extra: Record<string, any> = {}) {
  act(() =>
    useGraphStore.setState({
      ...initial,
      nodes: [],
      edges: [],
      tags: [],
      hiddenIds: [],
      direction: "TB",
      edgeStyle: "curved",
      advancedModeEnabled: false,
      sidebarSide: "left",
      tier: "pro",
      ...extra,
    }),
  );
  return render(
    <TooltipProvider>
      <Sidebar onOpenDirectory={() => {}} onRequireAuth={() => {}} />
    </TooltipProvider>,
  );
}

beforeEach(() => {
  toast.mockClear();
  useGraphStore.setState({ ...initial, bugReportOpen: false });
});

afterEach(cleanup);

describe("Sidebar rendering", () => {
  test("renders the Import button (file section always visible)", () => {
    renderSidebar();
    // By role: with Pro the Rules section also carries an "Import" control, so
    // a bare text query is ambiguous. The Files & Import Import is a button.
    expect(screen.getByRole("button", { name: /^Import$/ })).toBeDefined();
  });

  test("Connection Style lives inside the Layout section now (T-411)", () => {
    renderSidebar();
    // No section of its own: the one toggle sits in Layout's body.
    expect(screen.queryByRole("button", { name: /^Connection Style$/ })).toBeNull();
    expect(screen.getByText("Connection Style")).toBeDefined();
  });

  test("Layout section carries the per-view controls without a dock (T-357)", () => {
    // Regression: sort, Crown Shyness and Max Depth used to render only in the
    // dock-area Layout panel, which needs the panel workspace (Pro). With the
    // section left in the sidebar (the default) they were unreachable.
    renderSidebar();
    expect(screen.getByText("Sort")).toBeDefined();
    expect(screen.getByText("Crown Shyness")).toBeDefined();
    expect(screen.getByText("Max Depth")).toBeDefined();
    expect(screen.getByRole("button", { name: /Organize/ })).toBeDefined();
  });

  test("Tags section hidden when no nodes", () => {
    renderSidebar({ nodes: [] });
    expect(screen.queryByText("Tags")).toBeNull();
  });

  test("Tags section visible when nodes present", () => {
    renderSidebar({
      nodes: [
        { id: "n1", type: "folder", position: { x: 0, y: 0 }, data: { label: "src", path: "/src", type: "folder" } },
      ],
      tags: [{ id: "t1", label: "bug", color: "#f00" }],
    });
    expect(screen.getByText("Tags")).toBeDefined();
  });

  test("T-411: Graph Stats section stays visible on a graph with no sizes, and Disk Usage has no section of its own", () => {
    renderSidebar({
      nodes: [
        { id: "n1", type: "folder", position: { x: 0, y: 0 }, data: { label: "src", path: "/src", type: "folder" } },
      ],
    });
    expect(screen.getByText("Graph Stats")).toBeDefined();
    expect(screen.queryByText("Disk Usage")).toBeNull();
  });

  test("T-411: Graph Stats section visible when files report sizes", () => {
    renderSidebar({
      nodes: [
        { id: "root", type: "folder", position: { x: 0, y: 0 }, data: { label: "root", path: "/root", type: "folder" } },
        { id: "f", type: "file", position: { x: 0, y: 0 }, data: { label: "a.bin", path: "/root/a.bin", type: "file", size: 2048 } },
      ],
      edges: [{ id: "e1", source: "root", target: "f" }],
    });
    expect(screen.getByText("Graph Stats")).toBeDefined();
  });

  test("Graph Stats hidden in basic mode", () => {
    renderSidebar({ advancedModeEnabled: false });
    expect(screen.queryByText("Graph Stats")).toBeNull();
  });

  test("Graph Stats visible in advanced mode with nodes", () => {
    renderSidebar({
      advancedModeEnabled: true,
      nodes: [{ id: "n1", type: "folder", position: { x: 0, y: 0 }, data: { label: "root", path: "/", type: "folder" } }],
    });
    expect(screen.getByText("Graph Stats")).toBeDefined();
  });

  test("Clear Canvas button is disabled when no nodes", () => {
    renderSidebar({ nodes: [] });
    const button = screen.getByRole("button", { name: "Clear Canvas" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });

  test("Clear Canvas confirm action keeps white text on the destructive background (T-235)", () => {
    renderSidebar({
      nodes: [{ id: "n1", type: "folder", position: { x: 0, y: 0 }, data: { label: "src", path: "/src", type: "folder" } }],
    });

    // Text button: accessible name is its content, variant destructive → text-white on bg-destructive.
    const button = screen.getByRole("button", { name: "Clear Canvas" });
    expect(button.className).toContain("text-white");
    expect(button.className).not.toContain("text-muted-foreground");
    expect(button.className).toContain("bg-destructive");

    act(() => button.click());
    expect(useGraphStore.getState().clearCanvasConfirmOpen).toBe(true);
  });
});

describe("Sidebar info tips (T-173)", () => {
  test("every always-visible section carries an About tip", () => {
    renderSidebar();
    for (const title of ["Files & Import", "Saved", "Layout"]) {
      expect(screen.getByRole("button", { name: `About ${title}` })).toBeDefined();
    }
  });

  test("focusing a tip shows its sentence and leaves the section closed", async () => {
    renderSidebar();
    // Rules starts folded, unlike Files & Import, so the assertion can prove
    // the tip opens nothing.
    const tip = screen.getByRole("button", { name: "About Rules" });
    const disclosure = screen.getByRole("button", { name: "Rules" });
    expect(disclosure.getAttribute("aria-expanded")).toBe("false");

    act(() => tip.focus());
    const content = await screen.findByRole("tooltip");
    expect(content.textContent).toContain("If a card matches a rule");

    // The tip is a sibling of the disclosure, so engaging it opens nothing.
    expect(disclosure.getAttribute("aria-expanded")).toBe("false");
  });
});

describe("Sidebar flat sections (T-412)", () => {
  const withGraph = {
    nodes: [
      { id: "root", type: "folder", position: { x: 0, y: 0 }, data: { label: "root", path: "/root", type: "folder" } },
      { id: "f", type: "file", position: { x: 0, y: 0 }, data: { label: "a.bin", path: "/root/a.bin", type: "file", size: 2048 } },
    ],
    edges: [{ id: "e1", source: "root", target: "f" }],
    tags: [{ id: "t1", label: "bug", color: "#f00" }],
  };

  test("renders every section flat, with no More panels group and no Show all link", () => {
    const { container } = renderSidebar(withGraph);
    expect(screen.queryByText("More panels")).toBeNull();
    expect(screen.queryByRole("button", { name: "Show all" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Group panels" })).toBeNull();
    const ids = [...container.querySelectorAll("[data-section-id]")].map((el) => el.getAttribute("data-section-id"));
    expect(ids).toEqual(["file", "directories", "layout", "tags", "rules", "analytics"]);
  });

  test("the Saved section carries Saved Graphs, Gallery and Recently Deleted as tabs", () => {
    const { container } = renderSidebar({ ...withGraph, clearedSnapshots: [] });
    expect(screen.getByText("Saved")).toBeDefined();
    expect(screen.getByRole("button", { name: "Saved Graphs" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Gallery" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Recently Deleted" })).toBeDefined();

    // Recently Deleted keeps its own empty state inside the tab.
    act(() => screen.getByRole("button", { name: "Recently Deleted" }).click());
    expect(screen.getByText(/Nothing here\. Clearing the canvas keeps a copy here\./)).toBeDefined();

    // Gallery renders its own Graphs/Themes switch when its tab is picked. The
    // visited tabs stay mounted, hidden, so their rows survive (T-413).
    act(() => screen.getByRole("button", { name: "Gallery" }).click());
    expect(screen.getByRole("group", { name: "Gallery view" })).toBeDefined();
    const hiddenNow = [...container.querySelectorAll("div[hidden]")];
    expect(hiddenNow.some((el) => el.textContent?.includes("Nothing here. Clearing the canvas keeps a copy here."))).toBe(true);
  });

  test("the account menu trigger switches the Saved pane back to Saved Graphs", () => {
    const { container } = renderSidebar({ ...withGraph, clearedSnapshots: [] });
    act(() => screen.getByRole("button", { name: "Recently Deleted" }).click());
    expect(screen.getByText(/Nothing here\. Clearing the canvas keeps a copy here\./)).toBeDefined();

    act(() => useGraphStore.setState({ savedGraphsExpandTrigger: 1 }));
    // Back on Saved Graphs: the Recently Deleted tab is hidden now, not gone.
    const hiddenAfter = [...container.querySelectorAll("div[hidden]")];
    expect(hiddenAfter.some((el) => el.textContent?.includes("Nothing here. Clearing the canvas keeps a copy here."))).toBe(true);
  });

  test("the quick start card shows only on an empty canvas once the tour is dismissed", () => {
    const { container } = renderSidebar({ nodes: [], tutorialDismissed: true });
    expect(container.querySelector("[data-quick-start]")).not.toBeNull();
    expect(screen.getByRole("button", { name: /Import a folder/ })).toBeDefined();
    cleanup();
    const fresh = renderSidebar({ nodes: [], tutorialDismissed: false });
    expect(fresh.container.querySelector("[data-quick-start]")).toBeNull();
  });

  test("the quick start Load sample button calls the handler", () => {
    const onLoadSample = mock(() => {});
    act(() =>
      useGraphStore.setState({ ...initial, nodes: [], edges: [], tutorialDismissed: true, tier: "guest" }),
    );
    render(
      <TooltipProvider>
        <Sidebar onOpenDirectory={() => {}} onRequireAuth={() => {}} onLoadSample={onLoadSample} />
      </TooltipProvider>,
    );
    act(() => screen.getByRole("button", { name: /Load sample/ }).click());
    expect(onLoadSample).toHaveBeenCalledTimes(1);
  });

  test("the footer tour link asks the app to restart the tutorial", () => {
    const listener = mock(() => {});
    window.addEventListener("fewer-restart-tutorial", listener);
    try {
      renderSidebar(withGraph);
      act(() => screen.getByRole("button", { name: /New here\? Take the tour/ }).click());
      expect(listener).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener("fewer-restart-tutorial", listener);
    }
  });

  test("the footer goals link asks the app to open the goal browser", () => {
    const listener = mock(() => {});
    window.addEventListener("fewer-open-tutorial-goals", listener);
    try {
      renderSidebar(withGraph);
      act(() => screen.getByRole("button", { name: /What else I can do/ }).click());
      expect(listener).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener("fewer-open-tutorial-goals", listener);
    }
  });
});
