import { NextResponse } from "next/server";
import { serverError } from "@/lib/fewer/apiHelpers";
import { getAuthedSupabase } from "@/lib/fewer/supabaseServer";

/**
 * DELETE /api/graphs/[id]/invites/[token]
 *
 * Revoke a pending membership invite. Owner-only through RLS
 * (graph_invites_owner_delete): a row the caller does not own is invisible and
 * reads as 404.
 */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string; token: string }> },
) {
  const authed = await getAuthedSupabase();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase } = authed;
  const { id, token } = await params;

  const { data, error } = await supabase
    .from("graph_invites")
    .delete()
    .eq("saved_graph_id", id)
    .eq("token", token)
    .select("token")
    .maybeSingle();
  if (error) return serverError(error);
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}