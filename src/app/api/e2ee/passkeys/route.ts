import { NextResponse } from "next/server";
import { getAuthedClient } from "@/lib/fewer/apiAuth";
import { serverError } from "@/lib/fewer/apiHelpers";
import { isWrappedAdk } from "@/lib/fewer/e2ee";

const CREDENTIAL_ID = /^[A-Za-z0-9_-]{16,512}$/;

/**
 * GET /api/e2ee/passkeys
 * The caller's enrolled passkey blobs: one sealed ADK per WebAuthn credential.
 */
export async function GET() {
  const authed = await getAuthedClient();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase, user } = authed;

  const { data, error } = await supabase
    .from("e2ee_passkey_keys")
    .select("credential_id, wrapped_adk, created_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: true });

  if (error) return serverError(error);
  return NextResponse.json({ passkeys: data ?? [] });
}

/**
 * POST /api/e2ee/passkeys
 * Enroll (or refresh) one credential's sealed ADK. The PRF secret and the ADK
 * never reach this route — only a blob the server cannot open.
 */
export async function POST(request: Request) {
  const authed = await getAuthedClient();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase, user } = authed;

  let body: { credential_id?: unknown; wrapped_adk?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  if (typeof body.credential_id !== "string" || !CREDENTIAL_ID.test(body.credential_id)) {
    return NextResponse.json({ error: "Invalid credential id" }, { status: 400 });
  }
  if (!isWrappedAdk(body.wrapped_adk) || body.wrapped_adk.kdf !== "HKDF-SHA256") {
    return NextResponse.json({ error: "Invalid key blob" }, { status: 400 });
  }

  const { error } = await supabase.from("e2ee_passkey_keys").upsert(
    {
      user_id: user.id,
      credential_id: body.credential_id,
      wrapped_adk: body.wrapped_adk,
    },
    { onConflict: "user_id,credential_id" },
  );

  if (error) return serverError(error);
  return NextResponse.json({ ok: true });
}

/**
 * DELETE /api/e2ee/passkeys?credential_id=<id>
 * Remove one passkey's blob. The account key and other credentials survive.
 */
export async function DELETE(request: Request) {
  const authed = await getAuthedClient();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase, user } = authed;

  const credentialId = new URL(request.url).searchParams.get("credential_id");
  if (!credentialId) {
    return NextResponse.json({ error: "Missing credential_id" }, { status: 400 });
  }

  const { error } = await supabase
    .from("e2ee_passkey_keys")
    .delete()
    .eq("user_id", user.id)
    .eq("credential_id", credentialId);

  if (error) return serverError(error);
  return NextResponse.json({ ok: true });
}