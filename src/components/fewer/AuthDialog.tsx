"use client";

import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { getBrowserSupabase } from "@/lib/supabase";
import type { Session } from "@supabase/supabase-js";
import { Loader2, LogIn, UserPlus, KeyRound, Mail, Info, Check, X, Eye, EyeOff, Fingerprint } from "lucide-react";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui/tooltip";
import { PASSWORD_HINTS } from "@/lib/fewer/passwordPolicy";
import { loginWithPasskey, passkeyAuthOf } from "@/lib/fewer/passkeyLogin";
import { prfEvalSalt } from "@/lib/fewer/e2eePasskey";
import { adoptPasskeyAdk } from "@/lib/fewer/e2eeKeys";
import { writePendingPasskey } from "@/lib/fewer/pendingPasskey";
import {
  REFERRAL_CODE_LENGTH,
  REFERRAL_REFEREE_MONTHS,
  isValidReferralCode,
  normalizeReferralCode,
  writePendingReferral,
} from "@/lib/fewer/referral";
import { invalidateProfileCache } from "@/hooks/use-profile";
import {
  errMessage,
  isValidEmail,
  validateAuthForm,
  type AuthFormError,
  type AuthMode,
} from "@/lib/fewer/authValidation";

interface AuthDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Pre-fills the signup referral field (a `?ref=` link or a pasted code). */
  initialReferralCode?: string;
  /** Mode the dialog opens in: a `?ref=` landing opens straight on signup. */
  initialMode?: AuthMode;
}

export function AuthDialog({ open, onOpenChange, initialReferralCode, initialMode }: AuthDialogProps) {
  const { toast } = useToast();
  const [mode, setMode] = useState<AuthMode>(initialMode ?? "signin");
  const [email, setEmail] = useState("");
  const [referralCode, setReferralCode] = useState(normalizeReferralCode(initialReferralCode));

  // A ?ref= link can land after this dialog has mounted (the URL is read in an
  // effect on the app shell), so adopt the code and open on the signup form.
  useEffect(() => {
    if (!initialReferralCode) return;
    setReferralCode(normalizeReferralCode(initialReferralCode));
    setMode("signup");
  }, [initialReferralCode]);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setPassword("");
    setConfirmPassword("");
    setShowPassword(false);
    setEmailError(null);
    setConfirmError(null);
  };

  const close = () => {
    onOpenChange(false);
    switchMode("signin");
    setEmail("");
  };

  const handleOAuth = async (provider: "google" | "github") => {
    setLoading(true);
    try {
      // PKCE flow (default with @supabase/ssr): the browser leaves for the
      // provider and comes back to /auth/callback, which exchanges the code.
      const { error } = await getBrowserSupabase().auth.signInWithOAuth({
        provider,
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      });
      if (error) throw error;
      // No local cleanup: the page navigates away to the provider.
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not start sign-in";
      toast({ title: "Error", description: msg, variant: "destructive" });
      setLoading(false);
    }
  };

  /** Runs one submit path with the shared loading + error-toast handling. */
  const run = async (fn: () => Promise<void>, fallback: string) => {
    setLoading(true);
    try {
      await fn();
    } catch (err) {
      toast({ title: "Error", description: errMessage(err, fallback), variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  /** Shows a validation error inline (when it carries a field message) plus its toast. */
  const showValidationError = (error: AuthFormError) => {
    if (error.field === "email") setEmailError(error.message);
    else setConfirmError(error.message);
    toast({ title: error.toast.title, description: error.toast.description, variant: "destructive" });
  };

  /** Magic link: one email field, no password. */
  const submitMagic = () =>
    run(async () => {
      const { error } = await getBrowserSupabase().auth.signInWithOtp({
        email,
        options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
      });
      if (error) throw error;
      toast({
        title: "Sign-in link sent",
        description: `Check ${email} for a link that signs you in. It expires in an hour.`,
      });
      close();
    }, "Could not send sign-in link");

  const submitReset = () =>
    run(async () => {
      // next=/auth/reset-password: the callback route redirects there after
      // exchanging the code, so the user can actually set the new password.
      const { error } = await getBrowserSupabase().auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/auth/callback?next=/auth/reset-password`,
      });
      if (error) throw error;
      toast({ title: "Reset link sent", description: `Check ${email} for a password reset link.` });
      close();
    }, "Could not send reset link");

  /**
   * Spend the referral code the moment the account exists, or park it when the
   * signup has no session yet (email confirmation), usePendingReferral picks it
   * up on the first signed-in load. OAuth signups never reach here, so the
   * parked copy is what covers them.
   */
  const redeemOrPark = async (hasSession: boolean) => {
    const code = normalizeReferralCode(referralCode);
    if (!isValidReferralCode(code)) return;
    if (!hasSession) {
      writePendingReferral(code);
      return;
    }
    try {
      const res = await fetch("/api/referral/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const json = (await res.json().catch(() => null)) as
        | { error?: string; months?: number }
        | null;
      if (res.ok) {
        invalidateProfileCache();
        const months = json?.months ?? 1;
        toast({
          title: "Referral applied",
          description: `Pro is on for ${months} month${months === 1 ? "" : "s"}.`,
        });
      } else if (res.status !== 409) {
        toast({
          title: "Referral code not applied",
          description: json?.error ?? "That code could not be redeemed.",
          variant: "destructive",
        });
      }
    } catch {
      // Keep the code for the signed-in retry rather than losing the reward.
      writePendingReferral(code);
    }
  };

  const submitSignup = () =>
    run(async () => {
      // Signup confirmation must land on the callback route, exactly like the
      // magic link above: @supabase/ssr uses PKCE, so the link arrives carrying
      // `?code=` and only /auth/callback exchanges it for a session. Without
      // this Supabase falls back to the project Site URL (the app root), the
      // code is never exchanged, and a freshly confirmed account arrives
      // signed out.
      const { data, error } = await getBrowserSupabase().auth.signUp({
        email,
        password,
        options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
      });
      if (error) throw error;
      // Anti-enumeration: when the email is already registered Supabase
      // returns user: null (and no error) instead of rejecting. Surface it.
      if (!data.user) {
        toast({
          title: "Email already registered",
          description: "An account with this email already exists. Sign in instead.",
          variant: "destructive",
        });
        switchMode("signin");
        return;
      }
      await redeemOrPark(Boolean(data.session));
      // The passkey ceremony needs a live session, so park the intent when the
      // signup ends in "check your email", usePendingPasskey shows the
      // onboarding dialog on the first signed-in load. OAuth and instant
      // sessions skip this; Settings → Account → Passkeys covers them.
      if (!data.session) writePendingPasskey();
      toast({ title: "Check your email", description: "Confirm your email to finish signing up." });
      close();
    }, "Authentication failed");

  const submitSignin = (identifier: string) =>
    run(async () => {
      // Sign in goes through the server so usernames can be resolved to an
      // email (Supabase password login only accepts an email/phone).
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier, password }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string; session?: Session } | null;
      if (!res.ok) {
        throw new Error(json?.error ?? "Invalid username or password");
      }
      // The server already set the session cookie (for middleware/SSR). Pushing
      // the returned session into the browser auth client lets onAuthStateChange
      // fire immediately, so the app shows signed-in without a page reload.
      if (json?.session) {
        await getBrowserSupabase().auth.setSession(json.session);
      }
      toast({ title: "Signed in", description: "Welcome back!" });
      close();
    }, "Authentication failed");

  /** Passkey sign-in: the primary path: one gesture signs in and unlocks. */
  const submitPasskey = () =>
    run(async () => {
      const auth = passkeyAuthOf(getBrowserSupabase());
      if (!auth) {
        toast({
          title: "Passkey sign-in is unavailable",
          description:
            "This build's auth client has no passkey API. Sign in with your password: passkeys may need a newer deployment.",
          variant: "destructive",
        });
        return;
      }
      const outcome = await loginWithPasskey(auth, await prfEvalSalt());
      if (!outcome.ok) {
        // A dismissed prompt is not an error; the rest needs explaining.
        const title =
          outcome.reason === "cancelled"
            ? "Passkey prompt cancelled"
            : outcome.reason === "not-registered"
              ? "That passkey isn't set up for sign-in"
              : outcome.reason === "origin-rejected"
                ? "This site's passkey settings are wrong"
                : "Passkey sign-in failed";
        toast({
          title,
          description:
            outcome.reason === "cancelled"
              ? outcome.message
              : `${outcome.message}${outcome.reason === "origin-rejected" ? "" : " You can also sign in with your password below."}`,
          variant: outcome.reason === "cancelled" ? undefined : "destructive",
        });
        return;
      }
      // Same credential, two jobs: the session is already issued by Supabase,
      // and the PRF secret from the same assertion unlocks the saved graphs.
      const userId = (outcome.session as { user?: { id?: string } } | null)?.user?.id;
      if (outcome.prfSecret && userId) {
        await adoptPasskeyAdk(outcome.credentialId, outcome.prfSecret, userId);
      }
      toast({ title: "Signed in", description: "Welcome back!" });
      close();
    }, "Passkey sign-in failed");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // Auto-detect email vs username: an "@" means an email, anything else is a
    // username (usernames can't contain "@", so this is unambiguous).
    const identifier = email.trim();
    const error = validateAuthForm({ mode, identifier, password, confirmPassword });
    if (error) {
      showValidationError(error);
      return;
    }
    setEmailError(null);
    setConfirmError(null);

    if (mode === "magic") return submitMagic();
    if (mode === "reset") return submitReset();
    if (mode === "signup") return submitSignup();
    return submitSignin(identifier);
  };

  const modeTitle =
    mode === "signin" ? "Sign in" : mode === "signup" ? "Create account" : mode === "magic" ? "Sign in with a link" : "Reset password";

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())}>
      <DialogContent dialogTitle={modeTitle} className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {mode === "signin" ? <LogIn className="h-4 w-4 text-primary" /> : mode === "signup" ? <UserPlus className="h-4 w-4 text-primary" /> : mode === "magic" ? <Mail className="h-4 w-4 text-primary" /> : <KeyRound className="h-4 w-4 text-primary" />}
            {modeTitle}
          </DialogTitle>
          <DialogDescription>
            {mode === "signin"
              ? "Sign in to save directories, sync settings, and share graphs."
              : mode === "signup"
                ? "Create an account to save directories across devices."
                : mode === "magic"
                  ? "Enter your email and we'll send you a one-tap sign-in link, no password needed."
                  : "Enter your email to receive a password reset link."}
          </DialogDescription>
        </DialogHeader>

        {(mode === "signin" || mode === "signup") && (
          <div className="flex flex-col gap-1.5">
            {mode === "signin" && (
              <>
                <Button
                  type="button"
                  className="w-full gap-1.5 cursor-pointer"
                  disabled={loading}
                  onClick={submitPasskey}
                >
                  <Fingerprint className="h-4 w-4" />
                  Sign in with a passkey
                </Button>
                <div className="flex items-center gap-2 text-xs text-muted-foreground/70">
                  <span className="h-px flex-1 bg-border" />
                  or use another method
                  <span className="h-px flex-1 bg-border" />
                </div>
              </>
            )}
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant="outline" className="gap-1.5 cursor-pointer" disabled={loading} onClick={() => handleOAuth("google")}>
                <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden><path fill="currentColor" d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81"/></svg>
                Google
              </Button>
              <Button type="button" variant="outline" className="gap-1.5 cursor-pointer" disabled={loading} onClick={() => handleOAuth("github")}>
                <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden><path fill="currentColor" d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.1.79-.25.79-.55v-2.15c-3.2.7-3.87-1.36-3.87-1.36-.52-1.33-1.28-1.68-1.28-1.68-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.19 1.76 1.19 1.03 1.75 2.69 1.25 3.34.95.1-.74.4-1.25.72-1.54-2.55-.29-5.23-1.28-5.23-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.1 11.1 0 0 1 5.8 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.38-5.25 5.67.41.35.77 1.05.77 2.12v3.14c0 .3.21.66.8.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5"/></svg>
                GitHub
              </Button>
            </div>
            <div className="flex items-center gap-2 text-xs text-muted-foreground/70">
              <span className="h-px flex-1 bg-border" />
              or with email
              <span className="h-px flex-1 bg-border" />
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="auth-email" className="text-xs font-medium">
              {mode === "signin" ? "Email or username" : "Email"}
            </Label>
            <Input
              id="auth-email"
              type={mode === "signin" ? "text" : "email"}
              required
              value={email}
              onChange={(e) => {
                const v = e.target.value;
                setEmail(v);
                if (emailError) {
                  // For sign-in, only flag a malformed email when it actually
                  // looks like one (contains "@"); otherwise it's a username.
                  const looksEmail = v.trim().includes("@");
                  if (mode !== "signin" || looksEmail) {
                    setEmailError(isValidEmail(v) ? null : "Enter a valid email address.");
                  } else {
                    setEmailError(null);
                  }
                }
              }}
              placeholder={mode === "signin" ? "you@example.com or your_username" : "you@example.com"}
              autoComplete={mode === "signin" ? "username" : "email"}
              aria-invalid={!!emailError}
            />
            {emailError && <p className="text-xs text-destructive">{emailError}</p>}
          </div>

          {(mode === "signin" || mode === "signup") && (
            <div className="space-y-1.5">
              <Label htmlFor="auth-password" className="text-xs font-medium flex items-center gap-1">
                Password
                {mode === "signup" && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        tabIndex={-1}
                        className="inline-flex text-muted-foreground hover:text-foreground cursor-help"
                        aria-label="Password requirements"
                      >
                        <Info className="h-3.5 w-3.5" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="max-w-[230px]">
                      <p className="font-medium mb-1">Password must include:</p>
                      <ul className="list-disc pl-4 space-y-0.5">
                        {PASSWORD_HINTS.map((h) => (
                          <li key={h.id}>{h.label}</li>
                        ))}
                      </ul>
                    </TooltipContent>
                  </Tooltip>
                )}
              </Label>
              <div className="relative">
                <Input
                  id="auth-password"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  autoComplete={mode === "signup" ? "new-password" : "current-password"}
                  aria-invalid={
                    mode === "signup" && password.length > 0 && PASSWORD_HINTS.some((h) => !h.test(password))
                  }
                  className="pr-9"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground/60 hover:text-foreground cursor-pointer"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {mode === "signup" && password.length > 0 && (
                <ul className="space-y-0.5 pt-0.5" aria-live="polite">
                  {PASSWORD_HINTS.map((h) => {
                    const ok = h.test(password);
                    return (
                      <li
                        key={h.id}
                        className={`flex items-center gap-1.5 text-xs ${
                          ok ? "text-green-600 dark:text-green-500" : "text-muted-foreground/70"
                        }`}
                      >
                        {ok ? (
                          <Check className="h-3 w-3 shrink-0" aria-hidden />
                        ) : (
                          <X className="h-3 w-3 shrink-0 opacity-40" aria-hidden />
                        )}
                        {h.label}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {mode === "signup" && (
            <div className="space-y-1.5">
              <Label htmlFor="auth-confirm-password" className="text-xs font-medium">
                Confirm password
              </Label>
              <div className="relative">
                <Input
                  id="auth-confirm-password"
                  type={showPassword ? "text" : "password"}
                  required
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (confirmError) setConfirmError(null);
                  }}
                  placeholder="••••••••"
                  autoComplete="new-password"
                  aria-invalid={!!confirmError || (confirmPassword.length > 0 && confirmPassword !== password)}
                  className="pr-9"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground/60 hover:text-foreground cursor-pointer"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {confirmError ? (
                <p className="text-xs text-destructive">{confirmError}</p>
              ) : (
                confirmPassword.length > 0 &&
                confirmPassword !== password && (
                  <p className="text-xs text-muted-foreground/70">Passwords do not match yet.</p>
                )
              )}
            </div>
          )}

          {mode === "signup" && (
            <div className="space-y-1.5">
              <Label htmlFor="auth-referral" className="text-xs font-medium">
                Referral code{" "}
                <span className="font-normal text-muted-foreground/70">(optional)</span>
              </Label>
              <Input
                id="auth-referral"
                type="text"
                value={referralCode}
                onChange={(e) => setReferralCode(normalizeReferralCode(e.target.value))}
                placeholder="ABCD2345"
                maxLength={REFERRAL_CODE_LENGTH}
                autoComplete="off"
                spellCheck={false}
                className="font-mono uppercase tracking-wider"
              />
              <p className="text-xs text-muted-foreground/70">
                Invited by a friend? Paste their code for{" "}
                {REFERRAL_REFEREE_MONTHS === 1
                  ? "a month"
                  : `${REFERRAL_REFEREE_MONTHS} months`}{" "}
                of Pro.
              </p>
            </div>
          )}

          <Button type="submit" className="w-full gap-1.5 cursor-pointer" disabled={loading}>
            {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {mode === "signin"
              ? "Sign in"
              : mode === "signup"
                ? "Sign up"
                : mode === "magic"
                  ? "Send sign-in link"
                  : "Send reset link"}
          </Button>
        </form>

        <div className="flex flex-col gap-1.5 text-xs text-center">
          {mode === "signin" && (
            <>
              <button
                type="button"
                onClick={() => switchMode("signup")}
                className="text-muted-foreground hover:text-foreground cursor-pointer"
              >
                No account? <span className="text-primary">Create one</span>
              </button>
              <button
                type="button"
                onClick={() => switchMode("reset")}
                className="text-muted-foreground hover:text-foreground cursor-pointer"
              >
                Forgot password?
              </button>
              <button
                type="button"
                onClick={() => switchMode("magic")}
                className="text-muted-foreground hover:text-foreground cursor-pointer"
              >
                Prefer no password? <span className="text-primary">Sign in with a link</span>
              </button>
            </>
          )}
          {mode === "signup" && (
            <button
              type="button"
              onClick={() => switchMode("signin")}
              className="text-muted-foreground hover:text-foreground cursor-pointer"
            >
              Already have an account? <span className="text-primary">Sign in</span>
            </button>
          )}
          {(mode === "reset" || mode === "magic") && (
            <button
              type="button"
              onClick={() => switchMode("signin")}
              className="text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <span className="text-primary">Back to sign in</span>
            </button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}