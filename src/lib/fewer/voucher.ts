/**
 * Voucher helpers (T-313) — pure and client-safe: the Settings card, the redeem
 * route and scripts/vouchers.ts all share them.
 *
 * The rules live in the database (vouchers / voucher_redemptions and
 * redeem_voucher, migration 0074); this module only formats codes, mirrors the
 * grant arithmetic for display and tests, and guards the operator key.
 *
 * A voucher is the operator's counterpart to a referral code: it grants Pro for
 * a number of months the operator chose, and unlike a referral an account may
 * redeem several different vouchers over time.
 */
import { CODE_ALPHABET, extendProUntil, normalizeReferralCode } from "./referral";

/**
 * Shortest accepted voucher code. Referral codes are machine-made; vouchers are
 * operator-chosen labels ("LAUNCH2027"), so the floor is what keeps a promo
 * code from being guessable — 8 characters is the point below which a rebound
 * dictionary starts to work. scripts/vouchers.ts refuses shorter codes.
 */
export const VOUCHER_CODE_MIN_LENGTH = 8;
/** Longest accepted code: a paste-friendly URL-safe slug, not an essay. */
export const VOUCHER_CODE_MAX_LENGTH = 32;

/** Prefix of a machine-generated code, so a random `VCHR…` one is recognisable
 *  next to an operator-chosen label like `BLACKFRIDAY`. */
export const VOUCHER_CODE_PREFIX = "VCHR";
/** Random characters appended to the prefix (12 characters in total). */
const VOUCHER_CODE_RANDOM_LENGTH = 8;

/** Uppercase alphanumerics only — the same normalisation referral codes use. */
export function normalizeVoucherCode(value: unknown): string {
  return normalizeReferralCode(value);
}

/** True when the value is a complete code (length only — the DB decides validity). */
export function isValidVoucherCode(value: unknown): boolean {
  const code = normalizeVoucherCode(value);
  return code.length >= VOUCHER_CODE_MIN_LENGTH && code.length <= VOUCHER_CODE_MAX_LENGTH;
}

/**
 * Random code for an operator who does not want to invent one: `VCHR` plus 8
 * characters from the same confusable-free, modulo-bias-free alphabet referral
 * codes use. `fill` is injectable so tests are deterministic.
 */
export function generateVoucherCode(
  fill: (buf: Uint8Array) => Uint8Array = (buf) => globalThis.crypto.getRandomValues(buf),
): string {
  const bytes = fill(new Uint8Array(VOUCHER_CODE_RANDOM_LENGTH));
  let suffix = "";
  for (let i = 0; i < VOUCHER_CODE_RANDOM_LENGTH; i += 1) {
    suffix += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `${VOUCHER_CODE_PREFIX}${suffix}`;
}

/**
 * New Pro expiry after a voucher, mirroring redeem_voucher(): it is the exact
 * referral arithmetic (`greatest(now, pro_until) + months`), so a voucher month
 * stacks onto referral time instead of replacing it. Named separately so the
 * voucher side has its own test and nobody re-derives the rule.
 */
export function voucherGrant(
  now: Date,
  current: Date | string | null | undefined,
  months: number,
): Date {
  return extendProUntil(now, current, months);
}

/**
 * Why this service-role key must not be used, or null when it is safe.
 *
 * Only the operator tooling mints vouchers, and it is the key — not the code
 * path — that makes that possible. So the tooling refuses to run with a key
 * that cannot write, instead of failing later with a confusing RLS error or,
 * worse, appearing to work. Accepts both key shapes Supabase issues:
 *   - a legacy JWT whose payload carries `"role":"service_role"`,
 *   - a new-style `sb_secret_…` key,
 * and rejects the publishable/anon halves (which ship in the client bundle).
 */
export function adminKeyProblem(key: string | null | undefined): string | null {
  const value = String(key ?? "").trim();
  if (!value) return "SUPABASE_SERVICE_ROLE_KEY is not set";
  if (value.startsWith("sb_publishable_")) {
    return "SUPABASE_SERVICE_ROLE_KEY holds a publishable key — that one is public and cannot write";
  }
  if (value.startsWith("sb_secret_")) return null;

  const parts = value.split(".");
  if (parts.length !== 3) return "SUPABASE_SERVICE_ROLE_KEY is not a Supabase key";

  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
    const payload = JSON.parse(atob(padded)) as { role?: unknown };
    if (payload.role !== "service_role") {
      return `SUPABASE_SERVICE_ROLE_KEY carries role "${String(payload.role ?? "")}", not service_role`;
    }
    return null;
  } catch {
    return "SUPABASE_SERVICE_ROLE_KEY is not a readable Supabase key";
  }
}
