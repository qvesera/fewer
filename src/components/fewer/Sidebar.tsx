"use client";

import { useMemo, useEffect, useRef } from "react";
import { useGraphStore } from "@/store/graphStore";
import { useGraphData, useLayoutConfig, useUiState, useViewState, useDialogState, useStoreActions } from "@/store/hooks";
import { Button } from "@/components/ui/button";
import {
  FolderOpen,
  Trash2,
  Layers,
  HardDrive,
  SlidersHorizontal,
  FilePlus,
  FolderPlus,
  EyeOff,
  Tag as TagIcon,
  Workflow,
  PanelLeft,
  PanelRight,
  Sparkles,
  CirclePlay,
} from "lucide-react";
import { defaultDirection } from "@/store/slices/layoutSlice";
import { CollapsibleSection, AnimatedConditional } from "./CollapsibleSection";
import { HiddenNodesPanel } from "./HiddenNodesPanel";
import { LayoutControls } from "./LayoutControls";
import { StatsPanel, SavedPanel, TagsPanel, RulesPanel } from ".";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { sectionsDockedInTree } from "@/lib/fewer/panelTree";
import type { AreaEditor } from "@/lib/fewer/panelLayout";
import { useActiveLeaf } from "@/hooks/use-active-leaf";
import { NON_DOCKABLE_SECTIONS } from "./sectionRegistry";
import { startSectionDrag } from "./SectionDragLayer";
import { can } from "@/lib/fewer/tiers";
import { FEWER_OPEN_TUTORIAL_GOALS } from "@/lib/fewer/tutorial";
import { moveSection } from "@/lib/fewer/sidebarOrder";
import { useReorderAnimation } from "@/hooks/use-reorder-animation";

interface SidebarProps {
  onOpenDirectory: () => void;
  onRequireAuth: () => void;
  /** Loads the sample graph; shown in the first-run card when provided. */
  onLoadSample?: () => void;
}

export function Sidebar({ onOpenDirectory, onRequireAuth, onLoadSample }: SidebarProps) {
  const { toast } = useToast();
  const activeLeaf = useActiveLeaf();
  const { nodes, edges, hiddenIds } = useGraphData();
  const { direction } = useLayoutConfig();
  const { selectedNodeIds } = useUiState();
  const { panelTree } = useViewState();
  const { sidebarSide, setSidebarSide, setClearCanvasConfirmOpen } = useDialogState();
  const { setDirection, deleteNodes } = useStoreActions();
  const tags = useGraphStore((s) => s.tags);
  const ruleSets = useGraphStore((s) => s.ruleSets) as { rules: unknown[] }[];
  const hiddenPanelExpandTrigger = useGraphStore((s) => s.hiddenPanelExpandTrigger);
  const rulesPanelExpandTrigger = useGraphStore((s) => s.rulesPanelExpandTrigger);
  const savedGraphsExpandTrigger = useGraphStore((s) => s.savedGraphsExpandTrigger);
  const sidebarOrder = useGraphStore((s) => s.sidebarOrder);
  const setSidebarOrder = useGraphStore((s) => s.setSidebarOrder);
  const tutorialDismissed = useGraphStore((s) => s.tutorialDismissed);
  const tier = useGraphStore((s) => s.tier);

  const startTour = () => window.dispatchEvent(new Event("fewer-restart-tutorial"));
  const openGoals = () => window.dispatchEvent(new Event(FEWER_OPEN_TUTORIAL_GOALS));

  // Section ids currently docked in an area: these get hidden from sidebar
  const dockedIds = useMemo(() => sectionsDockedInTree(panelTree), [panelTree]);

  const dirRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (savedGraphsExpandTrigger > 0) {
      dirRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [savedGraphsExpandTrigger]);

  const animateReorder = useReorderAnimation();

  useEffect(() => {
    if (!can("layoutOrientation", tier) && (direction === "BT" || direction === "RL")) {
      setDirection("TB");
    }
  }, [tier, direction, setDirection]);

  // On first client mount, apply the responsive default layout direction
  // (LR on screens <1.5k, TB otherwise). The store starts as "TB" for an
  // isomorphic SSR/hydration match, so this picks the right orientation here.
  // Skip when a graph is already loaded (e.g. a shared URL) so a load's own
  // direction is never clobbered.
  useEffect(() => {
    const def = defaultDirection();
    if (def !== "TB" && useGraphStore.getState().nodes.length === 0) {
      setDirection(def);
    }
  }, []);

  // Drag handle factory: grip renders for all tiers (reorder always works);
  // dock behavior is gated inside SectionDragLayer via can("panelWorkspace", tier).
  const dragProps = (id: AreaEditor): { dragHandleProps: React.HTMLAttributes<HTMLButtonElement> } | undefined =>
    NON_DOCKABLE_SECTIONS.has(id) || dockedIds.has(id)
      ? undefined
      : {
          dragHandleProps: {
            onPointerDown: (e: React.PointerEvent) => startSectionDrag(id, e),
            "aria-label": can("panelWorkspace", tier) ? `Reorder or dock ${id}` : `Reorder ${id}`,
            onKeyDown: (e: React.KeyboardEvent) => {
              if (!e.altKey) return;
              const dir = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
              if (dir === 0) return;
              e.preventDefault();
              const current = useGraphStore.getState().sidebarOrder;
              const idx = current.indexOf(id);
              if (idx === -1) return;
              const next = moveSection(current, id, idx + dir);
              if (next !== current) animateReorder(() => useGraphStore.getState().setSidebarOrder(next));
            },
          },
        };

  const handleAddNode = (type: "file" | "folder") => {
    const selectedFolderId = selectedNodeIds.length === 1
      ? nodes.find((n) => n.id === selectedNodeIds[0] && n.data.type === "folder")?.id
      : undefined;
    const name = type === "file" ? "new-file.txt" : "New Folder";
    const newId = selectedFolderId
      ? useGraphStore.getState().addNode(selectedFolderId, name, type)
      : useGraphStore.getState().addStandaloneNode(name, type, { x: 1000, y: 600 });
    useGraphStore.getState().setRenamingId(newId);
    useGraphStore.getState().setZoomToNode(newId);
    toast({
      title: type === "folder" ? "Folder added" : "File added",
      description: selectedFolderId ? `"${name}" added to folder` : `"${name}" added to canvas`,
    });
  };

  // Build section nodes keyed by id, then render in sidebarOrder
  const sections: Record<string, React.ReactNode> = {};
  const ruleCount = ruleSets.reduce((n, s) => n + s.rules.length, 0);

  if (!dockedIds.has("file")) {
    sections.file = (
      <CollapsibleSection
        title="Files & Import"
        icon={HardDrive}
        defaultOpen
        info="Import a folder, an archive, a link or a GitHub repo, add a single file or folder card by hand, clear the canvas, or reopen a recent folder."
        {...dragProps("file")}
      >
        <div className="space-y-2.5 w-full min-w-0">
          <Button className="w-full gap-2 text-sm font-semibold bg-primary text-primary-foreground hover:opacity-90 shadow-sm transition-transform active:scale-[0.96] min-w-0 h-10" onClick={onOpenDirectory}>
            <FolderOpen className="h-4 w-4 shrink-0" />
            <span className="truncate">Import</span>
          </Button>
          <div className="flex items-center gap-1 pt-1 border-t border-border/20 w-full min-w-0">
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
              onClick={() => {
                deleteNodes(selectedNodeIds);
                toast({
                  title: "Deleted",
                  description: `${selectedNodeIds.length} item${selectedNodeIds.length === 1 ? "" : "s"} removed`,
                });
              }}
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
      </CollapsibleSection>
    );
  }

  if (!dockedIds.has("directories")) {
    sections.directories = (
      <div ref={dirRef}>
        <CollapsibleSection
          title="Saved"
          icon={FolderOpen}
          forceOpen={savedGraphsExpandTrigger}
          info="Everything you kept, in one place: your saved graphs (save, reopen, rename, share, delete), the community gallery of public graphs and themes, and the canvases you cleared on this device (Recently Deleted)."
          {...dragProps("directories")}
        >
          <SavedPanel onRequireAuth={onRequireAuth} focusTrigger={savedGraphsExpandTrigger} />
        </CollapsibleSection>
      </div>
    );
  }

  if (!dockedIds.has("layout")) {
    sections.layout = (
      <CollapsibleSection
        title="Layout"
        icon={SlidersHorizontal}
        info="How the tree flows and orders: vertical (top to bottom), horizontal (left to right), upward or reverse, how connections are drawn (curved, straight or angled), plus the sort order, Crown Shyness spacing and display depth. With several panes open these edit the focused pane only. Organize re-runs the layout with the spacing you have set."
        {...dragProps("layout")}
      >
        <LayoutControls />
      </CollapsibleSection>
    );
  }

  if (can("tags", tier) && !dockedIds.has("tags") && nodes.length > 0) {
    sections.tags = (
      <CollapsibleSection
        title="Tags"
        icon={TagIcon}
        badge={tags.length > 0 ? String(tags.length) : undefined}
        defaultOpen={false}
        info="Tag cards to group work across folders. Click a tag to filter the canvas; add, rename, recolour or delete tags here."
        {...dragProps("tags")}
      >
        <TagsPanel />
      </CollapsibleSection>
    );
  }

  // T-272: automation rules. Pro, like tags, because a rule can tag cards.
  if (can("rules", tier) && !dockedIds.has("rules")) {
    sections.rules = (
      <CollapsibleSection
        title="Rules"
        icon={Workflow}
        badge={ruleCount > 0 ? String(ruleCount) : undefined}
        forceOpen={rulesPanelExpandTrigger}
        defaultOpen={false}
        info="If a card matches a rule, tag it or move it into a folder. Rules are saved to your account and run on this graph when you ask."
        {...dragProps("rules")}
      >
        <RulesPanel />
      </CollapsibleSection>
    );
  }

  if (!dockedIds.has("analytics")) {
    sections.analytics = (
      <AnimatedConditional show={nodes.length > 0} delay={100}>
        <CollapsibleSection
          title="Graph Stats"
          icon={Layers}
          defaultOpen={false}
          info="What is on the canvas right now and where the bytes are: folders and files, cards by type and tag (click one to filter the focused pane), and the disk-usage ranking with the switch that sizes folder cards by it."
          {...dragProps("analytics")}
        >
          <StatsPanel />
        </CollapsibleSection>
      </AnimatedConditional>
    );
  }

  // ponytail: resolved.hiddenIds already includes file ids when files are
  // bulk-hidden (computeEffectiveHidden adds allFileIds) or when global
  // showFiles=false (setShowFiles adds fileIds to hiddenIds), adding
  // fileCount here double-counted every hidden file (30 files -> badge 60).
  if (!dockedIds.has("hidden")) {
    const viewHidden = activeLeaf ? activeLeaf.resolved.hiddenIds.length > 0 : hiddenIds.length > 0;
    const viewFiltersFiles = activeLeaf ? !activeLeaf.resolved.showFiles : false;
    const hiddenCount = activeLeaf ? activeLeaf.resolved.hiddenIds.length : hiddenIds.length;
    if (viewHidden || viewFiltersFiles) {
      sections.hidden = (
        <CollapsibleSection
          title="Hidden Cards"
          icon={EyeOff}
          badge={String(hiddenCount)}
          forceOpen={hiddenPanelExpandTrigger}
          defaultOpen
          info="Cards hidden from this view. Search them, reveal one at a time, or Reveal All to bring them back."
          {...dragProps("hidden")}
        >
          <HiddenNodesPanel />
        </CollapsibleSection>
      );
    }
  }

  // T-383: cleared canvases kept on this device (IndexedDB) live in the Saved
  // section's Recently Deleted tab (T-412), next to the saved graphs and the
  // gallery, so there is no separate section for them.
  //
  // Only sections that will actually paint count toward the sidebar list. Graph
  // Stats keeps its AnimatedConditional mount but is left out until there is a
  // graph to summarize.
  const orderedIds = sidebarOrder.filter((id) => {
    if (!sections[id]) return false;
    if (id === "analytics") return nodes.length > 0;
    return true;
  });
  const renderSection = (id: AreaEditor) => (
    <div key={id} data-section-id={id}>{sections[id]}</div>
  );
  const showQuickStart = nodes.length === 0 && tutorialDismissed;

  return (
    <aside
      className={cn(
        "gm-glass gm-aurora flex h-full w-full min-w-0 flex-col overflow-hidden p-3",
        sidebarSide === "left" ? "border-r border-border/30" : "border-l border-border/30",
      )}
    >
      {/* Side toggle */}
      <div className="flex items-center justify-end shrink-0 pb-1">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" className="h-8 w-8 min-hit text-muted-foreground hover:text-foreground" onClick={() => setSidebarSide(sidebarSide === "left" ? "right" : "left")} title={`Move sidebar to ${sidebarSide === "left" ? "right" : "left"} side`}>
              {sidebarSide === "left" ? <PanelRight className="h-3.5 w-3.5" /> : <PanelLeft className="h-3.5 w-3.5" />}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top" className="text-xs">Move sidebar to {sidebarSide === "left" ? "right" : "left"}</TooltipContent>
        </Tooltip>
      </div>

      <div data-sidebar-sections className="flex-1 flex flex-col gap-3 overflow-y-auto overflow-x-hidden pr-0.5 gm-scroll w-full min-w-0">
        {showQuickStart && (
          <div data-quick-start className="w-full min-w-0 rounded-xl border border-primary/30 bg-primary/5 p-3">
            <p className="text-xs font-semibold text-foreground">Start here</p>
            <p className="pt-1 text-2xs leading-relaxed text-muted-foreground">
              Open a folder to see its tree, or try the sample first.
            </p>
            <div className="flex flex-col gap-1.5 pt-2.5">
              <Button size="sm" className="w-full gap-1.5 text-xs" onClick={onOpenDirectory} data-tutorial="import">
                <FolderOpen className="h-3.5 w-3.5" /> Import a folder
              </Button>
              {onLoadSample && (
                <Button size="sm" variant="outline" className="w-full gap-1.5 text-xs" onClick={onLoadSample} data-tutorial="sample-button">
                  <Sparkles className="h-3.5 w-3.5" /> Load sample
                </Button>
              )}
              <Button size="sm" variant="ghost" className="w-full gap-1.5 text-xs text-muted-foreground" onClick={startTour}>
                <CirclePlay className="h-3.5 w-3.5" /> Take the tour
              </Button>
              <Button size="sm" variant="ghost" className="w-full gap-1.5 text-xs text-muted-foreground" onClick={openGoals}>
                <Sparkles className="h-3.5 w-3.5" /> What else I can do
              </Button>
            </div>
          </div>
        )}
        {orderedIds.map((id) => renderSection(id))}
        {!showQuickStart && (
          <div className="mt-1 flex flex-col items-stretch gap-0.5">
            <button
              type="button"
              onClick={startTour}
              className="flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-2xs text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <CirclePlay className="h-3.5 w-3.5" /> New here? Take the tour
            </button>
            <button
              type="button"
              onClick={openGoals}
              className="flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-2xs text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" /> What else I can do
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
