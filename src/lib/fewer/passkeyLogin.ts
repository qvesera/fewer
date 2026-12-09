"use client";

/**
 * Passkey **login** adapter (T-300 spike → T-303 implementation).
 *
 * Supabase Auth's passkey API is two-step by design: `startRegistration()` /
 * `startAuthentication()` return the server's WebAuthn options, the caller runs
 * the ceremony, then `verifyRegistration()` / `verifyAuthentication()` validate
 * the serialized response and (for authentication) issue the session.
 *
 * That is what makes one gesture possible: because *we* call
 * `navigator.credentials.create()` / `get()`, we attach `extensions.prf`, read
 * the PRF output, and hand the same credential to Supabase — so the passkey the
 * server knows about is the same one whose PRF secret seals the account key.
 *
 * Crypto stays in `e2ee.ts`; this module is browser I/O plus the pure
 * JSON↔binary conversions, which are unit-tested without a browser.
 */
import { PASSKEY_RP_ID } from "./features";
import { b64uToBytes } from "./e2ee";
import {
  PRF_USER_VERIFICATION,
  credentialIdOf,
  describePasskeyError,
  passkeyFailureMessage,
  prfFor,
  prfFromCreate,
  type PasskeyFailure,
} from "./e2eePasskey";

/** Minimal shape of the WebAuthn PRF extension inputs (not in the DOM lib yet). */
export interface PrfExtensionInputs {
  prf?: { eval?: { first?: BufferSource } };
}

/** Credential descriptor as it arrives in JSON (ids are base64url strings). */
export interface CredentialDescriptorJson {
  id: string;
  type?: string;
  transports?: AuthenticatorTransport[];
}

/** `PublicKeyCredentialCreationOptionsJSON`, as Supabase sends it. */
export interface CreationOptionsJson {
  challenge: string;
  rp: { id?: string; name: string };
  user: { id: string; name: string; displayName: string };
  pubKeyCredParams: { type: "public-key"; alg: number }[];
  timeout?: number;
  attestation?: AttestationConveyancePreference;
  authenticatorSelection?: AuthenticatorSelectionCriteria;
  excludeCredentials?: CredentialDescriptorJson[];
  extensions?: Record<string, unknown>;
}

/** `PublicKeyCredentialRequestOptionsJSON`, as Supabase sends it. */
export interface RequestOptionsJson {
  challenge: string;
  rpId?: string;
  timeout?: number;
  allowCredentials?: CredentialDescriptorJson[];
  userVerification?: UserVerificationRequirement;
  extensions?: Record<string, unknown>;
}

/** A passkey the account can sign in with (Supabase's view). */
export interface ListedPasskey {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt?: string;
}

/** The four Supabase passkey calls this adapter needs (injectable for tests). */
export interface PasskeyAuth {
  startRegistration(): Promise<{
    data: { challenge_id: string; options: CreationOptionsJson } | null;
    error: unknown;
  }>;
  verifyRegistration(params: { challengeId: string; credential: unknown }): Promise<{
    error: unknown;
  }>;
  startAuthentication(): Promise<{
    data: { challenge_id: string; options: RequestOptionsJson } | null;
    error: unknown;
  }>;
  verifyAuthentication(params: { challengeId: string; credential: unknown }): Promise<{
    data: { session: unknown; user: unknown } | null;
    error: unknown;
  }>;
  /** Optional: only used to report which passkeys exist. */
  list?(): Promise<{
    data: { id: string; friendly_name?: string; created_at: string; last_used_at?: string }[] | null;
    error: unknown;
  }>;
  /** Optional: remove one passkey from the account (by Supabase id). */
  delete?(params: { passkeyId: string }): Promise<{ error: unknown }>;
}

/**
 * The passkeys this account can sign in with.
 *
 * Deliberately only a list: `PasskeyListItem` carries no WebAuthn credential id,
 * so these cannot be matched against the sealed blobs in `e2ee_passkey_keys` —
 * the UI compares counts ("signs in" vs "signs in · unlocks"). Best effort:
 * an error returns an empty list rather than breaking the panel.
 */
export async function listPasskeys(auth: PasskeyAuth): Promise<ListedPasskey[]> {
  if (typeof auth.list !== "function") return [];
  try {
    const { data, error } = await auth.list();
    if (error || !data) return [];
    return data.map((entry) => ({
      id: entry.id,
      name: entry.friendly_name?.trim() || "Passkey",
      createdAt: entry.created_at,
      lastUsedAt: entry.last_used_at,
    }));
  } catch {
    return [];
  }
}

/**
 * The passkey API lives under **`auth.passkey`**, not on `auth` itself: calling
 * `auth.startAuthentication()` is `undefined`, which throws synchronously and
 * never reaches the network. One place resolves it, and a build without the
 * namespace gets a sentence instead of a `TypeError` swallowed into "failed".
 */
export function passkeyAuthOf(client: { auth: unknown }): PasskeyAuth | null {
  const passkey = (client.auth as { passkey?: PasskeyAuth } | null)?.passkey;
  return passkey && typeof passkey.startAuthentication === "function" ? passkey : null;
}

/** Result of enrolling a passkey that also signs in. */
export type PasskeyEnrollOutcome =
  | {
      ok: true;
      credentialId: string;
      /** Null when the authenticator stored the passkey but cannot derive a
       *  key (no PRF). The credential still signs in — only unwrap needs it. */
      prfSecret: Uint8Array<ArrayBuffer> | null;
      /** The authenticator's create-time claim: false = it says it cannot,
       *  true = it says it can, undefined = it said nothing. */
      prfSupported?: boolean;
      /** True when the PRF evaluation prompt was dismissed (not incapability). */
      prfDismissed?: boolean;
    }
  | { ok: false; reason: PasskeyFailure; message: string };

/** Result of signing in with a passkey. */
export type PasskeyLoginOutcome =
  | {
      ok: true;
      session: unknown;
      /** Which credential answered, so the caller can find its sealed blob. */
      credentialId: string;
      /** Present only when this authenticator answered with a PRF value. */
      prfSecret: Uint8Array<ArrayBuffer> | null;
    }
  | { ok: false; reason: PasskeyFailure; message: string };

/** base64url of raw bytes (credential ids and responses travel as strings). */
export function b64u(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Credential descriptors keep every field; only the id is binary on the wire. */
function descriptors(
  list: CredentialDescriptorJson[] | undefined,
): PublicKeyCredentialDescriptor[] | undefined {
  return list?.map((entry) => ({
    id: b64uToBytes(entry.id),
    type: "public-key" as const,
    transports: entry.transports,
  }));
}

/** JSON creation options → the ArrayBuffer form `credentials.create()` needs. */
export function deserializeCreationOptions(
  json: CreationOptionsJson,
): PublicKeyCredentialCreationOptions {
  return {
    challenge: b64uToBytes(json.challenge),
    rp: { id: json.rp.id, name: json.rp.name },
    user: {
      id: b64uToBytes(json.user.id),
      name: json.user.name,
      displayName: json.user.displayName,
    },
    pubKeyCredParams: json.pubKeyCredParams,
    timeout: json.timeout,
    attestation: json.attestation,
    authenticatorSelection: json.authenticatorSelection,
    excludeCredentials: descriptors(json.excludeCredentials),
    extensions: json.extensions as AuthenticationExtensionsClientInputs | undefined,
  } as PublicKeyCredentialCreationOptions;
}

/** JSON request options → the ArrayBuffer form `credentials.get()` needs. */
export function deserializeRequestOptions(
  json: RequestOptionsJson,
): PublicKeyCredentialRequestOptions {
  return {
    challenge: b64uToBytes(json.challenge),
    rpId: json.rpId,
    timeout: json.timeout,
    allowCredentials: descriptors(json.allowCredentials),
    userVerification: json.userVerification,
    extensions: json.extensions as AuthenticationExtensionsClientInputs | undefined,
  } as PublicKeyCredentialRequestOptions;
}

/**
 * Credential → the JSON shape Supabase verifies (base64url everywhere).
 * Hand-written rather than `credential.toJSON()`, whose browser support is
 * narrower than the PRF support we already require.
 */
export function serializeCredential(credential: PublicKeyCredential): Record<string, unknown> {
  const response = credential.response as
    | AuthenticatorAttestationResponse
    | AuthenticatorAssertionResponse;
  const shared = {
    id: credential.id,
    rawId: b64u(new Uint8Array(credential.rawId)),
    type: credential.type,
    clientExtensionResults: credential.getClientExtensionResults(),
    authenticatorAttachment: credential.authenticatorAttachment ?? undefined,
  };
  if ("attestationObject" in response) {
    return {
      ...shared,
      response: {
        clientDataJSON: b64u(new Uint8Array(response.clientDataJSON)),
        attestationObject: b64u(new Uint8Array(response.attestationObject)),
        transports: response.getTransports?.() ?? [],
      },
    };
  }
  return {
    ...shared,
    response: {
      clientDataJSON: b64u(new Uint8Array(response.clientDataJSON)),
      authenticatorData: b64u(new Uint8Array(response.authenticatorData)),
      signature: b64u(new Uint8Array(response.signature)),
      userHandle: response.userHandle ? b64u(new Uint8Array(response.userHandle)) : undefined,
    },
  };
}

/**
 * Return a copy of the WebAuthn options with `extensions.prf.eval.first` set.
 *
 * The option object comes straight from Supabase and is passed to
 * `navigator.credentials.get()`/`create()` unchanged apart from this addition:
 * verification only reads the serialized response, so extra extension inputs
 * cannot affect what the server validates. The input object is never mutated.
 */
export function withPrfExtension<T extends object>(
  options: T,
  evalSalt: Uint8Array<ArrayBuffer>,
): T & { extensions?: unknown } {
  const source = options as Record<string, unknown> & { extensions?: unknown };
  const extensions = {
    ...((source.extensions ?? {}) as Record<string, unknown>),
  } as Record<string, unknown> & PrfExtensionInputs;

  const prf = (extensions.prf ?? {}) as { eval?: Record<string, unknown> };
  extensions.prf = { ...prf, eval: { ...(prf.eval ?? {}), first: evalSalt } };

  return { ...source, extensions } as T & { extensions?: unknown };
}

/**
 * Guard the one irreversible decision in this feature.
 *
 * Passkeys are cryptographically bound to the relying-party id they were
 * registered against. Supabase stores that id per project (Dashboard →
 * Authentication → Passkeys), and our own PRF evaluation uses
 * `rp.id = location.hostname`. If the two disagree, a credential enrolled
 * through Supabase cannot be used by our unlock path (and changing the RP id
 * later invalidates every existing passkey).
 *
 * Returns a human-readable problem, or null when they agree.
 */
export function rpIdProblem(rpId: string | undefined, expected: string): string | null {
  if (!rpId) {
    return `The server sent no relying-party id; this app expects "${expected}".`;
  }
  if (rpId !== expected) {
    return `Relying-party id mismatch: the server says "${rpId}", this app expects "${expected}". Passkeys are bound to the RP id, so a credential enrolled here could not be used by the other half of the flow. Set NEXT_PUBLIC_PASSKEY_RP_ID to match the Dashboard.`;
  }
  return null;
}

/**
 * Remove one passkey from the account, so it can no longer sign in.
 *
 * Note: this does not remove a sealed unlock blob (`e2ee_passkey_keys`), because
 * Supabase's list carries no WebAuthn credential id to match it against — the
 * blob list in the encryption section removes those. The credential also stays
 * in the password manager; the user deletes that there.
 */
export async function removePasskey(auth: PasskeyAuth, passkeyId: string): Promise<boolean> {
  if (typeof auth.delete !== "function") return false;
  try {
    const { error } = await auth.delete({ passkeyId });
    return !error;
  } catch {
    return false;
  }
}

/** Failure shorthand, so every branch speaks the same vocabulary. */
function failed(err: unknown): { ok: false; reason: PasskeyFailure; message: string } {
  const { reason, message } = describePasskeyError(err);
  return { ok: false, reason, message };
}

/**
 * Enrol a passkey that both signs in and — when the authenticator can derive a
 * key — unwraps the account key. The caller seals the ADK with `prfSecret`.
 *
 * A missing PRF is **not** a failure here: the credential is a working login
 * credential, so it must not be signalled to the manager as unusable. Only the
 * unwrap falls back to the passphrase.
 */
export async function registerLoginPasskey(
  auth: PasskeyAuth,
  evalSalt: Uint8Array<ArrayBuffer>,
): Promise<PasskeyEnrollOutcome> {
  let issued: { challenge_id: string; options: CreationOptionsJson };
  try {
    const { data, error } = await auth.startRegistration();
    if (error || !data) return failed(error ?? new Error("No registration options"));
    issued = data;
  } catch (err) {
    return failed(err);
  }

  const problem = rpIdProblem(issued.options.rp?.id, PASSKEY_RP_ID);
  if (problem) return { ok: false, reason: "failed", message: problem };

  let created: PublicKeyCredential | null;
  try {
    const publicKey = withPrfExtension(deserializeCreationOptions(issued.options), evalSalt);
    // PRF output is gated on user verification, at the same level the unlock
    // path uses — some providers pick a different hmac-secret per UV state.
    publicKey.authenticatorSelection = {
      ...publicKey.authenticatorSelection,
      userVerification: PRF_USER_VERIFICATION,
    };
    created = (await navigator.credentials.create({ publicKey })) as PublicKeyCredential | null;
  } catch (err) {
    return failed(err);
  }
  if (!created) {
    return { ok: false, reason: "cancelled", message: passkeyFailureMessage("cancelled") };
  }

  try {
    const { error } = await auth.verifyRegistration({
      challengeId: issued.challenge_id,
      credential: serializeCredential(created),
    });
    if (error) return failed(error);
  } catch (err) {
    return failed(err);
  }

  const credentialId = credentialIdOf(created.rawId);
  const atCreate = prfFromCreate(created.getClientExtensionResults());
  const evaluated = atCreate.kind === "sealed" ? null : await prfFor(credentialId);
  const prfSecret = atCreate.kind === "sealed" ? atCreate.secret : evaluated!.secret;
  // `prfSupported` is the authenticator's own create-time claim, reported so the
  // UI can say "it says it cannot" vs "it says it can but returned nothing here".
  return {
    ok: true,
    credentialId,
    prfSecret,
    prfSupported: atCreate.kind === "absent" ? atCreate.enabled : true,
    prfDismissed: Boolean(evaluated?.cancelled),
  };
}

/**
 * Sign in with a passkey: session from Supabase and, when the authenticator
 * answered with a PRF value, the secret that unwraps the account key from the
 * same gesture.
 */
export async function loginWithPasskey(
  auth: PasskeyAuth,
  evalSalt: Uint8Array<ArrayBuffer>,
): Promise<PasskeyLoginOutcome> {
  let issued: { challenge_id: string; options: RequestOptionsJson };
  try {
    const { data, error } = await auth.startAuthentication();
    if (error || !data) return failed(error ?? new Error("No authentication options"));
    issued = data;
  } catch (err) {
    return failed(err);
  }

  const problem = rpIdProblem(issued.options.rpId, PASSKEY_RP_ID);
  if (problem) return { ok: false, reason: "failed", message: problem };

  let assertion: PublicKeyCredential | null;
  try {
    const publicKey = withPrfExtension(deserializeRequestOptions(issued.options), evalSalt);
    // Identical level to enrolment: a different one can select a different
    // hmac-secret and derive a key that does not open the sealed blob.
    publicKey.userVerification = PRF_USER_VERIFICATION;
    assertion = (await navigator.credentials.get({ publicKey })) as PublicKeyCredential | null;
  } catch (err) {
    return failed(err);
  }
  if (!assertion) {
    return { ok: false, reason: "cancelled", message: passkeyFailureMessage("cancelled") };
  }

  const prf = prfFromCreate(assertion.getClientExtensionResults());
  try {
    const { data, error } = await auth.verifyAuthentication({
      challengeId: issued.challenge_id,
      credential: serializeCredential(assertion),
    });
    if (error || !data) {
      // The browser was happy with the credential but the server was not: the
      // usual cause is a credential that was never registered (the old
      // decrypt-only enrol path), which needs re-adding — not "try again".
      if (error) return { ok: false, reason: "not-registered", message: failed(error).message };
      return { ok: false, reason: "not-registered", message: passkeyFailureMessage("not-registered") };
    }
    return {
      ok: true,
      session: data.session,
      credentialId: credentialIdOf(assertion.rawId),
      prfSecret: prf.kind === "sealed" ? prf.secret : null,
    };
  } catch (err) {
    return failed(err);
  }
}
