"use client";

import { useMemo, useState } from "react";
import { useGraphStore } from "@/store/graphStore";
import { computeStats, formatBytes } from "@/lib/fewer/stats";
import { formatSize } from "@/lib/fewer/nodeDisplay";
import { hasDiskSizes, rollupBytes } from "@/lib/fewer/diskUsage";
import { Folder, HardDrive, File as FileIcon, Link2 } from "lucide-react";
import { CATEGORY_META, FILE_CATEGORIES } from "@/lib/fewer/categoryMeta";
import type { FileCategory } from "@/lib/fewer/types";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { SlidingToggle } from "@/components/ui/sliding-toggle";
import { cn } from "@/lib/utils";
import { useActiveLeaf } from "@/hooks/use-active-leaf";
import { can } from "@/lib/fewer/tiers";

/**
 * Graph Stats pane (T-411): what is on the canvas and where the bytes are.
 *
 * Three cards, top to bottom:
 * 1. Summary: Total size, Folders, Files, Symlinks and the "Showing X of Y"
 *    filter line.
 * 2. The tabbed block: the "Size cards by usage" switch over a three-way
 *    toggle (Folders | Files | Categories). Folders and Files rank by bytes;
 *    Categories holds the By category and By tag rows, which filter the
 *    focused pane when clicked.
 * 3. Selected / Hidden.
 *
 * Every filter read here comes from the focused pane's RESOLVED view (T-355):
 * the active state, Clear buttons, "Filtering" badges and the "showing X of Y"
 * line follow the pane the canvas is painting, not the store's default layer,
 * which a pane override replaces.
 *
 * Sizes: `stats` counts the whole graph, `visible` counts what the pane is
 * showing right now (its resolved hidden set), and the disk-usage ranking reads
 * the one rollup in diskUsage.ts so nothing here can disagree with the cards.
 */

type Tab = "folders" | "files" | "categories";
const TOP_ROWS = 25;

const TAB_OPTIONS = [
  { value: "folders", label: "Folders" },
  { value: "files", label: "Files" },
  { value: "categories", label: "Categories" },
];

/** "12" when nothing is hidden, "7 of 12" while a filter or hide layer is on. */
function CountPair({ visible, total, className }: { visible: number; total: number; className?: string }) {
  return (
    <span className={cn("shrink-0 tabular-nums text-muted-foreground", className)}>
      {visible === total ? total : `${visible} of ${total}`}
    </span>
  );
}

function ShareBar({ pct, className }: { pct: number; className?: string }) {
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-muted/60">
      <div
        className={cn("h-full rounded-full transition-[width] duration-500", className)}
        style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
      />
    </div>
  );
}

function FilterBadge() {
  return <span className="text-2xs font-semibold text-primary">Filtering</span>;
}

export function StatsPanel() {
  const nodes = useGraphStore((s) => s.nodes);
  const edges = useGraphStore((s) => s.edges);
  const storeHiddenIds = useGraphStore((s) => s.hiddenIds);
  const selectedCount = useGraphStore((s) => s.selectedNodeIds.length);
  const storeCategoryFilter = useGraphStore((s) => s.categoryFilter);
  const storeTagFilter = useGraphStore((s) => s.tagFilter);
  const toggleCategoryFilter = useGraphStore((s) => s.toggleCategoryFilter);
  const clearCategoryFilter = useGraphStore((s) => s.clearCategoryFilter);
  const tags = useGraphStore((s) => s.tags);
  const toggleTagFilter = useGraphStore((s) => s.toggleTagFilter);
  const tier = useGraphStore((s) => s.tier);
  const sizing = useGraphStore((s) => s.diskUsageSizing);
  const setSizing = useGraphStore((s) => s.setDiskUsageSizing);
  const activeLeaf = useActiveLeaf();

  // The focused pane's resolved state: its own overrides, else the store's.
  const resolved = activeLeaf?.resolved;
  const categoryFilter = (resolved?.categoryFilter ?? storeCategoryFilter) as FileCategory[];
  const tagFilter = resolved?.tagFilter ?? storeTagFilter;
  const hiddenIds = (resolved?.hiddenIds ?? storeHiddenIds) as string[];
  const hiddenSet = useMemo(() => new Set(hiddenIds), [hiddenIds]);

  const [tab, setTab] = useState<Tab>("folders");
  const [showAll, setShowAll] = useState(false);

  const stats = useMemo(() => computeStats(nodes, edges), [nodes, edges]);
  const visible = useMemo(() => computeStats(nodes, edges, hiddenSet), [nodes, edges, hiddenSet]);

  const sizes = useMemo(() => hasDiskSizes(nodes), [nodes]);
  const rollup = useMemo(() => rollupBytes(nodes, edges), [nodes, edges]);
  const totalBytes = stats.totalSize;

  const filtered =
    visible.totalFiles !== stats.totalFiles ||
    visible.totalFolders !== stats.totalFolders ||
    visible.totalSymlinks !== stats.totalSymlinks ||
    visible.totalSize !== stats.totalSize;

  const sortedCategories = useMemo(
    () =>
      FILE_CATEGORIES
        .map((cat) => ({ cat, count: stats.byCategory[cat], bytes: stats.bytesByCategory[cat] }))
        .filter((r) => r.count > 0)
        .sort((a, b) => b.count - a.count || b.bytes - a.bytes),
    [stats],
  );

  const tagCounts = useMemo(() => {
    const out = new Map<string, { count: number; visible: number }>();
    for (const tag of tags) {
      let count = 0;
      let shown = 0;
      for (const node of nodes) {
        if (!(node.data.tagIds ?? []).includes(tag.id)) continue;
        count++;
        if (!hiddenSet.has(node.id)) shown++;
      }
      if (count > 0) out.set(tag.id, { count, visible: shown });
    }
    return out;
  }, [tags, nodes, hiddenSet]);

  // Rows of the Categories tab: only tags that some card actually carries.
  const visibleTags = useMemo(() => tags.filter((t) => tagCounts.has(t.id)), [tags, tagCounts]);

  // Disk usage ranking: folders by subtree bytes, files by their own size. The
  // Categories tab ranks nothing, so it builds no rows.
  const rows = useMemo(() => {
    const out: { id: string; label: string; path: string; bytes: number }[] = [];
    if (tab === "categories") return out;
    for (const n of nodes) {
      if (tab === "folders" ? n.data.type !== "folder" : n.data.type !== "file") continue;
      const bytes = tab === "folders" ? rollup.get(n.id) ?? 0 : Math.max(0, n.data.size ?? 0);
      if (bytes <= 0) continue;
      out.push({ id: n.id, label: n.data.label, path: n.data.path, bytes });
    }
    out.sort((a, b) => b.bytes - a.bytes);
    return out;
  }, [nodes, rollup, tab]);

  if (nodes.length === 0) {
    return (
      <p className="text-xs leading-relaxed text-muted-foreground/70">
        Open a graph to see its stats.
      </p>
    );
  }

  const visibleRows = showAll ? rows : rows.slice(0, TOP_ROWS);
  const totalFilesOrOne = stats.totalFiles || 1;

  return (
    <div className="space-y-3">
      {/* ── Summary: total size, then Folders, Files and Symlinks, one column ── */}
      <div className="rounded-xl border border-border/40 bg-card/40 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-2xs text-muted-foreground">
            <HardDrive className="h-3 w-3" /> Total size
          </span>
          <span className="text-lg font-bold tabular-nums">
            {sizes ? formatBytes(stats.totalSize) : "No sizes"}
          </span>
        </div>
        {!sizes && (
          <div className="mt-1 text-2xs text-muted-foreground">
            This graph carries no file sizes (a pasted tree, script or edit-only
            graph). Import a folder, an archive or a public index to see disk
            usage.
          </div>
        )}
        <div className="mt-2 space-y-2 border-t border-border/30 pt-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-1.5 text-fewer-folder-icon">
              <Folder className="h-3.5 w-3.5 shrink-0" />
              <span className="font-medium text-foreground">Folders</span>
            </span>
            <CountPair visible={visible.totalFolders} total={stats.totalFolders} />
          </div>
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-1.5 text-fewer-file-icon">
              <FileIcon className="h-3.5 w-3.5 shrink-0" />
              <span className="font-medium text-foreground">Files</span>
            </span>
            <CountPair visible={visible.totalFiles} total={stats.totalFiles} />
          </div>
          {stats.totalSymlinks > 0 && (
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <Link2 className="h-3.5 w-3.5 shrink-0" />
                <span className="font-medium">Symlinks</span>
              </span>
              <CountPair visible={visible.totalSymlinks} total={stats.totalSymlinks} />
            </div>
          )}
          {filtered && (
            <div className="border-t border-border/30 pt-2 text-2xs text-muted-foreground">
              Showing {visible.totalFiles} of {stats.totalFiles} files
              {stats.totalSize > 0 ? `, ${formatBytes(visible.totalSize)} of ${formatBytes(stats.totalSize)}` : ""}
            </div>
          )}
        </div>
      </div>

      {/* ── Tabbed block: the sizing switch, then Folders | Files | Categories ── */}
      <div className="rounded-xl border border-border/40 bg-card/40 p-3">
        <div className="flex items-center justify-between gap-2">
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
        <div className="mt-2 space-y-2 border-t border-border/30 pt-2">
          <SlidingToggle
            options={TAB_OPTIONS}
            value={tab}
            onValueChange={(v) => { setTab(v as Tab); setShowAll(false); }}
          />

          {tab === "categories" ? (
            <div className="space-y-3">
              {/* By category: click a row to filter the focused pane by it. */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-2xs text-muted-foreground">By category</span>
                  {categoryFilter.length > 0 && (
                    <button
                      onClick={() => clearCategoryFilter()}
                      className="rounded border border-border/50 px-1.5 py-0.5 text-2xs font-semibold text-primary hover:bg-primary/10"
                    >
                      Clear filter
                    </button>
                  )}
                </div>
                {sortedCategories.length === 0 ? (
                  <p className="text-2xs text-muted-foreground">No categories in this graph.</p>
                ) : (
                  <div className="space-y-2">
                    {sortedCategories.map(({ cat, count, bytes }) => {
                      const meta = CATEGORY_META[cat];
                      const Icon = meta.icon;
                      const pct = (count / totalFilesOrOne) * 100;
                      const active = categoryFilter.includes(cat);
                      const dimmed = categoryFilter.length > 0 && !active;
                      const shown = visible.byCategory[cat];
                      return (
                        <button
                          key={cat}
                          onClick={() => toggleCategoryFilter(cat)}
                          title={active ? `${meta.label}: click to remove from filter` : `Add ${meta.label} to filter`}
                          className={cn(
                            "block w-full space-y-1 rounded-md p-1 text-left transition-colors",
                            active ? "bg-primary/10 ring-1 ring-inset ring-primary/40" : "hover:bg-muted/40",
                            dimmed && "opacity-50",
                          )}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="flex min-w-0 items-center gap-1.5">
                              <Icon className={cn("h-3.5 w-3.5 shrink-0", meta.color)} />
                              <span className={cn("truncate font-medium", active && "text-foreground")}>{meta.label}</span>
                              {active && <FilterBadge />}
                            </span>
                            <span className="flex shrink-0 items-center gap-2 tabular-nums text-muted-foreground">
                              {sizes && bytes > 0 && <span>{formatBytes(bytes)}</span>}
                              <CountPair visible={shown} total={count} />
                            </span>
                          </div>
                          <ShareBar pct={pct} className={meta.barColor} />
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* By tag (Pro workspace feature): same filtering rules. */}
              {can("tags", tier) && visibleTags.length > 0 && (
                <div className="border-t border-border/30 pt-2">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-2xs text-muted-foreground">By tag</span>
                    {tagFilter.length > 0 && (
                      <button
                        onClick={() => useGraphStore.getState().setTagFilter([])}
                        className="rounded border border-border/50 px-1.5 py-0.5 text-2xs font-semibold text-primary hover:bg-primary/10"
                      >
                        Clear filter
                      </button>
                    )}
                  </div>
                  <div className="space-y-1">
                    {visibleTags.map((tag) => {
                      const counts = tagCounts.get(tag.id)!;
                      const pct = (counts.count / (totalFilesOrOne || 1)) * 100;
                      const active = tagFilter.includes(tag.id);
                      const dimmed = tagFilter.length > 0 && !active;
                      return (
                        <button
                          key={tag.id}
                          onClick={() => toggleTagFilter(tag.id)}
                          title={active ? `Showing only "${tag.label}": click to clear` : `Show only "${tag.label}" cards`}
                          className={cn(
                            "block w-full space-y-1 rounded-md p-1 text-left transition-colors",
                            active ? "bg-primary/10 ring-1 ring-inset ring-primary/40" : "hover:bg-muted/40",
                            dimmed && "opacity-50",
                          )}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="flex min-w-0 items-center gap-1.5">
                              <span
                                className="h-3 w-3 shrink-0 rounded-full ring-1 ring-white/30"
                                style={{ background: tag.color }}
                                aria-hidden="true"
                              />
                              <span className={cn("truncate font-medium", active && "text-foreground")}>{tag.label}</span>
                              {active && <FilterBadge />}
                            </span>
                            <CountPair visible={counts.visible} total={counts.count} />
                          </div>
                          <ShareBar pct={pct} className="bg-primary" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : rows.length === 0 ? (
            <p className="text-2xs text-muted-foreground">
              {tab === "folders" ? "No folder holds any bytes." : "No file reports a size."}
            </p>
          ) : (
            <div className="space-y-1">
              {visibleRows.map((row) => {
                const pct = totalBytes > 0 ? (row.bytes / totalBytes) * 100 : 0;
                const Icon = tab === "folders" ? Folder : FileIcon;
                const hidden = hiddenSet.has(row.id);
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
                    <ShareBar pct={pct} className="bg-fewer-folder-icon" />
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
      </div>

      <div className="rounded-xl border border-border/40 bg-card/40 p-3 text-xs">
        <div className="flex items-center justify-between">
          <span className="text-muted-foreground">Selected</span>
          <span className="tabular-nums font-medium">{selectedCount}</span>
        </div>
        {hiddenIds.length > 0 && (
          <div className="flex items-center justify-between text-primary">
            <span>Hidden</span>
            <span className="tabular-nums font-medium">{hiddenIds.length}</span>
          </div>
        )}
      </div>
    </div>
  );
}
