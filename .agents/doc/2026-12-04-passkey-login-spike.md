# Passkey login + single-gesture decrypt — spike findings

**Row:** T-300 · **Issue:** #658 · **Status:** ruled, not implemented · **Date:** 2026-12-04

## The question

Today passkeys only *unlock* E2EE: you sign in with email/password, then tap a passkey to unwrap the account key. Can one passkey gesture both sign the user in **and** decrypt, using a standard Supabase session (so RLS, billing and invites keep working)?

## Finding: yes — Supabase's passkey API hands us the ceremony

`@supabase/supabase-js` (we run 2.118.0; passkeys need ≥ 2.105.0) exposes a **two-step** API alongside the one-shot helper:

```ts
// node_modules/@supabase/auth-js/dist/module/lib/types.d.ts
startAuthentication(params?): Promise<AuthPasskeyAuthenticationOptionsResponse>
//   → { challenge_id: string, options: ServerCredentialRequestOptions, expires_at: number }
verifyAuthentication({ challengeId, credential }): Promise<{ session, user }>
//   credential: ServerCredentialResponse = AuthenticationResponseJSON
```

The SDK's own doc comment says it exists *"when the caller wants to handle `navigator.credentials.get()` themselves."* It also ships the converters as exports:

```ts
deserializeCredentialRequestOptions(options)   // → PublicKeyCredentialRequestOptions
serializeCredentialRequestResponse(credential) // → AuthenticationResponseJSON
// registration pair: deserializeCredentialCreationOptions / serializeCredentialCreationResponse
```

Because **we** call `navigator.credentials.get()`, we control the options object — and that is where `extensions.prf` goes.

## The single-gesture flow

```
1. startAuthentication()                    → { challenge_id, options }
2. withPrfExtension(deserialize(options),   → request options + extensions.prf.eval.first
     prfEvalSalt())
3. navigator.credentials.get(...)           → ONE prompt: assertion + PRF output
4. verifyAuthentication({ challengeId, credential: serialize(assertion) })
                                            → Supabase session (login done)
5. prfSecretOf(assertion.getClientExtensionResults())
   → HKDF → KEK → unwrap ADK                (decrypt done)
```

Same shape for enrollment: `startRegistration()` → `withPrfExtension(createOptions)` → `credentials.create()` → `verifyRegistration()` → store the PRF-wrapped ADK against the returned passkey id.

### Why adding extensions cannot break verification

`verifyAuthentication` consumes only the **serialized response** (`AuthenticationResponseJSON`: clientDataJSON, authenticatorData, signature, userHandle). Extension *inputs* change what the authenticator returns **to us**, not what it signs. So attaching `prf` is additive by construction — the server never sees the request options again. The only failure mode is an authenticator that ignores `prf`, which leaves step 5 empty (login still succeeds).

## The irreversible decision: RP ID

Passkeys are bound to the relying-party id at registration. Two systems must therefore agree:

| Setting | Where | Value |
|---|---|---|
| Supabase RP id | Dashboard → Authentication → Passkeys (`rp_id`) | `fewer.directory` |
| Supabase origins | same screen (`rp_origins`) | `https://fewer.directory`, `https://app.fewer.directory`, `http://localhost:3000` |
| Our PRF call | `navigator.credentials.get({ rp: { id: location.hostname } })` | must equal the same value |

`rpIdProblem()` in `src/lib/fewer/passkeyLogin.ts` fails the flow loudly when the server's id differs from the page's hostname, so a misconfigured project cannot silently enroll credentials our unlock path can never see.

**Pick this before the first user enrolls.** Changing the RP id later invalidates every passkey for sign-in (Supabase's own docs say so), and would strand the `e2ee_passkey_keys` rows that reference those credentials.

## Provider PRF split (the Bitwarden lesson)

| Capability | Needs PRF? | Effect |
|---|---|---|
| Passkey **login** | no | any passkey works: platform, security key, third-party manager |
| Passkey **decrypt** | yes | Apple Passwords, Google Password Manager, Windows Hello, YubiKey 5.2+; Bitwarden-style managers vary per platform |

So after this lands, a provider without PRF still signs you in — the passphrase unlock stays the fallback for decryption. That asymmetry is the honest product statement, and it is the same constraint already documented for unlock.

## Migrating `e2ee_passkey_keys`

Today the table keys on our own credential id (`credentialIdOf(created.rawId)`). Supabase returns a `PasskeyMetadata.id` for its record; the WebAuthn credential id is still in the assertion.

Plan: keep the **credential id as the key** (both ceremonies see it) and store Supabase's record id alongside only for deletion from Settings:

```sql
-- when implemented, not now: link a blob to Supabase's record
alter table public.e2ee_passkey_keys add column if not exists supabase_passkey_id uuid;
```

Existing rows keep working: a passkey enrolled only with us can still be used for **unlock** before it is registered with Supabase for **login**. The reverse needs one unlocked session to attach the PRF wrap.

## Bootstrap and account rules

- Registering a passkey needs a **confirmed, non-anonymous session** → email/password (or magic link) stays the entry path; the passkey is added from Settings.
- SSO users and anonymous users cannot register passkeys.
- Sign-in is discoverable-credential based: no email typed, the authenticator resolves the account.
- Conditional UI (`mediation: 'conditional'`, `autocomplete="username webauthn"`) is available for the login form; the challenge expires after 5 minutes, so a stale autofill prompt fails with `webauthn_challenge_expired` and must be retried.

## Risks

| Risk | Mitigation |
|---|---|
| API is **experimental** ("may change without notice") | Pin the SDK, keep every call inside `passkeyLogin.ts`, keep email/password first-class |
| RP id typo or later migration | `rpIdProblem()` guard; set it once in the Dashboard and document it |
| Provider without PRF | login still works; passphrase unlock remains |
| Option object cannot be augmented | degrades to login-then-unlock (two prompts); no crypto changes |
| Stale session at enrollment | registration requires an unlocked ADK, so unlock happens first by design |

## Proven vs still needs a real device

Proven offline here: the SDK surface and types, the option-augmentation helper, the RP-id guard, and 6 unit tests.

Still manual (~15 minutes on one project):

1. Dashboard → Authentication → Passkeys: enable, set `rp_id = fewer.directory` and the origins.
2. Real device: `startRegistration` → `create` with PRF → `verifyRegistration`; confirm a passkey in Supabase's list **and** a blob in `e2ee_passkey_keys`.
3. Sign out, then `startAuthentication` → `get` with PRF → `verifyAuthentication`; confirm the session is issued **and** the ADK unwraps from the same assertion.

## Rollout after the spike

1. **feat**: enable passkeys on the project, real adapter calls, "Use this passkey for sign-in" in Settings, login-screen button; password login stays.
2. **feat**: single-gesture — unlock from the login ceremony; drop the second prompt where PRF exists.
3. **docs**: `/docs/encryption` + `/docs/accounts` wording, provider matrix.

## Open questions for the ruling

- Accept an **experimental** auth dependency for login, or gate it behind a flag until Supabase drops the experimental marker?
- Must passkey enrollment require an unlocked ADK (every login passkey is also a decrypt passkey), or allow login-only enrollment on non-PRF providers?
- Passkey-only accounts (delete the password) later? Out of scope now; it needs recovery-code-based re-authentication.
