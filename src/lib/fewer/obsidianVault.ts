/**
 * Obsidian vault parsing (T-417): the pure half of the vault-aware import
 * profile. A vault is a plain folder of Markdown notes whose root holds an
 * `.obsidian` directory (help.obsidian.md/data-storage), so nothing here reads
 * a file: the walkers hand in the text, and every function is testable without
 * a filesystem.
 *
 * What the profile does with a note:
 *  - frontmatter `tags:` becomes Fewer tags (see mergeTagRegistry);
 *  - frontmatter `aliases:` feeds wikilink resolution, never the tag list;
 *  - `[[Note]]`, `[[Note|alias]]` and `[[Note#heading]]` become links between
 *    note cards (resolved by path, basename or alias); `![[file]]` embeds are
 *    left alone as ordinary file cards;
 *  - `.obsidian/` and `.trash/` are skipped, see VAULT_SKIP_NAMES.
 */
import { v4 as uuid } from "uuid";
import type { FewerEdge, FewerNode, Tag } from "./types";
import { TAG_PALETTE } from "./tags";
import type { ResolvedVaultProfile, VaultProfile } from "./importOptions";

/** Directories a vault profile never imports, even with includeHidden on. */
export const VAULT_SKIP_NAMES: ReadonlySet<string> = new Set([".obsidian", ".trash"]);

/**
 * Read caps for the note pass. A vault is read note by note into memory, so a
 * pathological one cannot pull an unbounded amount in: anything past these
 * limits is skipped and reported through the import toast.
 */
export const VAULT_NOTE_LIMITS = {
  maxNoteBytes: 1_000_000,
  maxNotes: 2000,
  maxTotalBytes: 16_000_000,
} as const;

/**
 * Resolve the profile once the walk has looked at the root: "auto" follows the
 * `.obsidian` detection, the two explicit values stand. The picker opens on
 * Import, after the options were configured, so this is where "auto" learns
 * whether the folder is a vault.
 */
export function effectiveVaultProfile(
  profile: VaultProfile,
  vaultDetected: boolean,
): ResolvedVaultProfile {
  if (profile === "auto") return vaultDetected ? "obsidian" : "generic";
  return profile;
}

/** Is this filename a Markdown note? */
export function isVaultNote(name: string): boolean {
  return /\.md$/i.test(name);
}

// ── YAML frontmatter (a bounded subset, no new dependency) ──────────

function unquote(raw: string): string {
  const s = raw.trim();
  if (s.length >= 2) {
    const first = s[0];
    const last = s[s.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return s.slice(1, -1);
    }
  }
  return s;
}

function parseInlineList(raw: string): string[] {
  const inner = raw.trim().slice(1, -1);
  if (inner.trim() === "") return [];
  return inner
    .split(",")
    .map((part) => unquote(part))
    .filter((part) => part.length > 0);
}

/**
 * Parse the YAML subset an Obsidian note's frontmatter actually uses: `key:
 * value`, inline lists (`key: [a, b]`), block lists (`- a` under an empty
 * `key:`) and `#` comments. Nested maps are ignored (the key is dropped), which
 * is all this profile needs and keeps the parser small enough to trust.
 */
export function parseFrontmatterYaml(source: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  let key: string | null = null;
  let block: string[] | null = null;
  const flush = () => {
    if (key !== null && block !== null) out[key] = block;
    key = null;
    block = null;
  };

  for (const line of source.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) continue;

    const item = /^\s*-\s*(.*)$/.exec(line);
    if (item && key !== null) {
      if (block === null) block = [];
      const value = unquote(item[1] ?? "");
      if (value) block.push(value);
      continue;
    }

    const pair = /^([^:#][^:]*):(.*)$/.exec(line);
    flush();
    if (!pair) continue;
    const rawKey = unquote(pair[1] ?? "").toLowerCase();
    const rawValue = (pair[2] ?? "").trim();
    if (rawKey === "") continue;
    if (rawValue === "") {
      // An empty value opens a block list, if one follows.
      key = rawKey;
      block = null;
      continue;
    }
    out[rawKey] =
      rawValue.startsWith("[") && rawValue.endsWith("]")
        ? parseInlineList(rawValue)
        : unquote(rawValue);
  }
  flush();
  return out;
}

/** Split a note into its frontmatter map and the body after it. */
export function splitFrontmatter(text: string): {
  data: Record<string, unknown>;
  body: string;
} {
  const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const lines = clean.split(/\r?\n/);
  if ((lines[0] ?? "").trim() !== "---") return { data: {}, body: clean };
  let end = -1;
  for (let i = 1; i < lines.length; i++) {
    const t = (lines[i] ?? "").trim();
    if (t === "---" || t === "...") {
      end = i;
      break;
    }
  }
  if (end < 0) return { data: {}, body: clean };
  return {
    data: parseFrontmatterYaml(lines.slice(1, end).join("\n")),
    body: lines.slice(end + 1).join("\n"),
  };
}

/** Normalise one frontmatter value into its list of strings. */
function toList(value: unknown, splitSpaces: boolean): string[] {
  if (Array.isArray(value)) return value.flatMap((v) => toList(v, splitSpaces));
  if (typeof value === "number" || typeof value === "boolean") return [String(value)];
  if (typeof value !== "string") return [];
  const parts = splitSpaces ? value.split(/[,\s]+/) : value.split(",");
  return parts.map((p) => p.trim()).filter(Boolean);
}

function dedupeLabels(items: string[], stripHash: boolean): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const label = (stripHash ? item.replace(/^#+/, "") : item).trim();
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(label);
  }
  return out;
}

/**
 * Tag labels from `tags:` (or `tag:`). Obsidian allows a list or a scalar, and
 * people hand-write `a, b` or `a b`, so a scalar splits on commas and spaces.
 * A leading `#` is stripped; nested tags (`a/b`) are kept as written.
 */
export function frontmatterTags(data: Record<string, unknown>): string[] {
  const raw = [...toList(data.tags, true), ...toList(data.tag, true)];
  return dedupeLabels(raw, true);
}

/**
 * Aliases from `aliases:` (or `alias:`). Only commas split a scalar: an alias
 * is a title and may contain spaces.
 */
export function frontmatterAliases(data: Record<string, unknown>): string[] {
  const raw = [...toList(data.aliases, false), ...toList(data.alias, false)];
  return dedupeLabels(raw, false);
}

// ── Wikilinks ──────────────────────────────────────────────────────

export interface WikilinkRef {
  /** Note name or path as written, without `.md`, `#heading` or `|alias`. */
  target: string;
  heading?: string;
  alias?: string;
  /** `![[...]]`: an embed, kept as an ordinary file card, never a link edge. */
  embed: boolean;
}

/** Blank out fenced code blocks and inline code spans, so a sample never links. */
function stripCode(text: string): string {
  const out: string[] = [];
  let fence: string | null = null;
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(`{3,}|~{3,})/.exec(line);
    if (m) {
      const marker = m[1]![0]!;
      if (fence === null) fence = marker;
      else if (fence === marker) fence = null;
      out.push("");
      continue;
    }
    out.push(fence === null ? line : "");
  }
  return out.join("\n").replace(/`+[^`]*`+/g, "");
}

function normaliseTarget(raw: string): string {
  return raw
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/\.md$/i, "")
    .replace(/^\/+/, "");
}

/** Every `[[...]]` in a note body, in order. `[[#heading]]` is skipped (self). */
export function parseWikilinks(body: string): WikilinkRef[] {
  const text = stripCode(body);
  const refs: WikilinkRef[] = [];
  const re = /(!?)\[\[([^[\]]+)\]\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const embed = m[1] === "!";
    const inner = m[2] ?? "";
    const bar = inner.indexOf("|");
    const left = bar >= 0 ? inner.slice(0, bar) : inner;
    const alias = bar >= 0 ? inner.slice(bar + 1).trim() : undefined;
    const hash = left.indexOf("#");
    const rawTarget = hash >= 0 ? left.slice(0, hash) : left;
    const heading = hash >= 0 ? left.slice(hash + 1).trim() : undefined;
    const target = normaliseTarget(rawTarget);
    if (!target) continue;
    refs.push({
      target,
      ...(heading ? { heading } : {}),
      ...(alias ? { alias } : {}),
      embed,
    });
  }
  return refs;
}

export interface VaultNote {
  /** Path relative to the vault root, e.g. "Notes/Foo.md". */
  relPath: string;
  tags: string[];
  aliases: string[];
  links: WikilinkRef[];
}

/** Parse one note's text into what the profile reads from it. */
export function parseVaultNote(relPath: string, text: string): VaultNote {
  const { data, body } = splitFrontmatter(text);
  return {
    relPath,
    tags: frontmatterTags(data),
    aliases: frontmatterAliases(data),
    links: parseWikilinks(body),
  };
}

export interface VaultLink {
  /** Linking note, relative to the vault root. */
  from: string;
  /** Linked note, relative to the vault root. */
  to: string;
}

/**
 * Resolve wikilinks into note-to-note links. Targets match by path suffix
 * (`Notes/Foo` or `Foo`), then by alias; matching is case-insensitive like
 * Obsidian's default. A target that matches no note, matches more than one
 * (an ambiguous basename), or points at the note itself is ignored, and a
 * repeated link between the same two notes resolves once.
 */
export function resolveVaultLinks(notes: VaultNote[]): VaultLink[] {
  const bySuffix = new Map<string, string[]>();
  const byAlias = new Map<string, string[]>();
  const add = (map: Map<string, string[]>, key: string, value: string) => {
    const list = map.get(key);
    if (list) list.push(value);
    else map.set(key, [value]);
  };

  for (const note of notes) {
    const bare = note.relPath.replace(/\.md$/i, "");
    const segments = bare.split("/").filter(Boolean);
    for (let i = 0; i < segments.length; i++) {
      add(bySuffix, segments.slice(i).join("/").toLowerCase(), note.relPath);
    }
    for (const alias of note.aliases) add(byAlias, alias.toLowerCase(), note.relPath);
  }

  const unique = (list: string[] | undefined): string | null =>
    list && list.length === 1 ? list[0]! : null;

  const out: VaultLink[] = [];
  const seen = new Set<string>();
  for (const note of notes) {
    for (const ref of note.links) {
      if (ref.embed) continue;
      const key = ref.target.toLowerCase();
      const hit = unique(bySuffix.get(key)) ?? unique(byAlias.get(key));
      if (!hit || hit === note.relPath) continue;
      const id = `${note.relPath}\u0000${hit}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ from: note.relPath, to: hit });
    }
  }
  return out;
}

// ── Tag registry merge ─────────────────────────────────────────────

export interface TagRegistryMerge {
  /** The full registry after the merge (existing tags first, unchanged). */
  tags: Tag[];
  /** Lowercased label → tag id, for both existing and newly created tags. */
  idByLabel: Map<string, string>;
  /** Labels that did not exist before and were created. */
  created: string[];
}

/**
 * One pure batch merge, so a vault's tags arrive in a single registry write
 * instead of one createTag per label. Colours follow the registry's own rule
 * (TAG_PALETTE cycled by registry length) and labels compare case-insensitively,
 * so `tags: [project]` reuses an existing `Project` tag.
 */
export function mergeTagRegistry(existing: Tag[], labels: string[]): TagRegistryMerge {
  const tags: Tag[] = [...existing];
  const idByLabel = new Map<string, string>();
  for (const tag of existing) idByLabel.set(tag.label.trim().toLowerCase(), tag.id);
  const created: string[] = [];
  for (const raw of labels) {
    const label = raw.trim();
    if (!label) continue;
    const key = label.toLowerCase();
    if (idByLabel.has(key)) continue;
    const tag: Tag = {
      id: `tag-${uuid().slice(0, 8)}`,
      label,
      color: TAG_PALETTE[tags.length % TAG_PALETTE.length]!,
    };
    tags.push(tag);
    idByLabel.set(key, tag.id);
    created.push(label);
  }
  return { tags, idByLabel, created };
}

export interface VaultMetadataResult {
  /** The nodes, with `data.tagIds` stamped from the notes' frontmatter. */
  nodes: FewerNode[];
  tags: Tag[];
  /** Note-to-note link edges, kept out of `edges` (see the store's vaultLinks). */
  linkEdges: FewerEdge[];
  tagsCreated: number;
  linkCount: number;
}

/**
 * Turn parsed notes into graph metadata: tags stamped onto the note cards and
 * the resolved wikilinks as edges. Pure: the caller writes the result to the
 * store. Nodes are matched by path (`rootName/relPath`), which is exactly how
 * treeToGraph builds `data.path`.
 */
export function applyVaultMetadata(
  nodes: FewerNode[],
  notes: VaultNote[],
  existingTags: Tag[],
  rootName: string,
): VaultMetadataResult {
  const labels = notes.flatMap((note) => note.tags);
  const { tags, idByLabel } = mergeTagRegistry(existingTags, labels);

  const nodeIdByPath = new Map<string, string>();
  for (const node of nodes) nodeIdByPath.set(node.data.path, node.id);
  const pathOf = (relPath: string) => `${rootName}/${relPath}`;

  const tagIdsByNode = new Map<string, string[]>();
  for (const note of notes) {
    const nodeId = nodeIdByPath.get(pathOf(note.relPath));
    if (!nodeId) continue;
    const ids = note.tags
      .map((label) => idByLabel.get(label.toLowerCase()))
      .filter((id): id is string => typeof id === "string");
    if (ids.length > 0) tagIdsByNode.set(nodeId, ids);
  }

  const nextNodes = nodes.map((node) => {
    const add = tagIdsByNode.get(node.id);
    if (!add?.length) return node;
    const merged = [...(node.data.tagIds ?? [])];
    for (const id of add) if (!merged.includes(id)) merged.push(id);
    return { ...node, data: { ...node.data, tagIds: merged } };
  });

  const linkEdges: FewerEdge[] = [];
  const seen = new Set<string>();
  for (const link of resolveVaultLinks(notes)) {
    const source = nodeIdByPath.get(pathOf(link.from));
    const target = nodeIdByPath.get(pathOf(link.to));
    if (!source || !target || source === target) continue;
    const key = `${source}\u0000${target}`;
    if (seen.has(key)) continue;
    seen.add(key);
    linkEdges.push({
      id: `wl-${source}-${target}`,
      source,
      target,
      type: "default",
      data: { relation: "link" },
      // Visual only: the store's edge actions (delete, reparent) know nothing
      // about this array, so nothing may let the user act on one.
      selectable: false,
      deletable: false,
      focusable: false,
    });
  }

  return {
    nodes: nextNodes,
    tags,
    linkEdges,
    tagsCreated: Math.max(0, tags.length - existingTags.length),
    linkCount: linkEdges.length,
  };
}

