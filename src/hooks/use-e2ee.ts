"use client";

import { useEffect, useSyncExternalStore } from "react";
import { e2eeState, refreshE2ee, subscribeE2ee } from "@/lib/fewer/e2eeKeys";

/**
 * Subscribe to the client E2EE session (status + whether this device holds the
 * key). The first subscriber kicks off the server round trip, so any component
 * can call this without an init step.
 */
export function useE2ee() {
  const state = useSyncExternalStore(subscribeE2ee, e2eeState, e2eeState);
  useEffect(() => {
    if (state.status === "unknown") void refreshE2ee();
  }, [state.status]);
  return state;
}