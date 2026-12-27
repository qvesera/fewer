"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { useGraphStore } from "@/store/graphStore";
import { filterGalleryGraphs } from "@/lib/fewer/siteSearch";
import {
  galleryAuthorLine,
  galleryDisplayTitle,
  swatchColors,
  type GalleryGraphItem,
  type GalleryThemeItem,
} from "@/lib/fewer/galleryThemes";
import { openGalleryGraph } from "@/lib/fewer/galleryOpen";
import {
  GALLERY_CHANGED_EVENT,
  getGalleryGraphs,
  getGalleryThemes,
  invalidateGalleryCache,
  isGalleryPageFresh,
  peekGalleryGraphs,
  peekGalleryThemes,
} from "@/lib/fewer/galleryData";
import { useSectionOpen } from "./CollapsibleSection";
import { Check, FolderOpen, FolderTree, Loader2, Palette, Search, Sparkles } from "lucide-react";

type GalleryTab = "graphs" | "themes";

const PAGE_SIZE = 24;

function prettyDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * In-app community gallery (T-278): the same public listings as /gallery,
 * compact enough for a sidebar section or a docked pane. Graphs open straight
 * onto the canvas; themes apply to this account or save to Saved Themes.
 *
 * Each tab defers its first fetch until the shell reports it is open, so a
 * folded sidebar section costs no request on app load. T-413: a tab that has
 * been opened stays mounted (hidden when inactive), and the pages come from the
 * shared cache in galleryData.ts, so switching tabs, docking the Saved pane or
 * changing Graphs/Themes never refetches a page that is already loaded.
 */
export function GalleryPanel() {
  const [tab, setTab] = useState<GalleryTab>("graphs");
  const [visited, setVisited] = useState<GalleryTab[]>(["graphs"]);
  const show = (next: GalleryTab) => {
    setTab(next);
    setVisited((v) => (v.includes(next) ? v : [...v, next]));
  };
  return (
    <div className="flex flex-col gap-2.5 w-full min-w-0">
      <div role="group" aria-label="Gallery view" className="flex items-center gap-1.5">
        <Button
          variant={tab === "graphs" ? "default" : "outline"}
          size="sm"
          aria-pressed={tab === "graphs"}
          onClick={() => show("graphs")}
          className="flex-1 gap-1.5 text-xs cursor-pointer"
        >
          <FolderTree className="h-3.5 w-3.5" /> Graphs
        </Button>
        <Button
          variant={tab === "themes" ? "default" : "outline"}
          size="sm"
          aria-pressed={tab === "themes"}
          onClick={() => show("themes")}
          className="flex-1 gap-1.5 text-xs cursor-pointer"
        >
          <Palette className="h-3.5 w-3.5" /> Themes
        </Button>
      </div>
      {visited.includes("graphs") && (
        <div hidden={tab !== "graphs"} className="flex flex-col gap-2.5 w-full min-w-0">
          <GraphsTab />
        </div>
      )}
      {visited.includes("themes") && (
        <div hidden={tab !== "themes"} className="flex flex-col gap-2.5 w-full min-w-0">
          <ThemesTab />
        </div>
      )}
    </div>
  );
}

function GraphsTab() {
  const open = useSectionOpen();
  const { toast } = useToast();
  const [items, setItems] = useState<GalleryGraphItem[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [openingId, setOpeningId] = useState<string | null>(null);
  const requestRef = useRef(0);

  const loadPage = useCallback(async (offset: number, opts: { force?: boolean } = {}) => {
    const request = ++requestRef.current;
    // A cached page paints at once; only an empty panel shows the spinner.
    if (!peekGalleryGraphs(PAGE_SIZE, offset)) setLoading(true);
    setError(null);
    try {
      const page = await getGalleryGraphs(PAGE_SIZE, offset, opts);
      if (request !== requestRef.current) return;
      setItems((prev) => (offset === 0 ? page.items : [...prev, ...page.items]));
      setHasMore(page.hasMore);
      setLoaded(true);
    } catch (err) {
      if (request !== requestRef.current) return;
      setError(err instanceof Error ? err.message : "Could not load the gallery");
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open || loaded) return;
    const cached = peekGalleryGraphs(PAGE_SIZE, 0);
    if (cached) {
      setItems(cached.items);
      setHasMore(cached.hasMore);
      setLoaded(true);
      // Fresh cache: nothing to ask for. Stale: revalidate in the background.
      if (isGalleryPageFresh("graphs", PAGE_SIZE, 0)) return;
    }
    void loadPage(0);
  }, [open, loaded, loadPage]);

  // A graph published to (or removed from) the gallery elsewhere invalidates
  // the listings; refetch when this tab is on screen, else on the next open.
  useEffect(() => {
    const onChanged = () => {
      invalidateGalleryCache();
      if (open) void loadPage(0, { force: true });
      else setLoaded(false);
    };
    window.addEventListener(GALLERY_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(GALLERY_CHANGED_EVENT, onChanged);
  }, [open, loadPage]);

  const categories = useMemo(
    () => [...new Set(items.map((g) => g.gallery_category).filter(Boolean))] as string[],
    [items],
  );
  const filtered = useMemo(() => {
    const byCategory = category ? items.filter((g) => g.gallery_category === category) : items;
    return filterGalleryGraphs(byCategory, query.trim());
  }, [items, category, query]);

  const openGraph = async (item: GalleryGraphItem) => {
    if (openingId) return;
    setOpeningId(item.id);
    try {
      const result = await openGalleryGraph(item.id);
      if (!result.ok) {
        toast({ title: "Could not open graph", description: result.error, variant: "destructive" });
        return;
      }
      toast({
        title: "Gallery graph opened",
        description: `"${galleryDisplayTitle(item.title, item.id)}": ${result.count} card${result.count === 1 ? "" : "s"} on the canvas.`,
      });
    } finally {
      setOpeningId(null);
    }
  };

  if (error && items.length === 0) {
    return (
      <div className="rounded-lg border border-border/40 bg-muted/10 p-3 text-center">
        <p className="text-xs text-muted-foreground">{error}</p>
        <Button variant="outline" size="sm" onClick={() => void loadPage(0, { force: true })} className="mt-2 cursor-pointer">
          Retry
        </Button>
      </div>
    );
  }

  return (
    <>
      <div className="relative w-full min-w-0">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground/60" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search graphs..."
          aria-label="Search gallery graphs"
          className="h-8 pl-8 text-xs"
        />
      </div>
      {categories.length > 1 && (
        <div className="flex flex-wrap gap-1">
          {["", ...categories].map((cat) => (
            <button
              key={cat || "all"}
              onClick={() => setCategory(cat)}
              aria-pressed={category === cat}
              className={`rounded-full border px-2 py-0.5 text-2xs font-medium capitalize transition-colors cursor-pointer ${
                category === cat
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-background text-muted-foreground hover:bg-muted/50"
              }`}
            >
              {cat || "All"}
            </button>
          ))}
        </div>
      )}
      {error && items.length > 0 && <p className="text-2xs text-destructive">{error}</p>}
      {loading && items.length === 0 ? (
        <div className="flex items-center justify-center gap-2 py-4 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading...
        </div>
      ) : loaded && filtered.length === 0 ? (
        <div className="rounded-lg border border-border/40 bg-muted/10 p-3 text-center text-xs text-muted-foreground">
          <FolderTree className="mx-auto h-4 w-4 opacity-60" />
          <p className="mt-1.5">
            {query.trim()
              ? `No graphs match "${query.trim()}".`
              : category
                ? `No graphs in the "${category}" category.`
                : "No graphs in the gallery yet. Be the first to share one."}
          </p>
        </div>
      ) : (
        <>
          <p className="text-2xs text-muted-foreground/70">
            {filtered.length} public {filtered.length === 1 ? "graph" : "graphs"}
          </p>
          <div className="flex flex-col gap-2 w-full min-w-0">
            {filtered.map((g) => (
              <GraphCard key={g.id} graph={g} opening={openingId === g.id} disabled={openingId !== null} onOpen={() => void openGraph(g)} />
            ))}
          </div>
          {hasMore && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadPage(items.length)}
              disabled={loading}
              className="w-full text-xs cursor-pointer"
            >
              {loading ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
              Load more
            </Button>
          )}
        </>
      )}
    </>
  );
}

function GraphCard({
  graph: g,
  opening,
  disabled,
  onOpen,
}: {
  graph: GalleryGraphItem;
  opening: boolean;
  disabled: boolean;
  onOpen: () => void;
}) {
  const title = galleryDisplayTitle(g.title, g.id);
  const preview = g.gallery_preview;
  const shownChildren = preview ? preview.children.slice(0, 3) : [];
  const hiddenCount = preview ? preview.nodeCount - 1 - shownChildren.length : 0;
  return (
    <article className="flex flex-col gap-2 rounded-lg border border-border/40 bg-background/60 p-2.5 min-w-0">
      <div className="flex items-center justify-between gap-2 min-w-0">
        {g.gallery_category ? (
          <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-2xs font-medium capitalize text-muted-foreground">
            {g.gallery_category}
          </span>
        ) : (
          <span />
        )}
        <span className="truncate text-2xs text-muted-foreground/70">
          {galleryAuthorLine(g.author_name, g.author_username)}
        </span>
      </div>
      {preview && (
        <div className="rounded-md border border-border/40 bg-muted/20 px-2 py-1.5 font-mono text-2xs leading-relaxed text-muted-foreground/80">
          <div className="truncate font-semibold text-foreground/80">{preview.root}</div>
          {shownChildren.map((c, i) => (
            <div key={i} className="truncate pl-2">{c}</div>
          ))}
          {hiddenCount > 0 && <div className="pl-2 text-muted-foreground/50">+{hiddenCount} more</div>}
        </div>
      )}
      <div className="min-w-0">
        <h3 className="truncate text-xs font-semibold text-foreground" title={title}>{title}</h3>
        {g.description && (
          <p className="mt-0.5 line-clamp-2 text-2xs text-muted-foreground">{g.description}</p>
        )}
      </div>
      <div className="flex items-center justify-between gap-2 min-w-0">
        <span className="truncate text-2xs text-muted-foreground/70">
          {g.node_count} card{g.node_count === 1 ? "" : "s"} · {prettyDate(g.created_at)}
        </span>
        <Button
          variant="outline"
          size="sm"
          onClick={onOpen}
          disabled={disabled}
          aria-label={`Open ${title}`}
          className="shrink-0 gap-1 h-7 text-2xs cursor-pointer"
        >
          {opening ? <Loader2 className="h-3 w-3 animate-spin" /> : <FolderOpen className="h-3 w-3" />}
          Open
        </Button>
      </div>
    </article>
  );
}

function ThemesTab() {
  const open = useSectionOpen();
  const { toast } = useToast();
  const tier = useGraphStore((s) => s.tier);
  const [items, setItems] = useState<GalleryThemeItem[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [appliedId, setAppliedId] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  /** Which debounced query this tab has already loaded (null until the first
   *  load), so folding the sidebar section or re-rendering never refetches. */
  const [loadedQuery, setLoadedQuery] = useState<string | null>(null);
  const requestRef = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);

  const loadPage = useCallback(async (offset: number, q: string, opts: { force?: boolean } = {}) => {
    const request = ++requestRef.current;
    if (!peekGalleryThemes(PAGE_SIZE, offset, q)) setLoading(true);
    setError(null);
    try {
      const page = await getGalleryThemes(PAGE_SIZE, offset, q, opts);
      if (request !== requestRef.current) return;
      setItems((prev) => (offset === 0 ? page.items : [...prev, ...page.items]));
      setHasMore(page.hasMore);
      if (offset === 0) setLoadedQuery(q);
    } catch (err) {
      if (request !== requestRef.current) return;
      setError(err instanceof Error ? err.message : "Could not load themes");
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open || loadedQuery === debouncedQuery) return;
    const cached = peekGalleryThemes(PAGE_SIZE, 0, debouncedQuery);
    if (cached) {
      setItems(cached.items);
      setHasMore(cached.hasMore);
      setLoadedQuery(debouncedQuery);
      if (isGalleryPageFresh("themes", PAGE_SIZE, 0, debouncedQuery)) return;
    }
    void loadPage(0, debouncedQuery);
  }, [open, debouncedQuery, loadedQuery, loadPage]);

  // A theme published to (or removed from) the gallery elsewhere invalidates
  // the listings; refetch when this tab is on screen, else on the next open.
  useEffect(() => {
    const onChanged = () => {
      invalidateGalleryCache();
      if (open) void loadPage(0, debouncedQuery, { force: true });
      else setLoadedQuery(null);
    };
    window.addEventListener(GALLERY_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(GALLERY_CHANGED_EVENT, onChanged);
  }, [open, debouncedQuery, loadPage]);

  /** Themes are a signed-in feature; guests are pointed at the sign-in dialog. */
  const requireSignIn = (): boolean => {
    if (tier !== "guest") return false;
    toast({
      title: "Sign in to use gallery themes",
      description: "Create an account to apply or save a theme.",
      variant: "destructive",
    });
    useGraphStore.getState().setAuthOpen(true);
    return true;
  };

  const applyTheme = (item: GalleryThemeItem) => {
    if (requireSignIn()) return;
    const store = useGraphStore.getState();
    store.setCustomTheme(item.theme);
    if (useGraphStore.getState().themeMode !== "custom") store.setThemeMode("custom");
    setAppliedId(item.id);
    toast({
      title: "Theme applied",
      description: `"${galleryDisplayTitle(item.title, item.name)}" is now your theme.`,
    });
  };

  const saveTheme = async (item: GalleryThemeItem) => {
    if (requireSignIn()) return;
    const name = galleryDisplayTitle(item.title, item.name);
    setSavingId(item.id);
    try {
      const res = await fetch("/api/themes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, theme: item.theme }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Save failed");
      toast({ title: "Theme saved", description: `"${name}" saved to your themes.` });
    } catch (err) {
      toast({
        title: "Could not save theme",
        description: err instanceof Error ? err.message : "Could not save theme",
        variant: "destructive",
      });
    } finally {
      setSavingId(null);
    }
  };

  return (
    <>
      <div className="relative w-full min-w-0">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground/60" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search themes or authors..."
          aria-label="Search gallery themes"
          className="h-8 pl-8 text-xs"
        />
      </div>
      {error && items.length > 0 && <p className="text-2xs text-destructive">{error}</p>}
      {error && items.length === 0 ? (
        <div className="rounded-lg border border-border/40 bg-muted/10 p-3 text-center">
          <p className="text-xs text-muted-foreground">{error}</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadPage(0, debouncedQuery, { force: true })}
            className="mt-2 cursor-pointer"
          >
            Retry
          </Button>
        </div>
      ) : loading && items.length === 0 ? (
        <div className="flex items-center justify-center gap-2 py-4 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading...
        </div>
      ) : !loading && items.length === 0 ? (
        <div className="rounded-lg border border-border/40 bg-muted/10 p-3 text-center text-xs text-muted-foreground">
          <Palette className="mx-auto h-4 w-4 opacity-60" />
          <p className="mt-1.5">
            {debouncedQuery
              ? `No themes match "${debouncedQuery}".`
              : "No themes in the gallery yet. Be the first to share one."}
          </p>
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-2 w-full min-w-0">
            {items.map((item) => (
              <ThemeCard
                key={item.id}
                item={item}
                applied={appliedId === item.id}
                saving={savingId === item.id}
                savingDisabled={savingId !== null}
                onApply={() => applyTheme(item)}
                onSave={() => void saveTheme(item)}
              />
            ))}
          </div>
          {hasMore && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadPage(items.length, debouncedQuery)}
              disabled={loading}
              className="w-full text-xs cursor-pointer"
            >
              {loading ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
              Load more
            </Button>
          )}
        </>
      )}
    </>
  );
}

function ThemeCard({
  item,
  applied,
  saving,
  savingDisabled,
  onApply,
  onSave,
}: {
  item: GalleryThemeItem;
  applied: boolean;
  saving: boolean;
  savingDisabled: boolean;
  onApply: () => void;
  onSave: () => void;
}) {
  const title = galleryDisplayTitle(item.title, item.name);
  return (
    <article className="flex flex-col gap-2 rounded-lg border border-border/40 bg-background/60 p-2.5 min-w-0">
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div
          className="flex shrink-0 overflow-hidden rounded-md border border-border/60"
          style={{ height: 18 }}
          title="Theme colors"
        >
          {swatchColors(item.theme).map((c, i) => (
            <div key={i} className="h-full w-5" style={{ background: c }} />
          ))}
        </div>
        {applied && (
          <span className="flex shrink-0 items-center gap-1 rounded-full border border-green-500/40 bg-green-500/10 px-2 py-0.5 text-2xs font-medium text-green-500">
            <Check className="h-3 w-3" /> Applied
          </span>
        )}
      </div>
      <div className="min-w-0">
        <h3 className="truncate text-xs font-semibold text-foreground" title={title}>{title}</h3>
        {item.description && (
          <p className="mt-0.5 line-clamp-2 text-2xs text-muted-foreground">{item.description}</p>
        )}
        <p className="mt-1 truncate text-2xs text-muted-foreground/70">
          {galleryAuthorLine(item.author_name, item.author_username)} · {prettyDate(item.created_at)}
        </p>
      </div>
      <div className="flex gap-1.5">
        <Button
          size="sm"
          onClick={onApply}
          aria-label={`Apply ${title}`}
          className="flex-1 gap-1 h-7 text-2xs cursor-pointer"
        >
          <Sparkles className="h-3 w-3" /> Apply
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={onSave}
          disabled={savingDisabled}
          aria-label={`Save ${title} to my themes`}
          title="Save to your themes"
          className="h-7 gap-1 text-2xs cursor-pointer"
        >
          {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Palette className="h-3 w-3" />}
          Save
        </Button>
      </div>
    </article>
  );
}



