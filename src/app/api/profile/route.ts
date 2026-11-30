import { NextResponse } from "next/server";
import { getAuthedClient } from "@/lib/fewer/apiAuth";
import { safeText } from "@/lib/fewer/textValidation";
import {profileFieldsRejected, serverError } from "@/lib/fewer/apiHelpers";
import { countOwned, effectivePlan } from "@/lib/fewer/plans";

export async function GET() {
  const authed = await getAuthedClient();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase, user } = authed;

  const { data, error } = await supabase
    .from("profiles")
    // plan is SELECT-able by its owner (0022 only column-revoked INSERT/UPDATE)
    .select("first_name, last_name, username, plan, pro_until")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) return serverError(error);

  // The plan the UI shows is the one in force now: a lapsed referral grant
  // (pro_until in the past) reads as free without the row being rewritten.
  const profile = data
    ? {
        first_name: data.first_name,
        last_name: data.last_name,
        username: data.username,
        plan: effectivePlan(data.plan, data.pro_until),
        pro_until: data.pro_until,
      }
    : null;

  // Usage counters for the Account-status card (head-count, fails -1 on error).
  const [savedGraphs, savedThemes, watchedIndexes] = await Promise.all([
    countOwned(supabase, "saved_graphs", user.id),
    countOwned(supabase, "saved_themes", user.id),
    countOwned(supabase, "watched_indexes", user.id),
  ]);

  return NextResponse.json({
    profile,
    counts: { savedGraphs, savedThemes, watchedIndexes },
  });
}

export async function PUT(request: Request) {
  const authed = await getAuthedClient();
  if (!authed) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { supabase, user } = authed;

  let body: { first_name?: unknown; last_name?: unknown; username?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const first_name = safeText(body.first_name);
  const last_name = safeText(body.last_name);
  // Store usernames normalized to lowercase so uniqueness is enforced
  // case-insensitively (matches the profiles_username_unique_idx index).
  const username = safeText(body.username).toLowerCase();

  const rejectReason = profileFieldsRejected(body);
  if (rejectReason) return NextResponse.json({ error: rejectReason }, { status: 400 });

  const { error } = await supabase
    .from("profiles")
    .upsert({ user_id: user.id, first_name, last_name, username }, { onConflict: "user_id" });

  if (error) {
    // 23505 = unique_violation, from the profiles_username_unique_idx index.
    if (error.code === "23505") {
      return NextResponse.json({ error: "That username is already taken" }, { status: 409 });
    }
    return serverError(error);
  }
  return NextResponse.json({ ok: true });
}