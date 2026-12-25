"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { v4 as uuid } from "uuid";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Play,
  Plus,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Command } from "cmdk";
import { useToast } from "@/hooks/use-toast";
import { useGraphStore } from "@/store/graphStore";
import { can } from "@/lib/fewer/tiers";
import { TAG_FALLBACK_COLOR } from "@/lib/fewer/tags";
import { CATEGORY_META, FILE_CATEGORIES } from "@/lib/fewer/categoryMeta";
import { HexColorInput, HexColorPicker } from "react-colorful";
import {
  ACTION_TYPES,
  CONDITION_FIELDS,
  CONDITION_OPS_BY_FIELD,
  MAX_RULE_SETS,
  regexProblem,
  ruleRunToast,
  ruleSetCapacity,
  ruleSkipReason,
  type ActionType,
  type ConditionField,
  type ConditionOp,
  type Rule,
  type RuleAction,
  type RuleCondition,
  type RuleRunPlan,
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
  if: [{ id: `c-${uuid().slice(0, 8)}`, field: "extension", op: "glob", value: "" }],
  // Both values start empty: the tag/folder suggestion list shows every option
  // while the field is empty, and the sanitizer keeps a nameless action so the
  // row survives a save (the rule is marked skipped until it is filled in).
  then: [{ id: `a-${uuid().slice(0, 8)}`, type: "add-tag", label: "" }],
});

// Compact shadcn Select (the same Radix select the dialogs use) sized for the
// panel: the popover surfaces match the rest of the app instead of the
// browser's native menu.
const SELECT_TRIGGER_CLASS =
  "h-7 shrink-0 gap-1 border-border/50 px-2 text-2xs data-[size=sm]:h-7";
const SELECT_ITEM_CLASS = "py-1 pl-2 pr-7 text-xs";
const SUGGEST_ROW_CLASS =
  "flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs text-foreground/85 aria-selected:bg-accent aria-selected:text-accent-foreground";

const moveAt = <T,>(list: T[], from: number, to: number): T[] => {
  if (from === to || to < 0 || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
};

/** Enter commits a text field the same way leaving it does. */
const commitOnEnter = (e: KeyboardEvent<HTMLInputElement>) => {
  if (e.key === "Enter") {
    e.preventDefault();
    e.currentTarget.blur();
  }
};

const SKIP_REASON: Record<"empty" | "incomplete", string> = {
  empty: "needs a condition and an action",
  incomplete: "a condition or an action is missing a value",
};

/** Why a rule will be skipped (or its regex refused), or null when runnable. */
function ruleIssue(rule: Rule): string | null {
  for (const c of rule.if) {
    if (c.op !== "regex" || !c.value.trim()) continue;
    const problem = regexProblem(c.value.trim());
    if (problem) return problem;
  }
  const why = ruleSkipReason(rule);
  return why ? SKIP_REASON[why] : null;
}

function valuePlaceholder(c: RuleCondition): string {
  if (c.field === "size") return "bytes";
  if (c.field === "depth") return "levels";
  if (c.field === "extension") return c.op === "glob" ? "*.png" : "png";
  if (c.op === "regex") return "^render-\\d+";
  if (c.op === "glob") return "*shot*";
  if (c.field === "tag") return "tag name";
  return "";
}

/**
 * Text field with the app's suggestion list: the input stays a plain text
 * field (typing a new tag or folder name works, Enter/blur commits), and the
 * chevron opens a cmdk list (the launcher's look) of the names that already
 * exist, filtered by what is typed. Picking one commits it straight away.
 */
function LabelSuggestField({
  ariaLabel,
  kindLabel,
  value,
  options,
  placeholder,
  onChange,
  onCommit,
  onPick,
}: {
  ariaLabel: string;
  kindLabel: "tag" | "folder";
  value: string;
  options: string[];
  placeholder: string;
  onChange: (value: string) => void;
  onCommit: () => void;
  onPick: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const filtered = options.filter((name) => !q || name.toLowerCase().includes(q));
  const custom = query.trim() && !options.some((name) => name.toLowerCase() === q) ? query.trim() : null;
  return (
    <div className="relative min-w-0 flex-1">
      <Input
        aria-label={ariaLabel}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onCommit}
        onKeyDown={commitOnEnter}
        className="h-7 w-full pr-7 text-xs"
      />
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          // Opening shows every existing name; the search field filters from there.
          if (next) setQuery("");
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={`Show ${kindLabel} suggestions`}
            title={`Pick an existing ${kindLabel}`}
            className="absolute right-0.5 top-0 flex h-7 w-6 items-center justify-center rounded text-muted-foreground transition-colors hover:text-foreground"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-56 p-0">
          <Command label={`${kindLabel} suggestions`} shouldFilter={false} className="flex flex-col">
            <Command.Input
              autoFocus
              value={query}
              onValueChange={setQuery}
              placeholder={`Search ${kindLabel}s or type a new name`}
              className="h-8 w-full border-b border-border/60 bg-transparent px-2.5 text-xs outline-none placeholder:text-muted-foreground"
            />
            <Command.List className="max-h-48 overflow-y-auto p-1">
              <Command.Empty className="px-2 py-1.5 text-2xs text-muted-foreground">
                No existing {kindLabel}s
              </Command.Empty>
              {filtered.map((name) => (
                <Command.Item
                  key={name}
                  value={name}
                  onSelect={() => {
                    onPick(name);
                    setOpen(false);
                  }}
                  className={SUGGEST_ROW_CLASS}
                >
                  {name}
                </Command.Item>
              ))}
              {custom && (
                <Command.Item
                  value={`use:${custom}`}
                  onSelect={() => {
                    onPick(custom);
                    setOpen(false);
                  }}
                  className={SUGGEST_ROW_CLASS}
                >
                  Use &quot;{custom}&quot;
                </Command.Item>
              )}
            </Command.List>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}

/**
 * The Rules panel (T-272 child 3, editor pass T-396): edit the account's rule
 * sets and run them on the open graph by hand.
 *
 * Text fields edit a local draft and commit on blur or Enter (the store
 * sanitizes and trims on write, which would fight a value typed mid-word);
 * switches, selects and add/remove commit at once. Check is a dry run that
 * paints the per-rule plan summaries without touching the graph; Run applies
 * it as one undoable step.
 */
export function RulesPanel() {
  const ruleSets = useGraphStore((s) => s.ruleSets) as RuleSet[];
  const setRuleSets = useGraphStore((s) => s.setRuleSets);
  const tier = useGraphStore((s) => s.tier);
  const hasNodes = useGraphStore((s) => s.nodes.length > 0);
  const tags = useGraphStore((s) => s.tags);
  const folderKey = useGraphStore((s) =>
    s.nodes
      .filter((n) => n.data.type === "folder")
      .map((n) => n.data.label)
      .join("\u0000"),
  );
  const { toast } = useToast();
  const [draft, setDraft] = useState<RuleSet[]>(ruleSets);
  const draftRef = useRef<RuleSet[]>(draft);
  const rootRef = useRef<HTMLDivElement>(null);
  const [profileName, setProfileName] = useState("My rules");
  const [importMsg, setImportMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [replaceOnImport, setReplaceOnImport] = useState(false);
  const [checkPlan, setCheckPlan] = useState<RuleRunPlan | null>(null);
  const [overBudget, setOverBudget] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [focusRuleId, setFocusRuleId] = useState<string | null>(null);
  const [colorPickerFor, setColorPickerFor] = useState<string | null>(null);
  const [externalUpdate, setExternalUpdate] = useState(false);

  // The store is the source of truth (cloud settings land here too), but never
  // clobber a value being typed: while something in the panel has focus a
  // change from elsewhere shows a Reload strip instead.
  useEffect(() => {
    const active = document.activeElement as HTMLElement | null;
    const focused = !!active && !!rootRef.current?.contains(active);
    if (focused && JSON.stringify(ruleSets) !== JSON.stringify(draftRef.current)) {
      setExternalUpdate(true);
      return;
    }
    draftRef.current = ruleSets;
    setDraft(ruleSets);
    setExternalUpdate(false);
  }, [ruleSets]);

  if (!can("rules", tier)) {
    // Below Pro the Rules section does not exist anywhere (sidebar, docked
    // column, palette rows), so the panel renders nothing.
    return null;
  }

  const updateDraft = (next: RuleSet[]) => {
    draftRef.current = next;
    setDraft(next);
  };
  const commit = (next: RuleSet[]) => {
    updateDraft(next);
    setImportMsg(null);
    setCheckPlan(null);
    setOverBudget(!setRuleSets(next).ok);
  };
  const draftEdit = (next: RuleSet[]) => {
    updateDraft(next);
    setImportMsg(null);
    setCheckPlan(null);
  };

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
  // Colour for an add-tag action: the same react-colorful picker the Tags panel
  // and the group menu use; an undefined colour means "use the default".
  const setActionColor = (setId: string, ruleId: string, index: number, color: string | undefined) =>
    withActions(setId, ruleId, (as) =>
      as.map((x, j) => {
        if (j !== index || x.type !== "add-tag") return x;
        const { color: _drop, ...rest } = x;
        return (color ? { ...rest, color } : rest) as RuleAction;
      }),
    );

  const run = () => {
    const plan = useGraphStore.getState().runRules();
    setCheckPlan(null);
    toast(ruleRunToast(plan));
  };

  // Dry run: the plan a Run would apply, painted under the header.
  const check = () => {
    setCheckPlan(useGraphStore.getState().checkRules());
  };

  // Share a profile: one JSON document carrying the rule sets plus the tag
  // definitions they mention (colours from this graph where they exist, the
  // action's own colour otherwise).
  const exportRules = () => {
    const store = useGraphStore.getState();
    const doc = buildRuleDocument(store.ruleSets, store.tags, profileName);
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
      .applyRuleProfile(result.profile, { replace: replaceOnImport });
    setProfileName(result.profile.name);
    // The file input still holds focus, so the focus guard would treat the store
    // update as typing: sync the draft here explicitly.
    updateDraft(useGraphStore.getState().ruleSets);
    setExternalUpdate(false);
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

  const graphLabels = new Set(tags.map((t) => t.label.trim().toLowerCase()).filter(Boolean));
  const createdLabels = new Set<string>();
  for (const set of draft) {
    for (const rule of set.rules) {
      for (const a of rule.then) {
        if (a.type !== "add-tag") continue;
        const l = a.label.trim().toLowerCase();
        if (l) createdLabels.add(l);
      }
    }
  }
  const missingTag = (label: string): boolean => {
    const l = label.trim().toLowerCase();
    return !!l && !graphLabels.has(l) && !createdLabels.has(l);
  };
  const folderNames = folderKey ? folderKey.split("\u0000") : [];
  const tagNames: string[] = [
    ...new Set((tags as { label: string }[]).map((t) => t.label.trim()).filter(Boolean)),
  ];
  // Existing tags keep their own colour; the action's colour only applies when
  // the run would create a new tag.
  const tagColorByLabel = new Map<string, string>();
  for (const t of tags as { label: string; color?: string }[]) {
    const lower = t.label.trim().toLowerCase();
    if (lower && t.color && !tagColorByLabel.has(lower)) tagColorByLabel.set(lower, t.color);
  }
  const cap = ruleSetCapacity(draft);
  const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`;
  const summaryText = (summary: RuleRunPlan["summaries"][number]): string =>
    summary.skipped
      ? `skipped, ${SKIP_REASON[summary.skipped]}`
      : `${summary.matched} match, ${summary.tagged} tagged, ${summary.moved} moved`;

  return (
    <div ref={rootRef} data-rules-panel className="w-full min-w-0 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <p className="text-2xs text-muted-foreground leading-normal">
          Rules run on the cards you have open, when you ask. Ctrl+Z undoes a run.{" "}
          <a href="/docs/rules" target="_blank" rel="noreferrer" className="underline hover:text-foreground">
            Rules guide
          </a>
        </p>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            size="sm"
            variant="ghost"
            className="h-7 shrink-0 gap-1 text-xs"
            disabled={!hasNodes || ruleSets.length === 0}
            title={
              !hasNodes
                ? "Open a graph first"
                : ruleSets.length === 0
                  ? "Add a rule set first"
                  : "Check what a run would do, without changing anything"
            }
            onClick={check}
          >
            <CheckCircle2 className="h-3 w-3" /> Check
          </Button>
          <Button
            size="sm"
            variant="secondary"
            className="h-7 shrink-0 gap-1 text-xs"
            disabled={!hasNodes || ruleSets.length === 0}
            title={
              !hasNodes
                ? "Open a graph first"
                : ruleSets.length === 0
                  ? "Add a rule set first"
                  : "Run rules on this graph"
            }
            onClick={run}
          >
            <Play className="h-3 w-3" /> Run
          </Button>
        </div>
      </div>

      {checkPlan && (
        <div
          role="status"
          aria-label="Rule check result"
          className="space-y-0.5 rounded-md border border-border/40 bg-muted/20 p-2 text-2xs"
        >
          {checkPlan.summaries.length === 0 ? (
            <p className="text-muted-foreground">No enabled rule to check.</p>
          ) : (
            checkPlan.summaries.map((summary) => (
              <p key={summary.ruleId} className="text-muted-foreground">
                <span className="text-foreground">{summary.name}</span>: {summaryText(summary)}
              </p>
            ))
          )}
          <p className="text-muted-foreground">
            {checkPlan.touched === 0
              ? "Nothing would change."
              : `${checkPlan.touched} ${checkPlan.touched === 1 ? "card" : "cards"} would change.`}
            {checkPlan.foldersNotMoved > 0
              ? ` ${checkPlan.foldersNotMoved} ${checkPlan.foldersNotMoved === 1 ? "folder stays" : "folders stay"} in place.`
              : ""}
          </p>
        </div>
      )}

      {externalUpdate && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-md border border-border/40 bg-muted/20 px-2 py-1 text-2xs text-muted-foreground"
        >
          <span>Rules changed somewhere else while you were editing.</span>
          <Button
            size="sm"
            variant="outline"
            className="h-6 shrink-0 text-2xs"
            onClick={() => {
              updateDraft(ruleSets);
              setExternalUpdate(false);
              setCheckPlan(null);
            }}
          >
            Reload
          </Button>
        </div>
      )}

      {draft.length === 0 && (
        <p className="text-xs text-muted-foreground">
          No rules yet. Add a rule set and a rule: <em>if</em> a card matches, <em>then</em> tag
          it or move it into a folder.
        </p>
      )}

      {draft.map((set, si) => (
        <div key={set.id} className="space-y-2 rounded-lg border border-border/40 p-2.5">
          <div className="flex items-center gap-1">
            <Switch
              aria-label="Enable rule set"
              checked={set.enabled}
              onCheckedChange={(v) => patchSet(set.id, { enabled: v })}
            />
            <Input
              aria-label="Rule set name"
              value={set.name}
              onChange={(e) =>
                draftEdit(draft.map((s) => (s.id === set.id ? { ...s, name: e.target.value } : s)))
              }
              onBlur={() => commit(draftRef.current)}
              onKeyDown={commitOnEnter}
              className="h-7 text-xs"
            />
            <Button
              size="icon"
              variant="ghost"
              aria-label="Move rule set up"
              className="h-7 w-6 shrink-0 text-muted-foreground"
              disabled={si === 0}
              onClick={() => commit(moveAt(draft, si, si - 1))}
            >
              <ChevronUp className="h-3.5 w-3.5" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              aria-label="Move rule set down"
              className="h-7 w-6 shrink-0 text-muted-foreground"
              disabled={si === draft.length - 1}
              onClick={() => commit(moveAt(draft, si, si + 1))}
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </Button>
            {confirmDelete === `set:${set.id}` ? (
              <>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Confirm delete rule set"
                  className="h-7 w-7 shrink-0 text-destructive"
                  onClick={() => {
                    setConfirmDelete(null);
                    commit(draft.filter((s) => s.id !== set.id));
                  }}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Cancel delete rule set"
                  className="h-7 w-7 shrink-0 text-muted-foreground"
                  onClick={() => setConfirmDelete(null)}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </>
            ) : (
              <Button
                size="icon"
                variant="ghost"
                aria-label="Delete rule set"
                className="h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive"
                onClick={() => setConfirmDelete(`set:${set.id}`)}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>

          {set.rules.map((rule, ri) => {
            const issue = ruleIssue(rule);
            return (
              <div key={rule.id} className="space-y-1.5 rounded-md bg-muted/20 p-2">
                <div className="flex items-center gap-1">
                  <Switch
                    aria-label="Enable rule"
                    checked={rule.enabled}
                    onCheckedChange={(v) => patchRule(set.id, rule.id, { enabled: v })}
                  />
                  <Input
                    aria-label="Rule name"
                    value={rule.name}
                    autoFocus={focusRuleId === rule.id}
                    onChange={(e) => editRule(set.id, rule.id, { name: e.target.value })}
                    onBlur={() => commit(draftRef.current)}
                    onKeyDown={commitOnEnter}
                    className="h-7 text-xs"
                  />
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Move rule up"
                    className="h-7 w-6 shrink-0 text-muted-foreground"
                    disabled={ri === 0}
                    onClick={() => patchSet(set.id, { rules: moveAt(set.rules, ri, ri - 1) })}
                  >
                    <ChevronUp className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Move rule down"
                    className="h-7 w-6 shrink-0 text-muted-foreground"
                    disabled={ri === set.rules.length - 1}
                    onClick={() => patchSet(set.id, { rules: moveAt(set.rules, ri, ri + 1) })}
                  >
                    <ChevronDown className="h-3.5 w-3.5" />
                  </Button>
                  {confirmDelete === `rule:${rule.id}` ? (
                    <>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label="Confirm delete rule"
                        className="h-7 w-7 shrink-0 text-destructive"
                        onClick={() => {
                          setConfirmDelete(null);
                          patchSet(set.id, { rules: set.rules.filter((r) => r.id !== rule.id) });
                        }}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label="Cancel delete rule"
                        className="h-7 w-7 shrink-0 text-muted-foreground"
                        onClick={() => setConfirmDelete(null)}
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </>
                  ) : (
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Delete rule"
                      className="h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive"
                      onClick={() => setConfirmDelete(`rule:${rule.id}`)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>

                {issue && (
                  <p className="text-2xs text-amber-600 dark:text-amber-500">Skipped: {issue}</p>
                )}

                {rule.if.map((c, i) => (
                  <div key={c.id ?? `c-${i}`} className="space-y-0.5">
                    <div className="flex items-center gap-1">
                      <span className="w-6 shrink-0 text-2xs text-muted-foreground">if</span>
                      <Select
                        value={c.field}
                        onValueChange={(value) => {
                          const field = value as ConditionField;
                          withConditions(set.id, rule.id, (cs) =>
                            cs.map((x, j) =>
                              j === i
                                ? { ...x, field, op: CONDITION_OPS_BY_FIELD[field][0], value: x.value }
                                : x,
                            ),
                          );
                        }}
                      >
                        <SelectTrigger aria-label="Condition field" size="sm" className={SELECT_TRIGGER_CLASS}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {CONDITION_FIELDS.map((f) => (
                            <SelectItem key={f} value={f} className={SELECT_ITEM_CLASS}>
                              {FIELD_LABEL[f]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Select
                        value={c.op}
                        onValueChange={(value) => {
                          const op = value as ConditionOp;
                          withConditions(set.id, rule.id, (cs) =>
                            cs.map((x, j) => (j === i ? { ...x, op } : x)),
                          );
                        }}
                      >
                        <SelectTrigger aria-label="Condition operator" size="sm" className={SELECT_TRIGGER_CLASS}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {CONDITION_OPS_BY_FIELD[c.field].map((op) => (
                            <SelectItem key={op} value={op} className={SELECT_ITEM_CLASS}>
                              {OP_LABEL[op]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {c.field === "category" ? (
                        <Select
                          value={c.value || undefined}
                          onValueChange={(value) => {
                            patchRule(set.id, rule.id, {
                              if: rule.if.map((x, j) => (j === i ? { ...x, value } : x)),
                            });
                          }}
                        >
                          <SelectTrigger
                            aria-label="Condition value"
                            size="sm"
                            className={`${SELECT_TRIGGER_CLASS} min-w-0 flex-1`}
                          >
                            <SelectValue placeholder="Choose a type" />
                          </SelectTrigger>
                          <SelectContent>
                            {FILE_CATEGORIES.map((cat) => (
                              <SelectItem key={cat} value={cat} className={SELECT_ITEM_CLASS}>
                                {CATEGORY_META[cat].label}
                              </SelectItem>
                            ))}
                            {c.value && !(FILE_CATEGORIES as readonly string[]).includes(c.value) ? (
                              <SelectItem value={c.value} className={SELECT_ITEM_CLASS}>
                                {c.value}
                              </SelectItem>
                            ) : null}
                          </SelectContent>
                        </Select>
                      ) : c.field === "tag" ? (
                        <LabelSuggestField
                          ariaLabel="Condition value"
                          kindLabel="tag"
                          value={c.value}
                          options={tagNames}
                          placeholder="tag name"
                          onChange={(value) =>
                            editRule(set.id, rule.id, {
                              if: rule.if.map((x, j) => (j === i ? { ...x, value } : x)),
                            })
                          }
                          onCommit={() => commit(draftRef.current)}
                          onPick={(value) =>
                            patchRule(set.id, rule.id, {
                              if: rule.if.map((x, j) => (j === i ? { ...x, value } : x)),
                            })
                          }
                        />
                      ) : (
                        <Input
                          aria-label="Condition value"
                          value={c.value}
                          placeholder={valuePlaceholder(c)}
                          onChange={(e) =>
                            editRule(set.id, rule.id, {
                              if: rule.if.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)),
                            })
                          }
                          onBlur={() => commit(draftRef.current)}
                          onKeyDown={commitOnEnter}
                          className="h-7 min-w-0 flex-1 text-xs"
                        />
                      )}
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
                    {c.field === "tag" && c.op === "has" && missingTag(c.value) && (
                      <p className="pl-6 text-2xs text-muted-foreground">
                        No tag named &quot;{c.value.trim()}&quot; in this graph yet.
                      </p>
                    )}
                  </div>
                ))}
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-6 gap-1 text-2xs"
                  onClick={() =>
                    withConditions(set.id, rule.id, (cs) => [
                      ...cs,
                      { id: `c-${uuid().slice(0, 8)}`, field: "label", op: "contains", value: "" },
                    ])
                  }
                >
                  <Plus className="h-3 w-3" /> Condition
                </Button>

                {rule.then.map((a, i) => {
                  // A tag the graph already has keeps its own colour: the picker
                  // only applies when this action would create a new tag.
                  const existingColor = tagColorByLabel.get(a.label.trim().toLowerCase());
                  return (
                  <div key={a.id ?? `a-${i}`} className="space-y-0.5">
                    <div className="flex items-center gap-1">
                      <span className="w-6 shrink-0 text-2xs text-muted-foreground">then</span>
                      <Select
                        value={a.type}
                        onValueChange={(value) => {
                          const type = value as ActionType;
                          withActions(set.id, rule.id, (as) =>
                            as.map((x, j) => {
                              if (j !== i) return x;
                              const { color: _drop, ...rest } = x as {
                                id?: string;
                                type: ActionType;
                                label: string;
                                color?: string;
                              };
                              return { ...rest, type } as RuleAction;
                            }),
                          );
                        }}
                      >
                        <SelectTrigger aria-label="Action type" size="sm" className={SELECT_TRIGGER_CLASS}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {ACTION_TYPES.map((t) => (
                            <SelectItem key={t} value={t} className={SELECT_ITEM_CLASS}>
                              {ACTION_LABEL[t]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <LabelSuggestField
                        ariaLabel="Action label"
                        kindLabel={a.type === "move-to-folder" ? "folder" : "tag"}
                        value={a.label}
                        options={a.type === "move-to-folder" ? folderNames : tagNames}
                        placeholder={a.type === "move-to-folder" ? "Folder name" : "Tag name"}
                        onChange={(label) =>
                          editRule(set.id, rule.id, {
                            then: rule.then.map((x, j) => (j === i ? ({ ...x, label } as RuleAction) : x)),
                          })
                        }
                        onCommit={() => commit(draftRef.current)}
                        onPick={(label) =>
                          patchRule(set.id, rule.id, {
                            then: rule.then.map((x, j) => (j === i ? ({ ...x, label } as RuleAction) : x)),
                          })
                        }
                      />
                      {a.type === "add-tag" &&
                        (existingColor ? (
                          <span
                            aria-label="Existing tag colour"
                            title={`Uses the colour of the existing "${a.label.trim()}" tag`}
                            className="h-5 w-5 shrink-0 rounded-full ring-1 ring-white/40"
                            style={{ background: existingColor }}
                          />
                        ) : (
                        <Popover
                          open={!!a.id && colorPickerFor === a.id}
                          onOpenChange={(open) => setColorPickerFor(open ? (a.id ?? null) : null)}
                        >
                          <PopoverTrigger asChild>
                            <button
                              type="button"
                              aria-label="Tag colour"
                              title="Colour for the tag this action creates"
                              aria-expanded={!!a.id && colorPickerFor === a.id}
                              className={`h-5 w-5 shrink-0 cursor-pointer rounded-full transition-transform hover:scale-110 ${
                                a.color ? "ring-1 ring-white/40" : "border border-dashed border-border/70 bg-muted/30"
                              }`}
                              style={a.color ? { background: a.color } : undefined}
                            />
                          </PopoverTrigger>
                          <PopoverContent align="end" className="w-56 space-y-2 p-2.5">
                            <div className="text-2xs text-muted-foreground">
                              Tag colour for {a.label.trim() || "this action"}
                            </div>
                            <div className="overflow-hidden rounded-md">
                              <HexColorPicker
                                color={a.color ?? TAG_FALLBACK_COLOR}
                                onChange={(c) => setActionColor(set.id, rule.id, i, c)}
                                aria-label="Tag colour picker"
                                style={{ width: "100%", height: 120 }}
                              />
                            </div>
                            <HexColorInput
                              color={a.color ?? TAG_FALLBACK_COLOR}
                              onChange={(c) => setActionColor(set.id, rule.id, i, c)}
                              prefixed
                              aria-label="Tag colour hex value"
                              className="w-full rounded-md border border-border bg-background px-2 py-1 font-mono text-xs text-foreground outline-none focus:ring-1 focus:ring-primary/60"
                            />
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => setActionColor(set.id, rule.id, i, undefined)}
                                className="rounded-md border border-border/60 px-2 py-1 text-2xs text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
                              >
                                Default colour
                              </button>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-6 text-2xs"
                                onClick={() => setColorPickerFor(null)}
                              >
                                Done
                              </Button>
                            </div>
                          </PopoverContent>
                        </Popover>
                        ))}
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
                    {a.type === "remove-tag" && missingTag(a.label) && (
                      <p className="pl-6 text-2xs text-muted-foreground">
                        No tag named &quot;{a.label.trim()}&quot; in this graph yet.
                      </p>
                    )}
                  </div>
                  );
                })}
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-6 gap-1 text-2xs"
                  onClick={() =>
                    withActions(set.id, rule.id, (as) => [
                      ...as,
                      { id: `a-${uuid().slice(0, 8)}`, type: "add-tag", label: "" },
                    ])
                  }
                >
                  <Plus className="h-3 w-3" /> Action
                </Button>
              </div>
            );
          })}

          <Button
            size="sm"
            variant="ghost"
            className="h-7 gap-1 text-xs"
            onClick={() => {
              const added = newRule();
              setFocusRuleId(added.id);
              patchSet(set.id, { rules: [...set.rules, added] });
            }}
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
          the tags they mention. Importing merges the sets (or replaces the
          list when asked) and runs them. */}
      <div className="space-y-1.5 rounded-lg border border-border/40 p-2.5">
        <div className="flex items-center gap-1.5">
          <Input
            aria-label="Profile name"
            value={profileName}
            onChange={(e) => setProfileName(e.target.value)}
            onKeyDown={commitOnEnter}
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
        <label className="flex items-center gap-1.5 text-2xs text-muted-foreground">
          <input
            type="checkbox"
            aria-label="Replace my rule sets on import"
            checked={replaceOnImport}
            onChange={(e) => setReplaceOnImport(e.target.checked)}
            className="h-3 w-3"
          />
          Replace my rule sets on import
        </label>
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

      <p className="text-2xs text-muted-foreground">
        {cap.sets}/{cap.maxSets} sets, {cap.rules} {cap.rules === 1 ? "rule" : "rules"}, {kb(cap.bytes)} of{" "}
        {Math.round(cap.maxBytes / 1024)} KB synced.
      </p>
      {overBudget && (
        <p role="alert" className="text-2xs text-destructive">
          That edit is over the {Math.round(cap.maxBytes / 1024)} KB sync limit, so it was not saved.
          Remove a rule or a set to fit.
        </p>
      )}
    </div>
  );
}
