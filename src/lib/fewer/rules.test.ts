import { describe, expect, test } from "bun:test";
import type { FewerEdge, FewerNode, Tag } from "./types";
import {
  CONDITION_OPS_BY_FIELD,
  MAX_ACTIONS_PER_RULE,
  MAX_CONDITIONS_PER_RULE,
  MAX_RULE_SETS,
  MAX_RULE_TEXT,
  MAX_RULES_JSON_CHARS,
  conditionIsComplete,
  evaluateRules,
  matchesCondition,
  ruleRunToast,
  sanitizeRuleSets,
  type Rule,
  type RuleCondition,
  type RuleSet,
} from "./rules";

const node = (
  id: string,
  type: "folder" | "file",
  data: Partial<FewerNode["data"]> = {},
): FewerNode =>
  ({
    id,
    type,
    position: { x: 0, y: 0 },
    data: { label: id, path: id, type, size: 0, depth: 0, ...data },
  }) as unknown as FewerNode;

const file = (id: string, ext: string, extra: Partial<FewerNode["data"]> = {}) =>
  node(id, "file", { label: id, extension: ext, path: `${id}.${ext}`, size: 10, ...extra });

const edge = (source: string, target: string): FewerEdge =>
  ({ id: `e-${source}-${target}`, source, target }) as unknown as FewerEdge;

const cond = (field: RuleCondition["field"], op: RuleCondition["op"], value: string): RuleCondition => ({
  field,
  op,
  value,
});

const rule = (over: Partial<Rule>): Rule => ({
  id: "r1",
  name: "Rule",
  enabled: true,
  when: ["manual"],
  if: [cond("extension", "glob", "*.png")],
  then: [{ type: "add-tag", label: "Images" }],
  ...over,
});

const setOf = (rules: Rule[], over: Partial<RuleSet> = {}): RuleSet => ({
  id: "s1",
  name: "Set",
  enabled: true,
  rules,
  ...over,
});

const png = file("shot", "png", { category: "image" });
const ts = file("main", "ts", { category: "code" });
const plain = file("notes", "txt");
const TAGS: Tag[] = [
  { id: "t1", label: "Work", color: "#f87171" },
  { id: "t2", label: "Images", color: "#a78bfa" },
];

describe("conditions", () => {
  test("conditionIsComplete refuses empty values, bad numbers and ops the field does not take", () => {
    expect(conditionIsComplete(cond("label", "contains", ""))).toBe(false);
    expect(conditionIsComplete(cond("label", "contains", "x"))).toBe(true);
    expect(conditionIsComplete(cond("size", "gt", "ten"))).toBe(false);
    expect(conditionIsComplete(cond("size", "gt", "10"))).toBe(true);
    expect(conditionIsComplete(cond("size", "contains", "10"))).toBe(false);
    expect(conditionIsComplete(cond("tag", "has", "Work"))).toBe(true);
    expect(CONDITION_OPS_BY_FIELD.tag).toEqual(["has", "missing"]);
  });

  test("text conditions: contains, equals, glob and regex are case-insensitive; a bad regex matches nothing", () => {
    const byId = new Map(TAGS.map((t) => [t.id, t.label] as const));
    const shot = file("MyShot", "PNG", { path: "renders/MyShot.PNG" });
    expect(matchesCondition(shot, cond("label", "contains", "shot"), byId)).toBe(true);
    expect(matchesCondition(shot, cond("label", "equals", "myshot"), byId)).toBe(true);
    expect(matchesCondition(shot, cond("label", "glob", "*shot"), byId)).toBe(true);
    expect(matchesCondition(shot, cond("label", "glob", "shot"), byId)).toBe(false);
    expect(matchesCondition(shot, cond("path", "glob", "renders/*.png"), byId)).toBe(true);
    expect(matchesCondition(shot, cond("label", "regex", "^my.*t$"), byId)).toBe(true);
    expect(matchesCondition(shot, cond("label", "regex", "/(unclosed"), byId)).toBe(false);
    expect(matchesCondition(shot, cond("extension", "equals", "png"), byId)).toBe(true);
    // Extensions compare with a dot so png, .png and *.png all mean the same.
    expect(matchesCondition(shot, cond("extension", "glob", "*.png"), byId)).toBe(true);
  });

  test("numeric and tag conditions", () => {
    const byId = new Map(TAGS.map((t) => [t.id, t.label] as const));
    const big = file("big", "zip", { size: 5_000_000, depth: 3, tagIds: ["t1"] });
    expect(matchesCondition(big, cond("size", "gt", "1000000"), byId)).toBe(true);
    expect(matchesCondition(big, cond("size", "lt", "1000000"), byId)).toBe(false);
    expect(matchesCondition(big, cond("depth", "equals", "3"), byId)).toBe(true);
    expect(matchesCondition(big, cond("tag", "has", "work"), byId)).toBe(true);
    expect(matchesCondition(big, cond("tag", "missing", "work"), byId)).toBe(false);
    expect(matchesCondition(big, cond("tag", "has", "Images"), byId)).toBe(false);
    // Category falls back to the extension when the node carries none.
    expect(matchesCondition(file("x", "png"), cond("category", "equals", "image"), byId)).toBe(true);
  });
});

describe("evaluateRules", () => {
  test("a matching rule plans the tag, names the missing tag to create, and leaves other cards alone", () => {
    const plan = evaluateRules([png, ts], [], [], [setOf([rule({})])]);
    expect(plan.tagsToCreate).toEqual([{ label: "Images" }]);
    expect(plan.tagOps).toEqual([{ nodeId: "shot", add: ["Images"], remove: [] }]);
    expect(plan.summaries[0]).toMatchObject({ matched: 1, tagged: 1, moved: 0 });
    expect(plan.touched).toBe(1);
  });

  test("an existing tag (matched by label) is reused, not created, and a card that already has it is untouched", () => {
    const shot = file("shot", "png", { category: "image", tagIds: ["t2"] }); // already Images
    const plan = evaluateRules([shot], [], TAGS, [setOf([rule({})])]);
    expect(plan.tagsToCreate).toEqual([]);
    expect(plan.tagOps).toEqual([]);
    expect(plan.summaries[0]).toMatchObject({ matched: 1, tagged: 0 });
    expect(plan.touched).toBe(0);
  });

  test("a disabled set or rule does not run", () => {
    const rules = [
      rule({ id: "a", then: [{ type: "add-tag", label: "A" }] }),
      rule({ id: "b", enabled: false, then: [{ type: "add-tag", label: "B" }] }),
      rule({ id: "c", then: [{ type: "add-tag", label: "C" }] }),
    ];
    expect(evaluateRules([png], [], [], [setOf(rules, { enabled: false })]).tagOps).toEqual([]);
    const plan = evaluateRules([png], [], [], [setOf(rules)]);
    expect(plan.tagOps).toEqual([{ nodeId: "shot", add: ["A", "C"], remove: [] }]);
  });

  test("a rule with no conditions or an incomplete one is skipped instead of matching everything", () => {
    const noIf = rule({ id: "a", if: [], then: [{ type: "add-tag", label: "All" }] });
    const half = rule({
      id: "b",
      if: [cond("label", "contains", "")],
      then: [{ type: "add-tag", label: "Half" }],
    });
    const plan = evaluateRules([png, ts], [], [], [setOf([noIf, half])]);
    expect(plan.tagOps).toEqual([]);
    expect(plan.summaries.map((s) => s.skipped)).toEqual(["empty", "incomplete"]);
  });

  test("rules stack in list order: a later rule matches tags an earlier one planned", () => {
    const first = rule({ id: "a", then: [{ type: "add-tag", label: "Asset" }] });
    const second = rule({
      id: "b",
      if: [cond("tag", "has", "Asset")],
      then: [{ type: "add-tag", label: "Review" }],
    });
    const third = rule({
      id: "c",
      if: [cond("extension", "glob", "*.png")],
      then: [{ type: "remove-tag", label: "Images" }],
    });
    const shot = file("shot", "png", { category: "image", tagIds: ["t2"] });
    const plan = evaluateRules([shot], [], TAGS, [setOf([first, second, third])]);
    expect(plan.tagOps).toEqual([{ nodeId: "shot", add: ["Asset", "Review"], remove: ["Images"] }]);
    expect(plan.tagsToCreate.map((t) => t.label)).toEqual(["Asset", "Review"]);
  });

  test("move-to-folder plans one folder for the matched files and never moves a folder", () => {
    const nodes = [
      png,
      file("clip", "mp4", { category: "media" }),
      node("renders", "folder", { label: "renders" }),
    ];
    const mover = rule({
      id: "m",
      if: [cond("label", "glob", "*")],
      then: [{ type: "move-to-folder", label: "Media" }],
    });
    const plan = evaluateRules(nodes, [], [], [setOf([mover])]);
    expect(plan.folders.map((f) => [f.label, f.parentId])).toEqual([["Media", null]]);
    expect(plan.moves.map((m) => m.nodeId).sort()).toEqual(["clip", "shot"]);
    expect(plan.summaries[0].moved).toBe(2);
    expect(plan.foldersNotMoved).toBe(1); // the folder card "renders"
    expect(plan.touched).toBe(2);
  });

  test("a folder already named after the action is reused, and cards already in it stay put", () => {
    const media = node("media", "folder", { label: "Media" });
    const inside = file("clip", "mp4", { path: "Media/clip.mp4", category: "media" });
    const mover = rule({
      id: "m",
      if: [cond("extension", "contains", "p")],
      then: [{ type: "move-to-folder", label: "Media" }],
    });
    const plan = evaluateRules([media, inside, png], [edge("media", "clip")], [], [setOf([mover])]);
    // clip matches "contains p" (mp4) too but already sits in Media; png moves in.
    expect(plan.folders).toEqual([
      { key: "media", label: "Media", parentId: null, existingId: "media" },
    ]);
    expect(plan.moves.map((m) => m.nodeId)).toEqual(["shot"]);
  });
});

describe("ruleRunToast", () => {
  test("says what changed, what was skipped, or that nothing matched", () => {
    const plan = evaluateRules([png, ts], [], [], [setOf([rule({})])]);
    expect(ruleRunToast(plan)).toEqual({
      title: "Rules applied",
      description: "1 card tagged: Ctrl+Z undoes the whole run",
    });
    const none = evaluateRules([ts], [], [], [setOf([rule({})])]);
    expect(ruleRunToast(none)).toEqual({
      title: "No rule matched",
      description: "Nothing in this graph matches the rules; nothing was changed.",
    });
    const skipped = evaluateRules([png], [], [], [setOf([rule({ if: [] })])]);
    expect(ruleRunToast(skipped)).toEqual({
      title: "No rule matched",
      description: "1 rule is missing a condition or an action; nothing was changed.",
    });
  });
});

describe("sanitizeRuleSets (T-272 persistence guard)", () => {
  const counter = () => {
    let n = 0;
    return () => `id-${++n}`;
  };

  test("anything that is not an array becomes an empty list", () => {
    expect(sanitizeRuleSets(null)).toEqual([]);
    expect(sanitizeRuleSets("nope")).toEqual([]);
    expect(sanitizeRuleSets({ rules: [] })).toEqual([]);
  });

  test("keeps the canonical shape, drops unknown fields, ops and actions, and mints missing or duplicate ids", () => {
    const out = sanitizeRuleSets(
      [
        {
          id: "s1",
          name: "  My set  ",
          junk: true,
          rules: [
            {
              id: "r1",
              name: "Taggers",
              enabled: false,
              when: ["manual", "import"],
              if: [
                { field: "extension", op: "glob", value: " *.png ", extra: 1 },
                { field: "nope", op: "equals", value: "x" },
                { field: "size", op: "contains", value: "10" }, // op not allowed for size
                { field: "size", op: "gt", value: 1000 },
              ],
              then: [
                { type: "add-tag", label: " Images ", color: "#ff0" },
                { type: "remove-tag", label: "Old" },
                { type: "move-to-folder", label: "Shots" },
                { type: "delete-everything", label: "nope" },
                { type: "add-tag", label: "   " }, // empty label
              ],
            },
            { id: "r1", name: "", when: [], if: [], then: [] }, // duplicate id, blanks
          ],
        },
        { name: "Set two" }, // no ids at all
        "junk",
      ],
      { makeId: counter() },
    );

    expect(out.map((s) => [s.id, s.name, s.enabled])).toEqual([
      ["s1", "My set", true],
      ["id-2", "Set two", true],
    ]);
    const first = out[0].rules[0];
    expect(first).toMatchObject({ id: "r1", name: "Taggers", enabled: false, when: ["manual"] });
    expect(first.if).toEqual([
      { field: "extension", op: "glob", value: "*.png" },
      { field: "size", op: "gt", value: "1000" },
    ]);
    expect(first.then).toEqual([
      { type: "add-tag", label: "Images", color: "#ff0" },
      { type: "remove-tag", label: "Old" },
      { type: "move-to-folder", label: "Shots" },
    ]);
    const blank = out[0].rules[1];
    expect(blank).toMatchObject({ name: "Untitled rule", enabled: true, when: ["manual"], if: [], then: [] });
    expect(blank.id).not.toBe("r1"); // minted, not the duplicate
    expect(out[1].rules).toEqual([]);
  });

  test("caps counts and text length", () => {
    const tooManyConds = Array.from({ length: MAX_CONDITIONS_PER_RULE + 3 }, (_, i) => ({
      field: "label" as const,
      op: "contains" as const,
      value: `v${i}`,
    }));
    const tooManyActs = Array.from({ length: MAX_ACTIONS_PER_RULE + 2 }, () => ({
      type: "add-tag" as const,
      label: "T",
    }));
    const longName = "x".repeat(MAX_RULE_TEXT + 50);
    const out = sanitizeRuleSets(
      Array.from({ length: MAX_RULE_SETS + 2 }, (_, i) => ({
        name: `Set ${i}`,
        rules: [{ name: longName, if: tooManyConds, then: tooManyActs }],
      })),
      { makeId: counter() },
    );
    expect(out).toHaveLength(MAX_RULE_SETS);
    expect(out[0].rules[0].name).toHaveLength(MAX_RULE_TEXT);
    expect(out[0].rules[0].if).toHaveLength(MAX_CONDITIONS_PER_RULE);
    expect(out[0].rules[0].then).toHaveLength(MAX_ACTIONS_PER_RULE);
  });

  test("the size guard trims trailing rules and drops later sets so the payload stays under the budget", () => {
    const big = (i: number) => ({
      name: `Rule ${i}`,
      if: Array.from({ length: 8 }, () => ({ field: "label", op: "glob", value: "*".repeat(100) })),
      then: Array.from({ length: 8 }, () => ({ type: "add-tag", label: "L".repeat(100) })),
    });
    const huge = {
      name: "Big",
      rules: Array.from({ length: 40 }, (_, i) => big(i)),
    };
    const second = { name: "Second", rules: [big(0)] };
    const out = sanitizeRuleSets([huge, second], { makeId: counter() });
    expect(out.length).toBe(1); // the second set does not fit
    expect(out[0].rules.length).toBeLessThan(40);
    expect(out[0].rules.length).toBeGreaterThan(0);
    expect(JSON.stringify(out).length).toBeLessThanOrEqual(MAX_RULES_JSON_CHARS);
  });

  test("is idempotent: sanitizing a clean list changes nothing", () => {
    const clean = sanitizeRuleSets(
      [{ name: "S", rules: [{ name: "R", if: [{ field: "tag", op: "has", value: "Work" }], then: [{ type: "remove-tag", label: "Work" }] }] }],
      { makeId: counter() },
    );
    expect(sanitizeRuleSets(clean, { makeId: counter() })).toEqual(clean);
  });
});
