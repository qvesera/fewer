"use client";

import { useState } from "react";
import { ArrowLeftRight } from "lucide-react";
import { HexAlphaColorPicker, HexColorInput, HexColorPicker } from "react-colorful";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { clampOpacity, suggestGradientEnd, toCssValue } from "@/lib/fewer/themeColors";
import { cardLevelColor, effectiveCardLevelColor, levelInkOf } from "@/lib/fewer/cardLevels";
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
import { parseLevelSlotId, slotLabel, swapGradientStops, type SlotId } from "@/lib/fewer/themeUi";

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
  if (!slotId) return null;
  const level = parseLevelSlotId(slotId);
  if (level) {
    return (
      <LevelSlotEditor
        key={`${level.kind}:${level.slot}`}
        theme={theme}
        kind={level.kind}
        slot={level.slot}
        onChange={onLevelChange}
      />
    );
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
  showHex = true,
  opacityLabel = "Opacity",
}: {
  slot: CustomThemeColor;
  onChange: (patch: Partial<CustomThemeColor>) => void;
  /** Hide the hex field when a stop control above already edits the colour. */
  showHex?: boolean;
  opacityLabel?: string;
}) {
  return (
    <div className="space-y-1.5">
      {showHex && (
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
      )}
      <div className="flex items-center gap-2">
        <Label className="shrink-0 text-2xs text-muted-foreground">{opacityLabel}</Label>
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={Math.round(slot.opacity * 100)}
          onChange={(e) => onChange({ opacity: clampOpacity(Number(e.target.value) / 100) })}
          aria-label={opacityLabel}
          className="flex-1 cursor-pointer accent-foreground"
          title={opacityLabel}
        />
        {!showHex && (
          <span className="shrink-0 rounded-md border border-border bg-background px-2 py-0.5 font-mono text-2xs tabular-nums text-foreground/70">
            {Math.round(slot.opacity * 100)}%
          </span>
        )}
      </div>
    </div>
  );
}

/** Solid / Gradient switch: the slot's own state decides which side is active. */
function StyleSwitch({
  isGradient,
  onChange,
}: {
  isGradient: boolean;
  onChange: (next: "solid" | "gradient") => void;
}) {
  return (
    <div className="ml-auto flex shrink-0 rounded-md border border-border/60 p-0.5" role="tablist" aria-label="Colour style">
      {(["solid", "gradient"] as const).map((m) => {
        const active = isGradient === (m === "gradient");
        return (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(m)}
            className={cn(
              "rounded px-1.5 py-0.5 text-2xs capitalize transition-colors",
              active ? "bg-primary/15 text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {m}
          </button>
        );
      })}
    </div>
  );
}

/**
 * The gradient editor: From/To stops, swap, preview bar, an opaque picker for
 * the active stop, its hex field and the angle (T-408, shared with depth slots
 * in T-409).
 */
function GradientStopsEditor({
  slot,
  onChange,
}: {
  slot: CustomThemeColor;
  onChange: (patch: Partial<CustomThemeColor>) => void;
}) {
  const [activeStop, setActiveStop] = useState<"from" | "to">("from");
  return (
    <div className="space-y-2.5">
      {/* The two stops: one of them is what the picker below edits. */}
      <div className="flex items-center gap-1.5">
        {(["from", "to"] as const).map((stop) => {
          const hex = stop === "from" ? slot.color : (slot.gradientTo ?? slot.color);
          const active = activeStop === stop;
          return (
            <button
              key={stop}
              type="button"
              aria-pressed={active}
              onClick={() => setActiveStop(stop)}
              title={stop === "from" ? "Edit the gradient's first colour" : "Edit the gradient's second colour"}
              className={cn(
                "flex min-w-0 flex-1 items-center gap-1.5 rounded-md border px-1.5 py-1 text-2xs transition-colors",
                active
                  ? "border-primary/60 bg-primary/10 text-foreground"
                  : "border-border/40 bg-background/40 text-muted-foreground hover:text-foreground",
              )}
            >
              <span className="font-medium">{stop === "from" ? "From" : "To"}</span>
              <span aria-hidden="true" className="h-4 w-4 shrink-0 rounded border border-border" style={{ background: hex }} />
              <span className="ml-auto truncate font-mono tabular-nums">{hex}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => onChange(swapGradientStops(slot))}
          title="Swap the two colours"
          aria-label="Swap the two gradient colours"
          className="shrink-0 rounded-md border border-border p-1 text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeftRight className="h-3 w-3" />
        </button>
      </div>

      <div className="h-8 w-full rounded-md border border-border" style={{ background: toCssValue(slot) }} title="Gradient preview" />

      <div className="rounded-lg overflow-hidden">
        {/* Opaque picker: an alpha strip here used to move the slot's one
            opacity, which applies to both stops. */}
        <HexColorPicker
          color={activeStop === "from" ? slot.color : slot.gradientTo!}
          onChange={(c) => onChange(activeStop === "from" ? { color: c } : { gradientTo: normalizeGradientEnd(c) })}
          style={{ width: "100%", height: 130 }}
        />
      </div>

      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <HexColorInput
            color={activeStop === "from" ? slot.color : slot.gradientTo!}
            onChange={(c) =>
              onChange(
                activeStop === "from"
                  ? { color: c.startsWith("#") ? c : `#${c}` }
                  : { gradientTo: normalizeGradientEnd(c) },
              )
            }
            prefixed
            aria-label={activeStop === "from" ? "From colour" : "To colour"}
            className="w-full rounded-md border border-border bg-background px-2 py-1 pl-5 font-mono text-xs text-foreground"
          />
          <span className="absolute left-1.5 top-1/2 -translate-y-1/2 text-2xs text-muted-foreground">#</span>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <Label className="shrink-0 text-2xs text-muted-foreground">Angle</Label>
        <input
          type="range"
          min={0}
          max={360}
          step={15}
          value={slot.gradientAngle ?? 135}
          onChange={(e) => onChange({ gradientAngle: Number(e.target.value) })}
          aria-label="Gradient angle"
          className="flex-1 cursor-pointer accent-foreground"
          title="Gradient angle (degrees)"
        />
        <span className="w-10 shrink-0 text-right font-mono text-2xs tabular-nums text-foreground/70">
          {slot.gradientAngle ?? 135}°
        </span>
      </div>
    </div>
  );
}

/** Turn a slot's gradient on (seeding an end) or off, leaving the rest alone. */
function toggleGradientPatch(slot: CustomThemeColor, next: "solid" | "gradient"): Partial<CustomThemeColor> | null {
  if (next === "gradient") {
    return isGradientOn(slot)
      ? null
      : { gradientTo: suggestGradientEnd(slot.color), gradientAngle: slot.gradientAngle ?? 135 };
  }
  return isGradientOn(slot) ? { gradientTo: null, gradientAngle: 135 } : null;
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
  const effective = effectiveCardLevelColor(theme, kind, index);
  const depthAuto = !!theme.cardBgByLevel?.auto;
  const flat = theme[kind === "folder" ? "folderBg" : "fileBg"];
  // The editor works on a copy of the generated (or flat) slot, so the first
  // edit pins this level as an override (T-410).
  const slot: CustomThemeColor = body ?? effective ?? { ...flat };
  const ink = levelInkOf(theme, kind, index);
  const measured = effective ? levelSlotContrast(theme, kind, index) : null;
  // A depth slot takes a gradient like a flat one (T-409): Gradient keeps the
  // level colour and seeds an end (creating the slot from the flat body when it
  // was inheriting), Solid clears only the gradient, and the clear button drops
  // the override back to the generated colour (or the flat body when auto is off).
  const isGradient = isGradientOn(slot);
  const set = (patch: Partial<CustomThemeColor>) => onChange(kind, index, { ...slot, ...patch });

  return (
    <div id="theme-slot-editor" className={PANEL}>
      <div className="flex items-center gap-2">
        <Label className="truncate text-2xs font-medium text-foreground/80">
          {slotLabel(`level:${kind}:${index}`)}
        </Label>
        {measured && <ContrastChip ratio={measured.ratio} target={measured.target} />}
        <StyleSwitch
          isGradient={isGradient}
          onChange={(next) => {
            const patch = toggleGradientPatch(slot, next);
            if (patch) set(patch);
          }}
        />
      </div>
      <div className="flex items-center gap-2 text-2xs text-muted-foreground">
        <span aria-hidden="true" className="h-4 w-4 shrink-0 rounded border border-border" style={{ background: toCssValue(slot) }} />
        <span aria-hidden="true" className="h-4 w-4 shrink-0 rounded border border-border" style={{ background: ink.text }} />
        <span className="min-w-0 flex-1 truncate">
          {!effective
            ? "Inherits the flat body colour."
            : body
              ? "Text and icons adjust to this colour automatically."
              : "Generated from the flat body; edit to pin this level."}
        </span>
        <button
          type="button"
          onClick={() => onChange(kind, index, null)}
          disabled={!body}
          title={depthAuto ? "Follow the generated colour again" : "Fall back to the flat card body colour"}
          className="shrink-0 rounded-md border border-border px-1.5 py-0.5 text-2xs text-muted-foreground transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
        >
          {depthAuto ? "Follow auto" : `Use ${kind === "folder" ? "Folder" : "File"} body`}
        </button>
      </div>
      {isGradient ? (
        <GradientStopsEditor slot={slot} onChange={set} />
      ) : (
        <div className="rounded-lg overflow-hidden">
          <HexAlphaColorPicker
            color={colorOpacityToHexAlpha(slot.color, slot.opacity)}
            onChange={(c) => set(hexAlphaToColorOpacity(c, slot.opacity))}
            style={{ width: "100%", height: 140 }}
          />
        </div>
      )}
      <HexOpacityRow
        slot={slot}
        onChange={set}
        showHex={!isGradient}
        opacityLabel={isGradient ? "Opacity (both colours)" : "Opacity"}
      />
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
  const gradientCapable = !!meta.gradientCssVar;
  // The mode is the slot's own state: a gradient exists while it has an end
  // colour, so the switch can never disagree with the swatch, the preview or
  // the canvas (the old local view toggle left a gradient painted under Solid).
  const isGradient = gradientCapable && isGradientOn(slot);
  const measured = slotContrast(theme, key);
  const fix = measured && measured.ratio < measured.target ? fixSlotContrast(theme, key) : null;
  const set = (patch: Partial<CustomThemeColor>) => onChange(key, patch);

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
          <StyleSwitch
            isGradient={isGradient}
            onChange={(next) => {
              const patch = toggleGradientPatch(slot, next);
              if (patch) set(patch);
            }}
          />
        )}
      </div>

      {isGradient ? (
        <GradientStopsEditor slot={slot} onChange={set} />
      ) : (
        <div className="rounded-lg overflow-hidden">
          <HexAlphaColorPicker
            color={colorOpacityToHexAlpha(slot.color, slot.opacity)}
            onChange={(c) => set(hexAlphaToColorOpacity(c, slot.opacity))}
            style={{ width: "100%", height: 140 }}
          />
        </div>
      )}

      <HexOpacityRow
        slot={slot}
        onChange={set}
        showHex={!isGradient}
        opacityLabel={isGradient ? "Opacity (both colours)" : "Opacity"}
      />
    </div>
  );
}


