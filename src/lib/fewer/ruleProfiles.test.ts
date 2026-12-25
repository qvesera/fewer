import { describe, expect, test } from "bun:test";
import type { RuleSet } from "./rules";
import { MAX_RULES_JSON_CHARS, MAX_RULE_SETS, RULES_DOC_KIND, RULES_DOC_VERSION, ruleSetsJsonSize } from "./rules";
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

  test("takes an add-tag action's colour when the graph has no such tag", () => {
    const sets = [
      {
        id: "s1",
        name: "S",
        enabled: true,
        rules: [
          {
            id: "r1",
            name: "R",
            enabled: true,
            when: ["manual" as const],
            if: [{ field: "extension" as const, op: "glob" as const, value: "*.png" }],
            then: [{ type: "add-tag" as const, label: "Images", color: "#123456" }],
          },
        ],
      },
    ];
    const doc = buildRuleDocument(sets, [], "Pack");
    expect(doc.tags).toEqual([{ label: "Images", color: "#123456" }]);
    // A colour already on the graph tag still wins.
    const fromGraph = buildRuleDocument(sets, [{ id: "t1", label: "Images", color: "#60a5fa" }], "Pack");
    expect(fromGraph.tags).toEqual([{ label: "Images", color: "#60a5fa" }]);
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

  test("refuses a document that is too many sets or too large, instead of importing part of it", () => {
    const tooMany = parseRuleDocument({
      kind: RULES_DOC_KIND,
      version: 1,
      ruleSets: Array.from({ length: MAX_RULE_SETS + 1 }, (_, i) => setOf({ id: `s-${i}`, name: `Set ${i}` })),
    });
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) expect(tooMany.error).toContain(`${MAX_RULE_SETS} is the limit`);

    const huge = setOf({
      id: "huge",
      name: "Huge",
      rules: Array.from({ length: 40 }, (_, i) => ({
        id: `h${i}`,
        name: `Rule ${i}`,
        enabled: true,
        when: ["manual"],
        if: Array.from({ length: 8 }, () => ({ field: "label", op: "glob", value: "*".repeat(100) })),
        then: Array.from({ length: 8 }, () => ({ type: "add-tag", label: "L".repeat(100) })),
      })),
    });
    const overBudget = parseRuleDocument({ kind: RULES_DOC_KIND, version: 1, ruleSets: [huge] });
    expect(overBudget.ok).toBe(false);
    if (!overBudget.ok) expect(overBudget.error).toContain("too large to import");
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
    expect(merged.rejected).toBeNull();
  });

  test("stops at MAX_RULE_SETS and reports what did not fit instead of claiming it", () => {
    const existing = Array.from({ length: MAX_RULE_SETS - 1 }, (_, i) =>
      setOf({ id: `keep-${i}`, name: `Keep ${i}` }),
    );
    const incoming = [
      setOf({ id: "a", name: "Fits" }),
      setOf({ id: "b", name: "Over 1" }),
      setOf({ id: "c", name: "Over 2" }),
    ];
    const merged = mergeRuleSets(existing, incoming, { makeId: counter() });
    expect(merged.ruleSets).toHaveLength(MAX_RULE_SETS);
    expect(merged.added).toBe(1);
    expect(merged.rejected).toEqual({ count: 2, reason: "limit" });
  });

  test("leaves out a set that would break the payload budget, with nothing trimmed", () => {
    const huge = setOf({
      id: "huge",
      name: "Huge",
      rules: Array.from({ length: 40 }, (_, i) => ({
        id: `h${i}`,
        name: `Rule ${i}`,
        enabled: true,
        when: ["manual"],
        if: Array.from({ length: 8 }, () => ({ field: "label", op: "glob", value: "*".repeat(100) })),
        then: Array.from({ length: 8 }, () => ({ type: "add-tag", label: "L".repeat(100) })),
      })),
    });
    const merged = mergeRuleSets([setOf()], [huge], { makeId: counter() });
    expect(merged.added).toBe(0);
    expect(merged.rejected).toEqual({ count: 1, reason: "size" });
    expect(ruleSetsJsonSize(merged.ruleSets)).toBeLessThanOrEqual(MAX_RULES_JSON_CHARS);
    expect(merged.ruleSets[0].rules).toHaveLength(2); // the existing set untouched
  });

  test("a constant id generator cannot spin: repeated ids are suffixed", () => {
    const existing = [setOf({ id: "s1" })];
    const incoming = [
      setOf({ id: "s1", name: "One" }),
      setOf({ id: "s1", name: "Two" }),
    ];
    const merged = mergeRuleSets(existing, incoming, { makeId: () => "fixed" });
    expect(merged.added).toBe(2);
    const setIds = merged.ruleSets.map((s) => s.id);
    expect(new Set(setIds).size).toBe(setIds.length);
    const ruleIds = merged.ruleSets.flatMap((s) => s.rules.map((r) => r.id));
    expect(new Set(ruleIds).size).toBe(ruleIds.length);
  });

  test("ignores row ids when deciding whether a set is already present", () => {
    const withRowIds = (c: string, a: string): RuleSet => ({
      id: "s1",
      name: "PNGs",
      enabled: true,
      rules: [
        {
          id: "r1",
          name: "Tag PNGs",
          enabled: true,
          when: ["manual"],
          if: [{ id: c, field: "extension", op: "glob", value: "*.png" }],
          then: [{ id: a, type: "add-tag", label: "Images" }],
        },
      ],
    });
    const merged = mergeRuleSets([withRowIds("c1", "a1")], [withRowIds("c2", "a2")], {
      makeId: counter(),
    });
    expect(merged.added).toBe(0);
    expect(merged.rejected).toBeNull();
  });
});

describe("ruleDocumentFilename", () => {
  test("slugs the profile name and never leaves it empty", () => {
    expect(ruleDocumentFilename("Studio pack!")).toBe("fewer-rules-studio-pack.json");
    expect(ruleDocumentFilename("  ")).toBe("fewer-rules-profile.json");
    expect(ruleDocumentFilename("A/B test 2026")).toBe("fewer-rules-a-b-test-2026.json");
  });
});
