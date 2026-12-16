"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Command } from "cmdk";
import { useReactFlow } from "@xyflow/react";
import { FileIcon, Folder, Search } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useGraphStore } from "@/store/graphStore";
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
import { cardJumpReveal, cardRows } from "@/lib/fewer/paletteCards";
import { readPaletteRecents, recordPaletteRecent } from "@/lib/fewer/paletteRecents";
import { selectionViewport } from "@/lib/fewer/fitBounds";
import { useActiveLeaf } from "@/hooks/use-active-leaf";
import { isMac } from "@/lib/fewer/platform";

const SUGGESTED_GROUP = "Suggested";
const ROW_CLASS =
  "mx-0.5 flex cursor-pointer items-center justify-between gap-3 rounded-md px-2.5 py-1.5 text-sm text-foreground/85 aria-selected:bg-accent aria-selected:text-accent-foreground data-[disabled=true]:cursor-not-allowed data-[disabled=true]:text-muted-foreground/55";
const HEADING_CLASS =
  "pb-0.5 [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-2xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted-foreground/60";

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
 * Ctrl/Cmd+K fuzzy launcher (T-292). T-341 rebuilt its chrome and search, and
 * T-342 added the inline argument form (`zoom 150`, `export png`, `layout lr`):
 * selecting a command that takes a value switches the same field into that form
 * instead of guessing a default.
 */
export function CommandPalette() {
  const open = useGraphStore((s) => s.commandPaletteOpen);
  const setOpen = useGraphStore((s) => s.setCommandPaletteOpen);
  const reactFlow = useReactFlow();
  const [query, setQuery] = useState("");
  const [recents, setRecents] = useState<string[]>([]);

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
  const commands = useMemo(
    () => (open ? buildPaletteCommands(useGraphStore.getState() as unknown as PaletteStore, view) : []),
    [open, signature, view],
  );

  // A fresh palette each time: empty query, and the recents read at open time.
  useEffect(() => {
    if (!open) return;
    setQuery("");
    setRecents(readPaletteRecents());
  }, [open]);

  const candidate = useMemo(() => parseArgumentQuery(commands, query), [commands, query]);
  // A trigger word cannot hijack the field: only a pending value keeps the form.
  const parsed = useMemo(
    () => (candidate && isArgumentPending(candidate.command, candidate.raw) ? candidate : null),
    [candidate],
  );
  const resolved = useMemo(() => (parsed ? resolveArgument(parsed.command, parsed.raw) : null), [parsed]);

  // Cards come from the same model the Ctrl+F panel uses, visible ones only.
  const nodes = useGraphStore((s) => s.nodes);
  const edges = useGraphStore((s) => s.edges);
  const hiddenIds = useGraphStore((s) => s.hiddenIds);
  const activeLeaf = useActiveLeaf();
  const hiddenSet = useMemo(
    () => new Set<string>(activeLeaf?.resolved.hiddenIds ?? hiddenIds),
    [activeLeaf?.resolved.hiddenIds, hiddenIds],
  );
  const cards = useMemo(
    () => (parsed ? [] : cardRows(nodes, query, hiddenSet)),
    [parsed, nodes, query, hiddenSet],
  );

  /** Select the card and hand the zoom to the canvas, exactly as a search hit does. */
  const jumpTo = useCallback((nodeId: string) => {
    const store = useGraphStore.getState();
    for (const id of cardJumpReveal(nodeId, store.edges, hiddenSet)) {
      store.revealInView(activeLeaf?.leafId ?? null, id);
    }
    store.setSelectedNodeIds([nodeId]);
    store.setFocusedNodeId(nodeId);
    useGraphStore.setState((s) => ({
      nodes: s.nodes.map((n) => ({ ...n, selected: n.id === nodeId })),
      zoomToNode: { nodeId, timestamp: Date.now() },
    }));
    setOpen(false);
  }, [activeLeaf?.leafId, hiddenSet, setOpen]);

  const suggested = !query.trim();
  const rows = useMemo<RankedCommand[]>(() => {
    if (parsed || suggested) return [];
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

  const run = useCallback((cmd: PaletteCommand, arg?: string) => {
    setRecents(recordPaletteRecent(cmd.id));
    setOpen(false);
    cmd.run(arg);
  }, [setOpen]);

  /** A command that takes a value: open its form instead of running a default. */
  const choose = useCallback((cmd: PaletteCommand) => {
    if (cmd.arg) setQuery(`${cmd.arg.trigger} `);
    else run(cmd);
  }, [run]);

  const optionRows = resolved && !resolved.ok ? (resolved.options ?? []) : [];
  const commandCount = groups.reduce((n, [, items]) => n + items.length, 0);
  const count = parsed ? (resolved?.ok ? 1 : optionRows.length) : commandCount + cards.length;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        dialogTitle="Command palette"
        showCloseButton={false}
        minimizable={false}
        movable={false}
        className="top-[15%] w-[95vw] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-[560px]"
      >
        <DialogTitle className="sr-only">Command palette</DialogTitle>
        <Command
          label="Command palette"
          loop
          shouldFilter={false}
          className="flex flex-col"
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
              e.preventDefault();
              setOpen(false);
            }
          }}
        >
          <div className="flex items-center gap-2.5 border-b border-border/60 px-3.5">
            <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <Command.Input
              autoFocus
              value={query}
              onValueChange={setQuery}
              placeholder={parsed ? `${parsed.command.arg?.name ?? "value"}…` : "Search actions…"}
              className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground focus:outline-none focus-visible:outline-none"
            />
            <kbd className="shrink-0 rounded border border-border/70 px-1.5 py-0.5 font-mono text-2xs text-muted-foreground/70">esc</kbd>
          </div>

          <Command.List className="gm-scroll max-h-[min(52vh,380px)] overflow-y-auto overflow-x-hidden px-1 py-1.5 [scrollbar-gutter:stable]">
            {parsed && resolved && (
              <Command.Group heading={parsed.command.title} className={HEADING_CLASS}>
                {resolved.ok ? (
                  <Command.Item value="arg" onSelect={() => run(parsed.command, resolved.value)} className={ROW_CLASS}>
                    <span className="truncate">{resolved.label}</span>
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

            {!parsed && count === 0 && (
              <p className="px-3 py-8 text-center text-sm text-muted-foreground">
                No action matches “{query.trim()}”.
              </p>
            )}
            {!parsed && cards.length > 0 && (
              <Command.Group heading="Cards" className={HEADING_CLASS}>
                {cards.map((n) => (
                  <Command.Item
                    key={n.id}
                    value={`card:${n.id}`}
                    onSelect={() => jumpTo(n.id)}
                    className={ROW_CLASS}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      {n.data.type === "folder"
                        ? <Folder className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                        : <FileIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />}
                      <span className="truncate">{n.data.label}</span>
                      <span className="truncate text-2xs text-muted-foreground/60">{n.data.path}</span>
                    </span>
                    <Keycap label="↵" />
                  </Command.Item>
                ))}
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
                    <span className="truncate">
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
              <span>run</span>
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
