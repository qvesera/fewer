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
  generateShareKey,
  importShareKey,
  isWrappedGraphKey,
  unwrapGraphKey,
  wrapGraphKey,
  type E2eeSurface,
  type WrappedGraphKey,
} from "./e2ee";

/** What a graph-key helper needs from the session (passed in, so this module
 *  and e2eeKeys.ts do not import each other). */
export interface KeySession {
  adk: CryptoKey | null;
  userId: string | null;
}

const cache = new Map<string, CryptoKey>();
const encodedCache = new Map<string, string>();

/** Test hook: drop every cached graph key. */
export function resetGraphKeyCache(): void {
  cache.clear();
  encodedCache.clear();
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

async function getWrapped(gid: string): Promise<WrappedGraphKey | null> {
  try {
    const res = await fetch(`/api/graphs/${gid}/keys`);
    if (!res.ok) return null;
    const json = await res.json();
    return isWrappedGraphKey(json.wrapped_key) ? (json.wrapped_key as WrappedGraphKey) : null;
  } catch {
    return null;
  }
}

async function putWrapped(gid: string, wrapped: WrappedGraphKey): Promise<void> {
  const res = await fetch(`/api/graphs/${gid}/keys`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ wrapped_key: wrapped }),
  });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new Error(json.error || `Could not store the graph key (${res.status})`);
  }
}

/** The encoded GCK for a graph for this session, or null when this account has
 *  no copy (or is locked). Needs the ADK: only a wrapped copy is stored. */
export async function graphKeyEncoded(gid: string, session: KeySession): Promise<string | null> {
  const hit = encodedCache.get(gid);
  if (hit) return hit;
  const { adk, userId } = session;
  if (!adk || !userId) return null;
  const wrapped = await getWrapped(gid);
  if (!wrapped) return null;
  const encoded = await unwrapGraphKey(adk, wrapped, userId, gid);
  if (!encoded) return null;
  encodedCache.set(gid, encoded);
  const key = await importShareKey(encoded);
  if (key) cache.set(gid, key);
  return encoded;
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

