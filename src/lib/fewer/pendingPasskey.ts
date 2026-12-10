/**
 * Passkey-onboarding intent parked across an email-confirmation / OAuth round
 * trip (T-304).
 *
 * The passkey ceremony needs a live Supabase session (the credential is
 * registered against the signed-in user), so a signup that ends in "check your
 * email" parks the intent here. usePendingPasskey picks it up on the first
 * signed-in load and shows the onboarding dialog once — mirroring
 * writePendingReferral / readPendingReferral for referral codes.
 *
 * "Not now" clears the intent forever on this device; a ceremony that fails
 * (offline, 5xx) keeps it for the next load.
 */
export const PENDING_PASSKEY_KEY = "fewer:pending-passkey";

export function readPendingPasskey(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(PENDING_PASSKEY_KEY) === "1";
  } catch {
    return false;
  }
}

export function writePendingPasskey(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PENDING_PASSKEY_KEY, "1");
  } catch {
    /* private mode / storage full — the onboarding is a nice-to-have */
  }
}

export function clearPendingPasskey(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(PENDING_PASSKEY_KEY);
  } catch {
    /* ignore */
  }
}