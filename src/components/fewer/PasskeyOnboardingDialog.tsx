"use client";

import { useCallback, useRef, useState } from "react";
import { Fingerprint, Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useE2ee } from "@/hooks/use-e2ee";
import { getBrowserSupabase } from "@/lib/supabase";
import { currentAdk } from "@/lib/fewer/e2eeKeys";
import { prfEvalSalt } from "@/lib/fewer/e2eePasskey";
import { passkeyEvalSalt, sealAdkWithSecret } from "@/lib/fewer/e2ee";
import { passkeyAuthOf, registerLoginPasskey } from "@/lib/fewer/passkeyLogin";
import { clearPendingPasskey } from "@/lib/fewer/pendingPasskey";

interface PasskeyOnboardingDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * One-time offer after signup: add a passkey that signs you in with one tap.
 *
 * Supabase's passkey API needs a live session, so the intent is parked during
 * signup (AuthDialog) and this dialog appears on the first signed-in load
 * (FewerApp / usePendingPasskey). "Not now" dismisses it for good on this
 * device: Settings → Account → Passkeys is always available later.
 */
export function PasskeyOnboardingDialog({ open, onOpenChange }: PasskeyOnboardingDialogProps) {
  const { toast } = useToast();
  const { userId } = useE2ee();
  const [busy, setBusy] = useState(false);
  // True only when "Add passkey" completed: closing after that must not
  // clear the intent twice (it was already cleared on success).
  const committed = useRef(false);

  const handleAdd = useCallback(async () => {
    const client = passkeyAuthOf(getBrowserSupabase());
    if (!client) {
      toast({
        title: "Passkeys are unavailable",
        description: "This build's auth client has no passkey API. Use your password for now.",
        variant: "destructive",
      });
      onOpenChange(false);
      return;
    }
    setBusy(true);
    try {
      const outcome = await registerLoginPasskey(client, await prfEvalSalt());
      if (!outcome.ok) {
        toast({
          title: outcome.reason === "cancelled" ? "Passkey prompt cancelled" : "Passkey not added",
          description: outcome.message,
          variant: outcome.reason === "cancelled" ? undefined : "destructive",
        });
        return;
      }

      // Sealing is opportunistic: if the account key happens to be unlocked,
      // the same credential also unlocks; otherwise it signs in only.
      const adk = currentAdk();
      if (outcome.prfSecret && adk && userId) {
        const wrapped = await sealAdkWithSecret(
          adk,
          outcome.prfSecret,
          await passkeyEvalSalt(outcome.credentialId),
          userId,
        );
        await fetch("/api/e2ee/passkeys", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ credential_id: outcome.credentialId, wrapped_adk: wrapped }),
        });
        toast({
          title: "Passkey added",
          description: "It signs you in and unlocks your graphs, one tap, both jobs.",
        });
      } else if (outcome.prfSecret) {
        toast({
          title: "Passkey added",
          description:
            "It signs you in. Unlock your encryption with the passphrase, then add a passkey again to skip that step too.",
        });
      } else {
        toast({
          title: "Passkey added for sign-in",
          description: outcome.prfDismissed
            ? "The prompt to derive an encryption key was dismissed, so it signs you in only. Add it again and confirm that prompt to enable tap-to-unlock."
            : "This authenticator returns no encryption key, so it signs you in only. Unlocking keeps asking for the passphrase.",
        });
      }

      committed.current = true;
      clearPendingPasskey();
      onOpenChange(false);
    } catch (err) {
      toast({
        title: "Passkey not added",
        description: err instanceof Error ? err.message : "Something went wrong.",
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  }, [userId]);

  // Anything short of a successful add keeps the intent parked so the offer
  // can reappear on the next load; "Not now" dismisses it for good.
  const handleClose = () => {
    if (!committed.current) clearPendingPasskey();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent dialogTitle="Passkey">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Fingerprint className="h-4 w-4 text-primary" />
            Sign in faster with a passkey
          </DialogTitle>
          <DialogDescription>
            One tap with Touch ID, Windows Hello, a security key or your
            password manager: no password needed next time. It does not turn
            on encryption by itself.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3 pt-2">
          <Button
            type="button"
            className="w-full gap-1.5 cursor-pointer"
            disabled={busy}
            onClick={handleAdd}
          >
            {busy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Fingerprint className="h-3.5 w-3.5" />
            )}
            Add passkey
          </Button>
          <Button
            type="button"
            variant="outline"
            className="w-full gap-1.5 cursor-pointer"
            onClick={handleClose}
          >
            Not now
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}