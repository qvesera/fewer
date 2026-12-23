"use client";

import Link from "next/link";
import { BookOpen, FileText, ArrowLeft } from "lucide-react";
import { MarketingLayout } from "@/components/marketing/MarketingLayout";

interface DocsLayoutProps {
  children: React.ReactNode;
  type: "blog" | "docs";
  title: string;
  backHref?: string;
  backLabel?: string;
  /**
   * Search field for the index pages (/docs, /blog), rendered in the heading
   * row beside the title (T-381). The page's own <h1> used to repeat the title
   * below this row; the row's title is the page's single h1 now.
   */
  search?: React.ReactNode;
}

/**
 * Shell for docs + blog pages. Renders the site's MarketingLayout header/footer
 * (same nav as the main page) and keeps only the prose styling + a slim
 * context row above the content: its own navbar/footer are gone so every
 * non-app page shares one header.
 *
 * The context row carries the page's ONLY h1: docs, docs/[slug], blog and
 * blog/[slug] each used to render the same title twice (once here, once as a
 * 4xl heading under it), which is also the copy a search engine reads.
 */
export function DocsLayout({ children, type, title, backHref, backLabel, search }: DocsLayoutProps) {
  const accentColor = type === "blog" ? "var(--fewer-file-icon)" : "var(--fewer-folder-icon)";
  const iconColor = type === "blog" ? "text-fewer-file-icon" : "text-fewer-folder-icon";

  // The prose accent rules, once per render. This used to be a styled-jsx
  // `<style jsx global>` block: `global` renders the same plain CSS, but the
  // jsx/global attributes only mean something after styled-jsx's build
  // transform, so any non-Next render (component tests) warned about them.
  const proseCss = `
          .prose h1,
          .prose h2,
          .prose h3 {
            color: ${accentColor};
          }
          .prose a {
            color: ${accentColor};
          }
          .prose a:hover {
            color: ${accentColor};
          }
          .prose strong {
            color: ${accentColor};
          }
          .prose code {
            color: ${accentColor};
            background: transparent;
            border: none;
          }
          .prose pre code {
            color: inherit;
            background: transparent;
            border: none;
          }
          .prose thead tr {
            background: ${accentColor}1a;
            background: color-mix(in srgb, ${accentColor} 10%, transparent);
          }
          .prose thead tr th {
            color: ${accentColor};
            border-bottom: 2px solid ${accentColor};
          }
        `;

  return (
    <MarketingLayout>
      <div className="mx-auto max-w-4xl px-6 py-10">
        {/* Context row: page type + title (the page's h1) + search + back link */}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-border/40 pb-4">
          <div className="flex min-w-0 items-center gap-2">
            {type === "docs" ? (
              <BookOpen className={`h-4 w-4 shrink-0 ${iconColor}`} />
            ) : (
              <FileText className={`h-4 w-4 shrink-0 ${iconColor}`} />
            )}
            <h1
              title={title}
              className={`truncate text-base font-semibold sm:text-lg ${iconColor}`}
            >
              {title}
            </h1>
          </div>
          {(search || (backHref && backLabel)) && (
            <div className="ml-auto flex min-w-0 items-center gap-3">
              {search}
              {backHref && backLabel && (
                <Link
                  href={backHref}
                  className="inline-flex shrink-0 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> {backLabel}
                </Link>
              )}
            </div>
          )}
        </div>

        {/* Content */}
        <div className="prose prose-slate dark:prose-invert max-w-none pt-8">
          {children}
        </div>
        <style>{proseCss}</style>
      </div>
    </MarketingLayout>
  );
}