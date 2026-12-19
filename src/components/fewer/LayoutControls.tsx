"use client";

import { useEffect, useState } from "react";
import { useGraphStore } from "@/store/graphStore";
import { Slider } from "@/components/ui/slider";
import type { SortDir, SortKey } from "@/lib/fewer/sorting";
import type { ViewSettings } from "@/lib/fewer/viewState";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { RefreshCw } from "lucide-react";
import { SlidingToggle } from "@/components/ui/sliding-toggle";
import { LayoutPicker } from "./LayoutPicker";
import { can } from "@/lib/fewer/tiers";
import { useActiveLeaf } from "@/hooks/use-active-leaf";
import { useToast } from "@/hooks/use-toast";

/**
 * The per-view layout body: orientation, sort key/direction, Crown Shyness,
 * Max Depth and Organize.
 *
 * One component behind two surfaces. These controls used to render only in the
 * dock area, and the dock area needs the panel workspace (Pro), so with the
 * Layout section left in the sidebar, which is the default, the per-view
 * controls were unreachable. Rendering the same body in both places keeps them
 * in step and puts them in the default UI.
 *
 * Everything resolves leaf-over-global: with a pane active the controls edit
 * THAT view, otherwise the global default (T-353, T-355).
 */
export function LayoutControls() {
  const activeLeaf = useActiveLeaf();
  const updateViewSettings = useGraphStore((s) => s.updateViewSettings);
  const organize = useGraphStore((s) => s.organize);
  const setSortKeyGlobal = useGraphStore((s) => s.setSortKey);
  const setSortDirGlobal = useGraphStore((s) => s.setSortDir);
  const setShynessScaleGlobal = useGraphStore((s) => s.setShynessScale);
  const directionGlobal = useGraphStore((s) => s.direction);
  const maxDisplayDepthGlobal = useGraphStore((s) => s.maxDisplayDepth);
  const setMaxDisplayDepth = useGraphStore((s) => s.setMaxDisplayDepth);
  const tier = useGraphStore((s) => s.tier);

  const direction = activeLeaf?.resolved.direction ?? directionGlobal;
  const sortKey = activeLeaf?.resolved.sortKey ?? "name";
  const sortDir = activeLeaf?.resolved.sortDir ?? "asc";
  const shyness = activeLeaf?.resolved.shynessScale ?? 1;
  // Depth is a filter the view can own too (T-355): 0 = unlimited, like Settings.
  const maxDepth = activeLeaf?.resolved.maxDisplayDepth ?? maxDisplayDepthGlobal;
  const { toast } = useToast();
  const [shynessPreview, setShynessPreview] = useState(shyness);
  useEffect(() => setShynessPreview(shyness), [shyness]);

  // A view that sorts or spaces differently re-derives its own layout, and its
  // hand-placed cards are dropped with organize(leaf): they were spaced for the
  // old order/intensity. Only that view re-flows, never the others.
  const applyLeafLayout = (patch: Partial<ViewSettings>) => {
    if (!activeLeaf) return false;
    updateViewSettings(activeLeaf.leafId, patch);
    organize(activeLeaf.leafId);
    return true;
  };
  const pickSort = (key: string) => {
    if (key === sortKey) return;
    if (!applyLeafLayout({ sortKey: key as SortKey })) setSortKeyGlobal(key as SortKey);
  };
  const pickSortDir = (dir: string) => {
    if (dir === sortDir) return;
    if (!applyLeafLayout({ sortDir: dir as SortDir })) setSortDirGlobal(dir as SortDir);
  };
  const commitShyness = (value: number) => {
    if (value === shyness) return;
    if (!applyLeafLayout({ shynessScale: value })) setShynessScaleGlobal(value);
  };

  return (
    <div className="flex flex-col gap-3 w-full min-w-0">
      <LayoutPicker
        direction={direction}
        onPick={(d) => {
          if (activeLeaf) updateViewSettings(activeLeaf.leafId, { direction: d });
          else useGraphStore.getState().setDirection(d);
        }}
        advancedModeEnabled={can("layoutOrientation", tier)}
      />
      <div className="space-y-1.5 w-full min-w-0">
        <Label className="text-xs font-medium text-muted-foreground">Sort</Label>
        <SlidingToggle
          options={[{ value: "name", label: "Name" }, { value: "size", label: "Size" }, { value: "type", label: "Type" }]}
          value={sortKey}
          onValueChange={pickSort}
        />
        <SlidingToggle
          options={[{ value: "asc", label: "Asc" }, { value: "desc", label: "Desc" }]}
          value={sortDir}
          onValueChange={pickSortDir}
        />
      </div>
      <div className="space-y-1.5 w-full min-w-0">
        <div className="flex items-center justify-between">
          <Label className="text-xs font-medium text-muted-foreground">Crown Shyness</Label>
          <span className="text-xs font-mono tabular-nums text-foreground/80">{shynessPreview.toFixed(1)}×</span>
        </div>
        <Slider
          value={[shynessPreview]}
          onValueChange={([v]) => setShynessPreview(v)}
          onValueCommit={([v]) => commitShyness(v)}
          min={0}
          max={3}
          step={0.1}
          aria-label="Crown shyness intensity"
        />
      </div>
      <div className="space-y-1.5 w-full min-w-0">
        <div className="flex items-center justify-between">
          <Label className="text-xs font-medium text-muted-foreground">Max Depth</Label>
          <span className="text-xs font-mono tabular-nums text-foreground/80">
            {maxDepth === 0 ? "Unlimited" : `${maxDepth} lvl`}
          </span>
        </div>
        <Slider
          value={[maxDepth]}
          onValueChange={([v]) => setMaxDisplayDepth(v, activeLeaf?.leafId)}
          min={0}
          max={10}
          step={1}
          aria-label="Maximum display depth in this view"
        />
      </div>
      <Button
        size="sm"
        className="w-full gap-2 border-border/60 text-xs font-semibold min-w-0"
        onClick={() => {
          useGraphStore.getState().organizeAll();
          toast({ title: "Graph organized" });
        }}
      >
        <RefreshCw className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">Organize</span>
      </Button>
    </div>
  );
}
