import { describe, expect, test } from "bun:test";
import {
  REFERRAL_CODE_LENGTH,
  addMonths,
  clearPendingReferral,
  extendProUntil,
  generateReferralCode,
  isValidReferralCode,
  normalizeReferralCode,
  readPendingReferral,
  referralInviteUrl,
  writePendingReferral,
} from "./referral";

describe("referral codes", () => {
  test("generated codes are the fixed length and avoid confusable characters", () => {
    for (let i = 0; i < 200; i += 1) {
      const code = generateReferralCode();
      expect(code).toHaveLength(REFERRAL_CODE_LENGTH);
      expect(code).toMatch(/^[A-Z2-9]+$/);
      // 0/O and 1/I are the two pairs people mistype.
      expect(code).not.toMatch(/[01OI]/);
    }
  });

  test("deterministic with an injected random source", () => {
    // Bytes 0..7 index straight into the alphabet, so the code is readable.
    const code = generateReferralCode((buf) => buf.map((_, i) => i));
    expect(code).toBe("ABCDEFGH");
  });

  test("normalisation accepts pasted, spaced, lowercase input", () => {
    expect(normalizeReferralCode(" ab-cd 2345 ")).toBe("ABCD2345");
    expect(normalizeReferralCode(null)).toBe("");
    expect(normalizeReferralCode(undefined)).toBe("");
  });

  test("validity is length-based; the database decides whether a code exists", () => {
    expect(isValidReferralCode("ABCD2345")).toBe(true);
    expect(isValidReferralCode("abcd-2345")).toBe(true);
    expect(isValidReferralCode("ABCD234")).toBe(false);
    expect(isValidReferralCode("")).toBe(false);
  });

  test("invite URL normalises the origin's trailing slash and the code's case", () => {
    expect(referralInviteUrl("https://app.fewer.directory/", "abcd2345")).toBe(
      "https://app.fewer.directory/app?ref=ABCD2345",
    );
    expect(referralInviteUrl("http://localhost:3000", "ABCD2345")).toBe(
      "http://localhost:3000/app?ref=ABCD2345",
    );
  });
});

describe("grant arithmetic (mirrors redeem_referral)", () => {
  test("addMonths clamps to the target month's last day, like make_interval", () => {
    expect(addMonths(new Date("2026-01-31T00:00:00Z"), 1).toISOString()).toBe(
      "2026-02-28T00:00:00.000Z",
    );
    // Leap year: February gets its 29th day.
    expect(addMonths(new Date("2024-01-31T00:00:00Z"), 1).toISOString()).toBe(
      "2024-02-29T00:00:00.000Z",
    );
    expect(addMonths(new Date("2026-03-15T10:30:00Z"), 1).toISOString()).toBe(
      "2026-04-15T10:30:00.000Z",
    );
    expect(addMonths(new Date("2026-11-30T00:00:00Z"), 1).toISOString()).toBe(
      "2026-12-30T00:00:00.000Z",
    );
  });

  test("a first grant starts from now", () => {
    const now = new Date("2026-11-30T12:00:00Z");
    expect(extendProUntil(now, null, 1).toISOString()).toBe("2026-12-30T12:00:00.000Z");
  });

  test("a live grant stacks; a lapsed one restarts from now", () => {
    const now = new Date("2026-11-30T12:00:00Z");
    expect(extendProUntil(now, "2027-01-15T00:00:00Z", 1).toISOString()).toBe(
      "2027-02-15T00:00:00.000Z",
    );
    expect(extendProUntil(now, "2026-01-01T00:00:00Z", 1).toISOString()).toBe(
      "2026-12-30T12:00:00.000Z",
    );
    // Garbage in must not extend anything: falls back to now.
    expect(extendProUntil(now, "not-a-date", 1).toISOString()).toBe("2026-12-30T12:00:00.000Z");
  });
});

describe("pending code storage (no window in this runtime)", () => {
  test("reads empty and writes without throwing when there is no window", () => {
    expect(readPendingReferral()).toBe("");
    expect(() => writePendingReferral("abcd2345")).not.toThrow();
    expect(() => clearPendingReferral()).not.toThrow();
  });
});
