"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useAuth } from "@/hooks/use-auth";
import { e2eeState, refreshE2ee, resetE2ee, subscribeE2ee } from "@/lib/fewer/e2eeKeys";

/**
 * Subscribe to the client E2EE session, bound to the signed-in account.
 *
 * The key state is cached at module level, so it has to be dropped whenever the
 * account changes. Without that, the previous session's answer is applied to
 * the new one — a stale `disabled` let a signed-in save write plaintext over
 * ciphertext, and a stale `unlocked` handed one account's key to another. It is
 * also why sign-in and lock appeared to need a page refresh: nothing re-read
 * the state, so nothing downstream changed.
 */
export function useE2ee() {
  const state = useSyncExternalStore(subscribeE2ee, e2eeState, e2eeState);
  const { user, loading } = useAuth();
  const userId = user?.id ?? null;

  useEffect(() => {
    if (loading) return;
    resetE2ee();
    if (userId) void refreshE2ee();
  }, [userId, loading]);

  return state;
}