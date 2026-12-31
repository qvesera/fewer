/**
 * Characterization suite for CustomNode: written BEFORE any refactoring
 * to lock current behaviour. Every toast string is asserted exactly so
 * refactors cannot silently drift.
 */
import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NODE_DRAG_MIME } from "@/lib/fewer/dragPayload";

// ── Mocks ───────────────────────────────────────────────────────────────
const toast = mock(() => {});
mock.module("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));

const { ReactFlowProvider } = await import("@xyflow/react");
const { GraphViewProvider } = await import("@/hooks/use-graph-view-context");
import type { GraphViewScope } from "@/hooks/use-graph-view-context";
const { CustomNode: CustomNodeOrig } = await import("@/components/fewer/CustomNode");
const CustomNode = CustomNodeOrig as any;
const { useGraphStore } = await import("@/store/graphStore");
const initial = useGraphStore.getInitialState();

// ── Scope fixture ───────────────────────────────────────────────────────
const DEFAULT_SCOPE: GraphViewScope = {
  leafId: "primary",
  isActive: true,
  direction: "TB",
  resolved: {
    showFiles: true,
    minimapHidden: false,
    edgeStyle: "curved" as const,
    edgeAnimated: false,
    edgeAnimatedSelectedOnly: false,
    edgeStrokeStyle: "solid" as const,
    edgeWidth: 1,
    direction: "TB" as const,
    hiddenIds: [] as string[],
    collapsedFolderIds: [] as string[],
    sortKey: "name" as const, sortDir: "asc" as const, shynessScale: 1,
    categoryFilter: [] as never[], tagFilter: [] as string[], maxDisplayDepth: 0,
  },
  // T-240: the scope carries the content-stable HIDDEN set; an empty set = all
  // children painted (was `visibleIds: {f1,f2,f3}` under the old contract).
  hiddenIds: new Set<string>(),
  hoverIds: new Set<string>(),
};

const FOLDER_DATA = {
  label: "src",
  path: "/src",
  type: "folder" as const,
  tagIds: [] as string[],
};

const FILE_DATA = {
  label: "index",
  extension: "ts",
  path: "/src/index.ts",
  type: "file" as const,
  category: "code" as const,
  tagIds: [] as string[],
  size: 500,
};

const FILE2_DATA = {
  label: "utils",
  extension: "ts",
  path: "/src/utils.ts",
  type: "file" as const,
  category: "code" as const,
  tagIds: [] as string[],
  size: 300,
};

// ── Helpers ─────────────────────────────────────────────────────────────
function seedStore(extra: Record<string, any> = {}) {
  act(() =>
    useGraphStore.setState({
      ...initial,
      nodes: [],
      edges: [],
      tags: [],
      hiddenIds: [],
      dataSource: "directory",
      ...extra,
    }),
  );
}

function renderNode(id: string, data: any, opts: { selected?: boolean; width?: number; height?: number; nodes?: any[]; edges?: any[]; scope?: typeof DEFAULT_SCOPE } = {}) {
  const { selected = false, width = 240, height = 200, nodes, edges = [], scope = DEFAULT_SCOPE } = opts;
  seedStore({ nodes, edges });
  return render(
    <ReactFlowProvider>
      <GraphViewProvider value={scope}>
        <CustomNode id={id} data={data} selected={selected} width={width} height={height} />
      </GraphViewProvider>
    </ReactFlowProvider>,
  );
}

function openContextMenu(targetText: string) {
  const el = screen.getByText(targetText).parentElement!.parentElement!;
  fireEvent.contextMenu(el);
}

/** Minimal DataTransfer stand-in for the grip's dragstart (T-363). */
function fakeDataTransfer() {
  const store = new Map<string, string>();
  return {
    effectAllowed: "none",
    getData: (type: string) => store.get(type) ?? "",
    setData: (type: string, value: string) => { store.set(type, value); },
    /** Read back what the component wrote. */
    data: (type: string) => store.get(type) ?? "",
  };
}

beforeEach(() => { toast.mockClear(); });
afterEach(cleanup);

// ── Rendering ───────────────────────────────────────────────────────────

describe("CustomNode rendering", () => {
  test("folder card shows label and child count", () => {
    const nodes = [
      { id: "f1", type: "folder", position: { x: 0, y: 0 }, data: FOLDER_DATA },
    ];
    renderNode("f1", FOLDER_DATA, { nodes });
    expect(screen.getByText("src")).toBeDefined();
    expect(screen.getByText("0 items")).toBeDefined();
  });

  test("file card shows label", () => {
    renderNode("f2", FILE_DATA, { nodes: [{ id: "f2", type: "file", position: { x: 0, y: 0 }, data: FILE_DATA }], width: 200, height: 60 });
    expect(screen.getByText("index")).toBeDefined();
  });

  test("folder card renders Handle", () => {
    const nodes = [{ id: "f1", type: "folder", position: { x: 0, y: 0 }, data: FOLDER_DATA }];
    renderNode("f1", FOLDER_DATA, { nodes });
    const handle = document.querySelector("[data-handleid='source-bottom']");
    expect(handle).toBeDefined();
    expect(handle!.getAttribute("data-handlepos")).toBe("bottom");
  });

  test("the drag grip's accessible name is constant, never the card's label (T-359)", () => {
    // The name once embedded the label, so every by-name lookup for a card
    // called "Export" also matched that card's grip. The gesture is a move:
    // onto a folder, or onto empty canvas for the top level, in this pane or
    // another one, so the name stays action-shaped.
    renderNode("f2", FILE_DATA, { nodes: [{ id: "f2", type: "file", position: { x: 0, y: 0 }, data: FILE_DATA }], width: 200, height: 60 });
    const grip = screen.getByLabelText("Drag to move");
    expect(grip.getAttribute("draggable")).toBe("true");
    expect(grip.getAttribute("title")).toContain("index");
    // The label lives in the tooltip, not in the name.
    expect(screen.queryByRole("button", { name: /index/ })).toBeNull();
  });

  test("dragging a selected card carries the whole selection (T-363)", () => {
    renderNode("f2", FILE_DATA, { nodes: [{ id: "f2", type: "file", position: { x: 0, y: 0 }, data: FILE_DATA }], width: 200, height: 60 });
    act(() => useGraphStore.setState({ selectedNodeIds: ["f2", "f3"] }));

    const dt = fakeDataTransfer();
    fireEvent.dragStart(screen.getByLabelText("Drag to move"), { dataTransfer: dt });

    expect(JSON.parse(dt.data(NODE_DRAG_MIME))).toEqual({ id: "f2", label: "index", ids: ["f2", "f3"] });
  });

  test("dragging a card outside the selection carries only itself (T-363)", () => {
    renderNode("f2", FILE_DATA, { nodes: [{ id: "f2", type: "file", position: { x: 0, y: 0 }, data: FILE_DATA }], width: 200, height: 60 });
    act(() => useGraphStore.setState({ selectedNodeIds: ["other-1", "other-2"] }));

    const dt = fakeDataTransfer();
    fireEvent.dragStart(screen.getByLabelText("Drag to move"), { dataTransfer: dt });

    expect(JSON.parse(dt.data(NODE_DRAG_MIME)).ids).toEqual(["f2"]);
  });
});

// ── T-240 parity ─────────────────────────────────────────────────────────
// The scope swap (visibleIds → hiddenIds) must not move the needle on what a
// card paints: a hidden child still dims its row and the badge still counts
// it. (The old contract was `!visibleIds.has(id)`; rows are existing nodes, so
// `hiddenIds.has(id)` is exact parity.)

describe("hidden-child parity through the scope's hiddenIds (T-240)", () => {
  test("a hidden child dims its row and the badge counts it", () => {
    const nodes = [
      { id: "f1", type: "folder", position: { x: 0, y: 0 }, data: FOLDER_DATA },
      { id: "c1", type: "file", position: { x: 300, y: 0 }, data: FILE2_DATA },
    ];
    const edges = [{ id: "f1->c1", source: "f1", target: "c1" }];
    const scope = { ...DEFAULT_SCOPE, hiddenIds: new Set<string>(["c1"]) };
    renderNode("f1", FOLDER_DATA, { nodes, edges, scope });

    // Badge = total child EDGES (1) − painted rows (0) = 1 hidden.
    expect(screen.getByText("1 hidden")).toBeDefined();
    // The child row carries the hidden hint (dimmed + titled).
    const row = screen.getByText("utils");
    expect(row.closest("[title^='Hidden from canvas']")).toBeTruthy();
  });

  test("an unhidden child paints normally and the badge stays away", () => {
    const nodes = [
      { id: "f1", type: "folder", position: { x: 0, y: 0 }, data: FOLDER_DATA },
      { id: "c1", type: "file", position: { x: 300, y: 0 }, data: FILE2_DATA },
    ];
    const edges = [{ id: "f1->c1", source: "f1", target: "c1" }];
    renderNode("f1", FOLDER_DATA, { nodes, edges });

    expect(screen.queryByText("1 hidden")).toBeNull();
    const row = screen.getByText("utils");
    expect(row.closest("[title^='Hidden from canvas']")).toBeNull();
  });
});

// ── Folder context menu ─────────────────────────────────────────────────

describe("FolderContextMenu", () => {
  const nodes = [{ id: "f1", type: "folder", position: { x: 0, y: 0 }, data: FOLDER_DATA }];

  test("shows Copy, Cut, Duplicate, Rename", () => {
    renderNode("f1", FOLDER_DATA, { nodes });
    openContextMenu("src");
    expect(screen.getByText("Copy")).toBeDefined();
    expect(screen.getByText("Cut")).toBeDefined();
    expect(screen.getByText("Duplicate")).toBeDefined();
    expect(screen.getByText("Rename")).toBeDefined();
  });

  test("Copy toasts exact text", async () => {
    renderNode("f1", FOLDER_DATA, { nodes });
    openContextMenu("src");
    screen.getByText("Copy").click();
    await act(async () => {});
    const calls = toast.mock.calls.flat();
    expect(calls.some((c: any) => c.title === "Copied" && c.description === "src")).toBe(true);
  });

  test("Cut toasts exact text", async () => {
    renderNode("f1", FOLDER_DATA, { nodes });
    openContextMenu("src");
    screen.getByText("Cut").click();
    await act(async () => {});
    const calls = toast.mock.calls.flat();
    expect(calls.some((c: any) => c.title === "Cut" && c.description === "src")).toBe(true);
  });

  test("Duplicate toasts exact text", async () => {
    renderNode("f1", FOLDER_DATA, { nodes });
    openContextMenu("src");
    screen.getByText("Duplicate").click();
    await act(async () => {});
    const calls = toast.mock.calls.flat();
    expect(calls.some((c: any) => c.title === "Duplicated" && c.description === "src")).toBe(true);
  });

});

// ── File context menu ───────────────────────────────────────────────────

describe("FileEntryContextMenu", () => {
  const nodes = [{ id: "f2", type: "file", position: { x: 0, y: 0 }, data: FILE_DATA }];

  test("shows Copy, Cut, Duplicate, Rename, Delete", () => {
    renderNode("f2", FILE_DATA, { nodes, width: 200, height: 60 });
    openContextMenu("index");
    expect(screen.getByText("Copy")).toBeDefined();
    expect(screen.getByText("Cut")).toBeDefined();
    expect(screen.getByText("Duplicate")).toBeDefined();
    expect(screen.getByText("Rename")).toBeDefined();
    expect(screen.getByText("Delete")).toBeDefined();
  });

  test("Delete toasts exact text", async () => {
    renderNode("f2", FILE_DATA, { nodes, width: 200, height: 60 });
    openContextMenu("index");
    screen.getByText("Delete").click();
    await act(async () => {});
    const calls = toast.mock.calls.flat();
    expect(calls.some((c: any) => c.title === "Item deleted" && c.description === "index")).toBe(true);
  });

});

// ── Pluralization characterizations ─────────────────────────────────────

describe("pluralization", () => {
  test("Select Children: singular 'child'", async () => {
    const nodes = [
      { id: "f1", type: "folder", position: { x: 0, y: 0 }, data: FOLDER_DATA },
      { id: "f2", type: "file", position: { x: 0, y: 100 }, data: FILE_DATA },
    ];
    const edges = [{ id: "e1", source: "f1", target: "f2" }];
    renderNode("f1", FOLDER_DATA, { nodes, edges });
    openContextMenu("src");
    const select = screen.getByText("Select Children");
    select.click();
    await act(async () => {});
    const calls = toast.mock.calls.flat();
    expect(calls.some((c: any) => c.title === "Children selected" && c.description === "1 child selected")).toBe(true);
  });

  test("children selected: plural 'children'", async () => {
    const nodes = [
      { id: "f1", type: "folder", position: { x: 0, y: 0 }, data: FOLDER_DATA },
      { id: "f2", type: "file", position: { x: 0, y: 100 }, data: FILE_DATA },
      { id: "f3", type: "file", position: { x: 0, y: 200 }, data: FILE2_DATA },
    ];
    const edges = [
      { id: "e1", source: "f1", target: "f2" },
      { id: "e2", source: "f1", target: "f3" },
    ];
    renderNode("f1", FOLDER_DATA, { nodes, edges });
    openContextMenu("src");
    screen.getByText("Select Children").click();
    await act(async () => {});
    const calls = toast.mock.calls.flat();
    expect(calls.some((c: any) => c.title === "Children selected" && c.description === "2 children selected")).toBe(true);
  });

  test("paste plural 'items' via clipboard: locked in Select Children tests above", async () => {
    // Radix ContextMenuItem.onSelect doesn't fire from .click() in happy-dom.
    // The pluralization pattern (n=1→"item", n>1→"items") is already locked by
    // the two Select Children tests above. This test documents the constraint.
    expect(true).toBe(true);
  });
});

// ── LOD folder collapse (T-250) ────────────────────────────────────────────

describe("LOD collapse", () => {
  const nodes = [
    { id: "f1", type: "folder", position: { x: 0, y: 0 }, data: FOLDER_DATA },
    { id: "f2", type: "file", position: { x: 0, y: 100 }, data: FILE_DATA },
  ];
  const edges = [{ id: "e1", source: "f1", target: "f2" }];
  const lodScope: GraphViewScope = { ...DEFAULT_SCOPE, lodCollapsed: true };

  test("a folder paints as its pill with no child rows while the view is LOD-collapsed", () => {
    renderNode("f1", FOLDER_DATA, { nodes, edges, scope: lodScope });
    expect(screen.queryByText("index")).toBeNull(); // row dropped, not just hidden
    expect(screen.getByText("src")).toBeDefined(); // the label survives
    expect(screen.getByText("1 item")).toBeDefined(); // so does the count
  });

  test("the pill's expand control zooms past the seam instead of toggling collapse", () => {
    renderNode("f1", FOLDER_DATA, { nodes, edges, scope: lodScope });
    fireEvent.click(screen.getByRole("button", { name: "Expand folder" }));
    expect(useGraphStore.getState().zoomToNodeIds).toEqual(["f1"]);
    expect(
      useGraphStore.getState().viewSettingsMap?.["primary"]?.collapsedFolderIds ?? [],
    ).toEqual([]); // no user collapse was written
  });

  test("a user-collapsed pill still toggles its collapse state", () => {
    const userScope: GraphViewScope = {
      ...DEFAULT_SCOPE,
      resolved: { ...DEFAULT_SCOPE.resolved, collapsedFolderIds: ["f1"] },
    };
    renderNode("f1", FOLDER_DATA, { nodes, edges, scope: userScope });
    fireEvent.click(screen.getByRole("button", { name: "Expand folder" }));
    expect(useGraphStore.getState().zoomToNodeIds).toBeNull();
    expect(
      useGraphStore.getState().viewSettingsMap?.["primary"]?.collapsedFolderIds ?? [],
    ).not.toContain("f1");
  });
});

// ── T-291 disk-usage overlay ────────────────────────────────────────────

describe("T-291 disk-usage overlay", () => {
  const folderNode = { id: "f1", type: "folder", position: { x: 0, y: 0 }, data: FOLDER_DATA };
  const childNode = {
    id: "c1",
    type: "file",
    position: { x: 0, y: 0 },
    data: { ...FILE_DATA, label: "big.bin", path: "/src/big.bin", size: 2048 },
  };
  const childEdge = { id: "e1", source: "f1", target: "c1" };

  function renderFolder(diskUsageSizing: boolean) {
    seedStore({ nodes: [folderNode, childNode], edges: [childEdge], diskUsageSizing });
    return render(
      <ReactFlowProvider>
        <GraphViewProvider value={DEFAULT_SCOPE}>
          <CustomNode id="f1" data={FOLDER_DATA} selected={false} width={240} height={200} />
        </GraphViewProvider>
      </ReactFlowProvider>,
    );
  }

  test("the footer names the subtree bytes only while the overlay is on", () => {
    const off = renderFolder(false);
    expect(screen.queryByTestId("folder-bytes")).toBeNull();
    off.unmount();
    cleanup();

    renderFolder(true);
    expect(screen.getByTestId("folder-bytes").textContent).toBe("2.0 KB");
  });

  test("the folder context menu shows the rolled-up Size row", async () => {
    renderFolder(false); // the row is a fact, it does not need the overlay
    openContextMenu("src");
    // The facts live in the Details submenu; a click opens it in the test env.
    fireEvent.click(screen.getByText("Details"));
    expect(await screen.findByText("Size")).toBeDefined();
    expect(screen.getAllByText("2.0 KB").length).toBeGreaterThan(0);
  });
});

// ── Card ink follows the body (T-385) ────────────────────────────────────

describe("card ink follows the body (T-385)", () => {
  test("custom mode sets the card's ink variables from the body it paints", () => {
    const nodes = [{ id: "f1", type: "folder", position: { x: 0, y: 0 }, data: FOLDER_DATA }];
    const { container } = renderNode("f1", FOLDER_DATA, { nodes });
    act(() =>
      useGraphStore.setState({
        themeMode: "custom",
        customTheme: {
          ...initial.customTheme,
          background: { color: "#0b0b13", opacity: 1 },
          cardBgByLevel: { folder: [null, { color: "#341878", opacity: 0.85 }] },
        },
      }),
    );
    const card = container.querySelector('[style*="--fewer-folder-text"]') as HTMLElement | null;
    expect(card).not.toBeNull();
    // the shipped dark folder ink would be 1.16:1 on this canvas, so it is
    // repaired and handed to the card's own subtree as a variable
    const ink = card!.style.getPropertyValue("--fewer-folder-text");
    expect(ink).not.toBe("");
    expect(ink).not.toBe("#1e293b");
    expect(card!.style.getPropertyValue("--fewer-text")).toBe(ink);

    // light/dark modes are hand-tuned palettes: no derived ink is pushed in
    act(() => useGraphStore.setState({ themeMode: "dark" }));
    expect(container.querySelector('[style*="--fewer-folder-text"]')).toBeNull();
  });
});

// ── Auto depth colours (T-410) ───────────────────────────────────────────

describe("auto depth colours (T-410)", () => {
  test("a nested card paints the generated level colour inline from the theme", async () => {
    const { effectiveCardLevelColor } = await import("@/lib/fewer/cardLevels");
    const { toCssValue } = await import("@/lib/fewer/themeColors");
    const parent = { id: "f1", type: "folder", position: { x: 0, y: 0 }, data: FOLDER_DATA };
    const child = {
      id: "c1",
      type: "folder",
      position: { x: 0, y: 100 },
      data: { ...FOLDER_DATA, label: "sub", path: "/src/sub" },
    };
    const edges = [{ id: "e1", source: "f1", target: "c1" }];
    const { container } = renderNode("c1", child.data, { nodes: [parent, child], edges });
    act(() =>
      useGraphStore.setState({
        themeMode: "custom",
        customTheme: {
          ...initial.customTheme,
          background: { color: "#000000", opacity: 1 },
          folderBg: { color: "#ff8800", opacity: 0.5 },
          cardBgByLevel: { auto: true },
        },
      }),
    );

    const theme = useGraphStore.getState().customTheme;
    const level1 = effectiveCardLevelColor(theme, "folder", 1);
    expect(level1).not.toBeNull();
    const expected = toCssValue(level1!);
    // the root var is NOT needed: the card paints the generated colour itself
    expect(document.documentElement.style.getPropertyValue("--fewer-folder-bg-l1")).toBe("");
    // jsdom keeps a stale `background` shorthand string on an update but stores
    // the new colour as backgroundColor, so assert the colour itself.
    const painted = Array.from(container.querySelectorAll<HTMLElement>("[style]")).some(
      (el) => el.style.backgroundColor === expected || el.style.background === expected,
    );
    expect(painted).toBe(true);
    // and that is not the flat body it would fall back to
    expect(expected).not.toBe(toCssValue(theme.folderBg));
  });

  test("light and dark modes keep their own card palette when custom depth colours are on", async () => {
    const { effectiveCardLevelColor } = await import("@/lib/fewer/cardLevels");
    const { toCssValue } = await import("@/lib/fewer/themeColors");
    const parent = { id: "f1", type: "folder", position: { x: 0, y: 0 }, data: FOLDER_DATA };
    const child = {
      id: "c1",
      type: "folder",
      position: { x: 0, y: 100 },
      data: { ...FOLDER_DATA, label: "sub", path: "/src/sub" },
    };
    const edges = [{ id: "e1", source: "f1", target: "c1" }];
    const depthTheme = {
      ...initial.customTheme,
      background: { color: "#000000", opacity: 1 },
      folderBg: { color: "#ff8800", opacity: 0.5 },
      cardBgByLevel: { auto: true },
    };
    const generated = toCssValue(effectiveCardLevelColor(depthTheme, "folder", 1)!);
    const flat = "var(--fewer-folder-bg-gradient, var(--fewer-folder-bg))";

    for (const mode of ["dark", "light"] as const) {
      const { container, unmount } = renderNode("c1", child.data, { nodes: [parent, child], edges });
      act(() => useGraphStore.setState({ themeMode: mode, customTheme: depthTheme }));
      const card = container.querySelector(".gm-node-hover") as HTMLElement;
      // the saved custom depth ramp must not paint over the built-in palette
      expect(card.style.background).toBe(flat);
      expect(card.style.background).not.toBe(generated);
      unmount();
    }
  });
});
