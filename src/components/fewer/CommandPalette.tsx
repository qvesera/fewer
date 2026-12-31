"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Command } from "cmdk";
import { useReactFlow } from "@xyflow/react";
import { EyeOff, FileIcon, Filter, Folder, History, Search, Tag as TagIcon } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useGraphStore } from "@/store/graphStore";
import { PaletteSettingStrip } from "./PaletteSettingControl";
import { useLayoutSettings } from "@/hooks/use-layout-settings";
import {
  buildPaletteCommands,
  isArgumentPending,
  parseArgumentQuery,
  rankCommands,
  resolveArgument,
  suggestedCommands,
  type PaletteCommand,
  type PaletteStore,
  type PaletteViewActions,
  type RankedCommand,
} from "@/lib/fewer/commandPalette";
import { cardJumpReveal, cardRows, PALETTE_CARD_LIMIT } from "@/lib/fewer/paletteCards";
import { readPaletteRecents, recordPaletteRecent } from "@/lib/fewer/paletteRecents";
import { selectionViewport } from "@/lib/fewer/fitBounds";
import { useActiveLeaf } from "@/hooks/use-active-leaf";
import { isMac } from "@/lib/fewer/platform";
import { SEARCH_RESULT_LIMIT } from "@/lib/fewer/searchModel";
import { keywordMode } from "@/lib/fewer/keywordMatch";
import { can } from "@/lib/fewer/tiers";
import { CATEGORY_META, FILE_CATEGORIES } from "@/lib/fewer/categoryMeta";
import { cn } from "@/lib/utils";

const SUGGESTED_GROUP = "Suggested";
const HISTORY_GROUP = "Recent searches";
/** `filter:` (or a `*.glob` / `/regex/` query) is card mode by construction. */
const FILTER_PREFIX = /^filter\s*:?\s*/i;
const ROW_CLASS =
  "mx-0.5 flex cursor-pointer items-center justify-between gap-3 rounded-md px-2.5 py-1.5 text-sm text-foreground/85 aria-selected:bg-accent aria-selected:text-accent-foreground data-[disabled=true]:cursor-not-allowed data-[disabled=true]:text-muted-foreground/55";
const HEADING_CLASS =
  "pb-0.5 [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-2xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted-foreground/60";
const CHIP_CLASS =
  "flex items-center gap-1 rounded-full border px-2 py-0.5 text-2xs font-medium transition-colors";

/** Platform-native keycap: the catalog stores ⌘/⇧ as the abstract modifier. */
function Keycap({ label }: { label: string }) {
  const text = label === "⌘" ? (isMac() ? "⌘" : "Ctrl") : label === "⇧" ? "Shift" : label;
  return (
    <kbd className="inline-flex h-5 min-w-[20px] items-center justify-center rounded border border-border/70 bg-muted/60 px-1.5 font-mono text-2xs font-medium text-muted-foreground/80">
      {text}
    </kbd>
  );
}

/** The title with the fuzzy-matched letters marked, so the row says why it hit. */
function MarkedTitle({ title, matched }: { title: string; matched: number[] }) {
  // Non-ASCII can change length when lowercased, which would misalign the
  // indices; skip marking rather than mark the wrong letters.
  if (!matched.length || title.toLowerCase().length !== title.length) return <>{title}</>;
  const hit = new Set(matched);
  return (
    <>
      {[...title].map((ch, i) =>
        hit.has(i) ? (
          <span key={i} className="font-semibold text-foreground">{ch}</span>
        ) : (
          <span key={i}>{ch}</span>
        ),
      )}
    </>
  );
}

/** Group by the catalog's own groups, preserving rank order inside each. */
function groupRanked(rows: RankedCommand[], suggested: boolean): [string, RankedCommand[]][] {
  const groups = new Map<string, RankedCommand[]>();
  for (const row of rows) {
    const key = suggested ? SUGGESTED_GROUP : row.command.group;
    const bucket = groups.get(key);
    if (bucket) bucket.push(row);
    else groups.set(key, [row]);
  }
  return [...groups.entries()];
}


/**
 * The launcher: one Ctrl/Cmd+K surface with two modes (T-344).
 *
 * - **Launch** (Ctrl/Cmd+K): run an action, or jump to a card. T-341 rebuilt its
 *   chrome and search, T-342 added inline arguments, T-343 the card rows.
 * - **Filter** (Ctrl/Cmd+F, or the navbar trigger): the same field filters the
 *   canvas. Card rows are the point, so they are the primary group, hidden
 *   cards are still listed (with their badge) and the list counts up to
 *   SEARCH_RESULT_LIMIT. The secondary row carries the query-mode badge, the dim
 *   to hide switch, and the category and tag chips the retired panel owned.
 *
 * The rule that keeps it honest: a query that matches a command never touches
 * the canvas. Only a card query dims it, and the Filter chip escalates that to
 * hiding through the store's own search layer. `filter:`, `*.glob` and
 * `/regex/` go straight to card mode.
 *
 * The dialog is non-modal (Radix `modal={false}`), so there is no backdrop in
 * either mode: the canvas the filter dims stays readable and clickable, and an
 * outside click closes the launcher.
 */
export function CommandPalette() {
  const launchOpen = useGraphStore((s) => s.commandPaletteOpen);
  const filterOpen = useGraphStore((s) => s.searchOpen);
  const setLaunchOpen = useGraphStore((s) => s.setCommandPaletteOpen);
  const setFilterOpen = useGraphStore((s) => s.setSearchOpen);
  const reactFlow = useReactFlow();
  const layout = useLayoutSettings();
  const [query, setQuery] = useState("");
  const [recents, setRecents] = useState<string[]>([]);
  const [focusRequest, setFocusRequest] = useState<{ id: string; tick: number } | null>(null);

  // One surface, two entry points: Ctrl+K launches, Ctrl+F filters.
  const open = launchOpen || filterOpen;
  const mode: "launch" | "filter" = launchOpen ? "launch" : "filter";
  const filterMode = mode === "filter";

  const close = useCallback(() => {
    setLaunchOpen(false);
    setFilterOpen(false);
  }, [setLaunchOpen, setFilterOpen]);

  // A launch session never rides on top of an open filter session.
  useEffect(() => {
    if (launchOpen && filterOpen) setFilterOpen(false);
  }, [launchOpen, filterOpen, setFilterOpen]);

  // Non-modal means Radix does not close on an outside click by itself (its
  // non-modal content only records the interaction), so the launcher does it:
  // a pointer landing anywhere but the dialog dismisses it, and the canvas the
  // click hit handles the gesture as usual (T-344).
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('[data-slot="dialog-content"], [data-slot="dialog-overlay"]')) return;
      close();
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [open, close]);

  const view = useMemo<PaletteViewActions>(() => {
    const pane = () => document.querySelector<HTMLElement>(".react-flow");
    return {
      fitGraph: () => { void reactFlow.fitView({ duration: 400, padding: 0.2 }); },
      fitSelection: () => {
        const el = pane();
        const vp = selectionViewport(
          useGraphStore.getState() as unknown as Parameters<typeof selectionViewport>[0],
          el ? { width: el.clientWidth, height: el.clientHeight } : null,
        );
        if (vp) reactFlow.setViewport(vp, { duration: 400 });
        else void reactFlow.fitView({ duration: 400, padding: 0.2 });
      },
      zoomIn: () => { void reactFlow.zoomIn({ duration: 200 }); },
      zoomOut: () => { void reactFlow.zoomOut({ duration: 200 }); },
      resetZoom: () => { void reactFlow.zoomTo(1, { duration: 200 }); },
      zoomTo: (percent) => { void reactFlow.zoomTo(percent / 100, { duration: 200 }); },
    };
  }, [reactFlow]);

  // Rebuild while open whenever a field the catalog reads changes, so the
  // available rows and the file-card label stay honest.
  const signature = useGraphStore((s) =>
    [s.selectedNodeIds.length, s.nodes.length, s.past.length, s.future.length, s.direction, s.showFiles].join(":"),
  );
  const commands = useMemo(() => {
    if (!open) return [];
    // The layout settings are read and written through the leaf-over-global
    // hook the sidebar uses, so a palette edit hits the same pane or default.
    const paletteStore = {
      ...useGraphStore.getState(),
      direction: layout.values.direction,
      sortKey: layout.values.sortKey,
      sortDir: layout.values.sortDir,
      shynessScale: layout.values.shynessScale,
      maxDisplayDepth: layout.values.maxDisplayDepth,
      setDirection: layout.actions.setDirection,
      setSortKey: layout.actions.setSortKey,
      setSortDir: layout.actions.setSortDir,
      setShynessScale: layout.actions.setShynessScale,
      setMaxDisplayDepth: layout.actions.setMaxDisplayDepth,
    } as unknown as PaletteStore;
    return buildPaletteCommands(paletteStore, view);
  }, [open, signature, view, layout.values, layout.actions]);

  // A fresh field each time: empty query, and the recents read at open time.
  // Switching mode (launch to filter) through a command counts as a fresh open.
  useEffect(() => {
    if (!open) return;
    setQuery("");
    setRecents(readPaletteRecents());
    setFocusRequest(null);
  }, [open, mode]);

  // What this query is: a card query only (`filter:`, glob, regex) or the
  // ordinary mixed catalog. Filter mode widens nothing here: it only decides
  // which group leads and whether a command match may touch the canvas.
  const prefix = FILTER_PREFIX.exec(query);
  const cardQuery = (prefix ? query.slice(prefix[0].length) : query).trim();
  const cardOnly = !!prefix || keywordMode(query.trim()) !== "text";

  const candidate = useMemo(() => (cardOnly ? null : parseArgumentQuery(commands, query)), [cardOnly, commands, query]);
  // A trigger word cannot hijack the field: only a pending value keeps the form.
  const parsed = useMemo(
    () => (candidate && isArgumentPending(candidate.command, candidate.raw) ? candidate : null),
    [candidate],
  );
  const resolved = useMemo(() => (parsed ? resolveArgument(parsed.command, parsed.raw) : null), [parsed]);

  // Store fields the filter mode writes: the canvas dims through searchQuery,
  // and the Filter chip escalates that to hiding.
  const searchFilter = useGraphStore((s) => s.searchFilter);
  const toggleSearchFilter = useGraphStore((s) => s.toggleSearchFilter);
  const setSearchQuery = useGraphStore((s) => s.setSearchQuery);
  const commitSearch = useGraphStore((s) => s.commitSearch);
  const searchHistory = useGraphStore((s) => s.searchHistory);
  const storeCategoryFilter = useGraphStore((s) => s.categoryFilter);
  const toggleCategoryFilter = useGraphStore((s) => s.toggleCategoryFilter);
  const clearCategoryFilter = useGraphStore((s) => s.clearCategoryFilter);
  const tags = useGraphStore((s) => s.tags);
  const storeTagFilter = useGraphStore((s) => s.tagFilter);
  const toggleTagFilter = useGraphStore((s) => s.toggleTagFilter);
  const clearTagFilter = useGraphStore((s) => s.clearTagFilter);
  const tier = useGraphStore((s) => s.tier);

  // Cards come from the same model the retired Ctrl+F panel used.
  const nodes = useGraphStore((s) => s.nodes);
  const hiddenIds = useGraphStore((s) => s.hiddenIds);
  const activeLeaf = useActiveLeaf();
  // The chips show the FILTERED pane's state (T-355, fixed in T-411): an active
  // pane keeps its category/tag filter in its own view settings, so reading the
  // store's defaults left the chips looking off while the canvas was filtered.
  const categoryFilter = activeLeaf?.resolved.categoryFilter ?? storeCategoryFilter;
  const tagFilter = activeLeaf?.resolved.tagFilter ?? storeTagFilter;
  const hiddenSet = useMemo(
    () => new Set<string>(activeLeaf?.resolved.hiddenIds ?? hiddenIds),
    [activeLeaf?.resolved.hiddenIds, hiddenIds],
  );
  const cards = useMemo(() => {
    if (parsed || !cardQuery) return [];
    return cardRows(
      nodes,
      cardQuery,
      hiddenSet,
      filterMode ? SEARCH_RESULT_LIMIT : PALETTE_CARD_LIMIT,
      // Filter mode keeps hidden cards reachable, the way the panel listed them.
      filterMode,
    );
  }, [parsed, nodes, cardQuery, hiddenSet, filterMode]);

  const suggested = !query.trim() && !parsed && !cardOnly && !filterMode;
  const rows = useMemo<RankedCommand[]>(() => {
    if (parsed || suggested || !query.trim()) return [];
    return rankCommands(commands, query);
  }, [commands, parsed, query, suggested]);
  const suggestions = useMemo(
    () => (suggested ? suggestedCommands(commands, recents).map((command) => ({ command, matched: [] })) : []),
    [commands, recents, suggested],
  );
  const groups = useMemo(
    () => groupRanked(parsed ? [] : suggested ? suggestions : rows, suggested),
    [parsed, rows, suggested, suggestions],
  );

  // A command match means the canvas is untouched: launching cannot churn it.
  // A card-only query (filter:, glob, regex) always dims instead.
  const dimsCanvas = filterMode && !!query.trim() && (cardOnly || rows.length === 0);
  useEffect(() => {
    if (!open || !filterMode) return;
    setSearchQuery(dimsCanvas ? cardQuery : "");
  }, [open, filterMode, dimsCanvas, cardQuery, setSearchQuery]);

  // Leaving the surface releases whatever the filter was doing to the canvas.
  useEffect(() => {
    if (open) return;
    setSearchQuery("");
  }, [open, setSearchQuery]);

  /** Select the card and hand the zoom to the canvas, exactly as a search hit does. */
  const jumpTo = useCallback((nodeId: string) => {
    const store = useGraphStore.getState();
    if (cardQuery) store.commitSearch(cardQuery);
    for (const id of cardJumpReveal(nodeId, store.edges, hiddenSet)) {
      store.revealInView(activeLeaf?.leafId ?? null, id);
    }
    store.setSelectedNodeIds([nodeId]);
    store.setFocusedNodeId(nodeId);
    useGraphStore.setState((s) => ({
      nodes: s.nodes.map((n) => ({ ...n, selected: n.id === nodeId })),
      zoomToNode: { nodeId, timestamp: Date.now() },
    }));
    setLaunchOpen(false);
    setFilterOpen(false);
  }, [activeLeaf?.leafId, cardQuery, hiddenSet, setLaunchOpen, setFilterOpen]);

  const run = useCallback((cmd: PaletteCommand, arg?: string) => {
    setRecents(recordPaletteRecent(cmd.id));
    close();
    cmd.run(arg);
  }, [close]);

  /** A command that takes a value: open its form instead of running a default. */
  const choose = useCallback((cmd: PaletteCommand) => {
    if (cmd.arg) setQuery(`${cmd.arg.trigger} `);
    // A setting row has no run of its own: focus its control in the strip.
    else if (cmd.control) setFocusRequest((prev) => ({ id: cmd.id, tick: (prev?.tick ?? 0) + 1 }));
    else run(cmd);
  }, [run]);

  const optionRows = resolved && !resolved.ok ? (resolved.options ?? []) : [];
  const commandCount = groups.reduce((n, [, items]) => n + items.length, 0);
  const count = parsed ? (resolved?.ok ? 1 : optionRows.length) : commandCount + cards.length;
  const showFilterRow = filterMode || cardOnly;
  const showHistory = filterMode && !query.trim() && !categoryFilter.length && searchHistory.length > 0;

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) close(); }} modal={false}>
      <DialogContent
        dialogTitle={filterMode ? "Filter cards" : "Command palette"}
        showCloseButton={false}
        minimizable={false}
        movable={false}
        className="top-[15%] w-[95vw] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-[560px] sm:p-0"
      >
        <DialogTitle className="sr-only">{filterMode ? "Filter cards" : "Command palette"}</DialogTitle>
        <Command
          label={filterMode ? "Filter cards" : "Command palette"}
          loop
          shouldFilter={false}
          className="flex min-w-0 flex-col"
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
              e.preventDefault();
              setLaunchOpen(!launchOpen);
            }
          }}
        >
          <div className="flex items-center gap-2.5 border-b border-border/60 px-3.5">
            <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <Command.Input
              autoFocus
              value={query}
              onValueChange={setQuery}
              placeholder={
                parsed
                  ? `${parsed.command.arg?.name ?? "value"}…`
                  : filterMode
                    ? "Filter cards…"
                    : "Search actions…"
              }
              className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground focus:outline-none focus-visible:outline-none"
            />
            <kbd className="shrink-0 rounded border border-border/70 px-1.5 py-0.5 font-mono text-2xs text-muted-foreground/70">esc</kbd>
          </div>

          {!filterMode && !parsed && (
            <PaletteSettingStrip rows={rows} focusRequest={focusRequest} />
          )}

          {showFilterRow && (
            <div className="flex flex-wrap items-center gap-1.5 border-b border-border/60 px-3 py-1.5">
              {query.trim() && (
                <span
                  className={cn(CHIP_CLASS, "cursor-default border-border/40 bg-muted/30 text-muted-foreground")}
                  title="How this query is read"
                >
                  {keywordMode(cardQuery) === "regex" ? "Regex" : keywordMode(cardQuery) === "glob" ? "Glob" : "Text"}
                </span>
              )}
              {query.trim() && (
                <button
                  type="button"
                  onClick={() => toggleSearchFilter()}
                  aria-pressed={searchFilter}
                  title={searchFilter ? "Show every card again" : "Hide the cards that do not match"}
                  className={cn(
                    CHIP_CLASS,
                    searchFilter
                      ? "border-transparent bg-primary/15 text-primary"
                      : "border-border/50 bg-card/30 text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Filter className="h-3 w-3" />
                  {searchFilter ? "Filtering" : "Filter"}
                </button>
              )}
              {FILE_CATEGORIES.map((cat) => {
                const meta = CATEGORY_META[cat];
                const active = categoryFilter.includes(cat);
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => toggleCategoryFilter(cat)}
                    aria-pressed={active}
                    title={`Only ${meta.label.toLowerCase()} cards`}
                    className={cn(
                      CHIP_CLASS,
                      active
                        ? "border-transparent bg-primary/15 text-primary"
                        : "border-border/50 bg-card/30 text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <meta.icon className={cn("h-3 w-3", active ? undefined : meta.color)} aria-hidden />
                    {meta.label}
                  </button>
                );
              })}
              {can("tags", tier) && tags.map((tag) => {
                const active = tagFilter.includes(tag.id);
                return (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() => toggleTagFilter(tag.id)}
                    aria-pressed={active}
                    className={cn(CHIP_CLASS, active ? "border-transparent text-white" : "border-border/50 bg-card/30 text-muted-foreground hover:text-foreground")}
                    style={active ? { background: tag.color } : undefined}
                  >
                    <span
                      className={cn("h-1.5 w-1.5 rounded-full", active && "bg-white/70")}
                      style={!active ? { background: tag.color } : undefined}
                      aria-hidden="true"
                    />
                    {tag.label}
                  </button>
                );
              })}
              {(categoryFilter.length > 0 || tagFilter.length > 0) && (
                <button
                  type="button"
                  onClick={() => { clearCategoryFilter(); clearTagFilter(); }}
                  className="ml-auto rounded p-0.5 text-2xs text-muted-foreground/60 hover:text-foreground"
                  aria-label="Clear card filters"
                  title="Clear card filters"
                >
                  clear
                </button>
              )}
            </div>
          )}

          <Command.List className="gm-scroll max-h-[min(52vh,380px)] min-w-0 overflow-y-auto overflow-x-hidden px-1 py-1.5 [scrollbar-gutter:stable_both-edges]">

            {parsed && resolved && (
              <Command.Group heading={parsed.command.title} className={HEADING_CLASS}>
                {resolved.ok ? (
                  <Command.Item value="arg" onSelect={() => run(parsed.command, resolved.value)} className={ROW_CLASS}>
                    <span className="min-w-0 truncate">{resolved.label}</span>
                    <span className="flex shrink-0 items-center gap-1 text-2xs text-muted-foreground/70">
                      {resolved.clamped ? `clamped to ${resolved.value}` : <Keycap label="↵" />}
                    </span>
                  </Command.Item>
                ) : (
                  <>
                    <p className="px-2.5 py-1.5 text-xs text-muted-foreground/80">{resolved.hint}</p>
                    {optionRows.map((option) => (
                      <Command.Item
                        key={option}
                        value={option}
                        onSelect={() => run(parsed.command, option)}
                        className={ROW_CLASS}
                      >
                        <span className="truncate">
                          {parsed.command.arg?.optionLabel?.(option) ?? option.toUpperCase()}
                        </span>
                        <Keycap label="↵" />
                      </Command.Item>
                    ))}
                  </>
                )}
              </Command.Group>
            )}

            {showHistory && (
              <Command.Group heading={HISTORY_GROUP} className={HEADING_CLASS}>
                {searchHistory.map((term) => (
                  <Command.Item
                    key={term}
                    value={`history:${term}`}
                    onSelect={() => setQuery(term)}
                    className={ROW_CLASS}
                  >
                    <span className="flex min-w-0 flex-1 items-center gap-2">
                      <History className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                      <span className="min-w-0 truncate">{term}</span>
                    </span>
                    <Keycap label="↵" />
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {!parsed && count === 0 && (
              <p className="px-3 py-8 text-center text-sm text-muted-foreground">
                {query.trim()
                  ? `No ${filterMode ? "card or action" : "action"} matches “${query.trim()}”.`
                  : filterMode
                    ? "Type to filter the canvas by card name, or use *.glob, /regex/ or filter:."
                    : "Type to search actions and cards."}
              </p>
            )}

            {!parsed && cards.length > 0 && (
              <Command.Group heading="Cards" className={HEADING_CLASS}>
                {cards.map((n) => {
                  const hidden = hiddenSet.has(n.id);
                  return (
                    <Command.Item
                      key={n.id}
                      value={`card:${n.id}`}
                      onSelect={() => jumpTo(n.id)}
                      className={ROW_CLASS}
                    >
                      <span className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
                        {n.data.type === "folder"
                          ? <Folder className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                          : <FileIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />}
                        <span className="max-w-[50%] shrink-0 truncate">{n.data.label}</span>
                        <span className="min-w-0 flex-1 truncate text-2xs text-muted-foreground/60">{n.data.path}</span>
                        {hidden && (
                          <span className="flex shrink-0 items-center gap-1 rounded bg-amber-500/20 px-1 py-0.5 text-2xs font-semibold text-amber-600 dark:text-amber-300">
                            <EyeOff className="h-2.5 w-2.5" aria-hidden />
                            hidden
                          </span>
                        )}
                      </span>
                      <Keycap label="↵" />
                    </Command.Item>
                  );
                })}
              </Command.Group>
            )}
            {!parsed && groups.map(([group, items]) => (
              <Command.Group key={group} heading={group} className={HEADING_CLASS}>
                {items.map(({ command: c, matched }) => (
                  <Command.Item
                    key={c.id}
                    value={c.id}
                    disabled={c.enabled === false}
                    onSelect={() => choose(c)}
                    className={ROW_CLASS}
                  >
                    <span className="min-w-0 truncate">
                      <MarkedTitle title={c.title} matched={matched} />
                    </span>
                    {c.enabled === false ? (
                      <span className="shrink-0 text-2xs text-muted-foreground/70">{c.disabledReason ?? "unavailable"}</span>
                    ) : c.arg ? (
                      <span className="shrink-0 font-mono text-2xs text-muted-foreground/60">{c.arg.trigger} …</span>
                    ) : c.shortcut ? (
                      <span className="flex shrink-0 items-center gap-1">
                        {c.shortcut.map((k, i) => <Keycap key={i} label={k} />)}
                      </span>
                    ) : null}
                  </Command.Item>
                ))}
              </Command.Group>
            ))}

          </Command.List>


          <div className="flex items-center justify-between gap-3 border-t border-border/60 px-3.5 py-1.5 text-2xs text-muted-foreground/80">
            <span className="flex items-center gap-1.5">
              <Keycap label="↑" /><Keycap label="↓" />
              <span>move</span>
              <span className="px-1 text-muted-foreground/40">·</span>
              <Keycap label="↵" />
              <span>{filterMode ? "open" : "run"}</span>
              <span className="px-1 text-muted-foreground/40">·</span>
              <span>esc close</span>
            </span>
            <span className="tabular-nums">{count} {count === 1 ? "result" : "results"}</span>
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  );
}

