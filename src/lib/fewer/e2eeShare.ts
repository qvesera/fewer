"use client";

/**
 * Share-link payloads under E2EE (T-297).
 *
 * A share is encrypted with its own random key, not the account key: the key
 * rides the URL fragment (`#s:<id>:<key>`), browsers never send fragments to a
 * server, and revoking a share can never touch the account key. The server
 * stores an opaque envelope and validates the card metadata the client sends.
 */
import {
  decryptWithKey,
  encryptWithKey,
  generateShareKey,
  importShareKey,
  isEnvelope,
  isGraphEnvelope,
} from "./e2ee";
import { currentAdk } from "./e2eeKeys";

/** True when this session should encrypt share payloads (E2EE unlocked). */
export function shareEncryptionAvailable(): boolean {
  return currentAdk() !== null;
}

export interface SealedShare {
  /** Envelope for encrypted accounts, the original payload otherwise. */
  data: unknown;
  /** Base64url share key for the URL fragment (null when not encrypted). */
  key: string | null;
}

/** Encrypt a share payload under a fresh per-share key. */
export async function sealSharePayload(data: unknown): Promise<SealedShare> {
  if (!shareEncryptionAvailable()) return { data, key: null };
  let payload = data;
  if (isEnvelope(payload)) {
    // A v2 graph envelope (T-371) opens with the graph key this session holds,
    // so re-seal it under a fresh share key and keep the link self-contained. A
    // v1 account envelope cannot be handed out as is (unchanged behaviour).
    if (!isGraphEnvelope(payload)) return { data, key: null };
    const { openGraphData } = await import("./e2eeKeys");
    const opened = await openGraphData(payload);
    if (opened == null) return { data, key: null };
    payload = opened;
  }
  const { key, encoded } = await generateShareKey();
  return { data: await encryptWithKey(key, payload), key: encoded };
}

/** Open a share payload: plaintext passes through, an envelope needs the key
 *  from the link. Null means "cannot open" (missing or wrong key). */
export async function openSharePayload(data: unknown, key: string | null): Promise<unknown | null> {
  if (!isEnvelope(data)) return data;
  if (!key) return null;
  const imported = await importShareKey(key);
  if (!imported) return null;
  return decryptWithKey(imported, data);
}