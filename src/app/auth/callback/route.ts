import { NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { AUTH_ERROR_PARAM } from "@/lib/fewer/authRedirect";

/**
 * The app, told why the hop failed. Undecoded search params are not an option —
 * Supabase's descriptions carry spaces, quotes and URLs.
 */
function appUrlWithError(origin: string, message: string): string {
  return `${origin}/app?${AUTH_ERROR_PARAM}=${encodeURIComponent(message)}`;
}

/**
 * Handles Supabase auth redirects (password reset, email confirmation, OAuth).
 * Exchanges the code for a session and redirects into the app.
 *
 * Every outcome of the hop lands here, including the failures (T-321): a
 * provider error or a rejected code used to fall through to a silent
 * "signed out" app, which reads as "sign-in did nothing".
 */
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const requestedNext = searchParams.get("next") ?? "/app";
  // Only a same-origin path may be a target; anything else falls back to /app.
  const next = requestedNext.startsWith("/") && !requestedNext.startsWith("//") ? requestedNext : "/app";

  const oauthError = searchParams.get("error");
  const errorDescription = searchParams.get("error_description");
  if (oauthError || errorDescription) {
    return NextResponse.redirect(appUrlWithError(origin, errorDescription ?? oauthError!));
  }

  if (code) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (url && key) {
      const cookieStore = await cookies();
      const supabase = createServerClient(url, key, {
        cookies: {
          getAll() {
            return cookieStore.getAll();
          },
          setAll(cookiesToSet) {
            try {
              cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
            } catch {
              // Called from a Server Component — safe to ignore when middleware refreshes.
            }
          },
        },
      });
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error) {
        return NextResponse.redirect(`${origin}${next}`);
      }
      // Expired, already used, or no code verifier for this browser: say so
      // instead of redirecting to an app that simply looks signed out.
      return NextResponse.redirect(appUrlWithError(origin, error.message));
    }
    return NextResponse.redirect(appUrlWithError(origin, "Supabase is not configured for this deployment."));
  }

  // No code and no error: nothing to exchange. Return to the app, which handles
  // the "not signed in" state gracefully.
  return NextResponse.redirect(`${origin}${next}`);
}
