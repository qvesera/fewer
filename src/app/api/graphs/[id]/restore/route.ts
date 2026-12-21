import { NextResponse } from "next/server";
import { serverError } from "@/lib/fewer/apiHelpers";
import { getAuthedSupabase } from "@/lib/fewer/supabaseServer";
import { countOwned, getUserPlan, limitsFor, overLimit } from "@/lib/fewer/plans";

/**
 * Restore a saved graph from Trash (T-283): clears deleted_at so the row is
 * back in the live list. Owner-only through RLS, like every other row access.
 */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authed = await getAuthedSupabase();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase, user } = authed;

  const { id } = await params;

  // A restore puts the graph back into the metered live list, so it must fit
  // the plan cap: trashing one and saving another cannot launder a free slot.
  const limits = limitsFor(await getUserPlan(supabase, user.id));
  if (
    limits.savedGraphs !== Infinity &&
    overLimit(await countOwned(supabase, "saved_graphs", user.id), limits.savedGraphs)
  ) {
    return NextResponse.json(
      { error: `Free plan saves up to ${limits.savedGraphs} graphs.`, code: "plan_limit" },
      { status: 403 },
    );
  }

  const { data, error } = await supabase
    .from("saved_graphs")
    .update({ deleted_at: null })
    .eq("id", id)
    .not("deleted_at", "is", null)
    .select("id, name, data, created_at, updated_at, is_favorite")
    .maybeSingle();
  if (error) return serverError(error);
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ graph: data });
}