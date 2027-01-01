import { describe, expect, test } from "bun:test";
import { diffTrees } from "./treeDiff";
import type { TreeEntry } from "./types";
import { digestHasChanges, digestHtml, digestText, watchAllowedFor } from "./watchDigest";

describe("the watch plan gate (T-256)", () => {
  test("only Pro and Team accounts are crawled", () => {
    expect(watchAllowedFor("pro")).toBe(true);
    expect(watchAllowedFor("team")).toBe(true);
  });

  test("free, guest and unknown plans are not crawled", () => {
    // A missing profile row means an unknown plan, and an unknown plan is
    // treated as free: the gate fails closed.
    expect(watchAllowedFor("free")).toBe(false);
    expect(watchAllowedFor(null)).toBe(false);
    expect(watchAllowedFor(undefined)).toBe(false);
    expect(watchAllowedFor("bogus")).toBe(false);
  });
});

describe("what counts as a change for the digest (T-423)", () => {
  const tree = (size: number): TreeEntry => ({
    name: "root",
    type: "folder",
    children: [{ name: "re-export.exr", type: "file", size }],
  });

  test("a modified-only diff is a change (used to mail nothing)", () => {
    const diff = diffTrees(tree(10), tree(12));
    expect(diff.added).toEqual([]);
    expect(diff.removed).toEqual([]);
    expect(diff.modified).toEqual(["root/re-export.exr"]);
    expect(digestHasChanges(diff)).toBe(true);
  });

  test("an identical crawl is not a change", () => {
    expect(digestHasChanges(diffTrees(tree(10), tree(10)))).toBe(false);
  });
});

describe("digest email bodies", () => {
  const changes = [
    {
      url: "https://example.com/index.html",
      added: ["file1.txt", "file2.txt"],
      removed: ["old.txt"],
      modified: ["re-export.exr"],
    },
  ];

  test("the text body embeds URL, added, removed, modified", () => {
    const text = digestText(changes);
    expect(text).toContain("https://example.com/index.html");
    expect(text).toContain("+ file1.txt");
    expect(text).toContain("- old.txt");
    expect(text).toContain("~ re-export.exr");
  });

  test("the html body uses the email shell", () => {
    const html = digestHtml(changes);
    expect(html).toContain("fewer");
    expect(html).toContain(".directory");
    expect(html).toContain("Interactive File &amp; System Graph Visualizer");
    expect(html).toContain("Daily directory changes");
  });

  test("the html body embeds added/removed files with colors", () => {
    const html = digestHtml(changes);
    expect(html).toContain("color:#51cf66");
    expect(html).toContain("+ file1.txt");
    expect(html).toContain("color:#ff6b6b");
    expect(html).toContain("− old.txt");
  });

  test("the html body embeds modified files with their own color and marker", () => {
    const html = digestHtml(changes);
    expect(html).toContain("color:#fcc419");
    expect(html).toContain("~ re-export.exr");
  });

  test("a modified-only night still produces a digest (T-423)", () => {
    const modifiedOnly = [
      {
        url: "https://example.com/index.html",
        added: [],
        removed: [],
        modified: ["re-export.exr"],
      },
    ];
    expect(digestText(modifiedOnly)).toContain("0 added · 0 removed · 1 modified across 1 watched index");
    expect(digestText(modifiedOnly)).toContain("~ re-export.exr");
    expect(digestHtml(modifiedOnly)).toContain("~ re-export.exr");
  });

  test("the intro counts added, removed and modified", () => {
    const text = digestText(changes);
    expect(text).toContain("2 added · 1 removed · 1 modified");
  });

  test("modified rows are capped like added/removed, with a remainder line", () => {
    const many = Array.from({ length: 150 }, (_, i) => `frame_${i}.exr`);
    const html = digestHtml([
      { url: "https://example.com", added: [], removed: [], modified: many },
    ]);
    expect(html.match(/~ frame_/g) ?? []).toHaveLength(100);
    expect(html).toContain("and 50 more modified");
  });

  test("the html body escapes user-provided URLs", () => {
    const changes = [
      {
        url: 'https://evil.com/<script>alert("x")</script>',
        added: ["file1.txt"],
        removed: [],
        modified: [],
      },
    ];
    const html = digestHtml(changes);
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
  });

  test("the html body escapes user-provided file paths", () => {
    const changes = [
      {
        url: "https://example.com",
        added: ['<img onerror="x">'],
        removed: [],
        modified: ['<img onerror="x">'],
      },
    ];
    const html = digestHtml(changes);
    expect(html).toContain("&lt;img onerror=&quot;x&quot;&gt;");
    expect(html).toContain("+ &lt;img onerror=&quot;x&quot;&gt;");
    expect(html).toContain("~ &lt;img onerror=&quot;x&quot;&gt;");
  });
});