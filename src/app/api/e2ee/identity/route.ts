import { NextResponse } from "next/server";
import { getAuthedClient } from "@/lib/fewer/apiAuth";
import { serverError } from "@/lib/fewer/apiHelpers";
import { isIdentityPublicKey, isWrappedIdentityPrivate } from "@/lib/fewer/e2ee";

const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const MAX_KEYS = 100;

/**
 * GET /api/e2ee/identity (T-373)
 *
 * Without a query: the caller's own identity keypair, public half plus the
 * private half wrapped under the ADK (both opaque to the server).
 * With `?users=<id>,<id>`: the published public keys of those accounts, which
 * is what an owner needs to wrap a graph key to each member.
 */
export async function GET(request: Request) {
  const authed = await getAuthedClient();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase, user } = authed;

  const users = new URL(request.url).searchParams.get("users");
  if (users !== null) {
    const ids = users.split(",").map((s) => s.trim()).filter((s) => UUID.test(s)).slice(0, MAX_KEYS);
    if (ids.length === 0) return NextResponse.json({ public_keys: {} });
    const { data, error } = await supabase
      .from("e2ee_identity_public")
      .select("user_id, public_key")
      .in("user_id", ids);
    if (error) return serverError(error);
    const keys: Record<string, string> = {};
    for (const row of data ?? []) {
      if (isIdentityPublicKey(row.public_key)) keys[row.user_id as string] = row.public_key as string;
    }
    return NextResponse.json({ public_keys: keys });
  }

  const [{ data: pub, error: pubError }, { data: priv, error: privError }] = await Promise.all([
    supabase.from("e2ee_identity_public").select("public_key").eq("user_id", user.id).maybeSingle(),
    supabase.from("e2ee_identity_private").select("wrapped_private").eq("user_id", user.id).maybeSingle(),
  ]);
  if (pubError) return serverError(pubError);
  if (privError) return serverError(privError);
  return NextResponse.json({
    user_id: user.id,
    public_key: pub?.public_key ?? null,
    wrapped_private: priv?.wrapped_private ?? null,
  });
}

/**
 * PUT /api/e2ee/identity
 *
 * Publish the caller's identity public key and its ADK-wrapped private half.
 * Both values are shape-gated here for the same reason the ADK route gates
 * `wrapped_adk`: a client may not park arbitrary JSON in either column. The
 * two writes are separate tables, so a partial failure is repaired by the next
 * PUT (both are upserts of the same values).
 */
export async function PUT(request: Request) {
  const authed = await getAuthedClient();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase, user } = authed;

  let body: { public_key?: unknown; wrapped_private?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  if (!isIdentityPublicKey(body.public_key)) {
    return NextResponse.json({ error: "Invalid identity public key" }, { status: 400 });
  }
  if (!isWrappedIdentityPrivate(body.wrapped_private)) {
    return NextResponse.json({ error: "Invalid wrapped identity key" }, { status: 400 });
  }

  const pub = await supabase.from("e2ee_identity_public").upsert(
    { user_id: user.id, public_key: body.public_key },
    { onConflict: "user_id" },
  );
  if (pub.error) return serverError(pub.error);
  const priv = await supabase.from("e2ee_identity_private").upsert(
    { user_id: user.id, wrapped_private: body.wrapped_private },
    { onConflict: "user_id" },
  );
  if (priv.error) return serverError(priv.error);
  return NextResponse.json({ ok: true });
}

/**
 * DELETE /api/e2ee/identity
 *
 * Drop the caller's identity keypair. Used when E2EE is turned off: the
 * private half was wrapped under the ADK that is going away, so it could
 * never be opened again. Graph keys wrapped to this identity stop opening,
 * which the client repairs by re-keying the graphs it owns.
 */
export async function DELETE() {
  const authed = await getAuthedClient();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase, user } = authed;

  const [pub, priv] = await Promise.all([
    supabase.from("e2ee_identity_public").delete().eq("user_id", user.id),
    supabase.from("e2ee_identity_private").delete().eq("user_id", user.id),
  ]);
  if (pub.error) return serverError(pub.error);
  if (priv.error) return serverError(priv.error);
  return NextResponse.json({ ok: true });
}
