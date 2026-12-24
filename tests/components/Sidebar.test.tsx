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
    // a bare text query is ambiguous. The File & Actions Import is a button.
    expect(screen.getByRole("button", { name: /^Import$/ })).toBeDefined();
  });

  test("Connections & Style section renders", () => {
    renderSidebar();
    expect(screen.getByText("Connections \u0026 Style")).toBeDefined();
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

  test("T-291: Disk Usage section hidden when no file carries a size", () => {
    renderSidebar({
      nodes: [
        { id: "n1", type: "folder", position: { x: 0, y: 0 }, data: { label: "src", path: "/src", type: "folder" } },
      ],
    });
    expect(screen.queryByText("Disk Usage")).toBeNull();
  });

  test("T-291: Disk Usage section visible when files report sizes", () => {
    renderSidebar({
      nodes: [
        { id: "root", type: "folder", position: { x: 0, y: 0 }, data: { label: "root", path: "/root", type: "folder" } },
        { id: "f", type: "file", position: { x: 0, y: 0 }, data: { label: "a.bin", path: "/root/a.bin", type: "file", size: 2048 } },
      ],
      edges: [{ id: "e1", source: "root", target: "f" }],
    });
    expect(screen.getByText("Disk Usage")).toBeDefined();
  });

  test("Graph Analytics hidden in basic mode", () => {
    renderSidebar({ advancedModeEnabled: false });
    expect(screen.queryByText("Graph Analytics")).toBeNull();
  });

  test("Graph Analytics visible in advanced mode with nodes", () => {
    renderSidebar({
      advancedModeEnabled: true,
      nodes: [{ id: "n1", type: "folder", position: { x: 0, y: 0 }, data: { label: "root", path: "/", type: "folder" } }],
    });
    expect(screen.getByText("Graph Analytics")).toBeDefined();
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
    for (const title of ["File & Actions", "Your Directories", "Layout", "Connections & Style"]) {
      expect(screen.getByRole("button", { name: `About ${title}` })).toBeDefined();
    }
  });

  test("focusing a tip shows its sentence and leaves the section closed", async () => {
    renderSidebar();
    // Connections & Style starts folded, unlike Layout, so the assertion can
    // prove the tip opens nothing.
    const tip = screen.getByRole("button", { name: "About Connections & Style" });
    const disclosure = screen.getByRole("button", { name: "Connections & Style" });
    expect(disclosure.getAttribute("aria-expanded")).toBe("false");

    act(() => tip.focus());
    const content = await screen.findByRole("tooltip");
    expect(content.textContent).toContain("solid, dashed or dotted");

    // The tip is a sibling of the disclosure, so engaging it opens nothing.
    expect(disclosure.getAttribute("aria-expanded")).toBe("false");
  });
});
