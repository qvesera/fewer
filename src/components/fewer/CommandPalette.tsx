"use client";

import { useCallback, useMemo } from "react";
import { Command } from "cmdk";
import { useReactFlow } from "@xyflow/react";
import { Command as CommandIcon } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useGraphStore } from "@/store/graphStore";
import {
  buildPaletteCommands,
  type PaletteCommand,
  type PaletteStore,
  type PaletteViewActions,
} from "@/lib/fewer/commandPalette";
import { selectionViewport } from "@/lib/fewer/fitBounds";
import { isMac } from "@/lib/fewer/platform";

/** Platform-native keycap: the catalog stores ⌘/⇧ as the abstract modifier. */
function Keycap({ label }: { label: string }) {
  const text = label === "⌘" ? (isMac() ? "⌘" : "Ctrl") : label === "⇧" ? "Shift" : label;
  return (
    <kbd className="inline-flex h-5 min-w-[20px] items-center justify-center rounded border border-border bg-muted px-1.5 font-mono text-2xs font-semibold text-muted-foreground">
      {text}
    </kbd>
  );
}

/** Group the flat catalog while preserving its order. */
function groupCommands(commands: PaletteCommand[]): [string, PaletteCommand[]][] {
  const groups = new Map<string, PaletteCommand[]>();
  for (const c of commands) {
    const bucket = groups.get(c.group);
    if (bucket) bucket.push(c);
    else groups.set(c.group, [c]);
  }
  return [...groups.entries()];
}
/**
 * Ctrl/Cmd+K fuzzy launcher (T-292): one search box over the app's own actions.
 * The list comes from `buildPaletteCommands`, so a command and its keyboard
 * shortcut call the same store action, and cmdk supplies the fuzzy match, the
 * arrow-key navigation and the listbox roles.
 */
export function CommandPalette() {
  const open = useGraphStore((s) => s.commandPaletteOpen);
  const setOpen = useGraphStore((s) => s.setCommandPaletteOpen);
  const reactFlow = useReactFlow();

  const view = useMemo<PaletteViewActions>(() => {
    const pane = () => document.querySelector<HTMLElement>(".react-flow");
    return {
      fitGraph: () => reactFlow.fitView({ duration: 400, padding: 0.2 }),
      fitSelection: () => {
        const el = pane();
        const vp = selectionViewport(
          useGraphStore.getState() as unknown as Parameters<typeof selectionViewport>[0],
          el ? { width: el.clientWidth, height: el.clientHeight } : null,
        );
        if (vp) reactFlow.setViewport(vp, { duration: 400 });
        else reactFlow.fitView({ duration: 400, padding: 0.2 });
      },
      zoomIn: () => reactFlow.zoomIn({ duration: 200 }),
      zoomOut: () => reactFlow.zoomOut({ duration: 200 }),
      resetZoom: () => reactFlow.zoomTo(1, { duration: 200 }),
    };
  }, [reactFlow]);

  // Rebuild while open whenever a field the catalog reads changes, so the
  // enabled rows and the file-card label stay honest.
  const signature = useGraphStore((s) =>
    [s.selectedNodeIds.length, s.nodes.length, s.past.length, s.future.length, s.direction, s.showFiles].join(":"),
  );
  const commands = useMemo(
    () => (open ? buildPaletteCommands(useGraphStore.getState() as unknown as PaletteStore, view) : []),
    [open, signature, view],
  );
  const groups = useMemo(() => groupCommands(commands), [commands]);

  const run = useCallback((cmd: PaletteCommand) => {
    setOpen(false);
    cmd.run();
  }, [setOpen]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        dialogTitle="Command palette"
        dialogIcon={<CommandIcon className="size-4" />}
        showCloseButton={false}
        className="w-[95vw] p-0 sm:max-w-xl gap-0 overflow-hidden"
      >
        <DialogTitle className="sr-only">Command palette</DialogTitle>
        <Command
          label="Command palette"
          loop
          className="flex flex-col"
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
              e.preventDefault();
              setOpen(false);
            }
          }}
        >
          <Command.Input
            autoFocus
            placeholder="Type a command, or search an action"
            className="h-12 w-full border-b border-border/60 bg-transparent px-4 text-sm outline-hidden placeholder:text-muted-foreground"
          />
          <Command.List className="max-h-[60vh] overflow-y-auto overflow-x-hidden p-2">
            <Command.Empty className="px-3 py-6 text-center text-sm text-muted-foreground">
              No command matches that.
            </Command.Empty>
            {groups.map(([group, items]) => (
              <Command.Group
                key={group}
                heading={group}
                className="px-1 pb-1 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-2xs [&_[cmdk-group-heading]]:font-bold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-widest [&_[cmdk-group-heading]]:text-muted-foreground/70"
              >
                {items.map((c) => (
                  <Command.Item
                    key={c.id}
                    value={`${c.title} ${c.keywords ?? ""} ${c.id}`}
                    disabled={c.enabled === false}
                    onSelect={() => run(c)}
                    className="flex cursor-pointer items-center justify-between gap-3 rounded-sm px-2 py-1.5 text-sm text-foreground/85 aria-selected:bg-accent aria-selected:text-accent-foreground data-[disabled=true]:cursor-not-allowed data-[disabled=true]:opacity-40"
                  >
                    <span className="truncate">{c.title}</span>
                    {c.shortcut && (
                      <span className="flex shrink-0 items-center gap-1">
                        {c.shortcut.map((k, i) => <Keycap key={i} label={k} />)}
                      </span>
                    )}
                  </Command.Item>
                ))}
              </Command.Group>
            ))}
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  );
}

