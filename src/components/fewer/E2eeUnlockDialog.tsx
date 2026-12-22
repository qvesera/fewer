"use client";

import { useEffect, useState } from "react";
import { Fingerprint, KeyRound, Loader2, Unlock } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { useE2ee } from "@/hooks/use-e2ee";
import { adoptAdk, unlockE2ee, unlockWithRecoveryCode } from "@/lib/fewer/e2eeKeys";
import {
  passkeyFailureMessage,
  passkeysAvailable,
  unlockWithPasskey,
  type EnrolledPasskey,
} from "@/lib/fewer/e2eePasskey";

/**
 * Decrypt saved graphs straight from Your Directories: one Unlock button opens
 * this dialog, which carries the same passphrase / passkey / recovery-code
 * paths as Settings → Account without leaving the sidebar. A successful unlock
 * flips the shared E2EE state, and SavedGraphsPanel's status effect reloads
 * and decrypts the rows.
 */
export function E2eeUnlockDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { toast } = useToast();
  const { userId } = useE2ee();
  const [passphrase, setPassphrase] = useState("");
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState("");
  const [passkeys, setPasskeys] = useState<EnrolledPasskey[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  // Passkeys are optional: a failed list simply hides the button.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    fetch("/api/e2ee/passkeys")
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { passkeys?: EnrolledPasskey[] } | null) => {
        if (!cancelled) setPasskeys(Array.isArray(json?.passkeys) ? json!.passkeys : []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open]);

  const reset = () => {
    setPassphrase("");
    setRecoveryCode("");
    setRecoveryMode(false);
    setBusy(null);
  };
  const close = () => {
    reset();
    onOpenChange(false);
  };

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    try {
      await fn();
    } catch (err) {
      toast({
        title: "Encryption error",
        description: err instanceof Error ? err.message : "Something went wrong.",
        variant: "destructive",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleUnlock = () =>
    run("unlock", async () => {
      const ok = await unlockE2ee(passphrase);
      if (!ok) {
        toast({
          title: "Wrong passphrase",
          description: "Your passphrase did not unlock the key.",
          variant: "destructive",
        });
        return;
      }
      toast({ title: "Unlocked", description: "Saved graphs are readable on this device." });
      close();
    });

  const handleRecovery = () =>
    run("recovery", async () => {
      const ok = await unlockWithRecoveryCode(recoveryCode);
      if (!ok) {
        toast({
          title: "Recovery code rejected",
          description: "Check the code: it did not match this account.",
          variant: "destructive",
        });
        return;
      }
      toast({ title: "Unlocked with recovery code" });
      close();
    });

  const handlePasskey = () =>
    run("passkey", async () => {
      if (!userId) return;
      const outcome = await unlockWithPasskey(passkeys, userId);
      if (!outcome.ok) {
        toast({
          title: outcome.reason === "cancelled" ? "Passkey prompt cancelled" : "Passkey did not unlock",
          description: outcome.message,
          variant: outcome.reason === "cancelled" ? undefined : "destructive",
        });
        return;
      }
      if (!(await adoptAdk(outcome.adk, userId))) {
        toast({
          title: "Passkey does not match this key",
          description: passkeyFailureMessage("key-mismatch"),
          variant: "destructive",
        });
        return;
      }
      toast({ title: "Unlocked with passkey" });
      close();
    });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent
        dialogTitle="Unlock saved graphs"
        dialogIcon={<Unlock className="h-3.5 w-3.5" />}
        className="sm:max-w-sm"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Unlock className="h-4 w-4 text-primary" />
            Unlock saved graphs
          </DialogTitle>
          <DialogDescription>
            Enter your passphrase to decrypt your saved graphs on this device.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2.5">
          {recoveryMode ? (
            <div className="space-y-1.5">
              <Label htmlFor="dir-recovery-code" className="text-xs font-medium">
                Recovery code
              </Label>
              <Input
                id="dir-recovery-code"
                className="font-mono text-xs"
                placeholder="XXXX-XXXX-…"
                value={recoveryCode}
                onChange={(e) => setRecoveryCode(e.target.value)}
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === "Enter") void handleRecovery();
                }}
              />
            </div>
          ) : (
            <div className="space-y-1.5">
              <Label htmlFor="dir-e2ee-passphrase" className="text-xs font-medium">
                Passphrase
              </Label>
              <Input
                id="dir-e2ee-passphrase"
                type="password"
                autoComplete="current-password"
                placeholder="Passphrase"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === "Enter") void handleUnlock();
                }}
              />
            </div>
          )}

          {passkeys.length > 0 && passkeysAvailable() && (
            <Button
              variant="outline"
              size="sm"
              className="h-8 w-full gap-1.5 text-xs"
              disabled={busy !== null}
              onClick={() => void handlePasskey()}
            >
              {busy === "passkey" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Fingerprint className="h-3.5 w-3.5" />
              )}
              Use a passkey
            </Button>
          )}

          <button
            type="button"
            className="text-2xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            onClick={() => setRecoveryMode((v) => !v)}
          >
            {recoveryMode ? "Use your passphrase" : "Use a recovery code"}
          </button>

          <p className="text-2xs text-muted-foreground/70">
            Unlocking remembers the key on this device, so a refresh stays unlocked. Use Forget
            this device in Settings → Account to remove it.
          </p>
        </div>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={close} className="cursor-pointer">
            Cancel
          </Button>
          {recoveryMode ? (
            <Button
              size="sm"
              className="gap-1.5 cursor-pointer"
              disabled={busy !== null || !recoveryCode}
              onClick={() => void handleRecovery()}
            >
              {busy === "recovery" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <KeyRound className="h-3.5 w-3.5" />
              )}
              Unlock with code
            </Button>
          ) : (
            <Button
              size="sm"
              className="gap-1.5 cursor-pointer"
              disabled={busy !== null || !passphrase}
              onClick={() => void handleUnlock()}
            >
              {busy === "unlock" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Unlock className="h-3.5 w-3.5" />
              )}
              Unlock
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
