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
 * ADK. Returns null when the platform has no PRF-capable authenticator — the
 * caller keeps the passphrase as the only unlock path.
 */
export async function enrollPasskey(
  adk: CryptoKey,
  userId: string,
  accountLabel: string,
): Promise<EnrolledPasskey | null> {
  if (!passkeysAvailable()) return null;
  const prfSalt = await prfEvalSalt();
  const created = (await navigator.credentials.create({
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
  if (!created) return null;

  const credentialId = credentialIdOf(created.rawId);
  // Create-time PRF results are not universal → always evaluate via get().
  const secret = await prfFor(credentialId);
  if (!secret) return null;

  const wrapped = await sealAdkWithSecret(adk, secret, await passkeyEvalSalt(credentialId), userId);
  return { credential_id: credentialId, wrapped_adk: wrapped };
}

/**
 * Try each enrolled passkey until one opens the ADK. Returns null when the
 * user dismisses every prompt or no credential has PRF.
 */
export async function unlockWithPasskey(
  passkeys: EnrolledPasskey[],
  userId: string,
): Promise<CryptoKey | null> {
  if (!passkeysAvailable()) return null;
  for (const passkey of passkeys) {
    try {
      const secret = await prfFor(passkey.credential_id);
      if (!secret) continue;
      const adk = await openAdkWithSecret(secret, passkey.wrapped_adk, userId);
      if (adk) return adk;
    } catch {
      // user cancelled or this authenticator lacks PRF — try the next one
    }
  }
  return null;
}