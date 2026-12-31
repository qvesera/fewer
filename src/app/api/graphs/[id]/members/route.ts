import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { Resend } from "resend";
import { serverError } from "@/lib/fewer/apiHelpers";
import { getAuthedSupabase } from "@/lib/fewer/supabaseServer";
import { getUserPlan, limitsFor } from "@/lib/fewer/plans";
import { isEnvelope, isGraphEnvelope } from "@/lib/fewer/e2ee";
import { graphAccess } from "@/lib/fewer/graphAccess";
import {
  memberInviteEmailHtml,
  memberInviteEmailText,
  memberInviteLink,
  memberRole,
  normalizeMemberEmail,
  type MemberRole,
} from "@/lib/fewer/memberModel";

const FROM_EMAIL = process.env.RESEND_FROM_EMAIL ?? "fewer <onboarding@resend.dev>";
const APP_ORIGIN = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
const INVITE_TTL_DAYS = 14;

/** Best-effort invite email; a missing Resend key warns and the invite row
 *  still exists for the owner to re-send later. */
async function sendMemberInvite(
  email: string,
  graphName: string,
  role: MemberRole,
  inviterEmail: string,
  token: string,
  graphKey?: string | null,
): Promise<void> {
  const resendKey = process.env.RESEND_API_KEY;
  if (!resendKey) {
    console.warn("RESEND_API_KEY not set: skipping membership invite email");
    return;
  }
  const link = memberInviteLink(APP_ORIGIN, token, graphKey);
  try {
    await new Resend(resendKey).emails.send({
      from: FROM_EMAIL,
      to: [email],
      subject: `${inviterEmail} shared "${graphName}" with you on fewer`,
      html: memberInviteEmailHtml(inviterEmail, graphName, role, link),
      text: memberInviteEmailText(inviterEmail, graphName, role, link),
    });
  } catch (err) {
    console.warn(`Failed to email membership invite to ${email}:`, err instanceof Error ? err.message : err);
  }
}

/**
 * GET /api/graphs/[id]/members
 *
 * Who is asking decides the answer (T-377): a caller who cannot see the graph
 * gets 404, while an owner or member whose graph simply has nobody else in it
 * gets an empty list. RLS still shapes the rows: an owner sees every member and
 * pending invite, a member sees only their own row.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authed = await getAuthedSupabase();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase, user } = authed;
  const { id } = await params;

  const access = await graphAccess(supabase, id, user.id);
  if (access === "none") return NextResponse.json({ error: "Not found" }, { status: 404 });

  const { data: members, error } = await supabase
    .from("graph_members")
    .select("user_id, role, created_at")
    .eq("saved_graph_id", id)
    .order("created_at", { ascending: true });
  if (error) return serverError(error);

  const { data: invites } = await supabase
    .from("graph_invites")
    .select("token, email, role, created_at, expires_at")
    .eq("saved_graph_id", id)
    .is("accepted_at", null)
    .order("created_at", { ascending: false });

  const rows = members ?? [];
  const mine = rows.find((m) => m.user_id === user.id);
  return NextResponse.json({ role: mine?.role ?? null, me: user.id, members: rows, invites: invites ?? [] });
}

/**
 * POST /api/graphs/[id]/members
 *
 * Owner-only invite by email. Re-inviting the same address refreshes the
 * pending row (role and expiry) instead of minting a second token, so one
 * address has one pending invite per graph.
 *
 * Encrypted graphs are refused until per-graph keys land (T-371): the invite
 * email carries no key yet, so a member could never open the payload.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authed = await getAuthedSupabase();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase, user } = authed;
  const { id } = await params;

  let body: { email?: unknown; role?: unknown; graph_key?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const email = normalizeMemberEmail(body.email);
  if (!email) return NextResponse.json({ error: "Enter a valid email address" }, { status: 400 });
  const role = memberRole(body.role);
  if (!role) return NextResponse.json({ error: "Role must be viewer or editor" }, { status: 400 });
  if (user.email && email === user.email.toLowerCase()) {
    return NextResponse.json({ error: "You already own this graph" }, { status: 400 });
  }

  const { data: graph, error: graphError } = await supabase
    .from("saved_graphs")
    .select("id, name, user_id, data, deleted_at")
    .eq("id", id)
    .maybeSingle();
  if (graphError) return serverError(graphError);
  if (!graph) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (graph.user_id !== user.id) {
    return NextResponse.json({ error: "Only the owner can invite members" }, { status: 403 });
  }
  if (graph.deleted_at) {
    return NextResponse.json({ error: "Restore the graph before inviting members" }, { status: 409 });
  }
  // An encrypted graph has to be sealed under a per-graph key (v2) before it
  // can be shared (T-371). T-373 dropped the key from the invite email: the
  // owner wraps the key to each member's identity public key once they have
  // accepted, so an ADK-sealed (v1) payload could never be opened by a member.
  // A caller that still sends `graph_key` gets it in the link for compatibility.
  const graphKey =
    typeof body.graph_key === "string" && /^[A-Za-z0-9_-]{40,64}$/.test(body.graph_key)
      ? body.graph_key
      : null;
  if (isEnvelope(graph.data) && !isGraphEnvelope(graph.data)) {
    return NextResponse.json(
      {
        error: "Unlock end-to-end encryption to invite members to an encrypted graph.",
        code: "encrypted_membership_key_missing",
      },
      { status: 409 },
    );
  }

  const limits = limitsFor(await getUserPlan(supabase, user.id));
  if (!limits.inviteSharing) {
    return NextResponse.json(
      {
        error: "Sharing a graph with another account is a Pro feature. Share links stay free.",
        code: "plan_limit",
      },
      { status: 403 },
    );
  }

  const { data: existing } = await supabase
    .from("graph_invites")
    .select("token")
    .eq("saved_graph_id", id)
    .is("accepted_at", null)
    .ilike("email", email)
    .maybeSingle();

  const expiresAt = new Date(Date.now() + INVITE_TTL_DAYS * 86_400_000).toISOString();
  let token: string;
  if (existing?.token) {
    token = existing.token;
    const { error } = await supabase
      .from("graph_invites")
      .update({ role, expires_at: expiresAt })
      .eq("token", token);
    if (error) return serverError(error);
  } else {
    token = randomBytes(24).toString("base64url");
    const { error } = await supabase.from("graph_invites").insert({
      token,
      saved_graph_id: id,
      email,
      role,
      created_by: user.id,
      expires_at: expiresAt,
    });
    if (error) return serverError(error);
  }

  await sendMemberInvite(email, graph.name, role, user.email ?? "a fewer user", token, graphKey);
  return NextResponse.json({ invite: { email, role } });
}