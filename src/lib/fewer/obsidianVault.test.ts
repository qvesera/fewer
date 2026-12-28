import { describe, expect, test } from "bun:test";
import type { FewerNode, Tag } from "./types";
import {
  VAULT_NOTE_LIMITS,
  VAULT_SKIP_NAMES,
  applyVaultMetadata,
  effectiveVaultProfile,
  frontmatterAliases,
  frontmatterTags,
  isVaultNote,
  mergeTagRegistry,
  parseFrontmatterYaml,
  parseVaultNote,
  parseWikilinks,
  resolveVaultLinks,
  splitFrontmatter,
} from "./obsidianVault";

const note = (id: string, path: string): FewerNode =>
  ({
    id,
    type: "file",
    position: { x: 0, y: 0 },
    data: { label: path.split("/").pop() ?? path, path, type: "file" },
  }) as FewerNode;

describe("effectiveVaultProfile", () => {
  test("auto follows the walk's detection", () => {
    expect(effectiveVaultProfile("auto", true)).toBe("obsidian");
    expect(effectiveVaultProfile("auto", false)).toBe("generic");
  });

  test("an explicit choice wins over detection", () => {
    expect(effectiveVaultProfile("generic", true)).toBe("generic");
    expect(effectiveVaultProfile("obsidian", false)).toBe("obsidian");
  });
});

describe("vault constants", () => {
  test("the skip names are the app config and the trash", () => {
    expect([...VAULT_SKIP_NAMES].sort()).toEqual([".obsidian", ".trash"]);
  });

  test("only markdown files are notes", () => {
    expect(isVaultNote("Foo.md")).toBe(true);
    expect(isVaultNote("Foo.MD")).toBe(true);
    expect(isVaultNote("Foo.mdx")).toBe(false);
    expect(isVaultNote("Foo.canvas")).toBe(false);
  });

  test("the read caps are the documented numbers", () => {
    expect(VAULT_NOTE_LIMITS).toEqual({
      maxNoteBytes: 1_000_000,
      maxNotes: 2000,
      maxTotalBytes: 16_000_000,
    });
  });
});

describe("frontmatter", () => {
  test("splits the block off the body", () => {
    const { data, body } = splitFrontmatter("---\ntags: [a]\n---\nBody text\n");
    expect(data).toEqual({ tags: ["a"] });
    expect(body).toBe("Body text\n");
  });

  test("a note without frontmatter is all body", () => {
    const { data, body } = splitFrontmatter("# Title\n");
    expect(data).toEqual({});
    expect(body).toBe("# Title\n");
  });

  test("an unterminated block is not frontmatter", () => {
    const { data, body } = splitFrontmatter("---\ntags: [a]\n");
    expect(data).toEqual({});
    expect(body).toContain("tags: [a]");
  });

  test("`...` closes the block too", () => {
    expect(splitFrontmatter("---\ntags: [a]\n...\nbody").data).toEqual({ tags: ["a"] });
  });

  test("reads block lists and comments", () => {
    const data = parseFrontmatterYaml(
      ["# a comment", "tags:", "  - alpha", "  - beta", "title: Hello"].join("\n"),
    );
    expect(data).toEqual({ tags: ["alpha", "beta"], title: "Hello" });
  });

  test("quoted values lose their quotes", () => {
    expect(parseFrontmatterYaml("title: \"My Note\"\nalias: 'A name'")).toEqual({
      title: "My Note",
      alias: "A name",
    });
  });

  test("tags accept a list, a scalar, and a leading #", () => {
    expect(frontmatterTags({ tags: ["#one", "two"] })).toEqual(["one", "two"]);
    expect(frontmatterTags({ tags: "one, two" })).toEqual(["one", "two"]);
    expect(frontmatterTags({ tags: "one two" })).toEqual(["one", "two"]);
    expect(frontmatterTags({ tag: "solo" })).toEqual(["solo"]);
  });

  test("tags dedupe case-insensitively, first spelling wins", () => {
    expect(frontmatterTags({ tags: ["Project", "project", "PROJECT"] })).toEqual(["Project"]);
  });

  test("nested tags are kept as written", () => {
    expect(frontmatterTags({ tags: ["area/work"] })).toEqual(["area/work"]);
  });

  test("aliases keep their spaces; only commas split", () => {
    expect(frontmatterAliases({ aliases: ["My Long Name", "Short"] })).toEqual([
      "My Long Name",
      "Short",
    ]);
    expect(frontmatterAliases({ aliases: "First Name, Second Name" })).toEqual([
      "First Name",
      "Second Name",
    ]);
  });

  test("missing keys yield empty lists", () => {
    expect(frontmatterTags({})).toEqual([]);
    expect(frontmatterAliases({})).toEqual([]);
  });
});

describe("parseWikilinks", () => {
  test("plain, aliased and heading links", () => {
    expect(parseWikilinks("[[Note]] [[Other|shown]] [[Third#Section]]")).toEqual([
      { target: "Note", embed: false },
      { target: "Other", alias: "shown", embed: false },
      { target: "Third", heading: "Section", embed: false },
    ]);
  });

  test("embeds are flagged, never dropped", () => {
    expect(parseWikilinks("![[image.png]] and ![[Note]]")).toEqual([
      { target: "image.png", embed: true },
      { target: "Note", embed: true },
    ]);
  });

  test("a same-note heading link has no target", () => {
    expect(parseWikilinks("[[#Local heading]]")).toEqual([]);
  });

  test("a path or .md suffix is normalised", () => {
    expect(parseWikilinks("[[Notes/Foo.md]] [[./Bar]]")).toEqual([
      { target: "Notes/Foo", embed: false },
      { target: "Bar", embed: false },
    ]);
  });

  test("code blocks and inline code never link", () => {
    const body = [
      "before [[Real]]",
      "```",
      "[[Fenced]]",
      "```",
      "inline `[[Inline]]` after",
    ].join("\n");
    expect(parseWikilinks(body)).toEqual([{ target: "Real", embed: false }]);
  });
});

describe("resolveVaultLinks", () => {
  const mk = (relPath: string, text: string, aliases: string[] = []) => ({
    ...parseVaultNote(relPath, text),
    aliases,
  });

  test("resolves by basename, case-insensitively", () => {
    const notes = [mk("A.md", "[[b]]"), mk("Notes/B.md", "")];
    expect(resolveVaultLinks(notes)).toEqual([{ from: "A.md", to: "Notes/B.md" }]);
  });

  test("resolves by path suffix", () => {
    const notes = [mk("A.md", "[[Notes/B]]"), mk("Notes/B.md", "")];
    expect(resolveVaultLinks(notes)).toEqual([{ from: "A.md", to: "Notes/B.md" }]);
  });

  test("an ambiguous basename is ignored", () => {
    const notes = [mk("A.md", "[[B]]"), mk("one/B.md", ""), mk("two/B.md", "")];
    expect(resolveVaultLinks(notes)).toEqual([]);
  });

  test("an unresolved target is ignored", () => {
    expect(resolveVaultLinks([mk("A.md", "[[Missing]]")])).toEqual([]);
  });

  test("a self link is ignored", () => {
    expect(resolveVaultLinks([mk("A.md", "[[A]]")])).toEqual([]);
  });

  test("aliases resolve a link that names no file", () => {
    const notes = [mk("A.md", "[[The Other]]"), mk("Notes/B.md", "", ["The Other"])];
    expect(resolveVaultLinks(notes)).toEqual([{ from: "A.md", to: "Notes/B.md" }]);
  });

  test("embeds do not resolve to links", () => {
    const notes = [mk("A.md", "![[B]]"), mk("B.md", "")];
    expect(resolveVaultLinks(notes)).toEqual([]);
  });

  test("repeated links between the same notes resolve once", () => {
    const notes = [mk("A.md", "[[B]] and again [[B]]"), mk("B.md", "")];
    expect(resolveVaultLinks(notes)).toHaveLength(1);
  });
});

describe("mergeTagRegistry", () => {
  const existing: Tag[] = [{ id: "tag-existing", label: "Project", color: "#111111" }];

  test("reuses an existing tag whatever the case", () => {
    const merged = mergeTagRegistry(existing, ["project"]);
    expect(merged.tags).toEqual(existing);
    expect(merged.idByLabel.get("project")).toBe("tag-existing");
    expect(merged.created).toEqual([]);
  });

  test("new labels get palette colours in order", () => {
    const merged = mergeTagRegistry(existing, ["alpha", "beta"]);
    expect(merged.created).toEqual(["alpha", "beta"]);
    expect(merged.tags.map((t) => t.label)).toEqual(["Project", "alpha", "beta"]);
    expect(merged.tags[1]!.id).not.toBe(merged.tags[2]!.id);
    expect(merged.tags[1]!.color).toMatch(/^#/);
  });

  test("blank labels are skipped", () => {
    expect(mergeTagRegistry([], ["", "  "]).tags).toEqual([]);
  });
});

describe("applyVaultMetadata", () => {
  const nodes = [
    note("n-root", "MyVault"),
    note("n-a", "MyVault/A.md"),
    note("n-b", "MyVault/Notes/B.md"),
  ];

  test("stamps tag ids on the matching note cards only", () => {
    const notes = [
      parseVaultNote("A.md", "---\ntags: [alpha]\n---\n"),
      parseVaultNote("Notes/B.md", "no frontmatter"),
    ];
    const result = applyVaultMetadata(nodes, notes, [], "MyVault");
    const byId = new Map(result.nodes.map((n) => [n.id, n]));
    expect(byId.get("n-a")!.data.tagIds).toHaveLength(1);
    expect(byId.get("n-b")!.data.tagIds).toBeUndefined();
    expect(byId.get("n-root")!.data.tagIds).toBeUndefined();
    expect(result.tagsCreated).toBe(1);
  });

  test("a note missing from the graph contributes nothing", () => {
    const notes = [parseVaultNote("Ghost.md", "---\ntags: [alpha]\n---\n")];
    const result = applyVaultMetadata(nodes, notes, [], "MyVault");
    expect(result.nodes.every((n) => n.data.tagIds === undefined)).toBe(true);
    expect(result.linkCount).toBe(0);
  });

  test("wikilinks become link edges between the note cards", () => {
    const notes = [
      parseVaultNote("A.md", "see [[B]]"),
      parseVaultNote("Notes/B.md", "back to [[A]]"),
    ];
    const result = applyVaultMetadata(nodes, notes, [], "MyVault");
    expect(result.linkEdges.map((e) => [e.source, e.target])).toEqual([
      ["n-a", "n-b"],
      ["n-b", "n-a"],
    ]);
    const [edge] = result.linkEdges;
    expect(edge!.data).toEqual({ relation: "link" });
    expect(edge!.selectable).toBe(false);
    expect(edge!.deletable).toBe(false);
    expect(edge!.id.startsWith("wl-")).toBe(true);
  });

  test("existing tags ride along untouched", () => {
    const existing: Tag[] = [{ id: "tag-x", label: "Keep", color: "#222222" }];
    const notes = [parseVaultNote("A.md", "---\ntags: [New]\n---\n")];
    const result = applyVaultMetadata(nodes, notes, existing, "MyVault");
    expect(result.tags[0]).toEqual(existing[0]);
    expect(result.tags.map((t) => t.label)).toEqual(["Keep", "New"]);
    expect(result.tagsCreated).toBe(1);
  });
});
