import { NextResponse } from "next/server";
import { serverError } from "@/lib/fewer/apiHelpers";
import { getAuthedSupabase } from "@/lib/fewer/supabaseServer";

/**
 * GET /api/graphs/invite/[token]
 *
 * Preview of a membership invite: the graph name and role behind the token,
 * for the signed-in address the invite was sent to and nobody else. Backed by
 * the SECURITY DEFINER preview_graph_invite() (0090), so the invite table
 * itself stays owner-only.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const authed = await getAuthedSupabase();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase } = authed;
  const { token } = await params;
  if (!token) return NextResponse.json({ error: "Missing token" }, { status: 400 });

  const { data, error } = await supabase.rpc("preview_graph_invite", { p_token: token });
  if (error) return serverError(error);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return NextResponse.json({ error: "Invite not found or expired" }, { status: 404 });
  return NextResponse.json({ invite: row });
}

/**
 * POST /api/graphs/invite/[token]
 *
 * Accept a membership invite. accept_graph_invite() (0090) checks that the
 * signed-in email matches the invite, upserts the membership and marks the
 * invite accepted; a wrong address refuses with SQLSTATE 42501 (403 here) and
 * a used, expired or unknown token returns null (404).
 */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const authed = await getAuthedSupabase();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase } = authed;
  const { token } = await params;
  if (!token) return NextResponse.json({ error: "Missing token" }, { status: 400 });

  const { data, error } = await supabase.rpc("accept_graph_invite", { p_token: token });
  if (error) {
    if ((error as { code?: string }).code === "42501") {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    return serverError(error);
  }
  if (!data) return NextResponse.json({ error: "Invite not found or already used" }, { status: 404 });
  return NextResponse.json({ graph_id: data });
}