"use client";

import { useState } from "react";
import { HexAlphaColorPicker, HexColorInput } from "react-colorful";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { clampOpacity, suggestGradientEnd, toCssValue } from "@/lib/fewer/themeColors";
import { cardLevelColor, levelInkOf } from "@/lib/fewer/cardLevels";
import { THEME_COLOR_META, type CustomTheme, type CustomThemeColor, type ThemeColorMeta } from "@/lib/fewer/types";
import {
  colorOpacityToHexAlpha,
  fixSlotContrast,
  hexAlphaToColorOpacity,
  isGradientOn,
  levelSlotContrast,
  normalizeGradientEnd,
  slotContrast,
  type PaletteKey,
} from "@/lib/fewer/themeEditor";
import { parseLevelSlotId, slotLabel, type SlotId } from "@/lib/fewer/themeUi";

export interface ThemeSlotEditorProps {
  theme: CustomTheme;
  slotId: SlotId | null;
  onSlotChange: (key: PaletteKey, patch: Partial<CustomThemeColor>) => void;
  onLevelChange: (kind: "folder" | "file", slot: number, value: CustomThemeColor | null) => void;
  onFix: (key: PaletteKey, color: string) => void;
}

function chipClass(pass: boolean): string {
  return cn(
    "shrink-0 rounded-sm border px-1 py-px text-2xs font-semibold tabular-nums",
    pass
      ? "border-border/60 bg-muted/40 text-muted-foreground"
      : "border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-400",
  );
}

function ContrastChip({ ratio, target }: { ratio: number; target: number }) {
  return (
    <span
      title={`Contrast ${ratio.toFixed(2)}:1 as painted. WCAG target ${target}:1`}
      className={chipClass(ratio >= target)}
    >
      {ratio.toFixed(1)}:1
    </span>
  );
}

const PANEL = "shrink-0 space-y-2.5 border-t border-border/40 bg-background/60 p-3";

/**
 * The anchored slot editor (T-408): one fixed panel under the list, so opening
 * a slot never pushes rows around. Solid and Gradient are a segmented choice
 * instead of two stacked pickers, and opacity is a real slider.
 */
export function ThemeSlotEditor({ theme, slotId, onSlotChange, onLevelChange, onFix }: ThemeSlotEditorProps) {
  if (!slotId) {
    return (
      <div id="theme-slot-editor" className="shrink-0 border-t border-border/40 px-3 py-4 text-center text-2xs text-muted-foreground/70">
        Select a colour above to edit it. Changes apply to the canvas as you go.
      </div>
    );
  }
  const level = parseLevelSlotId(slotId);
  if (level) {
    return <LevelSlotEditor theme={theme} kind={level.kind} slot={level.slot} onChange={onLevelChange} />;
  }
  const meta = THEME_COLOR_META.find((m) => m.key === slotId);
  if (!meta) return null;
  return <FlatSlotEditor key={slotId} theme={theme} meta={meta} onChange={onSlotChange} onFix={onFix} />;
}

/* ------------------------------- hex + opacity ------------------------------ */

/** Hex value and the opacity slider, shared by flat and depth slots. */
function HexOpacityRow({
  slot,
  onChange,
}: {
  slot: CustomThemeColor;
  onChange: (patch: Partial<CustomThemeColor>) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <HexColorInput
            color={slot.color}
            onChange={(c) => onChange({ color: c.startsWith("#") ? c : `#${c}` })}
            prefixed
            aria-label="Colour hex"
            className="w-full rounded-md border border-border bg-background px-2 py-1 pl-5 font-mono text-xs text-foreground"
          />
          <span className="absolute left-1.5 top-1/2 -translate-y-1/2 text-2xs text-muted-foreground">#</span>
        </div>
        <span className="shrink-0 rounded-md border border-border bg-background px-2 py-1 font-mono text-2xs tabular-nums text-foreground/70">
          {Math.round(slot.opacity * 100)}%
        </span>
      </div>
      <div className="flex items-center gap-2">
        <Label className="shrink-0 text-2xs text-muted-foreground">Opacity</Label>
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={Math.round(slot.opacity * 100)}
          onChange={(e) => onChange({ opacity: clampOpacity(Number(e.target.value) / 100) })}
          aria-label="Opacity"
          className="flex-1 cursor-pointer accent-foreground"
          title="Opacity"
        />
      </div>
    </div>
  );
}

/* ------------------------------- depth slot -------------------------------- */

function LevelSlotEditor({
  theme,
  kind,
  slot: index,
  onChange,
}: {
  theme: CustomTheme;
  kind: "folder" | "file";
  slot: number;
  onChange: (kind: "folder" | "file", slot: number, value: CustomThemeColor | null) => void;
}) {
  const body = cardLevelColor(theme, kind, index);
  const flat = theme[kind === "folder" ? "folderBg" : "fileBg"];
  const slot: CustomThemeColor = body ?? { ...flat };
  const ink = levelInkOf(theme, kind, index);
  const measured = body ? levelSlotContrast(theme, kind, index) : null;
  const set = (patch: Partial<CustomThemeColor>) => onChange(kind, index, { ...slot, ...patch });

  return (
    <div id="theme-slot-editor" className={PANEL}>
      <div className="flex items-center gap-2">
        <Label className="truncate text-2xs font-medium text-foreground/80">
          {slotLabel(`level:${kind}:${index}`)}
        </Label>
        {measured && <ContrastChip ratio={measured.ratio} target={measured.target} />}
        <button
          type="button"
          onClick={() => onChange(kind, index, null)}
          disabled={!body}
          title="Fall back to the flat card body colour"
          className="ml-auto shrink-0 rounded-md border border-border px-1.5 py-0.5 text-2xs text-muted-foreground transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
        >
          Use {kind === "folder" ? "Folder" : "File"} body
        </button>
      </div>
      <div className="flex items-center gap-2 text-2xs text-muted-foreground">
        <span aria-hidden="true" className="h-4 w-4 rounded border border-border" style={{ background: toCssValue(slot) }} />
        <span aria-hidden="true" className="h-4 w-4 rounded border border-border" style={{ background: ink.text }} />
        <span>{body ? "Text and icons adjust to this colour automatically." : "Inherits the flat body colour."}</span>
      </div>
      <div className="rounded-lg overflow-hidden">
        <HexAlphaColorPicker
          color={colorOpacityToHexAlpha(slot.color, slot.opacity)}
          onChange={(c) => set(hexAlphaToColorOpacity(c, slot.opacity))}
          style={{ width: "100%", height: 140 }}
        />
      </div>
      <HexOpacityRow slot={slot} onChange={set} />
    </div>
  );
}

/* ------------------------------- flat slot --------------------------------- */

function FlatSlotEditor({
  theme,
  meta,
  onChange,
  onFix,
}: {
  theme: CustomTheme;
  meta: ThemeColorMeta;
  onChange: (key: PaletteKey, patch: Partial<CustomThemeColor>) => void;
  onFix: (key: PaletteKey, color: string) => void;
}) {
  const key = meta.key as PaletteKey;
  const slot = theme[key];
  const [mode, setMode] = useState<"solid" | "gradient">(isGradientOn(slot) ? "gradient" : "solid");
  const measured = slotContrast(theme, key);
  const fix = measured && measured.ratio < measured.target ? fixSlotContrast(theme, key) : null;
  const set = (patch: Partial<CustomThemeColor>) => onChange(key, patch);
  const gradientCapable = !!meta.gradientCssVar;

  return (
    <div id="theme-slot-editor" className={PANEL}>
      <div className="flex items-center gap-2">
        <Label className="truncate text-2xs font-medium text-foreground/80">{meta.label}</Label>
        {measured && <ContrastChip ratio={measured.ratio} target={measured.target} />}
        {measured && measured.ratio < measured.target && fix?.reached && (
          <button
            type="button"
            onClick={() => onFix(key, fix.color)}
            title={`Adjust this colour to ${measured.target}:1 as painted, lightness only, hue preserved`}
            className="shrink-0 rounded-sm border border-amber-500/50 bg-amber-500/15 px-1.5 py-0.5 text-2xs font-semibold text-amber-700 transition-colors hover:bg-amber-500/30 dark:text-amber-400"
          >
            Fix
          </button>
        )}
        {gradientCapable && (
          <div className="ml-auto flex shrink-0 rounded-md border border-border/60 p-0.5" role="tablist" aria-label="Colour style">
            {(["solid", "gradient"] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                onClick={() => {
                  setMode(m);
                  if (m === "gradient" && !isGradientOn(slot)) {
                    set({ gradientTo: suggestGradientEnd(slot.color), gradientAngle: 135 });
                  }
                }}
                className={cn(
                  "rounded px-1.5 py-0.5 text-2xs capitalize transition-colors",
                  mode === m ? "bg-primary/15 text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {m}
              </button>
            ))}
          </div>
        )}
      </div>

      {mode === "gradient" && gradientCapable && isGradientOn(slot) ? (
        <div className="space-y-2.5">
          <div
            className="h-5 w-full rounded-md border border-border"
            style={{ background: toCssValue(slot) }}
            title="Gradient preview"
          />
          <div className="rounded-lg overflow-hidden">
            <HexAlphaColorPicker
              color={colorOpacityToHexAlpha(slot.gradientTo!, slot.opacity)}
              onChange={(c) => {
                const next = hexAlphaToColorOpacity(c, slot.opacity);
                set({ gradientTo: next.color, opacity: next.opacity });
              }}
              style={{ width: "100%", height: 130 }}
            />
          </div>
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <HexColorInput
                color={slot.gradientTo!}
                onChange={(c) => set({ gradientTo: normalizeGradientEnd(c) })}
                prefixed
                aria-label="Gradient end colour"
                className="w-full rounded-md border border-border bg-background px-2 py-1 pl-5 font-mono text-xs text-foreground"
              />
              <span className="absolute left-1.5 top-1/2 -translate-y-1/2 text-2xs text-muted-foreground">#</span>
            </div>
            <button
              type="button"
              onClick={() => {
                set({ gradientTo: null, gradientAngle: 135 });
                setMode("solid");
              }}
              className="shrink-0 rounded-md border border-border px-1.5 py-1 text-2xs text-muted-foreground transition-colors hover:text-foreground"
            >
              Remove
            </button>
          </div>
          <div className="flex items-center gap-2">
            <Label className="shrink-0 text-2xs text-muted-foreground">Angle</Label>
            <input
              type="range"
              min={0}
              max={360}
              step={15}
              value={slot.gradientAngle ?? 135}
              onChange={(e) => set({ gradientAngle: Number(e.target.value) })}
              aria-label="Gradient angle"
              className="flex-1 cursor-pointer accent-foreground"
              title="Gradient angle (degrees)"
            />
            <span className="w-10 shrink-0 text-right font-mono text-2xs tabular-nums text-foreground/70">
              {slot.gradientAngle ?? 135}°
            </span>
          </div>
        </div>
      ) : (
        <div className="rounded-lg overflow-hidden">
          <HexAlphaColorPicker
            color={colorOpacityToHexAlpha(slot.color, slot.opacity)}
            onChange={(c) => set(hexAlphaToColorOpacity(c, slot.opacity))}
            style={{ width: "100%", height: 140 }}
          />
        </div>
      )}

      <HexOpacityRow slot={slot} onChange={set} />
    </div>
  );
}


