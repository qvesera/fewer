import { test, expect, beforeEach, afterEach } from "bun:test";
import {
  decryptWithGraphKey,
  generateAdk,
  generateIdentityKey,
  importShareKey,
  unwrapGraphKey,
  unwrapGraphKeyWithIdentity,
  unwrapIdentityPrivate,
  wrapIdentityPrivate,
  type AnyWrappedGraphKey,
} from "./e2ee";
import { rekeySharedGraph, resetGraphKeyCache, wrapKeyForMembers } from "./e2eeGraphKeys";

// Owner-side orchestration for T-373: wrapping a graph key to members and
// rotating it on removal. A stubbed fetch records what would reach the API.

const GID = "11111111-1111-1111-1111-111111111111";
const OWNER = "22222222-2222-2222-2222-222222222222";
const MEMBER = "33333333-3333-3333-3333-333333333333";
const NO_IDENTITY = "44444444-4444-4444-4444-444444444444";

interface Call {
  url: string;
  method: string;
  body: Record<string, unknown> | null;
}

const realFetch = globalThis.fetch;

async function stubApi(opts: {
  members: string[];
  existingKeys?: string[];
  publicKeys?: Record<string, string>;
  calls: Call[];
}) {
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const method = init?.method ?? "GET";
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    opts.calls.push({ url, method, body });
    const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200 });
    if (url.endsWith(`/api/graphs/${GID}/members`) && method === "GET") {
      return json({ members: opts.members.map((user_id) => ({ user_id, role: "viewer" })) });
    }
    if (url.includes(`/api/graphs/${GID}/keys?all=1`) && method === "GET") {
      return json({ keys: (opts.existingKeys ?? []).map((user_id) => ({ user_id, wrapped_key: {} })) });
    }
    if (url.startsWith("/api/e2ee/identity?users=") && method === "GET") {
      const asked = decodeURIComponent(url.split("users=")[1] ?? "").split(",");
      const out: Record<string, string> = {};
      for (const id of asked) {
        const key = (opts.publicKeys ?? {})[id];
        if (key) out[id] = key;
      }
      return json({ public_keys: out });
    }
    if (url.endsWith(`/api/graphs/${GID}/keys`) && method === "PUT") return json({ ok: true });
    if (url === "/api/graphs" && method === "POST") return json({ ok: true });
    return new Response(JSON.stringify({ error: `unexpected ${method} ${url}` }), { status: 404 });
  }) as typeof fetch;
}

beforeEach(() => resetGraphKeyCache());
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** Wrap `privateKey` under a fresh ADK and open it back, as the app does. */
async function usableIdentity(privateKey: CryptoKey, userId: string): Promise<CryptoKey> {
  const adk = await generateAdk();
  const wrapped = await wrapIdentityPrivate(privateKey, adk, userId);
  const opened = await unwrapIdentityPrivate(wrapped, adk, userId);
  if (!opened) throw new Error("identity key did not open");
  return opened;
}

test("wrapKeyForMembers wraps for members with an identity key and skips the rest", async () => {
  const calls: Call[] = [];
  const ownerAdk = await generateAdk();
  const memberId = await generateIdentityKey();
  const memberPrivate = await usableIdentity(memberId.privateKey, MEMBER);
  await stubApi({
    members: [OWNER, MEMBER, NO_IDENTITY],
    publicKeys: { [MEMBER]: memberId.publicKey },
    calls,
  });

  const encoded = "A".repeat(43);
  const result = await wrapKeyForMembers(GID, encoded, { adk: ownerAdk, userId: OWNER });
  expect(result).toEqual({ wrapped: 1, skipped: 1 });

  const puts = calls.filter((c) => c.method === "PUT");
  expect(puts).toHaveLength(1);
  expect(puts[0].body?.user_id).toBe(MEMBER);
  const blob = puts[0].body?.wrapped_key as AnyWrappedGraphKey;
  expect(blob.v).toBe(2);
  expect(await unwrapGraphKeyWithIdentity(memberPrivate, blob, MEMBER, GID)).toBe(encoded);
});

test("wrapKeyForMembers is a no-op when every member already has a copy", async () => {
  const calls: Call[] = [];
  const ownerAdk = await generateAdk();
  await stubApi({ members: [OWNER, MEMBER], existingKeys: [MEMBER], calls });
  const result = await wrapKeyForMembers(GID, "A".repeat(43), { adk: ownerAdk, userId: OWNER });
  expect(result).toEqual({ wrapped: 0, skipped: 0 });
  expect(calls.filter((c) => c.method === "PUT")).toHaveLength(0);
});

test("rekeySharedGraph rotates the key for the owner and the remaining members", async () => {
  const calls: Call[] = [];
  const ownerAdk = await generateAdk();
  const memberId = await generateIdentityKey();
  const memberPrivate = await usableIdentity(memberId.privateKey, MEMBER);
  await stubApi({
    members: [OWNER, MEMBER],
    publicKeys: { [MEMBER]: memberId.publicKey },
    calls,
  });

  const plain = { dataVersion: 2, nodes: [{ id: "n1" }], edges: [] };
  const result = await rekeySharedGraph(GID, "Shared", plain, { adk: ownerAdk, userId: OWNER });
  expect(result).toEqual({ members: 1, skipped: 0 });

  const puts = calls.filter((c) => c.method === "PUT");
  const own = puts.find((c) => !c.body?.user_id);
  const forMember = puts.find((c) => c.body?.user_id === MEMBER);
  expect(own).toBeDefined();
  expect(forMember).toBeDefined();

  // The owner's copy is ADK-wrapped, the member's is identity-wrapped, and both
  // open the same fresh graph key.
  const ownBlob = own!.body!.wrapped_key as AnyWrappedGraphKey;
  expect(ownBlob.v).toBe(1);
  if (ownBlob.v !== 1) throw new Error("owner copy must be ADK-wrapped");
  const ownerEncoded = await unwrapGraphKey(ownerAdk, ownBlob, OWNER, GID);
  expect(ownerEncoded).toBeTruthy();
  const memberEncoded = await unwrapGraphKeyWithIdentity(
    memberPrivate,
    forMember!.body!.wrapped_key as AnyWrappedGraphKey,
    MEMBER,
    GID,
  );
  expect(memberEncoded).toBe(ownerEncoded);

  // The re-sealed graph is a v2 envelope under that key, and it opens to the
  // plaintext the owner handed over.
  const post = calls.find((c) => c.url === "/api/graphs" && c.method === "POST");
  const sealed = post?.body?.data as { e2ee?: number } | undefined;
  expect(sealed?.e2ee).toBe(2);
  const key = await importShareKey(memberEncoded!);
  expect(await decryptWithGraphKey(key!, sealed as never, "saved_graphs")).toEqual(plain);
});
