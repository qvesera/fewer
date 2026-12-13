// The one line under the passkey list in Settings → Account, kept pure so the
// four states can be tested without a browser: the copy got this wrong once
// ("If you turn encryption on later, they can unlock it too"), which is false.
//
// Sealing is opportunistic at enrollment: the account key is wrapped with the
// passkey's PRF secret only when the key is in memory during the same ceremony.
// A passkey added while encryption is off or locked is a sign-in credential for
// good, and it cannot learn the key later.
import type { E2eeStatus } from "./e2eeKeys";

export interface PasskeyStatusInput {
  status: E2eeStatus;
  /** Stored blobs that can unwrap the account key (one per unlocking passkey). */
  unlockable: number;
}

function count(n: number): string {
  return n === 1 ? "1 passkey" : `${n} passkeys`;
}

export function passkeyStatusLine({ status, unlockable }: PasskeyStatusInput): string {
  if (status === "unlocked") {
    return unlockable > 0
      ? `${count(unlockable)} can also unlock your encrypted graphs.`
      : "Add a passkey while encryption is unlocked to let it skip the passphrase.";
  }
  if (status === "locked") {
    return unlockable > 0
      ? `${count(unlockable)} can unlock your encrypted graphs: pick one on the locked panel.`
      : "These passkeys only sign you in. Add a passkey while encryption is unlocked to let it unlock too.";
  }
  return "Passkeys sign you in. They only learn your encryption key if you add one while encryption is unlocked.";
}
