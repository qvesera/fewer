import { NextResponse } from "next/server";
import { serverError } from "@/lib/fewer/apiHelpers";
import { getAuthedSupabase } from "@/lib/fewer/supabaseServer";
import { graphAccess } from "@/lib/fewer/graphAccess";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authed = await getAuthedSupabase();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase, user } = authed;

  const { id } = await params;
  let body: { is_favorite?: boolean };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  if (typeof body.is_favorite !== "boolean") {
    return NextResponse.json({ error: "is_favorite must be a boolean" }, { status: 400 });
  }

  // Pin is a per-graph owner column (a member pinning would pin it for
  // everyone), and RLS is row-shaped, so the guard is explicit (T-372).
  const access = await graphAccess(supabase, id, user.id);
  if (access === "none") return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (access !== "owner") {
    return NextResponse.json({ error: "Only the owner can pin this graph" }, { status: 403 });
  }

  const { data, error } = await supabase
    .from("saved_graphs")
    .update({ is_favorite: body.is_favorite })
    .eq("id", id)
    .select("id, is_favorite")
    .maybeSingle();
  if (error) return serverError(error);
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ graph: data });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authed = await getAuthedSupabase();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase, user } = authed;

  const { id } = await params;
  // Trash is owner-only (T-372): an editor saving into the graph must not be
  // able to delete it for everyone, and the column gate in 0090 refuses it
  // anyway. Answer 403 rather than letting RLS surface as a server error.
  const access = await graphAccess(supabase, id, user.id);
  if (access === "none") return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (access !== "owner") {
    return NextResponse.json({ error: "Only the owner can delete this graph" }, { status: 403 });
  }

  // Soft delete (T-283): stamp deleted_at so the row lands in Trash for the
  // purge window instead of vanishing. A row already in Trash is not re-stamped
  // (the filter misses it, so the 30 day clock never restarts) and reads as 404.
  const { data, error } = await supabase
    .from("saved_graphs")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", id)
    .is("deleted_at", null)
    .select("id, deleted_at")
    .maybeSingle();
  if (error) return serverError(error);
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ ok: true, graph: data });
}