import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useGraphStore } from "@/store/graphStore";
import { sanitizeRuleSets } from "@/lib/fewer/rules";
import type { FewerNode } from "@/lib/fewer/types";
import { RulesPanel } from "@/components/fewer/RulesPanel";

/**
 * T-272 child 3 and the editor pass (T-396): the Rules panel edits the
 * account rule sets (sanitized by the store on write), checks them as a dry
 * run and runs them on the open graph in one undoable step. Text fields commit
 * on blur or Enter; switches, selects and add/remove commit at once.
 */
const initial = useGraphStore.getInitialState();
const s = () => useGraphStore.getState();

function shot(): FewerNode {
  return {
    id: "shot",
    type: "file",
    position: { x: 0, y: 0 },
    data: { label: "shot", path: "shot.png", type: "file", extension: "png", size: 10, depth: 0, isRoot: true },
    style: { width: 220, height: 58 },
  } as unknown as FewerNode;
}

const oneSet = (over: { name?: string } = {}) =>
  sanitizeRuleSets(
    [
      {
        name: over.name ?? "S",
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
  );

/** Open a shadcn (Radix) Select by its trigger label and pick an option by text. */
function pickSelect(label: string, optionText: string) {
  const trigger = screen.getByLabelText(label);
  fireEvent.focus(trigger);
  fireEvent.keyDown(trigger, { key: "ArrowDown" });
  fireEvent.click(screen.getByRole("option", { name: optionText }));
}

beforeEach(() => {
  useGraphStore.setState({
    ...initial,
    nodes: [],
    edges: [],
    tags: [],
    ruleSets: [],
    tier: "pro",
    past: [],
    future: [],
    viewSettings: {},
    activeLeafId: null,
    hiddenIds: [],
    graphVersion: 0,
  });
});
afterEach(cleanup);

describe("RulesPanel", () => {
  test("below Pro the section does not exist: the panel renders nothing", () => {
    useGraphStore.setState({ tier: "free" });
    const { container } = render(<RulesPanel />);
    expect(container.querySelector("[data-rules-panel]")).toBeNull();
    expect(container.textContent).toBe("");
  });

  test("adds, edits, disables and deletes a rule set and its rule, and the store holds the sanitized shape", () => {
    render(<RulesPanel />);
    expect(screen.getByText(/No rules yet/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Add rule set/i }));
    expect(s().ruleSets).toHaveLength(1);
    expect(s().ruleSets[0].name).toBe("New rule set");
    expect(s().ruleSets[0].enabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: /^Rule$/i }));
    expect(s().ruleSets[0].rules).toHaveLength(1);
    const rule = s().ruleSets[0].rules[0];
    expect(rule.when).toEqual(["manual"]);
    expect(rule.if).toHaveLength(1);
    expect(rule.then).toHaveLength(1);
    // Rows carry stable ids for React keys.
    expect(rule.if[0].id).toBeTruthy();
    expect(rule.then[0].id).toBeTruthy();

    // Text fields commit on blur.
    const name = screen.getByLabelText("Rule name") as HTMLInputElement;
    fireEvent.change(name, { target: { value: "Tag shots" } });
    expect(s().ruleSets[0].rules[0].name).toBe("New rule"); // draft only so far
    fireEvent.blur(name);
    expect(s().ruleSets[0].rules[0].name).toBe("Tag shots");

    const value = screen.getByLabelText("Condition value") as HTMLInputElement;
    fireEvent.change(value, { target: { value: "*.png" } });
    fireEvent.blur(value);
    expect(s().ruleSets[0].rules[0].if[0]).toMatchObject({ field: "extension", op: "glob", value: "*.png" });

    const label = screen.getByLabelText("Action label") as HTMLInputElement;
    fireEvent.change(label, { target: { value: "Images" } });
    fireEvent.blur(label);
    expect(s().ruleSets[0].rules[0].then[0]).toMatchObject({ type: "add-tag", label: "Images" });

    // Enter commits like leaving the field does.
    const set = screen.getByLabelText("Rule set name") as HTMLInputElement;
    fireEvent.change(set, { target: { value: "Daily" } });
    fireEvent.keyDown(set, { key: "Enter" });
    if ((set as HTMLInputElement).blur) fireEvent.blur(set);
    expect(s().ruleSets[0].name).toBe("Daily");

    // A select commits at once: switching to remove-tag keeps the label.
    pickSelect("Action type", "Remove tag");
    expect(s().ruleSets[0].rules[0].then[0]).toMatchObject({ type: "remove-tag", label: "Images" });

    // The switch disables the rule.
    fireEvent.click(screen.getByLabelText("Enable rule"));
    expect(s().ruleSets[0].rules[0].enabled).toBe(false);

    // Delete is a two-step confirm: the first click only arms it.
    fireEvent.click(screen.getByLabelText("Delete rule"));
    expect(s().ruleSets[0].rules).toHaveLength(1);
    fireEvent.click(screen.getByLabelText("Cancel delete rule"));
    expect(s().ruleSets[0].rules).toHaveLength(1);
    fireEvent.click(screen.getByLabelText("Delete rule"));
    fireEvent.click(screen.getByLabelText("Confirm delete rule"));
    expect(s().ruleSets[0].rules).toHaveLength(0);
    fireEvent.click(screen.getByLabelText("Delete rule set"));
    expect(s().ruleSets).toHaveLength(1);
    fireEvent.click(screen.getByLabelText("Confirm delete rule set"));
    expect(s().ruleSets).toHaveLength(0);
  });

  test("Run applies the rule to the open graph in one undoable step", () => {
    useGraphStore.setState({ nodes: [shot()], ruleSets: oneSet() });
    render(<RulesPanel />);

    const run = screen.getByRole("button", { name: /^Run$/i });
    expect(run.getAttribute("disabled")).toBeNull();
    act(() => {
      fireEvent.click(run);
    });

    const tag = s().tags.find((t) => t.label === "Images");
    expect(tag).toBeTruthy();
    expect(s().nodes.find((n) => n.id === "shot")!.data.tagIds).toEqual([tag!.id]);
    expect(s().past).toHaveLength(1);

    act(() => {
      s().undo();
    });
    expect(s().tags).toEqual([]);
    expect(s().nodes.find((n) => n.id === "shot")!.data.tagIds ?? []).toEqual([]);
  });

  test("Check paints the plan without touching the graph, and an edit clears it", () => {
    useGraphStore.setState({ nodes: [shot()], ruleSets: oneSet() });
    render(<RulesPanel />);
    fireEvent.click(screen.getByRole("button", { name: /^Check$/i }));
    const strip = screen.getByLabelText("Rule check result");
    expect(strip.textContent).toContain("Shots: 1 match, 1 tagged, 0 moved");
    expect(strip.textContent).toContain("1 card would change.");
    // Dry run: nothing changed, no history.
    expect(s().tags).toEqual([]);
    expect(s().nodes[0].data.tagIds).toBeUndefined();
    expect(s().past).toHaveLength(0);
    // Editing clears the result.
    fireEvent.click(screen.getByLabelText("Enable rule"));
    expect(screen.queryByLabelText("Rule check result")).toBeNull();
  });

  test("a half-built rule says why it will be skipped, and a blocked regex says why", () => {
    render(<RulesPanel />);
    fireEvent.click(screen.getByRole("button", { name: /Add rule set/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Rule$/i }));
    expect(screen.getByText(/Skipped: a condition or an action is missing a value/i)).toBeTruthy();

    // Filling the condition alone is not enough: the action still has no name.
    const value = screen.getByLabelText("Condition value") as HTMLInputElement;
    fireEvent.change(value, { target: { value: "*.png" } });
    fireEvent.blur(value);
    expect(screen.getByText(/Skipped: a condition or an action is missing a value/i)).toBeTruthy();
    const actionLabel = screen.getByLabelText("Action label") as HTMLInputElement;
    fireEvent.change(actionLabel, { target: { value: "Images" } });
    fireEvent.blur(actionLabel);
    expect(screen.queryByText(/Skipped:/i)).toBeNull();

    pickSelect("Condition operator", "matches regex");
    const pattern = screen.getByLabelText("Condition value") as HTMLInputElement;
    fireEvent.change(pattern, { target: { value: "(a+)+$" } });
    fireEvent.blur(pattern);
    expect(screen.getByText(/Skipped: nested quantifier/i)).toBeTruthy();
  });

  test("tag and folder fields start empty and offer every existing tag/folder as a suggestion", () => {
    useGraphStore.setState({
      tags: [{ id: "t1", label: "code", color: "#f87171" }],
      nodes: [
        {
          id: "shots",
          type: "folder",
          position: { x: 0, y: 0 },
          data: { label: "Shots", path: "Shots", type: "folder", size: 0, depth: 0 },
        } as unknown as FewerNode,
      ],
    });
    render(<RulesPanel />);
    fireEvent.click(screen.getByRole("button", { name: /Add rule set/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Rule$/i }));

    // Empty label: the suggestion popover lists every existing name, and a new
    // tag can be typed instead of picked.
    const label = screen.getByLabelText("Action label") as HTMLInputElement;
    expect(label.value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Show tag suggestions" }));
    const tagOptions = screen.getAllByRole("option").map((o) => o.textContent);
    expect(tagOptions).toContain("code");
    // Typing a name that is not in the graph offers to use it.
    const search = screen.getByPlaceholderText("Search tags or type a new name");
    fireEvent.change(search, { target: { value: "fresh" } });
    fireEvent.click(screen.getByRole("option", { name: /Use "fresh"/ }));
    expect(s().ruleSets[0].rules[0].then[0]).toMatchObject({ type: "add-tag", label: "fresh" });
    expect((screen.getByLabelText("Action label") as HTMLInputElement).value).toBe("fresh");

    // Move into folder swaps the list to the folders in the graph.
    pickSelect("Action type", "Move into folder");
    fireEvent.click(screen.getByRole("button", { name: "Show folder suggestions" }));
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toContain("Shots");
  });

  test("the Type condition picks a category from the list and writes its id", () => {
    render(<RulesPanel />);
    fireEvent.click(screen.getByRole("button", { name: /Add rule set/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Rule$/i }));
    pickSelect("Condition field", "Type");
    const value = screen.getByLabelText("Condition value");
    fireEvent.focus(value);
    fireEvent.keyDown(value, { key: "ArrowDown" });
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toContain("Images");
    fireEvent.click(screen.getByRole("option", { name: "Images" }));
    expect(s().ruleSets[0].rules[0].if[0]).toMatchObject({ field: "category", op: "equals", value: "image" });
  });

  test("a tag condition naming a tag the graph lacks is flagged", () => {
    render(<RulesPanel />);
    fireEvent.click(screen.getByRole("button", { name: /Add rule set/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Rule$/i }));
    pickSelect("Condition field", "Tag");
    const value = screen.getByLabelText("Condition value") as HTMLInputElement;
    fireEvent.change(value, { target: { value: "Missing" } });
    fireEvent.blur(value);
    expect(screen.getByText(/No tag named "Missing" in this graph yet/i)).toBeTruthy();
  });

  test("an add-tag action's colour opens the project colour picker, and Default clears it", () => {
    render(<RulesPanel />);
    fireEvent.click(screen.getByRole("button", { name: /Add rule set/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Rule$/i }));
    const swatch = screen.getByLabelText("Tag colour");
    expect(swatch.tagName).toBe("BUTTON");
    fireEvent.click(swatch);
    const hex = screen.getByLabelText("Tag colour hex value") as HTMLInputElement;
    fireEvent.change(hex, { target: { value: "#f87171" } });
    expect(s().ruleSets[0].rules[0].then[0]).toMatchObject({ type: "add-tag", color: "#f87171" });
    // The picker stays open after a change so the colour can be adjusted.
    fireEvent.click(screen.getByRole("button", { name: /^Default colour$/i }));
    expect((s().ruleSets[0].rules[0].then[0] as { color?: string }).color).toBeUndefined();
  });

  test("an action naming an existing tag shows that tag's colour instead of the picker", () => {
    useGraphStore.setState({
      tags: [
        { id: "t1", label: "code", color: "#f87171" },
        { id: "t2", label: "test", color: "#a3e635" },
      ],
    });
    render(<RulesPanel />);
    fireEvent.click(screen.getByRole("button", { name: /Add rule set/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Rule$/i }));
    // A new name gets the picker.
    expect(screen.getByLabelText("Tag colour")).toBeTruthy();
    const label = screen.getByLabelText("Action label") as HTMLInputElement;
    fireEvent.change(label, { target: { value: "code" } });
    fireEvent.blur(label);
    const dot = screen.getByLabelText("Existing tag colour") as HTMLElement;
    expect(dot.getAttribute("title")).toContain("code");
    expect(dot.style.background).toBeTruthy();
    expect(screen.queryByLabelText("Tag colour")).toBeNull();
    // Back to a new name: the picker returns.
    fireEvent.change(label, { target: { value: "fresh" } });
    fireEvent.blur(label);
    expect(screen.queryByLabelText("Existing tag colour")).toBeNull();
    expect(screen.getByLabelText("Tag colour")).toBeTruthy();
  });

  test("rules and rule sets can be reordered, since the order is the run order", () => {
    useGraphStore.setState({
      ruleSets: sanitizeRuleSets(
        [
          {
            name: "S",
            rules: [
              { name: "First", if: [{ field: "label", op: "contains", value: "a" }], then: [{ type: "add-tag", label: "A" }] },
              { name: "Second", if: [{ field: "label", op: "contains", value: "b" }], then: [{ type: "add-tag", label: "B" }] },
            ],
          },
        ],
        { makeId: () => "fixed" },
      ),
    });
    render(<RulesPanel />);
    fireEvent.click(screen.getAllByLabelText("Move rule down")[0]);
    expect(s().ruleSets[0].rules.map((r) => r.name)).toEqual(["Second", "First"]);
    fireEvent.click(screen.getAllByLabelText("Move rule up")[1]);
    expect(s().ruleSets[0].rules.map((r) => r.name)).toEqual(["First", "Second"]);
    // Only one set here: both set-level move buttons are disabled.
    expect((screen.getByLabelText("Move rule set up") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByLabelText("Move rule set down") as HTMLButtonElement).disabled).toBe(true);
  });

  test("import can replace the list instead of merging, when the box is ticked", async () => {
    useGraphStore.setState({ ruleSets: sanitizeRuleSets([{ name: "Mine", rules: [] }], { makeId: () => "mine" }) });
    render(<RulesPanel />);
    const doc = {
      kind: "fewer-rules",
      version: 1,
      name: "Pack",
      tags: [],
      ruleSets: [{ name: "Theirs", enabled: true, rules: [] }],
    };
    fireEvent.click(screen.getByLabelText("Replace my rule sets on import"));
    const input = screen.getByLabelText("Import rules file") as HTMLInputElement;
    const file = new File([JSON.stringify(doc)], "pack.json", { type: "application/json" });
    await act(async () => {
      fireEvent.change(input, { target: { files: [file] } });
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(s().ruleSets.map((x) => x.name)).toEqual(["Theirs"]);
    expect(screen.getByText(/Replaced your rule sets with 1 rule set from "Pack"/i)).toBeTruthy();
  });

  test("shows the share controls and the capacity footer", () => {
    render(<RulesPanel />);
    expect(screen.getByLabelText("Profile name")).toBeTruthy();
    expect((screen.getByRole("button", { name: /Export/i }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByLabelText("Import rules file")).toBeTruthy();
    expect(screen.getByText(/0\/20 sets, 0 rules, .* of 63 KB synced/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Add rule set/i }));
    expect((screen.getByRole("button", { name: /Export/i }) as HTMLButtonElement).disabled).toBe(false);
  });

  test("Run and Check are disabled while there is nothing to run on", () => {
    render(<RulesPanel />);
    expect((screen.getByRole("button", { name: /^Run$/i }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: /^Check$/i }) as HTMLButtonElement).disabled).toBe(true);
  });
});
