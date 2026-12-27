"use client";

/**
 * Client-side E2EE key lifecycle: enable, unlock, lock, remember-on-device,
 * disable, plus the graph-payload helpers the data layer uses.
 *
 * The ADK never leaves this module unwrapped: it is a non-extractable
 * CryptoKey held in memory, optionally structured-cloned into IndexedDB so a
 * returning device skips the passphrase (a CryptoKey in IDB stays
 * non-extractable: there is no plaintext key at rest).
 */
import {
  decryptEnvelope,
  decryptWithGraphKey,
  deriveKek,
  encryptEnvelope,
  encryptWithGraphKey,
  generateAdk,
  isEnvelope,
  isGraphEnvelope,
  openAdkWithSecret,
  openEnvelopeWithSurfaces,
  unwrapAdk,
  wrapAdk,
  b64uToBytes,
  type E2eeSurface,
  type Envelope,
  type WrappedAdk,
} from "./e2ee";
import { ensureIdentity, graphKeyCrypto, openGraphEnvelope } from "./e2eeGraphKeys";

export const MIN_PASSPHRASE = 12;

// ── Recovery code (RFC 4648 base32, grouped for transcription) ──────────────
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
/** 32 raw bytes → 52 base32 chars. */
const RECOVERY_CHARS = 52;

/** Encode the ADK as a human-transcribable recovery code: XXXX-XXXX-… */
export function encodeRecoveryCode(raw: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of raw) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out.match(/.{1,4}/g)?.join("-") ?? out;
}

/** Decode a recovery code back to 32 raw ADK bytes. Null when malformed. */
export function decodeRecoveryCode(code: string): Uint8Array<ArrayBuffer> | null {
  const clean = code.replace(/[^A-Za-z2-7]/g, "").toUpperCase();
  if (clean.length !== RECOVERY_CHARS) return null;
  const out: Uint8Array<ArrayBuffer> = new Uint8Array(32);
  let bits = 0;
  let value = 0;
  let i = 0;
  for (const ch of clean) {
    const idx = B32.indexOf(ch);
    if (idx < 0) return null;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out[i++] = (value >>> (bits - 8)) & 255;
      bits -= 8;
    }
  }
  return i === 32 ? out : null;
}

/** Why a passphrase choice is unusable, or null when it is fine. */
export function passphraseProblem(passphrase: string, confirm: string): string | null {
  if (passphrase.length < MIN_PASSPHRASE) {
    return `Use at least ${MIN_PASSPHRASE} characters: this passphrase cannot be reset.`;
  }
  if (passphrase !== confirm) return "The two passphrases do not match.";
  if (new Set(passphrase).size < 4) return "Use a less repetitive passphrase.";
  return null;
}

/** Filename and body for a downloaded recovery code. Pure, so the file the
 *  user is told to keep is pinned by a test. */
export function recoveryCodeFile(code: string): { filename: string; text: string } {
  return {
    filename: "fewer-recovery-code.txt",
    text: [
      "fewer: end-to-end encryption recovery code",
      "",
      code,
      "",
      "Keep this file somewhere it cannot be lost with the device that holds your",
      "passphrase. It is the only way back into your encrypted saved graphs if you",
      "forget the passphrase, and fewer cannot reset either one.",
      "",
      "Enter it in Settings → Account → End-to-end encryption → Use a recovery code.",
      "",
    ].join("\n"),
  };
}

/** Save the recovery code as a .txt file (browser only). */
export function downloadRecoveryCode(code: string): void {
  if (typeof document === "undefined") return;
  const { filename, text } = recoveryCodeFile(code);
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

// ── Session state (tiny external store; useSyncExternalStore subscribes) ────
export type E2eeStatus = "unknown" | "disabled" | "locked" | "unlocked";

export interface E2eeState {
  status: E2eeStatus;
  userId: string | null;
  adk: CryptoKey | null;
  /** True when the ADK was recalled from IndexedDB on this device. */
  remembered: boolean;
}

let state: E2eeState = { status: "unknown", userId: null, adk: null, remembered: false };
const listeners = new Set<() => void>();

function setState(patch: Partial<E2eeState>): void {
  state = { ...state, ...patch };
  for (const fn of listeners) fn();
}

export function subscribeE2ee(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function e2eeState(): E2eeState {
  return state;
}

/** Current account data key, or null when locked/disabled. */
export function currentAdk(): CryptoKey | null {
  return state.adk;
}

// ── Remember on this device (IndexedDB, non-extractable CryptoKey) ──────────
// ponytail: one object store, no cache layer, a CryptoKey is structured-cloneable
// and stays non-extractable in IDB, so this stores no plaintext key material.
const DB_NAME = "fewer-e2ee";
const STORE = "device-keys";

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

async function idbRun<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  if (typeof indexedDB === "undefined") return null;
  const db = await openDb();
  try {
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

/** Persist the ADK for this browser profile (still non-extractable). */
export async function rememberAdk(userId: string, adk: CryptoKey): Promise<boolean> {
  if (typeof indexedDB === "undefined") return false; // no browser storage: session only
  try {
    await idbRun("readwrite", (s) => s.put(adk, userId));
    return true;
  } catch {
    return false; // private mode / quota, the passphrase still works
  }
}

/** Recover the remembered ADK for this account, if any. */
export async function recallAdk(userId: string): Promise<CryptoKey | null> {
  try {
    const key = await idbRun<CryptoKey>("readonly", (s) => s.get(userId));
    return key && typeof key === "object" && "algorithm" in key ? key : null;
  } catch {
    return null;
  }
}

/** Drop this device's remembered key. */
export async function forgetAdk(userId: string): Promise<void> {
  try {
    await idbRun("readwrite", (s) => s.delete(userId));
  } catch {
    /* nothing to forget */
  }
}

// ── Server round trips ─────────────────────────────────────────────────────
// The server stores only the wrapped blob plus a check envelope; both are
// opaque to it. RLS scopes the row to the signed-in user.

export interface KeysResponse {
  userId: string;
  wrapped_adk: WrappedAdk | null;
  /** Envelope of a known constant, sealed under the ADK, verifies a recovery
   *  code without any passphrase. Null for rows created before T-295. */
  adk_check: unknown;
}

async function jsonFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
  });
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
  return body as T;
}

/** Read the account's E2EE state and auto-unlock from this device if remembered.
 *  Concurrent callers share one round trip: two mounted components must not race
 *  each other into different answers. */
let refreshing: Promise<void> | null = null;

export function refreshE2ee(): Promise<void> {
  if (!refreshing) {
    refreshing = refreshE2eeOnce().finally(() => {
      refreshing = null;
    });
  }
  return refreshing;
}

async function refreshE2eeOnce(): Promise<void> {
  try {
    const { userId, wrapped_adk } = await jsonFetch<KeysResponse>("/api/e2ee/keys");
    if (!wrapped_adk) {
      setState({ status: "disabled", userId, adk: null, remembered: false });
      return;
    }
    const adk = await recallAdk(userId);
    setState({ status: adk ? "unlocked" : "locked", userId, adk, remembered: Boolean(adk) });
  } catch {
    setState({ status: "unknown", userId: null, adk: null, remembered: false });
  }
}

/** Unlock the session and keep the key on this device so a page refresh (or
 *  reopening fewer) stays unlocked. Unlocking is what a user expects to
 *  survive a refresh; locking it out of the session is Forget this device or
 *  the Remember switch, not a reload. A browser that refuses storage (private
 *  mode) still unlocks for the session and reports remembered: false. */
async function setUnlocked(userId: string, adk: CryptoKey): Promise<void> {
  const remembered = await rememberAdk(userId, adk);
  setState({ status: "unlocked", userId, adk, remembered });
}

/** Turn E2EE on. Returns the one-time recovery code (the ADK, base32). */
export async function enableE2ee(passphrase: string): Promise<string> {
  const { userId, wrapped_adk } = await jsonFetch<KeysResponse>("/api/e2ee/keys");
  if (wrapped_adk) throw new Error("Encryption is already on for this account.");
  const adk = await generateAdk();
  const { kek, salt } = await deriveKek(passphrase);
  const wrapped = await wrapAdk(adk, kek, salt, userId);
  const check = await encryptEnvelope(adk, { check: "fewer-adk-v1" }, "saved_graphs", userId);
  await jsonFetch("/api/e2ee/keys", {
    method: "PUT",
    body: JSON.stringify({ wrapped_adk: wrapped, adk_check: check }),
  });
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", adk));
  await setUnlocked(userId, adk);
  // Publish the account identity keypair (T-373) so an owner can wrap a shared
  // graph's key to this account. Best effort: a failure only delays that.
  await ensureIdentity({ adk, userId }).catch(() => null);
  return encodeRecoveryCode(raw);
}

/** Unlock with the passphrase. False on a wrong passphrase or tampered blob. */
export async function unlockE2ee(passphrase: string): Promise<boolean> {
  const { userId, wrapped_adk } = await jsonFetch<KeysResponse>("/api/e2ee/keys");
  if (!wrapped_adk) {
    setState({ status: "disabled", userId, adk: null, remembered: false });
    return false;
  }
  const { kek } = await deriveKek(passphrase, b64uToBytes(wrapped_adk.salt));
  const adk = await unwrapAdk(kek, wrapped_adk, userId);
  if (!adk) return false;
  await setUnlocked(userId, adk);
  return true;
}

/** Restore from a recovery code, verified against the stored check envelope so
 *  a mistyped code fails here instead of corrupting the next save. */
export async function unlockWithRecoveryCode(code: string): Promise<boolean> {
  const raw = decodeRecoveryCode(code);
  if (!raw) return false;
  const { userId, adk_check } = await jsonFetch<KeysResponse>("/api/e2ee/keys");
  const adk = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
  if (adk_check) {
    const ok = await decryptEnvelope(adk, adk_check as Envelope, "saved_graphs", userId);
    if (!ok) return false;
  }
  await setUnlocked(userId, adk);
  return true;
}

/** What "lock" means: the session drops the key. Whether *this browser profile*
 *  remembers it is a property of the profile, not of the session, so the flag
 *  stays truthful: a lock is undone by the next visit, "forget" is not. */
export function lockedState(current: E2eeState): E2eeState {
  return { ...current, status: current.userId ? "locked" : "unknown", adk: null };
}

/** What "forget this device" means: the remembered copy goes as well. */
export function forgottenState(current: E2eeState): E2eeState {
  return { ...lockedState(current), remembered: false };
}

/** Lock the session (memory only). A remembered device unlocks again on the
 *  next visit; use {@link forgetDevice} to end that too. */
export function lockE2ee(): void {
  setState(lockedState(state));
}

/**
 * Drop every piece of session state. Called when the signed-in account changes:
 * a key (or a stale "locked" flag) must never outlive the session that loaded
 * it, and a signed-out app must not claim an account is encrypted. A stale
 * `disabled` would let the next save write plaintext over ciphertext, and a
 * stale `unlocked` would hand one account's key to another.
 */
export function resetE2ee(): void {
  setState({ status: "unknown", userId: null, adk: null, remembered: false });
}

/** Keep the unlocked ADK on this browser profile. */
export async function rememberOnDevice(): Promise<boolean> {
  if (!state.adk || !state.userId) return false;
  const ok = await rememberAdk(state.userId, state.adk);
  setState({ remembered: ok });
  return ok;
}

/** Forget this browser profile's key **and** lock the session (the account key
 *  itself is unchanged). */
export async function forgetDevice(): Promise<void> {
  if (state.userId) await forgetAdk(state.userId);
  setState(forgottenState(state));
}

/** Turn E2EE off. Callers must decrypt every graph first, this only drops the
 *  key row, so skipping that step leaves unreadable rows behind. The identity
 *  keypair goes too (T-373): its private half was wrapped under the ADK that is
 *  going away, so it could never open again. Graph keys wrapped to it stop
 *  opening; the account repairs its own shared graphs by re-keying them. */
export async function disableE2ee(): Promise<void> {
  await jsonFetch("/api/e2ee/keys", { method: "DELETE" });
  await fetch("/api/e2ee/identity", { method: "DELETE" }).catch(() => null);
  if (state.userId) await forgetAdk(state.userId);
  setState({ status: "disabled", adk: null, remembered: false });
}

// ── Graph payload helpers (used by the saved-graphs data layer) ────────────

/** Encrypt a snapshot when unlocked; passthrough when E2EE is off, and when the
 *  payload is already an envelope (double-wrapping would make it unreadable to
 *  every future reader, including us).
 *
 *  A graph that has a per-graph key (shared with members, T-371) seals under
 *  that key instead of the account key, so every reader opens the same blob. */
export async function sealGraphData(
  data: unknown,
  surface: E2eeSurface = "saved_graphs",
  graphId?: string | null,
): Promise<unknown> {
  if (isEnvelope(data)) return data;
  const { adk, userId } = state;
  if (!adk || !userId) return data;
  if (graphId) {
    const graphKey = await graphKeyCrypto(graphId, { adk, userId });
    if (graphKey) return encryptWithGraphKey(graphKey, data, graphId, surface);
  }
  return encryptEnvelope(adk, data, surface, userId);
}

/** Decrypt an envelope; passthrough legacy plaintext. Null means "locked, ask
 *  the user to unlock": the payload exists but this session cannot read it. */
export async function openGraphData(
  data: unknown,
  surface: E2eeSurface = "saved_graphs",
): Promise<unknown | null> {
  if (!isEnvelope(data)) return data;
  if (isGraphEnvelope(data)) {
    const key = await graphKeyCrypto(data.gid, { adk: state.adk, userId: state.userId });
    return key ? decryptWithGraphKey(key, data, surface) : null;
  }
  const { adk, userId } = state;
  if (!adk || !userId) return null;
  return decryptEnvelope(adk, data, surface, userId);
}

/** Surfaces a version row can carry. The save flow seals the snapshot for
 *  `saved_graphs` and the version row stores that same envelope verbatim, so
 *  restore has to try its own surface first and fall back (T-326). */
export const VERSION_SURFACES: readonly E2eeSurface[] = ["graph_versions", "saved_graphs"];

/** Open a version-history snapshot. Refreshes the key state first when it is
 *  still unknown, so a remembered device does not report a readable version as
 *  encrypted just because the dialog mounted before the key fetch. */
export async function openVersionData(data: unknown): Promise<unknown | null> {
  if (!isEnvelope(data)) return data;
  if (state.status === "unknown") await refreshE2ee();
  if (isGraphEnvelope(data)) {
    return openGraphEnvelope(data, { adk: state.adk, userId: state.userId }, VERSION_SURFACES);
  }
  const { adk, userId } = state;
  if (!adk || !userId) return null;
  return openEnvelopeWithSurfaces(adk, data, VERSION_SURFACES, userId);
}

/**
 * Message for a snapshot that still reads as an envelope after openVersionData
 * returned null. While the account is locked, unlocking is the way in. Once
 * encryption has been turned off its key was discarded, so pointing at the
 * unlock setting would name a screen that no longer offers an unlock.
 */
export function versionRestoreError(status: E2eeStatus): string {
  return status === "disabled"
    ? "This snapshot was saved while encryption was on. Turning encryption off discarded its key, so it can no longer be opened."
    : "This version is encrypted. Unlock end-to-end encryption in Settings → Account to restore it.";
}


/** Adopt an ADK obtained out-of-band (passkey unlock) after checking it against
 *  the stored check envelope, so a mismatched key never silently takes over. */
export async function adoptAdk(adk: CryptoKey, userId: string): Promise<boolean> {
  const { adk_check } = await jsonFetch<KeysResponse>("/api/e2ee/keys");
  if (adk_check) {
    const ok = await decryptEnvelope(
      adk,
      adk_check as Envelope,
      "saved_graphs",
      userId,
    );
    if (!ok) return false;
  }
  await setUnlocked(userId, adk);
  return true;
}

/**
 * Adopt the account key from a passkey assertion obtained during **sign-in**
 * (T-303): find that credential's sealed blob, open it with the PRF secret from
 * the same gesture, and check it against `adk_check` before taking over, a
 * wrong key can never silently replace a working one.
 */
export async function adoptPasskeyAdk(
  credentialId: string,
  secret: Uint8Array<ArrayBuffer>,
  userId: string,
): Promise<boolean> {
  const { passkeys } = await jsonFetch<{ passkeys: { credential_id: string; wrapped_adk: WrappedAdk }[] }>(
    "/api/e2ee/passkeys",
  );
  const blob = passkeys.find((entry) => entry.credential_id === credentialId);
  if (!blob) return false;
  const adk = await openAdkWithSecret(secret, blob.wrapped_adk, userId);
  if (!adk) return false;
  return adoptAdk(adk, userId);
}

/**
 * Re-encrypt every saved graph (`seal`) or turn them back into plaintext
 * (`open`). Runs client-side because only the browser holds the key, the
 * server cannot do this pass. Per-graph failures are counted, not fatal.
 *
 * Trash is part of the pass: `GET /api/graphs` is the live list and `?trash=1`
 * the Trash, so a graph trashed while encrypted is decrypted too (and a trashed
 * plaintext graph gets sealed by `seal`). The list endpoints are owner-scoped
 * server-side, so a shared graph is never rewritten here.
 */
export async function rewrapAllGraphs(mode: "seal" | "open"): Promise<{ ok: number; failed: number }> {
  const graphs = await listOwnedGraphs();
  let ok = 0;
  let failed = 0;
  for (const graph of graphs) {
    try {
      const next =
        mode === "seal" ? await sealGraphData(graph.data, "saved_graphs", graph.id) : await openGraphData(graph.data);
      if (next == null) {
        failed++;
        continue;
      }
      if (next === graph.data) {
        ok++; // already in the target shape
        continue;
      }
      await jsonFetch("/api/graphs", {
        method: "POST",
        body: JSON.stringify({ id: graph.id, name: graph.name, data: next }),
      });
      ok++;
    } catch {
      failed++;
    }
  }
  return { ok, failed };
}

interface OwnedGraphRow {
  id: string;
  name: string;
  data: unknown;
}

/** Every saved graph the caller owns (live and Trash), deduped by id. A failed
 *  request throws: skipping a whole list would let the caller drop a key while
 *  rows it could not see stay encrypted. */
async function listOwnedGraphs(): Promise<OwnedGraphRow[]> {
  const rows: OwnedGraphRow[] = [];
  const seen = new Set<string>();
  for (const url of ["/api/graphs", "/api/graphs?trash=1"]) {
    const list = await jsonFetch<{ graphs?: unknown[] }>(url);
    for (const raw of Array.isArray(list.graphs) ? list.graphs : []) {
      const g = raw as { id?: unknown; name?: unknown; data?: unknown } | null;
      if (!g || typeof g.id !== "string" || seen.has(g.id)) continue;
      seen.add(g.id);
      rows.push({ id: g.id, name: typeof g.name === "string" ? g.name : "Untitled", data: g.data });
    }
  }
  return rows;
}

/** Version ids of one saved graph inside the caller's retention window. */
async function listVersionIds(gid: string): Promise<string[]> {
  const res = await fetch(`/api/graphs/${gid}/versions`);
  if (!res.ok) return [];
  const json = (await res.json().catch(() => ({}))) as { versions?: { id?: unknown }[] };
  return (Array.isArray(json.versions) ? json.versions : [])
    .map((v) => v?.id)
    .filter((id): id is string => typeof id === "string" && id.length > 0);
}

/**
 * Decrypt every encrypted version snapshot (live and Trash) back to plaintext.
 * Run before turning encryption off: a version row stores the save-time
 * envelope verbatim, so dropping the account key without this pass would leave
 * the whole history under a key that no longer exists.
 *
 * A snapshot sealed under an older per-graph key generation cannot open even
 * while unlocked; it is counted in `failed` and left in place (the restore
 * dialog now says it can no longer be opened instead of pointing at an unlock).
 */
export async function decryptAllVersions(): Promise<{ ok: number; failed: number }> {
  const graphs = await listOwnedGraphs();
  let ok = 0;
  let failed = 0;
  for (const graph of graphs) {
    let versionIds: string[];
    try {
      versionIds = await listVersionIds(graph.id);
    } catch {
      failed++;
      continue;
    }
    for (const versionId of versionIds) {
      try {
        const res = await fetch(`/api/graphs/${graph.id}/versions/${versionId}`);
        if (!res.ok) {
          failed++;
          continue;
        }
        const json = (await res.json()) as { version?: { data?: unknown } };
        const data = json.version?.data;
        if (!isEnvelope(data)) {
          ok++; // already plaintext
          continue;
        }
        const opened = await openVersionData(data);
        if (opened == null) {
          failed++;
          continue;
        }
        const rewrite = await fetch(`/api/graphs/${graph.id}/versions/${versionId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ data: opened }),
        });
        if (!rewrite.ok) {
          failed++;
          continue;
        }
        ok++;
      } catch {
        failed++;
      }
    }
  }
  return { ok, failed };
}