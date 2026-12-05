import { test, expect } from "bun:test";
import {
  decodeRecoveryCode,
  e2eeState,
  resetE2ee,
  encodeRecoveryCode,
  openGraphData,
  passphraseProblem,
  recoveryCodeFile,
  sealGraphData,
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
test("resetE2ee drops status, account and key on sign-out", () => {
  // Settings used to keep showing "Locked" for an anonymous visitor: the store
  // survived sign-out. Nothing about one session may outlive it.
  resetE2ee();
  const state = e2eeState();
  expect(state.status).toBe("unknown");
  expect(state.userId).toBeNull();
  expect(state.adk).toBeNull();
  expect(state.remembered).toBe(false);
});
