import { NextResponse } from "next/server";
import {serverError, apiErrorMessage } from "@/lib/fewer/apiHelpers";
import { getAuthedSupabase } from "@/lib/fewer/supabaseServer";
import { recordVersion, retentionCutoffIso } from "@/lib/fewer/versions";
import { getUserPlan, limitsFor } from "@/lib/fewer/plans";
import { graphAccess } from "@/lib/fewer/graphAccess";

/**
 * GET /api/graphs/[id]/versions
 * List version metadata for a saved graph. Readable by the owner and by members
 * (0090 admits both on graph_versions). Full `data` payloads are excluded here:
 * they can be large, and the list is just a picker.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authed = await getAuthedSupabase();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase, user } = authed;
  const { id } = await params;

  // Version history is metered: per-plan retention window (0 = none).
  const limits = limitsFor(await getUserPlan(supabase, user.id));
  if (limits.historyDays === 0) {
    return NextResponse.json(
      { error: "Version history requires an account.", code: "plan_limit" },
      { status: 403 },
    );
  }
  const cutoffIso = retentionCutoffIso(limits.historyDays);
  const { data, error } = await supabase
    .from("graph_versions")
    .select("id, saved_graph_id, node_count, created_at")
    .eq("saved_graph_id", id)
    .gte("created_at", cutoffIso)
    .order("created_at", { ascending: false });
  if (error) return serverError(error);

  return NextResponse.json({ versions: data ?? [] });
}

/**
 * POST /api/graphs/[id]/versions
 * Record an explicit snapshot as a new version (deduped + pruned).
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authed = await getAuthedSupabase();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase, user } = authed;
  const { id } = await params;

  let body: { data?: unknown; nodeCount?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  if (!body.data || typeof body.data !== "object") {
    return NextResponse.json({ error: "Missing graph data" }, { status: 400 });
  }

  // Recording a version writes to the graph, so the owner and editors only: a
  // viewer's insert is refused by 0090's policy too, but as a 403 here (T-372).
  const access = await graphAccess(supabase, id, user.id);
  if (access === "none") return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (access !== "owner" && access !== "editor") {
    return NextResponse.json({ error: "You need edit access to record a version" }, { status: 403 });
  }

  const limits = limitsFor(await getUserPlan(supabase, user.id));
  if (limits.historyDays === 0) {
    return NextResponse.json(
      { error: "Version history requires an account.", code: "plan_limit" },
      { status: 403 },
    );
  }
  // Encrypted snapshots carry no readable nodes; the client sends the count.
  const nodeCount =
    typeof body.nodeCount === "number" && Number.isFinite(body.nodeCount) && body.nodeCount >= 0
      ? Math.min(Math.floor(body.nodeCount), 1_000_000)
      : undefined;
  const result = await recordVersion(supabase, user.id, id, body.data, limits.historyDays, nodeCount);
  if (result.error) return NextResponse.json({ error: apiErrorMessage({ message: result.error }) }, { status: 500 });
  return NextResponse.json({ recorded: result.recorded });
}
