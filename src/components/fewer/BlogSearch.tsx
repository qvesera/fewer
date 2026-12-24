"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { DocsLayout } from "@/components/DocsLayout";
import { SearchField } from "@/components/marketing/SearchField";
import { filterPosts, type BlogSearchItem } from "@/lib/fewer/siteSearch";

export type PostItem = BlogSearchItem;

interface BlogSearchProps {
  posts: PostItem[];
}

/**
 * The /blog index (T-381): the search field sits in the DocsLayout heading row
 * and filters the loaded posts by title, description, author, tags and date.
 * The rail stays the complete index of posts, and the page title is the row's
 * h1 only (the 4xl heading that repeated it is gone).
 */
export function BlogSearch({ posts }: BlogSearchProps) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => filterPosts(posts, query), [posts, query]);
  const trimmed = query.trim();

  return (
    <DocsLayout
      type="blog"
      title="Blog"
      search={
        <SearchField
          value={query}
          onChange={setQuery}
          placeholder="Search posts..."
          label="Search posts"
          className="w-full sm:w-64"
        />
      }
    >
      <p className="mt-4 text-lg text-muted-foreground">
        Release notes, feature deep-dives, and behind-the-scenes stories from the Fewer project.
      </p>

      <div className="mt-12 grid grid-cols-1 gap-10 md:grid-cols-[16rem_minmax(0,1fr)]">
        {/* Index: the left rail /docs has, so a reader picks a post instead of
            scrolling the list to find it. The links go to the post pages, the
            way the docs rail's do.

            It is 16rem rather than the docs rail's quarter of a four column
            grid: at this width the posts' titles ("Aurora Haze: A New Visual
            Identity for Fewer") wrap three or four times, and a rail nobody
            can read is no index at all. The rail is not sticky, so it behaves
            exactly like the one beside the docs. */}
        <aside className="space-y-6">
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
              All posts
            </h2>
            <ul className="mt-2 space-y-1">
              {posts.map((post) => (
                <li key={post.slug}>
                  <Link
                    href={`/blog/${post.slug}`}
                    className="block text-sm text-foreground/80 transition-colors hover:text-fewer-file-icon"
                  >
                    {post.title}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </aside>

        <div className="space-y-12">
          {trimmed && (
            <p className="text-xs text-muted-foreground" data-search-count>
              {filtered.length} of {posts.length} {posts.length === 1 ? "post" : "posts"} match “{trimmed}”.
            </p>
          )}
          {trimmed && filtered.length === 0 ? (
            <p className="text-sm text-muted-foreground" data-search-empty>
              No posts match “{trimmed}”. Check the spelling, or browse the rail.
            </p>
          ) : (
            filtered.map((post) => (
              <article
                key={post.slug}
                className="group relative border-b border-border/40 pb-12 last:border-0"
              >
                <div className="flex items-center gap-3 text-sm text-muted-foreground">
                  <time dateTime={post.date}>{post.date}</time>
                  {post.author && <span>· {post.author}</span>}
                </div>
                <h2 className="mt-2 text-2xl font-semibold text-foreground group-hover:text-fewer-file-icon transition-colors">
                  {post.title}
                </h2>
                <p className="mt-3 text-muted-foreground">{post.description}</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  {post.tags.split(",").map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full bg-secondary px-3 py-1 text-xs font-medium text-secondary-foreground"
                    >
                      {tag.trim()}
                    </span>
                  ))}
                </div>
                <Link
                  href={`/blog/${post.slug}`}
                  className="mt-4 inline-flex items-center text-sm font-medium text-fewer-file-icon hover:underline"
                >
                  Read more →
                </Link>
              </article>
            ))
          )}
        </div>
      </div>
    </DocsLayout>
  );
}
