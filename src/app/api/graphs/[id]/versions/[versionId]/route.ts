import { NextResponse } from "next/server";
import { serverError } from "@/lib/fewer/apiHelpers";
import { getAuthedSupabase } from "@/lib/fewer/supabaseServer";
import { getUserPlan, limitsFor } from "@/lib/fewer/plans";
import { retentionCutoffIso } from "@/lib/fewer/versions";
import { graphAccess } from "@/lib/fewer/graphAccess";

/** Version-history endpoints gate on a per-plan retention window (0 = none). */
const planLimitResponse = (msg = "Version history requires an account.") =>
  NextResponse.json(
    { error: msg, code: "plan_limit" },
    { status: 403 },
  );

/**
 * GET /api/graphs/[id]/versions/[versionId]
 * Fetch the full snapshot for one version so it can be restored/previewed.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string; versionId: string }> }
) {
  const authed = await getAuthedSupabase();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase, user } = authed;
  const { id, versionId } = await params;

  const limits = limitsFor(await getUserPlan(supabase, user.id));
  if (limits.historyDays === 0) {
    return planLimitResponse();
  }

  const { data, error } = await supabase
    .from("graph_versions")
    .select("id, saved_graph_id, data, node_count, created_at")
    .eq("id", versionId)
    .eq("saved_graph_id", id)
    .maybeSingle();
  if (error) return serverError(error);
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const cutoffIso = retentionCutoffIso(limits.historyDays);
  if (data.created_at < cutoffIso) {
    return planLimitResponse("That version is past the plan retention window.");
  }

  return NextResponse.json({ version: data });
}

/** Maximum size (JSON-stringified characters) of a rewritten snapshot payload. */
const MAX_VERSION_CHARS = 500_000;

/**
 * PATCH /api/graphs/[id]/versions/[versionId]
 *
 * Rewrite a snapshot's payload in place. The turn-off-encryption pass uses it
 * to decrypt history before the account key is dropped; only the payload
 * changes (writer attribution, graph id and timestamp stay as recorded).
 * Owner or editor, like DELETE.
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string; versionId: string }> },
) {
  const authed = await getAuthedSupabase();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase, user } = authed;
  const { id, versionId } = await params;

  let body: { data?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  if (!body.data || typeof body.data !== "object") {
    return NextResponse.json({ error: "Missing graph data" }, { status: 400 });
  }
  const dataChars = JSON.stringify(body.data).length;
  if (dataChars > MAX_VERSION_CHARS) {
    return NextResponse.json(
      { error: `Snapshot too large (${Math.round(dataChars / 1000)}k chars, max ${MAX_VERSION_CHARS / 1000}k).` },
      { status: 403 },
    );
  }

  const access = await graphAccess(supabase, id, user.id);
  if (access === "none") return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (access !== "owner" && access !== "editor") {
    return NextResponse.json({ error: "You need edit access to rewrite a version" }, { status: 403 });
  }

  const limits = limitsFor(await getUserPlan(supabase, user.id));
  if (limits.historyDays === 0) {
    return planLimitResponse();
  }

  const { data, error } = await supabase
    .from("graph_versions")
    .update({ data: body.data })
    .eq("id", versionId)
    .eq("saved_graph_id", id)
    .select("id, saved_graph_id, node_count, created_at")
    .maybeSingle();
  if (error) return serverError(error);
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ version: data });
}

/**
 * DELETE /api/graphs/[id]/versions/[versionId]
 * Remove a single version. Owner or editor (T-372): editors prune the history
 * of the graph they save into, a viewer cannot reach it.
 */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string; versionId: string }> }
) {
  const authed = await getAuthedSupabase();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase, user } = authed;
  const { id, versionId } = await params;

  const access = await graphAccess(supabase, id, user.id);
  if (access === "none") return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (access !== "owner" && access !== "editor") {
    return NextResponse.json({ error: "You need edit access to delete a version" }, { status: 403 });
  }

  const limits = limitsFor(await getUserPlan(supabase, user.id));
  if (limits.historyDays === 0) {
    return planLimitResponse();
  }

  const { error } = await supabase
    .from("graph_versions")
    .delete()
    .eq("id", versionId)
    .eq("saved_graph_id", id);
  if (error) return serverError(error);
  return NextResponse.json({ ok: true });
}