/**
 * Client-side envelope for end-to-end encrypted saved graphs, versions and shares.
 *
 * The server never sees keys or passphrases: it only stores and serves ciphertext.
 * WebCrypto only: zero new dependencies, runs in bun and in the browser.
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

/**
 * Per-graph envelope (T-371). Same shape as v1 but sealed under the graph's own
 * content key (GCK) with an AAD bound to the graph, not the account:
 * `v2|<surface>|<graphId>`. Every reader of a shared encrypted graph holds its
 * own wrapped copy of the GCK (graph_keys), so one ciphertext opens for the
 * owner and for each member without anyone holding anyone else's account key.
 */
export interface GraphEnvelope {
  e2ee: 2;
  k: "graph";
  alg: "A256GCM";
  /** The graph this ciphertext belongs to: rides the AAD, so a blob copied to
   *  another graph's row fails to decrypt. */
  gid: string;
  dv: number;
  h: string;
  iv: string;
  ct: string;
}

/** Any envelope the app stores: account-keyed v1 or graph-keyed v2. */
export type AnyEnvelope = Envelope | GraphEnvelope;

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

/** True when a stored `data` value is an E2EE envelope (not legacy plaintext),
 *  account-keyed (v1) or graph-keyed (v2). */
export function isEnvelope(value: unknown): value is AnyEnvelope {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  if (v.alg !== "A256GCM" || typeof v.dv !== "number") return false;
  if (typeof v.h !== "string" || typeof v.iv !== "string" || typeof v.ct !== "string") return false;
  if (v.e2ee === 1) return true;
  return v.e2ee === 2 && v.k === "graph" && typeof v.gid === "string" && v.gid.length > 0;
}

/** True when the envelope is sealed under a per-graph key (v2). */
export function isGraphEnvelope(value: unknown): value is GraphEnvelope {
  return isEnvelope(value) && (value as GraphEnvelope).e2ee === 2;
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

/** SHA-256 of canonical plaintext, base64url: stable across key reordering. */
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
// the ADK AAD stay identical: only the KDF label differs.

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
 *  in the URL fragment, so the AAD needs no account id, the key itself binds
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
export async function decryptWithKey(key: CryptoKey, env: AnyEnvelope): Promise<unknown | null> {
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
 *  tampering, wrong key, or unknown envelope version. A v2 envelope is sealed
 *  under a graph key, so the account path refuses it by design. */
export async function decryptEnvelope(
  adk: CryptoKey,
  env: AnyEnvelope,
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
 * authenticates. The surface is not stored in the envelope (it rides the AAD)
 * so a reader that may see the same ciphertext under two contexts (a graph
 * snapshot copied into a version row, T-326) has to try them in order.
 */
export async function openEnvelopeWithSurfaces(
  adk: CryptoKey,
  env: AnyEnvelope,
  surfaces: readonly E2eeSurface[],
  userId: string,
): Promise<unknown | null> {
  for (const surface of surfaces) {
    const opened = await decryptEnvelope(adk, env, surface, userId);
    if (opened != null) return opened;
  }
  return null;
}

// ── Per-graph content keys (T-371) ──────────────────────────────────────────
// A shared encrypted graph is sealed under its own random key (GCK) with an
// AAD bound to the graph. Every reader keeps its own copy of the GCK wrapped
// under its own ADK, so the server still never sees a usable key and nobody
// holds anybody else's account key. The wrapped copy seals the base64url form
// of the GCK, never the raw bytes of an extractable CryptoKey.

const GRAPH_E2EE_VERSION = 2;
const GRAPH_KIND = "graph" as const;

/** AAD for a per-graph envelope: binds ciphertext to surface and graph. */
function graphAad(surface: E2eeSurface, gid: string): string {
  return `v2|${surface}|${gid}`;
}

/** AAD for a wrapped graph key: binds the blob to its reader and its graph. */
function graphKeyAad(userId: string, gid: string): string {
  return `gk|v1|${userId}|${gid}`;
}

export interface WrappedGraphKey {
  v: 1;
  iv: string;
  ct: string;
}

/** A graph key wrapped to a reader's identity public key (T-373). The sender's
 *  ephemeral public key rides the blob, so the reader needs nothing else. */
export interface WrappedGraphKeyV2 {
  v: 2;
  /** Ephemeral ECDH public key of the sender, SPKI base64url. */
  epk: string;
  iv: string;
  ct: string;
}

/** A wrapped graph key in either shape: v1 under the reader's ADK, v2 under
 *  the reader's identity public key. */
export type AnyWrappedGraphKey = WrappedGraphKey | WrappedGraphKeyV2;

/** Shape gate for a wrapped graph key before the server stores it (same idea
 *  as isWrappedAdk: a client may not park arbitrary JSON in the column). */
export function isWrappedGraphKey(value: unknown): value is AnyWrappedGraphKey {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  if (typeof v.iv !== "string" || !/^[A-Za-z0-9_-]{8,64}$/.test(v.iv)) return false;
  if (typeof v.ct !== "string" || v.ct.length === 0 || v.ct.length > 512) return false;
  if (v.v === 1) return true;
  return v.v === 2 && isIdentityPublicKey(v.epk);
}

/** Seal a snapshot under a per-graph key. Same envelope shape as v1 plus the
 *  graph id, so a reader knows which key and which AAD to use. */
export async function encryptWithGraphKey(
  key: CryptoKey,
  data: unknown,
  gid: string,
  surface: E2eeSurface = "saved_graphs",
  snapshotVersion: number = SNAPSHOT_VERSION,
): Promise<GraphEnvelope> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_LEN));
  const pt = new TextEncoder().encode(JSON.stringify(data));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: ALG, iv, additionalData: new TextEncoder().encode(graphAad(surface, gid)) },
      key,
      pt,
    ),
  );
  return {
    e2ee: GRAPH_E2EE_VERSION,
    k: GRAPH_KIND,
    alg: "A256GCM",
    gid,
    dv: snapshotVersion,
    h: await canonicalHash(data),
    iv: b64u(iv),
    ct: b64u(ct),
  };
}

/** Open a v2 envelope with its graph key. Null on a wrong key, wrong graph or
 *  wrong surface (both ride the AAD), tampering, or a v1 blob. */
export async function decryptWithGraphKey(
  key: CryptoKey,
  env: AnyEnvelope,
  surface: E2eeSurface = "saved_graphs",
): Promise<unknown | null> {
  if (!isGraphEnvelope(env)) return null;
  try {
    const pt = new Uint8Array(
      await crypto.subtle.decrypt(
        {
          name: ALG,
          iv: decB64u(env.iv),
          additionalData: new TextEncoder().encode(graphAad(surface, env.gid)),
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

/** Wrap a graph key (its base64url form) under a reader's ADK. */
export async function wrapGraphKey(
  encodedKey: string,
  adk: CryptoKey,
  userId: string,
  gid: string,
): Promise<WrappedGraphKey> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_LEN));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      {
        name: ALG,
        iv,
        additionalData: new TextEncoder().encode(graphKeyAad(userId, gid)),
      },
      adk,
      new TextEncoder().encode(encodedKey),
    ),
  );
  return { v: 1, iv: b64u(iv), ct: b64u(ct) };
}

/** Unwrap a graph key with the reader's ADK. Null on a wrong key, a blob
 *  wrapped for another account or another graph, or a malformed payload. */
export async function unwrapGraphKey(
  adk: CryptoKey,
  wrapped: WrappedGraphKey,
  userId: string,
  gid: string,
): Promise<string | null> {
  if (!isWrappedGraphKey(wrapped)) return null;
  try {
    const pt = new Uint8Array(
      await crypto.subtle.decrypt(
        {
          name: ALG,
          iv: decB64u(wrapped.iv),
          additionalData: new TextEncoder().encode(graphKeyAad(userId, gid)),
        },
        adk,
        decB64u(wrapped.ct),
      ),
    );
    const encoded = new TextDecoder().decode(pt);
    return encoded.length > 0 ? encoded : null;
  } catch {
    return null;
  }
}

// ── Identity keys + member-wrapped graph keys (T-373) ───────────────────────
// Design A upgrade path for T-371. An account that shares encrypted graphs
// publishes an ECDH P-256 identity public key and keeps its private half
// wrapped under the ADK, so the server still stores only blobs it cannot open.
// An owner wraps a graph's content key to each member's public key: ephemeral
// ECDH → HKDF-SHA256 → AES-256-GCM. That takes the key out of the invite email
// and makes a real rekey on member removal possible (a fresh GCK for everyone
// who remains). v1 blobs (wrapped under the reader's ADK) keep opening.

const ECDH = "ECDH";
const CURVE = "P-256";

/** Wrapped identity private key, sealed under the account's ADK. */
export interface WrappedIdentityPrivate {
  v: 1;
  iv: string;
  ct: string;
}

/** Shape gate for a wrapped identity private key before the server stores it. */
export function isWrappedIdentityPrivate(value: unknown): value is WrappedIdentityPrivate {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    v.v === 1 &&
    typeof v.iv === "string" &&
    /^[A-Za-z0-9_-]{8,64}$/.test(v.iv) &&
    typeof v.ct === "string" &&
    v.ct.length > 0 &&
    v.ct.length <= 1024
  );
}

/** Shape gate for an identity public key: SPKI, base64url, P-256 (91 bytes). */
export function isIdentityPublicKey(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{80,200}$/.test(value);
}

/** AAD for a wrapped identity private key: one blob per account. */
function identityAad(userId: string): string {
  return `ik|v1|${userId}`;
}

/** AAD for a member-wrapped graph key: binds the blob to its reader and graph. */
function memberKeyAad(userId: string, gid: string): string {
  return `gk|v2|${userId}|${gid}`;
}

/** Fresh account identity keypair. The public half is SPKI base64url (safe to
 *  publish). The private half is returned extractable so it can be wrapped at
 *  once; nothing else should hold it. */
export async function generateIdentityKey(): Promise<{
  publicKey: string;
  privateKey: CryptoKey;
}> {
  const pair = (await crypto.subtle.generateKey(
    { name: ECDH, namedCurve: CURVE },
    true,
    ["deriveBits"],
  )) as CryptoKeyPair;
  const spki = new Uint8Array(await crypto.subtle.exportKey("spki", pair.publicKey));
  return { publicKey: b64u(spki), privateKey: pair.privateKey };
}

/** Seal the identity private key under the account's ADK. */
export async function wrapIdentityPrivate(
  privateKey: CryptoKey,
  adk: CryptoKey,
  userId: string,
): Promise<WrappedIdentityPrivate> {
  const pkcs8 = await crypto.subtle.exportKey("pkcs8", privateKey);
  const iv = crypto.getRandomValues(new Uint8Array(IV_LEN));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: ALG, iv, additionalData: new TextEncoder().encode(identityAad(userId)) },
      adk,
      pkcs8,
    ),
  );
  return { v: 1, iv: b64u(iv), ct: b64u(ct) };
}

/** Open a wrapped identity private key with the ADK. The key comes back
 *  non-extractable: unwrapping a graph key only ever needs deriveBits. */
export async function unwrapIdentityPrivate(
  wrapped: WrappedIdentityPrivate,
  adk: CryptoKey,
  userId: string,
): Promise<CryptoKey | null> {
  if (!isWrappedIdentityPrivate(wrapped)) return null;
  try {
    const pkcs8 = await crypto.subtle.decrypt(
      {
        name: ALG,
        iv: decB64u(wrapped.iv),
        additionalData: new TextEncoder().encode(identityAad(userId)),
      },
      adk,
      decB64u(wrapped.ct),
    );
    return await crypto.subtle.importKey(
      "pkcs8",
      pkcs8,
      { name: ECDH, namedCurve: CURVE },
      false,
      ["deriveBits"],
    );
  } catch {
    return null;
  }
}

/** HKDF the ECDH shared secret into the AES-GCM key that seals one graph key. */
async function memberWrapKey(
  shared: ArrayBuffer,
  userId: string,
  gid: string,
): Promise<CryptoKey> {
  const ikm = await crypto.subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: new TextEncoder().encode(gid),
      info: new TextEncoder().encode(`fewer-gck-v1|${userId}|${gid}`),
    },
    ikm,
    { name: ALG, length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** Wrap a graph key (its base64url form) to a reader's identity public key. */
export async function wrapGraphKeyForMember(
  encodedKey: string,
  publicKey: string,
  userId: string,
  gid: string,
): Promise<WrappedGraphKeyV2> {
  if (!isIdentityPublicKey(publicKey)) throw new Error("Invalid identity public key");
  const recipient = await crypto.subtle.importKey(
    "spki",
    decB64u(publicKey),
    { name: ECDH, namedCurve: CURVE },
    true,
    [],
  );
  const ephemeral = (await crypto.subtle.generateKey(
    { name: ECDH, namedCurve: CURVE },
    true,
    ["deriveBits"],
  )) as CryptoKeyPair;
  const shared = await crypto.subtle.deriveBits(
    { name: ECDH, public: recipient },
    ephemeral.privateKey,
    256,
  );
  const key = await memberWrapKey(shared, userId, gid);
  const iv = crypto.getRandomValues(new Uint8Array(IV_LEN));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: ALG, iv, additionalData: new TextEncoder().encode(memberKeyAad(userId, gid)) },
      key,
      new TextEncoder().encode(encodedKey),
    ),
  );
  const epk = new Uint8Array(await crypto.subtle.exportKey("spki", ephemeral.publicKey));
  return { v: 2, epk: b64u(epk), iv: b64u(iv), ct: b64u(ct) };
}

/** Open a member-wrapped graph key with the reader's identity private key.
 *  Null on a wrong reader, a wrong graph, a tampered blob, or a v1 blob. */
export async function unwrapGraphKeyWithIdentity(
  privateKey: CryptoKey,
  wrapped: AnyWrappedGraphKey,
  userId: string,
  gid: string,
): Promise<string | null> {
  if (!isWrappedGraphKey(wrapped) || wrapped.v !== 2) return null;
  try {
    const epk = await crypto.subtle.importKey(
      "spki",
      decB64u(wrapped.epk),
      { name: ECDH, namedCurve: CURVE },
      true,
      [],
    );
    const shared = await crypto.subtle.deriveBits({ name: ECDH, public: epk }, privateKey, 256);
    const key = await memberWrapKey(shared, userId, gid);
    const pt = await crypto.subtle.decrypt(
      {
        name: ALG,
        iv: decB64u(wrapped.iv),
        additionalData: new TextEncoder().encode(memberKeyAad(userId, gid)),
      },
      key,
      decB64u(wrapped.ct),
    );
    const encoded = new TextDecoder().decode(pt);
    return encoded.length > 0 ? encoded : null;
  } catch {
    return null;
  }
}

