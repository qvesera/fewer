"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { useE2ee } from "@/hooks/use-e2ee";
import { safeText, validateTextField } from "@/lib/fewer/textValidation";
import { useProfile } from "@/hooks/use-profile";
import { useGraphStore } from "@/store/graphStore";
import { buildSnapshot, applySnapshot } from "@/lib/fewer/snapshot";
import { FEWER_SAVE_GRAPH, FEWER_SAVE_GRAPH_AS } from "@/lib/fewer/keyboardShortcuts";
import { resolveRootLocalPath } from "@/lib/fewer/fileOps";
import type { SavedGraph, SavedGraphData, SharedGraph } from "@/lib/fewer/savedGraphs";
import { buildDbShareUrl } from "@/lib/fewer/savedGraphs";
import { getGraphsBackend, type GraphsBackend } from "@/lib/fewer/graphsData";
import {
  invalidateSavedGraphsCache,
  loadSavedGraphs,
  peekSavedGraphs,
  subscribeSavedGraphs,
  writeSavedGraphsSnapshot,
  type SavedGraphsSnapshot,
} from "@/lib/fewer/savedGraphsCache";
import { GALLERY_CHANGED_EVENT } from "@/lib/fewer/galleryData";
import { cloudFeature } from "@/lib/fewer/features";
import { timeAgo as timeAgoLib } from "@/lib/fewer/timeAgo";
import {
  buildShareRequestBody,
  copyName,
  defaultSaveName,
  graphSaveUnchanged,
  noChangesToast,
  parseEmailList,
  saveCopyToast,
  saveGraphName,
  saveIntent,
  saveSuccessToast,
  shareCreateError,
  shareCreatedToast,
  trashDeleteToast,
  trashRestoredToast,
  type CurrentDirectory,
} from "@/lib/fewer/savedGraphsModel";

import { VersionHistoryDialog } from "./VersionHistoryDialog";
import { GraphMembersDialog } from "./GraphMembersDialog";
import { E2eeUnlockDialog } from "./E2eeUnlockDialog";
import { GRAPHS_CHANGED_EVENT, roleLabel } from "@/lib/fewer/memberModel";
import {
  FolderOpen,
  Save,
  Trash2,
  Link2,
  Loader2,
  Pencil,
  Check,
  X,
  Copy,
  Globe,
  Mail,
  Star,
  Share2,
  History,
  Globe2,
  RotateCcw,
  ChevronDown,
  Users,
  Unlock,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface SavedGraphsPanelProps {
  onRequireAuth: () => void;
}

export function SavedGraphsPanel({ onRequireAuth }: SavedGraphsPanelProps) {
  const { toast } = useToast();
  const tier = useGraphStore((s) => s.tier);
  const nodes = useGraphStore((s) => s.nodes);
  const { status: e2eeStatus } = useE2ee();
  const [graphs, setGraphs] = useState<SavedGraph[]>([]);
  const [trash, setTrash] = useState<SavedGraph[]>([]);
  const [trashOpen, setTrashOpen] = useState(false);
  // Graphs other accounts shared with this user (T-282 / T-370).
  const [shared, setShared] = useState<SharedGraph[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveName, setSaveName] = useState("");
  /** Which save dialog is open: first save, save-a-copy, or none. */
  const [saveMode, setSaveMode] = useState<"new" | "copy" | null>(null);
  /** The canvas differs from what was last loaded or saved. */
  const [dirty, setDirty] = useState(false);
  /** A row the user asked to open while the canvas had unsaved changes. */
  const [pendingLoad, setPendingLoad] = useState<SavedGraph | null>(null);
  /** Inline decryption dialog for a locked encrypted account. */
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [sharing, setSharing] = useState<SavedGraph | null>(null);
  const [historyFor, setHistoryFor] = useState<SavedGraph | null>(null);
  const [membersFor, setMembersFor] = useState<SavedGraph | null>(null);
  // The saved directory this canvas maps to: Save updates it in place, no dialog.
  const localRootPath = useGraphStore((s) => s.localRootPath) as string | null;
  const currentDirectory = useGraphStore((s) => s.currentDirectory) as CurrentDirectory | null;
  const setCurrentDirectory = useGraphStore((s) => s.setCurrentDirectory) as (
    v: CurrentDirectory | null,
  ) => void;
  /** The snapshot the current directory holds, for the unchanged check. */
  const savedDataRef = useRef<SavedGraphData | null>(null);
  /** Graph references seen at the last load/save, the basis of `dirty`. */
  const cleanRef = useRef<{ nodes: unknown; edges: unknown; groups: unknown; tags: unknown } | null>(null);
  /** Pending dirty verification: the store fires on every drag frame. */
  const dirtyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Data backend: the cloud account (T-089).
  const [backend] = useState<GraphsBackend>(() => getGraphsBackend());

  /**
   * Load the live, shared and trashed lists (T-413: through the shared cache in
   * savedGraphsCache.ts, so the dock, the sidebar and every remount draw from
   * one fetch). A cached snapshot paints at once; only an empty panel shows the
   * spinner, and `force` revalidates after a mutation or a membership change.
   */
  const loadGraphs = useCallback(async (opts: { force?: boolean } = {}) => {
    if (tier === "guest") {
      setGraphs([]);
      setTrash([]);
      setShared([]);
      return;
    }
    if (!peekSavedGraphs(tier)) setLoading(true);
    try {
      const snap = await loadSavedGraphs(backend, tier, opts);
      setGraphs(snap.graphs);
      setTrash(snap.trash);
      setShared(snap.shared);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not load saved graphs";
      toast({ title: "Could not load saved graphs", description: msg, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [backend, tier, toast]);

  /** Publish a local mutation's lists to the shared cache (T-413): another
   *  mounted copy re-reads it instead of refetching, and a remount shows it. */
  const publishLists = useCallback((next: Partial<SavedGraphsSnapshot>) => {
    writeSavedGraphsSnapshot(tier, {
      graphs: next.graphs ?? graphs,
      shared: next.shared ?? shared,
      trash: next.trash ?? trash,
    });
  }, [graphs, shared, trash, tier]);

  useEffect(() => {
    // Paint a cached snapshot before the load resolves; loadGraphs reuses it
    // when it is still fresh.
    const cached = peekSavedGraphs(tier);
    if (cached) {
      setGraphs(cached.graphs);
      setTrash(cached.trash);
      setShared(cached.shared);
    }
    void loadGraphs();
  }, [loadGraphs, tier]);

  // Another mounted copy changed a list (favorite, delete, ...): follow it from
  // the cache instead of requesting again.
  useEffect(() => {
    return subscribeSavedGraphs((key) => {
      if (key !== tier) return;
      const snap = peekSavedGraphs(tier);
      if (!snap) return;
      setGraphs(snap.graphs);
      setTrash(snap.trash);
      setShared(snap.shared);
    });
  }, [tier]);

  // Membership changed elsewhere (an invite was accepted from a link, the owner
  // removed someone): the cached lists are stale, reload both. (T-370)
  useEffect(() => {
    const onChanged = () => {
      invalidateSavedGraphsCache();
      void loadGraphs({ force: true });
    };
    window.addEventListener(GRAPHS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(GRAPHS_CHANGED_EVENT, onChanged);
  }, [loadGraphs]);

  // A lock, an unlock, or an account switch invalidates the rows this panel is
  // holding: they were decrypted under the previous key state, so a locked
  // session would keep opening plaintext it no longer has the key for. Re-read
  // on every transition after the first resolution (the mount load covers that).
  const prevE2ee = useRef<string | null>(null);
  useEffect(() => {
    const prev = prevE2ee.current;
    prevE2ee.current = e2eeStatus;
    if (prev === null || prev === "unknown" || prev === e2eeStatus) return;
    invalidateSavedGraphsCache();
    void loadGraphs({ force: true });
  }, [e2eeStatus, loadGraphs]);

  /** Record the current graph as the clean baseline (after a load or a save). */
  const markClean = useCallback(() => {
    if (dirtyTimerRef.current) {
      clearTimeout(dirtyTimerRef.current);
      dirtyTimerRef.current = null;
    }
    const s = useGraphStore.getState();
    cleanRef.current = { nodes: s.nodes, edges: s.edges, groups: s.groups, tags: s.tags };
    setDirty(false);
  }, []);

  // Dirty means "Save would write a new version", so it compares save-relevant
  // content, not object identity. React Flow re-measures every card after a
  // load and stamps `measured` (plus style) into a fresh nodes array; that write
  // is transient (buildSnapshot strips it) and must not raise the flag. The
  // compare is debounced because the store fires on every drag frame.
  useEffect(() => {
    const unsub = useGraphStore.subscribe((s) => {
      const c = cleanRef.current;
      if (!c) return;
      if (s.nodes === c.nodes && s.edges === c.edges && s.groups === c.groups && s.tags === c.tags) {
        return;
      }
      if (dirtyTimerRef.current) clearTimeout(dirtyTimerRef.current);
      dirtyTimerRef.current = setTimeout(() => {
        dirtyTimerRef.current = null;
        const saved = savedDataRef.current;
        if (saved && graphSaveUnchanged(true, buildSnapshot(), saved)) {
          const cur = useGraphStore.getState();
          cleanRef.current = { nodes: cur.nodes, edges: cur.edges, groups: cur.groups, tags: cur.tags };
          setDirty(false);
          return;
        }
        setDirty(true);
      }, 200);
    });
    return () => {
      unsub();
      if (dirtyTimerRef.current) clearTimeout(dirtyTimerRef.current);
    };
  }, []);

  // Reattach a restored current directory (session reload) to its row: this
  // recovers the unchanged-check baseline and the dirty flag, neither of which
  // the session cache carries.
  useEffect(() => {
    if (!currentDirectory || savedDataRef.current) return;
    const row = graphs.find((g) => g.id === currentDirectory.id);
    if (!row || row.locked) return;
    savedDataRef.current = row.data;
    markClean();
    setDirty(!graphSaveUnchanged(true, buildSnapshot(), row.data));
  }, [graphs, currentDirectory, markClean]);

  /** Close the save dialog and forget its name. */
  const closeSaveDialog = () => {
    setSaveMode(null);
    setSaveName("");
  };

  /** Open the name dialog: a first save, or "Save a copy" of the current row. */
  const openSaveDialog = (mode: "new" | "copy") => {
    const intent = saveIntent({
      tier,
      nodeCount: nodes.length,
      locked: e2eeStatus === "locked",
      current: currentDirectory,
    });
    if (intent === "auth") return onRequireAuth();
    if (intent === "nothing") {
      toast({ title: "Nothing to save", description: "Add cards to your canvas first." });
      return;
    }
    if (intent === "locked") {
      setUnlockOpen(true);
      return;
    }
    setSaveName(mode === "copy" && currentDirectory ? copyName(currentDirectory.name) : defaultSaveName(localRootPath));
    setSaveMode(mode);
  };

  /**
   * Create the directory named in the dialog (`new`) or a copy of the canvas
   * (`copy`). Both write a new row; the current directory becomes the new row.
   */
  const handleSave = async () => {
    if (saveMode === null) return;
    const nameError = validateTextField(saveName, { label: "Name", max: 200 });
    if (nameError) {
      toast({ title: "Could not save", description: nameError, variant: "destructive" });
      return;
    }
    const name = saveGraphName(saveName, null);
    const copying = saveMode === "copy" && currentDirectory !== null;
    setSaving(true);
    try {
      // Refresh the graph's root local path (if resolvable) so it's persisted
      // with the save and re-openable later without re-searching the system.
      await resolveRootLocalPath();
      const data = buildSnapshot();
      const result = await backend.save({ id: null, name, data });
      setCurrentDirectory({ id: result.id, name: result.name, role: "owner" });
      savedDataRef.current = data;
      markClean();
      closeSaveDialog();
      await loadGraphs({ force: true });
      toast(copying ? saveCopyToast(result.name) : saveSuccessToast(result.name, false));
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Save failed";
      toast({ title: "Could not save", description: msg, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  /**
   * Save (button, Alt+S, palette): write the current directory in place, or
   * fall back to the name dialog when there is no current directory yet, the
   * row is a view-only share, or the account is locked.
   *
   * Resolves true when the canvas is stored (including the no-changes skip), so
   * "Save and open" can continue to the next row.
   */
  const saveCurrent = async (): Promise<boolean> => {
    const intent = saveIntent({
      tier,
      nodeCount: nodes.length,
      locked: e2eeStatus === "locked",
      current: currentDirectory,
    });
    if (intent === "auth") {
      onRequireAuth();
      return false;
    }
    if (intent === "nothing") {
      toast({ title: "Nothing to save", description: "Add cards to your canvas first." });
      return false;
    }
    if (intent === "locked") {
      setUnlockOpen(true);
      return false;
    }
    if (intent === "copy") {
      openSaveDialog("copy");
      return false;
    }
    if (!currentDirectory) {
      openSaveDialog("new");
      return false;
    }
    setSaving(true);
    try {
      await resolveRootLocalPath();
      const data = buildSnapshot();
      // An identical snapshot means nothing changed: skip the write (and the
      // redundant version) and say so.
      if (graphSaveUnchanged(true, data, savedDataRef.current)) {
        toast(noChangesToast(currentDirectory.name));
        markClean();
        return true;
      }
      const result = await backend.save({ id: currentDirectory.id, name: currentDirectory.name, data });
      savedDataRef.current = data;
      setCurrentDirectory({ ...currentDirectory, name: result.name });
      markClean();
      await loadGraphs({ force: true });
      toast(saveSuccessToast(result.name, true));
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Save failed";
      // The row is gone (deleted elsewhere, trashed, or another account): drop
      // the link so the next Save asks for a name instead of failing again.
      if (/not found/i.test(msg)) {
        setCurrentDirectory(null);
        savedDataRef.current = null;
        cleanRef.current = null;
      }
      toast({ title: "Could not save", description: msg, variant: "destructive" });
      return false;
    } finally {
      setSaving(false);
    }
  };

  // Alt+S saves (in place when a directory is current); Alt+Shift+S opens the
  // save-a-copy dialog. A ref carries the latest closures without re-registering
  // the listeners on every render; the assignment runs in an effect so render
  // itself never touches a ref.
  const saveActions = useRef({ save: () => {}, saveAs: () => {} });
  useEffect(() => {
    saveActions.current = {
      save: () => void saveCurrent(),
      // No open directory: a copy has no original, so it is a plain new save.
      saveAs: () => openSaveDialog(currentDirectory ? "copy" : "new"),
    };
  });
  useEffect(() => {
    const onSave = () => saveActions.current.save();
    const onSaveAs = () => saveActions.current.saveAs();
    window.addEventListener(FEWER_SAVE_GRAPH, onSave);
    window.addEventListener(FEWER_SAVE_GRAPH_AS, onSaveAs);
    return () => {
      window.removeEventListener(FEWER_SAVE_GRAPH, onSave);
      window.removeEventListener(FEWER_SAVE_GRAPH_AS, onSaveAs);
    };
  }, []);

  // Signing out (or losing the account) breaks the link to the saved row, and
  // the cached lists belong to the account that just left (T-413).
  useEffect(() => {
    if (tier !== "guest") return;
    invalidateSavedGraphsCache();
    setCurrentDirectory(null);
    savedDataRef.current = null;
    cleanRef.current = null;
  }, [tier, setCurrentDirectory]);

  const loadGraph = (graph: SavedGraph) => {
    if (graph.locked) {
      // Still locked: open the inline unlock dialog instead of pointing the
      // user at Settings.
      setUnlockOpen(true);
      return;
    }
    try {
      applySnapshot(graph.data);
      const sharedRow = graph as SharedGraph;
      setCurrentDirectory({
        id: graph.id,
        name: graph.name,
        role: sharedRow.role ?? "owner",
        ownerName: sharedRow.owner_name ?? null,
      });
      savedDataRef.current = graph.data;
      markClean();
      toast({ title: "Loaded", description: `"${graph.name}" loaded.` });
    } catch {
      toast({ title: "Could not load", description: "This graph may be incompatible.", variant: "destructive" });
    }
  };

  /** Exact check at click time: a pending debounce or a transient React Flow
   *  write (measured sizes) must never count as unsaved work. */
  const hasUnsavedChanges = (): boolean => {
    const saved = savedDataRef.current;
    if (saved) return !graphSaveUnchanged(true, buildSnapshot(), saved);
    return dirty;
  };

  /** Open a row, asking first when the canvas has unsaved changes. */
  const requestLoad = (graph: SavedGraph) => {
    if (currentDirectory?.id === graph.id) {
      // Already open: re-reading would discard nothing, but a dirty canvas must
      // not be replaced silently by its own saved copy.
      if (!hasUnsavedChanges()) loadGraph(graph);
      return;
    }
    if (hasUnsavedChanges()) {
      setPendingLoad(graph);
      return;
    }
    loadGraph(graph);
  };

  const handleDelete = async (id: string, name: string) => {
    if (tier === "guest") return;
    try {
      await backend.remove(id);
      const moved = graphs.find((x) => x.id === id);
      const nextGraphs = graphs.filter((x) => x.id !== id);
      // The row is not gone: the server stamped deleted_at, so it shows in
      // Trash until the purge window lapses (T-283).
      const nextTrash = moved
        ? [{ ...moved, deleted_at: new Date().toISOString() }, ...trash]
        : trash;
      setGraphs(nextGraphs);
      setTrash(nextTrash);
      publishLists({ graphs: nextGraphs, trash: nextTrash });
      // The canvas is now a document with no saved row behind it: the next Save
      // asks for a name instead of writing into Trash (which the API refuses).
      if (currentDirectory?.id === id) {
        setCurrentDirectory(null);
        savedDataRef.current = null;
        cleanRef.current = null;
      }
      toast(trashDeleteToast(name));
    } catch {
      toast({ title: "Could not delete", variant: "destructive" });
    }
  };

  const handleRestore = async (graph: SavedGraph) => {
    if (tier === "guest") return;
    try {
      await backend.restore(graph.id);
      await loadGraphs({ force: true });
      toast(trashRestoredToast(graph.name));
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Restore failed";
      toast({ title: "Could not restore", description: msg, variant: "destructive" });
    }
  };

  /** Drop your own membership of a shared graph (T-370). */
  const handleLeave = async (graph: SharedGraph) => {
    if (tier === "guest") return;
    try {
      await backend.leaveShared(graph.id);
      const nextShared = shared.filter((x) => x.id !== graph.id);
      setShared(nextShared);
      publishLists({ shared: nextShared });
      if (currentDirectory?.id === graph.id) {
        setCurrentDirectory(null);
        savedDataRef.current = null;
      }
      toast({ title: "Left the graph", description: `You no longer have access to “${graph.name}”.` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Leave failed";
      toast({ title: "Could not leave", description: msg, variant: "destructive" });
    }
  };

  const handleRename = async (id: string) => {
    const nameError = validateTextField(renameValue, { label: "Name", max: 200 });
    if (nameError) {
      toast({ title: "Could not rename", description: nameError, variant: "destructive" });
      return;
    }
    const name = safeText(renameValue);
    if (!name) {
      setRenamingId(null);
      return;
    }
    try {
      const graph = graphs.find((g) => g.id === id);
      if (!graph) return;
      await backend.save({ id, name, data: graph.data });
      // A rename of the open row renames what Save writes back.
      if (currentDirectory?.id === id) setCurrentDirectory({ ...currentDirectory, name });
      setRenamingId(null);
      await loadGraphs({ force: true });
    } catch {
      toast({ title: "Could not rename", variant: "destructive" });
    }
  };

  /** A row from "Shared with you" carries the caller's role; an owned row does
   *  not. Owner-only actions (share, people, pin, rename, trash) apply only to
   *  owned rows, and the API already returns shared rows in their own list. */
  const isSharedRow = (graph: SavedGraph): boolean =>
    typeof (graph as Partial<SharedGraph>).role === "string";

  const openShare = (graph: SavedGraph) => {
    if (isSharedRow(graph)) return;
    if (graph.locked) {
      setUnlockOpen(true);
      return;
    }
    setSharing(graph);
  };

  const openMembers = (graph: SavedGraph) => {
    if (isSharedRow(graph)) return;
    setMembersFor(graph);
  };

  const nodeCount = (g: SavedGraph) => (g.locked ? 0 : g.data?.nodes?.length ?? 0);

  const handleFavorite = async (graph: SavedGraph) => {
    if (tier === "guest") return;
    const next = !graph.is_favorite;
    // Optimistic update; reverted on failure. Both writes go into the shared
    // cache too, so another mounted copy shows the same pin state (T-413).
    const optimistic = graphs.map((g) => (g.id === graph.id ? { ...g, is_favorite: next } : g));
    setGraphs(optimistic);
    publishLists({ graphs: optimistic });
    try {
      await backend.setFavorite(graph.id, next);
    } catch {
      const reverted = graphs;
      setGraphs(reverted);
      publishLists({ graphs: reverted });
      toast({ title: "Could not pin", variant: "destructive" });
    }
  };

  const timeAgo = (iso: string) => timeAgoLib(iso);

  const lockedSave = e2eeStatus === "locked";
  const viewerCurrent = currentDirectory?.role === "viewer";
  // Belt and braces: GET /api/graphs answers owned rows only, but a shared row
  // must never render owner-only actions here even if one slips in (a stale
  // cache entry, or a server regression).
  const ownedGraphs = graphs.filter((g) => !isSharedRow(g));

  return (
    <div className="space-y-2.5 w-full min-w-0">
      {/* Save: in place when a directory is open, name dialog otherwise.
          While the account is locked, one Unlock button is the only action. */}
      <div className="space-y-1">
        {lockedSave ? (
          <>
            <Button
              className="w-full gap-2 text-sm font-semibold bg-primary text-primary-foreground hover:opacity-90 h-10"
              onClick={() => setUnlockOpen(true)}
            >
              <Unlock className="h-4 w-4 shrink-0" />
              Unlock saved graphs
            </Button>
            <p className="px-0.5 text-2xs text-muted-foreground/70">
              Saved graphs are encrypted. Unlock to open or save them.
            </p>
          </>
        ) : (
          <>
            <div className="flex items-center gap-1.5">
              <Button
                className="flex-1 gap-2 text-sm font-semibold bg-primary text-primary-foreground hover:opacity-90 h-10"
                onClick={() => void saveCurrent()}
                disabled={saving}
              >
                {saving ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> : <Save className="h-4 w-4 shrink-0" />}
                {currentDirectory ? (viewerCurrent ? "Save a copy" : "Save changes") : "Save"}
              </Button>
              {currentDirectory && !viewerCurrent && (
                <Button
                  variant="outline"
                  onClick={() => openSaveDialog("copy")}
                  disabled={saving}
                  className="h-10 w-10 shrink-0 p-0"
                  title="Save as copy (Alt+Shift+S)"
                  aria-label="Save as copy"
                >
                  <Copy className="h-4 w-4" />
                </Button>
              )}
            </div>
            <p className="flex items-center gap-1.5 px-0.5 text-2xs text-muted-foreground/70">
              {dirty && currentDirectory && (
                <span className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden />
              )}
              {!currentDirectory
                ? "Not saved to your account yet."
                : viewerCurrent
                  ? `View only: saving makes your own copy of “${currentDirectory.name}”.`
                  : dirty
                    ? `Unsaved changes to “${currentDirectory.name}”.`
                    : `All changes saved to “${currentDirectory.name}”.`}
            </p>
          </>
        )}
      </div>

      {/* List */}
      {loading ? (
        <div className="flex items-center justify-center py-4 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
        </div>
      ) : ownedGraphs.length === 0 ? (
        <p className="px-1 py-2 text-xs text-muted-foreground/70">
          {tier !== "guest"
            ? "No saved graphs yet. Save one to access it from any device."
            : "Sign in to save and access your directories."}
        </p>
      ) : (
        <div className="space-y-1.5 w-full min-w-0">
          {[...ownedGraphs]
            .sort((a, b) => Number(b.is_favorite ?? false) - Number(a.is_favorite ?? false))
            .map((g) => (
            <div
              key={g.id}
              className={`group relative flex items-start gap-1.5 rounded-lg border p-1.5 w-full min-w-0 ${
                currentDirectory?.id === g.id ? "border-primary/40 bg-primary/5" : "border-border/30 bg-muted/10"
              }`}
            >
              <button
                type="button"
                onClick={() => requestLoad(g)}
                aria-current={currentDirectory?.id === g.id ? "true" : undefined}
                className={`flex items-start gap-1.5 min-w-0 flex-1 text-left cursor-pointer ${
                  renamingId === g.id ? "pr-12" : ""
                }`}
                title={currentDirectory?.id === g.id ? "This directory is open" : `Load ${g.name}`}
              >
                <FolderOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary/80" />
                {renamingId === g.id ? (
                  <Input
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleRename(g.id);
                      if (e.key === "Escape") setRenamingId(null);
                    }}
                    autoFocus
                    className="h-6 text-xs px-1.5"
                    onClick={(e) => e.stopPropagation()}
                  />
                ) : (
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1 min-w-0">
                      {g.is_favorite && (
                        <Star className="h-3 w-3 shrink-0 text-amber-500" fill="currentColor" aria-hidden />
                      )}
                      {g.share && (
                        <span
                          className="inline-flex shrink-0 align-middle"
                          title={g.share.access === "invite" ? "Invite-only share" : "Anyone with the link"}
                        >
                          {g.share.access === "invite" ? (
                            <Mail className="h-3 w-3 text-purple-500" />
                          ) : (
                            <Globe className="h-3 w-3 text-sky-500" />
                          )}
                        </span>
                      )}
                      <span className="truncate text-xs text-foreground/90 min-w-0">{g.name}</span>
                      {currentDirectory?.id === g.id && (
                        <span className="shrink-0 rounded bg-primary/15 px-1 py-0.5 text-2xs text-primary">
                          current
                        </span>
                      )}
                    </span>
                    <span className="block truncate text-2xs text-muted-foreground/60">
                      {g.locked ? "Encrypted · unlock to open" : `${nodeCount(g)} cards`} · {timeAgo(g.updated_at)}
                    </span>
                  </span>
                )}
              </button>

              {/* Row actions: overlay on hover/focus so the name and details keep the width */}
              <div
                className={`absolute right-1.5 top-1.5 flex items-center gap-0.5 rounded-md bg-background/95 px-0.5 transition-opacity ${
                  renamingId === g.id ? "" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
                }`}
              >
                {renamingId === g.id ? (
                <>
                  <button
                    type="button"
                    onClick={() => handleRename(g.id)}
                    className="h-5 w-5 shrink-0 flex items-center justify-center rounded text-green-500 hover:bg-foreground/10 cursor-pointer"
                    title="Save name"
                  >
                    <Check className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setRenamingId(null)}
                    className="h-5 w-5 shrink-0 flex items-center justify-center rounded text-muted-foreground hover:bg-foreground/10 cursor-pointer"
                    title="Cancel"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => handleFavorite(g)}
                    className={`h-5 w-5 shrink-0 flex items-center justify-center rounded hover:bg-foreground/10 transition-opacity ${
                      g.is_favorite
                        ? "text-amber-500"
                        : "text-muted-foreground hover:text-foreground opacity-0 group-hover:opacity-100"
                    }`}
                    title={g.is_favorite ? "Unpin from top" : "Pin to top"}
                  >
                    <Star className="h-3 w-3" fill={g.is_favorite ? "currentColor" : "none"} />
                  </button>
                  <button
                    type="button"
                    onClick={() => { setRenamingId(g.id); setRenameValue(g.name); }}
                    className="h-5 w-5 shrink-0 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-foreground/10 cursor-pointer opacity-0 group-hover:opacity-100 transition-opacity"
                    title="Rename"
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                  <button
                      type="button"
                      onClick={() => setHistoryFor(g)}
                      className="h-5 w-5 shrink-0 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-foreground/10 cursor-pointer opacity-0 group-hover:opacity-100 transition-opacity"
                      title="Version history"
                    >
                      <History className="h-3 w-3" />
                    </button>
                  <button
                    type="button"
                    onClick={() => openMembers(g)}
                    className="h-5 w-5 shrink-0 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-foreground/10 cursor-pointer opacity-0 group-hover:opacity-100 transition-opacity"
                    title="People with access"
                  >
                    <Users className="h-3 w-3" />
                  </button>
                  <button
                      type="button"
                      onClick={() => openShare(g)}
                      className="h-5 w-5 shrink-0 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-foreground/10 cursor-pointer opacity-0 group-hover:opacity-100 transition-opacity"
                      title="Share"
                    >
                      <Share2 className="h-3 w-3" />
                    </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(g.id, g.name)}
                    className="h-5 w-5 shrink-0 flex items-center justify-center rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer opacity-0 group-hover:opacity-100 transition-opacity"
                    title="Delete"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </>
              )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Shared with you (T-282 / T-370): graphs another account invited you to.
          A viewer reads and loads; only an editor's row is a save destination. */}
      {tier !== "guest" && shared.length > 0 && (
        <div className="space-y-1.5 w-full min-w-0">
          <p className="text-2xs uppercase tracking-wide text-muted-foreground/70">Shared with you</p>
          {shared.map((g) => (
            <div
              key={g.id}
              className={`group relative flex items-start gap-1.5 rounded-lg border p-1.5 w-full min-w-0 ${
                currentDirectory?.id === g.id ? "border-primary/40 bg-primary/5" : "border-border/30 bg-muted/10"
              }`}
            >
              <button
                type="button"
                onClick={() => requestLoad(g)}
                aria-current={currentDirectory?.id === g.id ? "true" : undefined}
                className="flex items-start gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
                title={currentDirectory?.id === g.id ? "This directory is open" : `Load ${g.name}`}
              >
                <FolderOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary/80" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs text-foreground/90">{g.name}</span>
                  <span className="block truncate text-2xs text-muted-foreground/60">
                    {g.locked ? "Encrypted · unlock to open" : `${nodeCount(g)} cards`} · by {g.owner_name}
                    <span
                      className="ml-1 rounded bg-foreground/10 px-1 py-0.5 text-2xs text-muted-foreground"
                      title={`You are ${roleLabel(g.role)} on this graph`}
                    >
                      {roleLabel(g.role)}
                    </span>
                  </span>
                </span>
              </button>
              <div className="absolute right-1.5 top-1.5 flex items-center gap-0.5 rounded-md bg-background/95 px-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                <button
                  type="button"
                  onClick={() => handleLeave(g)}
                  className="h-5 w-5 shrink-0 flex items-center justify-center rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer"
                  title={`Leave ${g.name}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Trash (T-283): rows deleted in the last 30 days, restorable in one click */}
      {tier !== "guest" && trash.length > 0 && (
        <div className="space-y-1.5 w-full min-w-0">
          <button
            type="button"
            onClick={() => setTrashOpen((o) => !o)}
            aria-expanded={trashOpen}
            className="flex items-center gap-1.5 w-full text-left text-2xs uppercase tracking-wide text-muted-foreground/70 hover:text-foreground cursor-pointer"
            title="Deleted saved graphs, kept for 30 days"
          >
            <Trash2 className="h-3 w-3 shrink-0" />
            Trash ({trash.length})
            <ChevronDown
              className={`h-3 w-3 ml-auto transition-transform ${trashOpen ? "rotate-180" : ""}`}
            />
          </button>
          {trashOpen &&
            trash.map((g) => (
              <div
                key={g.id}
                className="flex items-center gap-1.5 rounded-lg border border-border/30 bg-muted/5 p-1.5 w-full min-w-0"
              >
                <span className="truncate text-xs text-muted-foreground flex-1 min-w-0">
                  {g.name}
                  <span className="ml-1 text-2xs text-muted-foreground/60">
                    deleted {timeAgo(g.deleted_at ?? g.updated_at)}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => handleRestore(g)}
                  className="h-5 w-5 shrink-0 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-foreground/10 cursor-pointer"
                  title={`Restore ${g.name}`}
                >
                  <RotateCcw className="h-3 w-3" />
                </button>
              </div>
            ))}
        </div>
      )}

      {/* Save name dialog: first save, or Save a copy of the open directory */}
      <Dialog open={saveMode !== null} onOpenChange={(o) => { if (!o) closeSaveDialog(); }}>
        <DialogContent
          dialogTitle={saveMode === "copy" ? "Save a copy" : "Save directory"}
          dialogIcon={<Save className="h-3.5 w-3.5" />}
          className="sm:max-w-sm"
        >
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Save className="h-4 w-4 text-primary" />
              {saveMode === "copy" ? "Save a copy" : "Save directory"}
            </DialogTitle>
            <DialogDescription>
              {saveMode === "copy"
                ? `Save the canvas as a new directory. “${currentDirectory?.name ?? "The original"}” stays unchanged.`
                : "Name this directory to save it to your account."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="save-name" className="text-xs font-medium">Name</Label>
            <Input
              id="save-name"
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              placeholder="e.g. My Project"
              autoFocus
              onKeyDown={(e) => { if (e.key === "Enter") void handleSave(); }}
            />
          </div>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={closeSaveDialog} className="cursor-pointer">
              Cancel
            </Button>
            <Button size="sm" onClick={() => void handleSave()} disabled={saving} className="gap-1.5 cursor-pointer">
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {saveMode === "copy" ? "Save copy" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Unsaved-changes guard before another directory replaces the canvas */}
      <Dialog open={pendingLoad !== null} onOpenChange={(o) => { if (!o) setPendingLoad(null); }}>
        <DialogContent dialogTitle="Unsaved changes" dialogIcon={<Save className="h-3.5 w-3.5" />} className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Save className="h-4 w-4 text-primary" />
              Unsaved changes
            </DialogTitle>
            <DialogDescription>
              {currentDirectory
                ? `“${currentDirectory.name}” has changes that are not saved yet.`
                : "The canvas has changes that are not saved yet."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setPendingLoad(null)} className="cursor-pointer">
              Cancel
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                const next = pendingLoad;
                setPendingLoad(null);
                if (next) loadGraph(next);
              }}
              className="cursor-pointer"
            >
              Discard and open
            </Button>
            <Button
              size="sm"
              disabled={saving}
              onClick={async () => {
                if (!(await saveCurrent())) return;
                const next = pendingLoad;
                setPendingLoad(null);
                if (next) loadGraph(next);
              }}
              className="gap-1.5 cursor-pointer"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Save and open
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Unlock dialog: decrypt saved graphs without leaving Saved Graphs */}
      <E2eeUnlockDialog open={unlockOpen} onOpenChange={setUnlockOpen} />

      {/* History dialog */}
      {historyFor && (
        <VersionHistoryDialog
          graph={historyFor}
          onClose={() => setHistoryFor(null)}
        />
      )}

      {/* People dialog (T-370): owner invites, roles, removal, invite revoke */}
      {membersFor && (
        <GraphMembersDialog graph={membersFor} onClose={() => setMembersFor(null)} />
      )}

      {/* Share dialog */}
      {sharing && (
        <ShareGraphDialog
          graph={sharing}
          onClose={() => setSharing(null)}
          onRequireAuth={onRequireAuth}
        />
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Share sub-dialog: public vs invite                                         */
/* -------------------------------------------------------------------------- */

function ShareGraphDialog({
  graph,
  onClose,
  onRequireAuth,
}: {
  graph: SavedGraph;
  onClose: () => void;
  onRequireAuth: () => void;
}) {
  const { toast } = useToast();
  const tier = useGraphStore((s) => s.tier);
  const [access, setAccess] = useState<"none" | "public" | "invite">("none");
  const [emails, setEmails] = useState("");
  const [building, setBuilding] = useState(false);
  const [shareUrl, setShareUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const [existingId, setExistingId] = useState<string | null>(null);
  const [unsharing, setUnsharing] = useState(false);
  const [gallery, setGallery] = useState(false);
  const [galleryTitle, setGalleryTitle] = useState("");
  const [galleryDescription, setGalleryDescription] = useState("");
  const profile = useProfile();

  // Publishing to the gallery requires the user to have shared their name and a
  // username (that's how gallery entries are attributed). If either is missing,
  // bounce the user to Settings → Account to fill them in and block the publish.
  const requireGalleryProfile = (): boolean => {
    if (profile.first_name.trim() && profile.username.trim()) return true;
    toast({
      title: "Profile required",
      description: "Add your first name and a username to list a graph in the gallery.",
      variant: "destructive",
    });
    window.dispatchEvent(new Event("fewer-open-settings-account"));
    return false;
  };

  // Load any existing share link for this saved graph on open.
  useEffect(() => {
    if (tier === "guest") return;
    let cancelled = false;
    fetch(`/api/share?saved_graph_id=${graph.id}`)
      .then((res) => (res.ok ? res.json() : null))
      .then(async (json) => {
        if (cancelled || !json?.share) return;
        setExistingId(json.share.id);
        setAccess(json.share.access);
        if (json.share.access === "invite" && Array.isArray(json.share.invited_emails)) {
          setEmails(json.share.invited_emails.join(", "));
        }
        // A stored share row cannot tell us whether its payload is encrypted,
        // and the per-share key is never stored, so an encrypted account
        // cannot rebuild an existing link. Regenerating rotates the key and
        // rewrites the row, which is the documented re-share behaviour.
        const { shareEncryptionAvailable } = await import("@/lib/fewer/e2eeShare");
        setShareUrl(shareEncryptionAvailable() ? "" : buildDbShareUrl(json.share.id));
        setGallery(json.share.in_gallery === true);
        setGalleryTitle(json.share.gallery_title ?? "");
        setGalleryDescription(json.share.gallery_description ?? "");
      })
      .catch(() => { /* no existing share */ });
    return () => { cancelled = true; };
  }, [tier, graph.id]);

  /** Invite list for the request. A malformed entry rejects the whole list
      (pre-existing behaviour) and warns with the first offender. */
  const inviteEmails = (): string[] => {
    const parsed = parseEmailList(emails);
    if (parsed.invalid.length === 0) return parsed.emails;
    toast({
      title: "Invalid email",
      description: `"${parsed.invalid[0]}" is not a valid email.`,
      variant: "destructive",
    });
    return [];
  };

  /** Record the created share and confirm it in the mode that was chosen.
   *  `key` is the per-share key for encrypted shares (null for plaintext). */
  const applyShareResult = (id: string, invitedEmails: string[], key?: string | null) => {
    setExistingId(id);
    setShareUrl(buildDbShareUrl(id, key));
    // A public gallery listing is part of the community gallery: let the
    // Gallery tab invalidate its cache and reload (T-413).
    if (gallery && access === "public") window.dispatchEvent(new Event(GALLERY_CHANGED_EVENT));
    const confirmation = shareCreatedToast({
      access,
      gallery,
      galleryTitle,
      graphName: graph.name,
      inviteeCount: invitedEmails.length,
    });
    if (confirmation) toast(confirmation);
  };

  const buildShare = async () => {
    if (tier === "guest") return onRequireAuth();
    const invited_emails = access === "invite" ? inviteEmails() : [];
    if (access === "invite" && invited_emails.length === 0) {
      toast({ title: "Add at least one email", description: "Enter the emails to invite.", variant: "destructive" });
      return;
    }
    if (gallery && access === "public" && !requireGalleryProfile()) return;
    const titleError = validateTextField(galleryTitle, { label: "Gallery title", max: 200 });
    if (titleError) {
      toast({ title: "Could not share", description: titleError, variant: "destructive" });
      return;
    }
    const descError = validateTextField(galleryDescription, { label: "Gallery description", max: 1000 });
    if (descError) {
      toast({ title: "Could not share", description: descError, variant: "destructive" });
      return;
    }
    setBuilding(true);
    setShareUrl("");
    try {
      // Encrypted accounts send an envelope + a fresh per-share key. The key
      // rides the link fragment (and, for invites, the email) and is never
      // stored; gallery listing is refused for encrypted graphs.
      const { sealSharePayload } = await import("@/lib/fewer/e2eeShare");
      const sealed = await sealSharePayload(graph.data);
      if (sealed.key && gallery) {
        toast({
          title: "Cannot list an encrypted graph",
          description: "The public gallery needs a readable payload. Turn encryption off for this graph or untick the gallery box.",
          variant: "destructive",
        });
        return;
      }
      const res = await fetch("/api/share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...buildShareRequestBody({
            data: sealed.data,
            access,
            invitedEmails: invited_emails,
            savedGraphId: graph.id,
            name: graph.name,
            gallery,
            galleryTitle,
            galleryDescription,
          }),
          share_key: sealed.key,
          node_count: graph.data?.nodes?.length ?? 0,
        }),
      });
      const json = await res.json();
      const shareError = shareCreateError(res, json);
      if (shareError) {
        toast({ title: "Could not share", description: shareError, variant: "destructive" });
        return;
      }
      applyShareResult(json.id, invited_emails, sealed.key);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Share failed";
      toast({ title: "Could not share", description: msg, variant: "destructive" });
    } finally {
      setBuilding(false);
    }
  };

  const handleUnshare = async () => {
    if (tier === "guest" || !existingId) return;
    setUnsharing(true);
    try {
      const res = await fetch(`/api/share?saved_graph_id=${graph.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Unshare failed");
      setExistingId(null);
      setShareUrl("");
      setAccess("none");
      setEmails("");
      setGallery(false);
      setGalleryTitle("");
      setGalleryDescription("");
      // Unsharing delists the graph from the gallery when it was listed there.
      window.dispatchEvent(new Event(GALLERY_CHANGED_EVENT));
      toast({ title: "Share link removed" });
    } catch {
      toast({ title: "Could not remove share", variant: "destructive" });
    } finally {
      setUnsharing(false);
    }
  };

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      toast({ title: "Link copied!" });
    } catch {
      toast({ title: "Could not copy", variant: "destructive" });
    }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent minimizeCloses={false} dialogTitle="Share" dialogIcon={<Link2 className="h-3.5 w-3.5 text-purple-500" />} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Link2 className="h-4 w-4 text-purple-500" />
            Share "{graph.name}"
          </DialogTitle>
          <DialogDescription>
            Choose who can view this graph.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {/* Access choice */}
          <div className="space-y-2">
            <div
              role="button"
              tabIndex={0}
              onClick={() => setAccess("public")}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setAccess("public"); } }}
              className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left cursor-pointer transition-all ${access === "public" ? "border-primary/50 bg-primary/5" : "border-border/50 hover:bg-accent/40"}`}
            >
              <Globe className="h-4 w-4 text-muted-foreground" />
              <div className="min-w-0">
                <p className="text-xs font-medium">Anyone with the link</p>
                <p className="text-xs text-muted-foreground/70">Anyone can open this graph.</p>
              </div>
              <Switch checked={access === "public"} onClick={(e) => e.stopPropagation()} onCheckedChange={(checked) => setAccess(checked ? "public" : "none")} className="ml-auto shrink-0" />
            </div>

            <div
              role="button"
              tabIndex={0}
              onClick={() => setAccess("invite")}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setAccess("invite"); } }}
              className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left cursor-pointer transition-all ${access === "invite" ? "border-primary/50 bg-primary/5" : "border-border/50 hover:bg-accent/40"}`}
            >
              <Mail className="h-4 w-4 text-muted-foreground" />
              <div className="min-w-0">
                <p className="text-xs font-medium">Invite only</p>
                <p className="text-xs text-muted-foreground/70">Only invited emails can open it.</p>
              </div>
              <Switch checked={access === "invite"} onClick={(e) => e.stopPropagation()} onCheckedChange={(checked) => { setAccess(checked ? "invite" : "none"); if (checked) setGallery(false); }} className="ml-auto shrink-0" />
            </div>
          </div>

          {access !== "none" && (
            <p className="text-xs text-muted-foreground/70">Signed-in shares never expire. Stop sharing to revoke access.</p>
          )}

          {/* Invite emails */}
          {access === "invite" && (
            <div className="space-y-1.5">
              <Label htmlFor="invite-emails" className="text-xs font-medium">Invited emails</Label>
              <Input
                id="invite-emails"
                value={emails}
                onChange={(e) => setEmails(e.target.value)}
                placeholder="a@example.com, b@example.com"
              />
              <p className="text-xs text-muted-foreground/70">
                Comma-separated. Click "Generate link" to create the share link.
              </p>
            </div>
          )}

          {/* Gallery opt-in */}
          {tier !== "guest" && access === "public" && (
            <div className="space-y-1.5 rounded-xl border border-border/50 bg-muted/10 p-3">
              <div className="flex items-center gap-2">
                <Globe2 className="h-4 w-4 shrink-0 text-emerald-500" />
                <div className="min-w-0">
                  <p className="text-xs font-medium">List in the public gallery</p>
                  <p className="text-xs text-muted-foreground/70">Anyone can browse this graph from the community gallery.</p>
                </div>
                <Switch checked={gallery} onCheckedChange={(checked) => setGallery(checked)} className="ml-auto shrink-0" />
              </div>
              {gallery && (
                <div className="space-y-1.5 pt-1">
                  <div className="space-y-1.5">
                    <Label htmlFor="gallery-title" className="text-xs font-medium">Gallery title</Label>
                    <Input
                      id="gallery-title"
                      value={galleryTitle}
                      onChange={(e) => setGalleryTitle(e.target.value)}
                      placeholder={graph.name}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="gallery-description" className="text-xs font-medium">Description (optional)</Label>
                    <Input
                      id="gallery-description"
                      value={galleryDescription}
                      onChange={(e) => setGalleryDescription(e.target.value)}
                      placeholder="What makes this graph interesting?"
                    />
                  </div>
                  {gallery && (!profile.first_name.trim() || !profile.username.trim()) && (
                    <p className="text-xs text-amber-600 dark:text-amber-400">
                      Your gallery entry will show as Anonymous. Add your name in{" "}
                      <button type="button" onClick={() => { /* handled by parent: open settings */ }} className="underline cursor-pointer">
                        Settings → Account
                      </button>{" "}
                      to show attribution.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Generate link (hidden when private) */}
          {access === "none" ? (
            <p className="text-xs text-muted-foreground/70">
              {existingId
                ? "A share link still exists: use Stop sharing below to make it fully private."
                : "This saved graph is private and visible only to you."}
            </p>
          ) : (
            <Button
              className="w-full gap-1.5 cursor-pointer"
              onClick={buildShare}
              disabled={building}
            >
              {building ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : gallery && access === "public" ? <Globe2 className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
              {gallery && access === "public" ? "Publish to gallery" : "Generate link"}
            </Button>
          )}

          {/* Manual share link: hidden in gallery mode (no link to copy; it's live at /gallery) */}
          {shareUrl && access !== "none" && !(gallery && access === "public") && (
            <div className="flex items-center gap-2">
              <Input value={shareUrl} readOnly className="text-xs font-mono flex-1" onClick={(e) => (e.target as HTMLInputElement).select()} />
              <Button variant="outline" size="sm" onClick={handleCopy} disabled={building} className="gap-1.5 shrink-0 cursor-pointer">
                {building ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : copied ? <Check className="h-3.5 w-3.5 text-green-500" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
          )}
        </div>

        {existingId && (
          <DialogFooter className="flex items-center">
            <Button
              variant="destructive"
              size="sm"
              onClick={handleUnshare}
              disabled={unsharing}
              className="gap-1.5 cursor-pointer"
            >
              {unsharing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
              Stop sharing
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
