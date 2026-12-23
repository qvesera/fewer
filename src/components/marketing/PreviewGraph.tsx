"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ChevronRight, FileText, Folder } from "lucide-react";
import {
  PREVIEW_FILE,
  PREVIEW_FOLDER,
  fitPreviewZoom,
  previewLayout,
  nodeBox,
  previewChildren,
  previewEdgePaths,
  previewPaths,
  previewPathIds,
  type PreviewNode,
} from "@/lib/fewer/marketingPreview";

/**
 * The demo graph (T-150, reworked T-151, T-154). The folder cards are the
 * product's own 240x200; the file cards are single-line (name only, 220x44) -
 * shorter than the product's two-line 220x58 because these cards carry no
 * metadata sub-line: printing the parent folder's name under a card that
 * already sits in that folder tells the reader nothing. Same shell classes,
 * same tokens, same `N items` footer, reusing the app's own .gm-node-hover /
 * .shadow-node-* utilities so hover behaves the way it does on the canvas.
 *
 * The graph IS the feature catalogue: a folder card per rail group, a file
 * card per feature, card id = feature id (see marketingPreview.ts for why).
 *
 * The whole box is laid out in the product's pixel space and then `zoom`ed to
 * fit its box, so every proportion (and the text) scales together the way the
 * canvas does when you zoom out. It never scales up past 1:1, and it never
 * stops shrinking at a floor: on a phone the tree arrives whole at a small
 * scale rather than cropped behind a hidden scrollbar (T-382). The height
 * budget is a share of the viewport, so a 1280x720 window shows the whole tree
 * with the heading and the window bar instead of a 1:1 canvas running past the
 * fold. The overflow wrapper stays as the no-JS fallback, where the box is
 * still 1:1.
 *
 * The positions come from previewLayout(shyness), so the Crown Shyness dial in
 * the callout is a real control: moving it re-flows the demo tree on the
 * canvas, with the product's own curve, and the box grows to fit the result.
 *
 * Edges march with the canvas's animated-edge look (2px, dashed, `mk-edge-flow`
 * in globals.css); prefers-reduced-motion stops the march and leaves the dashes,
 * same as the app.
 *
 * The active marker: the card whose feature the callout is telling wears the
 * product's own active outline (mk-node-active) at all times - there is no
 * second marker, because the card's name already IS the feature. Once the
 * reader engages, everything else dims - except the structure the reader
 * needs to keep their place: the root folder and the active card's own
 * parent folder stay fully saturated (T-154), so the path from the root to
 * the highlighted feature never disappears behind the focus effect. The
 * connections follow the same rule one step further (T-160): only the edges
 * ON that path stay lit, because saturation is a property of the cards - a
 * kept folder used to keep every edge it owned bright, fanning out to all of
 * its children at once. The hierarchy reads as light (T-158): an ambient
 * accent glow lives behind the active card in design space, the root carries
 * a faint halo of its own, and the active card's handle dots ping - all
 * decorative, all parked by the global reduced-motion rule the marching
 * edges already obey.
 */

/** Brightness of one card in the demo, driven by the active feature. */
type NodeState = "active" | "dim" | "idle";

const NODE_STATE_CLASS: Record<NodeState, string> = {
  active: "mk-node-active",
  dim: "mk-node-dim",
  idle: "",
};

/**
 * How much of the viewport height the demo may take at most. On a 1280x720
 * window 0.58 leaves room for the sticky header, the section heading and the
 * window bar, so the whole tree is on the first screen of the section instead
 * of running past the fold (T-382). It also caps a short landscape window,
 * where the width fit alone would still be 1:1 and 711px tall.
 */
const VIEWPORT_HEIGHT_SHARE = 0.58;

/** Design-space -> container fit. Caps at 1:1; never blows the cards up. */
function useFitZoom(designWidth: number, designHeight: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let width = designWidth;
    const apply = () =>
      setZoom(
        fitPreviewZoom(width, designWidth, window.innerHeight * VIEWPORT_HEIGHT_SHARE, designHeight),
      );
    const ro = new ResizeObserver((entries) => {
      width = entries[0]?.contentRect.width ?? designWidth;
      apply();
    });
    ro.observe(el);
    // The budget follows the window height as well, so resizing the window
    // refits even when the container width did not change.
    window.addEventListener("resize", apply);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", apply);
    };
  }, [designWidth, designHeight]);

  return { ref, zoom };
}

function cardVars(kind: "folder" | "file"): CSSProperties {
  return kind === "folder"
    ? {
        background: "var(--fewer-folder-bg-gradient, var(--fewer-folder-bg))",
        borderColor: "var(--fewer-folder-border)",
      }
    : {
        background: "var(--fewer-file-bg-gradient, var(--fewer-file-bg))",
        borderColor: "var(--fewer-file-border)",
      };
}

/** The connectable dots the real cards carry on their left/right edges. */
function HandleDots() {
  return (
    <>
      {(["left", "right"] as const).map((side) => (
        <span
          key={side}
          aria-hidden="true"
          className="mk-handle absolute top-1/2 h-2 w-2 -translate-y-1/2 rounded-full border-2"
          style={{
            ...(side === "left" ? { left: -4 } : { right: -4 }),
            borderColor: "rgba(255, 255, 255, 0.6)",
            background: "var(--fewer-handle)",
          }}
        />
      ))}
    </>
  );
}

/** A child row inside a folder card: the app's ChildEntry, minus its menus. */
function ChildRow({ child, childCount }: { child: PreviewNode; childCount: number }) {
  const isFolder = child.kind === "folder";
  const Icon = isFolder ? Folder : FileText;
  return (
    <div className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs">
      <Icon
        className="h-3.5 w-3.5 shrink-0"
        style={{ color: isFolder ? "var(--fewer-folder-icon)" : "var(--fewer-file-icon)" }}
        aria-hidden="true"
      />
      <span className="truncate" style={{ color: "var(--fewer-text)" }}>
        {child.label}
      </span>
      {isFolder && (
        <span
          className="ml-auto shrink-0 tabular-nums text-2xs"
          style={{ color: "var(--fewer-text-subtle)" }}
        >
          {childCount} {childCount === 1 ? "item" : "items"}
        </span>
      )}
      <ChevronRight
        className={`h-3 w-3 shrink-0 opacity-60 ${isFolder ? "" : "ml-auto"}`}
        style={{ color: "var(--fewer-text-subtle)" }}
        aria-hidden="true"
      />
    </div>
  );
}

function FolderCard({
  node,
  nodes,
  path,
  counts,
  state,
  onActivate,
}: {
  node: PreviewNode;
  nodes: PreviewNode[];
  path: string;
  counts: Record<string, number>;
  state: NodeState;
  onActivate?: (via: "hover" | "click") => void;
}) {
  const kids = previewChildren(node.id, nodes);
  const box = nodeBox(node);
  return (
    <div
      data-mk-node={node.id}
      onPointerEnter={() => onActivate?.("hover")}
      onClick={() => onActivate?.("click")}
      className={`gm-node-hover absolute flex flex-col overflow-hidden rounded-2xl border backdrop-blur-xl shadow-node-folder ${NODE_STATE_CLASS[state]} ${node.parent ? "" : "mk-node-root"}`}
      style={{
        left: box.x,
        top: box.y,
        width: box.w,
        height: box.h,
        ...cardVars("folder"),
      }}
    >
      <div
        className="flex items-center gap-2 border-b px-3 py-2"
        style={{ borderColor: "var(--fewer-folder-border)", background: "var(--fewer-folder-bg)" }}
      >
        <div
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
          style={{ background: "var(--fewer-folder-bg)", color: "var(--fewer-folder-icon)" }}
        >
          <Folder className="h-4 w-4" aria-hidden="true" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <span
            className="truncate text-sm font-semibold"
            style={{ color: "var(--fewer-folder-text)" }}
            title={path}
          >
            {node.label}
          </span>
          <span
            className="truncate text-2xs"
            style={{ color: "var(--fewer-folder-subtle-text)" }}
            title={path}
          >
            {path}
          </span>
        </div>
        <ChevronRight
          className="h-4 w-4 shrink-0 rotate-90"
          style={{ color: "var(--fewer-folder-subtle-text)" }}
          aria-hidden="true"
        />
      </div>

      <div className="min-h-0 flex-1 overflow-hidden p-1.5">
        {kids.length === 0 ? (
          <div
            className="px-2 py-3 text-center text-xs"
            style={{ color: "var(--fewer-text-subtle)" }}
          >
            Empty folder
          </div>
        ) : (
          kids.map((kid) => (
            <ChildRow key={kid.id} child={kid} childCount={counts[kid.id] ?? 0} />
          ))
        )}
      </div>

      <div
        className="flex items-center justify-between border-t px-3 py-1.5 text-2xs"
        style={{
          borderColor: "var(--fewer-folder-border)",
          background: "var(--fewer-folder-bg)",
          color: "var(--fewer-folder-subtle-text)",
        }}
      >
        <span className="shrink-0">
          {kids.length} {kids.length === 1 ? "item" : "items"}
        </span>
      </div>
      <HandleDots />
    </div>
  );
}

function FileCard({
  node,
  path,
  state,
  onActivate,
}: {
  node: PreviewNode;
  path: string;
  state: NodeState;
  onActivate?: (via: "hover" | "click") => void;
}) {
  const box = nodeBox(node);
  return (
    <div
      data-mk-node={node.id}
      onPointerEnter={() => onActivate?.("hover")}
      onClick={() => onActivate?.("click")}
      className={`gm-node-hover absolute flex items-center gap-2.5 rounded-xl border backdrop-blur-xl shadow-node-file ${NODE_STATE_CLASS[state]}`}
      style={{
        left: box.x,
        top: box.y,
        width: box.w,
        height: box.h,
        ...cardVars("file"),
      }}
    >
      <div
        className="ml-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
        style={{ color: "var(--fewer-file-icon)" }}
      >
        <FileText className="h-4 w-4" aria-hidden="true" />
      </div>
      <span
        className="min-w-0 flex-1 truncate pr-3 text-sm font-semibold"
        style={{ color: "var(--fewer-file-text)" }}
        title={path}
      >
        {node.label}
      </span>
      <HandleDots />
    </div>
  );
}

export function PreviewGraph({
  shyness = 1,
  accent,
  className,
  activeId,
  dimOthers = false,
  onActivateNode,
}: {
  /** The Crown Shyness dial the callout holds; 1 is the default layout. */
  shyness?: number;
  accent?: string;
  className?: string;
  /**
   * The feature the callout is telling: that card wears the active ring at
   * all times - even before the reader engages - so the inspector and the
   * canvas never disagree about what is on screen. One id, one card.
   */
  activeId?: string | null;
  /** Dim everything that is not `activeId`. Off = plain, whole demo graph. */
  dimOthers?: boolean;
  onActivateNode?: (nodeId: string, via: "hover" | "click") => void;
}) {
  const { nodes, canvas } = useMemo(() => previewLayout(shyness), [shyness]);
  const { ref, zoom } = useFitZoom(canvas.w, canvas.h);

  const style: CSSProperties & Record<string, string> = {};
  if (accent) style["--mk-accent"] = accent;

  const paths = previewPaths(nodes);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const counts: Record<string, number> = {};
  for (const node of nodes) if (node.parent) counts[node.parent] = (counts[node.parent] ?? 0) + 1;

  // The structure that keeps the reader oriented never dims (T-154): the root
  // and the active card's own parent folder stay fully saturated, so the path
  // from the top of the tree to the highlighted feature is always legible.
  // Folder cards are structure - they activate nothing - so their saturation
  // cannot steal the focus the ring marks.
  const activeParent = activeId ? byId.get(activeId)?.parent ?? null : null;
  const keptNodes = new Set(
    nodes.filter((n) => n.kind === "folder" && (!n.parent || n.id === activeParent)).map((n) => n.id),
  );
  const stateOf = (node: PreviewNode): NodeState =>
    node.id === activeId ? "active" : dimOthers && !keptNodes.has(node.id) ? "dim" : "idle";
  const activeNode = activeId ? byId.get(activeId) : undefined;
  // The connections the ringed card keeps lit (T-160): only the chain from it
  // up to the root, never every edge a kept folder happens to own - touching
  // the kept structure used to leave all six of that folder's connections
  // bright at once.
  const litIds = previewPathIds(activeId, nodes);
  const activeBox = activeNode ? nodeBox(activeNode) : undefined;

  return (
    <div
      ref={ref}
      className={`overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${className ?? ""}`}
      tabIndex={0}
      role="region"
      aria-label="Feature index"
    >
      {/* The canvas box clips the decorative accent glow (340px, deliberately
          wider than its card): unclipped it made every zoom below 1:1 scroll a
          few pixels sideways inside a wrapper that hides its scrollbar
          (T-382). */}
      <div
        data-mk-canvas
        className="relative mx-auto overflow-hidden"
        style={{
          ...style,
          width: canvas.w * zoom,
          height: canvas.h * zoom,
        }}
      >
        {/* Cards and edges live in the product's pixel space and are scaled by
            CSS zoom, exactly as the canvas scales on zoom out. */}
        <div
          className="absolute left-0 top-0"
          style={{
            width: canvas.w,
            height: canvas.h,
            zoom,
          }}
        >
        {/* Ambient glow behind the active card (T-158): the accent that picks
            the ring also lights the air around it. Decorative and pointer
            transparent, and it lives in design space so it moves with the
            card and scales with the canvas zoom. */}
        {activeBox && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute rounded-full"
            style={{
              left: activeBox.x + activeBox.w / 2 - 170,
              top: activeBox.y + activeBox.h / 2 - 170,
              width: 340,
              height: 340,
              background:
                "radial-gradient(closest-side, color-mix(in srgb, var(--mk-accent, var(--fewer-folder-icon)) 16%, transparent), transparent)",
              filter: "blur(48px)",
            }}
          />
        )}

          <svg
            viewBox={`0 0 ${canvas.w} ${canvas.h}`}
            className="absolute inset-0 h-full w-full"
            aria-hidden="true"
          >
            {previewEdgePaths(nodes).map((edge) => {
              // An edge stays lit only when BOTH of its ends sit on the lit
              // chain (root -> active parent -> ringed card), so the path from
              // the top of the tree to the active card reads as one line and
              // nothing else does (T-160).
              const quiet = dimOthers && !(litIds.has(edge.from) && litIds.has(edge.to));
              return (
                <path
                  key={`${edge.from}-${edge.to}`}
                  className={`mk-edge-flow${quiet ? " mk-node-dim" : ""}`}
                  d={edge.d}
                  fill="none"
                  strokeWidth={2}
                  strokeLinecap="round"
                  style={{ stroke: "var(--mk-accent, var(--fewer-edge))" }}
                />
              );
            })}
          </svg>

          {nodes.map((node) =>
            node.kind === "folder" ? (
              <FolderCard
                key={node.id}
                node={node}
                nodes={nodes}
                path={paths[node.id] ?? node.label}
                counts={counts}
                state={stateOf(node)}
                onActivate={(via) => onActivateNode?.(node.id, via)}
              />
            ) : (
              <FileCard
                key={node.id}
                node={node}
                path={paths[node.id] ?? node.label}
                state={stateOf(node)}
                onActivate={(via) => onActivateNode?.(node.id, via)}
              />
            ),
          )}
        </div>
      </div>
    </div>
  );
}
