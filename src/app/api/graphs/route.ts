import { NextResponse } from "next/server";
import { serverError } from "@/lib/fewer/apiHelpers";
import { recordVersion } from "@/lib/fewer/versions";
import { isDangerousText } from "@/lib/fewer/textValidation";
import { countOwned, limitsFor, getUserPlan, overLimit, type PlanLimits } from "@/lib/fewer/plans";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseCookieClient } from "@/lib/fewer/supabaseServer";

/** Maximum size (in JSON-stringified characters) for a saved graph payload. */
const MAX_SAVED_GRAPH_CHARS = 500_000;

/**
 * Authed Supabase client from session cookie.
 * Returns null when not signed in or Supabase is unconfigured.
 */
async function getAuthed() {
  const supabase = await getSupabaseCookieClient();
  if (!supabase) return null;
  const { data } = await supabase.auth.getUser();
  return data.user ? { supabase, user: data.user } : null;
}

/**
 * Best-effort history snapshot for a saved graph; never blocks the save on
 * failure. A plan with no retention window records nothing, and the window
 * itself lives in plans.ts (free 30 days, pro/team 1 year).
 */
async function snapshotHistory(
  supabase: SupabaseClient,
  userId: string,
  graphId: string,
  data: unknown,
  limits: PlanLimits,
  nodeCount?: number,
): Promise<void> {
  if (limits.historyDays <= 0) return;
  await recordVersion(supabase, userId, graphId, data, limits.historyDays, nodeCount);
}

/** Client-supplied card count, for encrypted payloads the server cannot count.
 *  Clamped so a bogus value can never distort the history list. */
function parseNodeCount(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return undefined;
  return Math.min(Math.floor(value), 1_000_000);
}

export async function GET(request: Request) {
  const authed = await getAuthed();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase, user } = authed;

  // `?trash=1` lists the Trash (rows deleted in the last 30 days) instead of
  // the live list. Trashed rows never appear in the live list (T-283).
  const trash = new URL(request.url).searchParams.get("trash") === "1";

  // The select must be scoped to owned rows: 0090's saved_graphs_member_select
  // policy also lets a caller read graphs shared with them, and those belong to
  // the separate `shared` list below (owner-only actions must never see them).
  const table = supabase
    .from("saved_graphs")
    .select("id, name, data, created_at, updated_at, is_favorite, deleted_at")
    .eq("user_id", user.id);
  const { data, error } = trash
    ? await table.not("deleted_at", "is", null).order("deleted_at", { ascending: false })
    : await table
        .is("deleted_at", null)
        .order("is_favorite", { ascending: false })
        .order("updated_at", { ascending: false });

  if (error) return serverError(error);

  // Attach each graph's active share (access mode) so the UI can show a badge.
  const { data: shares } = await supabase
    .from("shared_graphs")
    .select("saved_graph_id, access")
    .eq("owner_id", user.id)
    .not("saved_graph_id", "is", null);
  const shareMap = new Map<string, { access: string }>();
  for (const s of shares ?? []) {
    if (s.saved_graph_id) shareMap.set(s.saved_graph_id, { access: s.access });
  }

  const graphs = (data ?? []).map((g) => ({ ...g, share: shareMap.get(g.id) ?? null }));

  // Graphs other accounts shared with this user (T-282 / T-369): RLS returns
  // only the caller's own membership rows, and the embedded graph is readable
  // through the member select policy on saved_graphs. A trashed graph drops out
  // of the shared list, exactly as it drops out of the owner's live list.
  const { data: memberRows } = await supabase
    .from("graph_members")
    .select(
      "role, saved_graphs ( id, name, data, created_at, updated_at, is_favorite, deleted_at, user_id )",
    )
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  const sharedRows: Record<string, unknown>[] = [];
  for (const row of memberRows ?? []) {
    const embedded = (row as { saved_graphs?: unknown }).saved_graphs;
    const graph = (Array.isArray(embedded) ? embedded[0] : embedded) as
      | Record<string, unknown>
      | null
      | undefined;
    if (!graph || graph.deleted_at) continue;
    sharedRows.push({ ...graph, role: (row as { role?: string }).role ?? null });
  }

  // Owner display names come from a SECURITY DEFINER helper (0091): profiles is
  // owner-only under RLS, and this answers only for graphs the caller is in.
  const ownerNames = new Map<string, string>();
  if (sharedRows.length > 0) {
    const { data: owners } = await supabase.rpc("shared_graph_owners");
    for (const row of (owners ?? []) as { saved_graph_id?: string; owner_name?: string }[]) {
      if (row.saved_graph_id && row.owner_name) ownerNames.set(row.saved_graph_id, row.owner_name);
    }
  }
  const shared = sharedRows.map((g) => {
    const { user_id, ...rest } = g;
    return { ...rest, owner_name: ownerNames.get(String(g.id)) ?? "a fewer user" };
  });

  return NextResponse.json({ graphs, shared });
}

export async function POST(request: Request) {
  const authed = await getAuthed();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase, user } = authed;

  let body: { name?: string; data?: unknown; id?: string; nodeCount?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  // Reject broken values (e.g. an object stringifying to "[object Object]").
  if (body.name != null && (typeof body.name !== "string" || isDangerousText(body.name))) {
    return NextResponse.json({ error: "Invalid graph name" }, { status: 400 });
  }
  const name = body.name && body.name.trim() ? body.name.trim().slice(0, 200) : "Untitled";
  if (!body.data || typeof body.data !== "object") {
    return NextResponse.json({ error: "Missing graph data" }, { status: 400 });
  }

  // Guard: reject payloads that exceed the size limit to protect DB/storage.
  const dataChars = JSON.stringify(body.data).length;
  if (dataChars > MAX_SAVED_GRAPH_CHARS) {
    return NextResponse.json(
      { error: `Graph data too large (${Math.round(dataChars / 1000)}k chars, max ${MAX_SAVED_GRAPH_CHARS / 1000}k). Try removing unused nodes or tags.`, code: "plan_limit" },
      { status: 403 },
    );
  }

  if (body.id) {
    // Upsert: update existing saved graph (owner-only via RLS). A trashed row
    // is not updatable: it must be restored first, so a save never silently
    // writes into a graph the user has deleted (T-283).
    const { data, error } = await supabase
      .from("saved_graphs")
      .update({ name, data: body.data })
      .eq("id", body.id)
      .is("deleted_at", null)
      .select("id, name, data, created_at, updated_at")
      .maybeSingle();
    if (error) return serverError(error);
    if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
    // Best-effort history snapshot; never blocks the save on failure.
    await snapshotHistory(
      supabase,
      user.id,
      data.id,
      body.data,
      limitsFor(await getUserPlan(supabase, user.id)),
      parseNodeCount(body.nodeCount),
    );
    return NextResponse.json({ graph: data });
  }

  // Plan cap: creating a new saved graph is metered (updating an existing one
  // isn't). Upserts to an existing id never reach this branch.
  const limits = limitsFor(await getUserPlan(supabase, user.id));
  if (
    limits.savedGraphs !== Infinity &&
    overLimit(await countOwned(supabase, "saved_graphs", user.id), limits.savedGraphs)
  ) {
    return NextResponse.json(
      {
        error: `Free plan saves up to ${limits.savedGraphs} graphs.`,
        code: "plan_limit",
      },
      { status: 403 },
    );
  }

  const { data, error } = await supabase
    .from("saved_graphs")
    .insert({ name, data: body.data, user_id: user.id })
    .select("id, name, data, created_at, updated_at")
    .single();
  if (error) return serverError(error);
  // Best-effort history snapshot; never blocks the save on failure.
  await snapshotHistory(supabase, user.id, data.id, body.data, limits, parseNodeCount(body.nodeCount));
  return NextResponse.json({ graph: data });
}
