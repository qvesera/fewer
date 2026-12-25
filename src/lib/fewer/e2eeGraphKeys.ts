"use client";

/**
 * Per-graph content keys for shared encrypted graphs (T-282 / T-371).
 *
 * One random key per graph (GCK) seals the payload as a v2 envelope. Every
 * reader holds its own copy of the GCK wrapped under its own account data key
 * (`graph_keys`, server-blind); the owner's copy is the one that exists first,
 * and the invite email carries the encoded GCK so a member can wrap its own.
 *
 * An account with E2EE turned off has no ADK to wrap under: its copy of the GCK
 * stays in IndexedDB as a non-extractable CryptoKey (the same store idea as the
 * remembered ADK), so it works on that browser profile only and enabling E2EE
 * later makes it portable.
 */
import {
  decryptWithGraphKey,
  encryptWithGraphKey,
  generateIdentityKey,
  generateShareKey,
  importShareKey,
  isIdentityPublicKey,
  isWrappedGraphKey,
  isWrappedIdentityPrivate,
  unwrapGraphKey,
  unwrapGraphKeyWithIdentity,
  unwrapIdentityPrivate,
  wrapGraphKey,
  wrapGraphKeyForMember,
  wrapIdentityPrivate,
  type AnyWrappedGraphKey,
  type E2eeSurface,
  type WrappedGraphKeyV2,
  type WrappedIdentityPrivate,
} from "./e2ee";

/** What a graph-key helper needs from the session (passed in, so this module
 *  and e2eeKeys.ts do not import each other). */
export interface KeySession {
  adk: CryptoKey | null;
  userId: string | null;
}

const cache = new Map<string, CryptoKey>();
const encodedCache = new Map<string, string>();
/** Identity private keys, unwrapped once per session per account. */
const identityCache = new Map<string, CryptoKey>();

/** Test hook: drop every cached graph key (and identity key). */
export function resetGraphKeyCache(): void {
  cache.clear();
  encodedCache.clear();
  identityCache.clear();
}

// ── Device store (non-extractable CryptoKey, this browser profile only) ─────
const DB_NAME = "fewer-e2ee-graphs";
const STORE = "graph-keys";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbOp<T>(
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T | null> {
  if (typeof indexedDB === "undefined") return null;
  const db = await openDb();
  try {
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  } finally {
    db.close();
  }
}

async function rememberDeviceKey(gid: string, key: CryptoKey): Promise<void> {
  await idbOp("readwrite", (s) => s.put(key, gid));
}

async function recallDeviceKey(gid: string): Promise<CryptoKey | null> {
  const key = await idbOp<CryptoKey>("readonly", (s) => s.get(gid));
  return key && typeof key === "object" && "algorithm" in key ? key : null;
}

// ── Server round trips (wrapped copies only; opaque to the server) ──────────

async function getWrapped(gid: string): Promise<AnyWrappedGraphKey | null> {
  try {
    const res = await fetch(`/api/graphs/${gid}/keys`);
    if (!res.ok) return null;
    const json = await res.json();
    return isWrappedGraphKey(json.wrapped_key) ? (json.wrapped_key as AnyWrappedGraphKey) : null;
  } catch {
    return null;
  }
}

/** Store a wrapped copy; `userId` lets an owner write a member's row (T-373). */
async function putWrapped(
  gid: string,
  wrapped: AnyWrappedGraphKey,
  userId?: string,
): Promise<void> {
  const res = await fetch(`/api/graphs/${gid}/keys`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(userId ? { wrapped_key: wrapped, user_id: userId } : { wrapped_key: wrapped }),
  });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new Error(json.error || `Could not store the graph key (${res.status})`);
  }
}

/** The encoded GCK for a graph for this session, or null when this account has
 *  no copy (or is locked). Needs the ADK: a v1 blob unwraps under it, a v2 blob
 *  under the identity key the ADK wraps. */
export async function graphKeyEncoded(gid: string, session: KeySession): Promise<string | null> {
  const hit = encodedCache.get(gid);
  if (hit) return hit;
  const { adk, userId } = session;
  if (!adk || !userId) return null;
  const wrapped = await getWrapped(gid);
  if (!wrapped) return null;
  const encoded =
    wrapped.v === 1
      ? await unwrapGraphKey(adk, wrapped, userId, gid)
      : await unwrapWithIdentity(wrapped, userId, gid, session);
  if (!encoded) return null;
  encodedCache.set(gid, encoded);
  const key = await importShareKey(encoded);
  if (key) cache.set(gid, key);
  return encoded;
}

/** Unwrap a member-wrapped (v2) blob with this account's identity private key. */
async function unwrapWithIdentity(
  wrapped: WrappedGraphKeyV2,
  userId: string,
  gid: string,
  session: KeySession,
): Promise<string | null> {
  const privateKey = await identityPrivateKey(session);
  if (!privateKey) return null;
  return unwrapGraphKeyWithIdentity(privateKey, wrapped, userId, gid);
}

/** The graph key as a CryptoKey for decrypting: unwrapped with the ADK when
 *  there is one, else the device copy stored at accept time. */
export async function graphKeyCrypto(gid: string, session: KeySession): Promise<CryptoKey | null> {
  const hit = cache.get(gid);
  if (hit) return hit;
  const encoded = await graphKeyEncoded(gid, session);
  if (encoded) {
    const key = await importShareKey(encoded);
    if (key) cache.set(gid, key);
    return key;
  }
  const device = await recallDeviceKey(gid);
  if (device) cache.set(gid, device);
  return device;
}

/** Decrypt a v2 envelope under its graph key (tries each surface in order, for
 *  the same shape reason as the ADK path). */
export async function openGraphEnvelope(
  env: unknown,
  session: KeySession,
  surfaces: readonly E2eeSurface[],
): Promise<unknown | null> {
  const gid = (env as { gid?: unknown })?.gid;
  if (typeof gid !== "string") return null;
  const key = await graphKeyCrypto(gid, session);
  if (!key) return null;
  for (const surface of surfaces) {
    const opened = await decryptWithGraphKey(key, env as never, surface);
    if (opened != null) return opened;
  }
  return null;
}

/**
 * Owner, first membership share of an encrypted graph: make sure a GCK exists,
 * wrap it under the owner's ADK, store it, re-seal the graph under it and
 * return the encoded key for the invite link. The graph is saved again so the
 * row stops being ADK-sealed (lazy conversion, no bulk migration).
 */
export async function prepareSharedGraphKey(
  gid: string,
  name: string,
  data: unknown,
  session: KeySession,
): Promise<string> {
  const { adk, userId } = session;
  if (!adk || !userId) {
    throw new Error("Unlock end-to-end encryption before sharing an encrypted graph.");
  }
  let encoded = await graphKeyEncoded(gid, session);
  if (!encoded) {
    const made = await generateShareKey();
    encoded = made.encoded;
    await putWrapped(gid, await wrapGraphKey(encoded, adk, userId, gid));
    encodedCache.set(gid, encoded);
    cache.set(gid, made.key);
  }
  const key = cache.get(gid) ?? (await importShareKey(encoded));
  if (!key) throw new Error("Could not prepare the graph key.");
  const sealed = await encryptWithGraphKey(key, data, gid, "saved_graphs");
  const res = await fetch("/api/graphs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: gid, name, data: sealed }),
  });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new Error(json.error || `Could not seal the graph (${res.status})`);
  }
  return encoded;
}

/**
 * Member, on accepting an encrypted invite: keep the GCK carried by the invite
 * link. Wrapped under this account's ADK when it has one (so it follows the
 * account); otherwise remembered as a non-extractable CryptoKey on this device.
 */
export async function storeAcceptedGraphKey(
  gid: string,
  encoded: string,
  session: KeySession,
): Promise<void> {
  const key = await importShareKey(encoded);
  if (!key) return;
  cache.set(gid, key);
  encodedCache.set(gid, encoded);
  const { adk, userId } = session;
  if (adk && userId) {
    await putWrapped(gid, await wrapGraphKey(encoded, adk, userId, gid));
    return;
  }
  await rememberDeviceKey(gid, key);
}

// ── Identity keys and member-wrapped graph keys (T-373) ─────────────────────
// Design A: the owner wraps the graph's content key to each member's published
// identity public key, so the key never rides an invite email, and a removal
// can rotate it for the members who remain. The private half of the identity
// key is wrapped under the ADK and opened once per session.

interface IdentityResponse {
  public_key?: unknown;
  wrapped_private?: unknown;
}

async function getOwnIdentity(): Promise<{
  publicKey: string | null;
  wrappedPrivate: WrappedIdentityPrivate | null;
}> {
  try {
    const res = await fetch("/api/e2ee/identity");
    if (!res.ok) return { publicKey: null, wrappedPrivate: null };
    const json = (await res.json()) as IdentityResponse;
    return {
      publicKey: isIdentityPublicKey(json.public_key) ? json.public_key : null,
      wrappedPrivate: isWrappedIdentityPrivate(json.wrapped_private) ? json.wrapped_private : null,
    };
  } catch {
    return { publicKey: null, wrappedPrivate: null };
  }
}

async function putIdentity(
  publicKey: string,
  wrappedPrivate: WrappedIdentityPrivate,
): Promise<boolean> {
  try {
    const res = await fetch("/api/e2ee/identity", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ public_key: publicKey, wrapped_private: wrappedPrivate }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** This account's identity private key, unwrapped with the ADK, or null when
 *  the account has no identity key or is locked. */
export async function identityPrivateKey(session: KeySession): Promise<CryptoKey | null> {
  const { adk, userId } = session;
  if (!adk || !userId) return null;
  const hit = identityCache.get(userId);
  if (hit) return hit;
  const identity = await getOwnIdentity();
  if (!identity.wrappedPrivate) return null;
  const key = await unwrapIdentityPrivate(identity.wrappedPrivate, adk, userId);
  if (key) identityCache.set(userId, key);
  return key;
}

/**
 * Make sure this account has an identity keypair published: mints one on first
 * use, since an owner can only wrap a key to a public key it can read. Null
 * when the account is locked or the publish fails.
 */
export async function ensureIdentity(
  session: KeySession,
): Promise<{ publicKey: string; privateKey: CryptoKey } | null> {
  const { adk, userId } = session;
  if (!adk || !userId) return null;
  const identity = await getOwnIdentity();
  const cached = identityCache.get(userId);
  if (cached && identity.publicKey) return { publicKey: identity.publicKey, privateKey: cached };
  if (identity.publicKey && identity.wrappedPrivate) {
    const key = await unwrapIdentityPrivate(identity.wrappedPrivate, adk, userId);
    if (key) {
      identityCache.set(userId, key);
      return { publicKey: identity.publicKey, privateKey: key };
    }
  }
  const made = await generateIdentityKey();
  const wrapped = await wrapIdentityPrivate(made.privateKey, adk, userId);
  if (!(await putIdentity(made.publicKey, wrapped))) return null;
  identityCache.set(userId, made.privateKey);
  return { publicKey: made.publicKey, privateKey: made.privateKey };
}

interface MembersResponse {
  members?: { user_id?: unknown }[];
}

interface GraphKeysResponse {
  keys?: { user_id?: unknown; wrapped_key?: unknown }[];
}

interface PublicKeysResponse {
  public_keys?: Record<string, unknown>;
}

/** Account ids of a graph's members (the owner is not in this list unless the
 *  members API includes them; every caller filters the owner out anyway). */
async function listMemberIds(gid: string): Promise<string[]> {
  try {
    const res = await fetch(`/api/graphs/${gid}/members`);
    if (!res.ok) return [];
    const json = (await res.json()) as MembersResponse;
    return (json.members ?? [])
      .map((m) => m.user_id)
      .filter((id): id is string => typeof id === "string" && id.length > 0);
  } catch {
    return [];
  }
}

/** Published identity public keys for the given accounts (missing ones omitted). */
async function publishedPublicKeys(ids: readonly string[]): Promise<Record<string, string>> {
  if (ids.length === 0) return {};
  try {
    const res = await fetch(`/api/e2ee/identity?users=${encodeURIComponent(ids.join(","))}`);
    if (!res.ok) return {};
    const json = (await res.json()) as PublicKeysResponse;
    const out: Record<string, string> = {};
    for (const [id, key] of Object.entries(json.public_keys ?? {})) {
      if (isIdentityPublicKey(key)) out[id] = key;
    }
    return out;
  } catch {
    return {};
  }
}

async function readersWithKeys(gid: string): Promise<Set<string>> {
  try {
    const res = await fetch(`/api/graphs/${gid}/keys?all=1`);
    if (!res.ok) return new Set();
    const json = (await res.json()) as GraphKeysResponse;
    return new Set(
      (json.keys ?? [])
        .map((k) => k.user_id)
        .filter((v): v is string => typeof v === "string"),
    );
  } catch {
    return new Set();
  }
}

/**
 * Owner: wrap the graph's current key to every member who has no wrapped copy
 * yet (a member who just accepted an invite, or whose identity key was
 * published after the last pass). Members without a published identity key are
 * counted as skipped: nothing can be wrapped for them until they turn E2EE on.
 */
export async function wrapKeyForMembers(
  gid: string,
  encodedKey: string,
  session: KeySession,
): Promise<{ wrapped: number; skipped: number }> {
  const { adk, userId } = session;
  if (!adk || !userId) throw new Error("Unlock end-to-end encryption first.");
  const [members, haveKeys] = await Promise.all([listMemberIds(gid), readersWithKeys(gid)]);
  const missing = members.filter((id) => id !== userId && !haveKeys.has(id));
  if (missing.length === 0) return { wrapped: 0, skipped: 0 };
  const publics = await publishedPublicKeys(missing);
  let wrapped = 0;
  let skipped = 0;
  for (const id of missing) {
    const publicKey = publics[id];
    if (!publicKey) {
      skipped++;
      continue;
    }
    await putWrapped(gid, await wrapGraphKeyForMember(encodedKey, publicKey, id, gid), id);
    wrapped++;
  }
  return { wrapped, skipped };
}

/**
 * Owner, after a member is removed: rotate the graph key. A fresh GCK is
 * wrapped for the owner (under the ADK) and for every member who remains
 * (under their identity public key), then the graph is re-sealed under it in
 * one save. The removed member's row is gone (graph_members_drop_key) and the
 * old key no longer opens the payload, so their copy is worthless.
 *
 * Version rows keep the previous ciphertext and key generation: they stop
 * opening after a rotation, which is the point of rotating.
 */
export async function rekeySharedGraph(
  gid: string,
  name: string,
  plainData: unknown,
  session: KeySession,
): Promise<{ members: number; skipped: number }> {
  const { adk, userId } = session;
  if (!adk || !userId) throw new Error("Unlock end-to-end encryption before changing the key.");
  const made = await generateShareKey();
  await putWrapped(gid, await wrapGraphKey(made.encoded, adk, userId, gid));
  const members = (await listMemberIds(gid)).filter((id) => id !== userId);
  const publics = await publishedPublicKeys(members);
  let wrapped = 0;
  let skipped = 0;
  for (const id of members) {
    const publicKey = publics[id];
    if (!publicKey) {
      skipped++;
      continue;
    }
    await putWrapped(gid, await wrapGraphKeyForMember(made.encoded, publicKey, id, gid), id);
    wrapped++;
  }
  const sealed = await encryptWithGraphKey(made.key, plainData, gid, "saved_graphs");
  const res = await fetch("/api/graphs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: gid, name, data: sealed }),
  });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new Error(json.error || `Could not save the re-keyed graph (${res.status})`);
  }
  cache.set(gid, made.key);
  encodedCache.set(gid, made.encoded);
  return { members: wrapped, skipped };
}

