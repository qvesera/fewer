import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AppShell } from "./AppShell";
import { authCallbackForward, authErrorMessage, type AuthRedirectParams } from "@/lib/fewer/authRedirect";

export const metadata: Metadata = {
  title: "fewer | Interactive Directory Graph Visualizer",
  description:
    "Explore any directory as an interactive graph: organise and group cards, keyboard-first navigation, custom themes, real file system integration, and 8 export formats (SVG, PNG, JSON, CSV, DOT, script, tree, .fwr).",
};

/**
 * The interactive app. Served at `/app` (app.fewer.directory/app).
 *
 * The shell is client-only (see `AppShell.tsx` for why — SSR produced a tree
 * the client's first render could not match, #283). The marketing pages are
 * unaffected.
 *
 * An auth hop that lands here instead of on `/auth/callback` is forwarded
 * before anything renders (T-321). Supabase falls back to the project Site URL
 * when the requested redirect is not allowlisted, which delivered a sign-up
 * `?code=` to this page — and only the callback route can exchange it. Doing
 * this on the server is deliberate: a client-side bounce would race the
 * Supabase browser client, which starts its own code exchange on mount.
 */
export default async function AppPage({
  searchParams,
}: {
  searchParams: Promise<AuthRedirectParams>;
}) {
  const params = await searchParams;
  const forward = authCallbackForward(params);
  if (forward) redirect(forward);

  return <AppShell authError={authErrorMessage(params)} />;
}

