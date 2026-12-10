import { NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { AUTH_ERROR_PARAM } from "@/lib/fewer/authRedirect";

/**
 * Redirect with a RELATIVE Location, so the browser stays on the host that just
 * received the session cookies.
 *
 * `new URL(request.url).origin` cannot be trusted for this: behind Netlify the
 * rewritten request reports the site's primary custom domain, so a callback
 * taken on `app.fewer.directory` answered `https://fewer.directory/app` — the
 * exchange had set cookies for `app.fewer.directory`, the landing page was a
 * different host, and the visitor looked signed out until they tried again from
 * whichever host they had been dumped on (T-321). A relative Location makes the
 * callback host-agnostic, so either host works.
 */
function redirectTo(path: string): NextResponse {
  return new NextResponse(null, { status: 303, headers: { location: path } });
}

/**
 * The app, told why the hop failed. Undecoded search params are not an option —
 * Supabase's descriptions carry spaces, quotes and URLs.
 */
function appPathWithError(message: string): string {
  return `/app?${AUTH_ERROR_PARAM}=${encodeURIComponent(message)}`;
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
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const requestedNext = searchParams.get("next") ?? "/app";
  // Only a path on this host may be a target; anything else falls back to /app.
  const next = requestedNext.startsWith("/") && !requestedNext.startsWith("//") ? requestedNext : "/app";

  const oauthError = searchParams.get("error");
  const errorDescription = searchParams.get("error_description");
  if (oauthError || errorDescription) {
    return redirectTo(appPathWithError(errorDescription ?? oauthError!));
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
      if (!error) return redirectTo(next);
      // Expired, already used, or no code verifier for this browser: say so
      // instead of redirecting to an app that simply looks signed out.
      return redirectTo(appPathWithError(error.message));
    }
    return redirectTo(appPathWithError("Supabase is not configured for this deployment."));
  }

  // No code and no error: nothing to exchange. Return to the app, which handles
  // the "not signed in" state gracefully.
  return redirectTo(next);
}

