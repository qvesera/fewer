/**
 * Site search for /docs, /blog and the gallery (T-381).
 *
 * Pure and DOM-free so the matching rules are unit-testable. Every listing
 * page loads its rows once and filters client-side, so no search API exists:
 * the docs index ships each page's body as plain text (markdownToSearchText)
 * because matching a page's content needs the words.
 */

export interface DocSearchItem {
  slug: string;
  title: string;
  description: string;
  /** Page body as plain text (see markdownToSearchText). Optional for old data. */
  body?: string;
}

export interface BlogSearchItem {
  slug: string;
  title: string;
  date: string;
  description: string;
  author: string;
  tags: string;
}

export interface GalleryGraphSearchItem {
  title?: string | null;
  description?: string | null;
  gallery_category?: string | null;
  gallery_categories?: Record<string, number> | null;
}

/**
 * Grouping rail of the /docs index: the one place the docs order lives, so the
 * rail and the search-filtered list can never disagree about which docs exist.
 */
export const DOCS_SECTIONS: { title: string; items: string[] }[] = [
  { title: "Getting Started", items: ["getting-started"] },
  {
    title: "Features",
    items: ["graph-features", "editing", "import-export", "sharing", "accounts", "watch", "cloud", "plans", "rules"],
  },
  { title: "Reference", items: ["settings", "shortcuts", "theming", "pwa-install", "deployment"] },
  { title: "Legal", items: ["privacy", "terms"] },
];

/** Lowercased search terms: whitespace split, empty tokens dropped. */
export function searchTerms(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

/** Every term must appear somewhere in the haystack (AND semantics). */
export function matchesTerms(haystack: string, terms: string[]): boolean {
  if (terms.length === 0) return true;
  const text = haystack.toLowerCase();
  return terms.every((term) => text.includes(term));
}

const MONTHS = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];

/** Searchable form of an ISO date: matches "2026", "12" and "december 2026". */
export function dateSearchText(iso: string): string {
  if (!iso) return "";
  const [year, month] = iso.split("-");
  const name = MONTHS[Number(month) - 1] ?? "";
  return `${iso} ${name} ${year ?? ""}`;
}

/**
 * Markdown reduced to plain text for search: fences kept as words, heading and
 * list markers, emphasis marks, table pipes and link targets dropped, links and
 * images reduced to their text, whitespace collapsed. Underscores survive, so a
 * search for `set_current_directory` still finds the identifier.
 */
export function markdownToSearchText(md: string): string {
  const out: string[] = [];
  let inFence = false;
  for (const raw of md.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("```")) {
      inFence = !inFence;
      continue;
    }
    let text = line;
    if (!inFence) {
      // Table separator rows (`| --- | :---: |`) carry no words.
      if (/^\|?\s*:?-{2,}/.test(text)) continue;
      text = text
        .replace(/^#{1,6}\s+/, "")
        .replace(/^>\s?/, "")
        .replace(/^[-*+]\s+(\[[ xX]\]\s+)?/, "")
        .replace(/^\d+\.\s+/, "")
        .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
        .replace(/`([^`]+)`/g, "$1")
        .replace(/\*\*([^*]+)\*\*/g, "$1")
        .replace(/\*([^*]+)\*/g, "$1")
        .replace(/\|/g, " ");
    }
    out.push(text);
  }
  return out.join(" ").replace(/\s+/g, " ").trim();
}

/** Docs matching by title, description or page body. */
export function filterDocs<T extends DocSearchItem>(docs: T[], query: string): T[] {
  const terms = searchTerms(query);
  if (terms.length === 0) return docs;
  return docs.filter((d) => matchesTerms(`${d.title} ${d.description} ${d.body ?? ""}`, terms));
}

/** Blog posts matching by title, description, author, tags or date. */
export function filterPosts<T extends BlogSearchItem>(posts: T[], query: string): T[] {
  const terms = searchTerms(query);
  if (terms.length === 0) return posts;
  return posts.filter((p) =>
    matchesTerms(`${p.title} ${p.description} ${p.author} ${p.tags} ${dateSearchText(p.date)}`, terms),
  );
}

/** Gallery graphs matching by name, description or category (kind). */
export function filterGalleryGraphs<T extends GalleryGraphSearchItem>(items: T[], query: string): T[] {
  const terms = searchTerms(query);
  if (terms.length === 0) return items;
  return items.filter((g) => {
    const kinds = [g.gallery_category ?? "", ...Object.keys(g.gallery_categories ?? {})].join(" ");
    return matchesTerms(`${g.title ?? ""} ${g.description ?? ""} ${kinds}`, terms);
  });
}

/**
 * A short window of `body` around the first matched term, for a body-only hit so
 * the reader sees why the page matched. Word-aligned, with ellipses where the
 * text is cut; null when no term is in the body.
 */
export function bodySnippet(body: string | undefined, query: string, maxLength = 160): string | null {
  if (!body) return null;
  const lower = body.toLowerCase();
  let at = -1;
  for (const term of searchTerms(query)) {
    const index = lower.indexOf(term);
    if (index !== -1 && (at === -1 || index < at)) at = index;
  }
  if (at === -1) return null;
  let start = Math.max(0, at - Math.floor(maxLength / 3));
  let end = Math.min(body.length, start + maxLength);
  if (start > 0) {
    const space = body.indexOf(" ", start);
    if (space !== -1 && space < at) start = space + 1;
  }
  if (end < body.length) {
    const space = body.lastIndexOf(" ", end);
    if (space > at) end = space;
  }
  return `${start > 0 ? "…" : ""}${body.slice(start, end).trim()}${end < body.length ? "…" : ""}`;
}
