import { test, expect } from "bun:test";
import {
  PRF_AUTHENTICATOR_HINT,
  PRF_USER_VERIFICATION,
  credentialIdOf,
  describePasskeyError,
  passkeyFailureMessage,
  prfEvalSalt,
  prfFromCreate,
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
  expect(describePasskeyError({ name: "SecurityError" }).reason).toBe("origin-rejected");
  expect(describePasskeyError(new Error("boom")).reason).toBe("failed");
  expect(describePasskeyError(undefined).reason).toBe("failed");
});

test("an unexpected failure keeps the underlying error outside production", () => {
  // The generic sentence alone cost a debugging round: it could mean a browser
  // refusal, a server rejection or a missing API, so the raw reason rides along
  // in dev. NODE_ENV is "test" here, i.e. not production.
  const { message } = describePasskeyError(new TypeError("x.startAuthentication is not a function"));
  expect(message).toContain("TypeError");
  expect(message).toContain("startAuthentication");
});

test("a missing server-side credential tells the user to add the passkey again", () => {
  const message = passkeyFailureMessage("not-registered");
  expect(message).toContain("not registered");
  expect(message).toContain("add it again");
});

test("an origin rejection blames the site's settings, not the passkey", () => {
  const message = passkeyFailureMessage("origin-rejected");
  expect(message).toContain("relying-party id");
  expect(message).not.toContain("Try again");
});

test("the no-PRF message names authenticators that work and the fallback", () => {
  const message = passkeyFailureMessage("no-prf");
  expect(message).toContain(PRF_AUTHENTICATOR_HINT);
  expect(message).toContain("Apple Passwords");
  expect(message).toContain("Windows Hello");
  expect(message).toContain("passphrase");
});

test("the no-PRF message says a manager can differ per browser", () => {
  // Corbado's matrix: Bitwarden returns PRF on Linux+Firefox, nothing on
  // iOS+Safari. Naming the retry beats telling the user to change managers.
  const message = passkeyFailureMessage("no-prf");
  expect(message).toContain("Firefox");
  expect(message).toContain("desktop app");
});

// ── PRF at create() time ───────────────────────────────────────────────────

test("create-time PRF output is used when the authenticator returns it", () => {
  const bytes = new Uint8Array(32).fill(9);
  const outcome = prfFromCreate({ prf: { enabled: true, results: { first: bytes.buffer } } });
  expect(outcome.kind).toBe("sealed");
  if (outcome.kind === "sealed") expect(Array.from(outcome.secret)).toEqual(Array.from(bytes));
});

test("prf.enabled alone is never treated as proof of support", () => {
  // `enabled` means "PRF can be used when creating credentials" — it says
  // nothing about get(). Short-circuiting on false would discard credentials
  // that answer get() fine, so both variants must fall through to get().
  expect(prfFromCreate({ prf: { enabled: false } }).kind).toBe("absent");
  expect(prfFromCreate({ prf: { enabled: true } }).kind).toBe("absent");
  expect(prfFromCreate({ prf: {} }).kind).toBe("absent");
  expect(prfFromCreate(undefined).kind).toBe("absent");
});

test("user verification is pinned to required for every PRF ceremony", () => {
  // PRF output is gated on UV; "preferred" lets a manager skip its prompt and
  // return nothing. Both ceremonies share this one constant so they cannot
  // drift — create() and get() disagreeing can select a different hmac-secret
  // and derive a different key.
  expect(PRF_USER_VERIFICATION).toBe("required");
});

test("a cancelled prompt is not phrased as a failure", () => {
  const message = passkeyFailureMessage("cancelled").toLowerCase();
  expect(message).toContain("dismissed");
  expect(message).not.toContain("cannot");
});

test("a key mismatch tells the user to add the passkey again", () => {
  expect(passkeyFailureMessage("key-mismatch")).toContain("add the passkey again");
});
test("the create-time claim is kept, so 'cannot' differs from 'said nothing'", () => {
  // Bitwarden answering "cannot" and answering nothing need different advice,
  // so the flag must survive even though it never decides support on its own.
  expect(prfFromCreate({ prf: { enabled: false } })).toEqual({ kind: "absent", enabled: false });
  expect(prfFromCreate({ prf: { enabled: true } })).toEqual({ kind: "absent", enabled: true });
  expect(prfFromCreate({ prf: {} })).toEqual({ kind: "absent", enabled: undefined });
});
