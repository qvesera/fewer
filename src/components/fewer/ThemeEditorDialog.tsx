"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useGraphStore } from "@/store/graphStore";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { MinimizedDialogPill } from "@/components/ui/dialog";
import {
  Check, ChevronDown, Globe, GripVertical, Loader2, Minus, Palette, Pencil, Redo2, RotateCcw, Save, Trash2, Undo2, X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { toCssValue } from "@/lib/fewer/themeColors";
import {
  CARD_LEVEL_SLOTS,
  DEFAULT_CUSTOM_THEME,
  type CustomTheme,
  type CustomThemeColor,
  type SavedTheme,
} from "@/lib/fewer/types";
import { cardLevelColor, effectiveCardLevelColor } from "@/lib/fewer/cardLevels";
import { THEME_PRESETS } from "@/lib/fewer/themePresets";
import { GALLERY_CHANGED_EVENT } from "@/lib/fewer/galleryData";
import { can } from "@/lib/fewer/tiers";
import type { ThemesBackend } from "@/lib/fewer/themesData";
import { safeText, validateTextField } from "@/lib/fewer/textValidation";
import { useAuth } from "@/hooks/use-auth";
import { useProfile } from "@/hooks/use-profile";
import { useToast } from "@/hooks/use-toast";
import {
  TOP_OFFSET,
  clampPosition,
  dialogWidth,
  galleryPublishError,
  isGradientOn,
  levelSlotContrast,
  slotContrast,
  type PaletteKey,
} from "@/lib/fewer/themeEditor";
import {
  EMPTY_THEME_HISTORY,
  THEME_TABS,
  contrastAudit,
  fixAllContrast,
  levelSlotId,
  pushThemeHistory,
  redoTheme,
  slotPreviewParts,
  themeIdentity,
  themeIdentityLabel,
  themeKey,
  undoTheme,
  type SlotId,
  type ThemeHistory,
  type ThemeTabId,
} from "@/lib/fewer/themeUi";
import { ThemePreview } from "./ThemePreview";
import { ThemeSlotRow } from "./ThemeSlotRow";
import { ThemeSlotEditor } from "./ThemeSlotEditor";

/**
 * The Custom Theme dialog (rebuilt in T-408). Orientation first: the header
 * names the theme and carries undo/redo, the preview shows what the slots
 * paint, tabs replace one long scroll, and one anchored editor edits the
 * selected slot so opening a slot never moves the rows. Everything still
 * applies live to the canvas.
 */
export function ThemeEditorDialog({ localThemes }: { localThemes?: ThemesBackend } = {}) {
  const themeEditorOpen = useGraphStore((s) => s.themeEditorOpen);
  const setThemeEditorOpen = useGraphStore((s) => s.setThemeEditorOpen);
  const customTheme = useGraphStore((s) => s.customTheme);
  const setCustomTheme = useGraphStore((s) => s.setCustomTheme);
  const resetCustomTheme = useGraphStore((s) => s.resetCustomTheme);
  const setThemeMode = useGraphStore((s) => s.setThemeMode);
  const { user } = useAuth();
  const tier = useGraphStore((s) => s.tier);
  const profile = useProfile();
  const { toast } = useToast();

  // Any edit made here is a request to see the custom theme: switching to custom
  // mode is what paints it over the light/dark palettes.
  const commitCustomTheme = useCallback(
    (next: Partial<CustomTheme>) => {
      setCustomTheme(next);
      if (useGraphStore.getState().themeMode !== "custom") setThemeMode("custom");
    },
    [setCustomTheme, setThemeMode],
  );
  const resetToDefaultTheme = useCallback(() => {
    resetCustomTheme();
    if (useGraphStore.getState().themeMode !== "custom") setThemeMode("custom");
  }, [resetCustomTheme, setThemeMode]);

  /* ------------------------------ saved themes ---------------------------- */
  const [savedThemes, setSavedThemes] = useState<SavedTheme[]>([]);
  const [themesLoading, setThemesLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [saveOpen, setSaveOpen] = useState(false);
  const [themesOpen, setThemesOpen] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  // Gallery publishing: opt-in when saving + per-theme publish state.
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
    toast({ title: "Profile required", description: err, variant: "destructive" });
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

  // The header names the theme on screen, so the saved list has to be loaded
  // when the dialog opens, not only when its menu is opened.
  useEffect(() => {
    if (themeEditorOpen) void loadThemes();
  }, [themeEditorOpen, loadThemes]);

  const handleSaveTheme = async () => {
    if (!user && !localThemes) return;
    const nameError = validateTextField(saveName, { label: "Name", max: 200, required: true });
    if (nameError) {
      toast({ title: "Could not save theme", description: nameError, variant: "destructive" });
      return;
    }
    const name = safeText(saveName);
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
      setBaselineKey(themeKey(customTheme));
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
      setSharedIds((prev) => new Set(prev).add(id));
      // A published theme joins the community gallery: let the Gallery tab
      // invalidate its cache and reload (T-413).
      window.dispatchEvent(new Event(GALLERY_CHANGED_EVENT));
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
      window.dispatchEvent(new Event(GALLERY_CHANGED_EVENT));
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
        toast({ title: "Deleted", description: `"${name}" removed.` });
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
    const nameError = validateTextField(renameValue, { label: "Name", max: 200 });
    if (nameError) {
      toast({ title: "Could not rename theme", description: nameError, variant: "destructive" });
      return;
    }
    const theme = savedThemes.find((t) => t.id === id);
    if (!theme) return;
    const name = safeText(renameValue);
    if (!name || name === theme.name) {
      setRenamingId(null);
      return;
    }
    if (localThemes) {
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

  /* ------------------------------- ui state -------------------------------- */
  const [tab, setTab] = useState<ThemeTabId>("canvas");
  const [selectedSlot, setSelectedSlot] = useState<SlotId | null>(null);
  const [hoverSlot, setHoverSlot] = useState<SlotId | null>(null);
  const [auditOpen, setAuditOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const dragStartRef = useRef({ x: 0, y: 0, posX: 0, posY: 0 });

  /* --------------------------- identity and dirty -------------------------- */
  const identity = useMemo(() => themeIdentity(customTheme, savedThemes), [customTheme, savedThemes]);
  const [baselineKey, setBaselineKey] = useState(() => themeKey(customTheme));
  const dirty = themeKey(customTheme) !== baselineKey;

  /* -------------------------------- history -------------------------------- */
  const [history, setHistory] = useState<ThemeHistory>(EMPTY_THEME_HISTORY);
  const lastChangeAtRef = useRef(0);
  const prevThemeRef = useRef(customTheme);
  const applyingRef = useRef(false);

  useEffect(() => {
    const prev = prevThemeRef.current;
    if (prev === customTheme) return;
    prevThemeRef.current = customTheme;
    if (applyingRef.current) {
      applyingRef.current = false;
      return;
    }
    const next = pushThemeHistory(history, prev, Date.now(), lastChangeAtRef.current);
    lastChangeAtRef.current = next.lastAt;
    setHistory(next.history);
    // `history` is not a dependency on purpose: undo/redo set it and the theme
    // together, and the applyingRef guard skips their customTheme change.
  }, [customTheme]);

  const undo = useCallback(() => {
    const res = undoTheme(history, customTheme);
    if (!res) return;
    setHistory(res.history);
    lastChangeAtRef.current = 0;
    applyingRef.current = true;
    commitCustomTheme(res.theme);
  }, [history, customTheme, commitCustomTheme]);

  const redo = useCallback(() => {
    const res = redoTheme(history, customTheme);
    if (!res) return;
    setHistory(res.history);
    lastChangeAtRef.current = 0;
    applyingRef.current = true;
    commitCustomTheme(res.theme);
  }, [history, customTheme, commitCustomTheme]);

  const canUndo = history.past.length > 0;
  const canRedo = history.future.length > 0;

  // Escape closes the open slot editor first, then the dialog. Ctrl+Z /
  // Ctrl+Shift+Z undo and redo the theme (global shortcuts are already off
  // while any dialog is open, and an input owns its own undo).
  useEffect(() => {
    if (!themeEditorOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (selectedSlot) setSelectedSlot(null);
        else setThemeEditorOpen(false);
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "z") return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [themeEditorOpen, selectedSlot, undo, redo, setThemeEditorOpen]);

  const applyTheme = useCallback(
    (theme: CustomTheme) => {
      commitCustomTheme(theme);
      setBaselineKey(themeKey(theme));
      setSelectedSlot(null);
    },
    [commitCustomTheme],
  );

  const resetAll = useCallback(() => {
    resetToDefaultTheme();
    setBaselineKey(themeKey(DEFAULT_CUSTOM_THEME));
    setSelectedSlot(null);
    setResetOpen(false);
  }, [resetToDefaultTheme]);

  /* ------------------------------ slot edits -------------------------------- */
  const handleSlotChange = useCallback(
    (key: PaletteKey, patch: Partial<CustomThemeColor>) => {
      const current = useGraphStore.getState().customTheme[key];
      commitCustomTheme({ [key]: { ...current, ...patch } } as Partial<CustomTheme>);
    },
    [commitCustomTheme],
  );

  const setLevelColor = useCallback(
    (kind: "folder" | "file", slot: number, value: CustomThemeColor | null) => {
      const current = useGraphStore.getState().customTheme.cardBgByLevel ?? {};
      const list: (CustomThemeColor | null)[] = Array.from(
        { length: CARD_LEVEL_SLOTS },
        (_, i) => current[kind]?.[i] ?? null,
      );
      list[slot] = value;
      commitCustomTheme({ cardBgByLevel: { ...current, [kind]: list } });
    },
    [commitCustomTheme],
  );

  /** Turn generated depth colours on or off (T-410). Explicit level overrides
   *  stay either way; `auto: false` is dropped by the migration. */
  const setDepthAuto = useCallback(
    (on: boolean) => {
      const current = useGraphStore.getState().customTheme.cardBgByLevel ?? {};
      commitCustomTheme({ cardBgByLevel: { ...current, auto: on } });
    },
    [commitCustomTheme],
  );

  /* -------------------------------- audit ----------------------------------- */
  const audit = useMemo(() => contrastAudit(customTheme), [customTheme]);
  const fixAll = useCallback(() => {
    const { theme, fixed } = fixAllContrast(useGraphStore.getState().customTheme);
    if (!fixed) return;
    commitCustomTheme(theme);
    toast({
      title: "Contrast fixed",
      description: `${fixed} colour${fixed === 1 ? "" : "s"} adjusted to reach its target.`,
    });
  }, [commitCustomTheme, toast]);

  const selectedParts = useMemo(
    () => (selectedSlot ? slotPreviewParts(selectedSlot) : null),
    [selectedSlot],
  );
  const hoverParts = useMemo(() => (hoverSlot ? slotPreviewParts(hoverSlot) : null), [hoverSlot]);

  /* ------------------------ position, drag, minimize ----------------------- */
  useEffect(() => {
    setPosition(
      clampPosition(
        Math.max(0, window.innerWidth - dialogWidth(window.innerWidth) - 20),
        Math.max(TOP_OFFSET, window.innerHeight / 2 - 280),
        window.innerWidth,
        window.innerHeight,
      ),
    );
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent) => {
      if ((e.target as HTMLElement).closest("button, input, [role='slider'], [role='tab']")) return;
      setIsDragging(true);
      dragStartRef.current = { x: e.clientX, y: e.clientY, posX: position.x, posY: position.y };
      e.preventDefault();
    },
    [position],
  );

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
    // minimize = close + remember: the toolbar button's setThemeEditorOpen(true)
    // then reads as a real false->true transition later.
    setMinimized(true);
    setThemeEditorOpen(false);
  }, [setThemeEditorOpen]);

  // Un-minimize on any genuine open transition. Must run before the early
  // returns below (rules-of-hooks).
  useEffect(() => {
    if (themeEditorOpen) setMinimized(false);
  }, [themeEditorOpen]);

  if (minimized) {
    return (
      <MinimizedDialogPill
        icon={<Palette className="h-3.5 w-3.5" />}
        label="Theme"
        onRestore={() => {
          setMinimized(false);
          setThemeEditorOpen(true);
        }}
      />
    );
  }

  if (!themeEditorOpen) return null;

  const groupedPresets = THEME_PRESETS.reduce(
    (acc, preset) => {
      if (!acc[preset.category]) acc[preset.category] = [];
      acc[preset.category].push(preset);
      return acc;
    },
    {} as Record<string, typeof THEME_PRESETS>,
  );

  const activeTab = THEME_TABS.find((t) => t.id === tab) ?? THEME_TABS[0];

  return (
    <div
      ref={dialogRef}
      data-theme-editor=""
      className="fixed z-50 flex flex-col rounded-2xl border border-border/60 bg-background/95 backdrop-blur-xl shadow-2xl overflow-hidden"
      style={{ left: position.x, top: position.y, width: dialogWidth(window.innerWidth), maxHeight: "85vh", touchAction: "none" }}
    >
      {/* Header: theme identity, undo/redo, save, reset, minimize, close */}
      <div
        className="flex items-center justify-between gap-1 border-b border-border/40 px-2 py-1.5 cursor-grab select-none"
        onPointerDown={handlePointerDown}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <GripVertical className="h-4 w-4 shrink-0 text-muted-foreground/50" />
          <Popover
            open={themesOpen}
            onOpenChange={(open) => {
              setThemesOpen(open);
              if (open) void loadThemes();
            }}
          >
            <PopoverTrigger asChild>
              <button
                type="button"
                title="Themes"
                className="flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-0.5 text-xs font-medium text-foreground transition-colors hover:bg-background/60"
              >
                <Palette className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{themeIdentityLabel(identity)}</span>
                {dirty && (
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500"
                    title="Unsaved changes"
                    aria-label="Unsaved changes"
                  />
                )}
                <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" />
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-[calc(min(420px,100vw-16px)-24px)] p-1.5 max-h-[320px] overflow-y-auto" align="start">
              <div className="mb-1.5">
                <div className="flex items-center justify-between px-2 py-1 text-2xs font-semibold text-muted-foreground/40">
                  <span>Saved</span>
                  {themesLoading && <Loader2 className="h-2.5 w-2.5 animate-spin" />}
                </div>
                {can("savedThemes", tier) && savedThemes.length > 0 ? (
                  savedThemes.map((t) => (
                    <div key={t.id} className="group flex w-full items-center gap-2 rounded-md px-2 py-1 text-2xs text-left">
                      <div className="flex shrink-0 gap-0.5">
                        <div className="h-2.5 w-2.5 rounded-full" style={{ background: t.theme.folderIcon?.color }} />
                        <div className="h-2.5 w-2.5 rounded-full" style={{ background: t.theme.fileIcon?.color }} />
                        <div className="h-2.5 w-2.5 rounded-full" style={{ background: t.theme.background?.color }} />
                      </div>
                      {renamingId === t.id ? (
                        <Input
                          value={renameValue}
                          onChange={(e) => setRenameValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void handleRenameTheme(t.id);
                            if (e.key === "Escape") setRenamingId(null);
                          }}
                          autoFocus
                          onClick={(e) => e.stopPropagation()}
                          className="h-6 min-w-0 flex-1 px-1.5 text-xs"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            applyTheme(t.theme);
                            setThemesOpen(false);
                          }}
                          className="flex min-w-0 flex-1 items-center gap-1 text-left"
                          title={`Apply "${t.name}"`}
                        >
                          <span className="truncate text-foreground/80">{t.name}</span>
                        </button>
                      )}
                      {renamingId === t.id ? (
                        <>
                          <button type="button" onClick={() => void handleRenameTheme(t.id)} className="shrink-0 rounded p-0.5 text-green-500 transition-colors hover:bg-foreground/10" title="Save name">
                            <Check className="h-3 w-3" />
                          </button>
                          <button type="button" onClick={() => setRenamingId(null)} className="shrink-0 rounded p-0.5 text-muted-foreground transition-colors hover:bg-foreground/10" title="Cancel">
                            <X className="h-3 w-3" />
                          </button>
                        </>
                      ) : (
                        <>
                          {!localThemes && (
                            <button
                              type="button"
                              onClick={() => {
                                if (sharingId != null) return;
                                if (sharedIds.has(t.id)) void unpublishTheme(t.id, t.name);
                                else void publishTheme(t.id, t.name);
                              }}
                              className={cn(
                                "shrink-0 rounded p-0.5 transition-colors",
                                sharingId === t.id
                                  ? "animate-pulse text-muted-foreground"
                                  : sharedIds.has(t.id)
                                    ? "text-green-600 hover:bg-green-500/10"
                                    : "text-muted-foreground/50 hover:text-foreground",
                              )}
                              title={
                                sharedIds.has(t.id)
                                  ? `"${t.name}" is in the gallery: click to unshare`
                                  : `Publish "${t.name}" to the gallery`
                              }
                            >
                              <Globe className="h-3 w-3" />
                            </button>
                          )}
                          <button type="button" onClick={() => { setRenamingId(t.id); setRenameValue(t.name); }} className="shrink-0 rounded p-0.5 text-muted-foreground/50 transition-colors hover:text-foreground" title="Rename">
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button type="button" onClick={() => void handleDeleteTheme(t.id, t.name)} className="shrink-0 rounded p-0.5 text-muted-foreground/50 transition-colors hover:text-destructive" title={`Delete "${t.name}"`}>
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
                  <div className="px-2 py-1 text-2xs font-semibold text-muted-foreground/40">{category}</div>
                  {presets.map((preset) => (
                    <button
                      key={preset.name}
                      type="button"
                      onClick={() => {
                        applyTheme(preset.theme);
                        setThemesOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-2xs transition-colors hover:bg-muted/50"
                    >
                      <div className="flex shrink-0 gap-0.5">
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

        <div className="flex shrink-0 items-center gap-0.5">
          <Button variant="ghost" size="sm" className="h-6 w-6 p-0" onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)" aria-label="Undo">
            <Undo2 className="h-3 w-3" />
          </Button>
          <Button variant="ghost" size="sm" className="h-6 w-6 p-0" onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo">
            <Redo2 className="h-3 w-3" />
          </Button>
          <Popover open={saveOpen} onOpenChange={setSaveOpen}>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="sm" className="h-6 gap-1 px-2 text-2xs" disabled={saving} title="Save this theme to your account" aria-label="Save theme">
                {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
                Save
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-72 p-2 space-y-2" align="start" sideOffset={4}>
              <Label className="text-2xs font-medium text-muted-foreground">Save custom theme</Label>
              <Input
                value={saveName}
                onChange={(e) => setSaveName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleSaveTheme();
                  }
                }}
                placeholder="Theme name…"
                className="h-8 text-xs"
                autoFocus
              />
              {user && (
                <>
                  <label className="flex cursor-pointer items-center gap-2">
                    <Checkbox checked={shareGallery} onCheckedChange={(checked) => setShareGallery(checked === true)} />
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
              <Button size="sm" className="w-full h-8 text-xs" disabled={saving} onClick={() => void handleSaveTheme()}>
                {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
                {localThemes ? "Save theme" : user && shareGallery ? "Save & publish" : "Save to account"}
              </Button>
            </PopoverContent>
          </Popover>
          <Popover open={resetOpen} onOpenChange={setResetOpen}>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="sm" className="h-6 w-6 p-0" title="Reset to the default custom theme" aria-label="Reset to the default custom theme">
                <RotateCcw className="h-3 w-3" />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-56 p-2 space-y-2" align="end">
              <p className="text-2xs text-muted-foreground">Reset every colour, gradient and depth colour to the default theme?</p>
              <div className="flex justify-end gap-1.5">
                <Button variant="ghost" size="sm" className="h-7 text-2xs" onClick={() => setResetOpen(false)}>
                  Cancel
                </Button>
                <Button size="sm" className="h-7 text-2xs" onClick={resetAll}>
                  Reset
                </Button>
              </div>
            </PopoverContent>
          </Popover>
          <Button variant="ghost" size="sm" className="h-6 w-6 p-0" onClick={handleMinimize} title="Minimize to dock" aria-label="Minimize">
            <Minus className="h-3.5 w-3.5" />
          </Button>
          <Button variant="ghost" size="sm" className="h-6 w-6 p-0" onClick={() => setThemeEditorOpen(false)} title="Close" aria-label="Close">
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Preview, tabs, audit and rows: the only scrolling part */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        <ThemePreview theme={customTheme} selected={selectedParts} hover={hoverParts} />

        <div role="tablist" aria-label="Theme sections" className="flex gap-1">
          {THEME_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => {
                setTab(t.id);
                setSelectedSlot(null);
              }}
              className={cn(
                "flex-1 rounded-md border px-1.5 py-1 text-2xs font-medium transition-colors",
                tab === t.id
                  ? "border-primary/60 bg-primary/10 text-foreground"
                  : "border-border/40 text-muted-foreground hover:text-foreground",
              )}
            >
              {t.title}
            </button>
          ))}
        </div>

        {audit.length > 0 && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 py-1.5">
            <div className="flex items-center gap-2 text-2xs">
              <span className="font-semibold text-amber-700 dark:text-amber-400">
                {audit.length} pair{audit.length === 1 ? "" : "s"} below target
              </span>
              <button
                type="button"
                onClick={fixAll}
                className="ml-auto rounded border border-amber-500/50 px-1.5 py-0.5 font-semibold text-amber-700 hover:bg-amber-500/20 dark:text-amber-400"
              >
                Fix all
              </button>
              <button
                type="button"
                onClick={() => setAuditOpen((v) => !v)}
                aria-expanded={auditOpen}
                className="rounded px-1 py-0.5 text-muted-foreground hover:text-foreground"
              >
                {auditOpen ? "Hide" : "Show"}
              </button>
            </div>
            {auditOpen && (
              <ul className="mt-1.5 space-y-1">
                {audit.map((f) => (
                  <li key={f.id} className="flex items-center gap-2 text-2xs text-foreground/80">
                    <span className="truncate">{f.label}</span>
                    <span className="shrink-0 tabular-nums text-amber-700 dark:text-amber-400">
                      {f.ratio.toFixed(1)}:1 / {f.target}:1
                    </span>
                    {f.fix && (
                      <button
                        type="button"
                        onClick={() => handleSlotChange(f.id as PaletteKey, { color: f.fix as string })}
                        className="ml-auto shrink-0 rounded border border-amber-500/50 px-1.5 py-0.5 font-semibold text-amber-700 hover:bg-amber-500/20 dark:text-amber-400"
                      >
                        Fix
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {tab === "depth" ? (
          <div className="space-y-2">
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-border/40 bg-background/40 px-2 py-1.5">
              <Checkbox
                checked={!!customTheme.cardBgByLevel?.auto}
                onCheckedChange={(checked) => setDepthAuto(checked === true)}
              />
              <span className="text-2xs font-medium text-foreground/80">Generate depth colours</span>
            </label>
            {(["folder", "file"] as const).map((kind) => (
              <div key={kind} className="space-y-1">
                <Label className="text-2xs text-muted-foreground/70">
                  {kind === "folder" ? "Folder cards" : "File cards"}
                </Label>
                <div className="space-y-1">
                  {Array.from({ length: CARD_LEVEL_SLOTS }, (_, slot) => {
                    const id = levelSlotId(kind, slot);
                    const stored = cardLevelColor(customTheme, kind, slot);
                    const effective = effectiveCardLevelColor(customTheme, kind, slot);
                    const depthAuto = !!customTheme.cardBgByLevel?.auto;
                    const flat = customTheme[kind === "folder" ? "folderBg" : "fileBg"];
                    const measured = effective ? levelSlotContrast(customTheme, kind, slot) : null;
                    const name =
                      slot === 0 ? "Top level" : slot === CARD_LEVEL_SLOTS - 1 ? `Level ${slot} and deeper` : `Level ${slot}`;
                    const badge = stored
                      ? depthAuto
                        ? "Custom"
                        : isGradientOn(stored)
                          ? "Gradient"
                          : null
                      : effective
                        ? "Auto"
                        : null;
                    return (
                      <ThemeSlotRow
                        key={id}
                        id={id}
                        label={name}
                        ariaLabel={`${kind === "folder" ? "Folder" : "File"} ${name}`}
                        swatch={toCssValue(effective ?? flat)}
                        valueText={
                          effective ? `${effective.color} ${Math.round(effective.opacity * 100)}%` : "Inherits body"
                        }
                        badge={badge}
                        selected={selectedSlot === id}
                        contrast={measured ? { ratio: measured.ratio, target: measured.target } : null}
                        onSelect={(sid) => setSelectedSlot((prev) => (prev === sid ? null : sid))}
                        onHover={setHoverSlot}
                      />
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-1">
            {activeTab.keys.map((meta) => {
              const key = meta.key as PaletteKey;
              const slot = customTheme[key];
              const measured = slotContrast(customTheme, key);
              return (
                <ThemeSlotRow
                  key={key}
                  id={key}
                  label={meta.label}
                  description={meta.description}
                  swatch={toCssValue(slot)}
                  valueText={`${slot.color} ${Math.round(slot.opacity * 100)}%`}
                  badge={meta.gradientCssVar && isGradientOn(slot) ? "Gradient" : null}
                  selected={selectedSlot === key}
                  contrast={measured ? { ratio: measured.ratio, target: measured.target } : null}
                  onSelect={(sid) => setSelectedSlot((prev) => (prev === sid ? null : sid))}
                  onHover={setHoverSlot}
                />
              );
            })}
          </div>
        )}
      </div>

      <ThemeSlotEditor
        theme={customTheme}
        slotId={selectedSlot}
        onSlotChange={handleSlotChange}
        onLevelChange={setLevelColor}
        onFix={(k, color) => handleSlotChange(k, { color })}
      />

    </div>
  );
}




