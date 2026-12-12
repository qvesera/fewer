import { test, expect } from "bun:test";
import {
  encryptEnvelope,
  decryptEnvelope,
  openEnvelopeWithSurfaces,
  encryptWithKey,
  decryptWithKey,
  generateShareKey,
  importShareKey,
  isEnvelope,
  isWrappedAdk,
  generateAdk,
  deriveKek,
  wrapAdk,
  unwrapAdk,
  canonicalHash,
  passkeyEvalSalt,
  sealAdkWithSecret,
  openAdkWithSecret,
  type Envelope,
  type E2eeSurface,
} from "./e2ee";
import { SNAPSHOT_VERSION } from "./savedGraphs";

const PASS = "correct-horse-battery-staple";
const USER = "u1";
const SURFACE: E2eeSurface = "saved_graphs";

const data = {
  dataVersion: SNAPSHOT_VERSION,
  nodes: [{ id: "n1", type: "folder", position: { x: 1, y: 2 }, data: { label: "x" } }],
  edges: [],
  tags: [{ id: "t1", label: "tag", color: "#ff0000" }],
};

let kekAwaited: Awaited<ReturnType<typeof deriveKek>>;
deriveKek(PASS).then((k) => (kekAwaited = k));

async function kek(): Promise<CryptoKey> {
  if (!kekAwaited) kekAwaited = await deriveKek(PASS);
  return kekAwaited.kek;
}

async function sealed(): Promise<{ adk: CryptoKey; env: Envelope }> {
  const adk = await generateAdk();
  const env = await encryptEnvelope(adk, data, SURFACE, USER);
  return { adk, env };
}

test("isEnvelope accepts envelopes and rejects legacy plaintext", () => {
  expect(isEnvelope({ e2ee: 1, alg: "A256GCM", dv: 2, h: "h", iv: "i", ct: "c" })).toBe(true);
  expect(isEnvelope({ nodes: [], edges: [] })).toBe(false);
  expect(isEnvelope(null)).toBe(false);
});

test("encrypt/decrypt round trip", async () => {
  const { adk, env } = await sealed();
  expect(env.dv).toBe(SNAPSHOT_VERSION);
  expect(env.alg).toBe("A256GCM");
  const out = await decryptEnvelope(adk, env, SURFACE, USER);
  expect(out).toEqual(data);
});

test("wrong user cannot decrypt (AAD binds surface + account)", async () => {
  const { adk, env } = await sealed();
  expect(await decryptEnvelope(adk, env, SURFACE, "u2")).toBeNull();
  expect(await decryptEnvelope(adk, env, "graph_versions", USER)).toBeNull();
});

// T-326: the save flow seals a snapshot for `saved_graphs` and the version row
// stores that envelope verbatim, so restoring history must not insist on the
// `graph_versions` surface — that mismatch made every restore look "encrypted".
test("a version sealed for saved_graphs opens through the surface fallback", async () => {
  const { adk, env } = await sealed(); // sealed under SURFACE = saved_graphs
  expect(await decryptEnvelope(adk, env, "graph_versions", USER)).toBeNull();
  expect(await openEnvelopeWithSurfaces(adk, env, ["graph_versions", "saved_graphs"], USER)).toEqual(data);
  // No fallback in the list → still unreadable, and a wrong account stays closed.
  expect(await openEnvelopeWithSurfaces(adk, env, ["graph_versions"], USER)).toBeNull();
  expect(await openEnvelopeWithSurfaces(adk, env, ["graph_versions", "shared_graphs"], USER)).toBeNull();
  expect(await openEnvelopeWithSurfaces(adk, env, ["graph_versions", "saved_graphs"], "u2")).toBeNull();
});


test("tampered ciphertext is rejected", async () => {
  const { adk, env } = await sealed();
  const tampered: Envelope = { ...env, ct: env.ct === "a" ? "b" : "a" };
  expect(await decryptEnvelope(adk, tampered, SURFACE, USER)).toBeNull();
  const flipped: Envelope = {
    ...env,
    ct: String.fromCharCode(env.ct.charCodeAt(0) ^ 1) + env.ct.slice(1),
  };
  expect(await decryptEnvelope(adk, flipped, SURFACE, USER)).toBeNull();
});

test("unknown envelope version is rejected", async () => {
  const { adk, env } = await sealed();
  expect(await decryptEnvelope(adk, { ...env, e2ee: 2 } as unknown as Envelope, SURFACE, USER)).toBeNull();
  expect(await decryptEnvelope(adk, { ...env, alg: "A256CBC" } as unknown as Envelope, SURFACE, USER)).toBeNull();
});

test("wrong passphrase cannot unwrap ADK", async () => {
  const adk = await generateAdk();
  const wrapped = await wrapAdk(adk, await kek(), new Uint8Array(16), USER);
  const wrong = (await deriveKek("wrong-passphrase")).kek;
  expect(await unwrapAdk(wrong, wrapped, USER)).toBeNull();
  expect(await unwrapAdk(await kek(), wrapped, "u2")).toBeNull();
});

test("wrap/unwrap round trip then decrypt works", async () => {
  const { adk: adk1, env } = await sealed();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const wrapped = await wrapAdk(adk1, await kek(), salt, USER);
  const adk2 = await unwrapAdk(await kek(), wrapped, USER);
  expect(adk2).not.toBeNull();
  const out = await decryptEnvelope(adk2!, env, SURFACE, USER);
  expect(out).toEqual(data);
});

// ── Share keys (T-297): key-bound envelope, no account id in the AAD ───────

test("share key path: encrypt/decrypt round trip through the fragment key", async () => {
  const { key, encoded } = await generateShareKey();
  const env = await encryptWithKey(key, data);
  expect(isEnvelope(env)).toBe(true);
  expect(await decryptWithKey(key, env)).toEqual(data);

  // The viewer only has the base64url string from the URL fragment.
  const imported = await importShareKey(encoded);
  expect(imported).not.toBeNull();
  expect(await decryptWithKey(imported!, env)).toEqual(data);
});

test("share key path: wrong key and malformed encodings are rejected", async () => {
  const { key } = await generateShareKey();
  const env = await encryptWithKey(key, data);
  const other = await generateShareKey();
  expect(await decryptWithKey(other.key, env)).toBeNull();
  expect(await importShareKey("not-base64url-length")).toBeNull();
  expect(await importShareKey("A".repeat(44))).toBeNull(); // 33 bytes, not 32
});

test("an account-key envelope cannot be opened with a share key (AAD differs)", async () => {
  const adk = await generateAdk();
  const accountEnv = await encryptEnvelope(adk, data, SURFACE, USER);
  const { key } = await generateShareKey();
  expect(await decryptWithKey(key, accountEnv)).toBeNull();
});

test("canonical hash is stable under key reordering", async () => {
  const a = { b: 1, a: { z: 2, y: 1 } };
  const b = { a: { y: 1, z: 2 }, b: 1 };
  expect(await canonicalHash(a)).toBe(await canonicalHash(b));
  expect(await canonicalHash(a)).not.toBe(await canonicalHash({ b: 2, a: { z: 2, y: 1 } }));
});

// ── Passkey (WebAuthn PRF) path ────────────────────────────────────────────
// A 32-byte PRF output is simulated here; the WebAuthn call itself is browser
// I/O and cannot run in bun, but every step after it is pure WebCrypto.

test("passkey path: PRF secret seals and opens the ADK", async () => {
  const adk = await generateAdk();
  const secret = crypto.getRandomValues(new Uint8Array(32));
  const salt = await passkeyEvalSalt("cred-abc");
  const wrapped = await sealAdkWithSecret(adk, secret, salt, USER);
  expect(wrapped.kdf).toBe("HKDF-SHA256");

  const opened = await openAdkWithSecret(secret, wrapped, USER);
  expect(opened).not.toBeNull();
  // The recovered ADK is the same key: it decrypts a payload sealed with it.
  const env = await encryptEnvelope(adk, data, SURFACE, USER);
  expect(await decryptEnvelope(opened!, env, SURFACE, USER)).toEqual(data);
});

test("passkey path: wrong secret, wrong user and wrong kdf are rejected", async () => {
  const adk = await generateAdk();
  const secret = crypto.getRandomValues(new Uint8Array(32));
  const wrapped = await sealAdkWithSecret(adk, secret, await passkeyEvalSalt("c1"), USER);
  const other = crypto.getRandomValues(new Uint8Array(32));
  expect(await openAdkWithSecret(other, wrapped, USER)).toBeNull();
  expect(await openAdkWithSecret(secret, wrapped, "u2")).toBeNull();
  expect(
    await openAdkWithSecret(secret, { ...wrapped, kdf: "PBKDF2-SHA256" }, USER),
  ).toBeNull();
});

test("passkey eval salt is deterministic per credential, unique across credentials", async () => {
  const a = await passkeyEvalSalt("cred-a");
  const b = await passkeyEvalSalt("cred-a");
  const c = await passkeyEvalSalt("cred-b");
  expect(a.length).toBe(32);
  expect(Array.from(a)).toEqual(Array.from(b));
  expect(Array.from(a)).not.toEqual(Array.from(c));
});

test("isWrappedAdk accepts real blobs and rejects junk", async () => {
  const adk = await generateAdk();
  const { kek, salt } = await deriveKek("a-passphrase-for-the-test");
  const wrapped = await wrapAdk(adk, kek, salt, USER);
  expect(isWrappedAdk(wrapped)).toBe(true);
  expect(isWrappedAdk({ ...wrapped, ct: "" })).toBe(false);
  expect(isWrappedAdk({ ...wrapped, kdf: "MD5" })).toBe(false);
  expect(isWrappedAdk({ ...wrapped, salt: "not base64url!!" })).toBe(false);
  expect(isWrappedAdk({ nodes: [], edges: [] })).toBe(false);
  expect(isWrappedAdk(null)).toBe(false);
});
