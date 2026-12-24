"use client";

import { useMemo, useState } from "react";
import { useGraphStore } from "@/store/graphStore";
import { formatSize } from "@/lib/fewer/nodeDisplay";
import { hasDiskSizes, rollupBytes } from "@/lib/fewer/diskUsage";
import { Folder, File as FileIcon, HardDrive } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { SlidingToggle } from "@/components/ui/sliding-toggle";
import { cn } from "@/lib/utils";
import { useActiveLeaf } from "@/hooks/use-active-leaf";

/**
 * Disk Usage pane (T-291): where the bytes are, ranked, plus the switch that
 * turns the overlay on the canvas (folder cards sized by their subtree bytes
 * and labelled with them).
 *
 * Reads the one rollup in diskUsage.ts and the same store flag the canvas,
 * context menu and export read, so nothing here can disagree with the cards.
 */

type Scope = "folders" | "files";
const TOP_ROWS = 25;

const SCOPE_OPTIONS = [
  { value: "folders", label: "Folders" },
  { value: "files", label: "Files" },
];

export function DiskUsagePanel() {
  const nodes = useGraphStore((s) => s.nodes);
  const edges = useGraphStore((s) => s.edges);
  const sizing = useGraphStore((s) => s.diskUsageSizing);
  const setSizing = useGraphStore((s) => s.setDiskUsageSizing);
  const activeLeaf = useActiveLeaf();
  const hiddenIds = useMemo(
    () => new Set(activeLeaf?.resolved.hiddenIds ?? []),
    [activeLeaf?.resolved.hiddenIds],
  );

  const [scope, setScope] = useState<Scope>("folders");
  const [showAll, setShowAll] = useState(false);

  const sizes = useMemo(() => hasDiskSizes(nodes), [nodes]);
  const rollup = useMemo(() => rollupBytes(nodes, edges), [nodes, edges]);

  // Total bytes of the graph is what each row's bar is a share of.
  const totalBytes = useMemo(() => {
    let total = 0;
    for (const n of nodes) {
      if (n.data.type !== "folder") total += Math.max(0, n.data.size ?? 0);
    }
    return total;
  }, [nodes]);

  const rows = useMemo(() => {
    const out: { id: string; label: string; path: string; bytes: number }[] = [];
    for (const n of nodes) {
      if (scope === "folders" ? n.data.type !== "folder" : n.data.type !== "file") continue;
      const bytes = scope === "folders" ? rollup.get(n.id) ?? 0 : Math.max(0, n.data.size ?? 0);
      if (bytes <= 0) continue;
      out.push({ id: n.id, label: n.data.label, path: n.data.path, bytes });
    }
    out.sort((a, b) => b.bytes - a.bytes);
    return out;
  }, [nodes, rollup, scope]);

  if (nodes.length === 0) {
    return (
      <p className="text-xs leading-relaxed text-muted-foreground/70">
        Open a graph to see disk usage.
      </p>
    );
  }

  const visible = showAll ? rows : rows.slice(0, TOP_ROWS);

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-border/40 bg-card/40 p-3">
        <div className="flex items-center gap-1.5 text-2xs text-muted-foreground">
          <HardDrive className="h-3 w-3" /> Total size
        </div>
        <div className="mt-0.5 text-lg font-bold tabular-nums">
          {sizes ? formatSize(totalBytes) : "No sizes"}
        </div>
        {!sizes && (
          <div className="mt-1 text-2xs text-muted-foreground">
            This graph carries no file sizes (a pasted tree, script or edit-only
            graph). Import a folder, an archive or a public index to see disk
            usage.
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 rounded-xl border border-border/40 bg-card/40 p-2.5">
        <Label
          className={cn("text-xs font-medium", sizes ? "cursor-pointer" : "text-muted-foreground")}
          htmlFor="disk-usage-sizing"
        >
          Size cards by usage
        </Label>
        <Switch
          id="disk-usage-sizing"
          checked={!!sizing}
          disabled={!sizes}
          onCheckedChange={(v) => setSizing(v)}
          className="shrink-0"
        />
      </div>

      {sizes && (
        <div className="rounded-xl border border-border/40 bg-card/40 p-3">
          <div className="mb-2">
            <SlidingToggle
              options={SCOPE_OPTIONS}
              value={scope}
              onValueChange={(v) => { setScope(v as Scope); setShowAll(false); }}
            />
          </div>
          {rows.length === 0 ? (
            <p className="text-2xs text-muted-foreground">
              {scope === "folders" ? "No folder holds any bytes." : "No file reports a size."}
            </p>
          ) : (
            <div className="space-y-1">
              {visible.map((row) => {
                const pct = totalBytes > 0 ? (row.bytes / totalBytes) * 100 : 0;
                const Icon = scope === "folders" ? Folder : FileIcon;
                const hidden = hiddenIds.has(row.id);
                return (
                  <button
                    key={row.id}
                    type="button"
                    title={`${row.path} · ${formatSize(row.bytes)} (${pct.toFixed(1)}%)`}
                    onClick={() => {
                      const store = useGraphStore.getState();
                      store.setSelectedNodeIds([row.id]);
                      store.setZoomToNode(row.id);
                    }}
                    className={cn(
                      "block w-full space-y-1 rounded-md p-1 text-left transition-colors hover:bg-muted/40",
                      hidden && "opacity-50",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <Icon className="h-3.5 w-3.5 shrink-0 text-fewer-folder-icon" />
                        <span className="truncate font-medium">{row.label}</span>
                      </span>
                      <span className="shrink-0 tabular-nums text-muted-foreground">
                        {formatSize(row.bytes)}
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-muted/60">
                      <div
                        className="h-full rounded-full bg-fewer-folder-icon transition-[width] duration-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </button>
                );
              })}
              {!showAll && rows.length > TOP_ROWS && (
                <button
                  type="button"
                  onClick={() => setShowAll(true)}
                  className="w-full rounded-md px-1 py-1 text-2xs font-semibold text-primary hover:bg-primary/10"
                >
                  Show all {rows.length}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
