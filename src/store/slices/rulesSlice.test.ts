import { beforeEach, describe, expect, test } from "bun:test";
import { useGraphStore } from "@/store/graphStore";
import { MAX_RULE_SETS, sanitizeRuleSets } from "@/lib/fewer/rules";
import type { FewerEdge, FewerNode } from "@/lib/fewer/types";
import { buildRuleDocument, parseRuleDocument } from "@/lib/fewer/ruleProfiles";

/**
 * T-272 child 2: the rules live in the store as `ruleSets`, and `setRuleSets`
 * sanitizes on the way in so neither the settings sync nor the engine ever
 * sees a shape the model does not define.
 * T-272 child 3: `runRules` applies the enabled sets as ONE undoable step.
 */
const initial = useGraphStore.getInitialState();
const s = () => useGraphStore.getState();

function file(id: string, ext: string): FewerNode {
  return {
    id,
    type: "file",
    position: { x: 0, y: 0 },
    data: { label: id, path: `${id}.${ext}`, type: "file", extension: ext, size: 10, depth: 0, isRoot: true },
    style: { width: 220, height: 58 },
  } as unknown as FewerNode;
}
const folderOf = (label: string) =>
  s().nodes.find((n) => n.data.type === "folder" && n.data.label === label);

function reset() {
  useGraphStore.setState({
    ...initial,
    nodes: [],
    edges: [],
    tags: [],
    ruleSets: [],
    tier: "pro",
    selectedNodeIds: [],
    past: [],
    future: [],
    viewSettings: {},
    activeLeafId: null,
    hiddenIds: [],
    graphVersion: 0,
  });
}

describe("rulesSlice", () => {
  beforeEach(reset);

  test("starts empty and replaces the list with a sanitized copy", () => {
    expect(Array.isArray(s().ruleSets)).toBe(true);
    s().setRuleSets([
      {
        name: "  My set ",
        rules: [
          {
            id: "r1",
            name: "Tag shots",
            if: [{ field: "extension", op: "glob", value: "*.png" }],
            then: [{ type: "add-tag", label: "Images" }],
            junk: 1,
          },
        ],
      },
    ]);
    expect(s().ruleSets).toHaveLength(1);
    expect(s().ruleSets[0].name).toBe("My set");
    expect(s().ruleSets[0].enabled).toBe(true);
    const rule = s().ruleSets[0].rules[0];
    expect(rule).toMatchObject({ id: "r1", name: "Tag shots", when: ["manual"] });
    expect(rule.if).toMatchObject([{ field: "extension", op: "glob", value: "*.png" }]);
    expect(rule.then).toMatchObject([{ type: "add-tag", label: "Images" }]);
    expect(rule.if[0].id).toBeTruthy();
    expect(rule.then[0].id).toBeTruthy();
  });

  test("drops unknown condition fields and action types, and refuses anything that is not a list", () => {
    s().setRuleSets([
      {
        name: "S",
        rules: [
          {
            name: "R",
            if: [{ field: "nope", op: "equals", value: "x" }],
            then: [{ type: "explode", label: "x" }],
          },
        ],
      },
    ]);
    expect(s().ruleSets[0].rules[0].if).toEqual([]);
    expect(s().ruleSets[0].rules[0].then).toEqual([]);
    s().setRuleSets(null);
    expect(s().ruleSets).toEqual([]);
    s().setRuleSets({ rules: [] });
    expect(s().ruleSets).toEqual([]);
  });

  test("refuses an over-budget write instead of trimming it, and leaves the store as it was", () => {
    s().setRuleSets(sanitizeRuleSets([{ name: "Keep", rules: [{ name: "R", if: [], then: [] }] }], { makeId: () => "fixed" }));
    const before = s().ruleSets;
    const huge = [
      {
        name: "Huge",
        rules: Array.from({ length: 40 }, (_, i) => ({
          name: `Rule ${i}`,
          if: Array.from({ length: 8 }, () => ({ field: "label", op: "glob", value: "*".repeat(100) })),
          then: Array.from({ length: 8 }, () => ({ type: "add-tag", label: "L".repeat(100) })),
        })),
      },
    ];
    const res = s().setRuleSets(huge);
    expect(res.ok).toBe(false);
    expect(res.overBudget).toBe(true);
    expect(res.ruleSets[0].rules).toHaveLength(40); // the candidate is whole, not trimmed
    expect(s().ruleSets).toEqual(before); // the store kept what it had
  });
});

describe("runRules (manual run)", () => {
  beforeEach(reset);

  test("creates the tag, tags the card, makes the folder and moves it, all as ONE undoable step", () => {
    useGraphStore.setState({
      nodes: [file("shot", "png"), file("main", "ts")],
      edges: [],
      ruleSets: sanitizeRuleSets(
        [
          {
            name: "S",
            rules: [
              {
                name: "Shots",
                if: [{ field: "extension", op: "glob", value: "*.png" }],
                then: [
                  { type: "add-tag", label: "Images" },
                  { type: "move-to-folder", label: "Shots" },
                ],
              },
            ],
          },
        ],
        { makeId: () => "fixed" },
      ),
    });

    const plan = s().runRules();
    expect(plan.touched).toBe(1);

    const tag = s().tags.find((t) => t.label === "Images");
    expect(tag).toBeTruthy();
    expect(s().nodes.find((n) => n.id === "shot")!.data.tagIds).toEqual([tag!.id]);
    expect(s().nodes.find((n) => n.id === "main")!.data.tagIds ?? []).toEqual([]);

    const folder = folderOf("Shots")!;
    expect(folder).toBeTruthy();
    expect(s().edges.find((e) => e.target === "shot")!.source).toBe(folder.id);
    expect(s().nodes.find((n) => n.id === "shot")!.data.path).toBe("Shots/shot.png");
    expect(s().past).toHaveLength(1);

    s().undo();
    expect(s().tags).toEqual([]);
    expect(s().nodes.find((n) => n.id === "shot")!.data.tagIds ?? []).toEqual([]);
    expect(s().nodes.find((n) => n.data.type === "folder")).toBeUndefined();
    expect(s().nodes.find((n) => n.id === "shot")!.data.path).toBe("shot.png");
    expect(s().edges).toHaveLength(0);
    expect(s().past).toHaveLength(0);

    s().redo();
    expect(s().tags.map((t) => t.label)).toEqual(["Images"]);
    expect(s().nodes.find((n) => n.id === "shot")!.data.tagIds).toHaveLength(1);
    expect(folderOf("Shots")).toBeTruthy();
  });

  test("reuses an existing tag by label, removes tags, and adds no history when nothing matches", () => {
    const shot = file("shot", "png");
    shot.data.tagIds = ["t-old"];
    useGraphStore.setState({
      nodes: [shot],
      edges: [],
      tags: [
        { id: "t-old", label: "Old", color: "#f87171" },
        { id: "t-img", label: "Images", color: "#60a5fa" },
      ],
      ruleSets: sanitizeRuleSets(
        [
          {
            name: "S",
            rules: [
              {
                name: "Swap",
                if: [{ field: "extension", op: "equals", value: "png" }],
                then: [
                  { type: "add-tag", label: "Images" },
                  { type: "remove-tag", label: "Old" },
                ],
              },
            ],
          },
        ],
        { makeId: () => "fixed" },
      ),
    });

    s().runRules();
    expect(s().tags).toHaveLength(2); // existing tags reused, none created
    expect(s().nodes.find((n) => n.id === "shot")!.data.tagIds).toEqual(["t-img"]);
    expect(s().past).toHaveLength(1);

    // Nothing matches: no history entry.
    useGraphStore.setState({ nodes: [file("main", "ts")] });
    const plan = s().runRules();
    expect(plan.touched).toBe(0);
    expect(s().past).toHaveLength(1);
  });

  test("a rule matching a folder never moves it, and adds no history when only folders match", () => {
    const folder = {
      id: "renders",
      type: "folder",
      position: { x: 0, y: 0 },
      data: { label: "renders", path: "renders", type: "folder", tagIds: ["t1"] },
    } as unknown as FewerNode;
    useGraphStore.setState({
      nodes: [folder, file("shot", "png")],
      edges: [],
      tags: [{ id: "t1", label: "Asset", color: "#f87171" }],
      ruleSets: sanitizeRuleSets(
        [
          {
            name: "S",
            rules: [
              {
                name: "Assets",
                if: [{ field: "tag", op: "has", value: "Asset" }],
                then: [{ type: "move-to-folder", label: "Assets" }],
              },
            ],
          },
        ],
        { makeId: () => "fixed" },
      ),
    });
    const plan = s().runRules();
    expect(plan.foldersNotMoved).toBe(1);
    expect(plan.touched).toBe(0);
    expect(s().past).toHaveLength(0);
  });

  test("resolves a tag label to the exactly-spelled tag when the graph has two that differ only by case", () => {
    useGraphStore.setState({
      nodes: [file("shot", "png")],
      edges: [],
      tags: [
        { id: "t-lower", label: "work", color: "#f87171" },
        { id: "t-upper", label: "Work", color: "#60a5fa" },
      ],
      ruleSets: sanitizeRuleSets(
        [
          {
            name: "S",
            rules: [
              {
                name: "Tag work",
                if: [{ field: "extension", op: "equals", value: "png" }],
                then: [{ type: "add-tag", label: "Work" }],
              },
            ],
          },
        ],
        { makeId: () => "fixed" },
      ),
    });
    s().runRules();
    expect(s().nodes.find((n) => n.id === "shot")!.data.tagIds).toEqual(["t-upper"]);
  });

  test("below Pro a run is refused: blocked plan, nothing changed, no history", () => {
    useGraphStore.setState({
      tier: "free",
      nodes: [file("shot", "png")],
      edges: [],
      tags: [],
      ruleSets: sanitizeRuleSets(
        [
          {
            name: "S",
            rules: [
              {
                name: "Tag PNGs",
                if: [{ field: "extension", op: "glob", value: "*.png" }],
                then: [{ type: "add-tag", label: "Images" }],
              },
            ],
          },
        ],
        { makeId: () => "fixed" },
      ),
    });
    const plan = s().runRules();
    expect(plan.blocked).toBe("tier");
    expect(plan.touched).toBe(0);
    expect(s().nodes.find((n) => n.id === "shot")!.data.tagIds).toBeUndefined();
    expect(s().tags).toEqual([]);
    expect(s().past).toHaveLength(0);
  });
});

describe("applyRuleProfile (share import, T-272 child 4)", () => {
  beforeEach(reset);

  test("merges the profile's sets, runs them with the profile's tag colours, and re-applying adds nothing", () => {
    const doc = buildRuleDocument(
      sanitizeRuleSets(
        [
          {
            name: "Shared",
            rules: [
              {
                name: "Shots",
                if: [{ field: "extension", op: "glob", value: "*.png" }],
                then: [{ type: "add-tag", label: "Images" }],
              },
            ],
          },
        ],
        { makeId: () => "fixed" },
      ),
      [],
      "Studio pack",
    );
    const parsed = parseRuleDocument(doc, { makeId: () => "fixed" });
    if (!parsed.ok) throw new Error(parsed.error);
    // The exported document has no colour for Images (the graph had none); add one
    // to the profile so the run can use it.
    const profile = { ...parsed.profile, tags: [{ label: "Images", color: "#123456" }] };

    useGraphStore.setState({ nodes: [file("shot", "png")] });
    const first = s().applyRuleProfile(profile);
    expect(first.added).toBe(1);
    expect(s().ruleSets).toHaveLength(1);
    expect(s().ruleSets[0].name).toBe("Shared");
    expect(first.plan.touched).toBe(1);
    const tag = s().tags.find((t) => t.label === "Images")!;
    expect(tag).toBeTruthy();
    expect(tag.color).toBe("#123456");
    expect(s().nodes.find((n) => n.id === "shot")!.data.tagIds).toEqual([tag.id]);
    expect(s().past).toHaveLength(1);

    // Same profile again: the set is already here, the card already tagged.
    const again = s().applyRuleProfile(profile);
    expect(again.added).toBe(0);
    expect(s().ruleSets).toHaveLength(1);
    expect(again.plan.touched).toBe(0);
    expect(s().past).toHaveLength(1);
  });

  test("an add-tag action's own colour beats the profile's", () => {
    useGraphStore.setState({
      nodes: [file("shot", "png")],
      ruleSets: sanitizeRuleSets(
        [
          {
            name: "S",
            rules: [
              {
                name: "R",
                if: [{ field: "extension", op: "glob", value: "*.png" }],
                then: [{ type: "add-tag", label: "Images", color: "#abcdef" }],
              },
            ],
          },
        ],
        { makeId: () => "fixed" },
      ),
    });
    s().runRules({ tagColors: [{ label: "Images", color: "#123456" }] });
    expect(s().tags.find((t) => t.label === "Images")!.color).toBe("#abcdef");
  });

  test("replace: true swaps the account's list for the profile's and runs it", () => {
    useGraphStore.setState({
      nodes: [file("shot", "png")],
      ruleSets: sanitizeRuleSets([{ name: "Old", rules: [] }], { makeId: () => "old" }),
    });
    const parsed = parseRuleDocument(
      buildRuleDocument(
        sanitizeRuleSets(
          [
            {
              name: "New",
              rules: [
                {
                  name: "Tag PNGs",
                  if: [{ field: "extension", op: "glob", value: "*.png" }],
                  then: [{ type: "add-tag", label: "Images" }],
                },
              ],
            },
          ],
          { makeId: () => "fixed" },
        ),
        [],
        "Studio pack",
      ),
    );
    if (!parsed.ok) throw new Error(parsed.error);
    const res = s().applyRuleProfile(parsed.profile, { replace: true });
    expect(res.replaced).toBe(true);
    expect(res.added).toBe(1);
    expect(res.rejected).toBeNull();
    expect(s().ruleSets.map((x) => x.name)).toEqual(["New"]); // Old is gone
    expect(res.plan.touched).toBe(1);
    // Replacing with the same profile again still leaves one set and runs.
    const again = s().applyRuleProfile(parsed.profile, { replace: true });
    expect(s().ruleSets.map((x) => x.name)).toEqual(["New"]);
    expect(again.replaced).toBe(true);
  });

  test("merge refuses sets over the cap and reports how many did not fit", () => {
    const existing = Array.from({ length: MAX_RULE_SETS }, (_, i) =>
      sanitizeRuleSets([{ name: `Keep ${i}`, rules: [] }], { makeId: () => `keep-${i}` })[0],
    );
    useGraphStore.setState({ nodes: [file("shot", "png")], ruleSets: existing });
    const incoming = sanitizeRuleSets(
      [
        {
          name: "Extra",
          rules: [
            {
              name: "Tag PNGs",
              if: [{ field: "extension", op: "glob", value: "*.png" }],
              then: [{ type: "add-tag", label: "Images" }],
            },
          ],
        },
      ],
      { makeId: () => "extra" },
    );
    const res = s().applyRuleProfile({ name: "Over", ruleSets: incoming });
    expect(res.added).toBe(0);
    expect(res.rejected).toEqual({ count: 1, reason: "limit" });
    expect(res.plan.touched).toBe(0);
    expect(s().ruleSets).toHaveLength(MAX_RULE_SETS);
    expect(s().ruleSets.some((x) => x.name === "Extra")).toBe(false);
    expect(s().past).toHaveLength(0); // nothing ran, nothing recorded
  });

  test("merge imports what fits and reports what did not", () => {
    const existing = Array.from({ length: MAX_RULE_SETS - 1 }, (_, i) =>
      sanitizeRuleSets([{ name: `Keep ${i}`, rules: [] }], { makeId: () => `keep-${i}` })[0],
    );
    useGraphStore.setState({ nodes: [file("shot", "png")], ruleSets: existing });
    const incoming = sanitizeRuleSets(
      [
        { name: "Fits", rules: [{ name: "R1", if: [{ field: "extension", op: "equals", value: "png" }], then: [{ type: "add-tag", label: "Images" }] }] },
        { name: "Over 1", rules: [] },
        { name: "Over 2", rules: [] },
      ],
      { makeId: () => "in" },
    );
    const res = s().applyRuleProfile({ name: "Mixed", ruleSets: incoming });
    expect(res.added).toBe(1);
    expect(res.rejected).toEqual({ count: 2, reason: "limit" });
    expect(s().ruleSets).toHaveLength(MAX_RULE_SETS);
    expect(s().ruleSets.some((x) => x.name === "Fits")).toBe(true);
    expect(res.plan.touched).toBe(1);
    expect(s().past).toHaveLength(1);
  });

  test("below Pro importing a profile is refused and writes nothing", () => {
    useGraphStore.setState({ tier: "free", nodes: [file("shot", "png")] });
    const incoming = sanitizeRuleSets(
      [
        {
          name: "S",
          rules: [
            {
              name: "Tag PNGs",
              if: [{ field: "extension", op: "glob", value: "*.png" }],
              then: [{ type: "add-tag", label: "Images" }],
            },
          ],
        },
      ],
      { makeId: () => "fixed" },
    );
    const res = s().applyRuleProfile({ name: "P", ruleSets: incoming });
    expect(res.added).toBe(0);
    expect(res.plan.blocked).toBe("tier");
    expect(s().ruleSets).toEqual([]);
    expect(s().tags).toEqual([]);
    expect(s().past).toHaveLength(0);
  });
});

describe("checkRules (dry run, T-396)", () => {
  beforeEach(reset);

  test("returns the plan without touching the graph, the tags or the history", () => {
    useGraphStore.setState({
      nodes: [file("shot", "png")],
      ruleSets: sanitizeRuleSets(
        [
          {
            name: "S",
            rules: [
              {
                name: "Shots",
                if: [{ field: "extension", op: "glob", value: "*.png" }],
                then: [{ type: "add-tag", label: "Images" }],
              },
            ],
          },
        ],
        { makeId: () => "fixed" },
      ),
    });
    const plan = s().checkRules();
    expect(plan.touched).toBe(1);
    expect(plan.summaries[0]).toMatchObject({ matched: 1, tagged: 1, moved: 0 });
    expect(plan.tagsToCreate).toEqual([{ label: "Images" }]);
    // Dry run: nothing written.
    expect(s().tags).toEqual([]);
    expect(s().nodes[0].data.tagIds).toBeUndefined();
    expect(s().past).toHaveLength(0);
  });

  test("below Pro it reports the run as blocked instead of planning", () => {
    useGraphStore.setState({ tier: "free", nodes: [file("shot", "png")] });
    expect(s().checkRules().blocked).toBe("tier");
  });
});
