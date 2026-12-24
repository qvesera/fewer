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
  MAX_RULE_SETS,
  emptyRulePlan,
  evaluateRules,
  ruleSetsOverBudget,
  sanitizeRuleSets,
  type RuleRunPlan,
  type RuleSet,
  type RuleTrigger,
} from "@/lib/fewer/rules";
import { sortEdges } from "@/lib/fewer/importMerge";
import { can } from "@/lib/fewer/tiers";
import { applySearchHighlight } from "./searchHighlight";
import { captureViewState, viewStateOp } from "./historySlice";
import { applyFolderPlan } from "./graph/nodes/organize";
import { mergeRuleSets, type RuleMergeRejection, type RuleTagDef } from "@/lib/fewer/ruleProfiles";

/** What a rule-set write did: `ok: false, overBudget: true` means the list was
 *  refused (the store keeps what it had) because it would not fit the sync
 *  payload budget. Nothing is ever trimmed behind the user's back. */
export interface RuleSetsWriteResult {
  ok: boolean;
  overBudget: boolean;
  ruleSets: RuleSet[];
}

/** What an applied profile did: sets merged in (or replaced), and the run
 *  that followed. `rejected` means nothing was imported at all. */
export interface RuleProfileApplied {
  /** Rule sets that were added (0 when the profile was already imported). */
  added: number;
  /** True when the import replaced the account's list instead of merging. */
  replaced: boolean;
  /** Sets that did not fit (cap or payload budget); nothing was imported then. */
  rejected: RuleMergeRejection | null;
  plan: RuleRunPlan;
}

export type RulesSliceCreator = StateCreator<
  GraphState,
  [],
  [],
  {
    ruleSets: RuleSet[];
    setRuleSets: (next: unknown) => RuleSetsWriteResult;
    runRules: (opts?: { tagColors?: RuleTagDef[]; trigger?: RuleTrigger }) => RuleRunPlan;
    /** Dry run: the same plan `runRules` would apply, without touching graph or history. */
    checkRules: (opts?: { trigger?: RuleTrigger }) => RuleRunPlan;
    /** Merge (or replace) a validated profile's rule sets into the account's and run them. */
    applyRuleProfile: (
      profile: {
        name?: string;
        tags?: RuleTagDef[];
        ruleSets: RuleSet[];
      },
      opts?: { replace?: boolean },
    ) => RuleProfileApplied;
  }
>;

export const createRulesSlice: RulesSliceCreator = (set, get) => ({
  ruleSets: [],
  setRuleSets: (next) => {
    const ruleSets = sanitizeRuleSets(next, { enforceBudget: false });
    if (ruleSetsOverBudget(ruleSets)) {
      return { ok: false, overBudget: true, ruleSets };
    }
    set({ ruleSets });
    return { ok: true, overBudget: false, ruleSets };
  },

  /**
   * Dry run (T-396): what a run would do, without touching the graph or the
   * history. The panel's Check button paints the per-rule summaries from it.
   */
  checkRules: (opts) => {
    const state = get();
    if (!can("rules", state.tier)) {
      return { ...emptyRulePlan(opts?.trigger ?? "manual"), blocked: "tier" };
    }
    return evaluateRules(state.nodes, state.edges, state.tags, state.ruleSets, {
      trigger: opts?.trigger ?? "manual",
    });
  },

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
    // Pro only: the engine is gated here too, so a future trigger (import, tag)
    // or a downgraded account's synced rule sets cannot run for free.
    if (!can("rules", state.tier)) {
      return { ...emptyRulePlan(opts?.trigger ?? "manual"), blocked: "tier" };
    }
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

    // Tags the run needs, matched by label: existing ones are reused (an exact
    // spelling wins over a case-insensitive match), missing ones are created
    // (the action's colour, a profile's colour, the palette).
    const nextTags: Tag[] = [...state.tags];
    const exactIdByLabel = new Map<string, string>();
    const lowerIdByLabel = new Map<string, string>();
    for (const tag of state.tags) {
      const raw = tag.label.trim();
      if (!raw) continue;
      if (!exactIdByLabel.has(raw)) exactIdByLabel.set(raw, tag.id);
      const lower = raw.toLowerCase();
      if (!lowerIdByLabel.has(lower)) lowerIdByLabel.set(lower, tag.id);
    }
    const resolveTagId = (label: string): string | undefined => {
      const raw = label.trim();
      return exactIdByLabel.get(raw) ?? lowerIdByLabel.get(raw.toLowerCase());
    };
    let createdTags = false;
    for (const { label, color } of plan.tagsToCreate) {
      const raw = label.trim();
      const lower = raw.toLowerCase();
      if (!lower || lowerIdByLabel.has(lower)) continue;
      const tag: Tag = {
        id: `tag-${uuid().slice(0, 8)}`,
        label: raw,
        color: color ?? colorByLabel.get(lower) ?? TAG_PALETTE[nextTags.length % TAG_PALETTE.length],
      };
      nextTags.push(tag);
      exactIdByLabel.set(raw, tag.id);
      lowerIdByLabel.set(lower, tag.id);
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
          op.remove.map(resolveTagId).filter((id): id is string => !!id),
        );
        const addIds = op.add
          .map(resolveTagId)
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

    // Nothing landed (e.g. a tag id that no longer resolves): leave the graph
    // and its history alone instead of pushing an empty undo step.
    if (ops.length === 0) return plan;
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
   * account's (an already-imported set is skipped, ids never collide) or, with
   * `replace: true`, swap the account's list for the profile's; then run the
   * rules on the open graph at once, giving tags the run creates the profile's
   * colours. Two separate effects: the list change is an account setting (no
   * history), the run is one undoable graph step.
   *
   * The limit and payload-budget checks happen BEFORE anything is written: a
   * profile that does not fit is refused whole (`rejected`, `added: 0`,
   * nothing run) instead of being reported as imported and then trimmed away.
   */
  applyRuleProfile: (profile, opts) => {
    const state = get();
    if (!can("rules", state.tier)) {
      return {
        added: 0,
        replaced: false,
        rejected: null,
        plan: { ...emptyRulePlan(), blocked: "tier" },
      };
    }
    const replace = opts?.replace === true;
    const incoming = sanitizeRuleSets(profile.ruleSets, { enforceBudget: false });
    let next: RuleSet[] = state.ruleSets;
    let added = 0;
    let replaced = false;
    let rejected: RuleMergeRejection | null = null;
    if (replace) {
      if (profile.ruleSets.length > MAX_RULE_SETS || incoming.length > MAX_RULE_SETS) {
        rejected = { count: profile.ruleSets.length, reason: "limit" };
      } else if (ruleSetsOverBudget(incoming)) {
        rejected = { count: incoming.length, reason: "size" };
      } else {
        next = incoming;
        added = incoming.length;
        replaced = true;
      }
      if (rejected) {
        return { added: 0, replaced: false, rejected, plan: emptyRulePlan() };
      }
    } else {
      const merged = mergeRuleSets(state.ruleSets, incoming);
      next = merged.ruleSets;
      added = merged.added;
      rejected = merged.rejected;
      // Nothing new to import (already present, or nothing fitted): leave the
      // account list and the graph alone rather than re-running old rules.
      if (added === 0) {
        return { added: 0, replaced: false, rejected, plan: emptyRulePlan() };
      }
    }
    set({ ruleSets: next });
    const plan = get().runRules({ tagColors: profile.tags });
    return { added, replaced, rejected, plan };
  },
});
