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
import { v4 as uuid } from "uuid";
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
  /** Row id, minted by the sanitizer: a stable React key for the editor. */
  id?: string;
  field: ConditionField;
  op: ConditionOp;
  /** Text for text fields, bytes for `size`, levels for `depth`, tag label for `tag`. */
  value: string;
}

export const ACTION_TYPES = ["add-tag", "remove-tag", "move-to-folder"] as const;
export type ActionType = (typeof ACTION_TYPES)[number];

export type RuleAction =
  | { id?: string; type: "add-tag"; label: string; color?: string }
  | { id?: string; type: "remove-tag"; label: string }
  | { id?: string; type: "move-to-folder"; label: string };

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

/** Longest regex a rule may carry: an imported profile is untrusted input. */
export const MAX_REGEX_PATTERN = 200;

/**
 * Nested quantifiers (`(a+)+`, `(.*)*`, `(\w+\s?)*`) are the classic
 * catastrophic-backtracking shape: one long card name can then stall the main
 * thread for minutes. A heuristic, not a proof: it catches the shapes people
 * actually hit while still allowing ordinary patterns like `(foo|bar)+`.
 */
const NESTED_QUANTIFIER = /\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)\s*(?:[+*]|\{\d)/;

/** Why a `regex` condition cannot be used, or `null` when it is safe to run. */
export function regexProblem(value: string): string | null {
  const pattern = value.trim();
  if (!pattern) return "empty pattern";
  if (pattern.length > MAX_REGEX_PATTERN) {
    return `pattern is longer than ${MAX_REGEX_PATTERN} characters`;
  }
  if (NESTED_QUANTIFIER.test(pattern)) return "nested quantifier (like (a+)+) can hang the page";
  try {
    new RegExp(pattern, "i");
  } catch {
    return "not a valid regular expression";
  }
  return null;
}

/** True when every part of the condition is filled in the way its field needs. */
export function conditionIsComplete(c: RuleCondition): boolean {
  if (!CONDITION_OPS_BY_FIELD[c.field]?.includes(c.op)) return false;
  const value = c.value.trim();
  if (value === "") return false;
  if (c.field === "size" || c.field === "depth") return Number.isFinite(Number(value));
  // An invalid or pathological regex makes the rule inert instead of running
  // a pattern that matches nothing or stalls the page.
  if (c.op === "regex") return regexProblem(value) === null;
  return true;
}

/**
 * The triggers a rule actually listens to: an empty list means manual, both in
 * the engine and in the sanitizer, so the two can never disagree.
 */
export function effectiveWhen(rule: Pick<Rule, "when">): RuleTrigger[] {
  return rule.when.length > 0 ? rule.when : ["manual"];
}

/** Why a rule would be skipped, or `null` when it is runnable. Shared by the
 *  engine and the editor's inline "incomplete" hint. */
export function ruleSkipReason(rule: Pick<Rule, "if" | "then">): "empty" | "incomplete" | null {
  if (rule.if.length === 0 || rule.then.length === 0) return "empty";
  if (rule.if.some((c) => !conditionIsComplete(c))) return "incomplete";
  // A nameless action would do nothing, so the rule is inert until it is filled.
  if (rule.then.some((a) => !a.label.trim())) return "incomplete";
  return null;
}

const EMPTY_LABELS: ReadonlySet<string> = new Set();

/** A compiled condition: built once per rule per run, called once per card. */
export type CompiledCondition = (node: FewerNode, labels: ReadonlySet<string>) => boolean;

/**
 * Compile one condition into a per-card test. Everything that does not depend
 * on the card (the `RegExp` for a `regex`/`glob`, the numeric target) is built
 * here once instead of per node per condition: a 30-rule set over 10k cards
 * would otherwise compile the same pattern thousands of times per run.
 *
 * `labels` is the card's tag labels as the run sees them (lowercase). A
 * `regex` is compiled with the `i` flag; an invalid or pathological pattern
 * (see `regexProblem`) matches nothing and never throws.
 */
export function compileCondition(c: RuleCondition): CompiledCondition {
  const value = c.value.trim();
  const want = value.toLowerCase();
  if (c.field === "tag") {
    return c.op === "missing"
      ? (_node, labels) => !labels.has(want)
      : (_node, labels) => labels.has(want);
  }
  if (c.field === "size" || c.field === "depth") {
    const target = Number(value);
    if (!Number.isFinite(target)) return () => false;
    const read = (node: FewerNode) =>
      Number(c.field === "size" ? node.data.size ?? 0 : node.data.depth ?? 0);
    if (c.op === "gt") return (node) => read(node) > target;
    if (c.op === "lt") return (node) => read(node) < target;
    if (c.op === "equals") return (node) => read(node) === target;
    return () => false;
  }
  // Extensions are stored without the dot; compare them WITH one so `png`,
  // `.png` and `*.png` all mean the same thing in a rule.
  const wantText = c.field === "extension" && !want.startsWith(".") ? `.${want}` : want;
  const textOf = (node: FewerNode) => {
    const text = fieldText(node, c.field);
    return c.field === "extension" ? (text ? `.${text}` : "") : text;
  };
  switch (c.op) {
    case "contains":
      return (node) => textOf(node).toLowerCase().includes(want);
    case "equals":
      return (node) => textOf(node).toLowerCase() === wantText;
    case "glob": {
      const re = parseKeywordGlob(value);
      return re
        ? (node) => re.test(textOf(node))
        : (node) => textOf(node).toLowerCase() === wantText;
    }
    case "regex": {
      if (regexProblem(value)) return () => false;
      const re = new RegExp(value, "i");
      return (node) => re.test(textOf(node));
    }
    case "has":
      return (node) => textOf(node).toLowerCase().length > 0;
    case "missing":
      return (node) => textOf(node).toLowerCase().length === 0;
    default:
      return () => false;
  }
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
 *
 * Convenience wrapper around `compileCondition` for one-off calls; the engine
 * compiles each condition once per run and calls the result per card.
 */
export function matchesCondition(
  node: FewerNode,
  c: RuleCondition,
  tagLabelById: Map<string, string>,
  currentLabels?: string[],
): boolean {
  const test = compileCondition(c);
  if (c.field !== "tag") return test(node, EMPTY_LABELS);
  const labels = new Set<string>(
    currentLabels
      ? currentLabels.map((l) => l.trim().toLowerCase()).filter(Boolean)
      : (node.data.tagIds ?? [])
          .map((id) => tagLabelById.get(id))
          .filter((l): l is string => !!l)
          .map((l) => l.trim().toLowerCase()),
  );
  return test(node, labels);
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
  /** Set when the run was refused: `tier` means the account is below Pro. */
  blocked?: "tier";
}

/**
 * Evaluate every enabled rule set against the graph, for one trigger.
 *
 * Rules run in list order and their tag actions stack: a later rule sees the
 * labels an earlier one added, so "add-tag X" then "remove-tag X" leaves the
 * card without X. Only enabled sets and rules whose `when` list includes the
 * trigger are considered (an empty `when` counts as `["manual"]`, the same as
 * the sanitizer).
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
  // Last move wins: a card moved by a later rule leaves its earlier group, and
  // `ownerByCard` credits the count to the rule that owns the final folder.
  const folderKeyByCard = new Map<string, string>();
  const ownerByCard = new Map<string, RuleSummary>();
  const placeCard = (card: FewerNode, key: string, label: string, owner: RuleSummary) => {
    const prevKey = folderKeyByCard.get(card.id);
    if (prevKey === key) return;
    if (prevKey) {
      const prev = folderGroups.get(prevKey);
      if (prev) prev.cards = prev.cards.filter((c) => c.id !== card.id);
    }
    let group = folderGroups.get(key);
    if (!group) {
      group = { key, label, cards: [] };
      folderGroups.set(key, group);
    }
    group.cards.push(card);
    folderKeyByCard.set(card.id, key);
    ownerByCard.set(card.id, owner);
  };
  let foldersNotMoved = 0;

  for (const set of sets) {
    if (!set.enabled) continue;
    for (const rule of set.rules) {
      if (!rule.enabled) continue;
      if (!effectiveWhen(rule).includes(trigger)) continue;
      const summary: RuleSummary = { ruleId: rule.id, name: rule.name, matched: 0, tagged: 0, moved: 0 };
      summaries.push(summary);
      const skip = ruleSkipReason(rule);
      if (skip) {
        summary.skipped = skip;
        continue;
      }

      // Compile the conditions once per rule, then test every card against
      // the compiled matchers (no per-card RegExp compile, no label spread).
      const tests = rule.if.map(compileCondition);
      const matched = nodes.filter((n) => {
        const labels = state.get(n.id)!;
        return tests.every((test) => test(n, labels));
      });
      summary.matched = matched.length;
      if (matched.length === 0) continue;

      const before = new Map<string, string>();
      for (const n of matched) before.set(n.id, key(state.get(n.id)!));
      for (const action of rule.then) {
        if (action.type === "add-tag") {
          const label = action.label.trim();
          if (!label) continue;
          const lower = label.toLowerCase();
          // The action's own spelling wins over the graph's: the store resolves
          // an exact label before a case-insensitive one.
          displayLabel.set(lower, label);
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
            placeCard(n, folderKey, label, summary);
          }
        }
      }
      summary.tagged = matched.filter((n) => before.get(n.id) !== key(state.get(n.id)!)).length;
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
  for (const m of moves) {
    const owner = ownerByCard.get(m.nodeId);
    if (owner) owner.moved++;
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
  if (plan.blocked === "tier") {
    return {
      title: "Rules need Pro",
      description: "Automation rules are part of Fewer Pro; nothing was changed.",
    };
  }
  const skipped = plan.summaries.filter((s) => s.skipped).length;
  if (plan.summaries.length === 0) {
    return {
      title: "No rules to run",
      description: "No enabled rule is in your rule sets; nothing was changed.",
    };
  }
  if (plan.touched === 0) {
    // A rule that matched only folders did match: say so instead of claiming
    // nothing matched, because folders are never moved by a rule.
    if (plan.foldersNotMoved > 0 && skipped === 0) {
      const n = plan.foldersNotMoved;
      return {
        title: "Nothing changed",
        description: `${n} ${n === 1 ? "folder" : "folders"} matched, but folders are never moved by a rule; nothing was changed.`,
      };
    }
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
  const created = plan.folders.filter((f) => !f.existingId).length;
  if (created > 0) parts.push(`${created} new ${created === 1 ? "folder" : "folders"}`);
  if (skipped > 0) parts.push(`${skipped} ${skipped === 1 ? "rule" : "rules"} skipped`);
  return { title: "Rules applied", description: `${parts.join(", ")}: Ctrl+Z undoes the whole run` };
}

/** Size budget for the persisted rule sets: they share the settings blob with
 *  every other preference, so a pasted document cannot grow it unbounded. A
 *  local edit that would exceed it is refused with a message, never trimmed. */
export const MAX_RULES_JSON_CHARS = 64_000;

/** Serialized size of a rule-set list (what the sync budget is measured on). */
export function ruleSetsJsonSize(ruleSets: RuleSet[]): number {
  return JSON.stringify(ruleSets).length;
}

/** True when the list would not fit in the settings payload. */
export function ruleSetsOverBudget(ruleSets: RuleSet[]): boolean {
  return ruleSetsJsonSize(ruleSets) > MAX_RULES_JSON_CHARS;
}

/** What the editor footer shows and what the import/save checks compare. */
export interface RuleSetCapacity {
  sets: number;
  maxSets: number;
  rules: number;
  maxRulesPerSet: number;
  conditions: number;
  maxConditionsPerRule: number;
  actions: number;
  maxActionsPerRule: number;
  bytes: number;
  maxBytes: number;
  overBudget: boolean;
}

/** Every limit the store enforces, in one shape, so the UI reports the same
 *  numbers the sanitizer does. */
export function ruleSetCapacity(ruleSets: RuleSet[]): RuleSetCapacity {
  let rules = 0;
  let conditions = 0;
  let actions = 0;
  for (const set of ruleSets) {
    rules += set.rules.length;
    for (const rule of set.rules) {
      conditions += rule.if.length;
      actions += rule.then.length;
    }
  }
  const bytes = ruleSetsJsonSize(ruleSets);
  return {
    sets: ruleSets.length,
    maxSets: MAX_RULE_SETS,
    rules,
    maxRulesPerSet: MAX_RULES_PER_SET,
    conditions,
    maxConditionsPerRule: MAX_CONDITIONS_PER_RULE,
    actions,
    maxActionsPerRule: MAX_ACTIONS_PER_RULE,
    bytes,
    maxBytes: MAX_RULES_JSON_CHARS,
    overBudget: bytes > MAX_RULES_JSON_CHARS,
  };
}

/** A plan with nothing in it: what a blocked or rejected run returns. */
export function emptyRulePlan(trigger: RuleTrigger = "manual"): RuleRunPlan {
  return {
    trigger,
    summaries: [],
    tagOps: [],
    tagsToCreate: [],
    folders: [],
    moves: [],
    touched: 0,
    foldersNotMoved: 0,
  };
}

const txt = (value: unknown, cap: number = MAX_RULE_TEXT): string =>
  typeof value === "string" ? value.trim().slice(0, cap) : "";

function idOf(raw: unknown, makeId: () => string, seen: Set<string>): string {
  const given = txt(raw, 64);
  if (given && !seen.has(given)) {
    seen.add(given);
    return given;
  }
  // Minted id: a generator that repeats a value (a constant in a test) must
  // not spin forever, so a collision is suffixed rather than redrawn.
  const base = makeId() || "id";
  let id = base;
  let n = 2;
  while (seen.has(id)) id = `${base}-${n++}`;
  seen.add(id);
  return id;
}

function sanitizeCondition(
  input: unknown,
  makeId: () => string,
  seen: Set<string>,
): RuleCondition | null {
  if (!input || typeof input !== "object") return null;
  const c = input as Record<string, unknown>;
  const field = c.field as ConditionField;
  if (!CONDITION_FIELDS.includes(field)) return null;
  const op = c.op as ConditionOp;
  if (!CONDITION_OPS_BY_FIELD[field]?.includes(op)) return null;
  const raw = typeof c.value === "number" ? String(c.value) : c.value;
  return { id: idOf(c.id, makeId, seen), field, op, value: txt(raw) };
}

function sanitizeAction(
  input: unknown,
  makeId: () => string,
  seen: Set<string>,
): RuleAction | null {
  if (!input || typeof input !== "object") return null;
  const a = input as Record<string, unknown>;
  if (a.type !== "add-tag" && a.type !== "remove-tag" && a.type !== "move-to-folder") return null;
  // A blank label is kept: the editor starts a new action with an empty label so
  // the tag/folder suggestions list everything, and a row must not vanish when
  // it is saved. ruleSkipReason marks the rule incomplete until it is named.
  const label = txt(a.label);
  const id = idOf(a.id, makeId, seen);
  if (a.type === "add-tag") {
    const color = txt(a.color, 32);
    return color ? { id, type: "add-tag", label, color } : { id, type: "add-tag", label };
  }
  if (a.type === "remove-tag") return { id, type: "remove-tag", label };
  return { id, type: "move-to-folder", label };
}

function sanitizeRule(input: unknown, makeId: () => string, seen: Set<string>): Rule | null {
  if (!input || typeof input !== "object") return null;
  const r = input as Record<string, unknown>;
  const id = idOf(r.id, makeId, seen);
  const when = Array.isArray(r.when)
    ? [
        ...new Set(
          r.when.filter(
            (w): w is RuleTrigger =>
              typeof w === "string" && (RULE_TRIGGERS as readonly string[]).includes(w),
          ),
        ),
      ]
    : [];
  const conditions = (Array.isArray(r.if) ? r.if : [])
    .slice(0, MAX_CONDITIONS_PER_RULE)
    .map((c) => sanitizeCondition(c, makeId, seen))
    .filter((c): c is RuleCondition => !!c);
  const actions = (Array.isArray(r.then) ? r.then : [])
    .slice(0, MAX_ACTIONS_PER_RULE)
    .map((a) => sanitizeAction(a, makeId, seen))
    .filter((a): a is RuleAction => !!a);
  return {
    id,
    name: txt(r.name) || "Untitled rule",
    enabled: r.enabled !== false,
    // v1 only knows "manual"; an empty or unknown list runs on manual.
    when: when.length > 0 ? when : ["manual"],
    if: conditions,
    then: actions,
  };
}

/**
 * Coerce anything (a stored settings blob, a pasted rule document) into valid
 * rule sets (T-272 child 2).
 *
 * Unknown field names, operators and action types are dropped; text is
 * trimmed and capped; a missing or duplicate id is minted (`makeId`, tests
 * pass a counter); `enabled` defaults to true; `when` keeps only known
 * triggers (empty becomes `["manual"]`). A rule keeps its row even with no
 * conditions or actions: the editor saves mid-edit, and the engine already
 * skips such rules instead of running them. Caps bound the counts, and a
 * final size guard drops trailing rules/sets so the payload stays inside
 * MAX_RULES_JSON_CHARS (skipped for local edits: `enforceBudget: false`).
 */
export function sanitizeRuleSets(
  input: unknown,
  opts: { makeId?: () => string; enforceBudget?: boolean } = {},
): RuleSet[] {
  if (!Array.isArray(input)) return [];
  const makeId = opts.makeId ?? (() => `rs-${uuid().slice(0, 8)}`);
  const seen = new Set<string>();
  const sets: RuleSet[] = [];
  for (const raw of input.slice(0, MAX_RULE_SETS)) {
    if (!raw || typeof raw !== "object") continue;
    const s = raw as Record<string, unknown>;
    const rules = (Array.isArray(s.rules) ? s.rules : [])
      .slice(0, MAX_RULES_PER_SET)
      .map((r) => sanitizeRule(r, makeId, seen))
      .filter((r): r is Rule => !!r);
    sets.push({
      id: idOf(s.id, makeId, seen),
      name: txt(s.name) || "Untitled set",
      enabled: s.enabled !== false,
      rules,
    });
  }
  // Local edits pass enforceBudget: false: the store refuses an over-budget
  // list instead of trimming it, so nothing is dropped behind the user's back.
  if (opts.enforceBudget === false) return sets;

  // Size guard: keep whole sets from the front, trim the first one that does
  // not fit by dropping its trailing rules, and leave the rest out.
  const out: RuleSet[] = [];
  let used = 2; // the "[]" brackets
  for (const set of sets) {
    const size = JSON.stringify(set).length + 1;
    if (used + size <= MAX_RULES_JSON_CHARS) {
      out.push(set);
      used += size;
      continue;
    }
    let trimmed: RuleSet = { ...set, rules: [...set.rules] };
    while (
      trimmed.rules.length > 0 &&
      used + JSON.stringify(trimmed).length + 1 > MAX_RULES_JSON_CHARS
    ) {
      trimmed = { ...trimmed, rules: trimmed.rules.slice(0, -1) };
    }
    const fits = used + JSON.stringify(trimmed).length + 1 <= MAX_RULES_JSON_CHARS;
    if (fits && (trimmed.rules.length > 0 || set.rules.length === 0)) out.push(trimmed);
    break;
  }
  return out;
}
