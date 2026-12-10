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
import { PASSKEY_RP_ID } from "./features";
import { openAdkWithSecret, type WrappedAdk } from "./e2ee";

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
  /** The browser refused the ceremony: origin and relying-party id disagree. */
  | "origin-rejected"
  /** The server does not know this credential — it was never registered. */
  | "not-registered"
  | "failed";

export type UnlockOutcome =
  | { ok: true; adk: CryptoKey }
  | { ok: false; reason: PasskeyFailure; message: string };

/**
 * User-verification level for every PRF ceremony.
 *
 * PRF output rides on the CTAP2 `hmac-secret` extension, and that output is
 * gated on user verification. With "preferred" a software authenticator is free
 * to skip its own prompt and return no PRF at all — indistinguishable, to us,
 * from an authenticator that cannot do PRF. So it is `required`.
 *
 * It must also be *identical* on create() and get(): some providers select a
 * different hmac-secret per UV state, so raising the level later would derive a
 * different key and orphan a blob sealed under the old one. One constant, both
 * call sites, never per-operation.
 */
export const PRF_USER_VERIFICATION = "required" as const;

/** Which authenticators actually return a PRF output, named so the user knows
 *  what to try instead — without being told to switch password managers. */
export const PRF_AUTHENTICATOR_HINT =
  "Apple Passwords, Google Password Manager, Windows Hello and security keys with hmac-secret work. Password managers vary by platform — the same manager can return a key in one browser and not another, so try Firefox or the manager's desktop app before assuming it cannot.";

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
    case "origin-rejected":
      return "The browser refused the passkey for this site — its passkey settings do not match this domain. Sign in with your password and report it; the relying-party id needs fixing, not the passkey.";
    case "not-registered":
      return "This passkey is not registered for signing in on this account. Remove it in Settings → End-to-end encryption, add it again there, then try once more.";
    default:
      return "The passkey could not be used. Try again, or use the passphrase.";
  }
}

/** Map a WebAuthn/DOM error to a reason + message.
 *
 * Outside production the underlying `name` and `message` are appended: an
 * unexpected failure must never read as "could not be used" with no clue which
 * layer refused — that is the whole point of distinguishing the reasons above.
 */
export function describePasskeyError(err: unknown): { reason: PasskeyFailure; message: string } {
  const name = (err as { name?: string } | null)?.name ?? "";
  const detail = (err as { message?: string } | null)?.message ?? "";
  const reason: PasskeyFailure =
    name === "NotAllowedError" || name === "AbortError"
      ? "cancelled"
      : name === "InvalidStateError"
        ? "already-registered"
        : name === "NotSupportedError"
          ? "no-prf"
          : name === "SecurityError" || name === "NotAllowedError: SecurityError"
            ? "origin-rejected"
            : "failed";
  const suffix =
    process.env.NODE_ENV === "production" || (!name && !detail)
      ? ""
      : ` [${name || "error"}${detail ? `: ${detail}` : ""}]`;
  return { reason, message: passkeyFailureMessage(reason) + suffix };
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

/**
 * PRF output that arrived with the create() response itself, when the
 * authenticator evaluates at creation (Apple, Google, Windows Hello do).
 *
 * Reading it here saves a whole second prompt. `prf.enabled === false` is
 * deliberately *not* treated as "unsupported": the spec defines `enabled` as
 * "PRF can be used when creating credentials", which says nothing about
 * get(). A manager that reports false but answers get() is common enough that
 * discarding the credential on it would burn a working passkey — so anything
 * but an actual secret falls through to the authoritative get() below. The
 * claim is returned anyway, because "Bitwarden says it cannot" and "Bitwarden
 * says it can but returns nothing on this browser" need different advice.
 */
export function prfFromCreate(
  results: unknown,
): { kind: "sealed"; secret: Uint8Array<ArrayBuffer> } | { kind: "absent"; enabled?: boolean } {
  const secret = prfSecretOf(results);
  if (secret) return { kind: "sealed", secret };
  const enabled = (results as { prf?: { enabled?: unknown } } | null)?.prf?.enabled;
  return { kind: "absent", enabled: typeof enabled === "boolean" ? enabled : undefined };
}

/** True when this browser can do WebAuthn at all. PRF presence is only
 *  knowable at use time, so enroll/unlock must still handle a null result. */
export function passkeysAvailable(): boolean {
  return typeof window !== "undefined" && typeof window.PublicKeyCredential !== "undefined";
}

function challenge(): Uint8Array<ArrayBuffer> {
  return crypto.getRandomValues(new Uint8Array(32));
}

/** What an attempt to evaluate PRF produced. */
export interface PrfEvaluation {
  secret: Uint8Array<ArrayBuffer> | null;
  /** True when the prompt was dismissed or timed out — not incapability. */
  cancelled: boolean;
}

/** Evaluate PRF for one credential; null when the authenticator has no PRF.
 *  Exported so the login adapter can evaluate the same credential after
 *  `startAuthentication` — one credential serves sign-in and decryption. */
export async function prfFor(credentialId: string): Promise<PrfEvaluation> {
  const rawId = Uint8Array.from(
    atob(credentialId.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(credentialId.length / 4) * 4, "=")),
    (c) => c.charCodeAt(0),
  );
  const options = {
    challenge: challenge(),
    // Explicit: omitting rpId defaults to the origin's effective domain, which
    // is the wrong scope when the app is served from a subdomain.
    rpId: PASSKEY_RP_ID,
    allowCredentials: [{ type: "public-key", id: rawId }],
    userVerification: PRF_USER_VERIFICATION,
    extensions: { prf: { eval: { first: await prfEvalSalt() } } },
  };
  let assertion: PublicKeyCredential | null;
  try {
    assertion = (await navigator.credentials.get({
      publicKey: options as unknown as PublicKeyCredentialRequestOptions,
    })) as PublicKeyCredential | null;
  } catch (err) {
    // A dismissal is the user saying "not now", not the authenticator refusing
    // to derive a key — the two must not read the same in the UI.
    return { secret: null, cancelled: describePasskeyError(err).reason === "cancelled" };
  }
  if (!assertion) return { secret: null, cancelled: true };
  return { secret: prfSecretOf(assertion.getClientExtensionResults()), cancelled: false };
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
    const evaluated = await prfFor(passkey.credential_id);
    if (!evaluated.secret) {
      if (evaluated.cancelled) cancelled = true;
      continue;
    }
    sawPrf = true;
    const adk = await openAdkWithSecret(evaluated.secret, passkey.wrapped_adk, userId);
    if (adk) return { ok: true, adk };
  }

  const reason: PasskeyFailure = sawPrf ? "key-mismatch" : cancelled ? "cancelled" : "no-prf";
  return { ok: false, reason, message: passkeyFailureMessage(reason) };
}