import { test, expect } from "bun:test";
import {
  keywordFieldsOf,
  keywordMatches,
  keywordMode,
  matchesKeywordFields,
  parseKeywordRegex,
} from "./keywordMatch";
import type { FewerNode } from "./types";

const fields = {
  label: "README.md",
  path: "docs/README.md",
  extension: "md",
  symlinkTarget: null,
};

test("plain text is a case-insensitive substring over every field", () => {
  expect(keywordMatches(fields, "readme")).toBe(true);
  expect(keywordMatches(fields, "README")).toBe(true);
  expect(keywordMatches(fields, "docs/")).toBe(true); // path
  expect(keywordMatches(fields, "MD")).toBe(true); // extension
  expect(keywordMatches(fields, "nope")).toBe(false);
  expect(keywordMatches(fields, "   ")).toBe(false); // nothing to find
});

test("a symlink's target is searchable", () => {
  const link = { label: "latest", symlinkTarget: "v012" };
  expect(keywordMatches(link, "v012")).toBe(true);
  expect(keywordMatches(link, "/^v\\d+$/")).toBe(true);
});

test("/pattern/flags is a RegExp, greedy on the pattern", () => {
  expect(keywordMatches(fields, "/^readme/i")).toBe(true);
  expect(keywordMatches(fields, "/^readme/")).toBe(false); // case-sensitive, no i
  expect(keywordMatches(fields, "/^\\.md$/")).toBe(false); // extension is "md"
  expect(keywordMatches(fields, "/md$/")).toBe(true);
  const nested = parseKeywordRegex("/a/b/i");
  expect(nested?.test("A/B")).toBe(true); // the greedy split kept the inner slash
  expect(nested?.flags).toBe("i");
});

test("a pattern with the global flag still matches a second time", () => {
  const re = parseKeywordRegex("/md$/g")!;
  expect(re.global).toBe(true);
  expect(matchesKeywordFields(fields, re)).toBe(true);
  expect(matchesKeywordFields(fields, re)).toBe(true); // lastIndex reset, no flake
});

test("an invalid pattern falls back to text instead of throwing", () => {
  for (const bad of ["/[/", "/(/", "/x/zz", "/(unclosed/"]) {
    expect(parseKeywordRegex(bad)).toBeNull();
    expect(() => keywordMatches(fields, bad)).not.toThrow();
  }
  // …and the fallback is the literal text, not "match everything".
  expect(keywordMatches({ label: "a/(/b" }, "/(/")).toBe(true);
  expect(keywordMatches(fields, "/(/")).toBe(false);
});

test("a query that is not slash-delimited stays plain text", () => {
  expect(parseKeywordRegex("readme")).toBeNull();
  expect(parseKeywordRegex("/readme")).toBeNull();
  expect(parseKeywordRegex("/")).toBeNull();
  expect(keywordMatches({ label: "a/b" }, "a/b")).toBe(true);
});

// `*.svg` is how everybody writes "all the svg files" — it has to work without
// knowing about `/pattern/flags` (T-329 follow-up).
test("*.ext is a glob: anchored, case-insensitive, wildcards only where typed", () => {
  const svg = { label: "logo.svg", path: "assets/logo.svg", extension: "svg" };
  const png = { label: "logo.png", path: "assets/logo.png", extension: "png" };
  expect(keywordMatches(svg, "*.svg")).toBe(true);
  expect(keywordMatches({ label: "LOGO.SVG" }, "*.svg")).toBe(true);
  expect(keywordMatches({ label: "logo.svg.bak" }, "*.svg")).toBe(false); // anchored
  expect(keywordMatches(png, "*.svg")).toBe(false);
  expect(keywordMatches({ label: "index.ts" }, "?ndex.ts")).toBe(true);
  expect(keywordMatches({ label: "index.ts" }, "?ndex.js")).toBe(false);
  // Everything except * and ? is literal, so no escaping is needed.
  expect(keywordMatches({ label: "README (1).md" }, "README (1).*")).toBe(true);
  expect(keywordMatches({ label: "readmeX1Y.md" }, "README (1).*")).toBe(false);
  expect(keywordMode("*.svg")).toBe("glob");
  expect(keywordMode("/svg$/")).toBe("regex");
  expect(keywordMode("svg")).toBe("text");
});

test("keywordFieldsOf reads a node or its data", () => {
  const node = {
    id: "n1",
    position: { x: 0, y: 0 },
    data: { label: "app.ts", path: "src/app.ts", type: "file", extension: "ts" },
  } as unknown as FewerNode;
  expect(keywordFieldsOf(node)).toEqual({
    label: "app.ts",
    path: "src/app.ts",
    extension: "ts",
    symlinkTarget: undefined,
  });
  expect(keywordFieldsOf(node.data)).toEqual(keywordFieldsOf(node));
});
