"use client";

/**
 * WebAuthn adapter for the passkey unlock path (T-299 design, §9 of
 * .agents/doc/2026-12-01-e2ee-design.md).
 *
 * The only secret that matters is the PRF extension output: it is computed by
 * the authenticator, is deterministic per credential, and cannot be produced
 * by the server (which holds only the public key). Everything after that is
 * the plain HKDF + AES-GCM path in e2ee.ts, which is unit-tested without a
 * browser. This file is browser I/O only.
 */
import { openAdkWithSecret, passkeyEvalSalt, sealAdkWithSecret, type WrappedAdk } from "./e2ee";

/** Constant PRF eval salt (SHA-256 of a domain string). Uniqueness comes from
 *  the credential's own secret, not from the salt; the per-credential HKDF
 *  salt is derived separately from the credential id. */
const PRF_DOMAIN = "fewer-adk-v1";

export interface EnrolledPasskey {
  credential_id: string;
  wrapped_adk: WrappedAdk;
}

/* -------------------------------------------------------------------------- */
/*  Failure diagnostics (the "my password manager can't do this" case)        */
/* -------------------------------------------------------------------------- */

/** Why a passkey ceremony did not produce a usable key. */
export type PasskeyFailure =
  | "unsupported-browser"
  | "cancelled"
  | "no-prf"
  | "already-registered"
  | "key-mismatch"
  | "failed";

export type EnrollOutcome =
  | { ok: true; passkey: EnrolledPasskey }
  | {
      ok: false;
      reason: PasskeyFailure;
      message: string;
      /** Set when the provider stored a credential we cannot use, so the UI can
       *  tell the user to remove it (and the Signal API can ask the manager). */
      strayCredentialId?: string;
    };

export type UnlockOutcome =
  | { ok: true; adk: CryptoKey }
  | { ok: false; reason: PasskeyFailure; message: string };

/** Which authenticators actually return a PRF output, named so the user knows
 *  what to try instead — without being told to switch password managers. */
export const PRF_AUTHENTICATOR_HINT =
  "Apple Passwords, Google Password Manager, Windows Hello and security keys with hmac-secret work; some password managers store the passkey but cannot return a PRF key.";

/** User-facing copy per failure, so the UI never shows one vague sentence. */
export function passkeyFailureMessage(reason: PasskeyFailure): string {
  switch (reason) {
    case "unsupported-browser":
      return "This browser does not support passkeys.";
    case "cancelled":
      return "The passkey prompt was dismissed or timed out. Try again when you are ready.";
    case "no-prf":
      return `This authenticator cannot derive an encryption key (no WebAuthn PRF support). ${PRF_AUTHENTICATOR_HINT} The passphrase and recovery code still work.`;
    case "already-registered":
      return "This authenticator is already registered for this account.";
    case "key-mismatch":
      return "That passkey unlocked but does not hold this account's encryption key. Use the passphrase or recovery code, then add the passkey again.";
    default:
      return "The passkey could not be used. Try again, or use the passphrase.";
  }
}

/** Map a WebAuthn/DOM error to a reason + message. */
export function describePasskeyError(err: unknown): { reason: PasskeyFailure; message: string } {
  const name = (err as { name?: string } | null)?.name ?? "";
  const reason: PasskeyFailure =
    name === "NotAllowedError" || name === "AbortError"
      ? "cancelled"
      : name === "InvalidStateError"
        ? "already-registered"
        : name === "NotSupportedError"
          ? "no-prf"
          : "failed";
  return { reason, message: passkeyFailureMessage(reason) };
}

/**
 * Ask the credential manager to drop a credential this app cannot use.
 *
 * WebAuthn has no "can you do PRF?" query before `create()`, so by the time we
 * know the provider ignored the extension, the passkey already exists in the
 * vault. The Signal API (Chrome 132+, Safari 18.4+) is the sanctioned way to
 * tell the manager we will never ask for it. Best effort everywhere else.
 */
export async function signalUnusableCredential(credentialId: string): Promise<void> {
  if (typeof window === "undefined") return;
  const api = (
    window.PublicKeyCredential as unknown as {
      signalUnknownCredential?: (o: { rpId: string; credentialId: string }) => Promise<void>;
    }
  )?.signalUnknownCredential;
  if (typeof api !== "function") return;
  try {
    await api({ rpId: window.location.hostname, credentialId });
  } catch {
    /* older browsers: nothing to tell */
  }
}

/** b64url of raw bytes — credential ids travel as strings in JSON. */
export function credentialIdOf(rawId: ArrayBuffer | Uint8Array): string {
  const bytes = rawId instanceof Uint8Array ? rawId : new Uint8Array(rawId);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** PRF eval salt handed to the authenticator (constant per app). */
export async function prfEvalSalt(): Promise<Uint8Array<ArrayBuffer>> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(PRF_DOMAIN));
  const out = new Uint8Array(digest.byteLength);
  out.set(new Uint8Array(digest));
  return out;
}

/** Pull the 32-byte PRF output out of client extension results, or null. */
export function prfSecretOf(results: unknown): Uint8Array<ArrayBuffer> | null {
  const first = (results as { prf?: { results?: { first?: ArrayBuffer } } })?.prf?.results?.first;
  if (!first) return null;
  const out = new Uint8Array(first.byteLength ?? 0);
  if (out.length === 0) return null;
  out.set(new Uint8Array(first));
  return out;
}

/** True when this browser can do WebAuthn at all. PRF presence is only
 *  knowable at use time, so enroll/unlock must still handle a null result. */
export function passkeysAvailable(): boolean {
  return typeof window !== "undefined" && typeof window.PublicKeyCredential !== "undefined";
}

function challenge(): Uint8Array<ArrayBuffer> {
  return crypto.getRandomValues(new Uint8Array(32));
}

/** Evaluate PRF for one credential; null when the authenticator has no PRF. */
async function prfFor(credentialId: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const rawId = Uint8Array.from(
    atob(credentialId.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(credentialId.length / 4) * 4, "=")),
    (c) => c.charCodeAt(0),
  );
  const options = {
    challenge: challenge(),
    allowCredentials: [{ type: "public-key", id: rawId }],
    userVerification: "preferred",
    extensions: { prf: { eval: { first: await prfEvalSalt() } } },
  };
  const assertion = (await navigator.credentials.get({
    publicKey: options as unknown as PublicKeyCredentialRequestOptions,
  })) as PublicKeyCredential | null;
  if (!assertion) return null;
  return prfSecretOf(assertion.getClientExtensionResults());
}

/**
 * Enroll a new passkey and return its sealed ADK blob. Requires an unlocked
 * ADK.
 *
 * The outcome carries *why* it failed: a provider that stores the passkey but
 * ignores the PRF extension is the common case (Bitwarden on some platforms),
 * and it must not read the same as "you cancelled the prompt". When that
 * happens the just-created credential is signalled to the manager as unusable
 * so it does not linger in the vault.
 */
export async function enrollPasskey(
  adk: CryptoKey,
  userId: string,
  accountLabel: string,
): Promise<EnrollOutcome> {
  if (!passkeysAvailable()) {
    return {
      ok: false,
      reason: "unsupported-browser",
      message: passkeyFailureMessage("unsupported-browser"),
    };
  }

  const prfSalt = await prfEvalSalt();
  let created: PublicKeyCredential | null = null;
  try {
    created = (await navigator.credentials.create({
      publicKey: {
        challenge: challenge(),
        rp: { id: window.location.hostname, name: "fewer" },
        user: {
          id: new TextEncoder().encode(userId),
          name: accountLabel,
          displayName: accountLabel,
        },
        pubKeyCredParams: [
          { type: "public-key", alg: -7 }, // ES256
          { type: "public-key", alg: -257 }, // RS256
        ],
        authenticatorSelection: { residentKey: "preferred", userVerification: "preferred" },
        timeout: 60_000,
        attestation: "none",
        extensions: { prf: { eval: { first: prfSalt } } },
      } as unknown as PublicKeyCredentialCreationOptions,
    })) as PublicKeyCredential | null;
  } catch (err) {
    const { reason, message } = describePasskeyError(err);
    return { ok: false, reason, message };
  }

  if (!created) {
    return { ok: false, reason: "cancelled", message: passkeyFailureMessage("cancelled") };
  }

  const credentialId = credentialIdOf(created.rawId);
  // Create-time PRF results are not universal → always evaluate via get().
  const secret = await prfFor(credentialId);
  if (!secret) {
    await signalUnusableCredential(credentialId);
    return {
      ok: false,
      reason: "no-prf",
      message: passkeyFailureMessage("no-prf"),
      strayCredentialId: credentialId,
    };
  }

  const wrapped = await sealAdkWithSecret(adk, secret, await passkeyEvalSalt(credentialId), userId);
  return { ok: true, passkey: { credential_id: credentialId, wrapped_adk: wrapped } };
}

/**
 * Try each enrolled passkey until one opens the ADK.
 *
 * The failure reason distinguishes the cases the user can act on: dismissed
 * (`cancelled`), an authenticator with no PRF (`no-prf`), or a passkey that
 * unlocks but does not hold this account's key (`key-mismatch` — the account
 * key was re-created, so the stale blob should be removed and re-added).
 */
export async function unlockWithPasskey(
  passkeys: EnrolledPasskey[],
  userId: string,
): Promise<UnlockOutcome> {
  if (!passkeysAvailable()) {
    return {
      ok: false,
      reason: "unsupported-browser",
      message: passkeyFailureMessage("unsupported-browser"),
    };
  }

  let sawPrf = false;
  let cancelled = false;
  for (const passkey of passkeys) {
    try {
      const secret = await prfFor(passkey.credential_id);
      if (!secret) continue;
      sawPrf = true;
      const adk = await openAdkWithSecret(secret, passkey.wrapped_adk, userId);
      if (adk) return { ok: true, adk };
    } catch (err) {
      if (describePasskeyError(err).reason === "cancelled") cancelled = true;
    }
  }

  const reason: PasskeyFailure = sawPrf ? "key-mismatch" : cancelled ? "cancelled" : "no-prf";
  return { ok: false, reason, message: passkeyFailureMessage(reason) };
}