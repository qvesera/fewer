import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useGraphStore } from "@/store/graphStore";
import { sanitizeRuleSets } from "@/lib/fewer/rules";
import type { FewerNode } from "@/lib/fewer/types";
import { RulesPanel } from "@/components/fewer/RulesPanel";

/**
 * T-272 child 3: the Rules panel edits the account rule sets (sanitized by the
 * store on write) and runs them on the open graph in one undoable step. Text
 * fields commit on blur; switches, selects and add/remove commit at once.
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

    // Text fields commit on blur.
    const name = screen.getByLabelText("Rule name") as HTMLInputElement;
    fireEvent.change(name, { target: { value: "Tag shots" } });
    expect(s().ruleSets[0].rules[0].name).toBe("New rule"); // draft only so far
    fireEvent.blur(name);
    expect(s().ruleSets[0].rules[0].name).toBe("Tag shots");

    const value = screen.getByLabelText("Condition value") as HTMLInputElement;
    fireEvent.change(value, { target: { value: "*.png" } });
    fireEvent.blur(value);
    expect(s().ruleSets[0].rules[0].if[0]).toEqual({ field: "extension", op: "glob", value: "*.png" });

    const label = screen.getByLabelText("Action label") as HTMLInputElement;
    fireEvent.change(label, { target: { value: "Images" } });
    fireEvent.blur(label);
    expect(s().ruleSets[0].rules[0].then[0]).toEqual({ type: "add-tag", label: "Images" });

    // A select commits at once: switching to remove-tag keeps the label.
    fireEvent.change(screen.getByLabelText("Action type"), { target: { value: "remove-tag" } });
    expect(s().ruleSets[0].rules[0].then[0]).toEqual({ type: "remove-tag", label: "Images" });

    // The switch disables the rule.
    fireEvent.click(screen.getByLabelText("Enable rule"));
    expect(s().ruleSets[0].rules[0].enabled).toBe(false);

    // Delete the rule, then the set.
    fireEvent.click(screen.getByLabelText("Delete rule"));
    expect(s().ruleSets[0].rules).toHaveLength(0);
    fireEvent.click(screen.getByLabelText("Delete rule set"));
    expect(s().ruleSets).toHaveLength(0);
  });

  test("Run applies the rule to the open graph in one undoable step", () => {
    useGraphStore.setState({
      nodes: [shot()],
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

  test("shows the share controls: profile name, Export (disabled until there is a set) and Import", () => {
    render(<RulesPanel />);
    expect(screen.getByLabelText("Profile name")).toBeTruthy();
    expect((screen.getByRole("button", { name: /Export/i }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByLabelText("Import rules file")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Add rule set/i }));
    expect((screen.getByRole("button", { name: /Export/i }) as HTMLButtonElement).disabled).toBe(false);
  });

  test("Run is disabled while there is nothing to run on", () => {
    render(<RulesPanel />);
    expect((screen.getByRole("button", { name: /^Run$/i }) as HTMLButtonElement).disabled).toBe(true);
  });
});
