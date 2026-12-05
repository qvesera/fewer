import { test, expect } from "bun:test";
import {
  PRF_AUTHENTICATOR_HINT,
  credentialIdOf,
  describePasskeyError,
  passkeyFailureMessage,
  prfEvalSalt,
  prfSecretOf,
} from "./e2eePasskey";

test("credential id encodes raw bytes as unpadded base64url", () => {
  const raw = new Uint8Array([251, 255, 254, 1, 2, 3]);
  const id = credentialIdOf(raw);
  expect(id).toMatch(/^[A-Za-z0-9_-]+$/);
  expect(id).not.toContain("=");
  // 6 bytes → 8 base64 chars.
  expect(id.length).toBe(8);
});

test("prf eval salt is stable and 32 bytes", async () => {
  const a = await prfEvalSalt();
  const b = await prfEvalSalt();
  expect(a.length).toBe(32);
  expect(Array.from(a)).toEqual(Array.from(b));
});

test("prf secret reads results.first", () => {
  const bytes = new Uint8Array(32).fill(7);
  const secret = prfSecretOf({ prf: { results: { first: bytes.buffer } } });
  expect(secret).not.toBeNull();
  expect(Array.from(secret!)).toEqual(Array.from(bytes));
});

test("prf secret is null when the authenticator returns nothing", () => {
  expect(prfSecretOf({ prf: {} })).toBeNull();
  expect(prfSecretOf({})).toBeNull();
  expect(prfSecretOf(undefined)).toBeNull();
});

// ── Failure diagnostics (the Bitwarden case) ───────────────────────────────

test("describePasskeyError maps DOM errors to actionable reasons", () => {
  expect(describePasskeyError({ name: "NotAllowedError" }).reason).toBe("cancelled");
  expect(describePasskeyError({ name: "AbortError" }).reason).toBe("cancelled");
  expect(describePasskeyError({ name: "InvalidStateError" }).reason).toBe("already-registered");
  expect(describePasskeyError({ name: "NotSupportedError" }).reason).toBe("no-prf");
  expect(describePasskeyError(new Error("boom")).reason).toBe("failed");
  expect(describePasskeyError(undefined).reason).toBe("failed");
});

test("the no-PRF message names authenticators that work and the fallback", () => {
  const message = passkeyFailureMessage("no-prf");
  expect(message).toContain(PRF_AUTHENTICATOR_HINT);
  expect(message).toContain("Apple Passwords");
  expect(message).toContain("Windows Hello");
  expect(message).toContain("passphrase");
});

test("a cancelled prompt is not phrased as a failure", () => {
  const message = passkeyFailureMessage("cancelled").toLowerCase();
  expect(message).toContain("dismissed");
  expect(message).not.toContain("cannot");
});

test("a key mismatch tells the user to add the passkey again", () => {
  expect(passkeyFailureMessage("key-mismatch")).toContain("add the passkey again");
});