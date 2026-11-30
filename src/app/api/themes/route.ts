import { NextResponse } from "next/server";
import { serverError } from "@/lib/fewer/apiHelpers";
import { getAuthedSupabase } from "@/lib/fewer/supabaseServer";
import { isDangerousText } from "@/lib/fewer/textValidation";
import { countOwned, getUserPlan, limitsFor, overLimit } from "@/lib/fewer/plans";

/**
 * Authed CRUD for a user's saved custom themes. Uses the session cookie so RLS
 * (owner-only) is enforced server-side. Returns 401 when not signed in.
 */

export async function GET() {
  const authed = await getAuthedSupabase();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase } = authed;

  const { data, error } = await supabase
    .from("saved_themes")
    .select("id, name, theme, created_at, updated_at")
    .order("updated_at", { ascending: false });

  if (error) return serverError(error);
  return NextResponse.json({ themes: data ?? [] });
}

export async function POST(request: Request) {
  const authed = await getAuthedSupabase();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase, user } = authed;

  let body: { name?: string; theme?: unknown; id?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  if (body.name != null && (typeof body.name !== "string" || isDangerousText(body.name))) {
    return NextResponse.json({ error: "Invalid theme name" }, { status: 400 });
  }
  const name = (body.name ?? "").toString().trim().slice(0, 200);
  if (!name) {
    return NextResponse.json({ error: "Theme name is required" }, { status: 400 });
  }
  if (!body.theme || typeof body.theme !== "object") {
    return NextResponse.json({ error: "Missing theme data" }, { status: 400 });
  }

  if (body.id) {
    // Upsert: update an existing saved theme (owner-only via RLS).
    const { data, error } = await supabase
      .from("saved_themes")
      .update({ name, theme: body.theme })
      .eq("id", body.id)
      .select("id, name, theme, created_at, updated_at")
      .maybeSingle();
    if (error) return serverError(error);
    if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({ theme: data });
  }

  // Plan cap: creating a new saved theme is metered (updating an existing one
  // never is — renames, recolours and gallery re-publishes skip this branch).
  // Free keeps 3, the same cap as saved graphs; Pro is unlimited.
  const limits = limitsFor(await getUserPlan(supabase, user.id));
  if (
    limits.savedThemes !== Infinity &&
    overLimit(await countOwned(supabase, "saved_themes", user.id), limits.savedThemes)
  ) {
    return NextResponse.json(
      {
        error: `Free plan saves up to ${limits.savedThemes} themes.`,
        code: "plan_limit",
      },
      { status: 403 },
    );
  }

  const { data, error } = await supabase
    .from("saved_themes")
    .insert({ name, theme: body.theme, user_id: user.id })
    .select("id, name, theme, created_at, updated_at")
    .single();
  if (error) return serverError(error);
  return NextResponse.json({ theme: data });
}
