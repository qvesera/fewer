"use client";

import { useEffect, useState } from "react";
import { v4 as uuid } from "uuid";
import { Download, Play, Plus, Trash2, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { useGraphStore } from "@/store/graphStore";
import { can } from "@/lib/fewer/tiers";
import {
  ACTION_TYPES,
  CONDITION_FIELDS,
  CONDITION_OPS_BY_FIELD,
  MAX_RULE_SETS,
  ruleRunToast,
  type ActionType,
  type ConditionField,
  type ConditionOp,
  type Rule,
  type RuleAction,
  type RuleSet,
} from "@/lib/fewer/rules";
import {
  buildRuleDocument,
  parseRuleDocument,
  ruleDocumentFilename,
} from "@/lib/fewer/ruleProfiles";

const FIELD_LABEL: Record<ConditionField, string> = {
  label: "Name",
  path: "Path",
  extension: "Extension",
  category: "Type",
  size: "Size (bytes)",
  depth: "Depth",
  tag: "Tag",
};
const OP_LABEL: Record<ConditionOp, string> = {
  contains: "contains",
  equals: "is",
  glob: "matches",
  regex: "matches regex",
  gt: "is over",
  lt: "is under",
  has: "has tag",
  missing: "lacks tag",
};
const ACTION_LABEL: Record<ActionType, string> = {
  "add-tag": "Add tag",
  "remove-tag": "Remove tag",
  "move-to-folder": "Move into folder",
};

const newSet = (): RuleSet => ({
  id: `set-${uuid().slice(0, 8)}`,
  name: "New rule set",
  enabled: true,
  rules: [],
});

const newRule = (): Rule => ({
  id: `rule-${uuid().slice(0, 8)}`,
  name: "New rule",
  enabled: true,
  when: ["manual"],
  if: [{ field: "extension", op: "glob", value: "" }],
  // A label, not an empty string: the store sanitizer drops label-less actions,
  // so a blank default row would vanish the moment it is saved. The empty
  // condition value keeps the rule inert until the user fills it in.
  then: [{ type: "add-tag", label: "New tag" }],
});

const SELECT_CLASS =
  "h-7 rounded-md border border-border/50 bg-background px-1.5 text-2xs text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

/**
 * The Rules panel (T-272 child 3): edit the account's rule sets and run them
 * on the open graph by hand.
 *
 * Text fields edit a local draft and commit on blur (the store sanitizes and
 * trims on write, which would fight a value typed mid-word); switches, selects
 * and add/remove commit at once. Running is one undoable step in the store.
 */
export function RulesPanel() {
  const ruleSets = useGraphStore((s) => s.ruleSets) as RuleSet[];
  const setRuleSets = useGraphStore((s) => s.setRuleSets);
  const tier = useGraphStore((s) => s.tier);
  const hasNodes = useGraphStore((s) => s.nodes.length > 0);
  const { toast } = useToast();
  const [draft, setDraft] = useState<RuleSet[]>(ruleSets);
  const [profileName, setProfileName] = useState("My rules");
  const [importMsg, setImportMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  // The store is the source of truth (cloud settings land here too).
  useEffect(() => {
    setDraft(ruleSets);
  }, [ruleSets]);

  if (!can("rules", tier)) {
    return (
      <p className="text-xs text-muted-foreground">
        Automation rules are part of Fewer Pro: tag and organize cards from a saved
        list of if/then rules.
      </p>
    );
  }

  const commit = (next: RuleSet[]) => {
    setDraft(next);
    setRuleSets(next);
  };
  const draftEdit = (next: RuleSet[]) => setDraft(next);

  const patchSet = (setId: string, patch: Partial<RuleSet>) =>
    commit(draft.map((s) => (s.id === setId ? { ...s, ...patch } : s)));
  const patchRule = (setId: string, ruleId: string, patch: Partial<Rule>) =>
    commit(
      draft.map((s) =>
        s.id !== setId
          ? s
          : { ...s, rules: s.rules.map((r) => (r.id === ruleId ? { ...r, ...patch } : r)) },
      ),
    );
  const editRule = (setId: string, ruleId: string, patch: Partial<Rule>) =>
    draftEdit(
      draft.map((s) =>
        s.id !== setId
          ? s
          : { ...s, rules: s.rules.map((r) => (r.id === ruleId ? { ...r, ...patch } : r)) },
      ),
    );
  const findRule = (setId: string, ruleId: string) =>
    draft.find((s) => s.id === setId)?.rules.find((r) => r.id === ruleId);
  const withConditions = (setId: string, ruleId: string, fn: (cs: Rule["if"]) => Rule["if"]) => {
    const rule = findRule(setId, ruleId);
    if (rule) patchRule(setId, ruleId, { if: fn(rule.if) });
  };
  const withActions = (setId: string, ruleId: string, fn: (as: RuleAction[]) => RuleAction[]) => {
    const rule = findRule(setId, ruleId);
    if (rule) patchRule(setId, ruleId, { then: fn(rule.then) });
  };

  const run = () => {
    const plan = useGraphStore.getState().runRules();
    toast(ruleRunToast(plan));
  };

  // Share a profile: one JSON document carrying the rule sets plus the tag
  // definitions they mention (colours from this graph where they exist).
  const exportRules = () => {
    const doc = buildRuleDocument(ruleSets, useGraphStore.getState().tags, profileName);
    const blob = new Blob([JSON.stringify(doc, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = ruleDocumentFilename(doc.name);
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  // Import a shared profile: validate, merge its sets (or replace the account's
  // list, when asked), then run them on this graph so the tags and folders
  // land. What does not fit is reported, never counted as imported.
  const importFile = async (file: File) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      setImportMsg({ kind: "error", text: "That file is not valid JSON." });
      return;
    }
    const result = parseRuleDocument(parsed);
    if (!result.ok) {
      setImportMsg({ kind: "error", text: result.error });
      return;
    }
    const { added, replaced, rejected, plan } = useGraphStore
      .getState()
      .applyRuleProfile(result.profile);
    if (added === 0) {
      setImportMsg({
        kind: rejected ? "error" : "ok",
        text: rejected
          ? `Not imported: ${rejected.count} rule set${rejected.count === 1 ? "" : "s"} did not fit (${
              rejected.reason === "limit" ? `${MAX_RULE_SETS}-set limit` : "sync size limit"
            }).`
          : `"${result.profile.name}" was already imported.`,
      });
      return;
    }
    const noun = added === 1 ? "" : "s";
    let text = replaced
      ? `Replaced your rule sets with ${added} rule set${noun} from "${result.profile.name}".`
      : `Imported ${added} rule set${noun} from "${result.profile.name}".`;
    if (rejected) {
      text += ` ${rejected.count} did not fit (${
        rejected.reason === "limit" ? `${MAX_RULE_SETS}-set limit` : "sync size limit"
      }).`;
    }
    setImportMsg({ kind: rejected ? "error" : "ok", text });
    toast(ruleRunToast(plan));
  };

  return (
    <div className="w-full min-w-0 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <p className="text-2xs text-muted-foreground leading-normal">
          Rules run on the cards you have open, when you ask. Ctrl+Z undoes a run.
        </p>
        <Button
          size="sm"
          variant="secondary"
          className="h-7 shrink-0 gap-1 text-xs"
          disabled={!hasNodes || ruleSets.length === 0}
          title={
            !hasNodes ? "Open a graph first" : ruleSets.length === 0 ? "Add a rule set first" : "Run rules on this graph"
          }
          onClick={run}
        >
          <Play className="h-3 w-3" /> Run
        </Button>
      </div>

      {draft.length === 0 && (
        <p className="text-xs text-muted-foreground">
          No rules yet. Add a rule set and a rule: <em>if</em> a card matches, <em>then</em> tag
          it or move it into a folder.
        </p>
      )}

      {draft.map((set) => (
        <div key={set.id} className="space-y-2 rounded-lg border border-border/40 p-2.5">
          <div className="flex items-center gap-1.5">
            <Switch
              aria-label="Enable rule set"
              checked={set.enabled}
              onCheckedChange={(v) => patchSet(set.id, { enabled: v })}
            />
            <Input
              aria-label="Rule set name"
              value={set.name}
              onChange={(e) => draftEdit(draft.map((s) => (s.id === set.id ? { ...s, name: e.target.value } : s)))}
              onBlur={() => setRuleSets(draft)}
              className="h-7 text-xs"
            />
            <Button
              size="icon"
              variant="ghost"
              aria-label="Delete rule set"
              className="h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive"
              onClick={() => commit(draft.filter((s) => s.id !== set.id))}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>

          {set.rules.map((rule) => (
            <div key={rule.id} className="space-y-1.5 rounded-md bg-muted/20 p-2">
              <div className="flex items-center gap-1.5">
                <Switch
                  aria-label="Enable rule"
                  checked={rule.enabled}
                  onCheckedChange={(v) => patchRule(set.id, rule.id, { enabled: v })}
                />
                <Input
                  aria-label="Rule name"
                  value={rule.name}
                  onChange={(e) => editRule(set.id, rule.id, { name: e.target.value })}
                  onBlur={() => setRuleSets(draft)}
                  className="h-7 text-xs"
                />
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Delete rule"
                  className="h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive"
                  onClick={() =>
                    commit(
                      draft.map((s) =>
                        s.id === set.id ? { ...s, rules: s.rules.filter((r) => r.id !== rule.id) } : s,
                      ),
                    )
                  }
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>

              {rule.if.map((c, i) => (
                <div key={i} className="flex items-center gap-1">
                  <span className="w-6 shrink-0 text-2xs text-muted-foreground">if</span>
                  <select
                    aria-label="Condition field"
                    className={SELECT_CLASS}
                    value={c.field}
                    onChange={(e) => {
                      const field = e.target.value as ConditionField;
                      withConditions(set.id, rule.id, (cs) =>
                        cs.map((x, j) => (j === i ? { field, op: CONDITION_OPS_BY_FIELD[field][0], value: x.value } : x)),
                      );
                    }}
                  >
                    {CONDITION_FIELDS.map((f) => (
                      <option key={f} value={f}>
                        {FIELD_LABEL[f]}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Condition operator"
                    className={SELECT_CLASS}
                    value={c.op}
                    onChange={(e) => {
                      const op = e.target.value as ConditionOp;
                      withConditions(set.id, rule.id, (cs) => cs.map((x, j) => (j === i ? { ...x, op } : x)));
                    }}
                  >
                    {CONDITION_OPS_BY_FIELD[c.field].map((op) => (
                      <option key={op} value={op}>
                        {OP_LABEL[op]}
                      </option>
                    ))}
                  </select>
                  <Input
                    aria-label="Condition value"
                    value={c.value}
                    onChange={(e) =>
                      editRule(set.id, rule.id, {
                        if: rule.if.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)),
                      })
                    }
                    onBlur={() => setRuleSets(draft)}
                    className="h-7 text-xs"
                  />
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Remove condition"
                    className="h-7 w-7 shrink-0 text-muted-foreground"
                    disabled={rule.if.length <= 1}
                    onClick={() => withConditions(set.id, rule.id, (cs) => cs.filter((_, j) => j !== i))}
                  >
                    <X className="h-3 w-3" />
                  </Button>
                </div>
              ))}
              <Button
                size="sm"
                variant="ghost"
                className="h-6 gap-1 text-2xs"
                onClick={() =>
                  withConditions(set.id, rule.id, (cs) => [...cs, { field: "label", op: "contains", value: "" }])
                }
              >
                <Plus className="h-3 w-3" /> Condition
              </Button>

              {rule.then.map((a, i) => (
                <div key={i} className="flex items-center gap-1">
                  <span className="w-6 shrink-0 text-2xs text-muted-foreground">then</span>
                  <select
                    aria-label="Action type"
                    className={SELECT_CLASS}
                    value={a.type}
                    onChange={(e) => {
                      const type = e.target.value as ActionType;
                      withActions(set.id, rule.id, (as) =>
                        as.map((x, j) => (j === i ? ({ type, label: x.label } as RuleAction) : x)),
                      );
                    }}
                  >
                    {ACTION_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {ACTION_LABEL[t]}
                      </option>
                    ))}
                  </select>
                  <Input
                    aria-label="Action label"
                    value={a.label}
                    placeholder={a.type === "move-to-folder" ? "Folder name" : "Tag name"}
                    onChange={(e) => {
                      const label = e.target.value;
                      editRule(set.id, rule.id, {
                        then: rule.then.map((x, j) => (j === i ? ({ ...x, label } as RuleAction) : x)),
                      });
                    }}
                    onBlur={() => setRuleSets(draft)}
                    className="h-7 text-xs"
                  />
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Remove action"
                    className="h-7 w-7 shrink-0 text-muted-foreground"
                    disabled={rule.then.length <= 1}
                    onClick={() => withActions(set.id, rule.id, (as) => as.filter((_, j) => j !== i))}
                  >
                    <X className="h-3 w-3" />
                  </Button>
                </div>
              ))}
              <Button
                size="sm"
                variant="ghost"
                className="h-6 gap-1 text-2xs"
                onClick={() => withActions(set.id, rule.id, (as) => [...as, { type: "add-tag", label: "New tag" }])}
              >
                <Plus className="h-3 w-3" /> Action
              </Button>
            </div>
          ))}

          <Button
            size="sm"
            variant="ghost"
            className="h-7 gap-1 text-xs"
            onClick={() => patchSet(set.id, { rules: [...set.rules, newRule()] })}
          >
            <Plus className="h-3 w-3" /> Rule
          </Button>
        </div>
      ))}

      <Button
        size="sm"
        variant="outline"
        className="h-8 w-full gap-1 text-xs"
        onClick={() => commit([...draft, newSet()])}
      >
        <Plus className="h-3 w-3" /> Add rule set
      </Button>

      {/* Share a profile (T-272 child 4): one JSON document with the sets and
          the tags they mention. Importing merges the sets and runs them. */}
      <div className="space-y-1.5 rounded-lg border border-border/40 p-2.5">
        <div className="flex items-center gap-1.5">
          <Input
            aria-label="Profile name"
            value={profileName}
            onChange={(e) => setProfileName(e.target.value)}
            className="h-7 text-xs"
          />
          <Button
            size="sm"
            variant="outline"
            className="h-7 shrink-0 gap-1 text-xs"
            disabled={ruleSets.length === 0}
            title={
              ruleSets.length === 0 ? "Add a rule set first" : "Export the rule sets as a JSON file"
            }
            onClick={exportRules}
          >
            <Download className="h-3 w-3" /> Export
          </Button>
          <label
            className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-border/50 px-2 text-xs text-foreground hover:bg-muted/40"
            title="Import another person's rules file"
          >
            <Upload className="h-3 w-3" /> Import
            <input
              type="file"
              accept=".json,application/json"
              aria-label="Import rules file"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void importFile(file);
                e.currentTarget.value = "";
              }}
            />
          </label>
        </div>
        {importMsg && (
          <p
            role="status"
            className={
              importMsg.kind === "error" ? "text-2xs text-destructive" : "text-2xs text-muted-foreground"
            }
          >
            {importMsg.text}
          </p>
        )}
      </div>
    </div>
  );
}
