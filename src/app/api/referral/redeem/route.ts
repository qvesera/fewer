import { NextResponse } from "next/server";
import { getAuthedClient } from "@/lib/fewer/apiAuth";
import { getServiceSupabase } from "@/lib/fewer/billing";
import { serverError } from "@/lib/fewer/apiHelpers";
import { runPlanChangeNotify } from "@/lib/fewer/planChangeNotify";
import { effectivePlan } from "@/lib/fewer/plans";
import {
  REFERRAL_REFEREE_MONTHS,
  REFERRAL_REFERRER_MONTHS,
  isValidReferralCode,
  normalizeReferralCode,
} from "@/lib/fewer/referral";

/**
 * POST /api/referral/redeem  { code }
 *
 * Runs redeem_referral (0069) with the service role — the only caller allowed to
 * write `profiles.plan`. The referee is always the session user; the body
 * carries nothing but the code. All the anti-abuse rules (one code per account,
 * no self-referral, expiry, max uses) live in the function, in one transaction.
 */
const FAILURES: Record<string, { status: number; error: string }> = {
  already_used: { status: 409, error: "This account has already used a referral code." },
  unknown_code: { status: 400, error: "That referral code does not exist." },
  expired: { status: 400, error: "That referral code has expired." },
  exhausted: { status: 400, error: "That referral code has reached its limit." },
  self_referral: { status: 400, error: "You cannot redeem your own referral code." },
};

export async function POST(request: Request) {
  const authed = await getAuthedClient();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const service = getServiceSupabase();
  if (!service) return NextResponse.json({ error: "Referrals are not configured" }, { status: 503 });

  const body = (await request.json().catch(() => null)) as { code?: unknown } | null;
  const code = normalizeReferralCode(body?.code);
  if (!isValidReferralCode(code)) {
    return NextResponse.json({ error: "Enter a valid referral code." }, { status: 400 });
  }

  // ponytail: no rate limit. Codes are 8 chars of a 32-char alphabet (2^40), so
  // guessing one is not a practical attack; add an IP throttle if farms appear.
  const { data, error } = await service.rpc("redeem_referral", {
    p_code: code,
    p_referee: authed.user.id,
    p_referee_months: REFERRAL_REFEREE_MONTHS,
    p_referrer_months: REFERRAL_REFERRER_MONTHS,
  });
  if (error) return serverError(error);

  const status = (data as string | null) ?? "unknown_code";
  if (status !== "ok") {
    const failure = FAILURES[status] ?? FAILURES.unknown_code;
    return NextResponse.json({ error: failure.error }, { status: failure.status });
  }

  // Send both receipts (referee + referrer) the redemption just queued, rather
  // than waiting for a Database Webhook or cron that may not be configured for
  // this project (T-316). The notifier's claim makes racing those safe; a mail
  // failure leaves the rows pending for the sweep and never fails the
  // redemption itself.
  try {
    await runPlanChangeNotify({ code });
  } catch (err) {
    console.warn("referral receipt email failed (left pending):", err);
  }

  // Read the grant back so the client can show "Pro until <date>" immediately
  // (the profile cache has to be invalidated separately).
  const { data: profile } = await authed.supabase
    .from("profiles")
    .select("plan, pro_until")
    .eq("user_id", authed.user.id)
    .maybeSingle();

  return NextResponse.json({
    ok: true,
    plan: effectivePlan(profile?.plan, profile?.pro_until),
    proUntil: profile?.pro_until ?? null,
    months: REFERRAL_REFEREE_MONTHS,
  });
}
