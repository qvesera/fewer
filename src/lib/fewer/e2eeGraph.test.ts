import { test, expect } from "bun:test";
import {
  decryptWithGraphKey,
  encryptWithGraphKey,
  generateAdk,
  generateShareKey,
  importShareKey,
  isEnvelope,
  isGraphEnvelope,
  isWrappedGraphKey,
  unwrapGraphKey,
  wrapGraphKey,
} from "./e2ee";

// Per-graph content keys (T-371): one ciphertext, one wrapped copy per reader.

const GID = "g1";
const OTHER_GID = "g2";
const data = { dataVersion: 2, nodes: [{ id: "n1" }], edges: [] };

async function ownerAndMember() {
  const ownerAdk = await generateAdk();
  const memberAdk = await generateAdk();
  const { key: gck, encoded } = await generateShareKey();
  return { ownerAdk, memberAdk, gck, encoded };
}

test("a v2 envelope opens with the graph key for its own graph and surface only", async () => {
  const { gck } = await ownerAndMember();
  const env = await encryptWithGraphKey(gck, data, GID);
  expect(isEnvelope(env)).toBe(true);
  expect(isGraphEnvelope(env)).toBe(true);
  expect(await decryptWithGraphKey(gck, env, "saved_graphs")).toEqual(data);
  // Wrong surface (rides the AAD).
  expect(await decryptWithGraphKey(gck, env, "graph_versions")).toBeNull();
  // A blob moved to another graph's row: the gid rides the AAD too.
  const moved = { ...env, gid: OTHER_GID };
  expect(await decryptWithGraphKey(gck, moved, "saved_graphs")).toBeNull();
  // Another graph key cannot open it.
  const { key: otherKey } = await generateShareKey();
  expect(await decryptWithGraphKey(otherKey, env, "saved_graphs")).toBeNull();
});

test("each reader keeps its own wrapped copy and both open the same envelope", async () => {
  const { ownerAdk, memberAdk, gck, encoded } = await ownerAndMember();
  const env = await encryptWithGraphKey(gck, data, GID);

  const ownerWrapped = await wrapGraphKey(encoded, ownerAdk, "owner", GID);
  const memberWrapped = await wrapGraphKey(encoded, memberAdk, "member", GID);
  expect(isWrappedGraphKey(ownerWrapped)).toBe(true);
  // The two blobs differ: different ADKs, different AADs.
  expect(ownerWrapped.ct).not.toBe(memberWrapped.ct);

  const ownerCopy = await unwrapGraphKey(ownerAdk, ownerWrapped, "owner", GID);
  const memberCopy = await unwrapGraphKey(memberAdk, memberWrapped, "member", GID);
  expect(ownerCopy).toBe(encoded);
  expect(memberCopy).toBe(encoded);
  expect(await decryptWithGraphKey((await importShareKey(memberCopy!))!, env)).toEqual(data);

  // A third account cannot unwrap either blob, and a blob is bound to its user
  // and its graph.
  const strangerAdk = await generateAdk();
  expect(await unwrapGraphKey(strangerAdk, memberWrapped, "member", GID)).toBeNull();
  expect(await unwrapGraphKey(memberAdk, memberWrapped, "someone-else", GID)).toBeNull();
  expect(await unwrapGraphKey(memberAdk, memberWrapped, "member", OTHER_GID)).toBeNull();
});

test("the account path refuses a v2 envelope and the share path stays v1-only", async () => {
  const { ownerAdk, gck } = await ownerAndMember();
  const env = await encryptWithGraphKey(gck, data, GID);
  const { decryptEnvelope } = await import("./e2ee");
  expect(await decryptEnvelope(ownerAdk, env, "saved_graphs", "owner")).toBeNull();
});

test("isWrappedGraphKey gates the value before the server stores it", () => {
  expect(isWrappedGraphKey({ v: 1, iv: "abcdefgh", ct: "AAAA" })).toBe(true);
  expect(isWrappedGraphKey({ v: 2, iv: "abcdefgh", ct: "AAAA" })).toBe(false);
  expect(isWrappedGraphKey({ v: 1, iv: "short", ct: "AAAA" })).toBe(false);
  expect(isWrappedGraphKey({ v: 1, iv: "abcdefgh", ct: "" })).toBe(false);
  expect(isWrappedGraphKey({ v: 1, iv: "abcdefgh", ct: "x".repeat(600) })).toBe(false);
  expect(isWrappedGraphKey(null)).toBe(false);
  expect(isWrappedGraphKey("nope")).toBe(false);
});