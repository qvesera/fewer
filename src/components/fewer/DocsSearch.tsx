"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { DocsLayout } from "@/components/DocsLayout";
import { SearchField } from "@/components/marketing/SearchField";
import {
  DOCS_SECTIONS,
  bodySnippet,
  filterDocs,
  type DocSearchItem,
} from "@/lib/fewer/siteSearch";

export type DocItem = DocSearchItem;

interface DocsSearchProps {
  docs: DocItem[];
}

/**
 * The /docs index (T-381, folding T-275): the search field sits in the
 * DocsLayout heading row and filters the doc cards by title, description and
 * page body. A body-only hit shows the window of text that matched, so the
 * reader can see why a page is in the list. The rail keeps every doc (it is
 * navigation), and the page title is the row's h1 only: the separate 4xl
 * heading below it repeated the same words.
 */
export function DocsSearch({ docs }: DocsSearchProps) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => filterDocs(docs, query), [docs, query]);
  const docsBySlug = useMemo(() => new Map(docs.map((d) => [d.slug, d])), [docs]);
  const trimmed = query.trim();

  return (
    <DocsLayout
      type="docs"
      title="Docs"
      search={
        <SearchField
          value={query}
          onChange={setQuery}
          placeholder="Search docs..."
          label="Search docs"
          className="w-full sm:w-64"
        />
      }
    >
      <p className="mt-4 text-lg text-muted-foreground">
        Feature guides, tutorials, and technical references for Fewer.
      </p>

      <div className="mt-12 grid grid-cols-1 gap-10 md:grid-cols-4">
        {/* Rail: every doc, grouped the way the docs are ordered. */}
        <aside className="space-y-6 md:col-span-1">
          {DOCS_SECTIONS.map((section) => (
            <div key={section.title}>
              <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                {section.title}
              </h2>
              <ul className="mt-2 space-y-1">
                {section.items.map((slug) => {
                  const doc = docsBySlug.get(slug);
                  if (!doc) return null;
                  return (
                    <li key={slug}>
                      <Link
                        href={`/docs/${slug}`}
                        className="block text-sm text-foreground/80 transition-colors hover:text-primary"
                      >
                        {doc.title}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </aside>

        <div className="space-y-10 md:col-span-3">
          {trimmed && (
            <p className="text-xs text-muted-foreground" data-search-count>
              {filtered.length} of {docs.length} {docs.length === 1 ? "doc" : "docs"} match “{trimmed}”.
            </p>
          )}
          {trimmed && filtered.length === 0 ? (
            <p className="text-sm text-muted-foreground" data-search-empty>
              No docs match “{trimmed}”. Check the spelling, or browse the rail.
            </p>
          ) : (
            filtered.map((doc) => {
              const snippet = trimmed ? bodySnippet(doc.body, trimmed) : null;
              return (
                <article
                  key={doc.slug}
                  className="border border-border rounded-lg p-6 hover:border-border/80 transition-colors"
                >
                  <Link href={`/docs/${doc.slug}`}>
                    <h2 className="text-xl font-semibold text-foreground hover:text-primary transition-colors">
                      {doc.title}
                    </h2>
                  </Link>
                  <p className="mt-2 text-muted-foreground">{doc.description}</p>
                  {snippet && (
                    <p className="mt-3 text-sm text-muted-foreground/80" data-search-snippet>
                      {snippet}
                    </p>
                  )}
                  <Link
                    href={`/docs/${doc.slug}`}
                    className="mt-3 inline-flex items-center text-sm font-medium text-primary hover:underline"
                  >
                    Read docs →
                  </Link>
                </article>
              );
            })
          )}
        </div>
      </div>
    </DocsLayout>
  );
}
