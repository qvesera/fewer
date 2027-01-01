"use client";

import { useEffect, useState } from "react";
import { useGraphStore } from "@/store/graphStore";
import { Slider } from "@/components/ui/slider";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { ChevronDown, RefreshCw } from "lucide-react";
import { SlidingToggle } from "@/components/ui/sliding-toggle";
import { LayoutPicker } from "./LayoutPicker";
import { can } from "@/lib/fewer/tiers";
import type { EdgeStyle } from "@/lib/fewer/types";
import { useLayoutSettings } from "@/hooks/use-layout-settings";
import { useToast } from "@/hooks/use-toast";

/**
 * The per-view layout body: orientation, connection style, sort key/direction,
 * Crown Shyness, Max Depth and Organize.
 *
 * One component behind two surfaces. These controls used to render only in the
 * dock area, and the dock area needs the panel workspace (Pro), so with the
 * Layout section left in the sidebar, which is the default, the per-view
 * controls were unreachable. Rendering the same body in both places keeps them
 * in step and puts them in the default UI.
 *
 * Connection Style lives here too (T-411): it was its own section for one
 * three-option toggle, and it follows the same focused-pane rule.
 *
 * Everything resolves leaf-over-global through useLayoutSettings, the same hook
 * the command palette's setting strip calls (T-365): with a pane active the
 * controls edit THAT view, otherwise the global default (T-353, T-355).
 */
export function LayoutControls() {
  const { values, actions } = useLayoutSettings();
  const { direction, edgeStyle, sortKey, sortDir, shynessScale: shyness, maxDisplayDepth: maxDepth } = values;
  const tier = useGraphStore((s) => s.tier);
  const { toast } = useToast();
  const [shynessPreview, setShynessPreview] = useState(shyness);
  useEffect(() => setShynessPreview(shyness), [shyness]);
  // ponytail: the fold state is per mount, not persisted. A reload re-folds it.
  // Persist it only if the remembered state is asked for.
  const [more, setMore] = useState(false);

  return (
    <div className="flex flex-col gap-3 w-full min-w-0" data-tutorial="layout">
      <LayoutPicker
        direction={direction}
        onPick={(d) => actions.setDirection(d)}
        advancedModeEnabled={can("layoutOrientation", tier)}
      />
      <div className="space-y-1.5 w-full min-w-0">
        <Label className="text-xs font-medium text-muted-foreground">Connection Style</Label>
        <SlidingToggle
          options={[
            { value: "curved", label: "Curved" },
            { value: "straight", label: "Straight" },
            { value: "angled", label: "Angled" },
          ]}
          value={edgeStyle}
          onValueChange={(style) => actions.setEdgeStyle(style as EdgeStyle)}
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
      {/* The three tuning controls stay one click away: a beginner sees
          direction, connection style and Organize first. */}
      <button
        type="button"
        onClick={() => setMore((v) => !v)}
        aria-expanded={more}
        data-tutorial="layout-more"
        className="flex w-full items-center gap-1.5 rounded-lg px-1 py-1 text-2xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${more ? "rotate-180" : ""}`} />
        More options
      </button>
      {more && (
        <div className="flex flex-col gap-3 w-full min-w-0">
          <div className="space-y-1.5 w-full min-w-0">
            <Label className="text-xs font-medium text-muted-foreground">Sort</Label>
            <SlidingToggle
              options={[{ value: "name", label: "Name" }, { value: "size", label: "Size" }, { value: "type", label: "Type" }]}
              value={sortKey}
              onValueChange={(key) => actions.setSortKey(key as Parameters<typeof actions.setSortKey>[0])}
            />
            <SlidingToggle
              options={[{ value: "asc", label: "Asc" }, { value: "desc", label: "Desc" }]}
              value={sortDir}
              onValueChange={(dir) => actions.setSortDir(dir as Parameters<typeof actions.setSortDir>[0])}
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
              onValueCommit={([v]) => actions.setShynessScale(v)}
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
              onValueChange={([v]) => actions.setMaxDisplayDepth(v)}
              min={0}
              max={10}
              step={1}
              aria-label="Maximum display depth in this view"
            />
          </div>
        </div>
      )}
    </div>
  );
}

