"use client";

import type { FewerNode, FewerEdge, LayoutDirection, Tag } from "./types";
import type { ViewSettings } from "./viewState";
import { computeDisplayDepthHiddenIds, computeLargeFolderHiddenIds, orderFromStore } from "./importMerge";
import type { SortKey } from "./sorting";
import type { GraphState } from "@/store/graphStore";
import { navigate } from "./navigation";
import { LOCAL_FS_FEATURES } from "./features";
import { selectionBounds, viewportForBounds } from "./fitBounds";
import { collapsedGroupMembers, type Group } from "./groups";
import { getPrimary, type PanelNode } from "./panelTree";

/** The store's own default when a reader is built from a partial state. */
const DEFAULT_AUTO_HIDE_THRESHOLD = 10;

// ─── Event-name constants ─────────────────────────────────────────
export const FEWER_ADD_NODE = "fewer-add-node";
export const FEWER_ADD_NODE_STANDALONE = "fewer-add-node-standalone";
export const FEWER_ADD_NODE_PARENT = "fewer-add-node-parent";
export const FEWER_IMPORT_FOLDER = "fewer-import-folder";
export const FEWER_SAVE_GRAPH = "fewer-save-graph";
export const FEWER_SAVE_GRAPH_AS = "fewer-save-graph-as";

// ─── Pure helpers ─────────────────────────────────────────────────

export function pluralizeCount(n: number, noun: string, plural?: string): string {
  return `${n} ${n === 1 ? noun : (plural ?? noun + "s")}`;
}

export function countDescendants(nodeIds: string[], edges: FewerEdge[]): number {
  const seen = new Set(nodeIds);
  const queue = [...nodeIds];
  let count = 0;
  while (queue.length) {
    const id = queue.shift()!;
    for (const e of edges) {
      if (e.source === id && !seen.has(e.target)) { seen.add(e.target); queue.push(e.target); count++; }
    }
  }
  return count;
}

export function computeAltKey(e: KeyboardEvent, isMac: boolean): string | null {
  if (!e.altKey) return null;
  if (!isMac) return e.key.toLowerCase();
  const c = e.code;
  if (c.startsWith("Key")) return c.slice(3).toLowerCase();
  return e.key.toLowerCase();
}

export interface KeyContext {
  mod: boolean; altKey: string | null; alt: boolean; shift: boolean; inEditable: boolean; isMac: boolean;
}

export function buildKeyContext(e: KeyboardEvent): KeyContext {
  const target = e.target as HTMLElement | null;
  const inEditable = target != null && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
  const isMac = /Mac|iPod|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");
  return { mod: e.ctrlKey || e.metaKey, altKey: computeAltKey(e, isMac), alt: e.altKey, shift: e.shiftKey, inEditable, isMac };
}

// ─── Context type ─────────────────────────────────────────────────

interface ClipboardData { mode: "copy" | "cut"; nodeIds: string[]; }

export interface StoreReader {
  direction: LayoutDirection;
  selectedNodeIds: string[];
  nodes: FewerNode[];
  edges: FewerEdge[];
  dataSource: string | null;
  clipboard: ClipboardData | null;
  focusedNodeId: string | null;
  hiddenIds: string[];
  mousePosition: { x: number; y: number } | null;
  localRootPath: string | null;
  activeLeafId: string | null;
  /** The panel tree, so the reveal rules can fall back to the primary pane when
   *  no leaf was clicked yet (the pane `useActiveLeaf` resolves, and the one a
   *  restored per-view filter lives on). */
  panelTree?: unknown;
  /** Per-view settings by leaf id. Named for the STORE field it projects, the
   *  rules read raw state in production, so a name that only existed in this
   *  adapter (`showFilesByLeaf`, a v1 leftover) threw a TypeError on Shift+H
   *  instead of failing to compile. */
  viewSettings: Record<string, ViewSettings>;
  /** Hide *filters* (as opposed to hides) that the Shift+H action re-applies
   *  after it clears the manual hides, see `shiftHOutcome`. */
  autoHideThreshold: number;
  maxDisplayDepth: number;
  revealedRootIds: string[];
  /** Sort order the auto-hide cap follows (so the toast counts what re-hides). */
  sortKey: SortKey;
  tags: Tag[];
  tier: string;
  /** Canvas groups + the group selection (T-143): Alt+F zooms to groups too. */
  groups: Group[];
  selectedGroupIds: string[];
}

/**
 * Ids the active leaf's own hide layers are hiding. Bulk "Hide Files" counts the
 * files it hides: all of them except the eye-revealed ones, which is what
 * `computeEffectiveHidden` does.
 */
function leafHiddenIds(vs: ViewSettings, allFileIds: string[]): Set<string> {
  const h = vs.hideLayers;
  const ids = new Set<string>();
  if (!h) return ids;
  for (const id of h.individual) ids.add(id);
  for (const list of Object.values(h.subtrees)) for (const id of list) ids.add(id);
  if (h.filesBulkActive) {
    const exempt = new Set(h.filesBulkExempt);
    for (const id of allFileIds) if (!exempt.has(id)) ids.add(id);
  }
  return ids;
}

/**
 * What Shift+H actually achieves, so the toast can say it.
 *
 * The action clears the manual hides (global `hiddenIds`, then the active leaf's
 * layers) and then calls `setShowFiles(true)`, which RE-APPLIES the large-folder
 * auto-hide and the display-depth limit. So the honest split is:
 *
 *   hiddenNow: everything hidden before the press, as a UNION: a card hidden
 *                 both globally and by the leaf layer counts once (the old
 *                 count added the two sets together)
 *   staysHidden: of those, the ones the auto-hide / depth filters put straight
 *                 back, so the press does not reveal them
 *   restored: the rest, i.e. the only number the toast may claim
 *
 * The auto-hide is asked with the `revealedRootIds` it will actually see:
 * `showAll` empties that exemption set, so when it runs the filter re-applies
 * with no exemptions at all.
 */
/**
 * The pane the reveal rules act on: the active leaf, else the primary pane (the
 * same fallback `useActiveLeaf` uses), so a Shift+H with no click yet still sees
 * the pane's own hide layers and filters.
 */
function revealTargetLeaf(st: { activeLeafId?: string | null; panelTree?: unknown }): string | null {
  if (st.activeLeafId) return st.activeLeafId;
  const tree = st.panelTree as PanelNode | undefined;
  return tree ? getPrimary(tree)?.area.id ?? null : null;
}

export function shiftHOutcome(
  st: Pick<StoreReader, "hiddenIds" | "nodes" | "edges" | "activeLeafId" | "viewSettings"
    | "autoHideThreshold" | "maxDisplayDepth" | "revealedRootIds" | "groups" | "sortKey" | "tags"
    | "panelTree">,
): { restored: number; stillHidden: number } {
  const fileIds = st.nodes.filter((n) => n.data.type === "file").map((n) => n.id);
  const hiddenNow = new Set<string>(st.hiddenIds);
  let collapsedHere = 0;
  const targetLeaf = revealTargetLeaf(st);
  if (targetLeaf) {
    const leafVs = st.viewSettings[targetLeaf];
    if (leafVs) {
      for (const id of leafHiddenIds(leafVs, fileIds)) hiddenNow.add(id);
      // Per-view collapsed groups (T-164) hide their members the same way, and
      // Reveal All opens those pills too (T-167), so they count as restored.
      const collapsed = leafVs.collapsedGroupIds ?? [];
      for (const id of collapsedGroupMembers(st.groups, collapsed)) hiddenNow.add(id);
      collapsedHere = collapsed.length;
    }
  }

  // `showAll` runs when something was hidden globally OR only by this view's
  // collapsed groups, and it clears the revealed-root exemptions the auto-hide
  // skips.
  const exemptions = new Set(st.hiddenIds.length > 0 || collapsedHere > 0 ? [] : st.revealedRootIds);
  const reHidden = new Set<string>([
    ...computeLargeFolderHiddenIds(st.nodes, st.edges, st.autoHideThreshold, exemptions, orderFromStore(st)),
    ...computeDisplayDepthHiddenIds(st.nodes, st.maxDisplayDepth),
  ]);

  let stillHidden = 0;
  for (const id of hiddenNow) if (reHidden.has(id)) stillHidden++;
  return { restored: hiddenNow.size - stillHidden, stillHidden };
}

/**
 * The store-state fields the shortcut rules read off `ctx.getState()`, in one
 * list so a test can check every one of them against the REAL store shape.
 *
 * Production builds that state by handing the rules the raw store
 * (`getState: () => getStore()`), so a rule may only read a field the store
 * actually has. The Shift+H branch once read `showFilesByLeaf`, a name that
 * existed only in the test adapter, and threw at runtime instead of failing to
 * compile: the unit suite was green because the adapter aliased it.
 */
export function readShortcutStateFields(): (keyof StoreReader)[] {
  return [
    "direction",
    "selectedNodeIds",
    "nodes",
    "edges",
    "dataSource",
    "clipboard",
    "focusedNodeId",
    "hiddenIds",
    "mousePosition",
    "localRootPath",
    "activeLeafId",
    "panelTree",
    "viewSettings",
    "autoHideThreshold",
    "maxDisplayDepth",
    "revealedRootIds",
    "sortKey",
    "tags",
    "tier",
    "groups",
    "selectedGroupIds",
  ];
}

/**
 * Strip a graph-store state down to the slice keyboard rules read.  Accepts
 * the full store state (structural superset) and returns the typed reader.
 */
export function toStoreReader(s: Record<string, any>): StoreReader {
  return {
    direction: s.direction,
    selectedNodeIds: s.selectedNodeIds ?? [],
    nodes: s.nodes ?? [],
    edges: s.edges ?? [],
    dataSource: s.dataSource ?? null,
    clipboard: s.clipboard ?? null,
    focusedNodeId: s.focusedNodeId ?? null,
    hiddenIds: s.hiddenIds ?? [],
    mousePosition: s.mousePosition ?? null,
    localRootPath: s.localRootPath ?? null,
    activeLeafId: s.activeLeafId ?? null,
    panelTree: s.panelTree,
    viewSettings: s.viewSettings ?? {},
    autoHideThreshold: s.autoHideThreshold ?? DEFAULT_AUTO_HIDE_THRESHOLD,
    maxDisplayDepth: s.maxDisplayDepth ?? 0,
    revealedRootIds: s.revealedRootIds ?? [],
    sortKey: s.sortKey ?? "name",
    tags: s.tags ?? [],
    tier: s.tier ?? "guest",
    groups: s.groups ?? [],
    selectedGroupIds: s.selectedGroupIds ?? [],
  };
}

export interface ShortcutCtx {
  getState(): GraphState;
  isAnyDialogOpen: (state: GraphState) => boolean;
  undo(): void; redo(): void; setSearchOpen(v: boolean): void; setDirection(d: LayoutDirection): void;
  setSelectedNodeIds(ids: string[]): void; deleteNodes(ids: string[]): void;
  setRenamingId(id: string | null, source?: "canvas" | "folder"): void;
  setClipboard(mode: "copy" | "cut", ids: string[]): void;
    clearClipboard(): void; setFocusedNodeId(id: string | null): void;
  hideNodes(ids: string[]): void; showAll(): void; setShowFiles(v: boolean): void;
  hideNodesForLeaf(leafId: string, ids: string[]): void;
  revealAllForLeaf(leafId: string): void;
  setExportOpen(v: boolean): void; setShortcutsOpen(v: boolean): void; reset(): void;
  setClearCanvasConfirmOpen(v: boolean): void;
  /** Ctrl/Cmd+K: the fuzzy launcher over the app's own actions (T-292). */
  setCommandPaletteOpen(v: boolean): void;
  pasteFromClipboard(parentId?: string | null): void; moveNode(id: string): void;
  connectNodes(connection: { source: string; target: string }): { ok: boolean; reason?: string };
  removeEdgesFromHandle(nodeId: string, handleType: "source" | "target"): void;
  /** Detach the top-most selected roots from their parents; returns the detached count (0 = no-op). */
  unparentNodes(ids: string[]): number;
  deleteEdges(ids: string[]): void; duplicateNodeUnderParent(id: string): void;
  setAuthOpen(v: boolean): void;
  /** Organize the view the user is looking at (Alt+R). `leafId` is that view, if any. */
  organize(leafId?: string | null): void;
  reactFlow: {
    setNodes(fn: (prev: readonly any[]) => any[]): void;
    fitView(opts?: { nodes?: { id: string }[]; duration?: number; padding?: number }): void;
    setCenter(x: number, y: number, opts?: { zoom?: number; duration?: number }): void;
    getZoom(): number; zoomIn(opts?: { duration?: number }): void;
    zoomOut(opts?: { duration?: number }): void;
    setViewport(v: { x: number; y: number; zoom: number }, opts?: { duration?: number }): void;
    getEdges(): { id: string; selected?: boolean }[];
  };
  /** Pane size of the canvas these shortcuts drive, `null` before mount.
   *  Needed to center a bounds-based fit (T-143); only the toolbar path got
   *  it for free, since it lives inside the canvas. */
  canvasSize(): { width: number; height: number } | null;
  toast(opts: { title: string; description?: string; variant?: "destructive" }): void;
  localFs: typeof LOCAL_FS_FEATURES;
  openNodeFile(node: FewerNode, dataSource: string): Promise<boolean>;
  openFolderInExplorer(path: string): Promise<boolean>;
}

export interface ShortcutRule {
  test(e: KeyboardEvent, ctx: ShortcutCtx, kc: KeyContext): boolean;
  handle(e: KeyboardEvent, ctx: ShortcutCtx, kc: KeyContext): void;
}

// ─── Rule builder ─────────────────────────────────────────────────

export function buildKeyboardRules(): ShortcutRule[] {
  return [
    // Ctrl/Cmd+Z (undo / Shift) redo
    { test(_e,_ctx,kc) { return kc.mod && !kc.alt && _e.key.toLowerCase() === "z"; },
      handle(e,ctx,kc) { e.preventDefault(); if (kc.shift) ctx.redo(); else ctx.undo(); } },
    // Ctrl/Cmd+Y: redo
    { test(_e,_ctx,kc) { return kc.mod && !kc.alt && _e.key.toLowerCase() === "y"; },
      handle(e,ctx,_kc) { e.preventDefault(); ctx.redo(); } },
    // Ctrl/Cmd+F: open search
    { test(_e,_ctx,kc) { return kc.mod && !kc.alt && _e.key.toLowerCase() === "f"; },
      handle(e,ctx,_kc) { e.preventDefault(); ctx.setSearchOpen(true); } },
    // Ctrl/Cmd+L: cycle layout
    { test(_e,_ctx,kc) { return kc.mod && !kc.alt && _e.key.toLowerCase() === "l"; },
      handle(e,ctx,_kc) { e.preventDefault();
        const o: ("TB"|"LR"|"BT"|"RL")[] = ["TB","LR","BT","RL"];
        ctx.setDirection(o[(o.indexOf(ctx.getState().direction)+1)%o.length]); } },
    // Alt+Shift+N: clear canvas (opens confirm dialog; cannot be undone)
    { test(_e,_ctx,kc) { return kc.alt && kc.shift && kc.altKey === "n"; },
      handle(e,ctx,_kc) { e.preventDefault(); if (ctx.getState().nodes.length>0) { ctx.setClearCanvasConfirmOpen(true); } } },
    // Alt+N: open Add Node dialog
    { test(_e,_ctx,kc) { return kc.alt && !kc.shift && kc.altKey === "n"; },
      handle(e,ctx,_kc) { e.preventDefault();
        const st=ctx.getState();
        window.dispatchEvent(new CustomEvent(
          st.selectedNodeIds.length===1 && st.nodes.some((n)=>n.id===st.selectedNodeIds[0]&&n.data.type==="folder")
          ? FEWER_ADD_NODE : FEWER_ADD_NODE_STANDALONE)); } },
    // Alt+R: organize
    { test(_e,_ctx,kc) { return kc.alt && !kc.shift && kc.altKey === "r"; },
            handle(e,ctx,_kc) { e.preventDefault(); const st=ctx.getState(); const before=st.nodes.length; st.organize(st.activeLeafId); if(before>0)ctx.toast({ title:"Graph organized" }); } },
    // Alt+F: zoom to selection: the selected cards, the selected groups
    // (frame box, or the pill box when collapsed), or both (T-143). Group
    // selection is mutually exclusive with card selection, so keying off
    // cards alone used to fit the WHOLE graph whenever a group was selected.
    // Bounds are set directly. React Flow's fitView({nodes}) only sees
    // measured nodes, and a collapsed group's members are hidden.
    { test(_e,_ctx,kc) { return kc.alt && !kc.shift && kc.altKey === "f" && !kc.inEditable; },
      handle(e,ctx,_kc) { e.preventDefault();
        const st = ctx.getState();
        const bounds = selectionBounds({
          nodes: st.nodes,
          groups: st.groups,
          selectedNodeIds: st.selectedNodeIds,
          selectedGroupIds: st.selectedGroupIds,
          activeLeafId: st.activeLeafId,
          viewSettings: st.viewSettings,
          direction: st.direction,
          // The active leaf's collapsed pills are layout slots (T-179), the
          // canvas publishes them, and the painted pill is what gets centered.
          pillRects: st.pillRectsByLeaf?.[st.activeLeafId ?? ""],
        });
        const size = bounds ? ctx.canvasSize() : null;
        if (bounds && size) {
          ctx.reactFlow.setViewport(viewportForBounds(bounds, size), { duration: 600 });
          return;
        }
        ctx.reactFlow.fitView({ duration: 600, padding: 0.2 }); } },
    // Alt+I: open import
    { test(_e,_ctx,kc) { return kc.alt && !kc.shift && kc.altKey === "i" && !kc.inEditable; },
      handle(e,_ctx,_kc) { e.preventDefault(); window.dispatchEvent(new CustomEvent(FEWER_IMPORT_FOLDER)); } },
    // Alt+O: open in explorer
    { test(_e,ctx,kc) { return kc.alt && !kc.shift && kc.altKey === "o" && !kc.inEditable && ctx.localFs.openInOs; },
      handle(e,ctx,_kc) { e.preventDefault();
        const st=ctx.getState();
        if (st.selectedNodeIds.length===1) {
          const node=st.nodes.find((n)=>n.id===st.selectedNodeIds[0]);
          if (node?.data.type==="folder"&&(st.dataSource==="directory"||st.localRootPath))
            ctx.openFolderInExplorer(node.data.path).then((ok)=>{ctx.toast({title:ok?"Opening folder":"Folder not found",description:node.data.label,...(ok?{}:{variant:"destructive"})});}); } } },
    // Alt+Shift+S: save the canvas as a copy (new saved directory)
    { test(_e,_ctx,kc) { return kc.alt&&kc.shift&&kc.altKey==="s"&&!kc.inEditable; },
      handle(e,ctx,_kc) { e.preventDefault(); if(ctx.getState().tier==="guest"){ctx.setAuthOpen(true);return;} window.dispatchEvent(new CustomEvent(FEWER_SAVE_GRAPH_AS)); } },
    // Alt+S: save graph (in place when a saved directory is current)
    { test(_e,_ctx,kc) { return kc.alt&&!kc.shift&&kc.altKey==="s"&&!kc.inEditable; },
      handle(e,ctx,_kc) { e.preventDefault(); if(ctx.getState().tier==="guest"){ctx.setAuthOpen(true);return;} window.dispatchEvent(new CustomEvent(FEWER_SAVE_GRAPH)); } },
    // Alt+P: parent nodes
    { test(_e,_ctx,kc) { return kc.alt&&!kc.shift&&kc.altKey==="p"&&!kc.inEditable; },
      handle(e,ctx,_kc) { e.preventDefault(); const ids=ctx.getState().selectedNodeIds;
        if(ids.length>=2){const last=ctx.getState().nodes.find((n)=>n.id===ids[ids.length-1]);if(last?.data.type==="folder"){
          let ok=0,fail=0;for(const c of ids.slice(0,-1)){if(ctx.connectNodes({source:ids[ids.length-1],target:c}).ok)ok++;else fail++;}
                    if(ok>0)ctx.toast({title:"Cards parented",description:`${ok} card${ok!==1?"s":""} parented${fail?`, ${fail} skipped`:""}`});}}}},
    // Alt+Shift+P: unparent (top-most selection roots only, one history entry)
    { test(_e,_ctx,kc) { return kc.alt&&kc.shift&&kc.altKey==="p"&&!kc.inEditable; },
      handle(e,ctx,_kc) { e.preventDefault();const ids=ctx.getState().selectedNodeIds;
        if(ids.length>0){const detached=ctx.unparentNodes(ids);if(detached>0)ctx.toast({title:"Unparented",description:`${detached} card${detached!==1?"s":""} unparented`});}}},
    // Ctrl/Cmd+K: command palette (T-292)
    { test(_e,_ctx,kc) { return kc.mod&&!kc.alt&&_e.key.toLowerCase()==="k"; },
      handle(e,ctx,_kc) { e.preventDefault(); ctx.setCommandPaletteOpen(true); } },
    // Ctrl/Cmd+E: open export
    { test(_e,_ctx,kc) { return kc.mod&&!kc.alt&&_e.key.toLowerCase()==="e"; },
      handle(e,ctx,_kc) { e.preventDefault(); ctx.setExportOpen(true); } },
    // Ctrl/Cmd+I: shortcuts dialog
    { test(_e,_ctx,kc) { return kc.mod&&!kc.alt&&_e.key.toLowerCase()==="i"; },
      handle(e,ctx,_kc) { e.preventDefault(); ctx.setShortcutsOpen(true); } },
    // Ctrl/Cmd+A: select all
    { test(_e,_ctx,kc) { return kc.mod&&!kc.alt&&_e.key.toLowerCase()==="a"&&!kc.inEditable; },
      handle(e,ctx,_kc) { e.preventDefault();const st=ctx.getState();
        const ids = st.nodes.filter((n)=>!st.hiddenIds.includes(n.id)).map((n)=>n.id);ctx.setSelectedNodeIds(ids);ctx.reactFlow.setNodes((prev)=>prev.map((n)=>({...n,selected:ids.includes(n.id)})));}},
    // Ctrl/Cmd+C: copy
    { test(_e,ctx,kc) { return kc.mod&&!kc.alt&&_e.key.toLowerCase()==="c"&&!kc.inEditable&&ctx.getState().selectedNodeIds.length>0; },
      handle(e,ctx,_kc) { e.preventDefault();const ids=ctx.getState().selectedNodeIds;
        ctx.setClipboard("copy",ids);ctx.toast({title:"Copied",description:`${pluralizeCount(ids.length,"item")} copied`});}},
    // Ctrl/Cmd+X: cut
    { test(_e,ctx,kc) { return kc.mod&&!kc.alt&&_e.key.toLowerCase()==="x"&&!kc.inEditable&&ctx.getState().selectedNodeIds.length>0; },
      handle(e,ctx,_kc) { e.preventDefault();const ids=ctx.getState().selectedNodeIds;
        ctx.setClipboard("cut",ids);for(const id of ids)ctx.moveNode(id);
        ctx.toast({title:"Cut",description:`${pluralizeCount(ids.length,"item")} cut: paste to place`});}},
// Ctrl/Cmd+V: paste
    { test(_e,_ctx,kc) { return kc.mod&&!kc.alt&&_e.key.toLowerCase()==="v"&&!kc.inEditable; },
            handle(e,ctx,_kc) {const st=ctx.getState();const cb=st.clipboard;if(cb&&cb.nodeIds.length>0){const valid=cb.nodeIds.filter((id)=>st.nodes.some((n)=>n.id===id)).length;if(valid===0)return;e.preventDefault();
        const sf=st.selectedNodeIds.length===1?st.nodes.find((n)=>n.id===st.selectedNodeIds[0]&&n.data.type==="folder")?.id:undefined;
        ctx.pasteFromClipboard(sf);ctx.toast({title:"Pasted",description:`${pluralizeCount(valid,"item")} pasted${sf?" into folder":" as standalone"}`});
        if(cb.mode==="cut")ctx.clearClipboard();}}},
    // Ctrl/Cmd+D: duplicate
        { test(_e,ctx,kc) { return kc.mod&&!kc.alt&&_e.key.toLowerCase()==="d"&&!kc.inEditable&&ctx.getState().selectedNodeIds.length>0; },
      handle(e,ctx,_kc) {e.preventDefault();const ids=ctx.getState().selectedNodeIds;const valid=ids.filter((id)=>ctx.getState().nodes.some((n)=>n.id===id));
        for(const id of ids)ctx.duplicateNodeUnderParent(id);
                if(valid.length>0)ctx.toast({title:"Duplicated",description:`${pluralizeCount(valid.length,"item")} duplicated under same parent`});}},

    // ── In-editable guard (no-op) ──
    {
      test(_e, _ctx, kc) { return kc.inEditable; },
      handle(_e, _ctx, _kc) { /* no-op */ },
    },

    // H (hide / Shift+H) show all
    {
      test(_e, _ctx, kc) { return _e.key.toLowerCase() === "h" && !kc.mod; },
      handle(e, ctx, kc) {
        e.preventDefault();
        const st = ctx.getState();
        if (kc.shift) {
          // Leaf-aware reveal: clear the active leaf's hide layers, then any global
          // ones. The store field is `viewSettings`, reading `showFilesByLeaf`
          // here (a name only the test adapter defines) threw a TypeError on every
          // Shift+H, since any canvas selection sets activeLeafId. With no click
          // yet the primary pane is the one the user is looking at.
          const targetLeaf = revealTargetLeaf(st);
          const leafVs = targetLeaf ? st.viewSettings[targetLeaf] : undefined;
          if (targetLeaf && leafVs?.hideLayers) ctx.revealAllForLeaf(targetLeaf);

          // The count has to be what the press actually achieves: it ends with
          // setShowFiles(true), which re-applies the large-folder auto-hide and the
          // display-depth limit, so those cards go straight back into hiding and
          // must not be reported as restored.
          const { restored, stillHidden } = shiftHOutcome({
            hiddenIds: st.hiddenIds,
            nodes: st.nodes,
            edges: st.edges,
            activeLeafId: st.activeLeafId,
            viewSettings: st.viewSettings,
            autoHideThreshold: st.autoHideThreshold,
            maxDisplayDepth: st.maxDisplayDepth,
            revealedRootIds: st.revealedRootIds,
            groups: st.groups,
            sortKey: st.sortKey,
            tags: st.tags,
            panelTree: st.panelTree,
          });
          // Also run when the only thing hiding cards is this view's collapsed
          // group (T-164): nothing sits in hiddenIds, but Reveal All still has
          // to open the pills (T-167).
          const leafCollapsed = targetLeaf
            ? (st.viewSettings[targetLeaf]?.collapsedGroupIds?.length ?? 0)
            : 0;
          // A pane's own category/tag/depth filter hides cards through its
          // resolved layers, not through hiddenIds, so it has to arm the
          // shortcut too (T-355): otherwise Shift+H is dead in exactly the pane
          // the filter was set in (including a restored one, before any click).
          const leafFilters = targetLeaf ? st.viewSettings[targetLeaf] : undefined;
          const leafHasFilters =
            (leafFilters?.categoryFilter?.length ?? 0) > 0 ||
            (leafFilters?.tagFilter?.length ?? 0) > 0 ||
            (leafFilters?.maxDisplayDepth ?? 0) > 0;
          if (st.hiddenIds.length > 0 || leafCollapsed > 0 || leafHasFilters) ctx.showAll();
          if (restored > 0) {
            ctx.toast({
              title: "Unhid all cards",
              description: stillHidden > 0
                ? `${pluralizeCount(restored, "card")} restored · ${pluralizeCount(stillHidden, "card")} kept hidden by the auto-hide filter`
                : `${pluralizeCount(restored, "card")} restored`,
            });
          } else if (stillHidden > 0) {
            ctx.toast({
              title: "Nothing to unhide",
              description: `${pluralizeCount(stillHidden, "card")} stayed hidden: the auto-hide filter still applies`,
            });
          }
          ctx.setShowFiles(true);
        } else {
          const ids = st.selectedNodeIds;
          if (ids.length > 0) {
            const sub = countDescendants(ids, st.edges);
            // Leaf-aware hide: route selection into the active leaf's hide layer.
            if (st.activeLeafId) ctx.hideNodesForLeaf(st.activeLeafId, ids);
            else ctx.hideNodes(ids);
            ctx.toast({ title: "Cards hidden", description: `${pluralizeCount(ids.length, "card")} hidden${sub > 0 ? ` (${pluralizeCount(sub, "subcard")})` : ""}: press Shift+H to restore` });
          }
        }
      },
    },

    // F2: rename
    {
      test(_e, _ctx, kc) { return _e.key === "F2" && !kc.mod; },
      handle(e, ctx, _kc) {
        const ids = ctx.getState().selectedNodeIds;
        if (ids.length === 1) { e.preventDefault(); ctx.setRenamingId(ids[0], "canvas"); }
      },
    },

    // Enter: open file
    {
      test(_e, _ctx, kc) { return _e.key === "Enter" && !kc.mod; },
      handle(e, ctx, _kc) {
        const st = ctx.getState();
        if (st.selectedNodeIds.length === 1 && ctx.localFs.openFileInOs) {
          e.preventDefault();
          const node = st.nodes.find((n) => n.id === st.selectedNodeIds[0]);
          if (node?.data.type === "file") {
            ctx.openNodeFile(node, st.dataSource ?? "").then((ok) => {
              ctx.toast({ title: ok ? "Opening file" : "Cannot open file", description: node.data.label, ...(ok ? {} : { variant: "destructive" }) });
            });
          }
        }
      },
    },

    // Arrow key navigation
    {
      test(_e, _ctx, kc) { return _e.key.startsWith("Arrow") && !kc.mod && !kc.alt; },
      handle(e, ctx, kc) {
        e.preventDefault();
        const st = ctx.getState();
        const cur = st.focusedNodeId ?? st.selectedNodeIds[st.selectedNodeIds.length - 1];
        if (!cur) { if (st.nodes.length > 0) { ctx.setFocusedNodeId(st.nodes[0].id); ctx.setSelectedNodeIds([st.nodes[0].id]); } return; }
        const dir = e.key === "ArrowUp" ? "up" : e.key === "ArrowDown" ? "down" : e.key === "ArrowLeft" ? "left" : "right";
        const next = navigate(cur, dir as any, st.nodes, st.edges, new Set(st.hiddenIds));
        if (next) {
          ctx.setFocusedNodeId(next);
          if (kc.shift) { ctx.setSelectedNodeIds(st.selectedNodeIds.includes(next) ? st.selectedNodeIds : [...st.selectedNodeIds, next]); }
          else { ctx.setSelectedNodeIds([next]); }
        }
        const nn = st.nodes.find((n) => n.id === next);
        if (nn) ctx.reactFlow.setCenter(nn.position.x + 100, nn.position.y + 30, { zoom: ctx.reactFlow.getZoom(), duration: 300 });
      },
    },

    // Delete / Backspace
    {
      test(_e, _ctx, kc) { return (_e.key === "Delete" || _e.key === "Backspace") && !kc.mod && !kc.alt; },
            handle(e, ctx, _kc) {
        const st = ctx.getState();
        const rfEdges = ctx.reactFlow.getEdges().filter((ed) => ed.selected).map((ed) => ed.id);
        if (rfEdges.length === 0 && st.selectedNodeIds.length === 0) return;
        e.preventDefault();
        if (rfEdges.length > 0) ctx.deleteEdges(rfEdges);
        if (st.selectedNodeIds.length > 0) ctx.deleteNodes(st.selectedNodeIds);
        const parts: string[] = [];
        if (st.selectedNodeIds.length > 0) parts.push(pluralizeCount(st.selectedNodeIds.length, "item"));
        if (rfEdges.length > 0) parts.push(pluralizeCount(rfEdges.length, "connection"));
        ctx.toast({ title: "Deleted", description: `${parts.join(" and ")} removed` });
      },
    },

    // Escape
    {
      test(_e, _ctx, kc) { return _e.key === "Escape" && !kc.mod && !kc.alt; },
      handle(e, ctx, _kc) { e.preventDefault(); ctx.setSelectedNodeIds([]); ctx.setFocusedNodeId(null); },
    },

    // Space: fit view
    {
      test(_e, _ctx, kc) { return _e.code === "Space" && !kc.mod && !kc.alt; },
      handle(e, ctx, _kc) { e.preventDefault(); ctx.reactFlow.fitView({ duration: 600, padding: 0.2 }); },
    },

    // +/-: zoom in
    {
      test(_e, _ctx, kc) { return (_e.key === "+" || _e.key === "=") && !kc.mod && !kc.alt; },
      handle(e, ctx, _kc) { e.preventDefault(); ctx.reactFlow.zoomIn({ duration: 250 }); },
    },

    // -/_: zoom out
    {
      test(_e, _ctx, kc) { return (_e.key === "-" || _e.key === "_") && !kc.mod && !kc.alt; },
      handle(e, ctx, _kc) { e.preventDefault(); ctx.reactFlow.zoomOut({ duration: 250 }); },
    },

    // 0: reset zoom
    {
      test(_e, _ctx, kc) { return _e.key === "0" && !kc.mod && !kc.alt; },
      handle(e, ctx, _kc) { e.preventDefault(); ctx.reactFlow.setViewport({ x: 0, y: 0, zoom: 1 }, { duration: 250 }); },
    },
  ];
}

// ─── Menu hints ───────────────────────────────────────────────────────────────

/**
 * The display text for every binding a context menu may show next to its item.
 * Lives here, next to the rules that implement them, so a hint can never drift
 * away from its key: `keyboardShortcuts.test.ts` fires every entry of this table
 * back through the dispatcher and fails when the binding stops matching.
 *
 * `{mod}` is substituted by `menuShortcutHint` with the platform modifier
 * (⌘ / Ctrl): the same split ShortcutsDialog renders.
 *
 * Deliberately absent:
 *  - actions with no key at all (Collapse Folder, Select Children, Visibility,
 *    Tags, Move to Folder…, group, batch rename)
 *  - **Alt+P**, which parents the *current selection* to the last-selected
 *    folder: a different action from the menu's "Add Parent Card", which
 *    creates a NEW parent card. Advertising it there would lie.
 */
export const MENU_SHORTCUT_HINTS = {
  rename: "F2",
  copy: "{mod}+C",
  cut: "{mod}+X",
  paste: "{mod}+V",
  duplicate: "{mod}+D",
  delete: "Del",
  hide: "H",
  /** Shift+H is the pane's "Show All" (reveal everything); batch "Show" only
   *  reveals the SELECTED hidden cards, so that id deliberately matches nothing. */
  showAll: "Shift+H",
  unparent: "Alt+Shift+P",
  addChild: "Alt+N",
  selectAll: "{mod}+A",
  organize: "Alt+R",
  clearCanvas: "Alt+Shift+N",
  openInExplorer: "Alt+O",
  openFile: "Enter",
} as const;

export type MenuShortcutId = keyof typeof MENU_SHORTCUT_HINTS;

/**
 * Bindings that only exist with EXACTLY ONE card selected. F2 renames one
 * card, it does not open the batch-rename dialog. In a multi-selection menu the
 * action still exists ("Rename…"), but its key does nothing, so the hint must
 * not appear.
 */
const SINGLE_SELECTION_ONLY = new Set<MenuShortcutId>(["rename"]);

/** Format a hint for the menu: `copy` + `"⌘"` → `"⌘+C"`, + `"Ctrl"` → `"Ctrl+C"`. */
export function menuShortcutHint(id: MenuShortcutId, mod: string): string {
  return MENU_SHORTCUT_HINTS[id].replace("{mod}", mod);
}

/**
 * Same, for menu actions whose id comes from a data table (`batchActions`):
 * returns `null` when the action has no binding, or when `scope === "batch"`
 * and the binding only exists for a single-card selection, so the caller
 * simply omits the hint instead of inventing one.
 */
export function tryMenuShortcutHint(
  id: string,
  mod: string,
  scope: "single" | "batch" = "single",
): string | null {
  if (!(id in MENU_SHORTCUT_HINTS)) return null;
  if (scope === "batch" && SINGLE_SELECTION_ONLY.has(id as MenuShortcutId)) return null;
  return menuShortcutHint(id as MenuShortcutId, mod);
}

// ─── Dispatcher ───────────────────────────────────────────────────

export function handleKeyboardShortcut(
  e: KeyboardEvent,
  rules: ShortcutRule[],
  ctx: ShortcutCtx,
): boolean {
  const kc = buildKeyContext(e);
  const st = ctx.getState();
  if (ctx.isAnyDialogOpen(st)) return false;
  for (const rule of rules) {
    if (rule.test(e, ctx, kc)) {
      rule.handle(e, ctx, kc);
      return true;
    }
  }
  return false;
}
