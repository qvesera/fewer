/**
 * Automation rules: the model and the pure engine (T-272, child 1/5).
 *
 * A rule set is a Gmail-filter / IFTTT shape: `{ when[], if[], then[] }`.
 * Rule sets are account-scoped (persisted in user_settings.settings, child 2)
 * and match tags by LABEL, never by id: `snapshot.ts` prunes tag ids per
 * graph, so ids do not travel between graphs or accounts.
 *
 * Nothing here touches the store or React. `evaluateRules` answers "given this
 * graph, these tags and these rule sets, what would change?" as a plan; the
 * store action (child 3) turns that plan into ONE undoable history entry.
 *
 * v1 trigger vocabulary is `"manual"` only: a rule runs when the user asks
 * ("Run rules on this graph"). The `when` list and the `trigger` argument keep
 * the door open for `import` / `tag` triggers without a model change.
 */
import type { FewerEdge, FewerNode, Tag } from "./types";
import { CATEGORY_META } from "./categoryMeta";
import { categorizeByExtension } from "./categorize";
import { parseKeywordGlob } from "./keywordMatch";
import { planFolderMoves, type AutoOrganizeFolder } from "./autoOrganize";

/** Document kind/version for an exported rule set (child 4 adds the file). */
export const RULES_DOC_KIND = "fewer-rules";
export const RULES_DOC_VERSION = 1;

/** Caps, shared with the sanitizer (child 2) so the UI cannot build a row the
 *  store refuses, and a pasted document cannot arrive unbounded. */
export const MAX_RULE_SETS = 20;
export const MAX_RULES_PER_SET = 50;
export const MAX_CONDITIONS_PER_RULE = 8;
export const MAX_ACTIONS_PER_RULE = 8;
export const MAX_RULE_TEXT = 120;

export const RULE_TRIGGERS = ["manual"] as const;
export type RuleTrigger = (typeof RULE_TRIGGERS)[number];

export const CONDITION_FIELDS = [
  "label",
  "path",
  "extension",
  "category",
  "size",
  "depth",
  "tag",
] as const;
export type ConditionField = (typeof CONDITION_FIELDS)[number];

export const CONDITION_OPS = [
  "contains",
  "equals",
  "glob",
  "regex",
  "gt",
  "lt",
  "has",
  "missing",
] as const;
export type ConditionOp = (typeof CONDITION_OPS)[number];

/** Which operators each field accepts (the UI builds its select from this). */
export const CONDITION_OPS_BY_FIELD: Record<ConditionField, readonly ConditionOp[]> = {
  label: ["contains", "equals", "glob", "regex"],
  path: ["contains", "equals", "glob", "regex"],
  extension: ["contains", "equals", "glob", "regex"],
  category: ["equals", "contains"],
  size: ["gt", "lt", "equals"],
  depth: ["gt", "lt", "equals"],
  tag: ["has", "missing"],
};

export interface RuleCondition {
  field: ConditionField;
  op: ConditionOp;
  /** Text for text fields, bytes for `size`, levels for `depth`, tag label for `tag`. */
  value: string;
}

export const ACTION_TYPES = ["add-tag", "remove-tag", "move-to-folder"] as const;
export type ActionType = (typeof ACTION_TYPES)[number];

export type RuleAction =
  | { type: "add-tag"; label: string; color?: string }
  | { type: "remove-tag"; label: string }
  | { type: "move-to-folder"; label: string };

export interface Rule {
  id: string;
  name: string;
  enabled: boolean;
  when: RuleTrigger[];
  if: RuleCondition[];
  then: RuleAction[];
}

export interface RuleSet {
  id: string;
  name: string;
  enabled: boolean;
  rules: Rule[];
}

/** The field a condition reads, as text. Numeric fields use their number separately. */
function fieldText(node: FewerNode, field: ConditionField): string {
  switch (field) {
    case "label":
      return node.data.label ?? "";
    case "path":
      return node.data.path ?? "";
    case "extension":
      return node.data.extension ?? "";
    case "category": {
      const raw = (node.data.category as string | undefined) ?? "";
      if (raw && raw in CATEGORY_META) return raw;
      const ext = node.data.extension ?? "";
      return ext ? categorizeByExtension(ext) : "";
    }
    default:
      return "";
  }
}

/** True when every part of the condition is filled in the way its field needs. */
export function conditionIsComplete(c: RuleCondition): boolean {
  if (!CONDITION_OPS_BY_FIELD[c.field]?.includes(c.op)) return false;
  const value = c.value.trim();
  if (value === "") return false;
  if (c.field === "size" || c.field === "depth") return Number.isFinite(Number(value));
  return true;
}

/**
 * Does one condition match this card? `tagLabelById` maps tag ids to labels so
 * a `tag` condition compares labels, not ids.
 *
 * Text ops are case-insensitive. `glob` is the keyword glob (anchored, `*`/`?`);
 * a glob with no wildcard reads as `equals`. `regex` compiles the value with
 * the `i` flag and an invalid pattern matches nothing (it never throws).
 * Numeric ops on a text field, or text ops on a number, match nothing.
 *
 * `currentLabels` is the card's tag labels as the run sees them (lowercase).
 * The store passes the live state so a `tag` condition also sees labels an
 * earlier rule added in the same run; omit it to read the card's own tags.
 */
export function matchesCondition(
  node: FewerNode,
  c: RuleCondition,
  tagLabelById: Map<string, string>,
  currentLabels?: string[],
): boolean {
  const value = c.value.trim();
  const want = value.toLowerCase();
  if (c.field === "tag") {
    const labels = currentLabels
      ? currentLabels.map((l) => l.trim().toLowerCase()).filter(Boolean)
      : (node.data.tagIds ?? [])
          .map((id) => tagLabelById.get(id))
          .filter((l): l is string => !!l)
          .map((l) => l.trim().toLowerCase());
    return c.op === "missing" ? !labels.includes(want) : labels.includes(want);
  }
  if (c.field === "size" || c.field === "depth") {
    const actual = Number(c.field === "size" ? node.data.size ?? 0 : node.data.depth ?? 0);
    const target = Number(value);
    if (!Number.isFinite(target)) return false;
    if (c.op === "gt") return actual > target;
    if (c.op === "lt") return actual < target;
    if (c.op === "equals") return actual === target;
    return false;
  }
  let text = fieldText(node, c.field);
  let wantText = want;
  // Extensions are stored without the dot; compare them WITH one so `png`,
  // `.png` and `*.png` all mean the same thing in a rule.
  if (c.field === "extension") {
    text = text ? `.${text}` : "";
    wantText = want.startsWith(".") ? want : `.${want}`;
  }
  const lower = text.toLowerCase();
  switch (c.op) {
    case "contains":
      return lower.includes(want);
    case "equals":
      return lower === wantText;
    case "glob": {
      const re = parseKeywordGlob(value);
      return re ? re.test(text) : lower === wantText;
    }
    case "regex": {
      try {
        return new RegExp(value, "i").test(text);
      } catch {
        return false;
      }
    }
    case "has":
      return lower.length > 0;
    case "missing":
      return lower.length === 0;
    default:
      return false;
  }
}

/** What one rule did (or why it did nothing), for the run's toast. */
export interface RuleSummary {
  ruleId: string;
  name: string;
  /** Cards the conditions matched. */
  matched: number;
  /** Cards whose tags this rule changed. */
  tagged: number;
  /** Leaf cards this rule's move-to-folder actions move. */
  moved: number;
  /** The rule was not run: no conditions, or a condition missing a value. */
  skipped?: "empty" | "incomplete";
}

/** Tag labels to add / remove on one card (labels, not ids: see the header). */
export interface RuleTagOp {
  nodeId: string;
  add: string[];
  remove: string[];
}

export interface RuleRunPlan {
  trigger: RuleTrigger;
  summaries: RuleSummary[];
  /** Final per-card tag label changes, collapsed across every rule that ran. */
  tagOps: RuleTagOp[];
  /** Tag labels the run adds that the graph does not have yet. */
  tagsToCreate: { label: string; color?: string }[];
  /** Folder plan for move-to-folder actions (same placement rules as organize). */
  folders: AutoOrganizeFolder[];
  moves: { nodeId: string; key: string }[];
  /** Distinct cards the run changes, tagged or moved. */
  touched: number;
  /** Matched cards a move-to-folder action could not move because they are folders. */
  foldersNotMoved: number;
}

/**
 * Evaluate every enabled rule set against the graph, for one trigger.
 *
 * Rules run in list order and their tag actions stack: a later rule sees the
 * labels an earlier one added, so "add-tag X" then "remove-tag X" leaves the
 * card without X. Only enabled sets and rules whose `when` list includes the
 * trigger are considered (an empty `when` means any trigger).
 *
 * A rule with no conditions, or with an incomplete one, is skipped rather than
 * matching everything: a half-built row must never tag the whole graph.
 * move-to-folder only moves leaf file cards (folders never move, as in
 * organize); its folders reuse the organize planner, so a folder of that name
 * under the shared parent is reused and a re-run changes nothing.
 */
export function evaluateRules(
  nodes: FewerNode[],
  edges: FewerEdge[],
  tags: Tag[],
  sets: RuleSet[],
  opts: { trigger?: RuleTrigger } = {},
): RuleRunPlan {
  const trigger = opts.trigger ?? "manual";
  const tagById = new Map(tags.map((t) => [t.id, t] as const));
  const tagLabelById = new Map(tags.map((t) => [t.id, t.label] as const));

  // Label state per node, lowercase keys; displayLabel keeps the case to write.
  const displayLabel = new Map<string, string>();
  const existingLabels = new Set<string>();
  for (const t of tags) {
    const label = t.label.trim();
    if (!label) continue;
    existingLabels.add(label.toLowerCase());
    if (!displayLabel.has(label.toLowerCase())) displayLabel.set(label.toLowerCase(), label);
  }
  const original = new Map<string, Set<string>>();
  const state = new Map<string, Set<string>>();
  const key = (labels: Set<string>) => [...labels].sort().join("\u0000");
  for (const n of nodes) {
    const labels = new Set<string>();
    for (const id of n.data.tagIds ?? []) {
      const t = tagById.get(id);
      if (t?.label.trim()) labels.add(t.label.trim().toLowerCase());
    }
    original.set(n.id, new Set(labels));
    state.set(n.id, new Set(labels));
  }

  const tagsToCreate = new Map<string, { label: string; color?: string }>();
  const folderGroups = new Map<string, { key: string; label: string; cards: FewerNode[] }>();
  const summaries: RuleSummary[] = [];
  const pending: { summary: RuleSummary; keys: Set<string> }[] = [];
  let foldersNotMoved = 0;

  for (const set of sets) {
    if (!set.enabled) continue;
    for (const rule of set.rules) {
      if (!rule.enabled) continue;
      if (rule.when.length > 0 && !rule.when.includes(trigger)) continue;
      const summary: RuleSummary = { ruleId: rule.id, name: rule.name, matched: 0, tagged: 0, moved: 0 };
      summaries.push(summary);
      if (rule.if.length === 0 || rule.then.length === 0) {
        summary.skipped = "empty";
        continue;
      }
      if (rule.if.some((c) => !conditionIsComplete(c))) {
        summary.skipped = "incomplete";
        continue;
      }

      const matched = nodes.filter((n) =>
        rule.if.every((c) => matchesCondition(n, c, tagLabelById, [...state.get(n.id)!])),
      );
      summary.matched = matched.length;
      if (matched.length === 0) continue;

      const before = new Map<string, string>();
      for (const n of matched) before.set(n.id, key(state.get(n.id)!));
      const keys = new Set<string>();
      for (const action of rule.then) {
        if (action.type === "add-tag") {
          const label = action.label.trim();
          if (!label) continue;
          const lower = label.toLowerCase();
          if (!displayLabel.has(lower)) displayLabel.set(lower, label);
          if (!existingLabels.has(lower) && !tagsToCreate.has(lower)) {
            tagsToCreate.set(lower, action.color ? { label, color: action.color } : { label });
          }
          for (const n of matched) state.get(n.id)!.add(lower);
        } else if (action.type === "remove-tag") {
          const lower = action.label.trim().toLowerCase();
          if (!lower) continue;
          for (const n of matched) state.get(n.id)!.delete(lower);
        } else {
          const label = action.label.trim();
          if (!label) continue;
          const folderKey = label.toLowerCase();
          for (const n of matched) {
            if (n.data.type !== "file") {
              foldersNotMoved++;
              continue;
            }
            let group = folderGroups.get(folderKey);
            if (!group) {
              group = { key: folderKey, label, cards: [] };
              folderGroups.set(folderKey, group);
            }
            if (!group.cards.some((c) => c.id === n.id)) group.cards.push(n);
          }
          keys.add(folderKey);
        }
      }
      summary.tagged = matched.filter((n) => before.get(n.id) !== key(state.get(n.id)!)).length;
      if (keys.size > 0) pending.push({ summary, keys });
    }
  }

  // Final per-card label diff, collapsed across every rule.
  const tagOps: RuleTagOp[] = [];
  for (const n of nodes) {
    const orig = original.get(n.id)!;
    const fin = state.get(n.id)!;
    const add = [...fin].filter((l) => !orig.has(l)).map((l) => displayLabel.get(l) ?? l);
    const remove = [...orig].filter((l) => !fin.has(l)).map((l) => displayLabel.get(l) ?? l);
    if (add.length > 0 || remove.length > 0) tagOps.push({ nodeId: n.id, add, remove });
  }

  const { folders, moves } = planFolderMoves(nodes, edges, [...folderGroups.values()]);
  const movedByKey = new Map<string, number>();
  for (const m of moves) movedByKey.set(m.key, (movedByKey.get(m.key) ?? 0) + 1);
  for (const { summary, keys } of pending) {
    summary.moved = [...keys].reduce((sum, k) => sum + (movedByKey.get(k) ?? 0), 0);
  }

  const movedIds = new Set(moves.map((m) => m.nodeId));
  const touched = new Set<string>([...tagOps.map((o) => o.nodeId), ...movedIds]).size;

  return {
    trigger,
    summaries,
    tagOps,
    tagsToCreate: [...tagsToCreate.values()],
    folders,
    moves,
    touched,
    foldersNotMoved,
  };
}

/** Toast copy for a finished rule run (child 3 calls this after applying a plan). */
export function ruleRunToast(plan: RuleRunPlan): { title: string; description: string } {
  const skipped = plan.summaries.filter((s) => s.skipped).length;
  if (plan.touched === 0) {
    return {
      title: "No rule matched",
      description:
        skipped > 0
          ? `${skipped} ${skipped === 1 ? "rule is" : "rules are"} missing a condition or an action; nothing was changed.`
          : "Nothing in this graph matches the rules; nothing was changed.",
    };
  }
  const parts: string[] = [];
  if (plan.tagOps.length > 0) {
    parts.push(`${plan.tagOps.length} ${plan.tagOps.length === 1 ? "card" : "cards"} tagged`);
  }
  if (plan.moves.length > 0) {
    parts.push(`${plan.moves.length} ${plan.moves.length === 1 ? "card" : "cards"} moved into folders`);
  }
  return { title: "Rules applied", description: `${parts.join(", ")}: Ctrl+Z undoes the whole run` };
}
