"use client";

import { useRef, useState, useEffect } from "react";
import { useGraphStore } from "@/store/graphStore";
import { sectionMetaById, NON_DOCKABLE_SECTIONS } from "./sectionRegistry";
import type { AreaEditor } from "@/lib/fewer/panelLayout";
import {
  DEFAULT_SECTION_WIDTH,
  dockBandRect,
  dockEdgeAtPoint,
  type DockEdge,
} from "@/lib/fewer/panelTree";
import { can } from "@/lib/fewer/tiers";
import { moveSectionInGroup, type SectionRect } from "@/lib/fewer/sidebarOrder";
import { useReorderAnimation } from "@/hooks/use-reorder-animation";

/** The leaf edge the pointer is currently docking onto. */
interface DockTarget {
  leafId: string;
  edge: DockEdge;
  rect: { left: number; top: number; right: number; bottom: number; width: number; height: number };
}

interface DragState {
  editor: AreaEditor;
  x0: number;
  y0: number;
  x: number;
  y: number;
  armed: boolean;
  mode: "reorder" | "dock" | null;
  /** Set while in dock mode when the pointer is over a leaf edge band. */
  dock: DockTarget | null;
  originalOrder: import("@/lib/fewer/sidebarOrder").AreaEditor[];
}

const ARM_THRESHOLD = 8;

const DOCK_LABEL: Record<DockEdge, string> = {
  left: "Dock Left",
  right: "Dock Right",
  top: "Dock Top",
  bottom: "Dock Bottom",
};

let _setDragState: ((s: DragState | null) => void) | null = null;

/** Called by sidebar section grip buttons to initiate a drag. */
export function startSectionDrag(editor: AreaEditor, e: React.PointerEvent) {
  if (NON_DOCKABLE_SECTIONS.has(editor)) return;
  _setDragState?.({
    editor,
    x0: e.clientX,
    y0: e.clientY,
    x: e.clientX,
    y: e.clientY,
    armed: false,
    mode: null,
    dock: null,
    originalOrder: useGraphStore.getState().sidebarOrder,
  });
}

/** The drag group a section belongs to ("primary", "more" or "all"), so a
 *  drag reorders only inside its own group (T-407). */
function sectionGroupOf(id: string): string | null {
  return document.querySelector(`[data-section-id="${id}"]`)?.getAttribute("data-section-group") ?? null;
}

/** Collect rects of the [data-section-id] elements in one drag group. */
function collectSectionRects(group: string | null): SectionRect[] {
  const els = document.querySelectorAll(
    group ? `[data-section-id][data-section-group="${group}"]` : "[data-section-id]",
  );
  const rects: SectionRect[] = [];
  els.forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.height > 0) rects.push({ id: el.getAttribute("data-section-id")!, top: r.top, bottom: r.bottom });
  });
  return rects;
}

/** Hit-test against the sidebar sections container, not individual sections.
 *  This avoids flicker when the pointer crosses the gap between sections.
 *  Falls back to elementFromPoint where elementsFromPoint is unavailable. */
function isOverSidebarSections(x: number, y: number): boolean {
  const inSections = (el: Element | null | undefined) =>
    !!(el as HTMLElement | null)?.closest?.("[data-sidebar-sections]");
  if (typeof document.elementsFromPoint === "function") {
    const els = document.elementsFromPoint(x, y);
    if (els.some((e) => inSections(e))) return true;
  }
  return inSections(document.elementFromPoint?.(x, y));
}

/**
 * Leaf edge under the pointer: the pane the section would split, and which of
 * its four edges. `null` in the leaf's centre band (no dock there) or outside
 * any leaf. The drag ghost is pointer-events-none, so elementFromPoint returns
 * the real leaf underneath it.
 */
function dockTargetAt(x: number, y: number): DockTarget | null {
  const el = document.elementFromPoint?.(x, y) as HTMLElement | null;
  const leafEl = el?.closest?.("[data-leaf-id]") as HTMLElement | null;
  if (!leafEl) return null;
  const leafId = leafEl.getAttribute("data-leaf-id");
  if (!leafId) return null;
  const r = leafEl.getBoundingClientRect();
  const edge = dockEdgeAtPoint(x, y, r);
  if (!edge) return null;
  return {
    leafId,
    edge,
    rect: {
      left: r.left,
      top: r.top,
      right: r.right,
      bottom: r.bottom,
      width: r.width,
      height: r.height,
    },
  };
}

/** Set data-reordering on the dragged section wrapper; clears on null. */
function setReorderingAttr(id: string | null) {
  document.querySelectorAll("[data-section-id][data-reordering]").forEach((el) => {
    delete (el as HTMLElement).dataset.reordering;
  });
  if (id) {
    const el = document.querySelector(`[data-section-id="${id}"]`) as HTMLElement | null;
    if (el) el.dataset.reordering = "true";
  }
}

export function SectionDragLayer() {
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const setSidebarOrder = useGraphStore((s) => s.setSidebarOrder);
  const dockAreaAtLeaf = useGraphStore((s) => s.dockAreaAtLeaf);
  const tier = useGraphStore((s) => s.tier);
  const dockEnabled = can("panelWorkspace", tier);
  const animateReorder = useReorderAnimation();

  useEffect(() => {
    _setDragState = (s) => { dragRef.current = s; setDrag(s); };
    return () => { _setDragState = null; };
  }, []);

  useEffect(() => {
    if (!drag) return;
    const cleanup = () => { document.body.style.cursor = ""; setReorderingAttr(null); };

    const onMove = (e: PointerEvent) => {
      const prev = dragRef.current;
      if (!prev) return;

      const dx = e.clientX - prev.x0;
      const dy = e.clientY - prev.y0;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (!prev.armed) {
        if (dist < ARM_THRESHOLD) return;
        const overSections = isOverSidebarSections(e.clientX, e.clientY);
        const next: DragState = {
          ...prev, armed: true,
          x: e.clientX, y: e.clientY,
          mode: overSections ? "reorder" : "dock",
          dock: overSections ? null : dockTargetAt(e.clientX, e.clientY),
        };
        dragRef.current = next;
        setDrag(next);
        document.body.style.cursor = "grabbing";
        if (overSections) setReorderingAttr(next.editor);
        return;
      }

      // Armed: scope: sidebar container → reorder, otherwise dock on a leaf edge
      const overSections = isOverSidebarSections(e.clientX, e.clientY);
      const newMode: DragState["mode"] = overSections ? "reorder" : "dock";
      const next: DragState = {
        ...prev,
        x: e.clientX,
        y: e.clientY,
        mode: newMode,
        dock: newMode === "dock" ? dockTargetAt(e.clientX, e.clientY) : null,
      };

      if (newMode === "reorder") {
        const rects = collectSectionRects(sectionGroupOf(prev.editor));
        const filtered = rects.filter((r) => r.id !== prev.editor);
        const insertIdx = (() => {
          for (let i = 0; i < filtered.length; i++) {
            if (e.clientY < (filtered[i].top + filtered[i].bottom) / 2) return i;
          }
          return filtered.length;
        })();
        const currentOrder = useGraphStore.getState().sidebarOrder;
        const newOrder = moveSectionInGroup(currentOrder, prev.editor, insertIdx);
        if (newOrder !== currentOrder) {
          animateReorder(() => setSidebarOrder(newOrder));
        }
        setReorderingAttr(next.editor);
      } else if (newMode === "dock") {
        setReorderingAttr(null);
      }

      dragRef.current = next;
      setDrag(next);
    };

    const onUp = () => {
      const cur = dragRef.current;
      if (cur?.armed && cur.mode === "dock" && dockEnabled && cur.dock) {
        const { leafId, edge, rect } = cur.dock;
        // The new pane takes about a column's width of the pane it splits
        // (20-50% of that pane), so unrelated columns keep their size.
        const paneSize = edge === "left" || edge === "right" ? rect.width : rect.height;
        const newShare =
          paneSize > 0
            ? Math.min(0.5, Math.max(0.2, DEFAULT_SECTION_WIDTH / paneSize))
            : undefined;
        animateReorder(() => dockAreaAtLeaf(leafId, edge, cur.editor, newShare));
      }
      dragRef.current = null;
      setDrag(null);
      cleanup();
    };

    const onCancel = () => {
      const cur = dragRef.current;
      if (cur) {
        setReorderingAttr(null);
        animateReorder(() => setSidebarOrder(cur.originalOrder));
      }
      dragRef.current = null;
      setDrag(null);
      cleanup();
    };

    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey);
      cleanup();
    };
  }, [drag, setSidebarOrder, dockAreaAtLeaf, dockEnabled, animateReorder]);

  if (!drag) return null;

  const meta = sectionMetaById(drag.editor);
  const Icon = meta?.icon;
  // Dock band: only when Pro and mode is dock, drawn inside the hovered leaf.
  const isDock = drag.mode === "dock" && drag.armed && dockEnabled;
  const dockBand = isDock && drag.dock ? dockBandRect(drag.dock.edge, drag.dock.rect) : null;

  return (
    <div className="fixed inset-0 z-50 pointer-events-none" style={{ cursor: drag.armed ? "grabbing" : "default" }}>
      {/* Ghost card */}
      <div
        className="absolute pointer-events-none rounded-xl border border-primary/40 bg-background/90 backdrop-blur-md shadow-xl px-3 py-2 flex items-center gap-2"
        style={{ left: drag.x + 12, top: drag.y - 16, transform: "translateZ(0)" }}
      >
        {Icon && <Icon className="h-4 w-4 text-primary/80 shrink-0" />}
        <span className="text-xs font-medium text-foreground whitespace-nowrap">
          {meta?.title ?? drag.editor}
        </span>
      </div>

      {/* Dock preview band: Pro only, on the leaf edge the section will split */}
      {dockBand && drag.dock && (
        <div
          className="absolute bg-primary/15 border-2 border-primary/40 transition-all duration-150 flex items-center justify-center"
          style={{
            left: dockBand.left,
            top: dockBand.top,
            width: dockBand.width,
            height: dockBand.height,
          }}
        >
          <span className="text-2xs font-semibold text-primary select-none">
            {DOCK_LABEL[drag.dock.edge]}
          </span>
        </div>
      )}
    </div>
  );
}
