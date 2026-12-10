import { describe, expect, it } from "bun:test";
import {
  countNodes,
  galleryProps,
  galleryTextError,
  inviteContext,
  inviteEmailHtml,
  inviteEmailText,
  normalizeInvitedEmails,
  parseShareKey,
  parseShareMeta,
  shareResponseBody,
  shouldSendInvites,
  stripShareLocalPaths,
} from "./shareModel";

// The /api/share route's pure decisions: payload normalisation, static
// validation, invite-email composition and response shaping.

// ── Encrypted-share metadata (T-297) ───────────────────────────────────────

describe("parseShareMeta", () => {
  it("keeps an allowlisted category histogram, capped and sorted", () => {
    const meta = parseShareMeta({
      node_count: 42,
      gallery_category: "code",
      gallery_categories: { code: 10, bogus: 99, text: 3, config: -1 },
    });
    expect(meta.nodeCount).toBe(42);
    expect(meta.gallery_category).toBe("code");
    expect(meta.gallery_categories).toEqual({ code: 10, text: 3 });
  });

  it("drops an unknown primary category instead of storing it", () => {
    expect(parseShareMeta({ gallery_category: "<script>" }).gallery_category).toBeNull();
  });

  it("clamps a bogus node count", () => {
    expect(parseShareMeta({ node_count: 9e9 }).nodeCount).toBe(1_000_000);
    expect(parseShareMeta({ node_count: -5 }).nodeCount).toBe(0);
    expect(parseShareMeta({ node_count: "12" }).nodeCount).toBe(0);
  });

  it("caps the preview children and rejects dangerous text", () => {
    const meta = parseShareMeta({
      node_count: 3,
      gallery_preview: {
        root: "project",
        children: ["a", "b", "c", "d", "e", "f", "g", "h"],
      },
    });
    expect(meta.gallery_preview?.children).toHaveLength(6);
    expect(meta.gallery_preview?.nodeCount).toBe(3);

    const bad = parseShareMeta({ gallery_preview: { root: "ok", children: ["[object Object]"] } });
    expect(bad.gallery_preview?.children).toEqual([]);
    expect(parseShareMeta({ gallery_preview: { root: 42 } }).gallery_preview).toBeNull();
  });
});

describe("parseShareKey", () => {
  it("accepts a 32-byte base64url key and nothing else", () => {
    const key = "A".repeat(43);
    expect(parseShareKey(key)).toBe(key);
    expect(parseShareKey("A".repeat(42))).toBeNull();
    expect(parseShareKey("A".repeat(44))).toBeNull();
    expect(parseShareKey("not a key!")).toBeNull();
    expect(parseShareKey(null)).toBeNull();
  });
});

describe("normalizeInvitedEmails", () => {
  it("keeps string entries only, trimmed and lowercased", () => {
    expect(normalizeInvitedEmails(["  Ada@Example.ORG ", "Bob", "", 42, null])).toEqual([
      "ada@example.org",
      "bob",
    ]);
  });

  it("returns an empty list for a non-array", () => {
    expect(normalizeInvitedEmails("bob@example.org")).toEqual([]);
    expect(normalizeInvitedEmails(undefined)).toEqual([]);
  });

  it("does not deduplicate — the caller sends one invite per entry", () => {
    expect(normalizeInvitedEmails(["a@x.org", "A@X.ORG"])).toEqual(["a@x.org", "a@x.org"]);
  });
});

describe("countNodes", () => {
  it("counts the payload's node array", () => {
    expect(countNodes({ nodes: [1, 2, 3] })).toBe(3);
  });

  it("is 0 for unexpected shapes", () => {
    expect(countNodes({ nodes: "nope" })).toBe(0);
    expect(countNodes({})).toBe(0);
    expect(countNodes(null)).toBe(0);
    expect(countNodes(undefined)).toBe(0);
  });
});

describe("galleryTextError", () => {
  it("rejects broken tokens before they are stored", () => {
    expect(galleryTextError({ gallery_title: "[object Object]" })).toBe("Invalid gallery text");
    expect(galleryTextError({ gallery_description: "null" })).toBe("Invalid gallery text");
  });

  it("allows real text and absent fields", () => {
    expect(galleryTextError({ gallery_title: "My graph" })).toBeNull();
    expect(galleryTextError({})).toBeNull();
    expect(galleryTextError(null)).toBeNull();
  });
});

describe("galleryProps", () => {
  const body = { in_gallery: true, gallery_title: "  T  ", gallery_description: "d".repeat(600) };

  it("opts in only for owned public shares, capped at 200/500 chars", () => {
    expect(galleryProps(body, "public", "u1")).toEqual({
      in_gallery: true,
      gallery_title: "T",
      gallery_description: "d".repeat(500),
      author_name: null,
      author_username: null,
      gallery_category: null,
      gallery_categories: null,
      gallery_preview: null,
    });
  });

  it("stays out for guests, invite shares and missing opt-in", () => {
    const out = { in_gallery: false, gallery_title: null, gallery_description: null, author_name: null, author_username: null, gallery_category: null, gallery_categories: null, gallery_preview: null };
    expect(galleryProps(body, "public", null)).toEqual(out);
    expect(galleryProps(body, "invite", "u1")).toEqual(out);
    expect(galleryProps({}, "public", "u1")).toEqual(out);
    expect(galleryProps(null, "public", "u1")).toEqual(out);
  });
});

describe("inviteContext", () => {
  it("caps the graph name without trimming it and falls back per field", () => {
    expect(inviteContext({ name: "  G  " }, "me@x.org")).toEqual({ graphName: "  G  ", inviterEmail: "me@x.org" });
    expect(inviteContext({}, "me@x.org")).toEqual({ graphName: "a graph", inviterEmail: "me@x.org" });
    expect(inviteContext({}, undefined)).toEqual({ graphName: "a graph", inviterEmail: "a fewer user" });
    expect(inviteContext({ name: "x".repeat(300) }, undefined).graphName).toBe("x".repeat(200));
  });
});

describe("shouldSendInvites", () => {
  it("sends only for a fresh invite-only share with invitees", () => {
    expect(shouldSendInvites(false, "invite", ["a@b.c"])).toBe(true);
    expect(shouldSendInvites(true, "invite", ["a@b.c"])).toBe(false);
    expect(shouldSendInvites(false, "public", ["a@b.c"])).toBe(false);
    expect(shouldSendInvites(false, "invite", [])).toBe(false);
  });
});

describe("shareResponseBody", () => {
  const gallery = { in_gallery: true, gallery_title: "T", gallery_description: null, author_name: null, author_username: null, gallery_category: null, gallery_categories: null, gallery_preview: null };

  it("a reused share surfaces the stored gallery props", () => {
    expect(shareResponseBody("id1", "public", ["a@b.c"], gallery, true)).toEqual({
      id: "id1",
      access: "public",
      invited_emails: ["a@b.c"],
      in_gallery: true,
      gallery_title: "T",
      gallery_description: null,
      author_name: null,
      author_username: null,
      gallery_category: null,
      gallery_categories: null,
      gallery_preview: null,
    });
  });

  it("a fresh share reports only the link identity", () => {
    expect(shareResponseBody("id1", "public", ["a@b.c"], gallery, false)).toEqual({
      id: "id1",
      access: "public",
      invited_emails: ["a@b.c"],
    });
  });
});

describe("invite email bodies", () => {
  it("the text body embeds inviter, graph and token link", () => {
    expect(inviteEmailText("me@x.org", "My Graph", "https://app/#i:tok")).toBe(
      'me@x.org invited you to view "My Graph" on fewer.\n\nOpen the graph: https://app/#i:tok\n\nThis link is private: don\'t forward it.',
    );
  });

  it("the html body embeds the inviter and the token link", () => {
    const html = inviteEmailHtml("me@x.org", "G", "https://app/#i:t");
    expect(html).toContain("me@x.org");
    expect(html).toContain("https://app/#i:t");
  });

  it("the html body uses the email shell with correct branding", () => {
    const html = inviteEmailHtml("me@x.org", "G", "https://app/#i:t");
    expect(html).toContain("fewer");
    expect(html).toContain(".directory");
    expect(html).toContain("Interactive File &amp; System Graph Visualizer");
    expect(html).toContain("Open the graph");
    expect(html).toContain("font-weight:600");
  });
});

describe("stripShareLocalPaths (audit F-3)", () => {
  const node = (data: Record<string, unknown>) => ({ id: "n", type: "folder", position: { x: 0, y: 0 }, data });

  it("nulls the absolute localRootPath", () => {
    const out = stripShareLocalPaths({ nodes: [], edges: [], localRootPath: "/home/ada/proj" });
    expect(out.localRootPath).toBeNull();
  });

  it("leaves label-derived relative paths untouched", () => {
    const out = stripShareLocalPaths({
      nodes: [node({ label: "src", path: "proj/src", type: "folder" })],
      edges: [],
      localRootPath: "/home/ada/proj",
    });
    expect(out.nodes[0].data.path).toBe("proj/src");
  });

  it("relativizes an absolute node path against the stored root", () => {
    const out = stripShareLocalPaths({
      nodes: [node({ label: "lib", path: "/home/ada/proj/src/lib", type: "folder" })],
      edges: [],
      localRootPath: "/home/ada/proj",
    });
    expect(out.nodes[0].data.path).toBe("src/lib");
  });

  it("leaves an absolute path without a matching root alone", () => {
    const out = stripShareLocalPaths({
      nodes: [node({ label: "x", path: "/etc/hosts", type: "file" })],
      edges: [],
      localRootPath: null,
    });
    expect(out.nodes[0].data.path).toBe("/etc/hosts");
  });

  it("drops an absolute symlink.resolvedPath, keeps relative ones", () => {
    const out = stripShareLocalPaths({
      nodes: [
        node({ label: "a", path: "proj/a", type: "file", symlink: { target: "b", resolvedPath: "/home/ada/proj/b" } }),
        node({ label: "c", path: "proj/c", type: "file", symlink: { target: "d", resolvedPath: "proj/d" } }),
      ],
      edges: [],
      localRootPath: "/home/ada/proj",
    });
    const sym = (n: { data: Record<string, unknown> }) => n.data.symlink as Record<string, unknown>;
    expect(sym(out.nodes[0]).resolvedPath).toBeUndefined();
    expect(sym(out.nodes[1]).resolvedPath).toBe("proj/d");
  });

  it("relativizes Windows-style roots and paths", () => {
    const out = stripShareLocalPaths({
      nodes: [node({ label: "lib", path: "C:\\proj\\src\\lib", type: "folder" })],
      edges: [],
      localRootPath: "C:\\proj",
    });
    expect(out.nodes[0].data.path).toBe("src/lib");
  });

  it("passes non-object payloads through unchanged", () => {
    expect(stripShareLocalPaths(null)).toBeNull();
    expect(stripShareLocalPaths("x")).toBe("x");
    const arr = [1, 2];
    expect(stripShareLocalPaths(arr)).toBe(arr);
  });
});
