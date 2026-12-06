"use client";

"use client";

import { useEffect, useRef } from "react";
import { useAuth } from "./use-auth";
import { clearPendingPasskey, readPendingPasskey, writePendingPasskey } from "@/lib/fewer/pendingPasskey";

/**
 * Spends a passkey-onboarding intent parked at signup (email confirmation)
 * once the account is signed in — mirroring usePendingReferral for referral
 * codes.
 *
 * The intent is not cleared here: the onboarding dialog clears it on success
 * or dismissal, and keeps it when the ceremony fails so the offer reappears
 * on the next load.
 */
export function usePendingPasskey({ setOpen }: { setOpen: (open: boolean) => void }) {
  const { user } = useAuth();
  const seen = useRef(false);

  useEffect(() => {
    if (!user || seen.current) return;
    seen.current = true;
    if (!readPendingPasskey()) return;
    setOpen(true);
  }, [user, setOpen]);
}