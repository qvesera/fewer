import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { BlogSearch } from "@/components/fewer/BlogSearch";
import { DocsSearch } from "@/components/fewer/DocsSearch";

/**
 * T-381: the /docs and /blog indexes filter loaded rows from a field in the
 * DocsLayout heading row. These pin the parts a pure filter test cannot: the
 * field lives in the row, the row's title is the page's ONLY h1 (the separate
 * 4xl heading that repeated it is gone), a body-only docs hit shows its
 * snippet, and the no-match state can be cleared.
 */
afterEach(cleanup);

const DOCS = [
  {
    slug: "editing",
    title: "Editing Cards",
    description: "Rename and connect.",
    body: "Clear Canvas keeps a copy in Recently Deleted. Undo restores it.",
  },
  {
    slug: "shortcuts",
    title: "Keyboard Shortcuts",
    description: "Every binding.",
    body: "Ctrl+Z undoes the last action.",
  },
  {
    slug: "theming",
    title: "Theming",
    description: "Colours and presets.",
    body: "Custom themes apply live.",
  },
];

const POSTS = [
  {
    slug: "aurora-haze",
    title: "Aurora Haze",
    date: "2026-12-08",
    description: "A new visual identity",
    author: "Yash",
    tags: "design,brand",
  },
  {
    slug: "vouchers",
    title: "Vouchers for small teams",
    date: "2026-11-30",
    description: "Promo codes, now on the pricing page",
    author: "Yash",
    tags: "billing",
  },
];

describe("DocsSearch", () => {
  test("renders one h1 in the heading row, the search field and every doc", () => {
    render(<DocsSearch docs={DOCS} />);
    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0].textContent).toBe("Docs");
    // The field sits in the heading row: the h1's grandparent is that row.
    const row = headings[0].parentElement!.parentElement!;
    expect(row.contains(screen.getByLabelText("Search docs"))).toBe(true);
    // Each doc is linked twice: the rail and the card heading.
    expect(screen.getAllByRole("link", { name: "Theming" })).toHaveLength(2);
    expect(screen.getAllByRole("link", { name: /Read docs/ })).toHaveLength(DOCS.length);
  });

  test("filters by title and by page body, showing a snippet for body-only hits", () => {
    render(<DocsSearch docs={DOCS} />);
    const field = screen.getByLabelText("Search docs") as HTMLInputElement;
    fireEvent.change(field, { target: { value: "keyboard" } });
    expect(screen.getByText("1 of 3 docs match “keyboard”.")).toBeTruthy();
    // The rail keeps every doc (one link now, not two), the list is filtered.
    expect(screen.getAllByRole("link", { name: "Theming" })).toHaveLength(1);
    expect(screen.queryByRole("heading", { level: 2, name: "Theming" })).toBeNull();
    expect(screen.getAllByRole("link", { name: /Read docs/ })).toHaveLength(1);

    fireEvent.change(field, { target: { value: "recently deleted" } });
    expect(screen.getAllByRole("heading", { level: 2, name: "Editing Cards" })).toHaveLength(1);
    const snippet = screen.getByText(/Clear Canvas keeps a copy in Recently Deleted/);
    expect(snippet.getAttribute("data-search-snippet")).toBe("true");
  });

  test("shows a no-match message and clears back to the full list", () => {
    render(<DocsSearch docs={DOCS} />);
    const field = screen.getByLabelText("Search docs") as HTMLInputElement;
    fireEvent.change(field, { target: { value: "zzz" } });
    expect(screen.getByText("No docs match “zzz”. Check the spelling, or browse the rail.")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Clear search"));
    expect(field.value).toBe("");
    expect(screen.queryByText(/docs match/)).toBeNull();
    expect(screen.getByRole("heading", { level: 2, name: "Theming" })).toBeTruthy();
  });
});

describe("BlogSearch", () => {
  test("renders one h1 in the heading row, the field and the rail", () => {
    render(<BlogSearch posts={POSTS} />);
    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0].textContent).toBe("Blog");
    const row = headings[0].parentElement!.parentElement!;
    expect(row.contains(screen.getByLabelText("Search posts"))).toBe(true);
    const rail = screen.getByRole("heading", { level: 2, name: "All posts" }).parentElement!;
    expect(within(rail).getByRole("link", { name: "Vouchers for small teams" })).toBeTruthy();
  });

  test("filters by title, description, author, tag and date", () => {
    render(<BlogSearch posts={POSTS} />);
    const field = screen.getByLabelText("Search posts") as HTMLInputElement;

    fireEvent.change(field, { target: { value: "billing" } });
    expect(screen.getByText("1 of 2 posts match “billing”.")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Vouchers for small teams" })).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 2, name: "Aurora Haze" })).toBeNull();

    fireEvent.change(field, { target: { value: "december" } });
    expect(screen.getByRole("heading", { level: 2, name: "Aurora Haze" })).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 2, name: "Vouchers for small teams" })).toBeNull();

    fireEvent.change(field, { target: { value: "yash" } });
    expect(screen.getByText("2 of 2 posts match “yash”.")).toBeTruthy();

    fireEvent.change(field, { target: { value: "zzz" } });
    expect(screen.getByText("No posts match “zzz”. Check the spelling, or browse the rail.")).toBeTruthy();
  });
});
