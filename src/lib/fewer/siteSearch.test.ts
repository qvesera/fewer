import { describe, expect, test } from "bun:test";
import {
  DOCS_SECTIONS,
  bodySnippet,
  dateSearchText,
  filterDocs,
  filterGalleryGraphs,
  filterPosts,
  markdownToSearchText,
  matchesTerms,
  searchTerms,
} from "./siteSearch";

describe("siteSearch", () => {
  test("searchTerms lowercases, splits on whitespace and drops empties", () => {
    expect(searchTerms("  Undo   Redo ")).toEqual(["undo", "redo"]);
    expect(searchTerms("")).toEqual([]);
    expect(searchTerms("   ")).toEqual([]);
  });

  test("matchesTerms needs every term (AND), case-insensitively", () => {
    expect(matchesTerms("Clear Canvas keeps a copy", ["canvas", "copy"])).toBe(true);
    expect(matchesTerms("Clear Canvas keeps a copy", ["canvas", "zoom"])).toBe(false);
    expect(matchesTerms("anything", [])).toBe(true);
  });

  test("dateSearchText makes ISO dates searchable by year, month and name", () => {
    const text = dateSearchText("2026-12-15");
    expect(text).toContain("2026");
    expect(text).toContain("december");
    expect(dateSearchText("")).toBe("");
  });

  test("markdownToSearchText keeps words, drops marks, keeps underscores", () => {
    const md = [
      "## The folder, as text",
      "",
      "- **Clear Canvas** wipes the graph (`reset()`).",
      "1. See [the guide](/docs/editing) or ![shot](/x.png)",
      "```ts",
      "const set_current_directory = true;",
      "```",
      "| Name | Value |",
      "| --- | --- |",
      "| alpha | beta |",
    ].join("\n");
    const text = markdownToSearchText(md);
    expect(text).toContain("The folder, as text");
    expect(text).toContain("Clear Canvas wipes the graph (reset()).");
    expect(text).toContain("See the guide or shot");
    expect(text).not.toContain("/docs/editing");
    expect(text).toContain("set_current_directory");
    expect(text).toContain("alpha beta");
    expect(text).not.toContain("|");
    expect(text).not.toContain("**");
    expect(text).not.toContain("```");
  });

  test("filterDocs matches title, description and page body", () => {
    const docs = [
      { slug: "editing", title: "Editing Cards", description: "Rename and connect.", body: "Clear Canvas keeps a copy." },
      { slug: "shortcuts", title: "Keyboard Shortcuts", description: "Every binding.", body: "Alt+Shift+N clears." },
      { slug: "theming", title: "Theming", description: "Colours and presets.", body: "Custom themes." },
    ];
    expect(filterDocs(docs, "").length).toBe(3);
    expect(filterDocs(docs, "keyboard").map((d) => d.slug)).toEqual(["shortcuts"]);
    expect(filterDocs(docs, "rename").map((d) => d.slug)).toEqual(["editing"]);
    // Body-only hit.
    expect(filterDocs(docs, "clear canvas").map((d) => d.slug)).toEqual(["editing"]);
    // Two terms spanning fields (title + description).
    expect(filterDocs(docs, "theming presets").map((d) => d.slug)).toEqual(["theming"]);
    expect(filterDocs(docs, "nothing like this")).toEqual([]);
  });

  test("filterPosts matches title, description, author, tags and date", () => {
    const posts = [
      { slug: "a", title: "Aurora Haze", date: "2026-12-08", description: "A new identity", author: "Yash", tags: "design,brand" },
      { slug: "b", title: "Vouchers", date: "2026-11-30", description: "Promo codes", author: "Yash", tags: "billing" },
    ];
    expect(filterPosts(posts, "").length).toBe(2);
    expect(filterPosts(posts, "aurora").map((p) => p.slug)).toEqual(["a"]);
    expect(filterPosts(posts, "promo codes").map((p) => p.slug)).toEqual(["b"]);
    expect(filterPosts(posts, "brand").map((p) => p.slug)).toEqual(["a"]);
    expect(filterPosts(posts, "billing").map((p) => p.slug)).toEqual(["b"]);
    expect(filterPosts(posts, "december").map((p) => p.slug)).toEqual(["a"]);
    expect(filterPosts(posts, "2026 11").map((p) => p.slug)).toEqual(["b"]);
    expect(filterPosts(posts, "nobody")).toEqual([]);
  });

  test("filterGalleryGraphs matches name, description and category", () => {
    const graphs = [
      { title: "React app", description: "A project tree", gallery_category: "code", gallery_categories: { code: 3, config: 1 } },
      { title: "Render farm", description: "VFX shared folder", gallery_category: "media", gallery_categories: null },
      { title: null, description: "Untitled upload", gallery_category: "data", gallery_categories: null },
    ];
    expect(filterGalleryGraphs(graphs, "").length).toBe(3);
    expect(filterGalleryGraphs(graphs, "react").map((g) => g.title)).toEqual(["React app"]);
    expect(filterGalleryGraphs(graphs, "vfx").map((g) => g.title)).toEqual(["Render farm"]);
    expect(filterGalleryGraphs(graphs, "config").map((g) => g.title)).toEqual(["React app"]);
    expect(filterGalleryGraphs(graphs, "data").map((g) => g.title)).toEqual([null]);
    expect(filterGalleryGraphs(graphs, "zzz")).toEqual([]);
  });

  test("bodySnippet windows the first match, word-aligned, with ellipses", () => {
    const body = `${"intro words ".repeat(30)}the set_current_directory helper ${"trailing words ".repeat(30)}`;
    const snippet = bodySnippet(body, "set_current_directory");
    expect(snippet).not.toBeNull();
    expect(snippet!).toContain("set_current_directory");
    expect(snippet!.startsWith("…")).toBe(true);
    expect(snippet!.endsWith("…")).toBe(true);
    expect(snippet!.length).toBeLessThanOrEqual(175);
    // Short bodies come back whole, with no ellipses.
    expect(bodySnippet("Clear Canvas keeps a copy.", "canvas")).toBe("Clear Canvas keeps a copy.");
    // No match, no body, empty query.
    expect(bodySnippet("Clear Canvas keeps a copy.", "nothing")).toBeNull();
    expect(bodySnippet(undefined, "canvas")).toBeNull();
    expect(bodySnippet("Clear Canvas keeps a copy.", "")).toBeNull();
  });

  test("DOCS_SECTIONS lists every rail group the docs index renders", () => {
    const slugs = DOCS_SECTIONS.flatMap((s) => s.items);
    expect(DOCS_SECTIONS.map((s) => s.title)).toEqual(["Getting Started", "Features", "Reference", "Legal"]);
    expect(slugs).toContain("getting-started");
    expect(slugs).toContain("shortcuts");
    expect(slugs).toContain("privacy");
    expect(new Set(slugs).size).toBe(slugs.length);
  });
});
