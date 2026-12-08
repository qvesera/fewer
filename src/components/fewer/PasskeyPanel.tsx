"use client";

import { useCallback, useEffect, useState } from "react";
import { Fingerprint, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useE2ee } from "@/hooks/use-e2ee";
import { getBrowserSupabase } from "@/lib/supabase";
import { currentAdk } from "@/lib/fewer/e2eeKeys";
import { prfEvalSalt } from "@/lib/fewer/e2eePasskey";
import { passkeyEvalSalt, sealAdkWithSecret } from "@/lib/fewer/e2ee";
import {
  listPasskeys,
  passkeyAuthOf,
  registerLoginPasskey,
  removePasskey,
  type ListedPasskey,
} from "@/lib/fewer/passkeyLogin";

const CARD = "rounded-2xl border border-border/50 bg-card/40 p-3.5 space-y-2.5";
const ICON_TILE =
  "flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 border border-primary/20 text-primary";

/**
 * Settings → Account → Passkeys.
 *
 * A passkey is an account credential first: it signs you in whether or not
 * encryption is on. Only when an account key happens to be unlocked does the
 * same ceremony *also* seal a copy of that key, which is what lets the passkey
 * skip the passphrase. Adding one therefore needs no encryption at all — the
 * earlier UI hid this behind the encryption card because sealing was mandatory.
 */
export function PasskeyPanel() {
  const { toast } = useToast();
  const { status, userId } = useE2ee();
  const [passkeys, setPasskeys] = useState<ListedPasskey[]>([]);
  const [unlockable, setUnlockable] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const client = passkeyAuthOf(getBrowserSupabase());
    if (!client) return;
    setPasskeys(await listPasskeys(client));
    try {
      const res = await fetch("/api/e2ee/passkeys");
      if (!res.ok) return;
      const json = (await res.json()) as { passkeys?: unknown[] };
      setUnlockable(Array.isArray(json.passkeys) ? json.passkeys.length : 0);
    } catch {
      /* the unlock count is informational */
    }
  }, []);

  useEffect(() => {
    if (!userId) return;
    void load();
  }, [userId, load]);

  const handleAdd = async () => {
    const client = passkeyAuthOf(getBrowserSupabase());
    if (!client) {
      toast({
        title: "Passkeys are unavailable",
        description: "This build's auth client has no passkey API. Use your password for now.",
        variant: "destructive",
      });
      return;
    }
    setBusy("add");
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

      // Sealing is opportunistic, never a precondition: this is the whole point
      // of the panel — you can hold a passkey on an account with no encryption.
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
          description: "It signs you in and unlocks your graphs — one tap, both jobs.",
        });
      } else if (outcome.prfSecret) {
        toast({
          title: "Passkey added",
          description:
            "It signs you in. Unlock your encryption with the passphrase, then add a passkey again to let it skip that step too.",
        });
      } else {
        toast({
          title: "Passkey added for sign-in",
          description: outcome.prfDismissed
            ? "The prompt to derive an encryption key was dismissed, so it signs you in only. Add it again and confirm that prompt to enable tap-to-unlock."
            : "This authenticator returns no encryption key, so it signs you in only. Unlocking keeps asking for the passphrase.",
        });
      }
      await load();
    } catch (err) {
      toast({
        title: "Passkey not added",
        description: err instanceof Error ? err.message : "Something went wrong.",
        variant: "destructive",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleRemove = async (passkey: ListedPasskey) => {
    const client = passkeyAuthOf(getBrowserSupabase());
    if (!client) return;
    setBusy(passkey.id);
    try {
      const ok = await removePasskey(client, passkey.id);
      toast(
        ok
          ? { title: "Passkey removed", description: "It can no longer sign you in." }
          : { title: "Could not remove the passkey", variant: "destructive" },
      );
      if (ok) await load();
    } finally {
      setBusy(null);
    }
  };

  if (!userId) return null;

  return (
    <div className={CARD}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className={ICON_TILE}>
            <Fingerprint className="h-4 w-4" />
          </div>
          <div className="flex flex-col">
            <span className="text-xs font-medium text-foreground">Passkeys</span>
            <span className="text-xs text-muted-foreground/70">
              Sign in with Touch ID, Windows Hello, a security key or your password manager.
            </span>
          </div>
        </div>
        <Button
          size="sm"
          variant="outline"
          className="h-8 shrink-0 gap-1.5 text-xs"
          disabled={busy !== null}
          onClick={() => void handleAdd()}
        >
          {busy === "add" ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Fingerprint className="h-3.5 w-3.5" />
          )}
          Add passkey
        </Button>
      </div>
      {/* body */}
      {passkeys.length === 0 ? (
        <p className="text-xs text-muted-foreground/70">
          No passkeys yet. Adding one does not turn on encryption.
        </p>
      ) : (
        <ul className="space-y-1">
          {passkeys.map((passkey) => (
            <li
              key={passkey.id}
              className="flex items-center justify-between gap-2 text-xs text-muted-foreground/80"
            >
              <span className="truncate">
                {passkey.name}
                <span className="text-muted-foreground/60"> · {passkey.lastUsedAt ? "used" : "new"}</span>
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="h-6 px-1.5 text-xs text-muted-foreground hover:text-destructive"
                aria-label={`Remove ${passkey.name}`}
                disabled={busy !== null}
                onClick={() => void handleRemove(passkey)}
              >
                {busy === passkey.id ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Trash2 className="h-3 w-3" />
                )}
              </Button>
            </li>
          ))}
        </ul>
      )}

      <p className="text-xs text-muted-foreground/70">
        {status === "unlocked" && unlockable > 0
          ? `${unlockable === 1 ? "1 passkey" : `${unlockable} passkeys`} can also unlock your encrypted graphs.`
          : status === "unlocked"
            ? "Add a passkey while encryption is unlocked to let it skip the passphrase."
            : unlockable > 0
              ? "These passkeys sign you in. Unlock your encryption to add one that also unlocks."
              : "Passkeys sign you in. If you turn encryption on later, they can unlock it too."}
      </p>
    </div>
  );
}