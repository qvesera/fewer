import { NextResponse } from "next/server";
import { serverError } from "@/lib/fewer/apiHelpers";
import { getAuthedSupabase } from "@/lib/fewer/supabaseServer";
import { isWrappedGraphKey } from "@/lib/fewer/e2ee";

/**
 * GET /api/graphs/[id]/keys (T-371)
 *
 * The caller's own wrapped graph key for a shared encrypted graph, or null.
 * graph_keys RLS scopes the read to the caller's row; the blob is opaque to
 * the server.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authed = await getAuthedSupabase();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase } = authed;
  const { id } = await params;

  const { data, error } = await supabase
    .from("graph_keys")
    .select("wrapped_key")
    .eq("saved_graph_id", id)
    .maybeSingle();
  if (error) return serverError(error);
  return NextResponse.json({ wrapped_key: data?.wrapped_key ?? null });
}

/**
 * PUT /api/graphs/[id]/keys
 *
 * Store (or replace) the caller's wrapped copy of a graph key. The shape gate
 * runs here for the same reason the ADK route gates `wrapped_adk`: a client
 * may not park arbitrary JSON in the column.
 */
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authed = await getAuthedSupabase();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase, user } = authed;
  const { id } = await params;

  let body: { wrapped_key?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  if (!isWrappedGraphKey(body.wrapped_key)) {
    return NextResponse.json({ error: "Invalid wrapped key" }, { status: 400 });
  }

  const { error } = await supabase.from("graph_keys").upsert(
    { saved_graph_id: id, user_id: user.id, wrapped_key: body.wrapped_key },
    { onConflict: "saved_graph_id,user_id" },
  );
  if (error) return serverError(error);
  return NextResponse.json({ ok: true });
}