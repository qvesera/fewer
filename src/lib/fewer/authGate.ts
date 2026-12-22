/**
 * Auth gate for gallery deep links. Dependency-free on purpose: imported
 * statically by FewerApp, so it must not pull `share.ts` (and its lz-string
 * dependency) into the app's startup bundle.
 */

/**
 * sessionStorage key for a hash that must be held until sign-in succeeds.
 * sessionStorage (not a ref) because GitHub/Google sign-in is a full-page
 * OAuth redirect: an in-memory ref would lose the intent across the round trip.
 */
export const PENDING_AUTH_HASH_KEY = "fewer-pending-auth-hash";

/**
 * What to do with a deep-link hash, given the auth session's state.
 *
 * - `apply`: load it now.
 * - `hold`: a gallery link (`?auth=open`) arrived for a visitor we know is
 *             signed out: park the hash until sign-in succeeds.
 * - `wait`: the session has not resolved yet, so neither answer is right.
 *
 * `wait` is why this is a tri-state (T-274). `useAuth()` starts at
 * `{ user: null, loading: true }`, so treating a null user as "signed out"
 * opened the sign-in dialog for visitors who were already signed in, and for a
 * visitor who really was signed out, the hash was parked and the handler never
 * ran again once loading cleared, so the link was silently dropped. The caller
 * leaves the hash unclaimed on `wait` and re-asks when `loading` flips.
 *
 * The query string is read rather than the user alone: the gallery only adds
 * `?auth=open` when it believed the visitor was signed out, and that belief is
 * a snapshot from render time.
 */
export type HashAuthDecision = "apply" | "hold" | "wait";

export function decideHashForAuth(
  search: string,
  hash: string,
  hasUser: boolean,
  authLoading: boolean,
): HashAuthDecision {
  if (!hash) return "apply";
  if (hasUser) return "apply";
  if (authLoading) return "wait";
  // A membership invite (`gm:<token>`) is claimed by the signed-in address it
  // was sent to, so a signed-out visitor gets the auth dialog first and the
  // hash is replayed once sign-in succeeds, like a gallery deep link.
  if (hash.startsWith("gm:")) return "hold";
  return new URLSearchParams(search).get("auth") === "open" ? "hold" : "apply";
}

