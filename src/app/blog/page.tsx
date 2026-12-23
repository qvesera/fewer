import { BlogSearch, type PostItem } from "@/components/fewer/BlogSearch";
import { getSupabase } from "@/lib/supabase";

export const metadata = {
  title: "Blog | Fewer",
  description: "Release notes, feature deep-dives, and behind-the-scenes stories from the Fewer project.",
};

// Serve from Supabase with a 60s revalidate so unpublished/edited posts go live
// without a deploy. ponytail: DB outage => empty blog list (no crash); upgrade
// path is caching the last-known-good list on disk.
export const revalidate = 60;

async function getPosts(): Promise<PostItem[]> {
  // Blogs are web-only (T-104): the standalone export ships none.
  try {
    const { data, error } = await getSupabase()
      .from("content_pages")
      .select("slug,title,date,description,author,tags")
      .eq("type", "blog")
      .eq("published", true)
      .order("date", { ascending: false });
    if (error) return [];
    return (data ?? []).map((p) => ({
      slug: p.slug,
      title: p.title,
      date: p.date ?? "",
      description: p.description ?? "",
      author: p.author ?? "",
      tags: p.tags ?? "",
    }));
  } catch {
    return [];
  }
}

export default async function BlogPage() {
  const posts = await getPosts();
  return <BlogSearch posts={posts} />;
}
