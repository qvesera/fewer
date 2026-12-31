import { describe, expect, test } from "bun:test";
import {
  MEMBER_ROLES,
  canSaveShared,
  isMemberInviteHash,
  memberDisplayName,
  memberInviteEmailHtml,
  memberInviteEmailText,
  memberInviteLink,
  memberRole,
  normalizeMemberEmail,
  parseMemberInvite,
  parseMemberInviteHash,
  roleLabel,
  sharedSaveOptionLabel,
} from "./memberModel";

// Pure decisions of the graph-membership API and UI (T-369).

describe("member email and role", () => {
  test("normalises and rejects unusable addresses", () => {
    expect(normalizeMemberEmail("  Ada@Example.COM ")).toBe("ada@example.com");
    expect(normalizeMemberEmail("not-an-email")).toBeNull();
    expect(normalizeMemberEmail("")).toBeNull();
    expect(normalizeMemberEmail(null)).toBeNull();
    expect(normalizeMemberEmail(42)).toBeNull();
  });

  test("accepts only viewer or editor", () => {
    expect(memberRole("viewer")).toBe("viewer");
    expect(memberRole("editor")).toBe("editor");
    expect(memberRole("owner")).toBeNull();
    expect(memberRole(undefined)).toBeNull();
    expect(MEMBER_ROLES).toEqual(["viewer", "editor"]);
  });

  test("role labels are the words the UI shows", () => {
    expect(roleLabel("viewer")).toBe("Viewer");
    expect(roleLabel("editor")).toBe("Editor");
  });
});

describe("shared graph helpers (T-370)", () => {
  test("only an editor may save back over a shared graph", () => {
    expect(canSaveShared("editor")).toBe(true);
    expect(canSaveShared("viewer")).toBe(false);
    expect(canSaveShared(null)).toBe(false);
    expect(canSaveShared(undefined)).toBe(false);
  });

  test("the save destination names the graph and its owner", () => {
    expect(sharedSaveOptionLabel("Roadmap", "Ada")).toBe("Update “Roadmap” (shared by Ada)");
  });

  test("a member row falls back to a short id label", () => {
    expect(memberDisplayName("12345678-90ab-cdef-1234-567890abcdef")).toBe("Member 12345678");
  });
});

describe("member invite hash", () => {
  test("builds a gm: link on the app path with or without a trailing slash on the origin", () => {
    expect(memberInviteLink("https://fewer.app", "tok")).toBe("https://fewer.app/app#gm:tok");
    expect(memberInviteLink("https://fewer.app/", "tok")).toBe("https://fewer.app/app#gm:tok");
  });

  test("parses only gm: hashes and leaves share hashes alone", () => {
    expect(isMemberInviteHash("gm:abc")).toBe(true);
    expect(isMemberInviteHash("i:abc")).toBe(false);
    expect(isMemberInviteHash("s:abc")).toBe(false);
    expect(parseMemberInviteHash("gm:abc123")).toBe("abc123");
    expect(parseMemberInviteHash("gm:")).toBeNull();
    expect(parseMemberInviteHash("i:abc123")).toBeNull();
    expect(parseMemberInviteHash("s:abc123")).toBeNull();
  });

  test("decodes a percent-encoded token", () => {
    const token = "a/b+c=";
    const link = memberInviteLink("https://fewer.app", token);
    expect(parseMemberInviteHash(link.split("#")[1]!)).toBe(token);
  });

  test("an encrypted invite carries the graph key after a second colon (T-371)", () => {
    const link = memberInviteLink("https://fewer.app", "tok", "GRAPHKEY_-123");
    expect(link).toBe("https://fewer.app/app#gm:tok:GRAPHKEY_-123");
    const parsed = parseMemberInvite(link.split("#")[1]!);
    expect(parsed).toEqual({ token: "tok", key: "GRAPHKEY_-123" });
    expect(parseMemberInvite("gm:tok")).toEqual({ token: "tok", key: null });
    expect(parseMemberInvite("gm:")).toBeNull();
    expect(parseMemberInvite("i:tok")).toBeNull();
  });
});

describe("member invite email", () => {
  test("names the inviter, the graph, the role and the link in both bodies", () => {
    const link = "https://fewer.app/#gm:tok";
    const html = memberInviteEmailHtml("ada@x.com", "Roadmap", "editor", link);
    const text = memberInviteEmailText("ada@x.com", "Roadmap", "editor", link);
    for (const body of [html, text]) {
      expect(body).toContain("ada@x.com");
      expect(body).toContain("Roadmap");
      expect(body).toContain("Editor");
      expect(body).toContain(link);
    }
  });

  test("a viewer invite says Viewer, not Editor", () => {
    const text = memberInviteEmailText("ada@x.com", "Roadmap", "viewer", "https://fewer.app/#gm:tok");
    expect(text).toContain("Viewer");
    expect(text).not.toContain("Editor");
  });
});