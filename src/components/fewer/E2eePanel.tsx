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
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { useE2ee } from "@/hooks/use-e2ee";
import {
  MIN_PASSPHRASE,
  adoptAdk,
  decryptAllVersions,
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
  unlockWithPasskey,
  type EnrolledPasskey,
} from "@/lib/fewer/e2eePasskey";
import { listPasskeys, passkeyAuthOf } from "@/lib/fewer/passkeyLogin";
import { getBrowserSupabase } from "@/lib/supabase";

const CARD = "rounded-2xl border border-border/50 bg-card/40 p-3.5 space-y-2.5";
const ICON_TILE =
  "flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 border border-primary/20 text-primary";

/**
 * The two facts a user must not learn the hard way, as one-line claims with only
 * the load-bearing phrase in bold and the explanation a click away. Shown when
 * encryption is on, where it is reassurance next to the state's real job.
 */
const LIMIT_SEALED_CLAIM = "Sealed on your device";
const LIMIT_SEALED_REST =
  ": the server can't read your graphs. Names, IDs and timestamps stay visible.";
const LIMIT_RESET_CLAIM = "No reset";
const LIMIT_RESET_REST =
  ": lose the passphrase and every device, and the synced graphs are gone.";

/** The same facts in full, kept for the decision moment and the disclosure. */
const WARNING_SEALED =
  "Your saved graphs are encrypted on this device before they are uploaded, so the server can't read them. Only technical details like IDs and timestamps stay unencrypted.";
const WARNING_SEALED_WHEN_ON =
  "Once you turn this on, your saved graphs are encrypted on this device before they are uploaded, so the server can't read them. Only technical details like IDs and timestamps stay unencrypted.";
const WARNING_PASSPHRASE =
  "You enter this passphrase once on each new device. Save it in your password manager: if you lose it and all your devices, your synced graphs can't be recovered.";

/**
 * Full-strength form, for `disabled` only: that is the one screen where these
 * facts can still change the decision, so they are loud and in the future tense.
 */
function WarningBlock() {
  return (
    <div
      className="space-y-1.5 rounded-lg border border-primary/25 bg-primary/5 p-2.5"
      data-testid="e2ee-warning"
    >
      <p className="text-xs font-bold text-foreground">{WARNING_SEALED_WHEN_ON}</p>
      <p className="text-xs font-bold text-foreground">{WARNING_PASSPHRASE}</p>
    </div>
  );
}

/**
 * Once encryption is on the same facts are reassurance, not a warning: two
 * one-line claims (bold claim, normal explanation) and a native `<details>` for
 * the paragraphs, so the unlock action stays the first thing on the card.
 */
function LimitsStrip() {
  return (
    <div className="space-y-1.5" data-testid="e2ee-limits">
      <p className="text-xs text-muted-foreground/80">
        <strong className="font-bold text-foreground">{LIMIT_SEALED_CLAIM}</strong>
        {LIMIT_SEALED_REST}
      </p>
      <p
        id="e2ee-no-reset"
        className="rounded-lg border border-amber-500/40 bg-amber-500/5 px-2.5 py-1.5 text-xs text-foreground/90"
      >
        <strong className="font-bold text-foreground">{LIMIT_RESET_CLAIM}</strong>
        {LIMIT_RESET_REST}
      </p>
      <details className="group">
        <summary className="cursor-pointer text-2xs text-muted-foreground/70 hover:text-foreground">
          What exactly stays readable?
        </summary>
        <div className="mt-1.5 space-y-1.5 text-2xs text-muted-foreground/70">
          <p>{WARNING_SEALED}</p>
          <p>{WARNING_PASSPHRASE}</p>
          <a
            href="/docs/encryption#what-is-protected"
            className="inline-block underline underline-offset-2 hover:text-foreground"
          >
            The full list in the docs
          </a>
        </div>
      </details>
    </div>
  );
}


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
  const [disableOpen, setDisableOpen] = useState(false);
  const [disableSecret, setDisableSecret] = useState("");
  const [disableError, setDisableError] = useState<string | null>(null);
  const [showSetup, setShowSetup] = useState(false);

  const loadPasskeys = useCallback(async () => {
    try {
      const res = await fetch("/api/e2ee/passkeys");
      if (!res.ok) return;
      const json = (await res.json()) as { passkeys?: EnrolledPasskey[] };
      setPasskeys(Array.isArray(json.passkeys) ? json.passkeys : []);
    } catch {
      /* passkeys are optional: a failed list just hides the section */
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
          description: "Check the code: it did not match this account.",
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
      // Turning the switch off is "forget this device", it locks as well.
      await forgetDevice();
      toast({ title: "Forgotten", description: "This device no longer stores the key." });
    });

  /** Locking drops the key from this session only; the remembered copy (if any)
   *  is a separate thing the user has to remove explicitly. */
  const handleLock = () => {
    lockE2ee();
    toast({
      title: "Locked",
      description: remembered
        ? "The key is still remembered on this device, so it unlocks again on your next visit. Use Forget this device to remove it."
        : "Saved graphs stay unreadable until you unlock.",
    });
  };

  const handleForget = () =>
    run("forget", async () => {
      await forgetDevice();
      toast({ title: "Forgotten", description: "This device no longer stores the key." });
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

  const confirmDisable = () =>
    run("disable", async () => {
      // Re-authenticate before an irreversible step: unwrapping the key with the
      // passphrase (or the recovery code) cannot be clicked through by accident,
      // and the ADK has to be in memory anyway to decrypt every graph below.
      const verified =
        (await unlockE2ee(disableSecret)) || (await unlockWithRecoveryCode(disableSecret));
      if (!verified) {
        setDisableError("That is not this account's passphrase or recovery code.");
        return;
      }
      const { failed } = await rewrapAllGraphs("open");
      if (failed > 0) {
        toast({
          title: "Left encryption on",
          description: `${failed} graph${failed === 1 ? "" : "s"} could not be decrypted, so nothing was turned off.`,
          variant: "destructive",
        });
        return;
      }
      // History rows store the save-time envelope verbatim, so they have to be
      // decrypted while the key is still in memory: dropping the key first
      // strands every snapshot written while encryption was on.
      const versions = await decryptAllVersions();
      await disableE2ee();
      setDisableOpen(false);
      setDisableSecret("");
      toast({
        title: "Encryption off",
        description:
          versions.failed > 0
            ? `Graphs are plaintext again. ${versions.failed} older snapshot${versions.failed === 1 ? "" : "s"} could not be decrypted and can no longer be opened.`
            : "Graphs and version history are stored as plaintext again.",
      });
    });

  return (
    <div className={CARD} data-testid="e2ee-panel">
      <div className="flex items-center gap-3">
        <div className={ICON_TILE}>
          <ShieldCheck className="h-4 w-4" />
        </div>
        <div className="flex flex-col">
          <span className="text-xs font-medium text-foreground">End-to-end encryption</span>
          <span className="text-2xs text-muted-foreground/70">{statusLabel(status, remembered)}</span>
        </div>
      </div>

      {status === "disabled" && (
        <div className="space-y-2.5">
          <WarningBlock />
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
        <div className="space-y-2.5">
          {/* The job of this state is to get back in, so it comes first: the
              header already says "Locked", and a second sentence saying it was
              the first thing users had to read past. */}
          <div className="flex gap-2">
            <Input
              aria-label="Passphrase"
              type="password"
              autoComplete="current-password"
              aria-describedby="e2ee-no-reset"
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
          {/* One line instead of the old paragraph: the jargon (WebAuthn PRF,
              hmac-secret, authenticator names) lives in the disclosure below and
              in Account → Passkeys, which sits right above this card. */}
          {passkeys.length === 0 && (
            <p className="text-2xs text-muted-foreground/70">
              {signInPasskeys > 0
                ? "Your passkeys can sign you in but can't unlock yet: see Account → Passkeys above, after one unlock with the passphrase."
                : "Unlock once with the passphrase, then add a passkey in Account → Passkeys to skip this step."}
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
              className="text-2xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
              onClick={() => setRecoveryMode(true)}
            >
              Use a recovery code
            </button>
          )}

          <LimitsStrip />

          {remembered && (
            <p className="text-2xs text-muted-foreground/70">
              This device still remembers the key, so it unlocks again on your next visit.{" "}
              <button
                type="button"
                className="underline underline-offset-2 hover:text-destructive"
                disabled={busy !== null}
                onClick={handleForget}
              >
                Forget this device
              </button>
              .
            </p>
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
          <Separator className="bg-border/40" />
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={handleLock}>
              <Lock className="h-3.5 w-3.5" />
              Lock now
            </Button>
            {remembered && (
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 text-xs text-destructive/90 hover:text-destructive"
                disabled={busy !== null}
                onClick={handleForget}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Forget this device
              </Button>
            )}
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
              <span className="self-center text-2xs text-muted-foreground/70">
                Passkeys are managed in <strong className="font-medium">Account → Passkeys</strong> above.
              </span>
            )}
          </div>
          {passkeys.length > 0 && (
            <ul className="space-y-1">
              {passkeys.map((p) => (
                <li
                  key={p.credential_id}
                  className="flex items-center justify-between gap-2 text-2xs text-muted-foreground/80"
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
          <Separator className="bg-border/40" />
          <AlertDialog
            open={disableOpen}
            onOpenChange={(open) => {
              setDisableOpen(open);
              if (!open) {
                setDisableSecret("");
                setDisableError(null);
              }
            }}
          >
            <AlertDialogTrigger asChild>
              <Button
                variant="destructive"
                size="sm"
                className="h-8 gap-1.5 text-xs"
                disabled={busy !== null}
              >
                <Trash2 className="h-3 w-3" />
                Turn off encryption
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Turn off encryption?</AlertDialogTitle>
                <AlertDialogDescription>
                  Every saved graph and its version history is decrypted and stored as
                  plaintext again, and every passkey that unlocks them is revoked. This
                  cannot be undone: turning it back on starts from a new key and a new
                  passphrase.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <div className="space-y-1.5">
                <Label htmlFor="e2ee-disable-confirm" className="text-xs">
                  Passphrase or recovery code
                </Label>
                <Input
                  id="e2ee-disable-confirm"
                  type="password"
                  autoComplete="current-password"
                  className="h-8 text-xs"
                  placeholder="Type it to confirm"
                  value={disableSecret}
                  onChange={(e) => {
                    setDisableSecret(e.target.value);
                    setDisableError(null);
                  }}
                />
                {disableError && <p className="text-xs text-destructive">{disableError}</p>}
              </div>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={busy !== null}>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  className="gap-1.5 bg-destructive text-white hover:bg-destructive/90"
                  disabled={busy !== null || disableSecret.length === 0}
                  onClick={(e) => {
                    e.preventDefault();
                    void confirmDisable();
                  }}
                >
                  {busy === "disable" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Turn off encryption
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <LimitsStrip />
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
  if (status === "locked") return remembered ? "Locked · key remembered on this device" : "Locked";
  if (status === "disabled") return "Off";
  return "Checking…";
}
