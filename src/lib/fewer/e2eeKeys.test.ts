import { test, expect } from "bun:test";
import { decodeRecoveryCode, encodeRecoveryCode, passphraseProblem } from "./e2eeKeys";

test("recovery code round trips 32 random bytes", () => {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const code = encodeRecoveryCode(raw);
  // 32 bytes → 52 base32 chars → 13 groups of four.
  expect(code).toMatch(/^([A-Z2-7]{4}-){12}[A-Z2-7]{4}$/);
  const back = decodeRecoveryCode(code);
  expect(back).not.toBeNull();
  expect(Array.from(back!)).toEqual(Array.from(raw));
});

test("recovery code tolerates lowercase, spaces and stray separators", () => {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const code = encodeRecoveryCode(raw);
  const messy = code.toLowerCase().replace(/-/g, " ");
  expect(Array.from(decodeRecoveryCode(messy)!)).toEqual(Array.from(raw));
});

test("recovery code rejects wrong length and non-base32 characters", () => {
  expect(decodeRecoveryCode("")).toBeNull();
  expect(decodeRecoveryCode("AAAA-BBBB")).toBeNull();
  expect(decodeRecoveryCode("1".repeat(52))).toBeNull(); // 0,1,8,9 are not base32
  expect(decodeRecoveryCode("8".repeat(52))).toBeNull();
});

test("passphrase rules: length, confirmation, repetition", () => {
  expect(passphraseProblem("short", "short")).toContain("at least");
  expect(passphraseProblem("correct horse battery", "different horse battery")).toContain("match");
  expect(passphraseProblem("aaaaaaaaaaaaaaaa", "aaaaaaaaaaaaaaaa")).toContain("repetitive");
  expect(passphraseProblem("correct horse battery", "correct horse battery")).toBeNull();
});