import { NextResponse } from "next/server";
import { serverError } from "@/lib/fewer/apiHelpers";
import { getAuthedSupabase } from "@/lib/fewer/supabaseServer";
import { memberRole } from "@/lib/fewer/memberModel";

/**
 * PATCH /api/graphs/[id]/members/[userId]
 *
 * Change a member's role. Owner-only through RLS (graph_members_owner_update),
 * so a non-owner update matches no row and reads as 404.
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string; userId: string }> },
) {
  const authed = await getAuthedSupabase();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase } = authed;
  const { id, userId } = await params;

  let body: { role?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const role = memberRole(body.role);
  if (!role) return NextResponse.json({ error: "Role must be viewer or editor" }, { status: 400 });

  const { data, error } = await supabase
    .from("graph_members")
    .update({ role })
    .eq("saved_graph_id", id)
    .eq("user_id", userId)
    .select("user_id, role")
    .maybeSingle();
  if (error) return serverError(error);
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ member: data });
}

/**
 * DELETE /api/graphs/[id]/members/[userId]
 *
 * Remove a member, or leave the graph yourself. One handler: RLS allows the
 * owner every row of their graph and a member their own row (graph_members_delete).
 */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string; userId: string }> },
) {
  const authed = await getAuthedSupabase();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase } = authed;
  const { id, userId } = await params;

  const { data, error } = await supabase
    .from("graph_members")
    .delete()
    .eq("saved_graph_id", id)
    .eq("user_id", userId)
    .select("user_id")
    .maybeSingle();
  if (error) return serverError(error);
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}