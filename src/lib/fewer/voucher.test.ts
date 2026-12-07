import { describe, expect, test } from "bun:test";
import {
  VOUCHER_CODE_MAX_LENGTH,
  VOUCHER_CODE_MIN_LENGTH,
  VOUCHER_CODE_PREFIX,
  adminKeyProblem,
  generateVoucherCode,
  isValidVoucherCode,
  normalizeVoucherCode,
  voucherGrant,
} from "./voucher";

/** A JWT shaped like Supabase's, with `payload` as its middle segment. */
function jwt(payload: Record<string, unknown>): string {
  const b64 = btoa(JSON.stringify(payload))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  return `eyJhbGciOiJIUzI1NiJ9.${b64}.c2lnbmF0dXJl`;
}

describe("voucher codes", () => {
  test("normalisation accepts what a paste from an email yields", () => {
    expect(normalizeVoucherCode(" launch-2027 ")).toBe("LAUNCH2027");
    expect(normalizeVoucherCode("vchr abcd 2345")).toBe("VCHRABCD2345");
    expect(normalizeVoucherCode(null)).toBe("");
    expect(normalizeVoucherCode(undefined)).toBe("");
  });

  test("length gate: too short is rejected, the bounds themselves pass", () => {
    expect(isValidVoucherCode("LAUNCH2")).toBe(false); // 7
    expect(isValidVoucherCode("LAUNCH20")).toBe(true); // 8
    expect(isValidVoucherCode(" launch-2027 ")).toBe(true); // normalises to 10
    expect(isValidVoucherCode("A".repeat(VOUCHER_CODE_MAX_LENGTH))).toBe(true);
    expect(isValidVoucherCode("A".repeat(VOUCHER_CODE_MAX_LENGTH + 1))).toBe(false);
    expect(isValidVoucherCode("PROMO")).toBe(false);
    expect(isValidVoucherCode("")).toBe(false);
  });

  test("a generated code is prefixed, long enough, and free of confusables", () => {
    for (let i = 0; i < 100; i += 1) {
      const code = generateVoucherCode();
      expect(code.startsWith(VOUCHER_CODE_PREFIX)).toBe(true);
      expect(code).toHaveLength(VOUCHER_CODE_PREFIX.length + 8);
      expect(code).toMatch(/^[A-Z2-9]+$/);
      expect(code).not.toMatch(/[01OI]/);
      expect(isValidVoucherCode(code)).toBe(true);
    }
  });

  test("generation is deterministic with an injected random source", () => {
    // Bytes 0..7 index straight into the alphabet, so the code is readable.
    expect(generateVoucherCode((buf) => buf.map((_, i) => i))).toBe("VCHRABCDEFGH");
  });

  test("the minimum is above the length where codes become guessable", () => {
    expect(VOUCHER_CODE_MIN_LENGTH).toBeGreaterThanOrEqual(8);
  });
});

describe("voucher grant (mirrors redeem_voucher)", () => {
  const now = new Date("2026-12-08T10:00:00Z");

  test("a first voucher starts from now", () => {
    expect(voucherGrant(now, null, 3).toISOString()).toBe("2027-03-08T10:00:00.000Z");
  });

  test("a live grant stacks, so vouchers and referral months add up", () => {
    expect(voucherGrant(now, "2027-01-15T00:00:00Z", 1).toISOString()).toBe(
      "2027-02-15T00:00:00.000Z",
    );
  });

  test("a lapsed grant restarts from now instead of extending the past", () => {
    expect(voucherGrant(now, "2026-01-01T00:00:00Z", 1).toISOString()).toBe(
      "2027-01-08T10:00:00.000Z",
    );
  });

  test("a year-long voucher clamps the day of month like make_interval", () => {
    const leap = new Date("2028-02-29T12:00:00Z");
    expect(voucherGrant(leap, null, 12).toISOString()).toBe("2029-02-28T12:00:00.000Z");
  });
});

describe("operator key guard", () => {
  test("a missing key is refused with a readable reason", () => {
    expect(adminKeyProblem(undefined)).toContain("not set");
    expect(adminKeyProblem("")).toContain("not set");
  });

  test("the service-role JWT passes and an anon JWT does not", () => {
    expect(adminKeyProblem(jwt({ role: "service_role" }))).toBeNull();
    expect(adminKeyProblem(jwt({ role: "anon" }))).toContain("anon");
  });

  test("new-style keys: sb_secret_ passes, sb_publishable_ is refused", () => {
    expect(adminKeyProblem("sb_secret_abc123")).toBeNull();
    expect(adminKeyProblem("sb_publishable_abc123")).toContain("publishable");
  });

  test("something that is not a key at all is refused, not trusted", () => {
    expect(adminKeyProblem("not-a-key")).toContain("not a Supabase key");
    expect(adminKeyProblem("header.%%%.sig")).toContain("not a readable");
  });
});
