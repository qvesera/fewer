"use client";

import { memo, useMemo, useRef, useState, useEffect, useCallback } from "react";
import type { CSSProperties, DragEvent as ReactDragEvent } from "react";
import { Handle, type NodeProps, NodeResizer } from "@xyflow/react";
import { useGraphViewDirection, useGraphViewScope } from "@/hooks/use-graph-view-context";
import {
  Folder,
  FolderOpen,
  FolderSymlink,
  File as FileIcon,
  FileArchive,
  FileSymlink,
  ChevronRight,
  GripVertical,
} from "lucide-react";
import type { FewerNode, FileCategory, SymlinkInfo } from "@/lib/fewer/types";
import { NODE_ITEM_HEIGHT } from "@/lib/fewer/types";
import { visibleRange, OVERSCAN } from "@/lib/fewer/visibleRange";
import { useGraphStore } from "@/store/graphStore";
import { useGraphData, useUiState, useStoreActions } from "@/store/hooks";
import { cn } from "@/lib/utils";
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubTrigger,
  ContextMenuSubContent,
} from "@/components/ui/context-menu";
import { plural } from "@/lib/fewer/plural";
import { useToast } from "@/hooks/use-toast";
import { openFolderInExplorer, refreshFolderFromDisk } from "@/lib/fewer/fileOps";
import { groupBatchActions } from "@/lib/fewer/menuSections";
import { selectSameExtension, selectSameCategory } from "@/lib/fewer/batchSelect";
import { isGitHubUrl } from "@/lib/fewer/importFlow";
import { isLocalClient } from "@/lib/fewer/isLocalClient";
import { LOCAL_FS_FEATURES } from "@/lib/fewer/features";
import { FEWER_ADD_NODE, FEWER_ADD_NODE_PARENT, menuShortcutHint, tryMenuShortcutHint } from "@/lib/fewer/keyboardShortcuts";
import { hasNodeDrag, readNodeDrag, writeNodeDrag, dragIds } from "@/lib/fewer/dragPayload";
import { TagRing, TagDots } from "./TagRing";
import { TagMenu, SelectByTagSubmenu } from "./TagMenu";
import { SymlinkBadge } from "./SymlinkBadge";
import { SymlinkMenuItems } from "./SymlinkMenuItems";
import { getDescendants } from "@/lib/fewer/validation";
import { CATEGORY_ICON, getHandlePositions, formatSize, providerLabelFromSource, renameSelection } from "@/lib/fewer/nodeDisplay";
import { frameBadgeText, frameTooltip } from "@/lib/fewer/naming";
import { childRowsOf, childCountOf, nodeByIdOf, EMPTY_ROWS } from "@/lib/fewer/cardChildRows";
import { nodeIndexOf } from "@/lib/fewer/graphIndex";
import { cardBodyCss, cardInkVars, cardLevelOf, cardLevelSlot, hasCardLevelColors, levelInkOf } from "@/lib/fewer/cardLevels";
import { nodeInfoRows, nodeMenuHeader, selectionCounts, selectionMenuHeader } from "@/lib/fewer/menuInfo";
import { folderBytesOf } from "@/lib/fewer/diskUsage";
import { isMac } from "@/lib/fewer/platform";
import { MenuHeader, MenuInfoRows } from "./MenuChrome";
import { beginResizeGesture, endResizeGesture } from "@/lib/fewer/resizeGesture";
import { can } from "@/lib/fewer/tiers";

export let draggedFolderHandle: FileSystemHandle | null = null;

/**
 * The handle that moves a card onto a folder (T-354, renamed in T-359).
 *
 * React Flow owns pointer drags inside one canvas, so a move onto a folder has
 * to be an HTML5 drag, and it needs its own affordance: a `draggable` card body
 * would fight RF for the same gesture. `nodrag` keeps RF from starting its own
 * drag from here, and the handle only appears on hover so a card stays calm.
 *
 * The gesture is a move, not a cross-pane transfer: the drop works on a folder
 * in the same pane, and on a folder in another pane when one is open, which the
 * old "into another view" copy oversold since both panes paint the same graph.
 *
 * The accessible name is deliberately constant rather than naming the card: a
 * name that embeds the label made every by-name query for that label match this
 * button too (an e2e lookup for "Export" resolved to the grip of every card
 * called Export). The card's name lives in the tooltip.
 */
function DragGrip({ nodeId, label }: { nodeId: string; label: string }) {
  // The selection is read at gesture time, not subscribed: every card would
  // otherwise re-render on every selection change. Dragging any selected card
  // carries the whole selection (T-363); dragging an unselected one carries it
  // alone.
  const onDragStart = (e: React.DragEvent) => {
    const selected = useGraphStore.getState().selectedNodeIds;
    const ids = selected.length > 1 && selected.includes(nodeId)
      ? [nodeId, ...selected.filter((id) => id !== nodeId)]
      : [nodeId];
    writeNodeDrag(e.dataTransfer, { id: nodeId, label, ids });
  };
  return (
    <button
      type="button"
      draggable
      onDragStart={onDragStart}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="nodrag flex h-6 w-4 shrink-0 cursor-grab items-center justify-center rounded text-fewer-folder-subtle-text/50 opacity-0 transition-opacity group-hover:opacity-100 active:cursor-grabbing"
      title={`Drag ${label} onto a folder to move it, or onto empty canvas for the top level`}
      aria-label="Drag to move"
    >
      <GripVertical className="h-3.5 w-3.5" />
    </button>
  );
}

/**
 * A folder card accepts a card dragged out of any pane (T-354), and with a
 * multi-selection it accepts the whole set (T-363): dropping a group moves
 * every selected card into the folder, keeping the arrangement it had around
 * the card that was dragged.
 */
type DropToast = (opts: { title: string; description?: string; variant?: "default" | "destructive" }) => void;

function folderDropHandlers(nodeId: string, setOver: (over: boolean) => void, toast: DropToast) {
  return {
    onDragOver: (e: ReactDragEvent) => {
      if (!hasNodeDrag(e.dataTransfer)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = "move";
      setOver(true);
    },
    onDragLeave: () => setOver(false),
    onDrop: (e: ReactDragEvent) => {
      if (!hasNodeDrag(e.dataTransfer)) return;
      e.preventDefault();
      e.stopPropagation();
      setOver(false);
      const card = readNodeDrag(e.dataTransfer);
      if (!card) return;
      const ids = dragIds(card);
      const result = useGraphStore.getState().reparentNodesToDrop(ids, nodeId);
      if (!result?.ok) {
        toast({ title: "Move rejected", description: result?.reason, variant: "destructive" });
        return;
      }
      // Partial: some cards were already in there, or cannot legally travel.
      if (result.moved < ids.length) {
        toast({
          title: `Moved ${result.moved} of ${ids.length}`,
          description: "The rest were already in that folder or cannot go there.",
        });
      }
    },
  };
}

function NodeIcon({
  type,
  category,
  isRoot,
  symlink,
  isArchive,
  className,
}: {
  type: "folder" | "file";
  category?: FileCategory;
  isRoot?: boolean;
  symlink?: SymlinkInfo;
  isArchive?: boolean;
  className?: string;
}) {
  if (type === "folder") {
    // A linked dir keeps its folder identity; the glyph swap is the always-on
    // link signal (see graphRenderer for the export twin). An expanded archive
    // shows the archive glyph so it is not mistaken for a real directory, 
    // it holds a listing, not the bytes on disk. Precedence order, weakest
    // first: plain folder < root < symlink < archive.
    let FolderComp = Folder;
    if (isRoot) FolderComp = FolderOpen;
    if (symlink) FolderComp = FolderSymlink;
    if (isArchive) FolderComp = FileArchive;
    return <FolderComp className={className} />;
  }
  const IconComp = symlink ? FileSymlink : CATEGORY_ICON[category ?? "text"] ?? FileIcon;
  return <IconComp className={className} />;
}

function RenameInput({
  initialValue,
  onCommit,
  onCancel,
}: {
  initialValue: string;
  onCommit: (v: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initialValue);
  const inputRef = useRef<HTMLInputElement>(null);
  const committedRef = useRef(false);
  // Latest value, readable from the outside-click listener without re-binding.
  const valueRef = useRef(initialValue);
  // While the user hasn't interacted (typed, clicked, arrowed), we keep
  // re-applying the initial selection: the context menu's close animation and
  // canvas re-renders steal focus, and blur clears the selection.
  const untouchedRef = useRef(true);

  // Initial selection covers only the label part of the name (VS Code / Explorer
  // style): "package.json" selects "package"; dotfiles (".gitignore") and names
  // without an extension select everything.
  const [selStart, selEnd] = renameSelection(initialValue);

  const applyInitialSelection = useCallback(() => {
    if (!untouchedRef.current) return;
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    input.setSelectionRange(selStart, selEnd);
  }, [selStart, selEnd]);

  // Commit only when the user clicks outside the field. Blur alone is ignored, 
  // it fires for unrelated reasons (the context menu closing / focus restore /
  // canvas re-renders), which previously auto-closed the editor right after
  // opening it. A genuine outside click always precedes blur, so we gate on it.
  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (committedRef.current) return;
      if (inputRef.current?.contains(e.target as Node)) return;
      committedRef.current = true;
      const v = valueRef.current;
      if (v === initialValue) {
        onCancel();
        return;
      }
      onCommit(v);
    };
    document.addEventListener("mousedown", onMouseDown, true);
    return () => document.removeEventListener("mousedown", onMouseDown, true);
  }, [initialValue, onCancel, onCommit]);

  // Re-focus on every render (handles canvas re-renders losing focus). While
  // the field is untouched, also restore the label selection a blur may have
  // cleared.
  useEffect(() => {
    if (untouchedRef.current) {
      applyInitialSelection();
    } else {
      inputRef.current?.focus();
    }
  });

  // Re-apply the selection a few times after mount: the context menu closing
  // right after "Rename" steals focus and clears the selection ~100ms in.
  // Retries are a no-op once the user has interacted (untouchedRef).
  useEffect(() => {
    applyInitialSelection();
    const timers = [50, 250, 700].map((ms) => setTimeout(applyInitialSelection, ms));
    return () => timers.forEach(clearTimeout);
  }, [applyInitialSelection]);

  return (
    <input
      ref={inputRef}
      value={value}
      onChange={(e) => {
        untouchedRef.current = false;
        setValue(e.target.value);
        valueRef.current = e.target.value;
      }}
      onClick={(e) => {
        untouchedRef.current = false;
        e.stopPropagation();
      }}
      onMouseDown={(e) => {
        untouchedRef.current = false;
        e.stopPropagation();
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        untouchedRef.current = false;
        (e.target as HTMLInputElement).select();
      }}
      onKeyDown={(e) => {
        // Any key hands selection control back to the user, stop re-applying
        // the initial selection.
        untouchedRef.current = false;
        if (e.key === "Enter") {
          e.preventDefault();
          committedRef.current = true;
          onCommit(value);
        } else if (e.key === "Escape") {
          e.preventDefault();
          committedRef.current = true;
          onCancel();
        }
      }}
      onBlur={() => {
        // No-op: committing is handled by the document outside-click listener.
        // Ignoring blur avoids a premature close when focus is restored elsewhere
        // (e.g. the context menu closing right after you open the rename field).
        if (committedRef.current) return;
      }}
      className="w-full rounded border border-cyan-400 bg-background px-1.5 py-0.5 text-sm font-semibold text-foreground outline-none select-text nodrag"
    />
  );
}

function FolderContextMenu({
  nodeId,
  nodeLabel,
  nodePath,
  nodeWebUrl,
  renameSource: menuRenameSource = "canvas",
  children,
}: {
  nodeId: string;
  nodeLabel: string;
  nodePath: string;
  nodeWebUrl?: string;
  renameSource?: "canvas" | "folder";
  children: React.ReactNode;
}) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-56">
        <FolderMenuContent
          nodeId={nodeId}
          nodeLabel={nodeLabel}
          nodePath={nodePath}
          nodeWebUrl={nodeWebUrl}
          renameSource={menuRenameSource}
        />
      </ContextMenuContent>
    </ContextMenu>
  );
}

/**
 * The folder menu's items. Radix mounts ContextMenuContent's children only
 * while the menu is open, so every graph read here, useGraphData, the
 * edges.some parent/child checks, nodeByIdOf, the Visibility submenu's
 * descendant walk: is deferred to open time instead of running on every
 * store write (T-240's menu-ceiling fix). The wrapper above holds no store
 * subscription, so it only re-renders when the card itself does.
 */
function FolderMenuContent({
  nodeId,
  nodeLabel,
  nodePath,
  nodeWebUrl,
  renameSource = "canvas",
}: {
  nodeId: string;
  nodeLabel: string;
  nodePath: string;
  nodeWebUrl?: string;
  renameSource?: "canvas" | "folder";
}) {
  const scope = useGraphViewScope();
  const { nodes, edges } = useGraphData();
  const { selectedNodeIds } = useUiState();
  const { deleteNodes: deleteNode, setRenamingId, setClipboard, setSelectedNodeIds, duplicateNodeUnderParent } = useStoreActions();
  const dataSource = useGraphStore((s) => s.dataSource);
  const localRootPath = useGraphStore((s) => s.localRootPath);
  const providerLabel = providerLabelFromSource(dataSource);
  const clipboard = useGraphStore((s) => s.clipboard);
  const tier = useGraphStore((s) => s.tier);
  const tags = useGraphStore((s) => s.tags);
  const canvasAddChild = can("canvasAddChild", tier);
  // Shortcut hints follow the platform (⌘ on Mac, Ctrl elsewhere), same rule
  // ShortcutsDialog uses.
  const mod = isMac() ? "⌘" : "Ctrl";
  const { toast } = useToast();
  const hasParent = edges.some((e) => e.target === nodeId);
  const hasChildren = edges.some((e) => e.source === nodeId);
  // An expanded archive renders as a folder but is not a directory on disk, so
  // the disk-only actions below must not target it.
  const isArchive = !!nodeByIdOf(nodes, nodeId)?.data.isArchive;
  // When the right-clicked node is part of a multi-node selection (shift-drag,
  // Select Children, …), the menu shows ONLY batch actions.
  const isBatchSelection = useGraphStore(
    (s) => s.selectedNodeIds.length > 1 && s.selectedNodeIds.includes(nodeId),
  );
  const node = nodeByIdOf(nodes, nodeId);

  // Identity first: the header says WHAT was right-clicked (name + path, or the
  // selection size). Derived at open time. Radix mounts this subtree only while
  // the menu is open (T-240), so none of it runs on store writes.
  const header = isBatchSelection
    ? selectionMenuHeader(selectionCounts(nodes, selectedNodeIds))
    : nodeMenuHeader(node ?? { data: { label: nodeLabel, path: nodePath, type: "folder" } });

  // Details rows. These are the READ-ONLY half the old "Info" submenu lacked:
  // it held only conditional actions, so a folder from a repo/URL import (no web
  // URL, no disk path, no symlink) opened an empty box. Type + Path always
  // exist, so the submenu is never blank.
  const childIds = edges.filter((e) => e.source === nodeId).map((e) => e.target);
  const nodeMap = nodeIndexOf(nodes);
  const childNodes = childIds.flatMap((id) => {
    const child = nodeMap.get(id);
    return child ? [child] : [];
  });
  const folderCount = childNodes.filter((n) => n.data.type === "folder").length;
  const infoRows = nodeInfoRows({
    node: node ?? { data: { label: nodeLabel, path: nodePath, type: "folder" } },
    dataSource,
    folderCount,
    fileCount: childNodes.length - folderCount,
    // T-291: a folder's Size row is its subtree rollup (`menuInfo` has always
    // had the field; nothing passed it, so the row never appeared for folders).
    totalSize: (node?.data.type ?? "folder") === "folder" ? folderBytesOf(nodeId, nodes, edges) : undefined,
    tagLabels: tags.filter((t) => (node?.data.tagIds ?? []).includes(t.id)).map((t) => t.label),
  });

  const canOpenOnDisk =
    (dataSource === "directory" || localRootPath) && !isArchive && LOCAL_FS_FEATURES.openInOs;
  const canRefreshFromDisk = dataSource === "directory" && !isArchive;
  const symlink = node?.data.symlink;
  const hasDetailActions = !!nodeWebUrl || canOpenOnDisk || canRefreshFromDisk || !!symlink;
  const isCollapsedInMenu =
    scope.resolved.collapsedFolderIds.includes(nodeId) || !!node?.data.collapsed;

  return (
    <>
      <MenuHeader header={header} />
      <GroupedBatchSection nodeId={nodeId} />
        {!isBatchSelection && (
        <>
        <ContextMenuSeparator />
        <ContextMenuItem
          onSelect={() => setRenamingId(nodeId, renameSource)}
          className="cursor-pointer"
        >
          Rename
          <ContextMenuShortcut aria-hidden="true">{menuShortcutHint("rename", mod)}</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem
          onSelect={() => {
            if (node) {
              setClipboard("copy", [nodeId]);
              toast({ title: "Copied", description: nodeLabel });
            }
          }}
          className="cursor-pointer"
        >
          Copy
          <ContextMenuShortcut aria-hidden="true">{menuShortcutHint("copy", mod)}</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem
          onSelect={() => {
            if (node) {
              setClipboard("cut", [nodeId]);
              useGraphStore.getState().moveNode(nodeId);
              toast({ title: "Cut", description: nodeLabel });
            }
          }}
          className="cursor-pointer"
        >
          Cut
          <ContextMenuShortcut aria-hidden="true">{menuShortcutHint("cut", mod)}</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem
          onSelect={() => {
            duplicateNodeUnderParent(nodeId);
            toast({ title: "Duplicated", description: nodeLabel });
          }}
          className="cursor-pointer"
        >
          Duplicate
          <ContextMenuShortcut aria-hidden="true">{menuShortcutHint("duplicate", mod)}</ContextMenuShortcut>
        </ContextMenuItem>
        {!isArchive && (
          <ContextMenuItem
            onSelect={() => {
              const result = useGraphStore.getState().compressFolder(nodeId);
              if (!result.ok) {
                toast({ title: "Cannot compress", description: result.reason, variant: "destructive" });
                return;
              }
              toast({
                title: "Compressed to an archive",
                description: `${nodeLabel} → ${result.name}. Run Export Changes to write it on disk.`,
              });
            }}
            className="cursor-pointer"
          >
            Compress to .zip
          </ContextMenuItem>
        )}
        {isArchive && (
          <ContextMenuItem
            onSelect={() => {
              const result = useGraphStore.getState().extractArchive(nodeId);
              if (!result.ok) {
                toast({ title: "Cannot extract", description: result.reason, variant: "destructive" });
                return;
              }
              toast({
                title: "Extracted to a folder",
                description: `${nodeLabel} → ${result.name}. Run Export Changes to write it on disk.`,
              });
            }}
            className="cursor-pointer"
          >
            Extract Archive
          </ContextMenuItem>
        )}

        {clipboard && clipboard.nodeIds.length > 0 && (
          <ContextMenuItem
            onSelect={() => {
              const selected = useGraphStore.getState().selectedNodeIds;
              const ns = useGraphStore.getState().nodes;
              const parentId = selected.length === 1
                ? ns.find((n) => n.id === selected[0] && n.data.type === "folder")?.id
                : undefined;
              useGraphStore.getState().pasteFromClipboard(parentId);
              toast({
                title: "Pasted",
                description: `${plural(clipboard.nodeIds.length, "item")} pasted${parentId ? " into folder" : ""}`,
              });
            }}
            className="cursor-pointer"
          >
            Paste
            <ContextMenuShortcut aria-hidden="true">{menuShortcutHint("paste", mod)}</ContextMenuShortcut>
          </ContextMenuItem>
        )}
        <ContextMenuSeparator />
        {/* Structure: one copy of each item, for every tier. Unparent and
            Select Children used to appear TWICE (once flat, once inside
            Arrange); Arrange now only holds what the tier really gates. */}
        {hasParent && (
          <ContextMenuItem
            onSelect={() => {
              useGraphStore.getState().removeEdgesFromHandle(nodeId, "target");
              toast({ title: "Unparented", description: nodeLabel });
            }}
            className="cursor-pointer"
          >
            Unparent
            <ContextMenuShortcut aria-hidden="true">{menuShortcutHint("unparent", mod)}</ContextMenuShortcut>
          </ContextMenuItem>
        )}
        {hasChildren && (
          <ContextMenuItem
            onSelect={() => {
              const childIdsOfNode = edges.filter((e) => e.source === nodeId).map((e) => e.target);
              useGraphStore.getState().setSelectedNodeIds(childIdsOfNode);
              toast({ title: "Children selected", description: `${plural(childIdsOfNode.length, "child", "children")} selected` });
            }}
            className="cursor-pointer"
          >
            Select Children
          </ContextMenuItem>
        )}
        <ContextMenuItem
          onSelect={() => {
            setSelectedNodeIds([nodeId]);
            useGraphStore.setState((s) => ({
              nodes: s.nodes.map((n) => ({ ...n, selected: n.id === nodeId })),
            }));
            window.dispatchEvent(new CustomEvent(FEWER_ADD_NODE_PARENT));
          }}
          className="cursor-pointer"
        >
          Add Parent Card
        </ContextMenuItem>
        {canvasAddChild && hasChildren && (
          <ContextMenuItem
            onSelect={() => {
              useGraphStore.getState().toggleCollapseForLeaf(scope.leafId, nodeId);
              toast({ title: isCollapsedInMenu ? "Children expanded" : "Children collapsed", description: nodeLabel });
            }}
            className="cursor-pointer"
          >
            {isCollapsedInMenu ? "Expand Folder" : "Collapse Folder"}
          </ContextMenuItem>
        )}
        {canvasAddChild && (
          <ContextMenuSub>
            <ContextMenuSubTrigger className="cursor-pointer">
              Visibility
            </ContextMenuSubTrigger>
            <ContextMenuSubContent className="w-48">
              {(() => {
                const childIdsShown = edges.filter((e) => e.source === nodeId).map((e) => e.target);
                const effHidden = new Set(scope.resolved.hiddenIds);
                const childHidden = childIdsShown.filter((id) => effHidden.has(id));
                if (childHidden.length > 0) {
                  return (
                    <ContextMenuItem
                      onSelect={() => {
                        useGraphStore.getState().showSubtreeForLeaf(scope.leafId, nodeId);
                        toast({ title: "Children shown", description: `${plural(childHidden.length, "child", "children")} restored` });
                      }}
                      className="cursor-pointer"
                    >
                      Show Children
                    </ContextMenuItem>
                  );
                }
                return null;
              })()}
              {(() => {
                const allDescendants = getDescendants(nodeId, edges);
                const effHidden = new Set(scope.resolved.hiddenIds);
                const visibleDescendants = allDescendants.filter((id) => !effHidden.has(id));
                if (visibleDescendants.length > 0) {
                  return (
                    <ContextMenuItem
                      onSelect={() => {
                        useGraphStore.getState().hideSubtreeForLeaf(scope.leafId, nodeId, visibleDescendants);
                        toast({ title: "Children hidden", description: `${plural(visibleDescendants.length, "card")} hidden` });
                      }}
                      className="cursor-pointer"
                    >
                      Hide Children
                    </ContextMenuItem>
                  );
                }
                return null;
              })()}
            </ContextMenuSubContent>
          </ContextMenuSub>
        )}
        {canvasAddChild && can("tags", tier) && (
          <>
            <TagMenu ids={[nodeId]} />
            <SelectByTagSubmenu label="Select by Tag" />
          </>
        )}
        {canvasAddChild && (
          <ContextMenuItem
            onSelect={() => {
              setSelectedNodeIds([nodeId]);
              useGraphStore.setState((s) => ({
                nodes: s.nodes.map((n) => ({ ...n, selected: n.id === nodeId })),
              }));
              window.dispatchEvent(new CustomEvent(FEWER_ADD_NODE));
            }}
            className="cursor-pointer"
          >
            Add Child Card
            <ContextMenuShortcut aria-hidden="true">{menuShortcutHint("addChild", mod)}</ContextMenuShortcut>
          </ContextMenuItem>
        )}

        {/* Details: the card's own facts, then the actions that reach them
            (provider page, disk, symlink target). Always non-empty. */}
        <ContextMenuSub>
          <ContextMenuSubTrigger className="cursor-pointer">
            Details
          </ContextMenuSubTrigger>
          <ContextMenuSubContent className="w-64">
            <MenuInfoRows rows={infoRows} />
            {hasDetailActions && <ContextMenuSeparator />}
            {nodeWebUrl && (
              <ContextMenuItem
                onSelect={() => window.open(nodeWebUrl, "_blank", "noopener,noreferrer")}
                className="cursor-pointer"
              >
                Open in {providerLabel}
              </ContextMenuItem>
            )}
            {canOpenOnDisk && (
              isLocalClient() ? (
                <ContextMenuItem
                  onSelect={async () => {
                    const ok = await openFolderInExplorer(nodePath);
                    if (!ok) {
                      toast({ title: "Folder not found", description: nodePath, variant: "destructive" });
                    }
                  }}
                  className="cursor-pointer"
                >
                  Open in File Explorer
                  <ContextMenuShortcut aria-hidden="true">{menuShortcutHint("openInExplorer", mod)}</ContextMenuShortcut>
                </ContextMenuItem>
              ) : (
                <ContextMenuItem
                  disabled
                  className="cursor-pointer opacity-50"
                  onSelect={() => {
                    toast({ title: "Not available remotely", description: "This graph lives on the server: remote clients can't open folders locally.", variant: "destructive" });
                  }}
                >
                  Open in File Explorer
                </ContextMenuItem>
              )
            )}
            {canRefreshFromDisk && (
              <ContextMenuItem
                onSelect={async () => {
                  const result = await refreshFolderFromDisk(nodeId);
                  if (result.status === "ok") {
                    toast({ title: "Refreshed from disk", description: `${nodeLabel}: +${result.added} / -${result.removed}` });
                  } else if (result.status === "no-handle") {
                    toast({ title: "Cannot refresh", description: "No disk handle and no resolvable local path for this folder (import it from this machine to enable re-scan).", variant: "destructive" });
                  } else if (result.status === "not-found") {
                    toast({ title: "Cannot refresh", description: "Folder not found in graph.", variant: "destructive" });
                  } else {
                    toast({ title: "Refresh failed", description: result.error ?? "Unknown error", variant: "destructive" });
                  }
                }}
                className="cursor-pointer"
              >
                Refresh from Disk
              </ContextMenuItem>
            )}
            {symlink && <SymlinkMenuItems info={symlink} />}
          </ContextMenuSubContent>
        </ContextMenuSub>

        <ContextMenuSeparator />
        <ContextMenuItem
          onSelect={() => {
            deleteNode([nodeId]);
            toast({ title: "Folder deleted", description: nodeLabel });
          }}
          className="cursor-pointer text-red-500 focus:text-red-500 focus:bg-red-500/10"
        >
          Delete
          <ContextMenuShortcut aria-hidden="true" className="text-red-400/70">{menuShortcutHint("delete", mod)}</ContextMenuShortcut>
        </ContextMenuItem>
        </>
        )}
    </>
  );
}

/** Keyboard hint for a batch action id: nothing when it has no binding in
 *  a MULTI-selection context (F2 renames one card, not a batch dialog). */
function BatchHint({ id, mod }: { id: string; mod: string }) {
  const hint = tryMenuShortcutHint(id, mod, "batch");
  if (!hint) return null;
  return <ContextMenuShortcut aria-hidden="true">{hint}</ContextMenuShortcut>;
}

/**
 * Batch action section at the top of both node context menus when the
 * right-clicked node is part of a multi-node selection. It draws the same
 * clusters the canvas selection menu draws from `groupBatchActions()`. Edit →
 * Structure → Visibility ▸ / Tags ▸ / Select ▸ → Delete, so the two menus
 * read as one menu (T-246 rework of the old top/more split).
 */
function GroupedBatchSection({ nodeId }: { nodeId: string }) {
  const selectedNodeIds = useGraphStore((s) => s.selectedNodeIds);
  const isBatch = selectedNodeIds.length > 1 && selectedNodeIds.includes(nodeId);
  const { toast } = useToast();
  const tier = useGraphStore((s) => s.tier);
  const mod = isMac() ? "⌘" : "Ctrl";
  if (!isBatch) return null;

  const { edit, structure, visibility, select, delete: del } = groupBatchActions({
    toast,
    selectedIds: selectedNodeIds,
  });

  return (
    <>
      {/* Edit: the data operations. */}
      {edit.map((action) => (
        <ContextMenuItem
          key={action.id}
          onSelect={() => action.run()}
          className="cursor-pointer"
        >
          {action.label}
          <BatchHint id={action.id} mod={mod} />
        </ContextMenuItem>
      ))}
      <ContextMenuSeparator />
      {/* Structure: reparenting and grouping, promoted out of the old
          "More Actions" drawer where Move to Folder… and Unparent hid. */}
      {structure.map((action) => (
        <ContextMenuItem
          key={action.id}
          onSelect={() => action.run()}
          className="cursor-pointer"
        >
          {action.label}
          <BatchHint id={action.id} mod={mod} />
        </ContextMenuItem>
      ))}
      <ContextMenuSeparator />
      {/* View / Meta: the same submenu row as the single-card menu. */}
      <ContextMenuSub>
        <ContextMenuSubTrigger className="cursor-pointer">
          Visibility
        </ContextMenuSubTrigger>
        <ContextMenuSubContent className="w-48">
          {visibility.map((action) => (
            <ContextMenuItem
              key={action.id}
              onSelect={() => action.run()}
              className="cursor-pointer"
            >
              {action.label}
              <BatchHint id={action.id} mod={mod} />
            </ContextMenuItem>
          ))}
        </ContextMenuSubContent>
      </ContextMenuSub>
      {can("tags", tier) && <TagMenu ids={selectedNodeIds} />}
      <ContextMenuSub>
        <ContextMenuSubTrigger className="cursor-pointer">
          Select
        </ContextMenuSubTrigger>
        <ContextMenuSubContent className="w-48">
          {select.map((action) => (
            <ContextMenuItem
              key={action.id}
              onSelect={() => action.run()}
              className="cursor-pointer"
            >
              {action.label}
            </ContextMenuItem>
          ))}
          {can("tags", tier) && <SelectByTagSubmenu label="By Tag" />}
        </ContextMenuSubContent>
      </ContextMenuSub>
      <ContextMenuSeparator />
      {del && (
        <ContextMenuItem
          onSelect={() => del.run()}
          className="cursor-pointer text-red-500 focus:text-red-500 focus:bg-red-500/10"
        >
          {del.label}
          <BatchHint id={del.id} mod={mod} />
        </ContextMenuItem>
      )}
    </>
  );
}

function FileEntryContextMenu({
  nodeId,
  nodeLabel,
  onDelete,
  showOpenFile,
  nodeWebUrl,
  renameSource: menuRenameSource = "canvas",
  nodePath,
  children,
}: {
  nodeId: string;
  nodeLabel: string;
  onDelete: () => void;
  showOpenFile?: boolean;
  nodeWebUrl?: string;
  renameSource?: "canvas" | "folder";
  nodePath?: string;
  children: React.ReactNode;
}) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-52">
        <FileMenuContent
          nodeId={nodeId}
          nodeLabel={nodeLabel}
          onDelete={onDelete}
          showOpenFile={showOpenFile}
          nodeWebUrl={nodeWebUrl}
          renameSource={menuRenameSource}
          nodePath={nodePath}
        />
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** The file menu's items: mounts only while the menu is open (see
 *  FolderMenuContent); the wrapper holds no store subscription. */
function FileMenuContent({
  nodeId,
  nodeLabel,
  onDelete,
  showOpenFile,
  nodeWebUrl,
  nodePath,
  renameSource = "canvas",
}: {
  nodeId: string;
  nodeLabel: string;
  onDelete: () => void;
  showOpenFile?: boolean;
  nodeWebUrl?: string;
  renameSource?: "canvas" | "folder";
  nodePath?: string;
}) {
  const { nodes, edges } = useGraphData();
  const { setRenamingId, setClipboard, duplicateNodeUnderParent, setSelectedNodeIds } = useStoreActions();
  const dataSource = useGraphStore((s) => s.dataSource);
  const clipboard = useGraphStore((s) => s.clipboard);
  const providerLabel = providerLabelFromSource(dataSource);
  const tier = useGraphStore((s) => s.tier);
  const tags = useGraphStore((s) => s.tags);
  const mod = isMac() ? "⌘" : "Ctrl";
  // A file imported from a public file index (via crawl), not a GitHub repo.
  // For these, "open" just downloads the raw file, so offer a Download action
  // instead of navigation. Folders and GitHub files keep "Open in <provider>".
  const isCrawledFile =
    !!dataSource && dataSource.startsWith("url:") && !isGitHubUrl(dataSource.slice(4));
  const { toast } = useToast();
  const hasParent = edges.some((e) => e.target === nodeId);
  // Same rule as the folder menu: multi-selection right-click → batch only.
  const isBatchSelection = useGraphStore(
    (s) => s.selectedNodeIds.length > 1 && s.selectedNodeIds.includes(nodeId),
  );
  const node = nodeByIdOf(nodes, nodeId);

  // Same header + Details model as the folder menu (menuInfo.ts): identity
  // first, then the card's own facts. Files used to have no Info submenu at all
  // unless the tier gated it, which is the inconsistency this removes.
  const header = isBatchSelection
    ? selectionMenuHeader(selectionCounts(nodes, useGraphStore.getState().selectedNodeIds))
    : nodeMenuHeader(node ?? { data: { label: nodeLabel, path: nodePath ?? nodeLabel, type: "file" } });
  const infoRows = nodeInfoRows({
    node: node ?? { data: { label: nodeLabel, path: nodePath ?? nodeLabel, type: "file" } },
    dataSource,
    tagLabels: tags.filter((t) => (node?.data.tagIds ?? []).includes(t.id)).map((t) => t.label),
  });
  const symlink = node?.data.symlink;
  const canOpenFile = showOpenFile !== false && LOCAL_FS_FEATURES.openFileInOs;
  const hasDetailActions = !!nodeWebUrl || canOpenFile || !!symlink;

  return (
    <>
      <MenuHeader header={header} />
      <GroupedBatchSection nodeId={nodeId} />
        {!isBatchSelection && (
        <>
        <ContextMenuSeparator />
        <ContextMenuItem
          onSelect={() => setRenamingId(nodeId, renameSource)}
          className="cursor-pointer"
        >
          Rename
          <ContextMenuShortcut aria-hidden="true">{menuShortcutHint("rename", mod)}</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem
          onSelect={() => {
            if (node) {
              setClipboard("copy", [nodeId]);
              toast({ title: "Copied", description: nodeLabel });
            }
          }}
          className="cursor-pointer"
        >
          Copy
          <ContextMenuShortcut aria-hidden="true">{menuShortcutHint("copy", mod)}</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem
          onSelect={() => {
            if (node) {
              setClipboard("cut", [nodeId]);
              useGraphStore.getState().moveNode(nodeId);
              toast({ title: "Cut", description: nodeLabel });
            }
          }}
          className="cursor-pointer"
        >
          Cut
          <ContextMenuShortcut aria-hidden="true">{menuShortcutHint("cut", mod)}</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem
          onSelect={() => {
            duplicateNodeUnderParent(nodeId);
            toast({ title: "Duplicated", description: nodeLabel });
          }}
          className="cursor-pointer"
        >
          Duplicate
          <ContextMenuShortcut aria-hidden="true">{menuShortcutHint("duplicate", mod)}</ContextMenuShortcut>
        </ContextMenuItem>
        {clipboard && clipboard.nodeIds.length > 0 && (
          <ContextMenuItem
            onSelect={() => {
              const selected = useGraphStore.getState().selectedNodeIds;
              const ns = useGraphStore.getState().nodes;
              const parentId = selected.length === 1
                ? ns.find((n) => n.id === selected[0] && n.data.type === "folder")?.id
                : undefined;
              useGraphStore.getState().pasteFromClipboard(parentId);
              toast({
                title: "Pasted",
                description: `${plural(clipboard.nodeIds.length, "item")} pasted${parentId ? " into folder" : ""}`,
              });
            }}
            className="cursor-pointer"
          >
            Paste
            <ContextMenuShortcut aria-hidden="true">{menuShortcutHint("paste", mod)}</ContextMenuShortcut>
          </ContextMenuItem>
        )}
        <ContextMenuSeparator />
        {hasParent && (
          <ContextMenuItem
            onSelect={() => {
              useGraphStore.getState().removeEdgesFromHandle(nodeId, "target");
              toast({ title: "Unparented", description: nodeLabel });
            }}
            className="cursor-pointer"
          >
            Unparent
            <ContextMenuShortcut aria-hidden="true">{menuShortcutHint("unparent", mod)}</ContextMenuShortcut>
          </ContextMenuItem>
        )}
        <ContextMenuItem
          onSelect={() => {
            setSelectedNodeIds([nodeId]);
            useGraphStore.setState((s) => ({
              nodes: s.nodes.map((n) => ({ ...n, selected: n.id === nodeId })),
            }));
            window.dispatchEvent(new CustomEvent(FEWER_ADD_NODE_PARENT));
          }}
          className="cursor-pointer"
        >
          Add Parent Card
        </ContextMenuItem>
        {can("tags", tier) && <TagMenu ids={[nodeId]} />}
        <ContextMenuSub>
          <ContextMenuSubTrigger className="cursor-pointer">
            Select
          </ContextMenuSubTrigger>
          <ContextMenuSubContent className="w-48">
            <ContextMenuItem
              onSelect={() => {
                const ids = selectSameExtension(nodes, [nodeId]);
                useGraphStore.getState().setSelectedNodeIds(ids);
                toast({ title: "Selected by type", description: `${plural(ids.length, "file")} with same extension` });
              }}
              className="cursor-pointer"
            >
              By Type
            </ContextMenuItem>
            <ContextMenuItem
              onSelect={() => {
                const ids = selectSameCategory(nodes, [nodeId]);
                useGraphStore.getState().setSelectedNodeIds(ids);
                toast({ title: "Selected by category", description: `${plural(ids.length, "file")} with same category` });
              }}
              className="cursor-pointer"
            >
              By Category
            </ContextMenuItem>
            {can("tags", tier) && <SelectByTagSubmenu label="By Tag" />}
          </ContextMenuSubContent>
        </ContextMenuSub>

        {/* Details: the file's own facts first, then every way to reach it.
            Ungated (it used to hide behind the canvasAddChild tier flag). */}
        <ContextMenuSub>
          <ContextMenuSubTrigger className="cursor-pointer">
            Details
          </ContextMenuSubTrigger>
          <ContextMenuSubContent className="w-64">
            <MenuInfoRows rows={infoRows} />
            {hasDetailActions && <ContextMenuSeparator />}
            {nodeWebUrl && (
              isCrawledFile ? (
                <ContextMenuItem
                  onSelect={async () => {
                    const { downloadRemoteFile } = await import("@/lib/fewer/fileOps");
                    const ok = await downloadRemoteFile(nodeWebUrl, nodeLabel);
                    toast({
                      title: ok ? "Downloading" : "Could not download",
                      description: nodeLabel,
                      ...(ok ? {} : { variant: "destructive" }),
                    });
                  }}
                  className="cursor-pointer"
                >
                  Download
                </ContextMenuItem>
              ) : (
                <ContextMenuItem
                  onSelect={() => window.open(nodeWebUrl, "_blank", "noopener,noreferrer")}
                  className="cursor-pointer"
                >
                  Open in {providerLabel}
                </ContextMenuItem>
              )
            )}
            {canOpenFile && (
              <ContextMenuItem
                onSelect={async () => {
                  const { openNodeFile } = await import("@/lib/fewer/fileOps");
                  const ok = await openNodeFile({ id: nodeId, data: { type: "file", path: nodePath } }, dataSource);
                  toast({
                    title: ok ? "Opening file" : "Cannot open file",
                    description: nodeLabel,
                    ...(ok ? {} : { variant: "destructive" }),
                  });
                }}
                className="cursor-pointer"
              >
                Open File
                <ContextMenuShortcut aria-hidden="true">{menuShortcutHint("openFile", mod)}</ContextMenuShortcut>
              </ContextMenuItem>
            )}
            <ContextMenuItem
              onSelect={async () => {
                try {
                  await navigator.clipboard.writeText(nodeLabel);
                  toast({ title: "Name copied", description: nodeLabel });
                } catch {
                  toast({ title: "Copy failed", description: "Clipboard not available", variant: "destructive" });
                }
              }}
              className="cursor-pointer"
            >
              Copy Name
            </ContextMenuItem>
            {symlink && <SymlinkMenuItems info={symlink} />}
          </ContextMenuSubContent>
        </ContextMenuSub>

        <ContextMenuSeparator />
        <ContextMenuItem
          onSelect={() => {
            onDelete();
            toast({ title: "Item deleted", description: nodeLabel });
          }}
          className="cursor-pointer text-red-500 focus:text-red-500 focus:bg-red-500/10"
        >
          Delete
          <ContextMenuShortcut aria-hidden="true" className="text-red-400/70">{menuShortcutHint("delete", mod)}</ContextMenuShortcut>
        </ContextMenuItem>
        </>
        )}
    </>
  );
}

function useVirtualScroll(containerEl: HTMLDivElement | null, totalItems: number, fallbackHeight = 0) {
  const [scrollTop, setScrollTop] = useState(0);
  const [containerHeight, setContainerHeight] = useState(fallbackHeight);

  useEffect(() => {
    if (!containerEl) return;
    const onScroll = () => setScrollTop(containerEl.scrollTop);
    const ro = new ResizeObserver(() => {
      // clientHeight includes padding (the true scroll viewport);
      // contentRect excludes it and would under-count by ~12px (p-1.5).
      const h = containerEl.clientHeight;
      if (h > 0) setContainerHeight(h);
    });
    containerEl.addEventListener("scroll", onScroll, { passive: true });
    ro.observe(containerEl);
    const h = containerEl.clientHeight;
    if (h > 0) setContainerHeight(h);
    return () => {
      containerEl.removeEventListener("scroll", onScroll);
      ro.disconnect();
    };
  }, [containerEl]); // re-attaches on every child-list remount (collapse → expand)

  return visibleRange(scrollTop, containerHeight, totalItems);
}

function ChildEntry({ child }: { child: FewerNode }) {
  const scope = useGraphViewScope();
  const deleteNodes = useGraphStore((s) => s.deleteNodes);
  // T-240: a value selector (number), not the whole edges array, the row
  // re-renders only when THIS child's own count changes.
  const folderChildCount = useGraphStore(
    (s) => (child.data.type === "folder" ? childCountOf(child.id, s.edges) : 0),
  );
  const showNode = useGraphStore((s) => s.showNode);
  const setZoomToNode = useGraphStore((s) => s.setZoomToNode);
  const dataSource = useGraphStore((s) => s.dataSource);
  const localRootPath = useGraphStore((s) => s.localRootPath);
  const renamingId = useGraphStore((s) => s.renamingId);
  const renameSource = useGraphStore((s) => s.renameSource);
  const renameNode = useGraphStore((s) => s.renameNode);
  const { toast } = useToast();
  const isDimmed = false; // search dimming disabled: canvas visibility is the sole driver
  const isHighlighted = child.data.highlighted;
  // Every ChildEntry row is an EXISTING node (rows come from the graph), so
  // hidden ⇔ id in the scope's hidden set: exact parity with the old
  // `!visibleIds.has(id)`.
  const isHidden = scope.hiddenIds.has(child.id);
  const isHovered = scope.hoverIds.has(child.id);

  const handleRename = (v: string) => {
    const ok = renameNode(child.id, v);
    if (!ok) toast({ title: "Rename blocked", description: `"${v.trim()}" already exists in this folder.`, variant: "destructive" });
  };

  const childContent = (
    <div
      draggable
      onDragStart={(e) => writeNodeDrag(e.dataTransfer, { id: child.id, label: child.data.label })}
      className={cn(
        "flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-all duration-200 nodrag",
        "hover:bg-fewer-item-hover hover:pl-3",
        isHighlighted && "bg-amber-500/20 ring-1 ring-amber-400",
        isHovered && "bg-amber-500/20 ring-1 ring-amber-400",
        isDimmed && "opacity-40",
        isHidden && "opacity-50 saturate-50",
      )}
      title={isHidden ? "Hidden from canvas: double-click the folder to zoom there" : undefined}
      onDoubleClick={(e) => {
        // Double-clicking a hidden child reveals it in this view (and zooms to
        // it); the visible children keep zooming into the node as before.
        e.stopPropagation();
        if (isHidden) {
          // Same single-write gesture the sidebar's eye uses, so a reveal here
          // and a reveal there cannot undo each other, and neither costs more
          // than one version bump + one layout pass.
          useGraphStore.getState().revealInView(scope.leafId, child.id);
        }
        useGraphStore.getState().setSelectedNodeIds([child.id]);
        setZoomToNode(child.id);
      }}
    >
      <NodeIcon
        type={child.data.type}
        category={child.data.category}
        isRoot={child.data.isRoot}
        symlink={child.data.symlink}
        isArchive={child.data.isArchive}
        className={cn(
          "h-3.5 w-3.5 shrink-0",
          child.data.type === "folder"
            ? "text-fewer-folder-icon"
            : "text-fewer-file-icon",
        )}
      />
      {scope?.isActive && renamingId === child.id && renameSource === "folder" ? (
        <RenameInput
          initialValue={child.data.extension ? `${child.data.label}.${child.data.extension}` : child.data.label}
          onCommit={handleRename}
          onCancel={() => useGraphStore.getState().setRenamingId(null)}
        />
      ) : (
        <span className="truncate text-fewer-text">{child.data.label}</span>
      )}
      {child.data.symlink && (
        <SymlinkBadge info={child.data.symlink} variant="inline" className="shrink-0" />
      )}
      {child.data.isArchive && (
        <span
          className="shrink-0 rounded bg-fewer-folder-icon/15 px-1 text-2xs font-medium text-fewer-folder-icon"
          title="Archive expanded: this is the archive's listing, not a folder on disk"
        >
          archive
        </span>
      )}
      {child.data.frames && (
        <span
          className="shrink-0 rounded bg-fewer-file-icon/15 px-1 text-2xs font-medium text-fewer-file-icon"
          title={frameTooltip(child.data.frames)}
        >
          {frameBadgeText(child.data.frames)}
        </span>
      )}
      <span className="ml-auto shrink-0 tabular-nums text-2xs text-fewer-text-subtle">
        {child.data.type === "folder"
          ? plural(folderChildCount, "item")
          : formatSize(child.data.size ?? 0)}
      </span>
      <ChevronRight className="h-3 w-3 shrink-0 text-fewer-text-subtle/60" />
    </div>
  );

  if (child.data.type === "folder") {
    return (
      <FolderContextMenu
        nodeId={child.id}
        nodeLabel={child.data.label}
        nodePath={child.data.path}
        nodeWebUrl={child.data.webUrl}
        renameSource="folder"
      >
        {childContent}
      </FolderContextMenu>
    );
  }

  return (
    <FileEntryContextMenu
      nodeId={child.id}
      nodeLabel={child.data.label}
      onDelete={() => deleteNodes([child.id])}
      showOpenFile={
        dataSource === "directory" && !child.data.isArchive && isLocalClient()
      }
      nodePath={child.data.path}
      nodeWebUrl={child.data.webUrl}
      renameSource="folder"
    >
      {childContent}
    </FileEntryContextMenu>
  );
}

function CustomNodeImpl({
  id,
  data,
  selected,
  width,
  height,
}: NodeProps<FewerNode>) {
  const scope = useGraphViewScope();
  const layoutDirection = useGraphViewDirection();
  const { source, target } = getHandlePositions(layoutDirection);
  const isFolder = data.type === "folder";
  // LOD collapse (T-250): every folder renders the one-line pill while the view
  // is collapsed: read from the scope, NOT from a per-card zoom subscription:
  // GraphCanvas defers the flip past the zoom animation, so a card re-renders
  // only when the settled flip lands (never mid-animation).
  const lodCollapsed = !!scope.lodCollapsed;
  const userCollapsed = data.collapsed === true || scope.resolved.collapsedFolderIds.includes(id);
  const isCollapsed = isFolder && (userCollapsed || lodCollapsed);

  // T-240: narrow, value-stable selectors. The card used to subscribe to the
  // store's WHOLE `nodes` and `edges` arrays: any store write re-rendered and
  // re-sorted every mounted card. Now each selector returns either a primitive
  // or a referentially-stable derived array (cardChildRows), so a write
  // re-renders only the cards whose OWN children changed.
  // A pill (user- or LOD-collapsed) renders no rows: skip the child sort
  // entirely: the per-card work that used to run even though the list is
  // thrown away (ported from desktop's zoom-lag pass, T-267).
  const childRows = useGraphStore(
    (s) => (isFolder && !isCollapsed ? childRowsOf(id, s.nodes, s.edges) : EMPTY_ROWS),
  );
  const childCount = useGraphStore(
    (s) => (isFolder ? childCountOf(id, s.edges) : 0),
  );
  const renamingId = useGraphStore((s) => s.renamingId);
  const renameSource = useGraphStore((s) => s.renameSource);
  const dataSource = useGraphStore((s) => s.dataSource);
  const localRootPath = useGraphStore((s) => s.localRootPath);
  const deleteNodes = useGraphStore((s) => s.deleteNodes);
  const renameNode = useGraphStore((s) => s.renameNode);
  const nodeHeight = useGraphStore((s) => s.nodeHeight);
  // Read the user's manual resize value from our store (never RF's measurement).
  // O(1) via graphIndex's cached map: was an O(N) `nodes.find` per card per
  // store write.
  const manualHeight = useGraphStore(
    (s) => nodeByIdOf(s.nodes, id)?.style?.height as number | undefined,
  );
  // Disk-usage overlay (T-291): the footer names the folder's subtree bytes
  // while it is on. A number from an identity-memoised rollup, so the
  // selector only fires when this folder's own bytes change.
  const folderBytes = useGraphStore(
    (s) => (isFolder && s.diskUsageSizing ? folderBytesOf(id, s.nodes, s.edges) : 0),
  );
  // Card color by hierarchy level (T-385): the level is read from the edge tree
  // (data.depth is stale after a reparent), and the theme decides whether any
  // level color is set, so a theme that never uses them pays nothing here.
  // Each selector resolves its own slot: a selector that closes over another
  // selector's value reads the previous render's level on the store write.
  // The card body (T-410): resolved from the theme, so generated depth colours
  // and the base gradient they inherit paint straight away, without waiting for
  // the root variables the export reads. Light and dark are hand-tuned palettes
  // with no level colors: only custom mode paints level bodies (same gate as
  // the derived ink below), so a saved custom depth ramp cannot override them.
  const cardBg = useGraphStore((s) =>
    cardBodyCss(
      s.customTheme,
      isFolder ? "folder" : "file",
      s.themeMode === "custom" && hasCardLevelColors(s.customTheme)
        ? cardLevelSlot(cardLevelOf(id, s.edges))
        : null,
    ),
  );
  // Ink that follows the body (T-385): text, icons and border are derived per
  // card body, so a dark or light level color stays readable. Custom mode only:
  // light and dark are hand-tuned palettes with no level colors.
  const ink = useGraphStore((s) =>
    s.themeMode === "custom"
      ? levelInkOf(
          s.customTheme,
          isFolder ? "folder" : "file",
          hasCardLevelColors(s.customTheme) ? cardLevelSlot(cardLevelOf(id, s.edges)) : 0,
        )
      : null,
  );
  // Custom properties on the card element inherit to its whole subtree, so the
  // card's own children follow that ink without a per-class change here.
  const inkVars = ink
    ? (cardInkVars(isFolder ? "folder" : "file", ink) as unknown as CSSProperties)
    : null;
  const cardHeight = manualHeight ?? nodeHeight;
  const { toast } = useToast();
  // A folder card is a drop target for a card dragged out of any pane (T-354).
  const [dropOver, setDropOver] = useState(false);
  const dropProps = isFolder ? folderDropHandlers(id, setDropOver, toast) : null;

  const isHovered = scope.hoverIds.has(id);
  const tags = useGraphStore((s) => s.tags);
  const nodeTagIds = data.tagIds ?? [];

  const handleRename = (v: string) => {
    const ok = renameNode(id, v);
    if (!ok) toast({ title: "Rename blocked", description: `"${v.trim()}" already exists in this folder.`, variant: "destructive" });
  };

  // Hidden children = child ids this view does not paint (old
  // `!visibleIds.has(cid)` contract): a child is hidden when its id is in the
  // hidden set OR it doesn't exist in the graph at all (dangling edge target).
  // `childRows` holds exactly the EXISTING rows, so painted = rows not in the
  // hidden set, and hidden = total − painted. Derived from the scope's
  // content-stable hidden SET (not the per-write visible set), so it's a plain
  // number that only changes when the hidden set or the children do.
  const hiddenChildCount = useMemo(() => {
    if (!isFolder || isCollapsed) return 0;
    let painted = 0;
    for (const c of childRows) if (!scope.hiddenIds.has(c.id)) painted++;
    return childCount - painted;
  }, [childCount, childRows, isFolder, isCollapsed, scope.hiddenIds]);
  const children = childRows;

  const isRenaming = !!scope?.isActive && renamingId === id;
  const [childListEl, setChildListEl] = useState<HTMLDivElement | null>(null);
  const fallbackChildListHeight = isFolder ? Math.max(60, cardHeight - 72) : 0;
  const virtual = useVirtualScroll(childListEl, children.length, fallbackChildListHeight);

  // ---------- FOLDER CARD ----------
  if (isFolder) {
    const childListMaxHeight = Math.max(60, cardHeight - 72);
if (isCollapsed) {
      return (
        <FolderContextMenu
          nodeId={id}
          nodeLabel={data.label}
          nodePath={data.path}
          nodeWebUrl={data.webUrl}
        >
          <div
            {...(dropProps ?? {})}
            className={cn(
              "group relative flex items-center gap-3 w-full min-w-0 rounded-xl border backdrop-blur-xl gm-node-hover cursor-context-menu",
              "bg-fewer-folder-bg border-fewer-folder-border text-fewer-folder-text shadow-node-folder",
              data.highlighted && "gm-highlight-ring",
              isHovered && "gm-highlight-ring",
              dropOver && "ring-2 ring-primary/70",
              data.dimmed && "opacity-40 saturate-50",
              selected && "gm-selected-ring",
              data.symlink?.broken && "ring-1 ring-amber-400/60",
            )}
            style={{ width: width ?? 240, background: cardBg, ...inkVars }}
          >
            <TagRing tags={tags} tagIds={nodeTagIds} selected={!!selected} width={width} height={height} />
            <DragGrip nodeId={id} label={data.label} />
            <Handle
              type="target"
              position={target}
              id={`target-${target}`}
              isConnectable
              onClick={(e) => {
                if (e.ctrlKey || e.metaKey) {
                  useGraphStore.getState().removeEdgesFromHandle(id, "target");
                }
              }}
              className="!h-2 !w-2 !rounded-full !border-2 !border-white/60 !bg-fewer-handle"
            />
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-fewer-folder-icon">
              <NodeIcon
                type={data.type}
                category={data.category}
                isRoot={data.isRoot}
                symlink={data.symlink}
                isArchive={data.isArchive}
                className="h-5 w-5"
              />
            </div>
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-sm font-semibold text-fewer-folder-text" title={data.label}>
                {data.label}
              </span>
              {data.symlink ? (
                <SymlinkBadge info={data.symlink} className="tracking-normal" />
              ) : (
                <span className="truncate text-2xs text-fewer-folder-subtle-text">
                  {plural(childCount, "item")}
                </span>
              )}
            </div>
            {nodeTagIds.length > 0 && (
              <TagDots tags={tags} tagIds={nodeTagIds} className="shrink-0" />
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (lodCollapsed && !userCollapsed) {
                  // LOD pill: there is no user collapse to undo, "expand" means
                  // zoom in past the threshold, where the rows come back.
                  useGraphStore.getState().setZoomToNodeIds([id]);
                  return;
                }
                useGraphStore.getState().toggleCollapseForLeaf(scope.leafId, id);
              }}
              onPointerDown={(e) => e.stopPropagation()}
              className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-fewer-folder-subtle-text transition-colors hover:bg-fewer-folder-subtle-text/10 nodrag"
              title="Expand folder"
              aria-label="Expand folder"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <Handle
              type="source"
              position={source}
              id={`source-${source}`}
              isConnectable
              onClick={(e) => {
                if (e.ctrlKey || e.metaKey) {
                  useGraphStore.getState().removeEdgesFromHandle(id, "source");
                }
              }}
              className="!h-2 !w-2 !rounded-full !border-2 !border-white/60 !bg-fewer-handle"
            />
          </div>
        </FolderContextMenu>
      );
    }
    return (
      <div
        {...(dropProps ?? {})}
        className={cn(
          "group relative flex flex-col w-full rounded-2xl border backdrop-blur-xl gm-node-hover",
          "bg-fewer-folder-bg border-fewer-folder-border text-fewer-text shadow-node-folder",
          data.highlighted && "gm-highlight-ring",
          isHovered && "gm-highlight-ring",
          dropOver && "ring-2 ring-primary/70",
          data.dimmed && "opacity-40 saturate-50",
          selected && "gm-selected-ring",
          data.symlink?.broken && "ring-1 ring-amber-400/60",
        )}
        style={{ height: cardHeight, background: cardBg, ...inkVars }}
      >
        <TagRing tags={tags} tagIds={nodeTagIds} selected={!!selected} width={width} height={height} />
        {selected && (
          <NodeResizer
            minWidth={180}
            minHeight={120}
            isVisible={!!selected}
            shouldResize={() => true}
            /* Arm/disarm the resize recorder: React Flow re-measures a card on
               any content change (a rename wraps the label), and only a real
               handle drag may be recorded as an undoable resize. */
            onResizeStart={() => beginResizeGesture(id)}
            onResizeEnd={() => endResizeGesture()}
            /* Line stays draggable but invisible: the themed select ring is
               the single visible ring on a selected folder card. */
            lineClassName="!border-transparent"
            handleClassName="!h-2 !w-2 !rounded-full gm-resizer-handle"
          />
        )}

        <Handle
          type="target"
          position={target}
          id={`target-${target}`}
          isConnectable
          onClick={(e) => {
            if (e.ctrlKey || e.metaKey) {
              useGraphStore.getState().removeEdgesFromHandle(id, "target");
            }
          }}
          className="!h-2 !w-2 !rounded-full !border-2 !border-white/60 !bg-fewer-handle"
        />

        <FolderContextMenu
          nodeId={id}
          nodeLabel={data.label}
          nodePath={data.path}
          nodeWebUrl={data.webUrl}
        >
          {/*
           * Wrap the entire card body in the folder context menu so right-clicking
           * anywhere on the folder (header, child list, or footer) opens it.
           * Child entries have their own nested context menus which take precedence.
           */}
          <div className="flex flex-col flex-1 min-h-0">
            <div
              className={cn(
                "flex items-center gap-2 rounded-t-xl border-b border-fewer-folder-border px-3 py-2",
                "bg-fewer-folder-bg",
              )}
              style={{ background: cardBg }}
            >
              <DragGrip nodeId={id} label={data.label} />
              <div
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-fewer-folder-bg text-fewer-folder-icon"
              >
                <NodeIcon
                  type={data.type}
                  category={data.category}
                  isRoot={data.isRoot}
                  symlink={data.symlink}
                isArchive={data.isArchive}
                  className="h-4 w-4"
                />
              </div>
              <div className="flex min-w-0 flex-1 flex-col">
                {isRenaming && renameSource === "canvas" ? (
                  <RenameInput
                    initialValue={data.extension ? `${data.label}.${data.extension}` : data.label}
                    onCommit={handleRename}
                    onCancel={() => useGraphStore.getState().setRenamingId(null)}
                  />
                ) : (
                  <span
                    className="truncate text-sm font-semibold text-fewer-folder-text"
                    title={data.label}
                  >
                    {data.label}
                  </span>
                )}
                <span
                  className="truncate text-2xs text-fewer-folder-subtle-text"
                  title={data.path}
                >
                  {data.path}
                </span>
                {data.symlink && <SymlinkBadge info={data.symlink} className="shrink-0" />}
              </div>
              {nodeTagIds.length > 0 && (
                <TagDots tags={tags} tagIds={nodeTagIds} className="shrink-0 ml-1" />
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  useGraphStore.getState().toggleCollapseForLeaf(scope.leafId, id);
                }}
                onPointerDown={(e) => e.stopPropagation()}
                className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-fewer-folder-subtle-text transition-colors hover:bg-fewer-folder-subtle-text/10 nodrag"
                title={isCollapsed ? "Expand folder" : "Collapse folder"}
                aria-label={isCollapsed ? "Expand folder" : "Collapse folder"}
              >
                <ChevronRight className={cn("h-4 w-4 transition-transform duration-150", !isCollapsed && "rotate-90")} />
              </button>
            </div>
<div
              ref={setChildListEl}
              className="overflow-y-auto p-1.5 nowheel flex-1 min-h-0"
              onWheel={(e) => { e.stopPropagation(); }}
            >
              {children.length === 0 ? (
                <div className="px-2 py-3 text-center text-xs text-fewer-text-subtle">
                  Empty folder
                </div>
              ) : (
                <div
                  style={{ height: `${virtual.totalHeight}px`, position: "relative" }}
                >
                  <div
                    style={{ transform: `translateY(${virtual.offsetY}px)` }}
                  >
                    {children.slice(virtual.startIndex, virtual.endIndex).map((child) => (
                      <ChildEntry key={child.id} child={child} />
                    ))}
                  </div>
                </div>
              )}
            </div>
<div
              className="flex items-center justify-between rounded-b-xl border-t border-fewer-folder-border px-3 py-1.5 text-2xs text-fewer-folder-subtle-text bg-fewer-folder-bg"
              style={{ background: cardBg }}
            >
              <span className="flex items-center gap-1.5">
                <span>{plural(childCount, "item")}</span>
                {folderBytes > 0 && (
                  <>
                    <span className="opacity-50">·</span>
                    <span data-testid="folder-bytes" className="tabular-nums">
                      {formatSize(folderBytes)}
                    </span>
                  </>
                )}
              </span>
              {hiddenChildCount > 0 && (
                <span className="rounded bg-fewer-folder-subtle-text/15 px-1 py-px text-2xs text-fewer-folder-subtle-text">
                  {hiddenChildCount} hidden
                </span>
              )}
            </div>
          </div>
        </FolderContextMenu>

        <Handle
          type="source"
          position={source}
          id={`source-${source}`}
          isConnectable
          onClick={(e) => {
            if (e.ctrlKey || e.metaKey) {
              useGraphStore.getState().removeEdgesFromHandle(id, "source");
            }
          }}
          className="!h-2 !w-2 !rounded-full !border-2 !border-white/60 !bg-fewer-handle"
        />
      </div>
    );
  }

  // ---------- FILE CARD ----------
  return (
    <FileEntryContextMenu
      nodeId={id}
      nodeLabel={data.label}
      onDelete={() => deleteNodes([id])}
      showOpenFile={
        dataSource === "directory" && !data.isArchive && isLocalClient()
      }
      nodePath={data.path}
      nodeWebUrl={data.webUrl}
    >
      <div
        className={cn(
          "group relative flex items-center gap-3 w-full rounded-xl border backdrop-blur-xl gm-node-hover",
          "cursor-context-menu",
          "bg-fewer-file-bg border-fewer-file-border text-fewer-file-text shadow-node-file",
          data.highlighted && "gm-highlight-ring",
          isHovered && "gm-highlight-ring",
          data.dimmed && "opacity-40 saturate-50",
          selected && "gm-selected-ring",
          data.symlink?.broken && "ring-1 ring-amber-400/60",
        )}
        style={{ background: cardBg, ...inkVars }}
      >
        <TagRing tags={tags} tagIds={nodeTagIds} selected={!!selected} width={width} height={height} />
        <Handle
          type="target"
          position={target}
          id={`target-${target}`}
          isConnectable
          onClick={(e) => {
            if (e.ctrlKey || e.metaKey) {
              useGraphStore.getState().removeEdgesFromHandle(id, "target");
            }
          }}
          className="!h-2 !w-2 !rounded-full !border-2 !border-white/60 !bg-fewer-handle"
        />

        <DragGrip nodeId={id} label={data.label} />
        <div
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-fewer-file-icon"
        >
          <NodeIcon
            type={data.type}
            category={data.category}
            isRoot={data.isRoot}
            symlink={data.symlink}
            isArchive={data.isArchive}
            className="h-5 w-5"
          />
        </div>

        <div className="flex min-w-0 flex-1 flex-col">
          {isRenaming && renameSource === "canvas" ? (
            <RenameInput
              initialValue={data.extension ? `${data.label}.${data.extension}` : data.label}
              onCommit={handleRename}
              onCancel={() => useGraphStore.getState().setRenamingId(null)}
            />
          ) : (
            <span
              className="truncate text-sm font-semibold text-fewer-file-text"
              title={data.label}
            >
              {data.label}
            </span>
          )}
          <div className="flex items-center gap-2 text-2xs text-fewer-file-subtle-text">
            {data.symlink && <SymlinkBadge info={data.symlink} className="normal-case tracking-normal" />}
            <span className="shrink-0">{data.extension ? `.${data.extension}` : "file"}</span>
            {data.frames ? (
              <>
                <span className="opacity-50">·</span>
                <span className="shrink-0" title={frameTooltip(data.frames)}>
                  {frameBadgeText(data.frames)}
                </span>
              </>
            ) : null}
            {data.size ? (
              <>
                <span className="opacity-50">·</span>
                <span>{formatSize(data.size)}</span>
              </>
            ) : null}
          </div>
        </div>

        {nodeTagIds.length > 0 && (
          <div className="shrink-0 pr-2">
            <TagDots tags={tags} tagIds={nodeTagIds} className="" />
          </div>
        )}

        <Handle
          type="source"
          position={source}
          id={`source-${source}`}
          isConnectable
          onClick={(e) => {
            if (e.ctrlKey || e.metaKey) {
              useGraphStore.getState().removeEdgesFromHandle(id, "source");
            }
          }}
          className="!hidden !h-2 !w-2 !rounded-full !border-2 !border-white/60 !bg-fewer-handle"
        />
      </div>
    </FileEntryContextMenu>
  );
}

export const CustomNode = memo(CustomNodeImpl);
export { RenameInput };

