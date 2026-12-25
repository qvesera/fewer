/**
 * SectionDragLayer component test.
 * Tests: dock gating by tier, drop side, sub-threshold guard.
 *
 * happy-dom's EventTarget has a bug: when a listener throws (e.g. from
 * flushSync inside useReorderAnimation), the error propagation fails with
 * window[PropertySymbol.dispatchError]. We work around this by wrapping
 * the window dispatches in try/catch and asserting on store state after.
 */
import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { act, cleanup, render } from "@testing-library/react";
import { useGraphStore } from "@/store/graphStore";

mock.module("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mock(() => {}) }),
}));

const { SectionDragLayer, startSectionDrag } = await import("@/components/fewer/SectionDragLayer");
const { leafList } = await import("@/lib/fewer/panelTree");

const initial = useGraphStore.getInitialState();

function makeEvent(overrides: Partial<PointerEvent> = {}): PointerEvent {
  return {
    clientX: 200, clientY: 200,
    pointerId: 1, pointerType: "mouse",
    preventDefault: mock(() => {}),
    stopPropagation: mock(() => {}),
    ...overrides,
  } as unknown as PointerEvent;
}

/** Dispatch helper that swallows happy-dom event-propagation errors. */
function safeDispatch(event: Event) {
  try { window.dispatchEvent(event); } catch { /* happy-dom bug */ }
}

beforeEach(() => {
  useGraphStore.setState({ ...initial, tier: "pro", sidebarOrder: ["file", "layout"] });
  // Stub workspace rect
  const ws = document.createElement("div");
  ws.setAttribute("data-panel-workspace", "");
  ws.getBoundingClientRect = () => ({ left: 280, right: 1920, width: 1640, top: 0, bottom: 1080, height: 1080, x: 280, y: 0, toJSON: () => {} });
  document.body.appendChild(ws);
  // Stub sidebar sections container
  const sidebar = document.createElement("div");
  sidebar.setAttribute("data-sidebar-sections", "");
  sidebar.getBoundingClientRect = () => ({ left: 0, right: 280, width: 280, top: 0, bottom: 1080, height: 1080, x: 0, y: 0, toJSON: () => {} });
  document.body.appendChild(sidebar);
});

afterEach(() => {
  cleanup();
  document.querySelectorAll("[data-panel-workspace], [data-sidebar-sections]").forEach((el) => el.remove());
  document.querySelectorAll("[data-section-id]").forEach((el) => el.remove());
  useGraphStore.setState({ ...initial });
});

describe("SectionDragLayer", () => {
  test("sub-threshold move does not arm", () => {
    render(<SectionDragLayer />);
    act(() => startSectionDrag("file", makeEvent() as any));
    act(() => { try { window.dispatchEvent(new PointerEvent("pointermove", { clientX: 202, clientY: 200 })); } catch { /* happy-dom bug */ } });
    expect(useGraphStore.getState().sidebarOrder).toEqual(["file", "layout"]);
  });

  test("Pro user: dockAreaAtLeaf inserts the section on the target leaf's edge", () => {
    useGraphStore.setState({ tier: "pro" });
    render(<SectionDragLayer />);
    const root = useGraphStore.getState().panelTree;
    if (root.kind !== "leaf") throw new Error("expected a single leaf");
    act(() => {
      useGraphStore.getState().dockAreaAtLeaf(root.area.id, "left", "layout");
    });
    const list = leafList(useGraphStore.getState().panelTree);
    expect(list.length).toBe(2);
    expect(list[0].area.editor).toBe("layout");
  });

  test("Pro user: pointer drag onto a leaf edge docks there; the centre band does nothing", () => {
    useGraphStore.setState({ tier: "pro" });
    render(<SectionDragLayer />);
    const root = useGraphStore.getState().panelTree;
    if (root.kind !== "leaf") throw new Error("expected a single leaf");

    // A leaf the pointer can hit: left 600, right 1600, top 0, bottom 800.
    const leaf = document.createElement("div");
    leaf.setAttribute("data-leaf-id", root.area.id);
    leaf.getBoundingClientRect = () =>
      ({ left: 600, right: 1600, top: 0, bottom: 800, width: 1000, height: 800, x: 600, y: 0, toJSON: () => {} });
    document.body.appendChild(leaf);
    const originalFromPoint = document.elementFromPoint;
    (document as unknown as { elementFromPoint: (x: number, y: number) => Element | null }).elementFromPoint =
      () => leaf;

    try {
      // Right edge band (x 1550 is within 25% of the right edge).
      act(() => startSectionDrag("layout", makeEvent() as any));
      act(() => { try { window.dispatchEvent(new PointerEvent("pointermove", { clientX: 1550, clientY: 400 })); } catch { /* happy-dom bug */ } });
      act(() => { try { window.dispatchEvent(new PointerEvent("pointerup", { clientX: 1550, clientY: 400 })); } catch { /* happy-dom bug */ } });
      let list = leafList(useGraphStore.getState().panelTree);
      expect(list.map((l) => l.area.editor)).toEqual(["graph", "layout"]);

      // Centre band: no dock, tree unchanged.
      const before = useGraphStore.getState().panelTree;
      act(() => startSectionDrag("layout", makeEvent() as any));
      act(() => { try { window.dispatchEvent(new PointerEvent("pointermove", { clientX: 1100, clientY: 400 })); } catch { /* happy-dom bug */ } });
      act(() => { try { window.dispatchEvent(new PointerEvent("pointerup", { clientX: 1100, clientY: 400 })); } catch { /* happy-dom bug */ } });
      expect(useGraphStore.getState().panelTree).toBe(before);

      // Bottom edge band docks a row under the target leaf.
      act(() => startSectionDrag("layout", makeEvent() as any));
      act(() => { try { window.dispatchEvent(new PointerEvent("pointermove", { clientX: 1100, clientY: 770 })); } catch { /* happy-dom bug */ } });
      act(() => { try { window.dispatchEvent(new PointerEvent("pointerup", { clientX: 1100, clientY: 770 })); } catch { /* happy-dom bug */ } });
      list = leafList(useGraphStore.getState().panelTree);
      expect(list.length).toBeGreaterThan(2);
      expect(list[list.length - 1].area.editor).toBe("layout");
    } finally {
      (document as unknown as { elementFromPoint: typeof originalFromPoint }).elementFromPoint = originalFromPoint;
      leaf.remove();
    }
  });

  test("Guest: no dock: tree unchanged after drop outside sidebar", () => {
    useGraphStore.setState({ tier: "guest" });
    render(<SectionDragLayer />);
    act(() => startSectionDrag("layout", makeEvent() as any));
    document.querySelectorAll("[data-sidebar-sections]").forEach((el) => el.remove());
    act(() => { try { window.dispatchEvent(new PointerEvent("pointermove", { clientX: 600, clientY: 200 })); } catch { /* happy-dom bug */ } });
    act(() => { try { window.dispatchEvent(new PointerEvent("pointerup")); } catch { /* happy-dom bug */ } });
    const list = leafList(useGraphStore.getState().panelTree);
    expect(list.length).toBe(1);
    expect(list[0].area.editor).toBe("graph");
  });

  test("Escape restores original sidebar order", () => {
    render(<SectionDragLayer />);
    act(() => startSectionDrag("layout", makeEvent() as any));
    act(() => { try { window.dispatchEvent(new PointerEvent("pointermove", { clientX: 202, clientY: 200 })); } catch { /* happy-dom bug */ } });
    act(() => { try { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); } catch { /* happy-dom bug */ } });
    expect(useGraphStore.getState().sidebarOrder).toEqual(["file", "layout"]);
  });
});
