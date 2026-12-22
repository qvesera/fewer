import { useGraphStore } from "@/store/graphStore";
import type { SavedGraphData } from "./savedGraphs";
import type { CurrentDirectory } from "./savedGraphsModel";
import { SNAPSHOT_VERSION } from "./savedGraphs";
import type { FewerNode, FewerEdge } from "./types";
import { TAG_FALLBACK_COLOR, type Tag } from "./tags";
import { normalizeGroups, type Group } from "./groups";

// ── Node pruning (strip transient React Flow fields before save) ────────────

/** Fields that React Flow adds at runtime but must not ride into cloud/sessionStorage. */
const STRIP_NODE_KEYS = new Set(["selected", "dragging", "measured"]);

/**
 * Strip transient RF fields from a node before serialization.
 * Keeps the node's typed `data` intact; only removes runtime UI flags
 * that inflate payloads and trigger false diffs in version dedup.
 */
export function pruneNodeForSave(node: FewerNode): FewerNode {
  const pruned: Record<string, unknown> = {};
  for (const k of Object.keys(node)) {
    if (STRIP_NODE_KEYS.has(k)) continue;
    pruned[k] = node[k as keyof FewerNode];
  }
  // Also strip transient search-highlight flags from node.data
  const data = pruned.data as Record<string, unknown> | undefined;
  if (data) {
    const d = { ...data };
    delete d.highlighted;
    delete d.dimmed;
    pruned.data = d;
  }
  return pruned as unknown as FewerNode;
}

// ── Snapshot normalization (validate / migrate on load) ─────────────────────

/** Coerce invalid tag colors to the fallback color. */
function normalizeTags(tags: Tag[] | undefined): Tag[] {
  return (tags ?? []).map((t) => ({
    id: t.id,
    label: t.label ?? t.id,
    color: typeof t.color === "string" && /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : TAG_FALLBACK_COLOR,
  }));
}

/** Drop node tagIds that don't exist in the (already normalized) registry. */
function pruneTagRefs(nodes: FewerNode[], validTagIds: Set<string>): FewerNode[] {
  return nodes.map((n) => {
    const node = { ...n, data: { ...n.data } };
    if (Array.isArray(node.data.tagIds)) {
      node.data.tagIds = node.data.tagIds.filter((id) => validTagIds.has(id));
    }
    return node;
  });
}

/**
 * Normalize a loaded snapshot: coerce tag colors, drop dangling tag refs,
 * strip unknown fields. Mutates in place for zero-copy; caller should not
 * reuse the input for anything else.
 */
export function normalizeSnapshot(data: SavedGraphData): SavedGraphData {
  const tags = normalizeTags(data.tags);
  const validTagIds = new Set(tags.map((t) => t.id));
  const nodes = pruneTagRefs(data.nodes, validTagIds);
  // T-124: groups carry explicit membership, so a snapshot whose nodes moved on
  // (deletes, a hand-edited .fwr) is repaired here rather than by the renderer.
  const groups = normalizeGroups(data.groups, new Set(nodes.map((n) => n.id)));

  return { ...data, dataVersion: SNAPSHOT_VERSION, nodes, tags, groups };
}

// ── Build / Apply ───────────────────────────────────────────────────────────

/**
 * Capture the current graph data into a serializable snapshot.
 * Used for saving graphs to the account (cloud) and for the local
 * reload-persistence cache. Graph data only, app settings are per-account
 * user settings and deliberately excluded.
 */
export function buildSnapshot(): SavedGraphData {
  const s = useGraphStore.getState();
  return {
    dataVersion: SNAPSHOT_VERSION,
    nodes: s.nodes.map(pruneNodeForSave),
    edges: s.edges,
    tags: s.tags,
    groups: (s.groups ?? []) as Group[],
    localRootPath: s.localRootPath,
    baseline: s.baseline ?? undefined,
  };
}

export interface ApplySnapshotOptions {
  /** `dataSource` label stamped on the loaded graph; default "saved". */
  source?: string;
  /** Keep the canvas's current saved directory link. A version restore is the
   *  same directory, so it must stay Save-able in place. */
  preserveCurrent?: boolean;
}

/**
 * Restore a graph snapshot into the store. Graph data only: node/edge
 * positions are preserved (`preservePositions`), and no app settings are
 * touched: the viewer's current settings (direction, edge style, theme,
 * minimap, …) win, so loading a graph never clobbers them.
 */
export function applySnapshot(data: SavedGraphData, opts?: ApplySnapshotOptions) {
  const s = useGraphStore.getState();
  const normalized = normalizeSnapshot(data);

  s.setGraph(normalized.nodes as never, normalized.edges as never, false, undefined, {
    preservePositions: true,
    preserveCurrent: opts?.preserveCurrent,
  });

  useGraphStore.setState({
    dataSource: opts?.source ?? "saved",
    localRootPath: normalized.localRootPath ?? null,
    skipNextAutoLayout: true,
    tags: normalized.tags ?? [],
    groups: normalized.groups ?? [],
    // A document that carries its import baseline keeps it, that is what
    // makes "Export Changes" still know what the folder looked like.
    baseline: normalized.baseline ?? useGraphStore.getState().baseline ?? null,
  });
}

// ── Session-reload persistence cache ──────────────────────────────────────
// Keeps the graph on canvas (imported, sample, cloud-opened, edited) across a
// page reload / crash restore. Uses sessionStorage so each tab gets its own
// workspace: two tabs never clobber each other's graph.
// ponytail: one-time migration lifts a legacy localStorage key on first load.

const LOCAL_KEY = "fewer-graph";
const LEGACY_KEY = "fewer-graph"; // same string, legacy was in localStorage
const LOCAL_VERSION = 1;

interface LocalGraphSnapshot {
  version: number;
  dataVersion: number;
  nodes: FewerNode[];
  edges: FewerEdge[];
  tags: { id: string; label: string; color: string }[];
  /** T-144: groups ride the reload cache like tags. Optional so a cache written
   *  before T-144 still loads (it normalizes to []). */
  groups?: Group[];
  dataSource: string | null;
  localRootPath: string | null;
  /** The saved directory the canvas maps to, so a reload keeps Save in place
   *  (T-378). Optional: a cache written before it existed loads as null. */
  currentDirectory?: CurrentDirectory | null;
  /** The import baseline: rides along so a reload keeps the pending changes. */
  baseline?: import("./importBaseline").BaselineEntry[];
}

/** Cache the current graph so a reload restores the canvas. Empty graph → key removed. */
export function saveGraphLocal(snap: {
  nodes: FewerNode[];
  edges: FewerEdge[];
  tags: { id: string; label: string; color: string }[];
  groups?: Group[];
  dataSource: string | null;
  localRootPath: string | null;
  currentDirectory?: CurrentDirectory | null;
  baseline?: import("./importBaseline").BaselineEntry[];
}): void {
  if (typeof window === "undefined") return;
  try {
    if (snap.nodes.length === 0) {
      sessionStorage.removeItem(LOCAL_KEY);
      return;
    }
    const payload: LocalGraphSnapshot = { version: LOCAL_VERSION, dataVersion: SNAPSHOT_VERSION, ...snap };
    sessionStorage.setItem(LOCAL_KEY, JSON.stringify(payload));
  } catch {
    /* quota/failure: just skip caching; never break the app */
  }
}

/**
 * One-time migration: lift a legacy localStorage graph into sessionStorage so
 * existing users keep their canvas across the switch to per-tab storage, then
 * drop the old key so other tabs stop sharing the same graph. No-op once the
 * session already holds a graph.
 */
function liftLegacyGraphIntoSessionStorage(): void {
  if (sessionStorage.getItem(LOCAL_KEY)) return;
  const legacy = localStorage.getItem(LEGACY_KEY);
  if (!legacy) return;
  sessionStorage.setItem(LOCAL_KEY, legacy);
  localStorage.removeItem(LEGACY_KEY);
}

/** Load the cached graph, if any. Returns null when absent/corrupt/empty. */
export function loadGraphLocal(): {
  data: SavedGraphData;
  dataSource: string | null;
  currentDirectory: CurrentDirectory | null;
} | null {
  if (typeof window === "undefined") return null;
  try {
    liftLegacyGraphIntoSessionStorage();

    const raw = sessionStorage.getItem(LOCAL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalGraphSnapshot;
    if (parsed.version !== LOCAL_VERSION || !Array.isArray(parsed.nodes) || !Array.isArray(parsed.edges)) {
      return null;
    }
    return {
      data: {
        nodes: parsed.nodes,
        edges: parsed.edges,
        tags: parsed.tags ?? [],
        groups: parsed.groups ?? [],
        localRootPath: parsed.localRootPath ?? null,
        baseline: parsed.baseline,
      },
      dataSource: parsed.dataSource ?? null,
      currentDirectory: parsed.currentDirectory ?? null,
    };
  } catch {
    return null;
  }
}