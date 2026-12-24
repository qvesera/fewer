/**
 * Rule profiles and the share document (T-272 child 4/5).
 *
 * A profile is a named bundle of tag definitions (label + colour) plus the
 * rule sets that go with it. Sharing one is a single JSON document:
 *
 *   { kind: "fewer-rules", version: 1, name, tags: [{label, color?}], ruleSets: [...] }
 *
 * Pure (no store, no DOM): building, parsing/validating and merging a document
 * are unit-testable; the store action and the Rules panel call into here.
 */
import type { Tag } from "./types";
import {
  MAX_RULES_JSON_CHARS,
  MAX_RULE_SETS,
  MAX_RULE_TEXT,
  RULES_DOC_KIND,
  RULES_DOC_VERSION,
  ruleSetsJsonSize,
  ruleSetsOverBudget,
  sanitizeRuleSets,
  type RuleSet,
} from "./rules";

/** A tag definition carried with a profile: what the rules' labels mean. */
export interface RuleTagDef {
  label: string;
  color?: string;
}

/** A named bundle of tag definitions and rule sets (the shareable unit). */
export interface RuleProfile {
  name: string;
  tags: RuleTagDef[];
  ruleSets: RuleSet[];
}

/** The exported JSON document. */
export interface RuleDocument extends RuleProfile {
  kind: typeof RULES_DOC_KIND;
  version: number;
}

const clean = (value: unknown, cap: number = MAX_RULE_TEXT): string =>
  typeof value === "string" ? value.trim().slice(0, cap) : "";

/**
 * Every tag label a rule set mentions: `add-tag` / `remove-tag` actions and
 * `tag` conditions. Trimmed, deduplicated case-insensitively, first spelling
 * wins (so a profile carries the labels its rules actually rely on).
 */
export function referencedTagLabels(ruleSets: RuleSet[]): string[] {
  const seen = new Map<string, string>();
  const note = (raw: string) => {
    const label = raw.trim();
    if (!label) return;
    const lower = label.toLowerCase();
    if (!seen.has(lower)) seen.set(lower, label);
  };
  for (const set of ruleSets) {
    for (const rule of set.rules) {
      for (const c of rule.if) {
        if (c.field === "tag") note(c.value);
      }
      // move-to-folder names a folder, not a tag: only tag actions define tags.
      for (const a of rule.then) if (a.type !== "move-to-folder") note(a.label);
    }
  }
  return [...seen.values()];
}

/**
 * Build the share document for the given rule sets. Tags that already exist in
 * the graph keep their colour in the document; an `add-tag` action's own colour
 * fills in where the graph has no such tag (so the document advertises the
 * colour its rules will use); everything else is just the label.
 */
export function buildRuleDocument(
  ruleSets: RuleSet[],
  graphTags: Tag[],
  name: string,
): RuleDocument {
  const colorByLabel = new Map<string, string>();
  for (const t of graphTags) {
    const lower = t.label.trim().toLowerCase();
    if (lower && t.color && !colorByLabel.has(lower)) colorByLabel.set(lower, t.color);
  }
  for (const set of ruleSets) {
    for (const rule of set.rules) {
      for (const a of rule.then) {
        if (a.type !== "add-tag" || !a.color) continue;
        const lower = a.label.trim().toLowerCase();
        if (lower && !colorByLabel.has(lower)) colorByLabel.set(lower, a.color);
      }
    }
  }
  const tags: RuleTagDef[] = referencedTagLabels(ruleSets).map((label) => {
    const color = colorByLabel.get(label.toLowerCase());
    return color ? { label, color } : { label };
  });
  return {
    kind: RULES_DOC_KIND,
    version: RULES_DOC_VERSION,
    name: clean(name) || "Fewer rules",
    tags,
    ruleSets: sanitizeRuleSets(ruleSets),
  };
}

function parseTagDefs(input: unknown): RuleTagDef[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: RuleTagDef[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== "object") continue;
    const t = raw as Record<string, unknown>;
    const label = clean(t.label);
    if (!label) continue;
    const lower = label.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    const color = clean(t.color, 32);
    out.push(color ? { label, color } : { label });
  }
  return out;
}

/**
 * Validate a parsed JSON value as a rules document. Never throws: every refusal
 * comes back as `{ ok: false, error }` with a sentence the panel can show, and
 * nothing is half-applied (the caller only gets a fully sanitized profile).
 */
export function parseRuleDocument(
  input: unknown,
  opts: { makeId?: () => string } = {},
):
  | { ok: true; profile: RuleProfile }
  | { ok: false; error: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "That file is not a rules document." };
  }
  const d = input as Record<string, unknown>;
  if (d.kind !== RULES_DOC_KIND) {
    return { ok: false, error: `Expected a "${RULES_DOC_KIND}" document.` };
  }
  const version = typeof d.version === "number" ? d.version : NaN;
  if (!Number.isInteger(version) || version < 1 || version > RULES_DOC_VERSION) {
    return {
      ok: false,
      error: `Unsupported rules document version (this app reads version ${RULES_DOC_VERSION}).`,
    };
  }
  if (!Array.isArray(d.ruleSets)) {
    return { ok: false, error: "The document carries no rule sets." };
  }
  if (d.ruleSets.length > MAX_RULE_SETS) {
    return {
      ok: false,
      error: `The document carries ${d.ruleSets.length} rule sets; ${MAX_RULE_SETS} is the limit.`,
    };
  }
  // Read without the size guard so an oversized document is refused whole
  // instead of arriving with its trailing rules already trimmed away.
  const ruleSets = sanitizeRuleSets(d.ruleSets, { ...opts, enforceBudget: false });
  if (ruleSets.length === 0) {
    return { ok: false, error: "The document carries no valid rule sets." };
  }
  if (ruleSetsOverBudget(ruleSets)) {
    return {
      ok: false,
      error: `The rule sets in this document are too large to import (over ${Math.round(MAX_RULES_JSON_CHARS / 1000)} KB).`,
    };
  }
  return {
    ok: true,
    profile: {
      name: clean(d.name) || "Imported rules",
      tags: parseTagDefs(d.tags),
      ruleSets,
    },
  };
}

/** Id-free canonical form, so re-importing the same document adds nothing.
 *  Row ids (conditions, actions) are editor keys, not meaning: stripped here. */
function canonicalSet(set: RuleSet): string {
  return JSON.stringify({
    name: set.name,
    enabled: set.enabled,
    rules: set.rules.map((r) => ({
      name: r.name,
      enabled: r.enabled,
      when: r.when,
      if: r.if.map((c) => ({ field: c.field, op: c.op, value: c.value })),
      then: r.then.map((a) => ({
        type: a.type,
        label: a.label,
        color: a.type === "add-tag" ? a.color : undefined,
      })),
    })),
  });
}

/**
 * Why an incoming set was not merged: `limit` when the list is already at
 * MAX_RULE_SETS, `size` when it would not fit in the sync payload budget.
 */
export interface RuleMergeRejection {
  /** Sets that were left out, duplicates already present not counted. */
  count: number;
  reason: "limit" | "size";
}

/**
 * Merge imported rule sets into the existing ones: a set that matches an
 * existing one (ignoring ids) is skipped, so importing the same file twice is
 * a no-op; an id collision is re-minted rather than overwritten, and rule ids
 * stay unique across the merged list. Respects MAX_RULE_SETS and the payload
 * budget (MAX_RULES_JSON_CHARS): a set that does not fit is left out and
 * reported in `rejected` rather than claimed as added.
 */
export function mergeRuleSets(
  existing: RuleSet[],
  incoming: RuleSet[],
  opts: { makeId?: () => string } = {},
): { ruleSets: RuleSet[]; added: number; rejected: RuleMergeRejection | null } {
  const makeId = opts.makeId ?? (() => `rs-${Math.random().toString(36).slice(2, 10)}`);
  const knownCanon = new Set(existing.map(canonicalSet));
  const usedSetIds = new Set(existing.map((s) => s.id));
  const usedRuleIds = new Set(existing.flatMap((s) => s.rules.map((r) => r.id)));
  // A generator that repeats a value (a constant in a test) must not spin
  // forever: a colliding fresh id is suffixed rather than redrawn.
  const fresh = (used: Set<string>, prefix: string): string => {
    const base = makeId() || prefix;
    let id = base;
    let n = 2;
    while (used.has(id)) id = `${base}-${n++}`;
    used.add(id);
    return id;
  };
  const out = [...existing];
  let added = 0;
  let rejectedCount = 0;
  let rejectedReason: RuleMergeRejection["reason"] | null = null;
  const reject = (reason: RuleMergeRejection["reason"]) => {
    rejectedCount++;
    rejectedReason ??= reason;
  };
  for (const set of incoming) {
    const canon = canonicalSet(set);
    if (knownCanon.has(canon)) continue;
    knownCanon.add(canon);
    if (out.length >= MAX_RULE_SETS) {
      reject("limit");
      continue;
    }
    const givenSetId = set.id.trim();
    const id = givenSetId && !usedSetIds.has(givenSetId) ? (usedSetIds.add(givenSetId), givenSetId) : fresh(usedSetIds, "rs");
    const rules = set.rules.map((r) => {
      const givenRuleId = r.id.trim();
      const ruleId =
        givenRuleId && !usedRuleIds.has(givenRuleId)
          ? (usedRuleIds.add(givenRuleId), givenRuleId)
          : fresh(usedRuleIds, "r");
      return { ...r, id: ruleId };
    });
    const candidate = { ...set, id, rules };
    if (ruleSetsJsonSize([...out, candidate]) > MAX_RULES_JSON_CHARS) {
      // Roll the reserved ids back so a skipped set never blocks the next one.
      usedSetIds.delete(id);
      for (const r of rules) usedRuleIds.delete(r.id);
      reject("size");
      continue;
    }
    out.push(candidate);
    added++;
  }
  return {
    ruleSets: out,
    added,
    rejected: rejectedCount > 0 ? { count: rejectedCount, reason: rejectedReason! } : null,
  };
}

/** File name for a downloaded document: `fewer-rules-<slug>.json`. */
export function ruleDocumentFilename(profileName: string): string {
  const slug = profileName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `fewer-rules-${slug || "profile"}.json`;
}
