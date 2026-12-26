"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { useGraphStore } from "@/store/graphStore";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RotateCcw, Palette, Save, X, GripVertical, Minus, Trash2, Loader2, Check, Pencil, Undo2, Globe } from "lucide-react";
import { toCssColor, toCssValue, suggestGradientEnd } from "@/lib/fewer/themeColors";
import { type CustomTheme, type CustomThemeColor, type SavedTheme, CARD_LEVEL_SLOTS } from "@/lib/fewer/types";
import { cardLevelColor } from "@/lib/fewer/cardLevels";
import { cn } from "@/lib/utils";
import type { ThemesBackend } from "@/lib/fewer/themesData";
import { HexAlphaColorPicker, HexColorInput } from "react-colorful";
import { THEME_PRESETS } from "@/lib/fewer/themePresets";
import { can } from "@/lib/fewer/tiers";
import { safeText, validateTextField } from "@/lib/fewer/textValidation";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { ChevronDown } from "lucide-react";
import { MinimizedDialogPill } from "@/components/ui/dialog";
import { useAuth } from "@/hooks/use-auth";
import { useProfile } from "@/hooks/use-profile";
import { useToast } from "@/hooks/use-toast";
import {
  TOP_OFFSET,
  THEME_EDITOR_SECTIONS,
  clampPosition,
  colorOpacityToHexAlpha,
  dialogWidth,
  hexAlphaToColorOpacity,
  isGradientOn,
  normalizeGradientEnd,
  galleryPublishError,
  recordSectionChange,
  popSectionUndo,
  sectionUndoDepth,
  slotContrast,
  fixSlotContrast,
  levelSlotContrast,
  type PaletteKey,
} from "@/lib/fewer/themeEditor";

/**
 * Live WCAG ratio for a slot that has a meaningful counterpart (T-215), plus a
 * one-click **Fix** while it is below target. Both the measurement and the fix
 * run on the surface AS PAINTED: a card body is a 0.12–0.18 tint over the
 * canvas, not the opaque accent swatch, so a low badge always means a real
 * on-screen problem, and Fix edits only lightness (hue preserved) in the
 * direction away from that surface. `reached: false` hides Fix: better no button
 * than one that pretends to have landed.
 */
function ContrastControls({
  theme,
  slotKey,
  onFix,
}: {
  theme: CustomTheme;
  slotKey: PaletteKey;
  onFix: (color: string) => void;
}) {
  const measured = slotContrast(theme, slotKey);
  if (!measured) return null;
  const pass = measured.ratio >= measured.target;
  const fix = pass ? null : fixSlotContrast(theme, slotKey);
  return (
    <>
      <span
        title={`Contrast ${measured.ratio.toFixed(2)}:1: measured on the surface as painted (${measured.surface}), not the raw swatch. WCAG target ${measured.target}:1`}
        className={cn(
          "shrink-0 rounded-sm border px-1 py-px text-2xs font-semibold tabular-nums",
          pass
            ? "border-border/60 bg-muted/40 text-muted-foreground"
            : "border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-400",
        )}
      >
        {measured.ratio.toFixed(1)}:1
      </span>
      {!pass && fix?.reached && (
        <button
          type="button"
          onClick={() => onFix(fix.color)}
          title={`Adjust this colour to ${measured.target}:1 as painted (${measured.surface}), lightness only, hue preserved`}
          className="shrink-0 rounded-sm border border-amber-500/50 bg-amber-500/15 px-1.5 py-0.5 text-2xs font-semibold text-amber-700 transition-colors hover:bg-amber-500/30 dark:text-amber-400"
        >
          Fix
        </button>
      )}
    </>
  );
}

/** Contrast ratio chip, shared by the flat-slot controls and the level slots. */
function contrastChipClass(pass: boolean): string {
  return cn(
    "shrink-0 rounded-sm border px-1 py-px text-2xs font-semibold tabular-nums",
    pass
      ? "border-border/60 bg-muted/40 text-muted-foreground"
      : "border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-400",
  );
}

/** Human name for a card level slot; the last one overflows. */
const LEVEL_LABELS = ["Top", "1", "2", "3", "4+"];

const HEX6 = /^#[0-9a-fA-F]{6}$/;

/** Hex field for one level slot: keeps the typed draft locally so a partial
 *  value ("#12") never reaches the theme (which would drop the slot). */
function LevelHexInput({ color, onCommit }: { color: string; onCommit: (color: string) => void }) {
  const [draft, setDraft] = useState(color);
  useEffect(() => setDraft(color), [color]);
  return (
    <div className="flex items-center gap-2">
      <input
        type="text"
        value={draft}
        onChange={(e) => {
          const next = e.target.value;
          setDraft(next);
          if (HEX6.test(next.trim())) onCommit(next.trim());
        }}
        aria-label="Card color by level"
        className="w-24 rounded-md border border-border bg-background px-1.5 py-1 font-mono text-2xs text-foreground"
      />
      <span className="text-2xs text-muted-foreground/70">#RRGGBB</span>
    </div>
  );
}

/**
 * Card colors by hierarchy level (T-385): a strip of depth slots per card kind,
 * each optional. An unset slot inherits the flat Folder Body / File Body color,
 * so a theme that never opens this section keeps painting exactly as before.
 */
function CardLevelColors({
  theme,
  expanded,
  onToggle,
  onChange,
}: {
  theme: CustomTheme;
  expanded: string | null;
  onToggle: (key: string | null) => void;
  onChange: (kind: "folder" | "file", slot: number, value: CustomThemeColor | null) => void;
}) {
  const active = expanded?.startsWith("level:") ? expanded.split(":") : null;
  const activeKind = active ? (active[1] as "folder" | "file") : null;
  const activeSlot = active ? Number(active[2]) : -1;
  const activeColor =
    activeKind && activeSlot >= 0
      ? cardLevelColor(theme, activeKind, activeSlot) ??
        theme[activeKind === "folder" ? "folderBg" : "fileBg"]
      : null;
  const measured =
    activeKind && activeSlot >= 0 ? levelSlotContrast(theme, activeKind, activeSlot) : null;

  return (
    <div className="space-y-1.5">
      <Label className="text-2xs font-semibold text-muted-foreground/60">Card Colors by Level</Label>
      <p className="text-2xs leading-snug text-muted-foreground/70">
        Follow the tree depth: top-level cards first, then each level down. Unset levels use the
        Folder Body or File Body color, and 4+ paints that level and everything deeper. Text, icons
        and border adjust to each card color, so every level stays readable.
      </p>
      {(["folder", "file"] as const).map((kind) => (
        <div key={kind} className="space-y-1">
          <Label className="text-2xs text-muted-foreground/70">
            {kind === "folder" ? "Folder cards" : "File cards"}
          </Label>
          <div className="flex gap-1">
            {Array.from({ length: CARD_LEVEL_SLOTS }, (_, slot) => {
              const key = `level:${kind}:${slot}`;
              const slotColor = cardLevelColor(theme, kind, slot);
              const flat = theme[kind === "folder" ? "folderBg" : "fileBg"];
              const swatch = slotColor ?? flat;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onToggle(expanded === key ? null : key)}
                  title={
                    slotColor
                      ? `${kind === "folder" ? "Folder" : "File"} cards at level ${LEVEL_LABELS[slot]}: ${slotColor.color} at ${slotColor.opacity}`
                      : `Level ${LEVEL_LABELS[slot]} inherits the flat ${kind === "folder" ? "Folder" : "File"} Body color`
                  }
                  aria-label={`${kind === "folder" ? "Folder" : "File"} cards at level ${LEVEL_LABELS[slot]}`}
                  aria-pressed={expanded === key}
                  className={cn(
                    "flex flex-1 flex-col items-center gap-1 rounded-md border px-1 py-1 text-2xs transition-colors",
                    expanded === key
                      ? "border-primary/60 bg-primary/10"
                      : "border-border/40 bg-background/40 hover:bg-background/60",
                    slotColor ? "" : "border-dashed",
                  )}
                >
                  <span
                    className="h-4 w-full rounded-sm border border-border"
                    style={{ background: toCssValue(swatch), opacity: slotColor ? 1 : 0.5 }}
                  />
                  <span className="text-muted-foreground/70">{LEVEL_LABELS[slot]}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {activeKind && activeSlot >= 0 && activeColor && (
        <div className="rounded-lg border border-border/40 bg-background/60 p-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <Label className="text-2xs font-medium text-foreground/80">
              {activeKind === "folder" ? "Folder" : "File"} cards, level {LEVEL_LABELS[activeSlot]}
            </Label>
            <div className="flex items-center gap-1.5">
              {measured && (
                <span
                  title={`Contrast ${measured.ratio.toFixed(2)}:1: measured on the surface as painted (${measured.surface}). WCAG target ${measured.target}:1`}
                  className={contrastChipClass(measured.ratio >= measured.target)}
                >
                  {measured.ratio.toFixed(1)}:1
                </span>
              )}
              <button
                type="button"
                onClick={() => onChange(activeKind, activeSlot, null)}
                className="rounded-md border border-border px-1.5 py-0.5 text-2xs text-muted-foreground transition-colors hover:text-foreground"
              >
                Use {activeKind === "folder" ? "Folder" : "File"} Body
              </button>
            </div>
          </div>
          <div className="rounded-lg overflow-hidden">
            <HexAlphaColorPicker
              color={colorOpacityToHexAlpha(activeColor.color, activeColor.opacity)}
              onChange={(c) => onChange(activeKind, activeSlot, hexAlphaToColorOpacity(c, activeColor.opacity))}
              style={{ width: "100%", height: 160 }}
            />
          </div>
          <LevelHexInput
            color={activeColor.color}
            onCommit={(color) => onChange(activeKind, activeSlot, { color, opacity: activeColor.opacity })}
          />
        </div>
      )}
    </div>
  );
}

export function ThemeEditorDialog({ localThemes }: { localThemes?: ThemesBackend } = {}) {
  const themeEditorOpen = useGraphStore((s) => s.themeEditorOpen);
  const setThemeEditorOpen = useGraphStore((s) => s.setThemeEditorOpen);
  const customTheme = useGraphStore((s) => s.customTheme);
  const setCustomTheme = useGraphStore((s) => s.setCustomTheme);
  const resetCustomTheme = useGraphStore((s) => s.resetCustomTheme);
  const setThemeMode = useGraphStore((s) => s.setThemeMode);

  // Any edit made here is a request to see the custom theme: switching to custom
  // mode is what paints it over the light/dark palettes. setCustomTheme alone
  // only stores the theme while another mode is active, which made every edit
  // (preset pick, saved theme, colour change, undo, reset) look like a no-op
  // when the editor was opened from the command palette in light or dark mode.
  const commitCustomTheme = useCallback((next: Partial<CustomTheme>) => {
    setCustomTheme(next);
    if (useGraphStore.getState().themeMode !== "custom") setThemeMode("custom");
  }, [setCustomTheme, setThemeMode]);
  const resetToDefaultTheme = useCallback(() => {
    resetCustomTheme();
    if (useGraphStore.getState().themeMode !== "custom") setThemeMode("custom");
  }, [resetCustomTheme, setThemeMode]);
  const [expandedPicker, setExpandedPicker] = useState<string | null>(null);
  const { user } = useAuth();
  const tier = useGraphStore((s) => s.tier);
  const profile = useProfile();
  const { toast } = useToast();

  // Saved-to-cloud custom themes (grouped under "Custom" in the preset list).
  // Lazy-loaded only when the user opens the preset dropdown, not on mount.
  const [savedThemes, setSavedThemes] = useState<SavedTheme[]>([]);
  const [themesLoading, setThemesLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [saveOpen, setSaveOpen] = useState(false);
  const [presetOpen, setPresetOpen] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  // Gallery publishing: opt-in when saving + per-theme publish state. One row
  // per saved theme in shared_themes; saved_theme_id keys the Set.
  const [shareGallery, setShareGallery] = useState(false);
  const [galleryTitle, setGalleryTitle] = useState("");
  const [galleryDescription, setGalleryDescription] = useState("");
  const [sharedIds, setSharedIds] = useState<Set<string>>(new Set());
  const [sharingId, setSharingId] = useState<string | null>(null);

  // Publishing to the gallery requires a completed profile (first name +
  // username) for attribution: same gate as the graph gallery.
  const requireGalleryProfile = (): boolean => {
    const err = galleryPublishError(profile.first_name, profile.username);
    if (!err) return true;
    toast({
      title: "Profile required",
      description: err,
      variant: "destructive",
    });
    window.dispatchEvent(new Event("fewer-open-settings-account"));
    return false;
  };

  const loadThemes = useCallback(async () => {
    if (localThemes) {
      // Local theme library (T-101): the standalone keeps themes as files.
      setSharedIds(new Set());
      try {
        setSavedThemes(await localThemes.list());
      } catch {
        setSavedThemes([]);
      }
      return;
    }
    if (!user) {
      setSavedThemes([]);
      setSharedIds(new Set());
      return;
    }
    setThemesLoading(true);
    try {
      const res = await fetch("/api/themes");
      if (res.status === 401) {
        setSavedThemes([]);
        setSharedIds(new Set());
        return;
      }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `Failed to load (${res.status})`);
      if (Array.isArray(json.themes)) setSavedThemes(json.themes);
      // Track which saved themes are currently published to the gallery.
      const shareRes = await fetch("/api/themes/share");
      if (shareRes.ok) {
        const shareJson = await shareRes.json();
        if (Array.isArray(shareJson.shares)) {
          setSharedIds(new Set(shareJson.shares.map((s: { saved_theme_id: string }) => s.saved_theme_id)));
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not load saved themes";
      toast({ title: "Could not load saved themes", description: msg, variant: "destructive" });
    } finally {
      setThemesLoading(false);
    }
  }, [user, toast]);

  const handleSaveTheme = async () => {
    if (!user) return;
    const nameError = validateTextField(saveName, { label: "Name", max: 200, required: true });
    if (nameError) {
      toast({ title: "Could not save theme", description: nameError, variant: "destructive" });
      return;
    }
    const name = safeText(saveName);
    // One skeleton for both destinations (they differed only in the body):
    // save, close, clear, reload, then per-destination toast/publish, in that
    // exact order, and with each destination's own catch default (library
    // failures describe nothing new, account failures fall back to a generic).
    setSaving(true);
    try {
      let savedId = "";
      if (localThemes) {
        await localThemes.save(name, customTheme);
      } else {
        const res = await fetch("/api/themes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, theme: customTheme }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Save failed");
        savedId = json.theme?.id ?? "";
      }
      setSaveOpen(false);
      setSaveName("");
      await loadThemes();
      if (localThemes) {
        toast({ title: "Theme saved", description: `"${name}" saved to the theme library.` });
      } else if (shareGallery && savedId) {
        await publishTheme(savedId, name);
      } else {
        toast({ title: "Theme saved", description: `"${name}" saved to your account.` });
      }
      if (!localThemes) {
        setShareGallery(false);
        setGalleryTitle("");
        setGalleryDescription("");
      }
    } catch (err) {
      let msg: string | undefined;
      if (err instanceof Error) msg = err.message;
      // Library failures describe nothing new; account failures fall back to a generic.
      else if (!localThemes) msg = "Could not save theme";
      toast({ title: "Could not save", description: msg, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  /** Publish a saved theme to the gallery (one row per saved theme; idempotent). */
  const publishTheme = async (id: string, themeName: string) => {
    if (!user) return;
    if (!requireGalleryProfile()) return;
    setSharingId(id);
    try {
      const res = await fetch("/api/themes/share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, title: safeText(galleryTitle), description: safeText(galleryDescription) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Publish failed");
      // Reload shares so the editor stays in sync even if the saved theme name
      // was edited since the last publish.
      setSharedIds((prev) => new Set(prev).add(id));
      toast({
        title: "Published to the gallery",
        description: `"${galleryTitle.trim() || themeName}" is now live in the community gallery.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not publish theme";
      toast({ title: "Could not publish", description: msg, variant: "destructive" });
    } finally {
      setSharingId(null);
    }
  };

  /** Remove a saved theme from the gallery (keeps the saved theme itself). */
  const unpublishTheme = async (id: string, themeName: string) => {
    if (!user) return;
    setSharingId(id);
    try {
      const res = await fetch(`/api/themes/share?saved_theme_id=${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Unpublish failed");
      setSharedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      toast({ title: "Removed from the gallery", description: `"${themeName}" is no longer listed.` });
    } catch {
      toast({ title: "Could not unpublish theme", variant: "destructive" });
    } finally {
      setSharingId(null);
    }
  };

  const handleDeleteTheme = async (id: string, name: string) => {
    if (localThemes) {
      try {
        await localThemes.remove(id);
        setSavedThemes((themes) => themes.filter((t) => t.id !== id));
        toast({ title: "Deleted", description: `\"${name}\" removed.` });
      } catch {
        toast({ title: "Could not delete", variant: "destructive" });
      }
      return;
    }
    if (!user) return;
    try {
      const res = await fetch(`/api/themes/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Delete failed");
      setSavedThemes((themes) => themes.filter((t) => t.id !== id));
      toast({ title: "Deleted", description: `"${name}" removed.` });
    } catch {
      toast({ title: "Could not delete", variant: "destructive" });
    }
  };

  const handleRenameTheme = async (id: string) => {
    if (localThemes) {
      const nameError = validateTextField(renameValue, { label: "Name", max: 200 });
      if (nameError) {
        toast({ title: "Could not rename theme", description: nameError, variant: "destructive" });
        return;
      }
      const name = safeText(renameValue);
      const theme = savedThemes.find((t) => t.id === id);
      if (!theme || !name || name === theme.name) {
        setRenamingId(null);
        return;
      }
      try {
        const updated = await localThemes.save(name, theme.theme, id);
        setSavedThemes((themes) => themes.map((t) => (t.id === id ? updated : t)));
        setRenamingId(null);
      } catch {
        toast({ title: "Could not rename", variant: "destructive" });
      }
      return;
    }
    if (!user) return;
    const nameError = validateTextField(renameValue, { label: "Name", max: 200 });
    if (nameError) {
      toast({ title: "Could not rename theme", description: nameError, variant: "destructive" });
      return;
    }
    const name = safeText(renameValue);
    const theme = savedThemes.find((t) => t.id === id);
    if (!theme) return;
    if (!name || name === theme.name) {
      setRenamingId(null);
      return;
    }
    try {
      // Rename only (upsert with existing id): preserve the saved theme data.
      const res = await fetch("/api/themes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, name, theme: theme.theme }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Rename failed");
      setSavedThemes((themes) => themes.map((t) => (t.id === id ? { ...t, ...json.theme } : t)));
      setRenamingId(null);
      toast({ title: "Renamed", description: `Theme renamed to "${name}".` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not rename theme";
      toast({ title: "Could not rename", description: msg, variant: "destructive" });
    }
  };

  const handleChange = (key: keyof CustomTheme, value: CustomThemeColor) => {
    // Merge with the current slot so partial updates (e.g. the main color
    // picker's {color, opacity}) never drop the slot's gradient fields.
    commitCustomTheme({ [key]: { ...customTheme[key], ...value } } as Partial<CustomTheme>);
  };

  /** Patch a slot, preserving gradient fields and opacity unless overridden. */
  const patchSlot = useCallback(
    (key: keyof CustomTheme, patch: Partial<CustomThemeColor>) => {
      const current = customTheme[key];
      handleChange(key, { ...current, ...patch });
    },
    [customTheme, handleChange],
  );

  /** Set (or clear, with null) one hierarchy level's card body. The list is
   *  padded to the full slot count so an index never shifts. */
  const setLevelColor = useCallback(
    (kind: "folder" | "file", slot: number, value: CustomThemeColor | null) => {
      const current = customTheme.cardBgByLevel ?? {};
      const list: (CustomThemeColor | null)[] = Array.from(
        { length: CARD_LEVEL_SLOTS },
        (_, i) => current[kind]?.[i] ?? null,
      );
      list[slot] = value;
      commitCustomTheme({ cardBgByLevel: { ...current, [kind]: list } });
    },
    [customTheme, commitCustomTheme],
  );

  const toggleGradient = useCallback(
    (key: keyof CustomTheme) => {
      const current = customTheme[key];
      const has = Boolean(current.gradientTo && current.gradientTo.length > 0);
      if (has) {
        patchSlot(key, { gradientTo: null, gradientAngle: 135 });
      } else {
        // Suggest a sensible endpoint (darker for light colors, lighter for dark).
        patchSlot(key, { gradientTo: suggestGradientEnd(current.color), gradientAngle: 135 });
      }
    },
    [customTheme, patchSlot],
  );

  const updateGradientEnd = useCallback(
    (key: keyof CustomTheme, c: string) => {
      patchSlot(key, { gradientTo: normalizeGradientEnd(c) });
    },
    [patchSlot],
  );

  const handleColorChange = (key: string, c: string) => {
    handleChange(key as keyof CustomTheme, hexAlphaToColorOpacity(c, customTheme[key as keyof CustomTheme].opacity));
  };

  const getColorWithAlpha = (key: string) => {
    const theme = customTheme[key as keyof CustomTheme];
    return colorOpacityToHexAlpha(theme.color, theme.opacity);
  };

  const isGradientOnKey = (key: string) =>
    isGradientOn(customTheme[key as keyof CustomTheme]);

  // --- per-section undo -------------------------------------------------
  // Diff-based: an effect watches the store's customTheme and records a
  // snapshot of each section *before* it changes. Coalescing collapses a
  // picker drag into one step. History lives in component state, the dialog
  // instance stays mounted (FewerApp renders it unconditionally), so undo
  // survives open/close/minimize within the session.
  const [sectionStacks, setSectionStacks] = useState<Record<string, Partial<CustomTheme>[]>>({});
  const prevThemeRef = useRef(customTheme);
  const lastChangeAtRef = useRef<Record<string, number>>({});
  const undoingRef = useRef(false);

  useEffect(() => {
    const prev = prevThemeRef.current;
    if (prev === customTheme) return;
    const { stacks } = recordSectionChange(
      THEME_EDITOR_SECTIONS,
      prev,
      customTheme,
      sectionStacks,
      lastChangeAtRef.current,
      Date.now(),
      undoingRef.current,
    );
    lastChangeAtRef.current = {}; // reset burst timers after any change
    prevThemeRef.current = customTheme;
    setSectionStacks(stacks);
  }, [customTheme, sectionStacks]);

  const undoSection = useCallback(
    (sectionTitle: string) => {
      const currentStack = sectionStacks[sectionTitle] ?? [];
      const { snapshot, stack } = popSectionUndo(currentStack);
      if (!snapshot) return;
      undoingRef.current = true;
      lastChangeAtRef.current[sectionTitle] = 0; // next real edit starts a fresh burst
      setSectionStacks((s) => ({ ...s, [sectionTitle]: stack }));
      commitCustomTheme(snapshot);
      // Release on next tick so the resulting store change isn't recorded.
      queueMicrotask(() => { undoingRef.current = false; });
    },
    [sectionStacks, commitCustomTheme],
  );

  // Position + minimize + drag state
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [minimized, setMinimized] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const dragStartRef = useRef({ x: 0, y: 0, posX: 0, posY: 0 });

  useEffect(() => {
    setPosition(clampPosition(
      Math.max(0, window.innerWidth - dialogWidth(window.innerWidth) - 20),
      Math.max(TOP_OFFSET, window.innerHeight / 2 - 250),
      window.innerWidth,
      window.innerHeight,
    ));
  }, []);

  const handlePointerDown = useCallback((e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("button, input, [role='slider']")) return;
    setIsDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY, posX: position.x, posY: position.y };
    e.preventDefault();
  }, [position]);

  useEffect(() => {
    if (!isDragging) return;
    const handlePointerMove = (e: PointerEvent) => {
      const newX = dragStartRef.current.posX + (e.clientX - dragStartRef.current.x);
      const newY = dragStartRef.current.posY + (e.clientY - dragStartRef.current.y);
      const h = dialogRef.current?.offsetHeight;
      setPosition(clampPosition(newX, newY, window.innerWidth, window.innerHeight, h));
    };
    const handlePointerUp = () => setIsDragging(false);
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
    };
  }, [isDragging]);

  const handleMinimize = useCallback(() => {
    // minimize = close + remember: drop open state so the toolbar button's
    // setThemeEditorOpen(true) becomes a real false->true transition later.
    setMinimized(true)
    setThemeEditorOpen(false)
  }, [])

  // Un-minimize on any genuine open transition (e.g. the toolbar button reopens).
  // Must run before the early returns below (rules-of-hooks).
  useEffect(() => {
    if (themeEditorOpen) setMinimized(false)
  }, [themeEditorOpen])

  // Minimized: small docked pill (draggable, snaps to edges). Check this BEFORE
  // the !themeEditorOpen guard so the pill survives the close.
  if (minimized) {
    return (
      <MinimizedDialogPill
        icon={<Palette className="h-3.5 w-3.5" />}
        label="Theme"
        onRestore={() => { setMinimized(false); setThemeEditorOpen(true); }}
      />
    )
  }

  if (!themeEditorOpen) return null

  // Group presets by category
  const groupedPresets = THEME_PRESETS.reduce((acc, preset) => {
    if (!acc[preset.category]) acc[preset.category] = [];
    acc[preset.category].push(preset);
    return acc;
  }, {} as Record<string, typeof THEME_PRESETS>);

  // Full dialog
  return (
    <div
      ref={dialogRef}
      className="fixed z-50 flex flex-col rounded-2xl border border-border/60 bg-background/95 backdrop-blur-xl shadow-2xl overflow-hidden"
      style={{ left: position.x, top: position.y, width: dialogWidth(window.innerWidth), maxHeight: "85vh", touchAction: "none" }}
    >
      {/* Header - draggable */}
      <div
        className="flex items-center justify-between border-b border-border/40 px-3 py-2 cursor-grab select-none"
        onPointerDown={handlePointerDown}
      >
        <div className="flex items-center gap-2">
          <GripVertical className="h-4 w-4 text-muted-foreground/50" />
          <Label className="flex items-center gap-1.5 text-xs font-medium text-foreground">
            <Palette className="h-3.5 w-3.5" />
            Custom Theme
          </Label>
        </div>
        <div className="flex items-center gap-1">
          <Popover open={saveOpen} onOpenChange={setSaveOpen}>
            <PopoverTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-6 gap-1 px-2 text-2xs"
                disabled={saving}
                title="Save this theme to your account"
              >
                {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
                Save
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-72 p-2 space-y-2" align="start" sideOffset={4}>
              <Label className="text-2xs font-medium text-muted-foreground">
                Save custom theme
              </Label>
              <Input
                value={saveName}
                onChange={(e) => setSaveName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleSaveTheme();
                  }
                }}
                placeholder="Theme name…"
                className="h-8 text-xs"
                autoFocus
              />
              {user && (
                <>
                  <label className="flex cursor-pointer items-center gap-2">
                    <Checkbox
                      checked={shareGallery}
                      onCheckedChange={(checked) => setShareGallery(checked === true)}
                    />
                    <span className="text-2xs text-foreground/80">Share to the community gallery</span>
                  </label>
                  {shareGallery && (
                    <>
                      <Input
                        value={galleryTitle}
                        onChange={(e) => setGalleryTitle(e.target.value)}
                        placeholder="Gallery title (defaults to theme name)"
                        className="h-8 text-xs"
                      />
                      <Input
                        value={galleryDescription}
                        onChange={(e) => setGalleryDescription(e.target.value)}
                        placeholder="Short description (optional)"
                        className="h-8 text-xs"
                      />
                    </>
                  )}
                </>
              )}
              <Button size="sm" className="w-full h-8 text-xs" disabled={saving} onClick={handleSaveTheme}>
                {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
                {localThemes ? "Save theme" : user && shareGallery ? "Save & publish" : "Save to account"}
              </Button>
            </PopoverContent>
          </Popover>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 gap-1 px-2 text-2xs"
            onClick={resetToDefaultTheme}
            title="Reset to the default custom theme"
          >
            <RotateCcw className="h-3 w-3" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 w-6 p-0"
            onClick={handleMinimize}
            title="Minimize to dock"
          >
            <Minus className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 w-6 p-0"
            onClick={() => setThemeEditorOpen(false)}
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Content - scrollable */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {/* Preset Themes */}
        <div className="space-y-1.5">
          <Label className="text-2xs font-semibold text-muted-foreground/60">
            Preset Themes
          </Label>
          <Popover
            open={presetOpen}
            onOpenChange={(open) => {
              setPresetOpen(open);
              if (open) loadThemes();
            }}
          >
            <PopoverTrigger asChild>
              <button
                type="button"
                className="flex w-full items-center justify-between rounded-lg border border-border/40 bg-background/60 px-2.5 py-1.5 text-2xs text-foreground hover:bg-background/80 transition-colors"
              >
                <span>Select a theme preset...</span>
                <ChevronDown className="h-3 w-3 text-muted-foreground" />
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-[calc(min(360px,100vw-16px)-24px)] p-1.5 max-h-[300px] overflow-y-auto" align="start">
              {/* Saved-to-cloud themes, grouped under "Custom" */}
              <div key="custom" className="mb-1.5">
                <div className="flex items-center justify-between px-2 py-1 text-2xs font-semibold text-muted-foreground/40">
                  <span>Custom</span>
                  {themesLoading && <Loader2 className="h-2.5 w-2.5 animate-spin" />}
                </div>
                {can("savedThemes", tier) && savedThemes.length > 0 ? (
                  savedThemes.map((t) => (
                    <div
                      key={t.id}
                      className="group flex w-full items-center gap-2 rounded-md px-2 py-1 text-2xs text-left"
                    >
                      <div className="flex gap-0.5 shrink-0">
                        <div className="h-2.5 w-2.5 rounded-full" style={{ background: t.theme.folderIcon?.color }} />
                        <div className="h-2.5 w-2.5 rounded-full" style={{ background: t.theme.fileIcon?.color }} />
                        <div className="h-2.5 w-2.5 rounded-full" style={{ background: t.theme.background?.color }} />
                      </div>
                      {renamingId === t.id ? (
                        <Input
                          value={renameValue}
                          onChange={(e) => setRenameValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") handleRenameTheme(t.id);
                            if (e.key === "Escape") setRenamingId(null);
                          }}
                          autoFocus
                          onClick={(e) => e.stopPropagation()}
                          className="h-6 flex-1 min-w-0 text-xs px-1.5"
                        />
                      ) : (
                        <button
                          onClick={() => commitCustomTheme(t.theme)}
                          className="flex flex-1 min-w-0 items-center gap-1 text-left"
                          title={`Apply "${t.name}"`}
                        >
                          <span className="truncate text-foreground/80">{t.name}</span>
                        </button>
                      )}
                      {renamingId === t.id ? (
                        <>
                          <button
                            onClick={() => handleRenameTheme(t.id)}
                            className="shrink-0 rounded p-0.5 text-green-500 hover:bg-foreground/10 transition-colors"
                            title="Save name"
                          >
                            <Check className="h-3 w-3" />
                          </button>
                          <button
                            onClick={() => setRenamingId(null)}
                            className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-foreground/10 transition-colors"
                            title="Cancel"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </>
                      ) : (
                        <>
                          {!localThemes && (
                          <button
                            onClick={() => {
                              const shared = sharedIds.has(t.id);
                              if (sharingId == null) {
                                if (shared) unpublishTheme(t.id, t.name);
                                else publishTheme(t.id, t.name);
                              }
                            }}
                            className={`shrink-0 rounded p-0.5 transition-colors ${
                              sharingId === t.id
                                ? "text-muted-foreground animate-pulse"
                                : sharedIds.has(t.id)
                                  ? "text-green-600 hover:bg-green-500/10"
                                  : "text-muted-foreground/50 hover:text-foreground"
                            }`}
                            title={
                              sharedIds.has(t.id)
                                ? `"${t.name}" is in the gallery: click to unshare`
                                : `Publish "${t.name}" to the gallery`
                            }
                          >
                            <Globe className="h-3 w-3" />
                          </button>
                          )}
                          <button
                            onClick={() => { setRenamingId(t.id); setRenameValue(t.name); }}
                            className="shrink-0 rounded p-0.5 text-muted-foreground/50 hover:text-foreground transition-colors"
                            title="Rename"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            onClick={() => handleDeleteTheme(t.id, t.name)}
                            className="shrink-0 rounded p-0.5 text-muted-foreground/50 hover:text-destructive transition-colors"
                            title={`Delete "${t.name}"`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </>
                      )}
                    </div>
                  ))
                ) : (
                  <div className="flex items-center gap-1.5 px-2 py-1.5 text-2xs text-muted-foreground/60">
                    {user || localThemes ? "No saved themes yet. Use Save to store one." : "Sign in to sync custom themes to your account."}
                  </div>
                )}
              </div>
              {Object.entries(groupedPresets).map(([category, presets]) => (
                <div key={category} className="mb-1.5">
                  <div className="px-2 py-1 text-2xs font-semibold text-muted-foreground/40">
                    {category}
                  </div>
                  {presets.map((preset) => (
                    <button
                      key={preset.name}
                      onClick={() => commitCustomTheme(preset.theme)}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-2xs hover:bg-muted/50 transition-colors text-left"
                    >
                      <div className="flex gap-0.5 shrink-0">
                        <div className="h-2.5 w-2.5 rounded-full" style={{ background: preset.theme.folderIcon.color }} />
                        <div className="h-2.5 w-2.5 rounded-full" style={{ background: preset.theme.fileIcon.color }} />
                        <div className="h-2.5 w-2.5 rounded-full" style={{ background: preset.theme.background.color }} />
                      </div>
                      <span className="text-foreground/80">{preset.name}</span>
                    </button>
                  ))}
                </div>
              ))}
            </PopoverContent>
          </Popover>
        </div>
        {THEME_EDITOR_SECTIONS.map((section) => (
          <div key={section.title} className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label className="text-2xs font-semibold text-muted-foreground/60">
                {section.title}
              </Label>
              <button
                type="button"
                onClick={() => undoSection(section.title)}
                disabled={sectionUndoDepth(section.title, sectionStacks) === 0}
                title={`Undo changes to ${section.title}`}
                className="rounded-md p-0.5 text-muted-foreground/60 transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-30"
              >
                <Undo2 className="h-3 w-3" />
              </button>
            </div>
            <div className="space-y-1.5">
              {section.keys.map((meta) => (
                <div key={meta.key}>
                  <div
                    className="flex items-center justify-between gap-2 rounded-lg border border-border/40 bg-background/40 px-2 py-1.5 cursor-pointer hover:bg-background/60 transition-colors"
                    onClick={() => setExpandedPicker(expandedPicker === meta.key ? null : meta.key)}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <div
                        className="h-5 w-5 shrink-0 rounded-md border border-border"
                        style={{ background: toCssValue(customTheme[meta.key]) }}
                        title={`${meta.label}: ${meta.description}`}
                      />
                      <Label
                        className="truncate text-2xs font-medium text-foreground/80"
                        title={`${meta.label}: ${meta.description}`}
                      >
                        {meta.label}
                      </Label>
                      {meta.gradientCssVar && isGradientOnKey(meta.key) && (
                        <span className="shrink-0 rounded-sm border border-border/60 bg-muted/40 px-1 py-px text-2xs font-semibold text-muted-foreground">
                          Gradient
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                      <ContrastControls
                        theme={customTheme}
                        slotKey={meta.key as PaletteKey}
                        onFix={(color) =>
                          handleChange(meta.key, { color, opacity: customTheme[meta.key].opacity })
                        }
                      />
                      <input
                        type="text"
                        value={customTheme[meta.key].color}
                        onChange={(e) =>
                          handleChange(meta.key, { color: e.target.value, opacity: customTheme[meta.key].opacity })
                        }
                        className="w-20 rounded-md border border-border bg-background px-1.5 py-1 font-mono text-2xs text-foreground"
                      />
                    </div>
                  </div>
                  {expandedPicker === meta.key && (
                    <div className="mt-2 rounded-lg border border-border/40 bg-background/60 p-3 space-y-3">
                      <div className="rounded-lg overflow-hidden">
                        <HexAlphaColorPicker
                          color={getColorWithAlpha(meta.key)}
                          onChange={(c) => handleColorChange(meta.key, c)}
                          style={{ width: "100%", height: 160 }}
                        />
                      </div>
                      {meta.gradientCssVar && (
                        <div className="space-y-2 rounded-lg border border-border/40 bg-background/40 p-2">
                          <div className="flex items-center justify-between">
                            <Label className="text-2xs font-semibold text-muted-foreground/60">
                              Gradient
                            </Label>
                            <button
                              type="button"
                              onClick={() => toggleGradient(meta.key)}
                              className={`rounded-md border px-2 py-0.5 text-2xs font-medium transition-colors ${
                                isGradientOnKey(meta.key)
                                  ? "border-border/60 bg-foreground/5 text-foreground"
                                  : "border-border/40 text-muted-foreground hover:text-foreground"
                              }`}
                            >
                              {isGradientOnKey(meta.key) ? "On" : "Add"}
                            </button>
                          </div>
                          {isGradientOnKey(meta.key) && (
                            <div className="space-y-3">
                              <div
                                className="h-4 w-full rounded-md border border-border"
                                style={{ background: toCssValue(customTheme[meta.key]) }}
                                title="Gradient preview"
                              />
                              <div className="rounded-lg overflow-hidden">
                                <HexAlphaColorPicker
                                  color={colorOpacityToHexAlpha(
                                    customTheme[meta.key].gradientTo!,
                                    customTheme[meta.key].opacity,
                                  )}
                                  onChange={(c) => updateGradientEnd(meta.key, c)}
                                  style={{ width: "100%", height: 160 }}
                                />
                              </div>
                              <div className="flex items-center gap-2">
                                <div className="relative flex-1">
                                  <HexColorInput
                                    color={customTheme[meta.key].gradientTo!}
                                    onChange={(c) => updateGradientEnd(meta.key, c)}
                                    prefixed
                                    className="w-full rounded-md border border-border bg-background px-2 py-1.5 pl-5 font-mono text-xs text-foreground"
                                  />
                                  <span className="absolute left-1.5 top-1/2 -translate-y-1/2 text-2xs text-muted-foreground">
                                    #
                                  </span>
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                <Label className="shrink-0 text-2xs text-muted-foreground">
                                  Angle
                                </Label>
                                <input
                                  type="range"
                                  min={0}
                                  max={360}
                                  step={15}
                                  value={customTheme[meta.key].gradientAngle ?? 135}
                                  onChange={(e) =>
                                    patchSlot(meta.key, { gradientAngle: Number(e.target.value) })
                                  }
                                  className="flex-1 cursor-pointer accent-foreground"
                                  title="Gradient angle (degrees)"
                                />
                                <span className="shrink-0 w-10 text-right font-mono text-xs tabular-nums text-foreground/70">
                                  {customTheme[meta.key].gradientAngle ?? 135}°
                                </span>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                      <div className="flex items-center gap-2">
                        <div className="relative flex-1">
                          <HexColorInput
                            color={customTheme[meta.key].color}
                            onChange={(c) => handleChange(meta.key, { color: c, opacity: customTheme[meta.key].opacity })}
                            prefixed
                            className="w-full rounded-md border border-border bg-background px-2 py-1.5 pl-5 font-mono text-xs text-foreground"
                          />
                          <span className="absolute left-1.5 top-1/2 -translate-y-1/2 text-2xs text-muted-foreground">#</span>
                        </div>
                        <span className="shrink-0 rounded-md border border-border bg-background px-2 py-1.5 font-mono text-xs tabular-nums text-foreground/70">
                          {Math.round(customTheme[meta.key].opacity * 100)}%
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
        <CardLevelColors
          theme={customTheme}
          expanded={expandedPicker}
          onToggle={setExpandedPicker}
          onChange={setLevelColor}
        />
      </div>
    </div>
  );
}