"use client";

import { cn } from "@/lib/utils";
import type { SlotId } from "@/lib/fewer/themeUi";

export interface ThemeSlotRowProps {
  id: SlotId;
  label: string;
  description?: string;
  /** CSS background for the swatch. */
  swatch: string;
  /** Short readout, e.g. "#fd7e14 12%". */
  valueText: string;
  selected: boolean;
  contrast?: { ratio: number; target: number } | null;
  /** Small trailing tag, e.g. "Gradient". */
  badge?: string | null;
  /** Accessible name when the visible label alone is ambiguous (depth rows). */
  ariaLabel?: string;
  onSelect: (id: SlotId) => void;
  onHover?: (id: SlotId | null) => void;
}

/**
 * One colour slot in a quiet row (T-408): swatch, name, contrast chip and a
 * readout. A real button, so it is keyboard reachable and reports whether its
 * editor is open; the values are edited in the anchored editor below, not in a
 * field per row.
 */
export function ThemeSlotRow({
  id,
  label,
  description,
  swatch,
  valueText,
  selected,
  contrast,
  badge,
  ariaLabel,
  onSelect,
  onHover,
}: ThemeSlotRowProps) {
  const pass = contrast ? contrast.ratio >= contrast.target : true;
  return (
    <button
      type="button"
      aria-expanded={selected}
      aria-controls="theme-slot-editor"
      aria-label={ariaLabel}
      onClick={() => onSelect(id)}
      onMouseEnter={() => onHover?.(id)}
      onMouseLeave={() => onHover?.(null)}
      onFocus={() => onHover?.(id)}
      onBlur={() => onHover?.(null)}
      title={description ? `${label}: ${description}` : label}
      className={cn(
        "flex w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-left transition-colors",
        selected
          ? "border-primary/60 bg-primary/10"
          : "border-border/40 bg-background/40 hover:bg-background/60",
      )}
    >
      <span
        aria-hidden="true"
        className="h-5 w-5 shrink-0 rounded-md border border-border"
        style={{ background: swatch }}
      />
      <span className="truncate text-2xs font-medium text-foreground/80">{label}</span>
      {badge && (
        <span className="shrink-0 rounded-sm border border-border/60 bg-muted/40 px-1 py-px text-2xs font-semibold text-muted-foreground">
          {badge}
        </span>
      )}
      {contrast && (
        <span
          title={`Contrast ${contrast.ratio.toFixed(2)}:1 as painted. WCAG target ${contrast.target}:1`}
          className={cn(
            "shrink-0 rounded-sm border px-1 py-px text-2xs font-semibold tabular-nums",
            pass
              ? "border-border/60 bg-muted/40 text-muted-foreground"
              : "border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-400",
          )}
        >
          {contrast.ratio.toFixed(1)}:1
        </span>
      )}
      <span className="ml-auto shrink-0 font-mono text-2xs tabular-nums text-muted-foreground">{valueText}</span>
    </button>
  );
}
