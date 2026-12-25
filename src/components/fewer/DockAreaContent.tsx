"use client";

import { useGraphStore } from "@/store/graphStore";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { FolderOpen, Trash2, FilePlus, FolderPlus } from "lucide-react";
import { SlidingToggle } from "@/components/ui/sliding-toggle";
import dynamic from "next/dynamic";
import { type AreaEditor, type PanelArea, AREA_EDITOR_LABELS } from "@/lib/fewer/panelLayout";
import { sectionMetaById } from "./sectionRegistry";
import { HiddenNodesPanel } from "./HiddenNodesPanel";
import { LayoutControls } from "./LayoutControls";
import { DiskUsagePanel } from "./DiskUsagePanel";
import { StatsPanel, SavedGraphsPanel, TagsPanel, RulesPanel, RecentlyDeletedPanel, GalleryPanel } from ".";
import { hasDiskSizes } from "@/lib/fewer/diskUsage";
import type { EdgeStyle } from "@/lib/fewer/types";
import { useActiveLeaf } from "@/hooks/use-active-leaf";

const GraphCanvasForArea = dynamic(
  () => import("./GraphCanvas").then((m) => m.GraphCanvas),
  { ssr: false },
);

/** Renders the section content or a secondary graph viewport for one dock area. */
export function DockAreaContent({ area }: { area: PanelArea }) {
  const isGraph = area.editor === "graph";

  // Live store selectors for availability checks
  const hiddenIds = useGraphStore((s) => s.hiddenIds);
  const nodes = useGraphStore((s) => s.nodes);
  const tier = useGraphStore((s) => s.tier);
  const clearedSnapshots = useGraphStore((s) => (s.clearedSnapshots?.length ?? 0) as number);
  const activeLeaf = useActiveLeaf();

  const storeSnapshot = {
    hiddenIds,
    nodes,
    tier,
    clearedSnapshots,
    activeLeafHiddenIds: activeLeaf?.resolved.hiddenIds.length ?? 0,
    // T-291: the Disk Usage pane is only meaningful on a graph that carries
    // file sizes; computed once here so the catalog's `available` stays cheap.
    hasSizes: hasDiskSizes(nodes),
  };
  const meta = sectionMetaById(area.editor);
  // Capability gate only (tier / sign-in): a panel the account can use always
  // opens here and shows its own empty state when there is nothing in it yet.
  const isAvailable = meta ? meta.available(storeSnapshot) : true;

  if (isGraph) {
    return (
      <div className="flex-1 min-h-0">
        <GraphCanvasForArea
          onOpenImport={() => { useGraphStore.getState().setSidebarOpen(true); }}
          onLoadSample={() => {}}
          leafId={area.id}
        />
      </div>
    );
  }

  if (!isAvailable) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-center px-4">
        {meta && <meta.icon className="h-8 w-8 text-muted-foreground/40 mb-2" />}
        <p className="text-xs text-muted-foreground">
          {meta?.title} unavailable
        </p>
      </div>
    );
  }

  return (
    <div data-leaf-scroll className="flex-1 min-h-0 p-3 flex flex-col min-w-0 overflow-y-auto overflow-x-hidden overscroll-contain gm-scroll">
      <SectionContent editor={area.editor} />
    </div>
  );
}

/** Maps an editor id to the correct section component. */
function SectionContent({ editor }: { editor: AreaEditor }) {
  switch (editor) {
    case "file":
      return <FileSection />;
    case "directories":
      return <SavedGraphsPanel onRequireAuth={() => useGraphStore.getState().setAuthOpen(true)} />;
    case "layout":
      return <LayoutSection />;
    case "edges":
      return <EdgesSection />;
    case "hidden":
      return <HiddenNodesPanel />;
    case "deleted":
      return <RecentlyDeletedPanel />;
    case "tags":
      return <TagsPanel />;
    case "rules":
      return <RulesPanel />;
    case "analytics":
      return <StatsPanel />;
    case "usage":
      return <DiskUsagePanel />;
    case "gallery":
      return <GalleryPanel />;
    default:
      return null;
  }
}

function LayoutSection() {
  const activeLeaf = useActiveLeaf();
  const setShowFiles = useGraphStore((s) => s.setShowFiles);

  const showFiles = activeLeaf?.resolved.showFiles ?? true;

  return (
    <div className="flex flex-col gap-3 w-full min-w-0">
      <LayoutControls />
      <div className="flex items-center justify-between rounded-lg border border-border/20 p-2.5 bg-card/5 w-full min-w-0">
        <Label className="text-xs font-medium cursor-pointer truncate">Show File Cards</Label>
        <Switch
          checked={showFiles}
          onCheckedChange={(v) => { if (activeLeaf) useGraphStore.getState().setFilesBulkForLeaf(activeLeaf.leafId, !v); else setShowFiles(v); }}
          className="shrink-0"
        />
      </div>
    </div>
  );
}

function EdgesSection() {
  const activeLeaf = useActiveLeaf();
  const updateViewSettings = useGraphStore((s) => s.updateViewSettings);
  const edgeStyleGlobal = useGraphStore((s) => s.edgeStyle);
  const edgeStyle = activeLeaf?.resolved.edgeStyle ?? edgeStyleGlobal;
  const edgeStyleTarget = activeLeaf?.leafId;

  const styles = [
    { value: "curved" as EdgeStyle, label: "Curved" },
    { value: "straight" as EdgeStyle, label: "Straight" },
    { value: "angled" as EdgeStyle, label: "Angled" },
  ];
  return (
    <div className="flex flex-col gap-3 w-full min-w-0">
      <div className="space-y-1.5 w-full min-w-0">
        <Label className="text-xs font-medium text-muted-foreground">Style</Label>
        <SlidingToggle
          options={styles}
          value={edgeStyle}
          onValueChange={(v) => { if (edgeStyleTarget) updateViewSettings(edgeStyleTarget, { edgeStyle: v as EdgeStyle }); }}
        />
      </div>
    </div>
  );
}

function FileSection() {
  const nodes = useGraphStore((s) => s.nodes);
  const selectedNodeIds = useGraphStore((s) => s.selectedNodeIds);
  const deleteNodes = useGraphStore((s) => s.deleteNodes);
  const setClearCanvasConfirmOpen = useGraphStore((s) => s.setClearCanvasConfirmOpen);

  const handleAddNode = (type: "file" | "folder") => {
    const name = type === "file" ? "new-file.txt" : "New Folder";
    const newId = useGraphStore.getState().addStandaloneNode(name, type, { x: 1000, y: 600 });
    useGraphStore.getState().setRenamingId(newId);
    useGraphStore.getState().setZoomToNode(newId);
  };

  return (
    <div className="flex flex-col gap-3 w-full min-w-0">
      <Button
        className="w-full gap-2 text-sm font-semibold bg-primary text-primary-foreground hover:opacity-90 shadow-sm transition-transform active:scale-[0.98] min-w-0 h-10"
        onClick={() => useGraphStore.getState().setSidebarOpen(true)}
      >
        <FolderOpen className="h-4 w-4 shrink-0" />
        <span className="truncate">Import</span>
      </Button>
      <div className="flex items-center gap-1 w-full min-w-0">
        <Button variant="ghost" size="sm" className="flex-1 min-w-0 gap-1 text-xs text-muted-foreground hover:text-foreground justify-start px-2" onClick={() => handleAddNode("file")}>
          <FilePlus className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">File</span>
        </Button>
        <Button variant="ghost" size="sm" className="flex-1 min-w-0 gap-1 text-xs text-muted-foreground hover:text-foreground justify-start px-2" onClick={() => handleAddNode("folder")}>
          <FolderPlus className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Folder</span>
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Delete selection"
          title="Delete selection"
          className="h-8 w-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10 shrink-0 ml-auto"
          onClick={() => deleteNodes(selectedNodeIds)}
          disabled={selectedNodeIds.length === 0}
        >
          <Trash2 className="h-3.5 w-3.5 shrink-0" />
        </Button>
      </div>
      <Button
        variant="destructive"
        size="sm"
        className="w-full text-xs"
        onClick={() => setClearCanvasConfirmOpen(true)}
        disabled={nodes.length === 0}
      >
        Clear Canvas
      </Button>
    </div>
  );
}