/**
 * Open a gallery graph onto the canvas (T-278).
 *
 * The in-app gallery panel fetches the public share row by id and applies it
 * with the same store calls a `#s:<id>` deep link uses (`FewerApp`'s
 * `applyData`). Keeping the fetch here, injectable, makes the failure paths
 * unit-testable without HTTP; gallery rows are always public and unencrypted
 * (encrypted graphs cannot be listed), so no per-share key is involved.
 */
import { useGraphStore } from "@/store/graphStore";

export interface GalleryGraphPayload {
  nodes: unknown[];
  edges: unknown[];
  localRootPath?: string | null;
}

export type GalleryFetchResult =
  | { ok: true; data: GalleryGraphPayload }
  | { ok: false; error: string };

export type GalleryOpenResult =
  | { ok: true; count: number }
  | { ok: false; error: string };

/** Validate a `/api/share/<id>` response body into a graph payload. */
export function parseGalleryGraphPayload(json: unknown): GalleryFetchResult {
  const body = (json ?? null) as { data?: unknown; error?: unknown } | null;
  const error = typeof body?.error === "string" && body.error ? body.error : null;
  const data = body?.data as Record<string, unknown> | undefined;
  if (!data || typeof data !== "object" || !Array.isArray(data.nodes) || !Array.isArray(data.edges)) {
    return { ok: false, error: error ?? "Could not read the graph payload" };
  }
  return {
    ok: true,
    data: {
      nodes: data.nodes,
      edges: data.edges,
      localRootPath: typeof data.localRootPath === "string" ? data.localRootPath : null,
    },
  };
}

/** Fetch one public share row as a graph payload. */
export async function fetchGalleryGraph(
  id: string,
  fetchImpl: typeof fetch = fetch,
): Promise<GalleryFetchResult> {
  if (!id) return { ok: false, error: "Missing graph id" };
  let res: Response;
  try {
    res = await fetchImpl(`/api/share/${encodeURIComponent(id)}`);
  } catch {
    return { ok: false, error: "Could not reach the server" };
  }
  const json = await res.json().catch(() => null);
  const parsed = parseGalleryGraphPayload(json);
  if (!res.ok) {
    const message = (json as { error?: unknown } | null)?.error;
    return {
      ok: false,
      error: typeof message === "string" && message ? message : `Failed to load (${res.status})`,
    };
  }
  return parsed;
}

/** Fetch a gallery graph and replace the canvas with it. */
export async function openGalleryGraph(
  id: string,
  fetchImpl: typeof fetch = fetch,
): Promise<GalleryOpenResult> {
  const result = await fetchGalleryGraph(id, fetchImpl);
  if (!result.ok) return result;
  const store = useGraphStore.getState();
  store.setGraph(
    result.data.nodes as never,
    result.data.edges as never,
    false,
    undefined,
    { preservePositions: true },
  );
  useGraphStore.setState({ dataSource: "shared", localRootPath: result.data.localRootPath ?? null });
  store.showAll();
  return { ok: true, count: result.data.nodes.length };
}
