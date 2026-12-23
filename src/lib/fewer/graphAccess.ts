// Access checks for saved-graph routes (T-372). RLS is the authority; these
// helpers exist so a refusal reads as a 403 instead of an RLS-shaped 500, and so
// the "owner-only" columns (pin, trash, restore) say so in the response.

import type { SupabaseClient } from "@supabase/supabase-js";

export type GraphAccess = "owner" | "editor" | "viewer" | "none";

/**
 * The caller's access to a saved graph: owner, member role, or none (also what
 * "the row does not exist or RLS hides it" maps to). Reads saved_graphs (RLS
 * lets an owner and members see it) and the graph_role() helper (0090).
 */
export async function graphAccess(
  supabase: SupabaseClient,
  graphId: string,
  userId: string,
): Promise<GraphAccess> {
  const { data } = await supabase
    .from("saved_graphs")
    .select("user_id")
    .eq("id", graphId)
    .maybeSingle();
  if (!data) return "none";
  if (data.user_id === userId) return "owner";
  const { data: role } = await supabase.rpc("graph_role", { p_graph: graphId });
  return role === "editor" ? "editor" : role === "viewer" ? "viewer" : "none";
}