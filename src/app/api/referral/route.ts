import { NextResponse } from "next/server";
import { getAuthedClient } from "@/lib/fewer/apiAuth";
import { getServiceSupabase } from "@/lib/fewer/billing";
import { serverError } from "@/lib/fewer/apiHelpers";
import { effectivePlan } from "@/lib/fewer/plans";
import { generateReferralCode } from "@/lib/fewer/referral";

/**
 * GET  /api/referral — the signed-in account's code (null until one is minted)
 *                      plus how many people it has brought in and the Pro expiry.
 * POST /api/referral — mint the code (idempotent: an existing code is returned).
 *
 * referral_codes has no grants for `authenticated` (0069), so the row is read
 * and written with the service role. RLS is not involved: the route only ever
 * touches the caller's own code, keyed by the session user id.
 */
interface CodeRow {
  code: string;
  used_count: number;
  expires_at: string | null;
  max_uses: number | null;
}

async function ownCode(service: NonNullable<ReturnType<typeof getServiceSupabase>>, userId: string) {
  const { data, error } = await service
    .from("referral_codes")
    .select("code, used_count, expires_at, max_uses")
    .eq("owner", userId)
    .maybeSingle<CodeRow>();
  if (error) throw new Error(error.message);
  return data;
}

async function response(
  service: NonNullable<ReturnType<typeof getServiceSupabase>>,
  userId: string,
  code: CodeRow | null,
) {
  const { data: profile } = await service
    .from("profiles")
    .select("plan, pro_until")
    .eq("user_id", userId)
    .maybeSingle<{ plan: string | null; pro_until: string | null }>();

  return NextResponse.json({
    code: code?.code ?? null,
    usedCount: code?.used_count ?? 0,
    expiresAt: code?.expires_at ?? null,
    maxUses: code?.max_uses ?? null,
    plan: effectivePlan(profile?.plan as "free" | "pro" | "team" | null, profile?.pro_until),
    proUntil: profile?.pro_until ?? null,
  });
}

export async function GET() {
  const authed = await getAuthedClient();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const service = getServiceSupabase();
  if (!service) return NextResponse.json({ error: "Referrals are not configured" }, { status: 503 });

  try {
    return await response(service, authed.user.id, await ownCode(service, authed.user.id));
  } catch (err) {
    return serverError(err);
  }
}

export async function POST() {
  const authed = await getAuthedClient();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const service = getServiceSupabase();
  if (!service) return NextResponse.json({ error: "Referrals are not configured" }, { status: 503 });
  const userId = authed.user.id;

  try {
    const existing = await ownCode(service, userId);
    if (existing) return await response(service, userId, existing);

    // owner is unique, so a second concurrent POST loses the race and lands in
    // the 23505 branch — which returns the winner instead of an error.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const { error } = await service
        .from("referral_codes")
        .insert({ code: generateReferralCode(), owner: userId });
      if (!error) break;
      if (error.code !== "23505") return serverError(error);
      // Either the owner already has a code, or (astronomically unlikely) the
      // generated code collided: re-read, and retry with a fresh code if the
      // owner row still does not exist.
      const nowExisting = await ownCode(service, userId);
      if (nowExisting) return await response(service, userId, nowExisting);
    }

    return await response(service, userId, await ownCode(service, userId));
  } catch (err) {
    return serverError(err);
  }
}
