// Server-side plan entitlements. The plan lives on profiles.plan (service-role
// only: see migrations 0022/0023) and every metered API route checks it here.
// Client-side checks would be cosmetic: the API routes are the enforcement.
// Plans are assigned by the operator directly in the database (profiles.plan);
// self-serve Stripe checkout exists but sits behind the BILLING_ENABLED flag.
// "guest" is not a stored plan: it means signed out. Guests keep everything
// local: local import, all exports (watermarked), hash sharing under 2,000
// characters. Their limits live client-side; the server never had a session
// to check anyway.
//
// Exports carry the fewer watermark below Pro, and watch digests are Pro
// only (T-256): both are enforced here, on the server, not by the UI.
import type { SupabaseClient } from "@supabase/supabase-js";

export type Plan = "free" | "pro" | "team";

export interface PlanLimits {
  /** Max saved graphs (Infinity = unlimited). */
  savedGraphs: number;
  /** Max watched indexes (Infinity = unlimited). */
  watchedIndexes: number;
  /** Version-history retention window in days (0 = no history). */
  historyDays: number;
  /** Max cloud-saved custom themes (Infinity = unlimited). */
  savedThemes: number;
  /** DB-backed short share links for large payloads (Pro+). */
  largeShareLinks: boolean;
  /** Cloud storage connectors (OAuth account linking). */
  cloudConnections: boolean;
  /** Invite-only share links (public links stay free). */
  inviteSharing: boolean;
}

/** Signed-out guests. Enforced client-side + by auth (no session → no server features). */
export const GUEST_LIMITS: PlanLimits = {
  savedGraphs: 0,
  watchedIndexes: 0,
  historyDays: 0,
  savedThemes: 0,
  largeShareLinks: false,
  cloudConnections: false,
  inviteSharing: false,
};

export const FREE_LIMITS: PlanLimits = {
  savedGraphs: 3,
  // Watch digests are a Pro feature (T-256): a cap of zero stops every new
  // watch, and the nightly job skips non-Pro rows before crawling, so the
  // gate holds for watches that already exist.
  watchedIndexes: 0,
  historyDays: 30,
  // Saved themes are metered, not gated: free keeps a small library (3, the
  // same cap as saved graphs) and updates to an existing theme are never
  // blocked. Pro is unlimited.
  savedThemes: 3,
  largeShareLinks: false,
  cloudConnections: false,
  inviteSharing: false,
};

export const PRO_LIMITS: PlanLimits = {
  savedGraphs: Infinity,
  // ponytail: 10 not Infinity: watch crawls have per-index marginal cost
  // (GH Actions minutes + digest email). Team raises this later.
  watchedIndexes: 10,
  historyDays: 365,
  savedThemes: Infinity,
  largeShareLinks: true,
  cloudConnections: true,
  inviteSharing: true,
};

// Team shares pro limits for now; org workspaces, shared theme libraries and
// admin controls are planned.
export const TEAM_LIMITS: PlanLimits = PRO_LIMITS;

export function limitsFor(plan: Plan | null | undefined): PlanLimits {
  // Fail-safe: anything unrecognized → free (the enum makes this unreachable
  // from the DB, but keeps the default restrictive).
  if (plan === "pro") return PRO_LIMITS;
  if (plan === "team") return TEAM_LIMITS;
  return FREE_LIMITS;
}

/**
 * Fold the stored plan and its optional expiry into the plan in force now.
 *
 * `pro_until` is the referral grant's expiry (migration 0069); NULL means "no
 * expiry", which is what every Stripe subscription and every operator-granted
 * plan carries, so those rows are unchanged. A lapsed timestamp reads as free
 * without anyone rewriting the row, which is why expiry needs no cron.
 */
export function effectivePlan(
  plan: Plan | null | undefined,
  proUntil: string | Date | null | undefined,
  now: Date = new Date(),
): Plan {
  if (plan === "team") return "team";
  if (plan !== "pro") return "free";
  if (!proUntil) return "pro";
  const until = proUntil instanceof Date ? proUntil : new Date(proUntil);
  // An unparsable timestamp must not grant pro forever: fail closed.
  if (Number.isNaN(until.getTime())) return "free";
  return until > now ? "pro" : "free";
}

/** Read the user's plan (expiry folded in). Missing row / read error → free. */
export async function getUserPlan(supabase: SupabaseClient, userId: string): Promise<Plan> {
  const { data } = await supabase
    .from("profiles")
    .select("plan, pro_until")
    .eq("user_id", userId)
    .maybeSingle();
  return effectivePlan(data?.plan, data?.pro_until);
}

/**
 * Count rows the user owns. Returns -1 on error.
 * (ponytail: fail-open: a counting outage shouldn't brick saves; RLS still
 * scopes every row, so the worst case is an extra row past the cap.)
 */
export async function countOwned(
  supabase: SupabaseClient,
  table: "saved_graphs" | "saved_themes" | "watched_indexes",
  userId: string,
): Promise<number> {
  const owned = supabase
    .from(table)
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId);
  // Trashed saved graphs do not hold a plan slot (T-283): the trash is a
  // recovery window, not storage the cap should count against.
  const { count, error } = await (table === "saved_graphs" ? owned.is("deleted_at", null) : owned);
  if (error || count === null) return -1;
  return count;
}

/** True when a successful count has reached the plan's cap (-1 = error → allow). */
export function overLimit(count: number, limit: number): boolean {
  return count >= 0 && count >= limit;
}

/**
 * "2 of 3"-style label for the Account-status meters. `count === -1` (counting
 * failed) renders a dash; an unlimited cap renders "Unlimited".
 */
export function formatUsage(count: number, cap: number): string {
  if (count === -1) return "-";
  if (cap === Infinity) return "Unlimited";
  return `${count} of ${cap}`;
}
