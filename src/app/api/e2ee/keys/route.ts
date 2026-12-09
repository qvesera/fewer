import { NextResponse } from "next/server";
import { getAuthedClient } from "@/lib/fewer/apiAuth";
import { serverError } from "@/lib/fewer/apiHelpers";
import { isEnvelope, isWrappedAdk } from "@/lib/fewer/e2ee";
import { purgeE2eeKeys } from "@/lib/fewer/e2eeServer";

/**
 * GET /api/e2ee/keys
 * Returns the caller's wrapped-ADK blob (or null) plus a check envelope. Both
 * are opaque: the server can store and serve them but cannot unwrap either.
 */
export async function GET() {
  const authed = await getAuthedClient();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase, user } = authed;

  const { data, error } = await supabase
    .from("e2ee_keys")
    .select("wrapped_adk, adk_check")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) return serverError(error);
  return NextResponse.json({
    userId: user.id,
    wrapped_adk: data?.wrapped_adk ?? null,
    adk_check: data?.adk_check ?? null,
  });
}

/**
 * PUT /api/e2ee/keys
 * Store (or replace) the caller's wrapped ADK. The value is shape-checked —
 * RLS gates the row, this gates what may sit in the column.
 */
export async function PUT(request: Request) {
  const authed = await getAuthedClient();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase, user } = authed;

  let body: { wrapped_adk?: unknown; adk_check?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  if (!isWrappedAdk(body.wrapped_adk)) {
    return NextResponse.json({ error: "Invalid key blob" }, { status: 400 });
  }
  if (body.adk_check != null && !isEnvelope(body.adk_check)) {
    return NextResponse.json({ error: "Invalid check envelope" }, { status: 400 });
  }

  const { error } = await supabase.from("e2ee_keys").upsert(
    {
      user_id: user.id,
      wrapped_adk: body.wrapped_adk,
      adk_check: body.adk_check ?? null,
    },
    { onConflict: "user_id" },
  );

  if (error) return serverError(error);
  return NextResponse.json({ ok: true });
}

/**
 * DELETE /api/e2ee/keys
 * Turn E2EE off for this account: drop the wrapped key and every passkey blob
 * (each passkey is a second way into the same key). Graph rows are left alone —
 * the client decrypts them before calling this.
 */
export async function DELETE() {
  const authed = await getAuthedClient();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase, user } = authed;

  const { error } = await purgeE2eeKeys(supabase, user.id);
  if (error) return serverError({ message: error });
  return NextResponse.json({ ok: true });
}