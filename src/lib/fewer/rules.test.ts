import { describe, expect, test } from "bun:test";
import type { FewerEdge, FewerNode, Tag } from "./types";
import {
  CONDITION_OPS_BY_FIELD,
  MAX_ACTIONS_PER_RULE,
  MAX_CONDITIONS_PER_RULE,
  MAX_RULES_JSON_CHARS,
  MAX_RULE_SETS,
  MAX_RULE_TEXT,
  compileCondition,
  conditionIsComplete,
  effectiveWhen,
  emptyRulePlan,
  evaluateRules,
  matchesCondition,
  regexProblem,
  ruleRunToast,
  ruleSetCapacity,
  ruleSetsJsonSize,
  ruleSetsOverBudget,
  ruleSkipReason,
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

  test("an empty when list means manual, and ruleSkipReason names why a rule is skipped", () => {
    expect(effectiveWhen({ when: [] })).toEqual(["manual"]);
    expect(effectiveWhen({ when: ["manual"] })).toEqual(["manual"]);
    expect(ruleSkipReason(rule({ if: [], then: [] }))).toBe("empty");
    expect(ruleSkipReason(rule({ if: [cond("label", "contains", "")] }))).toBe("incomplete");
    // A nameless action would do nothing: the rule is incomplete, not runnable.
    expect(ruleSkipReason(rule({ then: [{ type: "add-tag", label: "  " }] }))).toBe("incomplete");
    expect(ruleSkipReason(rule({}))).toBeNull();
  });

  test("regex guard: blocks invalid, too-long and nested-quantifier patterns, allows ordinary ones", () => {
    expect(regexProblem("^my.*t$")).toBeNull();
    expect(regexProblem("(foo|bar)+")).toBeNull();
    expect(regexProblem("/(unclosed")).toBe("not a valid regular expression");
    expect(regexProblem("(a+)+")).toContain("nested quantifier");
    expect(regexProblem("(.*)*")).toContain("nested quantifier");
    expect(regexProblem("(\\w+\\s?)*")).toContain("nested quantifier");
    expect(regexProblem("a".repeat(201))).toContain("longer than");
    // A pathological regex makes the rule incomplete (skipped), not run.
    expect(conditionIsComplete(cond("label", "regex", "(a+)+"))).toBe(false);
    expect(conditionIsComplete(cond("label", "regex", "^render-"))).toBe(true);
    // compileCondition never throws and never matches on a blocked pattern.
    const test = compileCondition(cond("label", "regex", "(a+)+"));
    expect(test(file("aaaaaaaaaaaaaaaaaaaa", "txt"), new Set())).toBe(false);
  });

  test("compileCondition is reusable and agrees with matchesCondition", () => {
    const byId = new Map(TAGS.map((t) => [t.id, t.label] as const));
    const shot = file("MyShot", "PNG", { path: "renders/MyShot.PNG", size: 42 });
    const cases: RuleCondition[] = [
      cond("label", "contains", "shot"),
      cond("label", "equals", "myshot"),
      cond("label", "glob", "*shot"),
      cond("label", "regex", "^my.*t$"),
      cond("extension", "glob", "*.png"),
      cond("size", "gt", "10"),
      cond("size", "lt", "10"),
      cond("size", "equals", "42"),
      cond("category", "equals", "image"),
      cond("tag", "has", "work"),
    ];
    for (const c of cases) {
      const labels = new Set<string>(["work"]);
      const test = compileCondition(c);
      expect(test(shot, labels)).toBe(matchesCondition(shot, c, byId, ["work"]));
      // Without explicit labels, matchesCondition reads the card's own tags
      // (none here), so only non-tag conditions compare directly.
      if (c.field !== "tag") expect(test(shot, labels)).toBe(matchesCondition(shot, c, byId));
    }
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

  test("two rules moving the same card: the last one wins, one move, counted under the rule that owns it", () => {
    const first = rule({
      id: "first",
      then: [{ type: "move-to-folder", label: "Shots" }],
    });
    const second = rule({
      id: "second",
      then: [{ type: "move-to-folder", label: "Pictures" }],
    });
    const plan = evaluateRules([png], [], [], [setOf([first, second])]);
    expect(plan.folders.map((f) => f.label)).toEqual(["Pictures"]);
    expect(plan.moves).toEqual([{ nodeId: "shot", key: "pictures" }]);
    expect(plan.summaries.map((s) => s.moved)).toEqual([0, 1]);
    expect(plan.touched).toBe(1);
  });

  test("a folder spelled differently from the existing one is reused (case-insensitive)", () => {
    const shots = node("shots", "folder", { label: "Shots" });
    const mover = rule({
      id: "m",
      if: [cond("extension", "glob", "*.png")],
      then: [{ type: "move-to-folder", label: "shots" }],
    });
    const plan = evaluateRules([shots, png], [], [], [setOf([mover])]);
    expect(plan.folders).toEqual([
      { key: "shots", label: "shots", parentId: null, existingId: "shots" },
    ]);
    expect(plan.moves).toEqual([{ nodeId: "shot", key: "shots" }]);
  });

  test("compiles each regex once per run: a large graph with many regex rules stays fast", () => {
    const nodes = Array.from({ length: 4000 }, (_, i) =>
      file(`f${i}`, "png", { label: `render-${i}-shot` }),
    );
    const rules = Array.from({ length: 20 }, (_, i) =>
      rule({
        id: `r${i}`,
        name: `R${i}`,
        if: [cond("label", "regex", "^render-\\d+-shot$")],
        then: [{ type: "add-tag", label: `T${i}` }],
      }),
    );
    const started = performance.now();
    const plan = evaluateRules(nodes, [], [], [setOf(rules)]);
    const elapsed = performance.now() - started;
    expect(plan.summaries.every((s) => s.matched === 4000)).toBe(true);
    // Generous cap (precompiled runs in tens of ms): a per-card RegExp compile
    // regression is far slower than this.
    expect(elapsed).toBeLessThan(2000);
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

  test("names the empty, folder-only, blocked and mixed cases", () => {
    // No enabled rule at all: there is nothing to say "no match" about.
    expect(ruleRunToast(emptyRulePlan())).toEqual({
      title: "No rules to run",
      description: "No enabled rule is in your rule sets; nothing was changed.",
    });
    // Below Pro the run is refused.
    expect(ruleRunToast({ ...emptyRulePlan(), blocked: "tier" })).toEqual({
      title: "Rules need Pro",
      description: "Automation rules are part of Fewer Pro; nothing was changed.",
    });
    // A rule that matched only a folder did match; folders are never moved.
    const folder = node("renders", "folder", { label: "renders" });
    const mover = rule({
      if: [cond("label", "glob", "*")],
      then: [{ type: "move-to-folder", label: "Media" }],
    });
    const folderOnly = evaluateRules([folder], [], [], [setOf([mover])]);
    expect(ruleRunToast(folderOnly)).toEqual({
      title: "Nothing changed",
      description: "1 folder matched, but folders are never moved by a rule; nothing was changed.",
    });
    // A real run reports what it did, plus new folders and skipped rules.
    const mixed = evaluateRules([png], [], [], [
      setOf([
        rule({
          id: "a",
          if: [cond("extension", "glob", "*.png")],
          then: [
            { type: "add-tag", label: "Images" },
            { type: "move-to-folder", label: "Shots" },
          ],
        }),
        rule({ id: "b", if: [], then: [{ type: "add-tag", label: "Never" }] }),
      ]),
    ]);
    expect(ruleRunToast(mixed)).toEqual({
      title: "Rules applied",
      description: "1 card tagged, 1 card moved into folders, 1 new folder, 1 rule skipped: Ctrl+Z undoes the whole run",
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

    expect(out.map((s) => [s.name, s.enabled])).toEqual([
      ["My set", true],
      ["Set two", true],
    ]);
    expect(out[0].id).toBe("s1");
    expect(out[1].id).toBeTruthy(); // minted
    expect(out[1].id).not.toBe("s1");
    const first = out[0].rules[0];
    expect(first).toMatchObject({ id: "r1", name: "Taggers", enabled: false, when: ["manual"] });
    expect(first.if).toMatchObject([
      { field: "extension", op: "glob", value: "*.png" },
      { field: "size", op: "gt", value: "1000" },
    ]);
    expect(first.then).toMatchObject([
      { type: "add-tag", label: "Images", color: "#ff0" },
      { type: "remove-tag", label: "Old" },
      { type: "move-to-folder", label: "Shots" },
      // A blank label is kept (the editor starts actions empty so the
      // suggestion list shows every tag); the rule is skipped until it is named.
      { type: "add-tag", label: "" },
    ]);
    // Row ids are minted for the editor's React keys and all distinct.
    const rowIds = [
      ...first.if.map((c) => c.id),
      ...first.then.map((a) => a.id),
    ];
    expect(rowIds.every(Boolean)).toBe(true);
    expect(new Set(rowIds).size).toBe(rowIds.length);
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

  test("enforceBudget: false keeps everything the caps allow, so a local edit is never trimmed", () => {
    const big = (i: number) => ({
      name: `Rule ${i}`,
      if: Array.from({ length: 8 }, () => ({ field: "label", op: "glob", value: "*".repeat(100) })),
      then: Array.from({ length: 8 }, () => ({ type: "add-tag", label: "L".repeat(100) })),
    });
    const huge = { name: "Big", rules: Array.from({ length: 40 }, (_, i) => big(i)) };
    const kept = sanitizeRuleSets([huge], { makeId: counter(), enforceBudget: false });
    expect(kept[0].rules).toHaveLength(40);
    expect(ruleSetsJsonSize(kept)).toBeGreaterThan(MAX_RULES_JSON_CHARS);
    expect(ruleSetsOverBudget(kept)).toBe(true);
    // The default path still trims, for untrusted input.
    expect(ruleSetsOverBudget(sanitizeRuleSets([huge], { makeId: counter() }))).toBe(false);
  });

  test("capacity reports every limit in one shape, and emptyRulePlan is an inert plan", () => {
    const cap = ruleSetCapacity(
      sanitizeRuleSets(
        [{ name: "S", rules: [{ name: "R", if: [{ field: "label", op: "contains", value: "a" }], then: [{ type: "add-tag", label: "T" }] }] }],
        { makeId: counter() },
      ),
    );
    expect(cap).toMatchObject({
      sets: 1,
      maxSets: MAX_RULE_SETS,
      rules: 1,
      conditions: 1,
      actions: 1,
      maxBytes: MAX_RULES_JSON_CHARS,
      overBudget: false,
    });
    expect(cap.bytes).toBeGreaterThan(0);
    expect(ruleSetCapacity([]).overBudget).toBe(false);
    expect(emptyRulePlan()).toEqual({
      trigger: "manual",
      summaries: [],
      tagOps: [],
      tagsToCreate: [],
      folders: [],
      moves: [],
      touched: 0,
      foldersNotMoved: 0,
    });
  });
});
