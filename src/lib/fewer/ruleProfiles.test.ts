import { describe, expect, test } from "bun:test";
import type { RuleSet } from "./rules";
import { RULES_DOC_KIND, RULES_DOC_VERSION } from "./rules";
import {
  buildRuleDocument,
  mergeRuleSets,
  parseRuleDocument,
  referencedTagLabels,
  ruleDocumentFilename,
} from "./ruleProfiles";

const counter = () => {
  let n = 0;
  return () => `id-${++n}`;
};

const setOf = (over: Partial<RuleSet> = {}): RuleSet => ({
  id: "s1",
  name: "Shots",
  enabled: true,
  rules: [
    {
      id: "r1",
      name: "Tag PNGs",
      enabled: true,
      when: ["manual"],
      if: [{ field: "extension", op: "glob", value: "*.png" }],
      then: [
        { type: "add-tag", label: "Images" },
        { type: "move-to-folder", label: "Shots" },
      ],
    },
    {
      id: "r2",
      name: "Review assets",
      enabled: true,
      when: ["manual"],
      if: [{ field: "tag", op: "has", value: "images" }],
      then: [{ type: "remove-tag", label: "Draft" }],
    },
  ],
  ...over,
});

describe("referencedTagLabels", () => {
  test("lists the labels actions and tag conditions mention, deduplicated case-insensitively", () => {
    const labels = referencedTagLabels([setOf()]);
    // "Images" (action) and "images" (tag condition) are the same tag: first spelling wins;
    // "Shots" is a move-to-folder folder, not a tag, so it is not listed.
    expect(labels).toEqual(["Images", "Draft"]);
  });

  test("ignores blank labels and empty sets", () => {
    const blank = setOf({
      rules: [
        {
          id: "r",
          name: "R",
          enabled: true,
          when: ["manual"],
          if: [],
          then: [{ type: "add-tag", label: "   " }],
        },
      ],
    });
    expect(referencedTagLabels([blank])).toEqual([]);
    expect(referencedTagLabels([])).toEqual([]);
  });
});

describe("buildRuleDocument", () => {
  test("writes the kind, version and referenced tags, coloured from the graph where they exist", () => {
    const doc = buildRuleDocument(
      [setOf()],
      [{ id: "t1", label: "images", color: "#60a5fa" }],
      "  Studio pack ",
    );
    expect(doc.kind).toBe(RULES_DOC_KIND);
    expect(doc.version).toBe(RULES_DOC_VERSION);
    expect(doc.name).toBe("Studio pack");
    expect(doc.tags).toEqual([
      { label: "Images", color: "#60a5fa" }, // colour found by label, any case
      { label: "Draft" },
    ]);
    expect(doc.ruleSets).toHaveLength(1);
    expect(doc.ruleSets[0].rules).toHaveLength(2);
  });

  test("falls back to a default name and sanitizes the sets it carries", () => {
    const doc = buildRuleDocument([], [], "   ");
    expect(doc.name).toBe("Fewer rules");
    expect(doc.tags).toEqual([]);
    expect(doc.ruleSets).toEqual([]);
  });
});

describe("parseRuleDocument", () => {
  const valid = () => ({
    kind: RULES_DOC_KIND,
    version: RULES_DOC_VERSION,
    name: " Studio ",
    tags: [{ label: " Images ", color: "#60a5fa" }, { label: "images" }, { label: "" }, "junk"],
    ruleSets: [setOf()],
  });

  test("accepts a valid document and returns a sanitized profile", () => {
    const res = parseRuleDocument(valid(), { makeId: counter() });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.profile.name).toBe("Studio");
    expect(res.profile.tags).toEqual([{ label: "Images", color: "#60a5fa" }]); // deduped, blanks dropped
    expect(res.profile.ruleSets).toHaveLength(1);
    expect(res.profile.ruleSets[0].rules).toHaveLength(2);
  });

  test("refuses everything that is not a readable rules document, with a reason and nothing applied", () => {
    expect(parseRuleDocument(null)).toEqual({ ok: false, error: "That file is not a rules document." });
    expect(parseRuleDocument([])).toEqual({ ok: false, error: "That file is not a rules document." });
    expect(parseRuleDocument({ kind: "fewer-fwr", version: 1 })).toEqual({
      ok: false,
      error: `Expected a "${RULES_DOC_KIND}" document.`,
    });
    for (const version of [0, 2, "1", undefined, 1.5]) {
      const res = parseRuleDocument({ kind: RULES_DOC_KIND, version, ruleSets: [setOf()] });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error).toContain("Unsupported rules document version");
    }
    expect(parseRuleDocument({ kind: RULES_DOC_KIND, version: 1 })).toEqual({
      ok: false,
      error: "The document carries no rule sets.",
    });
    // A ruleSets array whose entries are all junk sanitizes to nothing.
    expect(
      parseRuleDocument({ kind: RULES_DOC_KIND, version: 1, ruleSets: ["nope", 42] }),
    ).toEqual({ ok: false, error: "The document carries no valid rule sets." });
  });

  test("round-trips what buildRuleDocument wrote", () => {
    const doc = buildRuleDocument([setOf()], [], "Studio pack");
    const res = parseRuleDocument(JSON.parse(JSON.stringify(doc)), { makeId: counter() });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.profile.name).toBe("Studio pack");
    expect(res.profile.tags).toEqual([{ label: "Images" }, { label: "Draft" }]);
    expect(res.profile.ruleSets[0].rules.map((r) => r.name)).toEqual(["Tag PNGs", "Review assets"]);
  });
});

describe("mergeRuleSets", () => {
  test("appends new sets and is idempotent for a set already present (ids ignored)", () => {
    const existing = [setOf({ id: "keep" })];
    const other = setOf({ id: "other", name: "Other" });
    const first = mergeRuleSets(existing, [other], { makeId: counter() });
    expect(first.added).toBe(1);
    expect(first.ruleSets.map((s) => s.name)).toEqual(["Shots", "Other"]);

    // The same document again: same content under different ids adds nothing.
    const again = mergeRuleSets(
      first.ruleSets,
      [{ ...other, id: "another", rules: other.rules.map((r, i) => ({ ...r, id: `x${i}` })) }],
      { makeId: counter() },
    );
    expect(again.added).toBe(0);
    expect(again.ruleSets).toHaveLength(2);
  });

  test("re-mints colliding set and rule ids instead of overwriting", () => {
    const existing = [setOf({ id: "s1" })];
    const incoming = setOf({ id: "s1", name: "Different", rules: [setOf().rules[0]] });
    const merged = mergeRuleSets(existing, [incoming], { makeId: counter() });
    expect(merged.added).toBe(1);
    expect(merged.ruleSets).toHaveLength(2);
    expect(merged.ruleSets[0].id).toBe("s1");
    expect(merged.ruleSets[1].id).not.toBe("s1");
    const ids = merged.ruleSets.flatMap((s) => s.rules.map((r) => r.id));
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("ruleDocumentFilename", () => {
  test("slugs the profile name and never leaves it empty", () => {
    expect(ruleDocumentFilename("Studio pack!")).toBe("fewer-rules-studio-pack.json");
    expect(ruleDocumentFilename("  ")).toBe("fewer-rules-profile.json");
    expect(ruleDocumentFilename("A/B test 2026")).toBe("fewer-rules-a-b-test-2026.json");
  });
});
