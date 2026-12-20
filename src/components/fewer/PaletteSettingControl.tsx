"use client";

import { useEffect, useRef, useState } from "react";
import { useCommandState } from "cmdk";
import { Slider } from "@/components/ui/slider";
import { SlidingToggle } from "@/components/ui/sliding-toggle";
import type { PaletteCommand, PaletteControl, RankedCommand } from "@/lib/fewer/commandPalette";

/**
 * The palette's live setting strip (T-365).
 *
 * Rendered between the field and the list, outside `Command.List` so the control
 * is not inside a selectable row (nested interactive elements would fight cmdk
 * for pointer and Enter). It follows the highlighted row: `useCommandState`
 * reports which item cmdk selected, and a row that carries `control` renders its
 * control here. Arrow keys move the highlight, so the strip switches with the
 * selection; Tab reaches the control and it writes the store directly, the same
 * leaf-over-global target the sidebar edits.
 */
export function PaletteSettingStrip({
  rows,
  focusRequest,
}: {
  rows: readonly RankedCommand[];
  /** Set by Enter on a setting row: focus that row's control. */
  focusRequest: { id: string; tick: number } | null;
}) {
  const active = useCommandState((state) => state.value);
  const command = rows.find((row) => row.command.id === active)?.command;
  const control = command?.control;
  if (!command || !control || command.enabled === false) return null;
  const focusSignal = focusRequest?.id === command.id ? focusRequest.tick : 0;
  return <SettingControlBody key={command.id} command={command} control={control} focusSignal={focusSignal} />;
}

function SettingControlBody({
  command,
  control,
  focusSignal,
}: {
  command: PaletteCommand;
  control: PaletteControl;
  focusSignal: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<number>(control.kind === "number" ? Number(control.value) : 0);

  // Commit comes back through the store as a new control.value; follow it so
  // the thumb and the readout stay on the committed number.
  useEffect(() => {
    if (control.kind === "number") setPreview(Number(control.value));
  }, [control.kind, control.value]);

  useEffect(() => {
    if (!focusSignal) return;
    ref.current?.querySelector<HTMLElement>('[role="slider"], button')?.focus();
  }, [focusSignal]);

  const display = control.kind === "number"
    ? (control.format ? control.format(preview) : String(preview))
    : (control.options?.find((option) => option.value === String(control.value))?.label ?? String(control.value));

  return (
    <div
      ref={ref}
      className="border-b border-border/60 px-3.5 py-2.5"
      // Enter on a toggle button would otherwise bubble to cmdk's root handler,
      // which preventDefaults it and selects the highlighted row instead.
      onKeyDown={(e) => { if (e.key === "Enter") e.stopPropagation(); }}
    >
      <div className="flex items-center justify-between gap-3 pb-1.5">
        <span className="min-w-0 truncate text-2xs font-semibold text-muted-foreground">{command.title}</span>
        <span className="flex shrink-0 items-center gap-2">
          <span className="font-mono text-2xs tabular-nums text-foreground/80">{display}</span>
          <kbd className="inline-flex h-5 items-center justify-center rounded border border-border/70 bg-muted/60 px-1.5 font-mono text-2xs font-medium text-muted-foreground/80">
            tab
          </kbd>
        </span>
      </div>
      {control.kind === "number" ? (
        <Slider
          value={[preview]}
          onValueChange={([v]) => setPreview(v)}
          onValueCommit={([v]) => control.apply(v)}
          min={control.min ?? 0}
          max={control.max ?? 100}
          step={control.step ?? 1}
          aria-label={`${command.title} ${control.name}`}
        />
      ) : (
        <SlidingToggle
          options={(control.options ?? []).map((option) => ({ value: option.value, label: option.label }))}
          value={String(control.value)}
          onValueChange={(value) => control.apply(value)}
        />
      )}
    </div>
  );
}
