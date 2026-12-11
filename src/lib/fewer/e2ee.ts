/**
 * Client-side envelope for end-to-end encrypted saved graphs, versions and shares.
 *
 * The server never sees keys or passphrases: it only stores and serves ciphertext.
 * WebCrypto only — zero new dependencies, runs in bun and in the browser.
 *
 * Payload envelope (stored as `data jsonb`, no payload migration needed):
 *   { e2ee:1, alg:"A256GCM", dv, h, iv, ct }
 *   - h  = SHA-256(canonical plaintext) → server dedups versions without decrypting
 *   - iv = 96-bit random IV per encryption
 *   - ct = AES-256-GCM(account data key, iv, JSON plaintext,
 *       AAD = "v1|<surface>|<userId>") → binds ciphertext to surface + account
 *   - dv = snapshot schema version at encrypt time; plaintext legacy rows lack `e2ee`
 *
 * Account data key (ADK) envelope (stored server-blind in e2ee_keys.wrapped_adk):
 *   { v:1, kdf:"PBKDF2-SHA256", iter:600000, salt, iv, ct }
 *   - KEK = PBKDF2-SHA256(passphrase, salt, 600k)
 *   - ct  = AES-256-GCM(KEK, iv, ADK raw bytes, AAD = "adk|v1|<userId>")
 */

import { SNAPSHOT_VERSION } from "./savedGraphs";

const ALG = "AES-GCM";
const IV_LEN = 12; // 96-bit GCM IV
const PBKDF2_ITERS = 600_000;
const SALT_LEN = 16;
const E2EE_VERSION = 1;
const ADK_VERSION = 1;

/** Surfaces that carry encrypted payloads. AAD separates them so ciphertext
 *  cannot be copied from one row or surface to another. */
export type E2eeSurface = "saved_graphs" | "graph_versions" | "shared_graphs";

export interface Envelope {
  e2ee: 1;
  alg: "A256GCM";
  /** Snapshot schema version stamped at encrypt time. */
  dv: number;
  /** SHA-256 of canonical plaintext, base64url. */
  h: string;
  /** GCM IV, base64url. */
  iv: string;
  /** Ciphertext, base64url. */
  ct: string;
}

export interface WrappedAdk {
  v: 1;
  /** PBKDF2 from a passphrase, or HKDF from a WebAuthn PRF secret. */
  kdf: "PBKDF2-SHA256" | "HKDF-SHA256";
  /** PBKDF2 iteration count; 0 for HKDF (salt + info carry the work factor). */
  iter: number;
  /** PBKDF2/HKDF salt, base64url. */
  salt: string;
  /** GCM IV, base64url. */
  iv: string;
  /** AES-GCM(KEK, ADK raw bytes), base64url. */
  ct: string;
}

/** True when a stored `data` value is an E2EE envelope (not legacy plaintext). */
export function isEnvelope(value: unknown): value is Envelope {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { e2ee?: unknown }).e2ee === 1 &&
    (value as { alg?: unknown }).alg === "A256GCM" &&
    typeof (value as { dv?: unknown }).dv === "number" &&
    typeof (value as { h?: unknown }).h === "string" &&
    typeof (value as { iv?: unknown }).iv === "string" &&
    typeof (value as { ct?: unknown }).ct === "string"
  );
}

/** Shape check for a wrapped-ADK blob before the server stores it. RLS gates
 *  the row; this gates the value, so a client cannot park arbitrary JSON in
 *  `wrapped_adk` and later read it back as if it were a key blob. */
export function isWrappedAdk(value: unknown): value is WrappedAdk {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    v.v === 1 &&
    (v.kdf === "PBKDF2-SHA256" || v.kdf === "HKDF-SHA256") &&
    typeof v.iter === "number" &&
    v.iter >= 0 &&
    typeof v.salt === "string" &&
    /^[A-Za-z0-9_-]{16,128}$/.test(v.salt) &&
    typeof v.iv === "string" &&
    /^[A-Za-z0-9_-]{8,64}$/.test(v.iv) &&
    typeof v.ct === "string" &&
    v.ct.length > 0 &&
    v.ct.length <= 1024
  );
}

function b64u(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  // btoa/atob exist in browsers and in bun; Buffer does not ship to the browser bundle.
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decB64u(text: string): Uint8Array<ArrayBuffer> {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64.padEnd(Math.ceil(b64.length / 4) * 4, "=");
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Decode a base64url string (exported for callers that hold a stored salt). */
export function b64uToBytes(text: string): Uint8Array<ArrayBuffer> {
  return decB64u(text);
}

function aad(surface: E2eeSurface, userId: string): string {
  return `v1|${surface}|${userId}`;
}

function adkAad(userId: string): string {
  return `adk|v1|${userId}`;
}

/** Canonicalize so key order does not affect the hash (jsonb normalizes it too). */
function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value as Record<string, unknown>).sort()) {
      out[k] = canonicalize((value as Record<string, unknown>)[k]);
    }
    return out;
  }
  return value;
}

/** SHA-256 of canonical plaintext, base64url — stable across key reordering. */
export async function canonicalHash(value: unknown): Promise<string> {
  const canon = JSON.stringify(canonicalize(value));
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(canon),
  );
  return b64u(new Uint8Array(digest));
}

/** Fresh 256-bit account data key. Extractable once so it can be wrapped. */
export async function generateAdk(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: ALG, length: 256 }, true, [
    "encrypt",
    "decrypt",
  ]);
}

/** KEK from a user passphrase. Never exported; memory-only. */
export async function deriveKek(
  passphrase: string,
  salt?: Uint8Array<ArrayBuffer>,
): Promise<{ kek: CryptoKey; salt: Uint8Array<ArrayBuffer> }> {
  const s = salt ?? crypto.getRandomValues(new Uint8Array(SALT_LEN));
  const base = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  const kek = await crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", iterations: PBKDF2_ITERS, salt: s },
    base,
    { name: ALG, length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  return { kek, salt: s };
}

/** Wrap ADK raw bytes under the KEK → blob the server may store blindly. */
export async function wrapAdk(
  adk: CryptoKey,
  kek: CryptoKey,
  salt: Uint8Array,
  userId: string,
): Promise<WrappedAdk> {
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", adk));
  const iv = crypto.getRandomValues(new Uint8Array(IV_LEN));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: ALG, iv, additionalData: new TextEncoder().encode(adkAad(userId)) },
      kek,
      raw,
    ),
  );
  return {
    v: ADK_VERSION,
    kdf: "PBKDF2-SHA256",
    iter: PBKDF2_ITERS,
    salt: b64u(salt),
    iv: b64u(iv),
    ct: b64u(ct),
  };
}

/** Unwrap ADK from its server-stored blob. Returns null on wrong passphrase
 *  or tampered blob. */
export async function unwrapAdk(
  kek: CryptoKey,
  wrapped: WrappedAdk,
  userId: string,
): Promise<CryptoKey | null> {
  try {
    const pt = new Uint8Array(
      await crypto.subtle.decrypt(
        {
          name: ALG,
          iv: decB64u(wrapped.iv),
          additionalData: new TextEncoder().encode(adkAad(userId)),
        },
        kek,
        decB64u(wrapped.ct),
      ),
    );
    return crypto.subtle.importKey("raw", pt, ALG, false, ["encrypt", "decrypt"]);
  } catch {
    return null;
  }
}

// ── Passkey (WebAuthn PRF) unlock path ──────────────────────────────────────
// The PRF extension returns a deterministic 32-byte secret bound to one
// credential: the authenticator derives it, the server cannot (it never holds
// the credential's internal key). HKDF expands that secret into the same
// AES-GCM KEK shape the passphrase path produces, so the ADK blob format and
// the ADK AAD stay identical — only the KDF label differs.

/** PRF eval salt for a credential: SHA-256("fewer-adk-v1|" + credentialId).
 *  Not secret (only the authenticator key is), but unique per credential so
 *  two passkeys never share one PRF output. */
export async function passkeyEvalSalt(
  credentialId: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`fewer-adk-v1|${credentialId}`),
  );
  const out = new Uint8Array(digest.byteLength);
  out.set(new Uint8Array(digest));
  return out;
}

/** Expand a WebAuthn PRF secret into an AES-GCM KEK with HKDF-SHA256. */
export async function deriveKekFromSecret(
  secret: Uint8Array<ArrayBuffer>,
  salt: Uint8Array<ArrayBuffer>,
): Promise<CryptoKey> {
  const ikm = await crypto.subtle.importKey("raw", secret, "HKDF", false, [
    "deriveKey",
  ]);
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt,
      info: new TextEncoder().encode("fewer-adk-kek-v1"),
    },
    ikm,
    { name: ALG, length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** Seal the ADK under a PRF secret → blob stored against the credential id. */
export async function sealAdkWithSecret(
  adk: CryptoKey,
  secret: Uint8Array<ArrayBuffer>,
  salt: Uint8Array<ArrayBuffer>,
  userId: string,
): Promise<WrappedAdk> {
  const kek = await deriveKekFromSecret(secret, salt);
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", adk));
  const iv = crypto.getRandomValues(new Uint8Array(IV_LEN));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: ALG, iv, additionalData: new TextEncoder().encode(adkAad(userId)) },
      kek,
      raw,
    ),
  );
  return {
    v: ADK_VERSION,
    kdf: "HKDF-SHA256",
    iter: 0,
    salt: b64u(salt),
    iv: b64u(iv),
    ct: b64u(ct),
  };
}

/** Open an ADK sealed under a PRF secret. Returns null on wrong secret,
 *  tampered blob, wrong user, or a blob that isn't the HKDF variant. */
export async function openAdkWithSecret(
  secret: Uint8Array<ArrayBuffer>,
  wrapped: WrappedAdk,
  userId: string,
): Promise<CryptoKey | null> {
  if (wrapped.kdf !== "HKDF-SHA256") return null;
  const kek = await deriveKekFromSecret(secret, decB64u(wrapped.salt));
  return unwrapAdk(kek, wrapped, userId);
}

/** AAD for share payloads. Shares are keyed by a random per-share key carried
 *  in the URL fragment, so the AAD needs no account id — the key itself binds
 *  the ciphertext to the row (a swapped ciphertext fails to decrypt). */
const SHARE_CONTEXT = "fewer-share-v1";

/** Encrypt under a raw symmetric key (share links). Same envelope shape as the
 *  account path, so readers only need to know which key to try. */
export async function encryptWithKey(
  key: CryptoKey,
  data: unknown,
  snapshotVersion: number = SNAPSHOT_VERSION,
): Promise<Envelope> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_LEN));
  const pt = new TextEncoder().encode(JSON.stringify(data));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: ALG, iv, additionalData: new TextEncoder().encode(SHARE_CONTEXT) },
      key,
      pt,
    ),
  );
  return {
    e2ee: E2EE_VERSION,
    alg: "A256GCM",
    dv: snapshotVersion,
    h: await canonicalHash(data),
    iv: b64u(iv),
    ct: b64u(ct),
  };
}

/** Decrypt a share envelope; null on a wrong key, tampering or unknown version. */
export async function decryptWithKey(key: CryptoKey, env: Envelope): Promise<unknown | null> {
  if (!isEnvelope(env) || env.e2ee !== E2EE_VERSION) return null;
  try {
    const pt = new Uint8Array(
      await crypto.subtle.decrypt(
        {
          name: ALG,
          iv: decB64u(env.iv),
          additionalData: new TextEncoder().encode(SHARE_CONTEXT),
        },
        key,
        decB64u(env.ct),
      ),
    );
    return JSON.parse(new TextDecoder().decode(pt));
  } catch {
    return null;
  }
}

/** Import a base64url share key (32 raw bytes) as an AES-GCM key. */
export async function importShareKey(encoded: string): Promise<CryptoKey | null> {
  try {
    const raw = decB64u(encoded);
    if (raw.length !== 32) return null;
    return await crypto.subtle.importKey("raw", raw, ALG, false, ["encrypt", "decrypt"]);
  } catch {
    return null;
  }
}

/** Fresh share key: the CryptoKey plus the base64url form that rides the URL. */
export async function generateShareKey(): Promise<{ key: CryptoKey; encoded: string }> {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const key = await crypto.subtle.importKey("raw", raw, ALG, false, ["encrypt", "decrypt"]);
  return { key, encoded: b64u(raw) };
}
export async function encryptEnvelope(
  adk: CryptoKey,
  data: unknown,
  surface: E2eeSurface,
  userId: string,
  snapshotVersion: number = SNAPSHOT_VERSION,
): Promise<Envelope> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_LEN));
  const pt = new TextEncoder().encode(JSON.stringify(data));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: ALG, iv, additionalData: new TextEncoder().encode(aad(surface, userId)) },
      adk,
      pt,
    ),
  );
  return {
    e2ee: E2EE_VERSION,
    alg: "A256GCM",
    dv: snapshotVersion,
    h: await canonicalHash(data),
    iv: b64u(iv),
    ct: b64u(ct),
  };
}

/** Decrypt + authenticate an envelope under the ADK. Returns null on any
 *  tampering, wrong key, or unknown envelope version. */
export async function decryptEnvelope(
  adk: CryptoKey,
  env: Envelope,
  surface: E2eeSurface,
  userId: string,
): Promise<unknown | null> {
  if (!isEnvelope(env) || env.e2ee !== E2EE_VERSION) return null;
  try {
    const pt = new Uint8Array(
      await crypto.subtle.decrypt(
        {
          name: ALG,
          iv: decB64u(env.iv),
          additionalData: new TextEncoder().encode(aad(surface, userId)),
        },
        adk,
        decB64u(env.ct),
      ),
    );
    return JSON.parse(new TextDecoder().decode(pt));
  } catch {
    return null;
  }
}

/**
 * Open one envelope under any of `surfaces`, first match wins, null when none
 * authenticates. The surface is not stored in the envelope — it rides the AAD —
 * so a reader that may see the same ciphertext under two contexts (a graph
 * snapshot copied into a version row, T-326) has to try them in order.
 */
export async function openEnvelopeWithSurfaces(
  adk: CryptoKey,
  env: Envelope,
  surfaces: readonly E2eeSurface[],
  userId: string,
): Promise<unknown | null> {
  for (const surface of surfaces) {
    const opened = await decryptEnvelope(adk, env, surface, userId);
    if (opened != null) return opened;
  }
  return null;
}
