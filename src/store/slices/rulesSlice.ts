"use client";
// Rules slice: the account-scoped automation rule sets (T-272) and the manual
// run that applies them. State only; the engine is lib/fewer/rules.ts, the
// panel that edits them is components/fewer/RulesPanel.tsx. Writes go through
// sanitizeRuleSets so the store can never hold a shape the settings sync or
// the engine would choke on.
import type { StateCreator } from "zustand";
import { v4 as uuid } from "uuid";
import type { GraphState } from "./types";
import type { HistoryOp, SetNodeTagsOp, Tag } from "@/lib/fewer/types";
import { TAG_PALETTE } from "@/lib/fewer/tags";
import {
  evaluateRules,
  sanitizeRuleSets,
  type RuleRunPlan,
  type RuleSet,
  type RuleTrigger,
} from "@/lib/fewer/rules";
import { sortEdges } from "@/lib/fewer/importMerge";
import { applySearchHighlight } from "./searchHighlight";
import { captureViewState, viewStateOp } from "./historySlice";
import { applyFolderPlan } from "./graph/nodes/organize";
import { mergeRuleSets, type RuleTagDef } from "@/lib/fewer/ruleProfiles";

/** What an applied profile did: sets merged in, and the run that followed. */
export interface RuleProfileApplied {
  /** Rule sets that were added (0 when the profile was already imported). */
  added: number;
  plan: RuleRunPlan;
}

export type RulesSliceCreator = StateCreator<
  GraphState,
  [],
  [],
  {
    ruleSets: RuleSet[];
    setRuleSets: (next: unknown) => void;
    runRules: (opts?: { tagColors?: RuleTagDef[]; trigger?: RuleTrigger }) => RuleRunPlan;
    /** Merge a validated profile's rule sets into the account's and run them. */
    applyRuleProfile: (profile: {
      name?: string;
      tags?: RuleTagDef[];
      ruleSets: RuleSet[];
    }) => RuleProfileApplied;
  }
>;

export const createRulesSlice: RulesSliceCreator = (set, get) => ({
  ruleSets: [],
  setRuleSets: (next) => set({ ruleSets: sanitizeRuleSets(next) }),

  /**
   * Run the enabled rule sets on the graph the user is looking at: the manual
   * trigger (T-272 child 3). The whole run is ONE history entry: folder/move
   * ops (shared with organize), then the `set-node-tags` diff, then, when the
   * run created tags, the registry change as a `view-state` op LAST so undo
   * and redo pick `before`/`after` up the way `deleteTag` records it.
   * Returns the plan so the caller can toast it with `ruleRunToast`.
   *
   * `tagColors` (from an applied profile's tag definitions) gives a colour to
   * a tag the run creates; an `add-tag` action's own colour still wins.
   *
   * `trigger` is the seam for more triggers (T-272 child 5): `evaluateRules`
   * filters rules by their `when` list, so an `import` or `tag` trigger later
   * calls this same action with its own trigger and nothing else changes.
   */
  runRules: (opts) => {
    const state = get();
    const plan = evaluateRules(state.nodes, state.edges, state.tags, state.ruleSets, {
      trigger: opts?.trigger ?? "manual",
    });
    if (plan.touched === 0) return plan;

    const ops: HistoryOp[] = [];
    const colorByLabel = new Map<string, string>();
    for (const t of opts?.tagColors ?? []) {
      const lower = t.label.trim().toLowerCase();
      if (lower && t.color && !colorByLabel.has(lower)) colorByLabel.set(lower, t.color);
    }

    // Tags the run needs, matched by label: existing ones are reused, missing
    // ones are created (the action's colour, a profile's colour, the palette).
    const nextTags: Tag[] = [...state.tags];
    const tagIdByLabel = new Map<string, string>();
    for (const tag of state.tags) tagIdByLabel.set(tag.label.trim().toLowerCase(), tag.id);
    let createdTags = false;
    for (const { label, color } of plan.tagsToCreate) {
      const lower = label.trim().toLowerCase();
      if (!lower || tagIdByLabel.has(lower)) continue;
      const tag: Tag = {
        id: `tag-${uuid().slice(0, 8)}`,
        label: label.trim(),
        color: color ?? colorByLabel.get(lower) ?? TAG_PALETTE[nextTags.length % TAG_PALETTE.length],
      };
      nextTags.push(tag);
      tagIdByLabel.set(lower, tag.id);
      createdTags = true;
    }

    // Tag assignments: one set-node-tags diff across every rule.
    let workNodes = state.nodes;
    let workEdges = state.edges;
    const changes: SetNodeTagsOp["changes"] = [];
    if (plan.tagOps.length > 0) {
      const byNode = new Map(plan.tagOps.map((o) => [o.nodeId, o] as const));
      workNodes = state.nodes.map((n) => {
        const op = byNode.get(n.id);
        if (!op) return n;
        const from = n.data.tagIds ?? [];
        const removeIds = new Set(
          op.remove
            .map((l) => tagIdByLabel.get(l.trim().toLowerCase()))
            .filter((id): id is string => !!id),
        );
        const addIds = op.add
          .map((l) => tagIdByLabel.get(l.trim().toLowerCase()))
          .filter((id): id is string => !!id && !from.includes(id) && !removeIds.has(id));
        const to = [...from.filter((id) => !removeIds.has(id)), ...addIds];
        if (to.length === from.length && to.every((t, i) => t === from[i])) return n;
        changes.push({ nodeId: n.id, from, to });
        return { ...n, data: { ...n.data, tagIds: to } };
      });
    }

    // Folders and moves, through the same planner and ops as organize.
    if (plan.moves.length > 0) {
      const applied = applyFolderPlan(get, { nodes: workNodes, edges: workEdges }, plan, ops);
      workNodes = applied.nodes;
      workEdges = applied.edges;
    }
    if (changes.length > 0) ops.push({ type: "set-node-tags", changes });
    if (createdTags) {
      const before = { ...captureViewState(state), tags: state.tags };
      ops.push(viewStateOp(before, { ...before, tags: nextTags }));
    }

    get().pushOp(ops);
    set({
      nodes: applySearchHighlight(workNodes, state.searchQuery, get().categoryFilter),
      edges: sortEdges(workEdges, workNodes),
      tags: nextTags,
      graphVersion: get().graphVersion + 1,
    });
    return plan;
  },

  /**
   * Apply a rule profile (T-272 child 4): merge its rule sets into the
   * account's (an already-imported set is skipped, ids never collide) and run
   * the rules on the open graph at once, giving tags the run creates the
   * profile's colours. Two separate effects: the merge is an account setting
   * (no history), the run is one undoable graph step.
   */
  applyRuleProfile: (profile) => {
    const state = get();
    const incoming = sanitizeRuleSets(profile.ruleSets);
    const { ruleSets, added } = mergeRuleSets(state.ruleSets, incoming);
    if (added > 0) set({ ruleSets: sanitizeRuleSets(ruleSets) });
    const plan = get().runRules({ tagColors: profile.tags });
    return { added, plan };
  },
});
