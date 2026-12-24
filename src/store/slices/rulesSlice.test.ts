import { beforeEach, describe, expect, test } from "bun:test";
import { useGraphStore } from "@/store/graphStore";
import { sanitizeRuleSets } from "@/lib/fewer/rules";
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
    expect(rule.if).toEqual([{ field: "extension", op: "glob", value: "*.png" }]);
    expect(rule.then).toEqual([{ type: "add-tag", label: "Images" }]);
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
});
