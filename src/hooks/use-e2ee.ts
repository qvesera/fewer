"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { useAuth } from "@/hooks/use-auth";
import { e2eeState, refreshE2ee, resetE2ee, subscribeE2ee } from "@/lib/fewer/e2eeKeys";

/**
 * Subscribe to the client E2EE session (status + whether this device holds the
 * key). The first subscriber kicks off the server round trip, so any component
 * can call this without an init step.
 *
 * The account id is part of this hook's identity: when it changes (sign-out,
 * switch user) the whole state is dropped before anything re-reads it, so one
 * account's key — or a stale "locked" flag — can never be shown to another.
 */
export function useE2ee() {
  const state = useSyncExternalStore(subscribeE2ee, e2eeState, e2eeState);
  const { user, loading } = useAuth();
  const userId = user?.id ?? null;
  // undefined until the first settled observation: a mount must not clear a
  // state that a previous mount already loaded.
  const seen = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    if (loading) return;
    if (seen.current === undefined) {
      seen.current = userId;
      return;
    }
    if (seen.current === userId) return;
    seen.current = userId;
    resetE2ee();
  }, [userId, loading]);

  useEffect(() => {
    // Signed out: there is no account to ask about, and /api/e2ee/keys would
    // only answer 401.
    if (loading || !userId) return;
    if (state.status === "unknown") void refreshE2ee();
  }, [state.status, userId, loading]);

  return state;
}