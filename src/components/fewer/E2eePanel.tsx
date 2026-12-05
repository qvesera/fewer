"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Copy,
  Download,
  Fingerprint,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
  Trash2,
  Unlock,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { useE2ee } from "@/hooks/use-e2ee";
import {
  MIN_PASSPHRASE,
  adoptAdk,
  currentAdk,
  disableE2ee,
  downloadRecoveryCode,
  enableE2ee,
  forgetDevice,
  lockE2ee,
  passphraseProblem,
  rememberOnDevice,
  rewrapAllGraphs,
  unlockE2ee,
  unlockWithRecoveryCode,
} from "@/lib/fewer/e2eeKeys";
import {
  PRF_AUTHENTICATOR_HINT,
  passkeyFailureMessage,
  passkeysAvailable,
  prfEvalSalt,
  unlockWithPasskey,
  type EnrolledPasskey,
} from "@/lib/fewer/e2eePasskey";
import { listPasskeys, passkeyAuthOf, registerLoginPasskey } from "@/lib/fewer/passkeyLogin";
import { passkeyEvalSalt, sealAdkWithSecret } from "@/lib/fewer/e2ee";
import { getBrowserSupabase } from "@/lib/supabase";

const CARD = "rounded-2xl border border-border/50 bg-card/40 p-3.5 space-y-2.5";
const ICON_TILE =
  "flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 border border-primary/20 text-primary";

/**
 * Settings → Account: turn end-to-end encryption on, unlock it, remember it on
 * this device, enroll passkeys, and re-wrap existing graphs. The key itself
 * never leaves the browser; the server holds only sealed blobs.
 */
export function E2eePanel() {
  const { status, remembered, userId } = useE2ee();
  const { toast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [passphrase, setPassphrase] = useState("");
  const [confirm, setConfirm] = useState("");
  const [unlockPassphrase, setUnlockPassphrase] = useState("");
  const [recoveryInput, setRecoveryInput] = useState("");
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);
  const [passkeys, setPasskeys] = useState<EnrolledPasskey[]>([]);
  const [signInPasskeys, setSignInPasskeys] = useState(0);
  const [showSetup, setShowSetup] = useState(false);

  const loadPasskeys = useCallback(async () => {
    try {
      const res = await fetch("/api/e2ee/passkeys");
      if (!res.ok) return;
      const json = (await res.json()) as { passkeys?: EnrolledPasskey[] };
      setPasskeys(Array.isArray(json.passkeys) ? json.passkeys : []);
    } catch {
      /* passkeys are optional — a failed list just hides the section */
    }
  }, []);

  // How many passkeys can sign in, versus how many can unlock (the blob list).
  // Counts only: Supabase's list carries no credential id to match rows on.
  useEffect(() => {
    const auth = passkeyAuthOf(getBrowserSupabase());
    if (!auth) return;
    void listPasskeys(auth).then((list) => setSignInPasskeys(list.length));
  }, []);

  useEffect(() => {
    if (status === "unlocked" || status === "locked") void loadPasskeys();
  }, [status, loadPasskeys]);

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

  const handleEnable = () =>
    run("enable", async () => {
      const problem = passphraseProblem(passphrase, confirm);
      if (problem) {
        toast({ title: "Pick a stronger passphrase", description: problem, variant: "destructive" });
        return;
      }
      const code = await enableE2ee(passphrase);
      setPassphrase("");
      setConfirm("");
      setShowSetup(false);
      setRecoveryCode(code);
      toast({
        title: "Encryption is on",
        description: "Saved graphs are now encrypted in your browser. Keep the recovery code safe.",
      });
    });

  const handleUnlock = () =>
    run("unlock", async () => {
      const ok = await unlockE2ee(unlockPassphrase);
      if (!ok) {
        toast({
          title: "Wrong passphrase",
          description: "Your passphrase did not unlock the key.",
          variant: "destructive",
        });
        return;
      }
      setUnlockPassphrase("");
      toast({ title: "Unlocked", description: "Saved graphs are readable on this device." });
    });

  const handleRecoveryUnlock = () =>
    run("recovery", async () => {
      const ok = await unlockWithRecoveryCode(recoveryInput);
      if (!ok) {
        toast({
          title: "Recovery code rejected",
          description: "Check the code — it did not match this account.",
          variant: "destructive",
        });
        return;
      }
      setRecoveryInput("");
      setRecoveryMode(false);
      toast({ title: "Unlocked with recovery code" });
    });

  const handlePasskeyUnlock = () =>
    run("passkey-unlock", async () => {
      if (!userId) return;
      const outcome = await unlockWithPasskey(passkeys, userId);
      if (!outcome.ok) {
        // A dismissed prompt is not an error; the rest needs explaining.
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
    });

  const handleAddPasskey = () =>
    run("passkey-add", async () => {
      const adk = currentAdk();
      if (!adk || !userId) return;

      // One credential, two jobs (T-303): Supabase registers the public key so
      // the passkey signs in, and the PRF secret from the same ceremony seals
      // the account key so the same passkey unlocks. Never split into two.
      const auth = passkeyAuthOf(getBrowserSupabase());
      if (!auth) {
        toast({
          title: "Passkeys are unavailable",
          description:
            "This build's auth client has no passkey API, so a passkey could not sign you in. The passphrase still works.",
          variant: "destructive",
        });
        return;
      }
      const outcome = await registerLoginPasskey(auth, await prfEvalSalt());

      if (!outcome.ok) {
        // A manager without PRF stores the passkey anyway; say what happened,
        // what works instead, and that the stray credential was signalled.
        const title =
          outcome.reason === "cancelled"
            ? "Passkey prompt cancelled"
            : outcome.reason === "no-prf"
              ? "This authenticator can't derive a key"
              : outcome.reason === "already-registered"
                ? "Passkey already added"
                : "Passkey not added";
        toast({
          title,
          description: outcome.message,
          variant: outcome.reason === "cancelled" ? undefined : "destructive",
        });
        return;
      }

      if (!outcome.prfSecret) {
        // Registered for sign-in, but no key came back. Say which of the three
        // very different things happened — the advice differs for each.
        await loadPasskeys();
        const description = outcome.prfDismissed
          ? "The passkey was added and will sign you in. The prompt to derive an encryption key was dismissed, so unlocking still asks for your passphrase — add the passkey again and confirm that prompt to enable tap-to-unlock."
          : outcome.prfSupported === false
            ? `The passkey was added and will sign you in. This authenticator says it cannot derive an encryption key (no PRF support), so unlocking still asks for your passphrase. ${PRF_AUTHENTICATOR_HINT}`
            : outcome.prfSupported === true
              ? "The passkey was added and will sign you in, but it returned no encryption key even though it claims PRF support — a gap in this browser rather than in the passkey. Try enrolling the same manager in Firefox, then unlocking will not ask for the passphrase."
              : `The passkey was added and will sign you in, but it returned no encryption key, so unlocking still asks for your passphrase. ${PRF_AUTHENTICATOR_HINT}`;
        toast({ title: "Passkey added for sign-in", description });
        return;
      }

      const wrapped = await sealAdkWithSecret(
        adk,
        outcome.prfSecret,
        await passkeyEvalSalt(outcome.credentialId),
        userId,
      );
      const res = await fetch("/api/e2ee/passkeys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ credential_id: outcome.credentialId, wrapped_adk: wrapped }),
      });
      if (!res.ok) throw new Error("Could not save the passkey");
      await loadPasskeys();
      toast({
        title: "Passkey added",
        description: "It signs you in and unlocks your graphs — one tap, both jobs.",
      });
    });

  const handleRemovePasskey = (credentialId: string) =>
    run("passkey-remove", async () => {
      await fetch(`/api/e2ee/passkeys?credential_id=${encodeURIComponent(credentialId)}`, {
        method: "DELETE",
      });
      setPasskeys((prev) => prev.filter((p) => p.credential_id !== credentialId));
    });

  const handleRemember = (on: boolean) =>
    run("remember", async () => {
      if (on) {
        const ok = await rememberOnDevice();
        if (!ok) {
          toast({
            title: "Could not remember",
            description: "This browser blocks storage in private mode.",
            variant: "destructive",
          });
        }
        return;
      }
      await forgetDevice();
    });

  const handleSealAll = () =>
    run("seal", async () => {
      const { ok, failed } = await rewrapAllGraphs("seal");
      toast({
        title: "Encrypted existing graphs",
        description:
          failed > 0
            ? `${ok} encrypted, ${failed} skipped.`
            : `${ok} graph${ok === 1 ? "" : "s"} encrypted.`,
      });
    });

  const handleDisable = () =>
    run("disable", async () => {
      const { failed } = await rewrapAllGraphs("open");
      if (failed > 0) {
        toast({
          title: "Left encryption on",
          description: `${failed} graph${failed === 1 ? "" : "s"} could not be decrypted, so nothing was turned off.`,
          variant: "destructive",
        });
        return;
      }
      await disableE2ee();
      toast({ title: "Encryption off", description: "Graphs are stored as plaintext again." });
    });

  return (
    <div className={CARD} data-testid="e2ee-panel">
      <div className="flex items-center gap-3">
        <div className={ICON_TILE}>
          <ShieldCheck className="h-4 w-4" />
        </div>
        <div className="flex flex-col">
          <span className="text-xs font-medium text-foreground">End-to-end encryption</span>
          <span className="text-xs text-muted-foreground/70">{statusLabel(status, remembered)}</span>
        </div>
      </div>

      {status === "disabled" && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground/80">
            Encrypt saved graphs in your browser so nobody else — including this server — can read
            them. Your passphrase cannot be reset.
          </p>
          {!showSetup ? (
            <Button size="sm" className="h-8 gap-1.5 text-xs" onClick={() => setShowSetup(true)}>
              <Lock className="h-3.5 w-3.5" />
              Turn on encryption
            </Button>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="e2ee-passphrase" className="text-xs">
                Passphrase ({MIN_PASSPHRASE}+ characters)
              </Label>
              <Input
                id="e2ee-passphrase"
                type="password"
                autoComplete="new-password"
                className="h-8 text-xs"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
              />
              <Input
                aria-label="Confirm passphrase"
                type="password"
                autoComplete="new-password"
                className="h-8 text-xs"
                placeholder="Confirm passphrase"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
              <Button
                size="sm"
                className="h-8 gap-1.5 text-xs"
                disabled={busy !== null}
                onClick={handleEnable}
              >
                {busy === "enable" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Lock className="h-3.5 w-3.5" />
                )}
                Enable encryption
              </Button>
            </div>
          )}
        </div>
      )}

      {status === "locked" && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground/80">
            This account is encrypted and locked on this device. Unlock to read saved graphs.
          </p>
          <div className="flex gap-2">
            <Input
              aria-label="Passphrase"
              type="password"
              autoComplete="current-password"
              className="h-8 text-xs"
              placeholder="Passphrase"
              value={unlockPassphrase}
              onChange={(e) => setUnlockPassphrase(e.target.value)}
            />
            <Button
              size="sm"
              className="h-8 gap-1.5 text-xs shrink-0"
              disabled={busy !== null || !unlockPassphrase}
              onClick={handleUnlock}
            >
              {busy === "unlock" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Unlock className="h-3.5 w-3.5" />
              )}
              Unlock
            </Button>
          </div>
          {passkeys.length > 0 && passkeysAvailable() && (
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              disabled={busy !== null}
              onClick={handlePasskeyUnlock}
            >
              {busy === "passkey-unlock" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Fingerprint className="h-3.5 w-3.5" />
              )}
              Use a passkey
            </Button>
          )}
          {/* Why there is no "Use a passkey" button: a passkey that signs in but
              cannot derive a key leaves no sealed blob, and the old panel just
              hid the option without a word. */}
          {passkeys.length === 0 && (
            <p className="text-xs text-muted-foreground/70">
              {signInPasskeys > 0
                ? `${signInPasskeys === 1 ? "1 passkey" : `${signInPasskeys} passkeys`} can sign you in, but none can unlock this account: this authenticator does not return an encryption key (no WebAuthn PRF support). Unlock with your passphrase once, then add a passkey from an authenticator that does — Apple Passwords, Google Password Manager, Windows Hello or an hmac-secret security key.`
                : "No passkey can unlock this account yet. Unlock with your passphrase once, then add a passkey to skip this step next time."}
            </p>
          )}
          {recoveryMode ? (
            <div className="flex gap-2">
              <Input
                aria-label="Recovery code"
                className="h-8 font-mono text-xs"
                placeholder="XXXX-XXXX-…"
                value={recoveryInput}
                onChange={(e) => setRecoveryInput(e.target.value)}
              />
              <Button
                size="sm"
                className="h-8 text-xs shrink-0"
                disabled={busy !== null}
                onClick={handleRecoveryUnlock}
              >
                {busy === "recovery" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <KeyRound className="h-3.5 w-3.5" />
                )}
                Use code
              </Button>
            </div>
          ) : (
            <button
              type="button"
              className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
              onClick={() => setRecoveryMode(true)}
            >
              Use a recovery code
            </button>
          )}
        </div>
      )}

      {status === "unlocked" && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="e2ee-remember" className="text-xs text-muted-foreground/80">
              Remember on this device
            </Label>
            <Switch
              id="e2ee-remember"
              checked={remembered}
              disabled={busy !== null}
              onCheckedChange={handleRemember}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => lockE2ee()}>
              <Lock className="h-3.5 w-3.5" />
              Lock now
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              disabled={busy !== null}
              onClick={handleSealAll}
            >
              {busy === "seal" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5" />
              )}
              Encrypt existing graphs
            </Button>
            {passkeysAvailable() && (
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 text-xs"
                disabled={busy !== null}
                onClick={handleAddPasskey}
              >
                {busy === "passkey-add" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Fingerprint className="h-3.5 w-3.5" />
                )}
                Add passkey
              </Button>
            )}
          </div>
          {passkeys.length > 0 && (
            <ul className="space-y-1">
              {passkeys.map((p) => (
                <li
                  key={p.credential_id}
                  className="flex items-center justify-between gap-2 text-xs text-muted-foreground/80"
                >
                  <span className="font-mono">{p.credential_id.slice(0, 12)}…</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 px-1.5 text-xs text-muted-foreground hover:text-destructive"
                    aria-label="Remove passkey"
                    disabled={busy !== null}
                    onClick={() => handleRemovePasskey(p.credential_id)}
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            className="text-xs text-muted-foreground underline-offset-2 hover:text-destructive hover:underline"
            onClick={handleDisable}
          >
            Turn off encryption (decrypts every saved graph)
          </button>
        </div>
      )}

      {recoveryCode && (
        <div className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/5 p-2.5">
          <p className="text-xs text-foreground/90">
            Save this recovery code. It is the only way back in if you forget the passphrase.
          </p>
          <code className="block select-all break-all font-mono text-[11px] text-foreground">
            {recoveryCode}
          </code>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-7 gap-1.5 text-xs"
              onClick={() => void navigator.clipboard?.writeText(recoveryCode)}
            >
              <Copy className="h-3 w-3" />
              Copy
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-7 gap-1.5 text-xs"
              onClick={() => downloadRecoveryCode(recoveryCode)}
            >
              <Download className="h-3 w-3" />
              Download
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 gap-1.5 text-xs"
              onClick={() => setRecoveryCode(null)}
            >
              I saved it
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function statusLabel(status: string, remembered: boolean): string {
  if (status === "unlocked") return remembered ? "Unlocked · remembered on this device" : "Unlocked";
  if (status === "locked") return "Locked";
  if (status === "disabled") return "Off";
  return "Checking…";
}
