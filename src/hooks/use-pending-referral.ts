"use client";

import { useEffect, useRef } from "react";
import { useAuth } from "./use-auth";
import { invalidateProfileCache } from "./use-profile";
import { useToast } from "./use-toast";
import {
  REFERRAL_REFEREE_MONTHS,
  clearPendingReferral,
  readPendingReferral,
} from "@/lib/fewer/referral";

/**
 * Redeems a referral code parked during signup (T-280).
 *
 * The code cannot be redeemed at the moment it is typed: a signup that ends in
 * "confirm your email" and any OAuth trip have no session yet, and the server
 * needs the referee's user id. So AuthDialog stores it (writePendingReferral)
 * and this hook spends it once, on the first signed-in render.
 *
 * One attempt per session: a rejected code is cleared rather than retried on
 * every mount, and a network failure keeps it for the next load.
 */
export function usePendingReferral() {
  const { user } = useAuth();
  const { toast } = useToast();
  const running = useRef(false);

  useEffect(() => {
    if (!user || running.current) return;
    const code = readPendingReferral();
    if (!code) return;

    running.current = true;
    void (async () => {
      try {
        const res = await fetch("/api/referral/redeem", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code }),
        });
        const json = (await res.json().catch(() => null)) as
          | { error?: string; months?: number }
          | null;

        clearPendingReferral();
        if (res.ok) {
          invalidateProfileCache();
          const months = json?.months ?? REFERRAL_REFEREE_MONTHS;
          toast({
            title: "Referral applied",
            description: `Pro is on for ${months} month${months === 1 ? "" : "s"}. Enjoy.`,
          });
        } else if (res.status !== 409) {
          // 409 = this account already used a code earlier; nothing to report.
          toast({
            title: "Referral code not applied",
            description: json?.error ?? "That code could not be redeemed.",
            variant: "destructive",
          });
        }
      } catch {
        // Offline or a 5xx: keep the code for the next load.
      } finally {
        running.current = false;
      }
    })();
  }, [user, toast]);
}
