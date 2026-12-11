// Keyword matching shared by the search box and the canvas highlight (T-329).
//
// One rule, two readers: the search panel decides which results to list and the
// canvas decides which cards to dim, so both must agree on what a query means.
// A `/pattern/flags` query is a JavaScript RegExp (case-sensitive unless `i` is
// given); anything else stays a plain, case-insensitive substring search. An
// invalid pattern never throws — it degrades to the text rule, so a half-typed
// `/(` filters nothing instead of blanking the canvas.
import type { FewerNode, FewerNodeData } from "./types";

/** The fields a keyword can match, all optional but the label. */
export interface KeywordFields {
  label: string;
  path?: string | null;
  extension?: string | null;
  symlinkTarget?: string | null;
}

/** The same fields straight off a node's data. Accepts the node too, so a
 *  caller that only holds the wrapper does not have to unwrap by hand. */
export function keywordFieldsOf(source: FewerNode | FewerNodeData): KeywordFields {
  const d = isNode(source) ? source.data : source;
  return {
    label: d.label,
    path: d.path,
    extension: d.extension,
    symlinkTarget: d.symlink?.target,
  };
}

function isNode(value: FewerNode | FewerNodeData): value is FewerNode {
  const data = (value as FewerNode).data as unknown;
  return typeof data === "object" && data !== null;
}

const KEYWORD_RE = /^\/(.+)\/([a-z]*)$/;

/**
 * `/pattern/flags` → RegExp, or null when the query is plain text or the
 * pattern/flags do not compile. Greedy on the pattern, so `/a/b/i` is the
 * pattern `a/b` with the `i` flag, not a malformed `/a/` plus junk.
 */
export function parseKeywordRegex(query: string): RegExp | null {
  const match = KEYWORD_RE.exec(query.trim());
  if (!match) return null;
  try {
    return new RegExp(match[1], match[2]);
  } catch {
    return null;
  }
}

function fieldValues(fields: KeywordFields): string[] {
  return [fields.label, fields.path, fields.extension, fields.symlinkTarget].filter(
    (v): v is string => typeof v === "string" && v.length > 0,
  );
}

/** Regex match against any searchable field. `lastIndex` is reset first
 *  because `g`/`y` patterns carry state between `test` calls. */
export function matchesKeywordFields(fields: KeywordFields, re: RegExp): boolean {
  for (const value of fieldValues(fields)) {
    re.lastIndex = 0;
    if (re.test(value)) return true;
  }
  return false;
}

/**
 * The keyword rule: regex when the query is one, else a case-insensitive
 * substring over the same fields. An empty query matches nothing — callers
 * treat "no query" as "no highlighting" before they get here.
 */
export function keywordMatches(fields: KeywordFields, query: string): boolean {
  const re = parseKeywordRegex(query);
  if (re) return matchesKeywordFields(fields, re);
  const q = query.trim().toLowerCase();
  if (!q) return false;
  return fieldValues(fields).some((value) => value.toLowerCase().includes(q));
}
