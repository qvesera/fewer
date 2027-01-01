import type { TreeEntry } from "./types";
import { sortFoldersFirst } from "./treeSort";

/**
 * Parse an Apache-style auto-index HTML page into a flat list of entries.
 *
 * Handles the standard Apache "Index of /path" format:
 *   <a href="L1/">L1/</a>   ...  -   Current Level 1 released data
 *   <a href="file.txt">file.txt</a> ... 34K
 *
 * Also tolerates nginx autoindex (which uses a similar <a href> list).
 * Returns entries relative to the page URL; caller resolves full URLs.
 */
export interface AutoIndexEntry {
  name: string;
  type: "folder" | "file";
  size?: number;
  /** Last-modified time from the listing's date column, epoch ms in UTC (T-424). */
  mtime?: number;
}

const SIZE_RE = /([\d.]+)\s*([KMGTP]?)(?:i?B)?/i;

/** Binary unit → exponent. `T` and `P` matter: a 2.0T entry in an auto-index
 *  listing used to parse as 2 bytes (T-271). */
const UNIT_EXPONENT: Record<string, number> = { "": 0, K: 1, M: 2, G: 3, T: 4, P: 5 };

/** Apache: `2026-06-10 14:08`, also tolerates seconds and a `T` separator. */
const APACHE_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/;

/** nginx: `12-Sep-2025 14:52`. */
const NGINX_DATE_RE = /^(\d{1,2})-([A-Za-z]{3})-(\d{4}) (\d{2}):(\d{2})$/;

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

/**
 * Parse one date token to epoch ms. Listings carry no timezone, so it is read
 * as UTC: the same page then yields the same number on every crawl, which is
 * what makes the diff stable (T-424).
 */
function parseDateToken(raw: string): number | undefined {
  const apache = raw.match(APACHE_DATE_RE);
  if (apache) {
    const [, y, mo, d, h, mi, s] = apache;
    return Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), s ? Number(s) : 0);
  }
  const nginx = raw.match(NGINX_DATE_RE);
  if (nginx) {
    const [, d, mon, y, h, mi] = nginx;
    const month = MONTHS[mon!.toLowerCase()];
    if (month === undefined) return undefined;
    return Date.UTC(Number(y), month, Number(d), Number(h), Number(mi));
  }
  return undefined;
}

/**
 * Date column (e.g. `2026-06-10 14:08`) from the columns following an anchor.
 * Kept out of the size lookup, which skips tokens containing `-` for exactly
 * this reason.
 */
function dateFromColumns(rest: string): number | undefined {
  const tokens = rest.split(/\s{2,}|\t/).map((t) => t.trim()).filter(Boolean);
  for (const token of tokens) {
    const mtime = parseDateToken(token);
    if (mtime !== undefined) return mtime;
  }
  return undefined;
}

function parseSize(raw: string): number | undefined {
  const m = raw.match(SIZE_RE);
  if (!m) return undefined;
  const n = parseFloat(m[1]);
  if (Number.isNaN(n)) return undefined;
  return Math.round(n * 1024 ** UNIT_EXPONENT[m[2].toUpperCase()]);
}

/**
 * Byte-count-looking token (e.g. "34K", "1.5G") from the columns following an
 * anchor. Dates contain "-", so tokens with one are ignored.
 */
function sizeFromColumns(rest: string): number | undefined {
  const tokens = rest.split(/\s{2,}|\t/).map((t) => t.trim()).filter(Boolean);
  const sizeTok = tokens.find((t) => !t.includes("-") && SIZE_RE.test(t));
  return sizeTok ? parseSize(sizeTok) : undefined;
}

/**
 * Map one anchor match to an entry, or null to skip it (sort links, the
 * parent directory link, empty inner text).
 */
function anchorToEntry(href: string, inner: string, rest: string): AutoIndexEntry | null {
  let name = inner.replace(/<[^>]+>/g, "").trim();
  if (href.startsWith("?")) return null;
  if (name === "Parent Directory" || name === "../") return null;
  if (!name) return null;

  const isDir = href.endsWith("/");
  if (isDir) name = name.replace(/\/+$/, "");

  return {
    name,
    type: isDir ? "folder" : "file",
    size: isDir || !rest ? undefined : sizeFromColumns(rest),
    mtime: rest ? dateFromColumns(rest) : undefined,
  };
}

/**
 * Extract entries from an auto-index HTML document.
 * Returns [] if the page is not an auto-index listing.
 */
export function parseAutoIndex(html: string): AutoIndexEntry[] {
  const entries: AutoIndexEntry[] = [];

  // Grab the <pre> listing block (Apache) or fall back to whole body (nginx).
  const pre = html.match(/<pre[^>]*>([\s\S]*?)<\/pre>/i);
  const block = pre ? pre[1] : html;

  // Match each anchor: <a href="URL">NAME</a> followed by optional size text.
  const anchorRe = /<a\s+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>\s*([^\n<]*)/gi;
  let m: RegExpExecArray | null;
  while ((m = anchorRe.exec(block)) !== null) {
    const entry = anchorToEntry(m[1]!, m[2]!, m[3]!);
    if (entry) entries.push(entry);
  }

  return entries;
}

/**
 * Build a TreeEntry from a list of auto-index entries, recursing into
 * subdirectories via the provided fetcher. `fetcher` returns the parsed
 * entries for a given directory URL, or null on failure.
 *
 * @param url        Full URL of the directory being listed.
 * @param fetcher    Async function: given a directory URL, return its entries.
 * @param depth      Current recursion depth (0 = root).
 * @param maxDepth   Max recursion depth (0 = unlimited).
 * @param maxPages   Max total pages fetched across the whole crawl.
 * @param state      Shared crawl state (page counter + visited set).
 */
export interface CrawlState {
  pages: number;
  visited: Set<string>;
}

export async function buildTreeFromAutoIndex(
  url: string,
  fetcher: (url: string) => Promise<AutoIndexEntry[] | null>,
  depth: number,
  maxDepth: number,
  maxPages: number,
  state: CrawlState
): Promise<{ tree: TreeEntry; truncated: boolean }> {
  const name = decodeURIComponent(url.split("/").filter(Boolean).pop() ?? "root");
  const tree: TreeEntry = { name, type: "folder", children: [] };
  let truncated = false;

  if (state.pages >= maxPages) return { tree, truncated: true };
  if (maxDepth > 0 && depth >= maxDepth) return { tree, truncated: false };

  state.pages++;
  state.visited.add(url);

  const entries = await fetcher(url);
  if (!entries) return { tree, truncated: false };

  for (const entry of entries) {
    if (entry.type === "folder") {
      const childUrl = new URL(entry.name + "/", url).href;
      if (state.visited.has(childUrl)) continue;
      const child = await buildTreeFromAutoIndex(
        childUrl,
        fetcher,
        depth + 1,
        maxDepth,
        maxPages,
        state
      );
      tree.children!.push(child.tree);
      if (child.truncated) truncated = true;
    } else {
      tree.children!.push({ name: entry.name, type: "file", size: entry.size });
    }
  }

  // Sort: folders first, then alphabetical. Each level sorts itself, so the
  // recursion above already covers the whole tree.
  sortFoldersFirst(tree.children!);

  return { tree, truncated };
}