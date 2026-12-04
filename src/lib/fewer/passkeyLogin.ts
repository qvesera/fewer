"use client";

/**
 * Passkey **login** spike helpers (T-300, issue #658).
 *
 * Supabase Auth's passkey API is two-step by design: `startAuthentication()` /
 * `startRegistration()` return the server's WebAuthn options, the caller runs
 * the ceremony, then `verifyAuthentication()` / `verifyRegistration()` validate
 * the serialized response and (for authentication) issue the session.
 *
 * That is what makes one gesture possible: because *we* call
 * `navigator.credentials.get()`, we can attach `extensions.prf`, read the PRF
 * output from `getClientExtensionResults()`, and hand the same credential to
 * Supabase — login and decryption from a single prompt.
 *
 * Everything here is pure so it can be tested without a browser or a project
 * with passkeys enabled. See `.agents/doc/2026-12-04-passkey-login-spike.md`.
 */

/** Minimal shape of the WebAuthn PRF extension inputs (not in the DOM lib yet). */
export interface PrfExtensionInputs {
  prf?: { eval?: { first?: BufferSource } };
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
    return `The server sent no relying-party id; this app is served from "${expected}".`;
  }
  if (rpId !== expected) {
    return `Relying-party id mismatch: the server says "${rpId}", this app is served from "${expected}". Passkeys are bound to the RP id, so enrolling here would create credentials this origin cannot use.`;
  }
  return null;
}
