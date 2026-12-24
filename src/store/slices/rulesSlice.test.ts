import { beforeEach, describe, expect, test } from "bun:test";
import { useGraphStore } from "@/store/graphStore";

/**
 * T-272 child 2: the rules live in the store as `ruleSets`, and `setRuleSets`
 * sanitizes on the way in so neither the settings sync nor the engine ever
 * sees a shape the model does not define.
 */
describe("rulesSlice", () => {
  const s = () => useGraphStore.getState();

  beforeEach(() => {
    useGraphStore.setState({ ruleSets: [] });
  });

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
