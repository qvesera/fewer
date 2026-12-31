import { NextResponse } from "next/server";
import { serverError } from "@/lib/fewer/apiHelpers";
import { getAuthedSupabase } from "@/lib/fewer/supabaseServer";
import { isWrappedGraphKey } from "@/lib/fewer/e2ee";

const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/**
 * GET /api/graphs/[id]/keys (T-371, T-373)
 *
 * The caller's own wrapped graph key for a shared encrypted graph, or null.
 * `?all=1` returns every reader's row the caller may see: graph_keys RLS shows
 * an owner each reader's blob and a member only their own, so the owner side
 * (wrapping a new key to the members who remain) is one round trip.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authed = await getAuthedSupabase();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase, user } = authed;
  const { id } = await params;

  if (new URL(request.url).searchParams.get("all") === "1") {
    const { data, error } = await supabase
      .from("graph_keys")
      .select("user_id, wrapped_key")
      .eq("saved_graph_id", id);
    if (error) return serverError(error);
    const keys = (data ?? []).filter((row) => isWrappedGraphKey(row.wrapped_key));
    return NextResponse.json({ keys });
  }

  const { data, error } = await supabase
    .from("graph_keys")
    .select("wrapped_key")
    .eq("saved_graph_id", id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) return serverError(error);
  return NextResponse.json({ wrapped_key: data?.wrapped_key ?? null });
}

/**
 * PUT /api/graphs/[id]/keys
 *
 * Store (or replace) a reader's wrapped copy of a graph key. Without `user_id`
 * that is the caller's own row; an owner may pass a member's id to wrap the
 * key to them (graph_keys owner policies, 0099). The shape gate runs here for
 * the same reason the ADK route gates `wrapped_adk`: a client may not park
 * arbitrary JSON in the column. v1 (ADK-wrapped) and v2 (identity-wrapped)
 * blobs are both accepted.
 */
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authed = await getAuthedSupabase();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase, user } = authed;
  const { id } = await params;

  let body: { wrapped_key?: unknown; user_id?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  if (!isWrappedGraphKey(body.wrapped_key)) {
    return NextResponse.json({ error: "Invalid wrapped key" }, { status: 400 });
  }
  if (body.user_id !== undefined && (typeof body.user_id !== "string" || !UUID.test(body.user_id))) {
    return NextResponse.json({ error: "Invalid user id" }, { status: 400 });
  }
  const target = body.user_id ?? user.id;

  const { error } = await supabase.from("graph_keys").upsert(
    { saved_graph_id: id, user_id: target, wrapped_key: body.wrapped_key },
    { onConflict: "saved_graph_id,user_id" },
  );
  if (error) return serverError(error);
  return NextResponse.json({ ok: true });
}