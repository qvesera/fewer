/**
 * Where Supabase's redirect actually landed (T-321).
 *
 * Only `/auth/callback` exchanges the PKCE `code` for a session. Supabase sends
 * the code to whatever its project config accepts as a redirect — and when the
 * requested `/auth/callback` is not in the project's Redirect URLs it silently
 * falls back to the Site URL, so a real sign-up came back to
 * `fewer.directory/app?code=…` and stayed signed out.
 *
 * So any page can receive the code, and any page must forward it to the route
 * that can use it. These helpers are pure and dependency-free: the app page is
 * a server component and this must not drag the Supabase client in with it.
 */

/** The one route that exchanges a code for a session. */
export const AUTH_CALLBACK_PATH = "/auth/callback";

/**
 * Query param the callback route uses to hand a failure back to the app, so the
 * user sees why they are signed out instead of a silent no-op.
 */
export const AUTH_ERROR_PARAM = "authError";

/** Search params as Next hands them to a server component. */
export type AuthRedirectParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

/**
 * The `/auth/callback?…` path a non-callback page should forward to, or null
 * when the params carry nothing auth-related. Both the success code and the
 * OAuth error are forwarded: the callback route owns every outcome of the hop.
 */
export function authCallbackForward(params: AuthRedirectParams): string | null {
  const code = first(params.code);
  const error = first(params.error);
  if (!code && !error) return null;

  const forward = new URLSearchParams();
  if (code) forward.set("code", code);
  if (error) forward.set("error", error);
  const description = first(params.error_description);
  if (description) forward.set("error_description", description);
  return `${AUTH_CALLBACK_PATH}?${forward.toString()}`;
}

/** The failure detail the callback route parked on the URL, if any. */
export function authErrorMessage(params: AuthRedirectParams): string | null {
  const message = first(params[AUTH_ERROR_PARAM]);
  return message && message.trim() ? message : null;
}
