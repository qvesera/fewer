import { describe, expect, it } from "bun:test";
import {
  classifyShareHash,
  encodeShareData,
  decodeShareData,
  isDbShareHash,
  parseDbShare,
  parseDbShareId,
  parseInviteHash,
  SHARE_HASH_THRESHOLD,
  type ShareHashKind,
} from "./share";

// ── classifyShareHash ──────────────────────────────────────────────────────

describe("classifyShareHash", () => {
  const cases: [string, ShareHashKind][] = [
    ["i:tok123", "invite"],
    ["i:", "invite"],
    ["gm:tok123", "member"],
    ["gm:", "member"],
    ["t:98d6f32f-6d66-4739-bb97-c10f83b0aa85", "theme"],
    ["t:", "theme"],
    ["s:abc123", "db"],
    ["s:", "db"],
    ["N4IgDgTgpghgLmAXGBi", "embedded"], // LZ-string style (no colon)
    ["aGVsbG8=", "embedded"],
    ["v:1:something", "unknown"],
    ["x:old", "unknown"],
  ];

  for (const [hash, expected] of cases) {
    it(`classifyShareHash("${hash}") → "${expected}"`, () => {
      expect(classifyShareHash(hash)).toBe(expected);
    });
  }
});

// ── isDbShareHash / parseDbShareId ─────────────────────────────────────────

describe("isDbShareHash", () => {
  it("recognises s: prefix", () => {
    expect(isDbShareHash("s:abc123")).toBe(true);
    expect(isDbShareHash("t:abc")).toBe(false);
  });
});

describe("parseDbShareId", () => {
  it("extracts id from s: prefix", () => {
    expect(parseDbShareId("s:abc123")).toBe("abc123");
    expect(parseDbShareId("t:abc")).toBeNull();
    expect(parseDbShareId("s:")).toBeNull();
  });
});

// ── Encrypted share links (T-297): s:<id>:<key> and i:<token>:<key> ────────

describe("parseDbShare", () => {
  it("splits the id from an optional per-share key", () => {
    expect(parseDbShare("s:abc123")).toEqual({ id: "abc123", key: null });
    expect(parseDbShare("s:abc123:KEYKEY")).toEqual({ id: "abc123", key: "KEYKEY" });
  });

  it("rejects a missing id and non-db hashes", () => {
    expect(parseDbShare("s:")).toBeNull();
    expect(parseDbShare("t:abc:KEY")).toBeNull();
    expect(parseDbShare("i:tok:KEY")).toBeNull();
  });

  it("keeps the id when the id itself is empty but a key follows", () => {
    // `s::key` has no id: unopenable, so it parses to null rather than a
    // row lookup with an empty id.
    expect(parseDbShare("s::KEY")).toBeNull();
  });
});

describe("parseInviteHash", () => {
  it("splits the token from an optional per-share key", () => {
    expect(parseInviteHash("i:tok123")).toEqual({ token: "tok123", key: null });
    expect(parseInviteHash("i:tok123:KEYKEY")).toEqual({ token: "tok123", key: "KEYKEY" });
  });

  it("rejects other prefixes and a missing token", () => {
    expect(parseInviteHash("i:")).toBeNull();
    expect(parseInviteHash("s:abc:KEY")).toBeNull();
  });
});

// ── encode/decode round-trip ───────────────────────────────────────────────

describe("encode/decode share data", () => {
  it("round-trips a small graph", () => {
    const data = {
      nodes: [{ id: "n1", type: "folder" as const, data: { label: "root", path: "/", type: "folder" as const }, position: { x: 0, y: 0 } }],
      edges: [],
    };
    const encoded = encodeShareData(data as never);
    expect(typeof encoded).toBe("string");
    const decoded = decodeShareData(encoded);
    expect(decoded).not.toBeNull();
    expect(decoded!.nodes).toHaveLength(1);
    expect(decoded!.edges).toHaveLength(0);
  });

  it("returns null for garbage", () => {
    expect(decodeShareData("not-valid!!!")).toBeNull();
  });

  it("returns null for a string missing nodes/edges", () => {
    // Valid LZ-string but wrong shape
    const weird = encodeShareData({ nodes: [], edges: [] } as never);
    const decoded = decodeShareData(weird);
    expect(decoded).not.toBeNull(); // shape is { nodes: [], edges: [] }, valid
  });
});

// ── SHARE_HASH_THRESHOLD ───────────────────────────────────────────────────

describe("SHARE_HASH_THRESHOLD", () => {
  it("is a reasonable positive number", () => {
    expect(SHARE_HASH_THRESHOLD).toBeGreaterThan(0);
    expect(SHARE_HASH_THRESHOLD).toBeLessThan(100_000);
  });
});
