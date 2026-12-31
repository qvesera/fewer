import { test, expect } from "bun:test";
import {
  decryptWithGraphKey,
  encryptWithGraphKey,
  generateAdk,
  generateIdentityKey,
  generateShareKey,
  importShareKey,
  isIdentityPublicKey,
  isWrappedGraphKey,
  isWrappedIdentityPrivate,
  unwrapGraphKeyWithIdentity,
  unwrapIdentityPrivate,
  wrapGraphKeyForMember,
  wrapIdentityPrivate,
} from "./e2ee";

// Identity-key wrapping of per-graph content keys (T-373).

const GID = "g1";
const OTHER_GID = "g2";
const data = { dataVersion: 2, nodes: [{ id: "n1" }], edges: [] };

async function people() {
  const ownerAdk = await generateAdk();
  const memberAdk = await generateAdk();
  const ownerId = await generateIdentityKey();
  const memberId = await generateIdentityKey();
  return { ownerAdk, memberAdk, ownerId, memberId };
}

test("an identity private key only opens under its own account ADK", async () => {
  const { ownerAdk, memberAdk, ownerId } = await people();
  const wrapped = await wrapIdentityPrivate(ownerId.privateKey, ownerAdk, "owner");
  expect(isWrappedIdentityPrivate(wrapped)).toBe(true);

  const opened = await unwrapIdentityPrivate(wrapped, ownerAdk, "owner");
  expect(opened).not.toBeNull();
  // Another account's ADK, another user id (rides the AAD), tampering.
  expect(await unwrapIdentityPrivate(wrapped, memberAdk, "owner")).toBeNull();
  expect(await unwrapIdentityPrivate(wrapped, ownerAdk, "someone-else")).toBeNull();
  expect(
    await unwrapIdentityPrivate({ ...wrapped, ct: wrapped.ct.slice(0, 8) }, ownerAdk, "owner"),
  ).toBeNull();
  expect(await unwrapIdentityPrivate({ v: 2, iv: wrapped.iv, ct: wrapped.ct } as never, ownerAdk, "owner")).toBeNull();
});

test("a graph key wrapped to a member's public key opens for that member only", async () => {
  const { ownerId, memberId } = await people();
  const { key: gck, encoded } = await generateShareKey();
  const wrapped = await wrapGraphKeyForMember(encoded, memberId.publicKey, "member", GID);
  expect(isWrappedGraphKey(wrapped)).toBe(true);
  expect(wrapped.v).toBe(2);

  const memberAdk = await generateAdk();
  const memberPrivate = await unwrapIdentityPrivate(
    await wrapIdentityPrivate(memberId.privateKey, memberAdk, "member"),
    memberAdk,
    "member",
  );
  expect(memberPrivate).not.toBeNull();
  expect(await unwrapGraphKeyWithIdentity(memberPrivate!, wrapped, "member", GID)).toBe(encoded);

  // The owner's identity key is not the reader this blob was wrapped for.
  const ownerAdk = await generateAdk();
  const ownerPrivate = await unwrapIdentityPrivate(
    await wrapIdentityPrivate(ownerId.privateKey, ownerAdk, "owner"),
    ownerAdk,
    "owner",
  );
  expect(await unwrapGraphKeyWithIdentity(ownerPrivate!, wrapped, "owner", GID)).toBeNull();
  // Bound to the reader and to the graph.
  expect(await unwrapGraphKeyWithIdentity(memberPrivate!, wrapped, "someone-else", GID)).toBeNull();
  expect(await unwrapGraphKeyWithIdentity(memberPrivate!, wrapped, "member", OTHER_GID)).toBeNull();
  // Tampering fails to authenticate.
  const tampered = { ...wrapped, ct: wrapped.ct.slice(0, 10) + "AAAA" + wrapped.ct.slice(14) };
  expect(await unwrapGraphKeyWithIdentity(memberPrivate!, tampered, "member", GID)).toBeNull();

  const env = await encryptWithGraphKey(gck, data, GID);
  const opened = await unwrapGraphKeyWithIdentity(memberPrivate!, wrapped, "member", GID);
  expect(await decryptWithGraphKey((await importShareKey(opened!))!, env)).toEqual(data);
});

test("a member-wrapped blob is refused by the ADK unwrap path and vice versa", async () => {
  const { memberId } = await people();
  const { encoded } = await generateShareKey();
  const wrapped = await wrapGraphKeyForMember(encoded, memberId.publicKey, "member", GID);
  const adk = await generateAdk();
  const { unwrapGraphKey } = await import("./e2ee");
  expect(await unwrapGraphKey(adk, wrapped as never, "member", GID)).toBeNull();

  // A v1 blob (wrapped under an ADK) is not an identity-wrapped blob.
  const memberAdk = await generateAdk();
  const memberPrivate = await unwrapIdentityPrivate(
    await wrapIdentityPrivate(memberId.privateKey, memberAdk, "member"),
    memberAdk,
    "member",
  );
  const { wrapGraphKey } = await import("./e2ee");
  const v1 = await wrapGraphKey(encoded, memberAdk, "member", GID);
  expect(await unwrapGraphKeyWithIdentity(memberPrivate!, v1, "member", GID)).toBeNull();
});

test("shape gates: identity public key, wrapped identity private, both graph key versions", () => {
  expect(isIdentityPublicKey("A".repeat(91))).toBe(true);
  expect(isIdentityPublicKey("short")).toBe(false);
  expect(isIdentityPublicKey(null)).toBe(false);
  expect(isWrappedIdentityPrivate({ v: 1, iv: "abcdefgh", ct: "AAAA" })).toBe(true);
  expect(isWrappedIdentityPrivate({ v: 2, iv: "abcdefgh", ct: "AAAA" })).toBe(false);
  expect(isWrappedIdentityPrivate({ v: 1, iv: "abcdefgh", ct: "" })).toBe(false);
  expect(
    isWrappedGraphKey({ v: 2, epk: "A".repeat(91), iv: "abcdefgh", ct: "AAAA" }),
  ).toBe(true);
  // v2 without the ephemeral key is not a usable blob.
  expect(isWrappedGraphKey({ v: 2, iv: "abcdefgh", ct: "AAAA" })).toBe(false);
  expect(
    isWrappedGraphKey({ v: 2, epk: "bad", iv: "abcdefgh", ct: "AAAA" }),
  ).toBe(false);
});
