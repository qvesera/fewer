import { DocsSearch, type DocItem } from "@/components/fewer/DocsSearch";
import { markdownToSearchText } from "@/lib/fewer/siteSearch";
import { getSupabase } from "@/lib/supabase";

export const metadata = {
  title: "Docs | Fewer",
  description: "Feature guides, tutorials, and technical references for Fewer.",
};

// Serve from Supabase with a 60s revalidate so doc edits go live without a deploy.
// ponytail: DB outage => empty docs list (no crash); upgrade path is on-disk cache.
export const revalidate = 60;

async function getDocs(): Promise<DocItem[]> {
  try {
    const { data, error } = await getSupabase()
      .from("content_pages")
      .select("slug,title,description,content")
      .eq("type", "docs")
      .eq("published", true)
      .order("title", { ascending: true });
    if (error) return [];
    return (data ?? []).map((d) => ({
      slug: d.slug,
      title: d.title,
      description: d.description ?? "",
      // The index searches page bodies too (T-381), so each body ships once as
      // plain text: markdown marks dropped, words kept.
      body: markdownToSearchText(d.content ?? ""),
    }));
  } catch {
    return [];
  }
}

export default async function DocsPage() {
  const docs = await getDocs();
  return <DocsSearch docs={docs} />;
}
