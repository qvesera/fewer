import { test, expect } from "bun:test";
import { passkeyStatusLine } from "./passkeyStatus";

// The copy is the product surface here: it once promised that a sign-in passkey
// would unlock encryption once it was turned on, which the enrollment flow
// cannot deliver (sealing needs the key in memory during the ceremony).
test("a passkey added while encryption is unlocked can unlock", () => {
  expect(passkeyStatusLine({ status: "unlocked", unlockable: 1 })).toBe(
    "1 passkey can also unlock your encrypted graphs.",
  );
  expect(passkeyStatusLine({ status: "unlocked", unlockable: 3 })).toBe(
    "3 passkeys can also unlock your encrypted graphs.",
  );
});

test("while unlocked with none sealed, the instruction is to add one now", () => {
  expect(passkeyStatusLine({ status: "unlocked", unlockable: 0 })).toContain(
    "Add a passkey while encryption is unlocked",
  );
});

test("locked with sealed blobs points at the passkey unlock, not at adding another", () => {
  const line = passkeyStatusLine({ status: "locked", unlockable: 2 });
  expect(line).toBe("2 passkeys can unlock your encrypted graphs: pick one on the locked panel.");
  expect(line).not.toContain("Add a passkey");
});

test("locked with none sealed says sign-in only, and how to change that", () => {
  const line = passkeyStatusLine({ status: "locked", unlockable: 0 });
  expect(line).toContain("only sign you in");
  expect(line).toContain("Add a passkey while encryption is unlocked");
});

test("with encryption off, a passkey never learns the key later", () => {
  for (const status of ["disabled", "unknown"] as const) {
    const line = passkeyStatusLine({ status, unlockable: 0 });
    expect(line).toContain("only learn your encryption key if you add one while encryption is unlocked");
    expect(line).not.toContain("turn encryption on later");
  }
});
