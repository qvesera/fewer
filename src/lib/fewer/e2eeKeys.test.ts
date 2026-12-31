import { test, expect } from "bun:test";
import {
  decodeRecoveryCode,
  encodeRecoveryCode,
  e2eeState,
  forgottenState,
  lockedState,
  openGraphData,
  openVersionData,
  passphraseProblem,
  recoveryCodeFile,
  rememberAdk,
  resetE2ee,
  sealGraphData,
  VERSION_SURFACES,
  versionRestoreError,
  type E2eeState,
} from "./e2eeKeys";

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

test("recovery file names the code and repeats the no-reset warning", () => {
  const code = "ABCD-EFGH-IJKL-MNOP";
  const { filename, text } = recoveryCodeFile(code);
  expect(filename).toBe("fewer-recovery-code.txt");
  expect(text).toContain(code);
  expect(text).toContain("cannot reset");
  expect(text).toContain("Use a recovery code");
  // The code sits on its own line so a copied file pastes back cleanly.
  expect(text.split("\n")).toContain(code);
});

test("seal/open pass payloads through when no key is loaded", async () => {
  const plaintext = { nodes: [], edges: [] };
  expect(await sealGraphData(plaintext)).toBe(plaintext); // no ADK → nothing to encrypt with
  expect(await openGraphData(plaintext)).toBe(plaintext); // legacy row → unchanged
  const envelope = { e2ee: 1, alg: "A256GCM", dv: 2, h: "h", iv: "iv", ct: "ct" };
  expect(await sealGraphData(envelope)).toBe(envelope); // already sealed → never double-wrapped
  expect(await openGraphData(envelope)).toBeNull(); // locked → caller must unlock
});

// T-326: the save flow seals for `saved_graphs`, so a version row restored from
// history must fall back to that surface instead of reporting itself encrypted.
test("version restore tries graph_versions then saved_graphs", async () => {
  expect(VERSION_SURFACES).toEqual(["graph_versions", "saved_graphs"]);
  const plaintext = { nodes: [], edges: [] };
  expect(await openVersionData(plaintext)).toBe(plaintext); // legacy row → unchanged
  const envelope = { e2ee: 1, alg: "A256GCM", dv: 2, h: "h", iv: "iv", ct: "ct" };
  // No key loaded (and the refresh probe fails offline) → still locked, not a throw.
  expect(await openVersionData(envelope)).toBeNull();
});

// Turning encryption off discards the key a still-encrypted snapshot needs, so
// pointing at the unlock screen (which no longer offers an unlock) is wrong.
test("a version that cannot open says why: locked asks to unlock, disabled names the lost key", () => {
  expect(versionRestoreError("locked")).toContain("Unlock end-to-end encryption");
  expect(versionRestoreError("disabled")).toContain("Turning encryption off discarded its key");
  expect(versionRestoreError("disabled")).not.toContain("Unlock");
});

// ── Lock / forget / reset semantics ────────────────────────────────────────
// The old lock claimed the device had forgotten the key while IndexedDB still
// held it, so a refresh silently re-unlocked. "Lock" and "forget" are different
// actions and the state has to say which one happened.

const unlockedAndRemembered: E2eeState = {
  status: "unlocked",
  userId: "u1",
  adk: null,
  remembered: true,
};

test("locking drops the session key but leaves the remembered flag truthful", () => {
  const locked = lockedState(unlockedAndRemembered);
  expect(locked.status).toBe("locked");
  expect(locked.adk).toBeNull();
  expect(locked.remembered).toBe(true);
});

test("forgetting clears the remembered key as well as the session", () => {
  const forgotten = forgottenState(unlockedAndRemembered);
  expect(forgotten.status).toBe("locked");
  expect(forgotten.remembered).toBe(false);
});

test("a lock with no account stays unknown instead of pretending to be locked", () => {
  expect(lockedState({ ...unlockedAndRemembered, userId: null }).status).toBe("unknown");
});

test("reset clears every cached fact (an account switch must not leak state)", () => {
  resetE2ee();
  expect(e2eeState()).toEqual({
    status: "unknown",
    userId: null,
    adk: null,
    remembered: false,
  });
});

test("rememberAdk reports false when the runtime has no IndexedDB", async () => {
  expect(await rememberAdk("u1", {} as CryptoKey)).toBe(false);
});
