/**
 * Referral code helpers (T-280) — pure and client-safe: the settings card, the
 * signup field and the API routes all share them.
 *
 * The rules live in the database (referral_codes / referral_usages and
 * redeem_referral, migration 0069); this module only formats codes, builds the
 * invite link, and mirrors the grant arithmetic for display and tests.
 */

/** Months of Pro a referee gets for pasting a code. */
export const REFERRAL_REFEREE_MONTHS = 1;
/** Months of Pro the code owner earns per successful referral. */
export const REFERRAL_REFERRER_MONTHS = 1;

export const REFERRAL_CODE_LENGTH = 8;

/**
 * 32 characters, none of them confusable when read aloud or retyped:
 * no 0/O and no 1/I. 32 divides 256 exactly, so mapping a random byte onto this
 * alphabet is uniform — no modulo bias, no rejection loop.
 *
 * Exported so voucher codes (src/lib/fewer/voucher.ts) mint from the same
 * alphabet instead of a second copy.
 */
export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/**
 * Random 8-character code. `fill` is injectable so tests are deterministic; the
 * default uses the Web Crypto API (present in Node 18+ and every browser).
 */
export function generateReferralCode(
  fill: (buf: Uint8Array) => Uint8Array = (buf) => globalThis.crypto.getRandomValues(buf),
): string {
  const bytes = fill(new Uint8Array(REFERRAL_CODE_LENGTH));
  let code = "";
  for (let i = 0; i < REFERRAL_CODE_LENGTH; i += 1) {
    code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return code;
}

/** Uppercase alphanumerics only — what a paste from an email or chat yields. */
export function normalizeReferralCode(value: unknown): string {
  return String(value ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

/** True when the value is a complete code (length only — the DB decides validity). */
export function isValidReferralCode(value: unknown): boolean {
  return normalizeReferralCode(value).length === REFERRAL_CODE_LENGTH;
}

/** Shareable link that pre-fills the signup field: <origin>/app?ref=CODE */
export function referralInviteUrl(origin: string, code: string): string {
  const base = origin.replace(/\/+$/, "");
  return `${base}/app?ref=${normalizeReferralCode(code)}`;
}

/**
 * Add calendar months the way Postgres' `make_interval(months => n)` does:
 * the day of month is kept, clamped to the target month's last day
 * (31 Jan + 1 month → 28/29 Feb, not 2/3 Mar).
 */
export function addMonths(date: Date, months: number): Date {
  const d = new Date(date.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d;
}

/**
 * New expiry after a grant, mirroring redeem_referral():
 * `greatest(now, coalesce(pro_until, now())) + months` — an existing future
 * expiry stacks, a lapsed or missing one starts from now.
 */
export function extendProUntil(
  now: Date,
  current: Date | string | null | undefined,
  months: number,
): Date {
  const parsed = current ? (current instanceof Date ? current : new Date(current)) : null;
  const from = parsed && !Number.isNaN(parsed.getTime()) && parsed > now ? parsed : now;
  return addMonths(from, months);
}

// ── Pending code across a confirmation / OAuth round trip ───────────────────
// The code is redeemed after the account exists (the DB needs a user id), so a
// signup that ends in "check your email" or a trip through Google parks it here.
export const PENDING_REFERRAL_KEY = "fewer:pending-referral";

export function readPendingReferral(): string {
  if (typeof window === "undefined") return "";
  try {
    return normalizeReferralCode(window.localStorage.getItem(PENDING_REFERRAL_KEY));
  } catch {
    return "";
  }
}

export function writePendingReferral(code: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PENDING_REFERRAL_KEY, normalizeReferralCode(code));
  } catch {
    /* private mode / storage full — the code is a nice-to-have, not state */
  }
}

export function clearPendingReferral(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(PENDING_REFERRAL_KEY);
  } catch {
    /* ignore */
  }
}
