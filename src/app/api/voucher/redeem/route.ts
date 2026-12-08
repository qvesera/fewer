import { NextResponse } from "next/server";
import { getAuthedClient } from "@/lib/fewer/apiAuth";
import { getServiceSupabase } from "@/lib/fewer/billing";
import { serverError } from "@/lib/fewer/apiHelpers";
import { runPlanChangeNotify } from "@/lib/fewer/planChangeNotify";
import { effectivePlan, type Plan } from "@/lib/fewer/plans";
import { isValidVoucherCode, normalizeVoucherCode } from "@/lib/fewer/voucher";

/**
 * POST /api/voucher/redeem  { code }
 *
 * Runs redeem_voucher (0075) with the service role — the only caller allowed to
 * write `profiles.plan`. The redeemer is always the session user; the body
 * carries nothing but the code, so this route can only ever grant Pro to the
 * caller. Every anti-abuse rule (one redemption per code per account, expiry,
 * max uses) lives in the function, in one transaction.
 *
 * There is deliberately no companion route that creates vouchers: minting needs
 * the service-role key (scripts/vouchers.ts), so publishing this code grants
 * nobody the ability to make one.
 */
const FAILURES: Record<string, { status: number; error: string }> = {
  already_used: { status: 409, error: "You have already redeemed this voucher." },
  unknown_code: { status: 400, error: "That voucher code does not exist." },
  expired: { status: 400, error: "That voucher code has expired." },
  exhausted: { status: 400, error: "That voucher code has been fully redeemed." },
};

export async function POST(request: Request) {
  const authed = await getAuthedClient();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const service = getServiceSupabase();
  if (!service) return NextResponse.json({ error: "Vouchers are not configured" }, { status: 503 });

  const body = (await request.json().catch(() => null)) as { code?: unknown } | null;
  const code = normalizeVoucherCode(body?.code);
  if (!isValidVoucherCode(code)) {
    return NextResponse.json({ error: "Enter a valid voucher code." }, { status: 400 });
  }

  // ponytail: no rate limit. Codes are at least 8 characters and the default is
  // 12 random ones, and voucher_redemptions is unique per (code, user) — a guess
  // succeeds at most once per account, and max_uses/expires_at cap the blast
  // radius of a leaky promotion. Add an IP throttle if a farm ever shows up.
  const { data, error } = await service.rpc("redeem_voucher", {
    p_code: code,
    p_user: authed.user.id,
  });
  if (error) return serverError(error);

  const status = (data as string | null) ?? "unknown_code";
  if (status !== "ok") {
    const failure = FAILURES[status] ?? FAILURES.unknown_code;
    return NextResponse.json({ error: failure.error }, { status: failure.status });
  }

  // Send the receipt the redemption just queued (T-316). Delivery must not
  // depend on a Database Webhook or cron being configured for this project —
  // that is exactly how a real redemption ended up with an unsent row. The
  // claim inside the notifier makes racing those paths safe: one wins, the
  // other finds nothing to do. A mail failure never fails the redemption; the
  // row stays pending for the sweep.
  try {
    await runPlanChangeNotify({ code });
  } catch (err) {
    console.warn("voucher receipt email failed (left pending):", err);
  }

  // Read the grant back so the client can show "Pro until <date>" immediately
  // (the profile cache has to be invalidated separately).
  const { data: profile } = await authed.supabase
    .from("profiles")
    .select("plan, pro_until")
    .eq("user_id", authed.user.id)
    .maybeSingle();

  const { data: redemption } = await service
    .from("voucher_redemptions")
    .select("months")
    .eq("code", code)
    .eq("user_id", authed.user.id)
    .maybeSingle<{ months: number }>();

  return NextResponse.json({
    ok: true,
    plan: effectivePlan(profile?.plan as Plan | null, profile?.pro_until),
    proUntil: profile?.pro_until ?? null,
    months: redemption?.months ?? 0,
  });
}
