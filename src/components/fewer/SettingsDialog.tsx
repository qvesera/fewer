"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useGraphStore } from "@/store/graphStore";
import { useActiveLeaf } from "@/hooks/use-active-leaf";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { EditableNumber } from "@/components/ui/editable-number";
import { Switch } from "@/components/ui/switch";
import { E2eePanel } from "./E2eePanel";
import { PasskeyPanel } from "./PasskeyPanel";
import {
  Accessibility,
  Contrast,
  Search,
  Sun,
  Moon,
  Palette,
  Settings,
  Bug,
  Keyboard,
  RefreshCw,
  Sparkles,
  Github,
  Globe,
  Mouse,
  HelpCircle,
  Zap,
  Map as MinimapIcon,
  Maximize2,
  BookOpen,
  Newspaper,
  ExternalLink,
  ChevronRight,
  Heart,
  LogIn,
  LogOut,
  User2,
  BellRing,
  Info,
  Check,
  Cloud,
  Trash2,
  Loader2,
  CreditCard,
  Mail,
  Spline,
  SlidersHorizontal,
  KeyRound,
  Download,
  Type,
  Gift,
  Copy,
  Ticket,
} from "lucide-react";
import type { ThemeMode, EdgeStyle, EdgeStrokeStyle } from "@/lib/fewer/types";
import type { SortKey, SortDir } from "@/lib/fewer/sorting";
import { InfoTip } from "./InfoTip";

/**
 * A setting's help (T-172): the sentence that used to sit under the control
 * now lives in the info icon beside the row, and stays in the DOM as sr-only
 * text, so de-cluttering the panel never de-clutters it away from a screen
 * reader - aria-describedby points at this same id, and the reading order
 * still picks it up on the way to the control.
 */
function Hint({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <>
      <span id={id} className="sr-only">
        {children}
      </span>
      <InfoTip label={label} id={id} side="left" className="self-center">
        {children}
      </InfoTip>
    </>
  );
}
import { SlidingToggle } from "../ui/sliding-toggle";
import { useIsMobile } from "@/hooks/use-mobile";
import { ThemeEditorDialog, Logo, CloudPanel } from ".";
import { WatchedIndexesPanel } from "./WatchedIndexesPanel";
import { collectSettingsExport, settingsExportFilename } from "@/lib/fewer/settingsExport";
import { FEWER_OPEN_TUTORIAL_GOALS } from "@/lib/fewer/tutorial";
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
import { cn } from "@/lib/utils";
import { limitsFor, formatUsage } from "@/lib/fewer/plans";
import {
  REFERRAL_REFEREE_MONTHS,
  REFERRAL_REFERRER_MONTHS,
  referralInviteUrl,
} from "@/lib/fewer/referral";
import { VOUCHER_CODE_MAX_LENGTH, isValidVoucherCode, normalizeVoucherCode } from "@/lib/fewer/voucher";
import { useAuth } from "@/hooks/use-auth";
import { invalidateProfileCache } from "@/hooks/use-profile";
import { useBilling } from "@/hooks/use-billing";
import { getBrowserSupabase } from "@/lib/supabase";
import { can } from "@/lib/fewer/tiers";
import { hasDiskSizes } from "@/lib/fewer/diskUsage";
import { useToast } from "@/hooks/use-toast";
import { errMessage, isValidEmail } from "@/lib/fewer/authValidation";
import { FEWER_HOME_URL } from "@/lib/fewer/branding";
import {
  classifyAccountDelete,
  minimapBounds,
  normalizeProfileResponse,
  planRenewalLabel,
  profileIsDirty,
  runProfileSave,
  strokeStyleOptions,
  themeModeOptions,
  searchSettings,
  UI_SCALE_OPTIONS,
  uiScaleFromValue,
  uiScaleValue,
  usageMeter,
  validateProfileFields,
  visibleTabs,
  type ProfileFields,
  type SettingsTabId,
} from "@/lib/fewer/settingsModel";
import type { LucideIcon } from "lucide-react";

const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION;

/** Tab-strip metadata; the id list itself comes from visibleTabs() in settingsModel. */
const TAB_META: Record<SettingsTabId, { label: string; Icon: LucideIcon }> = {
  account: { label: "Account", Icon: User2 },
  about: { label: "About", Icon: Info },
  appearance: { label: "Appearance", Icon: Palette },
  accessibility: { label: "Accessibility", Icon: Accessibility },
  watched: { label: "Watched indexes", Icon: BellRing },
  cloud: { label: "Cloud accounts", Icon: Cloud },
  advanced: { label: "Advanced", Icon: Settings },
  help: { label: "Help", Icon: BookOpen },
};

/* -------------------------------------------------------------------------- */
/*  About tab                                                                 */
/* -------------------------------------------------------------------------- */

function AccountTab() {
  const { user, loading } = useAuth();
  const tier = useGraphStore((s) => s.tier);
  const { toast } = useToast();
  const { loading: billingBusy, startCheckout, openPortal } = useBilling();
  const BILLING_UI = process.env.NEXT_PUBLIC_BILLING_ENABLED === "true";
  const [deleting, setDeleting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  // Typed confirmation for the irreversible delete. The account email is the
  // phrase because it works for password and OAuth accounts alike.
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [changingEmail, setChangingEmail] = useState(false);
  const [plan, setPlan] = useState<"free" | "pro" | "team">("free");
  const [usage, setUsage] = useState<{
    savedGraphs: number;
    savedThemes: number;
    watchedIndexes: number;
  } | null>(null);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [username, setUsername] = useState("");
  // Last values persisted for this user: used to detect unsaved changes.
  const [savedProfile, setSavedProfile] = useState({
    first_name: "",
    last_name: "",
    username: "",
  });
  // Referral card: the code is minted on demand, so this starts as null and is
  // filled by GET /api/referral (null code = "you have not created one yet").
  const [referral, setReferral] = useState<{ code: string | null; usedCount: number } | null>(
    null,
  );
  const [creatingCode, setCreatingCode] = useState(false);
  // Voucher card (T-313): the operator mints codes, the account spends one.
  const [voucherCode, setVoucherCode] = useState("");
  const [redeeming, setRedeeming] = useState(false);
  // Referral-granted Pro expiry, shown next to the plan badge (null = no expiry).
  const [proUntil, setProUntil] = useState<string | null>(null);
  // Derived after the state declarations: plan is a hook state above.
  const billingEnabledUi = BILLING_UI;
  const planLabel =
    plan === "pro" ? "Pro plan" : plan === "team" ? "Team plan" : "Free plan";
  const monthsLabel = (n: number) => `${n} month${n === 1 ? "" : "s"}`;
  // When Pro runs out: the referral grant's pro_until, or "nothing to renew"
  // for a subscription / operator grant (no expiry stored).
  const renewalLabel = planRenewalLabel(plan, proUntil, (date) =>
    date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }),
  );
  const limits = limitsFor(plan);
  const savedMeter = usage === null ? null : usageMeter(usage.savedGraphs, limits.savedGraphs);
  const themesMeter = usage === null ? null : usageMeter(usage.savedThemes, limits.savedThemes);
  const watchedMeter = usage === null ? null : usageMeter(usage.watchedIndexes, limits.watchedIndexes);

  // Load the stored profile for the signed-in user, if any.
  useEffect(() => {
    if (tier === "guest") {
      setPlan("free");
      setProUntil(null);
      setUsage(null);
      return;
    }
    let mounted = true;
    (async () => {
      try {
        const res = await fetch("/api/profile");
        const json = await res.json();
        const normalized = normalizeProfileResponse(json);
        if (mounted && normalized) {
          setFirstName(normalized.first_name);
          setLastName(normalized.last_name);
          setUsername(normalized.username);
          setPlan(normalized.plan);
          setProUntil(normalized.proUntil);
          setUsage(normalized.usage);
          setSavedProfile({
            first_name: normalized.first_name,
            last_name: normalized.last_name,
            username: normalized.username,
          });
        }
      } catch {
        /* ignore */
      }
    })();
    return () => {
      mounted = false;
    };
  }, [user?.id]);

  const profileUnchanged = !profileIsDirty({ firstName, lastName, username }, savedProfile);

  // Referral card: read the caller's own code + how many people joined with it.
  useEffect(() => {
    if (tier === "guest") {
      setReferral(null);
      return;
    }
    let mounted = true;
    (async () => {
      try {
        const res = await fetch("/api/referral");
        const json = (await res.json()) as { code?: string | null; usedCount?: number };
        if (mounted && res.ok) {
          setReferral({ code: json.code ?? null, usedCount: json.usedCount ?? 0 });
        }
      } catch {
        /* ignore: the card falls back to "create my code" */
      }
    })();
    return () => {
      mounted = false;
    };
  }, [tier, user?.id]);

  /** Mint the caller's code (idempotent server-side: an existing code returns). */
  const handleCreateCode = async () => {
    if (creatingCode) return;
    setCreatingCode(true);
    try {
      const res = await fetch("/api/referral", { method: "POST" });
      const json = (await res.json().catch(() => null)) as
        | { code?: string | null; usedCount?: number; error?: string }
        | null;
      if (!res.ok || !json?.code) throw new Error(json?.error ?? "Could not create a code");
      setReferral({ code: json.code, usedCount: json.usedCount ?? 0 });
    } catch (err) {
      toast({
        title: "Could not create a referral code",
        description: errMessage(err, "Try again in a moment."),
        variant: "destructive",
      });
    } finally {
      setCreatingCode(false);
    }
  };

  /**
   * Redeem an operator-issued voucher (T-313). The server owns every rule, the
   * card only refuses an obviously incomplete code so the button stays honest.
   */
  const handleRedeemVoucher = async () => {
    const code = normalizeVoucherCode(voucherCode);
    if (redeeming || !isValidVoucherCode(code)) return;
    setRedeeming(true);
    try {
      const res = await fetch("/api/voucher/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const json = (await res.json().catch(() => null)) as
        | {
            plan?: "free" | "pro" | "team";
            proUntil?: string | null;
            months?: number;
            error?: string;
          }
        | null;
      if (!res.ok) throw new Error(json?.error ?? "That voucher could not be redeemed.");

      setVoucherCode("");
      // The route reads the grant back, so the plan row and the navbar badge
      // follow without a second round trip.
      if (json?.plan) setPlan(json.plan);
      setProUntil(json?.proUntil ?? null);
      invalidateProfileCache();

      const months = json?.months ?? 0;
      toast({
        title: "Voucher applied",
        description:
          months > 0
            ? `Pro is on for ${monthsLabel(months)}. Enjoy.`
            : "This account keeps its higher plan, so nothing changed.",
      });
    } catch (err) {
      toast({
        title: "Voucher not applied",
        description: errMessage(err, "Try again in a moment."),
        variant: "destructive",
      });
    } finally {
      setRedeeming(false);
    }
  };

  const copyToClipboard = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ title: `${label} copied`, description: text });
    } catch {
      // Clipboard API can be blocked by permissions; show the value instead.
      toast({ title: "Copy failed", description: text, variant: "destructive" });
    }
  };

  // Fetch the live profile from the server; used to re-sync state after a
  // failed save. Returns null on network failure, the caller keeps its
  // current state then.
  const fetchProfile = async (): Promise<ProfileFields | null> => {
    try {
      const res = await fetch("/api/profile");
      return normalizeProfileResponse(await res.json());
    } catch {
      return null;
    }
  };

  const handleSaveProfile = async () => {
    if (saving) return;

    // Fast synchronous guard: fires the toast immediately so tests/assertions
    // that check synchronously after the click don't miss it.  runProfileSave
    // re-validates internally for defence-in-depth.
    const validation = validateProfileFields({ firstName, lastName, username });
    if (!validation.ok) {
      toast({ title: "Could not save profile", description: validation.message!, variant: "destructive" });
      return;
    }

    setSaving(true);
    try {
      const result = await runProfileSave({
        fields: { firstName, lastName, username },
        savedProfile,
        fetchProfile,
      });
      toast(result.toast);
      if (result.kind === "saved") {
        setUsername(result.body.username);
        setSavedProfile(result.body);
      } else if (result.kind === "no_changes" || result.kind === "reverted") {
        setSavedProfile(result.savedProfile);
      }
    } catch (err) {
      const msg = errMessage(err, "Could not save profile");
      toast({ title: "Could not save profile", description: msg, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handleBilling = async (action: () => Promise<boolean>) => {
    try {
      await action(); // navigates away to Stripe on success
    } catch (err) {
      const msg = errMessage(err, "Billing is unavailable");
      toast({ title: "Could not open billing", description: msg, variant: "destructive" });
    }
  };

  const handleSignOut = async () => {
    try {
      await getBrowserSupabase().auth.signOut();
      toast({ title: "Signed out" });
    } catch {
      toast({ title: "Could not sign out", variant: "destructive" });
    }
  };

  const handleChangeEmail = async () => {
    const value = newEmail.trim();
    if (!isValidEmail(value)) {
      toast({ title: "Invalid email", description: "Enter a valid email address.", variant: "destructive" });
      return;
    }
    if (user && value.toLowerCase() === user.email?.toLowerCase()) {
      toast({ title: "Already your email", description: "Enter a different address." });
      return;
    }
    setChangingEmail(true);
    try {
      // Supabase emails a confirmation link to the NEW address; the email
      // (and login) only changes after the link is confirmed.
      const { error } = await getBrowserSupabase().auth.updateUser({ email: value });
      if (error) throw error;
      toast({
        title: "Check your inbox",
        description: `We sent a confirmation link to ${value}. Your email changes after you confirm it.`,
      });
      setNewEmail("");
    } catch (err) {
      const msg = errMessage(err, "Could not change email");
      toast({ title: "Error", description: msg, variant: "destructive" });
    } finally {
      setChangingEmail(false);
    }
  };

  const handleDeleteAccount = async () => {
    setDeleting(true);
    try {
      const res = await fetch("/api/account", { method: "DELETE" });
      let data: unknown = null;
      try {
        data = await res.json();
      } catch {
        /* non-JSON body: treated as an empty payload */
      }
      const outcome = classifyAccountDelete(res, data);
      toast(outcome.toast);
      if (outcome.kind === "error") return;

      // Sign out locally so the UI reflects the deleted session immediately.
      try {
        await getBrowserSupabase().auth.signOut();
      } catch {
        /* session may already be gone */
      }
      useGraphStore.getState().setSettingsOpen(false);
      setConfirmOpen(false);
    } catch (err) {
      const msg = errMessage(err, "Could not delete account");
      toast({ title: "Could not delete account", description: msg, variant: "destructive" });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="flex flex-col gap-5 py-1">
      {/* Profile Card: only shown to signed-in users */}
      {!loading && tier !== "guest" && (
        <div className="rounded-2xl border border-border/50 bg-card/40 p-4 shadow-sm">
          <div className="mb-3 flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 border border-primary/20 text-primary">
              <User2 className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-1">
                <span className="text-sm font-semibold text-foreground">Profile</span>
                <Hint id="hint-profile" label="Profile">
                  Your name and username, stored with your account
                </Hint>
              </div>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="profile-first-name" className="text-xs font-medium text-muted-foreground">
                First name
              </Label>
              <Input
                id="profile-first-name"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="Ada"
                autoComplete="given-name"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="profile-last-name" className="text-xs font-medium text-muted-foreground">
                Last name
              </Label>
              <Input
                id="profile-last-name"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="Lovelace"
                autoComplete="family-name"
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <div className="flex items-center gap-1">
                <Label htmlFor="profile-username" className="text-xs font-medium text-muted-foreground">
                  Username
                </Label>
                <Hint id="hint-username" label="Username">
                  Letters, numbers, underscores &amp; dots, no "@".
                </Hint>
              </div>
              <Input
                id="profile-username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="ada"
                autoComplete="username"
                maxLength={100}
                aria-describedby="hint-username"
              />
            </div>
          </div>
          <div className="mt-3 flex justify-end">
            <Button
              onClick={handleSaveProfile}
              disabled={saving || profileUnchanged}
              size="sm"
              className="h-8 gap-1.5 text-xs"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <Check className="h-3.5 w-3.5" />
              {saving ? "Saving…" : "Save profile"}
            </Button>
          </div>
        </div>
      )}

      {/* Account status card: only shown to signed-in users */}
      {!loading && user && (
        <div className="rounded-2xl border border-border/50 bg-card/40 p-3.5 space-y-3">
          {/* Row 1: plan badge + billing action */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 border border-primary/20 text-primary">
                <CreditCard className="h-4 w-4" />
              </div>
              <div className="flex flex-col">
                <div className="flex items-center gap-1">
                  <span className="text-xs font-medium text-foreground">
                    {planLabel}
                  </span>
                  <Hint id="hint-plan" label={planLabel}>
                    {billingEnabledUi && plan !== "free"
                      ? "Update card, view invoices, or cancel anytime"
                      : "Tier limits apply to saved graphs, saved themes, history, watches, and sharing"}
                  </Hint>
                </div>
                {/* Renewal / expiry: the date a referral grant lapses, or that
                    there is nothing to renew on a permanent plan. */}
                {renewalLabel && (
                  <span className="text-xs text-muted-foreground/80">{renewalLabel}</span>
                )}
              </div>
            </div>
            {billingEnabledUi ? (
              <Button
                variant={plan !== "free" ? "outline" : "default"}
                size="sm"
                className="h-8 gap-1.5 text-xs"
                disabled={billingBusy}
                onClick={() => handleBilling(plan !== "free" ? openPortal : startCheckout)}
              >
                {billingBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {plan !== "free" ? "Manage subscription" : "Upgrade to Pro"}
              </Button>
            ) : (
              <span className="text-xs text-muted-foreground/70">
                {plan === "team"
                  ? "Team is managed by your organization."
                  : plan === "pro"
                    ? "Pro is enabled for this account."
                    : "Self-serve upgrades are currently off."}
              </span>
            )}
          </div>

          {/* The path to Pro while there is no checkout: the pricing page's
              contact form, on the marketing host (T-257). */}
          {plan === "free" && (
            <p className="text-xs text-muted-foreground/80">
              Pro is granted by hand while billing is being finished.{" "}
              <a
                href={`${FEWER_HOME_URL}/pricing#contact`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-foreground/80 underline hover:text-foreground"
              >
                Ask on the pricing page
              </a>
              .
            </p>
          )}

          {/* Row 2: usage meters + account-level status */}
          <div className="border-t border-border/40 pt-3 space-y-2.5">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground/80">Saved graphs</span>
                <span className="font-medium text-foreground/80">
                  {usage === null ? "…" : formatUsage(usage.savedGraphs, limits.savedGraphs)}
                </span>
              </div>
              {savedMeter?.visible && (
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted/60">
                  <div
                    className={cn(
                      "h-full rounded-full transition-all",
                      savedMeter.over ? "bg-destructive" : "bg-primary/70",
                    )}
                    style={{ width: `${savedMeter.pct}%` }}
                  />
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground/80">Saved themes</span>
                <span className="font-medium text-foreground/80">
                  {usage === null ? "…" : formatUsage(usage.savedThemes, limits.savedThemes)}
                </span>
              </div>
              {themesMeter?.visible && (
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted/60">
                  <div
                    className={cn(
                      "h-full rounded-full transition-all",
                      themesMeter.over ? "bg-destructive" : "bg-primary/70",
                    )}
                    style={{ width: `${themesMeter.pct}%` }}
                  />
                </div>
              )}
            </div>

            {/* Watch digests are Pro-only, and the Watched tab is hidden below
                Pro: a "0 of 0" meter for a tab that isn't there would just
                read as a broken quota. */}
            {limits.watchedIndexes > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground/80">Watched indexes</span>
                  <span className="font-medium text-foreground/80">
                    {usage === null ? "…" : formatUsage(usage.watchedIndexes, limits.watchedIndexes)}
                  </span>
                </div>
                {watchedMeter?.visible && (
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted/60">
                    <div
                      className={cn(
                        "h-full rounded-full transition-all",
                        watchedMeter.over ? "bg-destructive" : "bg-primary/70",
                      )}
                      style={{ width: `${watchedMeter.pct}%` }}
                    />
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground/80">Version history</span>
              <span className="font-medium text-foreground/80">
                {limits.historyDays > 0 ? `${limits.historyDays}-day history` : "Not available"}
              </span>
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground/80">Email</span>
              <span className="font-medium text-foreground/80 flex items-center gap-1">
                {user.email ?? "-"}
                {user.email_confirmed_at ? (
                  <span className="text-emerald-600 dark:text-emerald-400">✓ Verified</span>
                ) : (
                  <span className="text-amber-600 dark:text-amber-400">Not verified</span>
                )}
              </span>
            </div>

            {user.created_at && (
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground/80">Member since</span>
                <span className="font-medium text-foreground/80">
                  {new Date(user.created_at).toLocaleDateString(undefined, { month: "short", year: "numeric" })}
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Referral card: Pro months for the referee and the referrer (T-280) */}
      {!loading && user && (
        <div className="rounded-2xl border border-border/50 bg-card/40 p-3.5 space-y-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 border border-primary/20 text-primary">
              <Gift className="h-4 w-4" />
            </div>
            <div className="flex flex-col">
              <span className="text-xs font-medium text-foreground">Invite friends</span>
              <span className="text-xs text-muted-foreground/80">
                They get {monthsLabel(REFERRAL_REFEREE_MONTHS)} of Pro; you get{" "}
                {monthsLabel(REFERRAL_REFERRER_MONTHS)} for each one who joins.
              </span>
            </div>
          </div>

          {referral?.code ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <code className="flex-1 min-w-[9rem] rounded-lg border border-border/50 bg-background/60 px-2.5 py-1.5 font-mono text-sm tracking-wider">
                  {referral.code}
                </code>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 text-xs"
                  onClick={() => copyToClipboard(referral.code ?? "", "Code")}
                >
                  <Copy className="h-3.5 w-3.5" /> Code
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 text-xs"
                  onClick={() =>
                    copyToClipboard(
                      referralInviteUrl(window.location.origin, referral.code ?? ""),
                      "Link",
                    )
                  }
                >
                  <ExternalLink className="h-3.5 w-3.5" /> Link
                </Button>
              </div>
              <p className="text-xs text-muted-foreground/70">
                {referral.usedCount === 0
                  ? "No one has used it yet."
                  : `${referral.usedCount} friend${referral.usedCount === 1 ? "" : "s"} joined with it.`}
              </p>
            </>
          ) : (
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              disabled={creatingCode}
              onClick={handleCreateCode}
            >
              {creatingCode ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Gift className="h-3.5 w-3.5" />
              )}
              Create my code
            </Button>
          )}
        </div>
      )}

      {/* Voucher card: operator-issued Pro months, redeemed here (T-313) */}
      {!loading && user && (
        <div className="rounded-2xl border border-border/50 bg-card/40 p-3.5 space-y-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 border border-primary/20 text-primary">
              <Ticket className="h-4 w-4" />
            </div>
            <div className="flex flex-col">
              <div className="flex items-center gap-1">
                <span className="text-xs font-medium text-foreground">Redeem a voucher</span>
                <Hint id="hint-voucher" label="Redeem a voucher">
                  A voucher code from a promotion, a sale or an event adds Pro time to this
                  account. Codes are handed out by the fewer team.
                </Hint>
              </div>
              <span className="text-xs text-muted-foreground/80">
                Got a code? Redeeming it extends Pro right away.
              </span>
            </div>
          </div>

          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void handleRedeemVoucher();
            }}
          >
            <Input
              aria-label="Voucher code"
              aria-describedby="hint-voucher"
              value={voucherCode}
              onChange={(e) => setVoucherCode(e.target.value)}
              placeholder="LAUNCH2027"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={VOUCHER_CODE_MAX_LENGTH + 8}
              className="flex-1 min-w-[9rem] font-mono uppercase tracking-wider"
            />
            <Button
              type="submit"
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              disabled={redeeming || !isValidVoucherCode(voucherCode)}
            >
              {redeeming ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Ticket className="h-3.5 w-3.5" />
              )}
              {redeeming ? "Redeeming…" : "Redeem"}
            </Button>
          </form>
        </div>
      )}

      {/* Account Card */}
      <div className="flex items-center justify-between rounded-2xl border border-border/50 bg-card/40 p-3.5">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 border border-primary/20 text-primary">
            <User2 className="h-4 w-4" />
          </div>
          <div className="flex flex-col">
            <span className="text-xs font-medium text-foreground">
              {loading ? "Loading…" : user ? user.email : "Signed out"}
            </span>
            <span className="text-xs text-muted-foreground/70">
              {loading ? "Checking session" : user ? "Account" : "Sign in to save and share graphs"}
            </span>
          </div>
        </div>
        {!loading && (
          user ? (
            <Button
              variant="ghost"
              size="sm"
              className="h-8 gap-1.5 text-xs text-muted-foreground hover:text-foreground"
              onClick={handleSignOut}
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              onClick={() => {
                useGraphStore.getState().setSettingsOpen(false);
                setTimeout(() => useGraphStore.getState().setAuthOpen(true), 150);
              }}
            >
              <LogIn className="h-3.5 w-3.5" />
              Sign in
            </Button>
          )
        )}
      </div>
      {!loading && user && <PasskeyPanel />}
      {!loading && user && <E2eePanel />}
      {/* Change Email: only shown to signed-in users */}
      {!loading && user && (
        <div className="rounded-2xl border border-border/50 bg-card/40 p-3.5 space-y-2.5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 border border-primary/20 text-primary">
              <Mail className="h-4 w-4" />
            </div>
            <div className="flex flex-col">
              <span className="text-xs font-medium text-foreground">Change Email</span>
              <span className="text-xs text-muted-foreground/70">
                Current: {user.email ?? "-"}
              </span>
            </div>
          </div>
          <div className="flex gap-2">
            <Input
              id="account-new-email"
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="new-you@example.com"
              autoComplete="email"
              className="h-8 text-xs"
            />
            <Button
              size="sm"
              className="h-8 gap-1.5 text-xs shrink-0"
              disabled={changingEmail || newEmail.trim().length === 0}
              onClick={handleChangeEmail}
            >
              {changingEmail && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Change
            </Button>
          </div>
        </div>
      )}


{/* Danger Zone: only shown to signed-in users */}
      {!loading && user && (
        <div className="flex items-center justify-between rounded-2xl border border-destructive/30 bg-destructive/5 p-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-destructive/10 border border-destructive/20 text-destructive">
              <Trash2 className="h-4 w-4" />
            </div>
            <div className="flex flex-col">
              <div className="flex items-center gap-1">
                <span className="text-xs font-medium text-foreground">Delete account</span>
                <Hint id="hint-delete-account" label="Delete account">
                  Schedules permanent removal in 7 days; sign in again to cancel
                </Hint>
              </div>
            </div>
          </div>
          <AlertDialog
            open={confirmOpen}
            onOpenChange={(open) => {
              setConfirmOpen(open);
              if (!open) setDeleteConfirm("");
            }}
          >
            <AlertDialogTrigger asChild>
              <Button
                variant="destructive"
                size="sm"
                className="h-8 gap-1.5 text-xs"
                disabled={deleting}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete your account?</AlertDialogTitle>
                <AlertDialogDescription>
                  Your account is scheduled for permanent deletion in 7 days. Your saved graphs,
                  watch lists, cloud connections, and any shared graphs you own are removed then.
                  Signing in again before that cancels the deletion.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <div className="space-y-1.5">
                <Label htmlFor="delete-account-confirm" className="text-xs">
                  Type <span className="font-mono text-foreground">{user?.email ?? "DELETE"}</span> to confirm
                </Label>
                <Input
                  id="delete-account-confirm"
                  className="h-8 text-xs"
                  autoComplete="off"
                  placeholder={user?.email ?? "DELETE"}
                  value={deleteConfirm}
                  onChange={(e) => setDeleteConfirm(e.target.value)}
                />
              </div>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  className="gap-1.5 bg-destructive text-white hover:bg-destructive/90"
                  disabled={
                    deleting ||
                    deleteConfirm.trim().toLowerCase() !== (user?.email ?? "DELETE").toLowerCase()
                  }
                  onClick={(e) => {
                    e.preventDefault();
                    handleDeleteAccount();
                  }}
                >
                  {deleting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {deleting ? "Deleting…" : "Delete my account"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}

    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  About tab                                                                  */
/* -------------------------------------------------------------------------- */

function AboutTab() {
  return (
    <div className="flex flex-col gap-5 py-1">
      {/* Brand Hero Card */}
        <div className="relative overflow-hidden rounded-2xl border border-border/50 bg-gradient-to-b from-card to-card/50 p-4 shadow-sm transition-[colors,transform,box-shadow]">
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-background/80 shadow-sm border border-border/40 backdrop-blur-md">
            <Logo size={28} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-semibold tracking-tight text-foreground">fewer</h3>
              <span className="rounded-full bg-accent/60 px-2 py-0.5 text-2xs font-medium text-muted-foreground border border-border/40">
                v{APP_VERSION}
              </span>
            </div>
            <p className="text-xs text-muted-foreground/80 mt-0.5">Interactive File & System Graph Visualizer</p>
          </div>
        </div>
      </div>

      <p className="text-xs leading-relaxed text-muted-foreground/90 font-normal text-pretty">
        Transform complex file systems into clear, interactive graphs. Explore, search,
        customize, and export with ease. No data is ever uploaded. Processing is completely local.
      </p>

      {/* Action Links */}
      <div className="grid grid-cols-2 gap-2.5">
        <Button
          variant="outline"
          size="sm"
          className="group h-10 gap-2 rounded-xl border-border/60 bg-card/40 hover:bg-accent/50 text-xs font-medium text-foreground transition-[colors,transform,box-shadow] hover:border-border active:scale-[0.96]"
          onClick={() => window.open("https://github.com/qvesera/fewer", "_blank", "noreferrer")}
        >
          <Github className="h-4 w-4 text-muted-foreground transition-colors group-hover:text-foreground" />
          <span>GitHub</span>
          <ExternalLink className="h-3 w-3 text-muted-foreground/40 ml-auto opacity-0 transition-opacity group-hover:opacity-100" />
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="group h-10 gap-2 rounded-xl border-border/60 bg-card/40 hover:bg-accent/50 text-xs font-medium text-foreground transition-[colors,transform,box-shadow] hover:border-border active:scale-[0.96]"
          onClick={() => window.open("https://qvesera.github.io", "_blank", "noreferrer")}
        >
          <Globe className="h-4 w-4 text-muted-foreground transition-colors group-hover:text-foreground" />
          <span>Website</span>
          <ExternalLink className="h-3 w-3 text-muted-foreground/40 ml-auto opacity-0 transition-opacity group-hover:opacity-100" />
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="col-span-2 group h-10 gap-2 rounded-xl border-border/60 bg-card/40 hover:bg-accent/50 text-xs font-medium text-foreground transition-[colors,transform,box-shadow] hover:border-border active:scale-[0.96]"
          onClick={() => window.open("https://github.com/sponsors/qvesera", "_blank", "noreferrer")}
        >
          <Heart className="h-4 w-4 text-muted-foreground transition-colors group-hover:text-foreground" />
          <span>Sponsor this project!</span>
          <ExternalLink className="h-3 w-3 text-muted-foreground/40 ml-auto opacity-0 transition-opacity group-hover:opacity-100" />
        </Button>
      </div>

      <p className="text-xs text-center text-muted-foreground/50 pt-2">
        Built with Next.js, React Flow & shadcn/ui • Released under AGPLv3 License
      </p>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Appearance tab                                                            */
/* -------------------------------------------------------------------------- */

function AppearanceTab() {
  const activeLeaf = useActiveLeaf();
  const themeModeGlobal = useGraphStore((s) => s.themeMode);
  const setThemeMode = useGraphStore((s) => s.setThemeMode);
  const tier = useGraphStore((s) => s.tier);
  const edgeStyleGlobal = useGraphStore((s) => s.edgeStyle);
  const setEdgeStyle = useGraphStore((s) => s.setEdgeStyle);
  const cornerRadius = useGraphStore((s) => s.cornerRadius);
  const setCornerRadius = useGraphStore((s) => s.setCornerRadius);
  const edgeAnimated = useGraphStore((s) => s.edgeAnimated);
  const setEdgeAnimated = useGraphStore((s) => s.setEdgeAnimated);
  const edgeStrokeStyle = useGraphStore((s) => s.edgeStrokeStyle);
  const setEdgeStrokeStyle = useGraphStore((s) => s.setEdgeStrokeStyle);
  const edgeWidth = useGraphStore((s) => s.edgeWidth);
  const setEdgeWidth = useGraphStore((s) => s.setEdgeWidth);
  const edgeAnimatedSelectedOnly = useGraphStore((s) => s.edgeAnimatedSelectedOnly);
  const setEdgeAnimatedSelectedOnly = useGraphStore((s) => s.setEdgeAnimatedSelectedOnly);
  const edgeAnimatedStrokeStyle = useGraphStore((s) => s.edgeAnimatedStrokeStyle);
  const setEdgeAnimatedStrokeStyle = useGraphStore((s) => s.setEdgeAnimatedStrokeStyle);

  const sortKey = useGraphStore((s) => s.sortKey);
  const sortDir = useGraphStore((s) => s.sortDir);
  const setSortKey = useGraphStore((s) => s.setSortKey);
  const setSortDir = useGraphStore((s) => s.setSortDir);


  const edgeStyleOptions = useMemo(() => [
    { value: "curved" as EdgeStyle, label: "Curved" },
    { value: "straight" as EdgeStyle, label: "Straight" },
    { value: "angled" as EdgeStyle, label: "Angled" },
  ], []);

  const strokeOptions = useMemo(() => strokeStyleOptions(edgeAnimated), [edgeAnimated]);

  return (
    <div className="flex flex-col gap-5 py-1">
      <div className="space-y-2.5">
        <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground/70">
          Theme Preferences
        </Label>
        <div className="grid grid-cols-3 gap-2.5">
          {themeModeOptions(can("customTheme", tier)).map((mode) => {
            const Icon = mode === "light" ? Sun : mode === "dark" ? Moon : Palette;
            const active = themeModeGlobal === mode;
            return (
              <button
                key={mode}
                onClick={() => {
                  if (mode === "custom") {
                    // Close settings dialog and open the theme editor dialog
                    useGraphStore.getState().setSettingsOpen(false);
                    setTimeout(() => {
                      useGraphStore.getState().setThemeMode("custom");
                      useGraphStore.getState().setThemeEditorOpen(true);
                    }, 150);
                  } else {
                    // Close theme editor dialog when switching to light/dark
                    useGraphStore.getState().setThemeEditorOpen(false);
                    setThemeMode(mode);
                  }
                }}
                className={cn(
                  "relative flex flex-col items-center justify-center gap-2 rounded-xl border p-3 transition-[colors,transform,box-shadow] duration-200 outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.96]",
                  active
                    ? "border-primary/50 bg-primary/5 text-primary shadow-sm font-medium"
                    : "border-border/50 bg-card/30 hover:bg-accent/40 hover:border-border text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className={cn("h-4 w-4 transition-transform group-hover:scale-110", active && "text-primary")} />
                <span className="text-xs capitalize">{mode}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-2.5">
        <div className="flex items-center gap-2">
          <Spline className="h-3.5 w-3.5 text-muted-foreground/70" />
          <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground/70">
            Connection Styling
          </Label>
        </div>
        <div className="flex flex-col gap-4 rounded-2xl border border-border/50 bg-card/30 p-4 shadow-sm">
          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-muted-foreground">Style</Label>
            <SlidingToggle
              options={edgeStyleOptions}
              value={activeLeaf?.resolved.edgeStyle ?? edgeStyleGlobal}
              onValueChange={(v) => { if (activeLeaf) useGraphStore.getState().updateViewSettings(activeLeaf.leafId, { edgeStyle: v as EdgeStyle }); else setEdgeStyle(v as EdgeStyle); }}
            />
          </div>

          {can("edgeMotion", tier) && (
            <div className="flex flex-col gap-4 border-t border-border/30 pt-4">
              {(activeLeaf?.resolved.edgeStyle ?? edgeStyleGlobal) === "angled" && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-medium text-muted-foreground">Corner Radius</Label>
                    <span className="text-xs font-mono tabular-nums text-foreground/80"><EditableNumber value={cornerRadius} onCommit={(v) => setCornerRadius(v)} unit="px" /></span>
                  </div>
                  <Slider
                    value={[cornerRadius]}
                    onValueChange={([v]) => setCornerRadius(v)}
                    min={0}
                    max={20}
                    step={1}
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-muted-foreground">Motion</Label>
                <SlidingToggle
                  options={[
                    { value: "static" as const, label: "Static" },
                    { value: "animated" as const, label: "Animated" },
                  ]}
                  value={edgeAnimated ? "animated" : "static"}
                  onValueChange={(v) => setEdgeAnimated(v === "animated")}
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-muted-foreground">Pattern</Label>
                <SlidingToggle
                  options={strokeOptions}
                  value={edgeStrokeStyle}
                  onValueChange={(v) => setEdgeStrokeStyle(v as EdgeStrokeStyle)}
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-medium text-muted-foreground">Line Thickness</Label>
                  <span className="text-xs font-mono tabular-nums text-foreground/80"><EditableNumber value={edgeWidth} onCommit={(v) => setEdgeWidth(v)} unit="px" /></span>
                </div>
                <Slider
                  value={[edgeWidth]}
                  onValueChange={([v]) => setEdgeWidth(v)}
                  min={0.5}
                  max={6}
                  step={0.25}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="space-y-2.5">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-3.5 w-3.5 text-muted-foreground/70" />
          <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground/70">
            Sibling Sort
          </Label>
          <span className="ml-auto flex items-center">
            <Hint id="hint-sibling-sort" label="Sibling Sort">
              Controls how siblings are ordered within each folder. Sort keys apply
              recursively and re-layout the whole graph immediately; the new order is
              saved with your other preferences and remembered next time you open the
              app (it does not travel with a saved graph). Folder size uses the value
              recorded when the graph was imported; if a folder's size wasn't reported,
              it sorts last in ascending order.
            </Hint>
          </span>
        </div>
        <div className="flex flex-col gap-4 rounded-2xl border border-border/50 bg-card/30 p-4 shadow-sm">
          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-muted-foreground">Order by</Label>
            <SlidingToggle
              options={[
                { value: "name" as const, label: "Name" },
                { value: "size" as const, label: "Size" },
                { value: "type" as const, label: "Type" },
                { value: "tag" as const, label: "Tag" },
              ]}
              value={sortKey}
              onValueChange={(v) => setSortKey(v as SortKey)}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-muted-foreground">Direction</Label>
            <SlidingToggle
              options={[
                { value: "asc" as const, label: "Ascending" },
                { value: "desc" as const, label: "Descending" },
              ]}
              value={sortDir}
              onValueChange={(v) => setSortDir(v as SortDir)}
            />
          </div>
        </div>
      </div>

      {can("edgeMotion", tier) && (
        <div className="space-y-2.5">
          <div className="flex items-center gap-2">
            <Zap className="h-3.5 w-3.5 text-muted-foreground/70" />
            <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground/70">
              Connection Motion
            </Label>
            <span className="ml-auto flex items-center">
              <Hint id="hint-connection-motion" label="Connection Motion">
                {edgeAnimatedSelectedOnly
                  ? "Only the connections along the selected cards' path to the root animate, in the chosen dashed/dotted pattern. All other connections follow the Connection Styling controls above."
                  : "Turn this on to animate just the selection path; every other connection follows the Connection Styling controls above."}
              </Hint>
            </span>
          </div>
          <div className="flex flex-col gap-4 rounded-2xl border border-border/50 bg-card/30 p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <Label
              className="text-xs font-medium text-foreground"
              htmlFor="edge-motion-selected-toggle"
            >
              Animate Selected Connections Only
            </Label>
            <Switch
              id="edge-motion-selected-toggle"
              checked={edgeAnimatedSelectedOnly}
              onCheckedChange={setEdgeAnimatedSelectedOnly}
            />
          </div>
          {edgeAnimatedSelectedOnly && (
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-muted-foreground">
                Selected Connection Pattern
              </Label>
              <SlidingToggle
                options={[
                  { value: "dashed" as const, label: "Dashed" },
                  { value: "dotted" as const, label: "Dotted" },
                ]}
                value={edgeAnimatedStrokeStyle}
                onValueChange={(v) => setEdgeAnimatedStrokeStyle(v as EdgeStrokeStyle)}
              />
            </div>
          )}
        </div>
      </div>
      )}

      <div className="space-y-2.5">
        <div className="flex items-center gap-2">
          <MinimapIcon className="h-3.5 w-3.5 text-muted-foreground/70" />
          <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground/70">
            Minimap
          </Label>
        </div>
        <div className="rounded-2xl border border-border/50 bg-card/30 p-4 shadow-sm">
          <MinimapControls />
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Accessibility tab (T-215 / #514)                                           */
/* -------------------------------------------------------------------------- */

/** One switch row: label + info tip + switch, with the label wired to the
 *  control (`htmlFor`/`id` derived from the text). */
function A11yRow({
  label,
  hint,
  checked,
  onCheckedChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
}) {
  const id = `a11y-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <div className="flex min-w-0 items-center gap-2">
        <Label htmlFor={id} className="cursor-pointer text-xs font-medium text-foreground">
          {label}
        </Label>
        <Hint id={`${id}-hint`} label={label}>
          {hint}
        </Hint>
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  );
}

/** A titled card of switch rows, matching the section style used elsewhere in
 *  this dialog (icon + uppercase label over a rounded panel). */
function A11ySection({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2">
        <span className="text-muted-foreground/70 [&_svg]:h-3.5 [&_svg]:w-3.5">{icon}</span>
        <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground/70">{title}</Label>
      </div>
      <div className="divide-y divide-border/30 rounded-2xl border border-border/50 bg-card/30 px-4 py-1 shadow-sm">
        {children}
      </div>
    </div>
  );
}

function AccessibilityTab() {
  const a11y = useGraphStore((s) => s.a11y);
  const setA11y = useGraphStore((s) => s.setA11y);
  const uiScale = useGraphStore((s) => s.uiScale);
  const setUiScale = useGraphStore((s) => s.setUiScale);

  return (
    <div className="flex flex-col gap-5 py-1">
      {/* Interface scale lives here rather than in Appearance: it is about
          legibility, and this tab is where legibility settings belong. */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-2">
          <Type className="h-3.5 w-3.5 text-muted-foreground/70" />
          <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground/70">
            Interface Scale
          </Label>
          <span className="ml-auto flex items-center">
            <Hint id="hint-interface-scale" label="Interface Scale">
              One multiplier for the whole interface: text, spacing, icons and corner radii scale together, so nothing
              clips when the type grows. Auto follows your window width. The choice is saved to your account.
            </Hint>
          </span>
        </div>
        <div className="rounded-2xl border border-border/50 bg-card/30 p-4 shadow-sm">
          <SlidingToggle
            options={UI_SCALE_OPTIONS.map(({ value, label }) => ({ value, label }))}
            value={uiScaleValue(uiScale)}
            onValueChange={(v) => setUiScale(uiScaleFromValue(v))}
          />
          <p className="text-xs text-muted-foreground/70 pt-3">
            {uiScale === null
              ? "Auto: 100% under 2000px wide, 112% from 2000px, 125% from 3000px."
              : `${Math.round(uiScale * 100)}%: applied everywhere, on every screen size.`}
          </p>
        </div>
      </div>

      <A11ySection icon={<Contrast />} title="Vision">
        <A11yRow
          label="High contrast"
          hint="Hardens borders, muted text and card sub-lines so text stands apart from its surface. Your OS 'increased contrast' preference turns this on by itself."
          checked={a11y.highContrast}
          onCheckedChange={(v) => setA11y({ highContrast: v })}
        />
        <A11yRow
          label="Solid surfaces"
          hint="Removes the blur and translucency behind dialogs, menus and panels, so nothing behind the text moves while you read it."
          checked={a11y.solidSurfaces}
          onCheckedChange={(v) => setA11y({ solidSurfaces: v })}
        />
      </A11ySection>

      <A11ySection icon={<Palette />} title="Colour vision">
        <A11yRow
          label="Colour-blind-safe tag palette"
          hint="Paints tags from hues separated for red-green and blue-yellow colour vision instead of the default rainbow, which collapses for dichromatic viewers."
          checked={a11y.colorBlindSafe}
          onCheckedChange={(v) => setA11y({ colorBlindSafe: v })}
        />
        <A11yRow
          label="Show tag initials"
          hint="Each tag carries its first letter as well as its colour, so tags stay tellable apart with no colour information at all."
          checked={a11y.tagInitials}
          onCheckedChange={(v) => setA11y({ tagInitials: v })}
        />
      </A11ySection>

      <A11ySection icon={<Zap />} title="Motion">
        <A11yRow
          label="Reduce motion"
          hint="Stops animations (marching edges, node entrances, transitions) whether or not your system asks for reduced motion."
          checked={a11y.reduceMotion}
          onCheckedChange={(v) => setA11y({ reduceMotion: v })}
        />
      </A11ySection>

      <A11ySection icon={<Mouse />} title="Pointer & focus">
        <A11yRow
          label="Larger hit targets"
          hint="Raises the button height floor and widens the invisible hit area around small controls."
          checked={a11y.largeTargets}
          onCheckedChange={(v) => setA11y({ largeTargets: v })}
        />
        <A11yRow
          label="Stronger focus ring"
          hint="Heavier focus outline, shown on click as well as when tabbing, so the focused control is never ambiguous."
          checked={a11y.strongFocus}
          onCheckedChange={(v) => setA11y({ strongFocus: v })}
        />
      </A11ySection>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Minimap controls                                                          */
/* -------------------------------------------------------------------------- */

function MinimapControls() {
  const showMiniMap = useGraphStore((s) => s.showMiniMap);
  const setShowMiniMap = useGraphStore((s) => s.setShowMiniMap);
  const miniMapPosition = useGraphStore((s) => s.miniMapPosition);
  const setMiniMapPosition = useGraphStore((s) => s.setMiniMapPosition);
  const miniMapSize = useGraphStore((s) => s.miniMapSize);
  const setMiniMapSize = useGraphStore((s) => s.setMiniMapSize);
  const miniMapX = useGraphStore((s) => s.miniMapX);
  const setMiniMapX = useGraphStore((s) => s.setMiniMapX);
  const miniMapY = useGraphStore((s) => s.miniMapY);
  const setMiniMapY = useGraphStore((s) => s.setMiniMapY);
  const canvasSize = useGraphStore((s) => s.canvasSize);

  // Slider bounds track the live canvas size (never an arbitrary cap): the max
  // keeps the minimap fully on-canvas (canvas size minus the minimap itself),
  // with a floor so the slider stays usable before/if the canvas isn't measured.
  const { maxX, maxY } = minimapBounds(canvasSize, miniMapSize);

  const positions = [
    { value: "top-left", label: "Top Left" },
    { value: "top-right", label: "Top Right" },
    { value: "bottom-left", label: "Bottom Left" },
    { value: "bottom-right", label: "Bottom Right" },
    { value: "custom", label: "Custom" },
  ] as const;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <Label className="text-xs font-medium text-foreground">Enable Minimap</Label>
        <Switch checked={showMiniMap} onCheckedChange={setShowMiniMap} />
      </div>

      {showMiniMap && (
        <>
          <div className="space-y-2">
            <div className="flex items-center gap-1">
              <Label className="text-xs text-muted-foreground font-medium">Position</Label>
              <Hint id="hint-minimap-position" label="Position">
                Custom position is pinned in place and only moves when you adjust the
                X / Y sliders above.
              </Hint>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {positions.map((pos) => {
                const active = miniMapPosition === pos.value;
                return (
                  <button
                    key={pos.value}
                    onClick={() => setMiniMapPosition(pos.value)}
                    className={cn(
                      "rounded-lg border px-2.5 py-1.5 text-xs text-center transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active
                        ? "border-primary/40 bg-primary/10 text-primary font-medium"
                        : "border-border/50 hover:bg-accent/40 text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {pos.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between">
              <Label className="text-xs text-muted-foreground font-medium">Size</Label>
              <span className="text-xs font-mono tabular-nums text-foreground/80"><EditableNumber value={miniMapSize} onCommit={(v) => setMiniMapSize(v)} unit="px" /></span>
            </div>
            <Slider
              value={[miniMapSize]}
              onValueChange={([v]) => setMiniMapSize(v)}
              min={80}
              max={300}
              step={10}
            />
          </div>

          {miniMapPosition === "custom" && (
            <>
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between">
                  <Label className="text-xs text-muted-foreground font-medium">X Position</Label>
                  <span className="text-xs font-mono tabular-nums text-foreground/80"><EditableNumber value={miniMapX} onCommit={(v) => setMiniMapX(v)} unit="px" /></span>
                </div>
                <Slider
                  value={[miniMapX]}
                  onValueChange={([v]) => setMiniMapX(v)}
                  min={0}
                  max={maxX}
                  step={5}
                />
              </div>
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between">
                  <Label className="text-xs text-muted-foreground font-medium">Y Position</Label>
                  <span className="text-xs font-mono tabular-nums text-foreground/80"><EditableNumber value={miniMapY} onCommit={(v) => setMiniMapY(v)} unit="px" /></span>
                </div>
                <Slider
                  value={[miniMapY]}
                  onValueChange={([v]) => setMiniMapY(v)}
                  min={0}
                  max={maxY}
                  step={5}
                />
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Advanced tab                                                              */
/* -------------------------------------------------------------------------- */

function AdvancedTab() {
  const isMobile = useIsMobile();
  const nodeWidth = useGraphStore((s) => s.nodeWidth);
  const nodeHeight = useGraphStore((s) => s.nodeHeight);
  const setNodeDimensions = useGraphStore((s) => s.setNodeDimensions);
  const tier = useGraphStore((s) => s.tier);
  const scrollAction = useGraphStore((s) => s.scrollAction);
  const setScrollAction = useGraphStore((s) => s.setScrollAction);
  const maxDisplayDepth = useGraphStore((s) => s.maxDisplayDepth);
  const setMaxDisplayDepth = useGraphStore((s) => s.setMaxDisplayDepth);
  const autoHideThreshold = useGraphStore((s) => s.autoHideThreshold);
  const setAutoHideThreshold = useGraphStore((s) => s.setAutoHideThreshold);
  const shynessScale = useGraphStore((s) => s.shynessScale);
  const setShynessScale = useGraphStore((s) => s.setShynessScale);
  const autoRelayout = useGraphStore((s) => s.autoRelayout);
  const setAutoRelayout = useGraphStore((s) => s.setAutoRelayout);
  const diskUsageSizing = useGraphStore((s) => s.diskUsageSizing);
  const setDiskUsageSizing = useGraphStore((s) => s.setDiskUsageSizing);
  const hasSizes = useGraphStore((s) => hasDiskSizes(s.nodes));

  // Crown-shyness slider: local value for live drag preview; the store commit
  // happens on drag release (or when a custom value is typed). No auto-relayout
  // of shared positions: the main canvas picks the new intensity up on the next
  // explicit Organize, while per-view canvases that derive their own layout react
  // immediately (see the derived layout in GraphCanvas).
  const [shynessPreview, setShynessPreview] = useState(shynessScale);
  useEffect(() => setShynessPreview(shynessScale), [shynessScale]);

  return (
    <div className="flex flex-col gap-5 py-1">
      {can("nodeMetrics", tier) && (
        <div className="flex flex-col gap-4 rounded-2xl border border-border/50 bg-card/30 p-4 shadow-sm">
          <div className="flex items-center gap-2 border-b border-border/30 pb-2.5">
            <SlidersHorizontal className="h-3.5 w-3.5 text-primary" />
            <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground/80">
              Layout Policy
            </Label>
            <span className="ml-auto flex items-center">
              <Hint id="hint-layout-policy" label="Layout Policy">
                Max Depth and Auto-hide apply immediately. Crown Shyness re-runs the
                layout as soon as you release the slider (or commit a typed value).
                Changing it clears the current view's manual card positions, since those
                were spaced for the old intensity. Organize and Sort always re-flow,
                whatever Auto-relayout is set to.
              </Hint>
            </span>
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1">
                <Label className="text-xs font-medium text-foreground">Max Depth</Label>
                <Hint id="hint-max-depth" label="Max Depth">
                  Hide cards deeper than this level.
                </Hint>
              </div>
              <span className="text-xs font-mono tabular-nums text-foreground/80">
                <EditableNumber value={maxDisplayDepth} onCommit={(v) => setMaxDisplayDepth(v)} labelFn={(v) => (v === 0 ? "Unlimited" : `${v} lvl`)} />
              </span>
            </div>
            <Slider
              value={[maxDisplayDepth]}
              onValueChange={([v]) => setMaxDisplayDepth(v)}
              min={0}
              max={10}
              step={1}
            />
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1">
                <Label className="text-xs font-medium text-foreground">Auto-hide Limit</Label>
                <Hint id="hint-auto-hide" label="Auto-hide Limit">
                  Each folder shows its first N items (in sort order); the rest go to Hidden Cards.
                </Hint>
              </div>
              <span className="text-xs font-mono tabular-nums text-foreground/80"><EditableNumber value={autoHideThreshold} onCommit={(v) => setAutoHideThreshold(v)} unit=" items" /></span>
            </div>
            <Slider
              value={[autoHideThreshold]}
              onValueChange={([v]) => setAutoHideThreshold(v)}
              min={2}
              max={100}
              step={1}
            />
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1">
                <Label className="text-xs font-medium text-foreground">Crown Shyness</Label>
                <Hint id="hint-crown-shyness" label="Crown Shyness">
                  Extra spacing between sibling branches, with wider gaps around larger,
                  deeper branch clusters. 0 disables it, 1 is the usual spacing, and the
                  response curves upward from there: 2 is clearly looser and 3 opens the
                  tree right up, which is as loose as the layout gets.
                </Hint>
              </div>
              <span className="text-xs font-mono tabular-nums text-foreground/80">
                <EditableNumber value={shynessPreview} onCommit={(v) => setShynessScale(v)} labelFn={(v) => `${v.toFixed(1)}×`} />
              </span>
            </div>
            <Slider
              value={[shynessPreview]}
              onValueChange={([v]) => setShynessPreview(v)}
              onValueCommit={([v]) => setShynessScale(v)}
              min={0}
              max={3}
              step={0.1}
              aria-label="Crown shyness intensity"
            />
          </div>
          <div className="flex items-center justify-between gap-4">
            <Label className="min-w-0 text-xs font-medium text-foreground">Auto-relayout</Label>
            <div className="flex shrink-0 items-center gap-2">
              <Switch
                checked={autoRelayout}
                onCheckedChange={setAutoRelayout}
                aria-label="Auto-relayout"
                aria-describedby="hint-auto-relayout"
              />
              <Hint id="hint-auto-relayout" label="Auto-relayout">
                Re-flow the tree when you hide or show cards and collapse folders. Turn
                this off to keep the current arrangement through those actions, and
                re-flow when you choose.
              </Hint>
            </div>
          </div>
        </div>
      )}

      {!isMobile && (
        <div className="flex flex-col gap-4 rounded-2xl border border-border/50 bg-card/30 p-4 shadow-sm">
          <div className="flex items-center gap-2 border-b border-border/30 pb-2.5">
            <Mouse className="h-3.5 w-3.5 text-primary" />
            <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground/80">
              Canvas Navigation
            </Label>
            <span className="ml-auto flex items-center">
              <Hint id="hint-canvas-nav" label="Canvas Navigation">
                {scrollAction === "zoom"
                  ? "The mouse wheel zooms the canvas directly; hold Ctrl (⌘) and scroll to pan."
                  : "The mouse wheel pans the canvas vertically; hold Ctrl (⌘) and scroll to zoom."}
              </Hint>
            </span>
          </div>
          <div className="flex items-center justify-between">
            <Label className="text-xs font-medium text-foreground">Scroll to Zoom</Label>
            <Switch
              checked={scrollAction === "zoom"}
              onCheckedChange={(zoom) => setScrollAction(zoom ? "zoom" : "pan")}
              aria-label="Scroll to Zoom"
              aria-describedby="hint-canvas-nav"
            />
          </div>
        </div>
      )}

      {can("nodeMetrics", tier) && (
        <div className="flex flex-col gap-4 rounded-2xl border border-border/50 bg-card/30 p-4 shadow-sm">
          <div className="flex items-center gap-2 border-b border-border/30 pb-2.5">
            <Maximize2 className="h-3.5 w-3.5 text-primary" />
            <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground/80">
              Card Metrics
            </Label>
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs text-muted-foreground font-normal">Width</Label>
              <span className="text-xs font-mono tabular-nums font-medium text-foreground"><EditableNumber value={nodeWidth} onCommit={(v) => setNodeDimensions(v, nodeHeight)} unit="px" /></span>
            </div>
            <Slider
              value={[nodeWidth]}
              onValueChange={([v]) => setNodeDimensions(v, nodeHeight)}
              min={120}
              max={400}
              step={10}
            />
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs text-muted-foreground font-normal">Height</Label>
              <span className="text-xs font-mono tabular-nums font-medium text-foreground"><EditableNumber value={nodeHeight} onCommit={(v) => setNodeDimensions(nodeWidth, v)} unit="px" /></span>
            </div>
            <Slider
              value={[nodeHeight]}
              onValueChange={([v]) => setNodeDimensions(nodeWidth, v)}
              min={40}
              max={300}
              step={5}
            />
          </div>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-1">
              <Label htmlFor="setting-disk-usage-sizing" className="text-xs font-medium text-foreground">
                Size cards by disk usage
              </Label>
              <Hint id="hint-disk-usage" label="Size cards by disk usage">
                Folder cards grow with the bytes underneath them (area-proportional, 0.75x to
                1.75x) and their footer names the total. Needs file sizes: a folder, archive or
                public-index import.
              </Hint>
            </div>
            <Switch
              id="setting-disk-usage-sizing"
              checked={!!diskUsageSizing}
              disabled={!hasSizes}
              onCheckedChange={(v) => setDiskUsageSizing(v)}
              aria-label="Size cards by disk usage"
              aria-describedby="hint-disk-usage"
              className="shrink-0"
            />
          </div>
        </div>
      )}

    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Cloud tab                                                                 */
/* -------------------------------------------------------------------------- */

function CloudTab() {
  const tier = useGraphStore((s) => s.tier);

  const handleBrowse = () => {
    useGraphStore.getState().setSettingsOpen(false);
    setTimeout(() => window.dispatchEvent(new Event("fewer-cloud-browse")), 200);
  };

  const handleRequireAuth = () => {
    useGraphStore.getState().setSettingsOpen(false);
    setTimeout(() => useGraphStore.getState().setAuthOpen(true), 150);
  };

  if (tier === "guest") {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-border/50 bg-card/30 p-6 text-center">
        <Cloud className="h-6 w-6 text-primary/70" />
        <p className="text-xs leading-relaxed text-muted-foreground">
          Link Google Drive, OneDrive, SharePoint, GitHub, and Azure to browse and visualize cloud folders.
        </p>
        <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={handleRequireAuth}>
          <LogIn className="h-3.5 w-3.5" />
          Sign in to link accounts
        </Button>
      </div>
    );
  }

  return <CloudPanel onRequireAuth={handleRequireAuth} onBrowse={handleBrowse} />;
}

/* -------------------------------------------------------------------------- */
/*  Help tab                                                                  */
/* -------------------------------------------------------------------------- */

function HelpTab() {
  const setShortcutsOpen = useGraphStore((s) => s.setShortcutsOpen);
  const setBugReportOpen = useGraphStore((s) => s.setBugReportOpen);
  const { toast } = useToast();

  const handleExportSettings = () => {
    // T-105: snapshot every Fewer localStorage entry (settings, themes, license)
    // as JSON: backup on the web, and the attachment to send with a bug report.
    const snapshot = collectSettingsExport({
      keys: Object.keys(localStorage),
      read: (key) => localStorage.getItem(key),
    });
    const filename = settingsExportFilename(Date.now());
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast({
      title: "Settings exported",
      description: `${Object.keys(snapshot.entries).length} entries saved as ${filename}.`,
    });
  };

  const handleRestartTutorial = () => {
    useGraphStore.getState().setSettingsOpen(false);
    useGraphStore.getState().resetTutorial();
    // Wait for the settings dialog's exit animation to finish so its overlay
    // doesn't keep capturing clicks on top of the tutorial.
    setTimeout(() => {
      window.dispatchEvent(new Event("fewer-restart-tutorial"));
    }, 200);
  };

  const handleOpenGoals = () => {
    useGraphStore.getState().setSettingsOpen(false);
    // Same exit-animation wait as the restart path above.
    setTimeout(() => {
      window.dispatchEvent(new Event(FEWER_OPEN_TUTORIAL_GOALS));
    }, 200);
  };

  const learnActions = [
    { label: "Restart Interactive Tutorial", icon: RefreshCw, onClick: handleRestartTutorial },
    { label: "What else I can do", icon: Sparkles, onClick: handleOpenGoals },
    { label: "Blog", icon: Newspaper, onClick: () => window.open("/blog", "_blank", "noreferrer") },
    {
      label: "Documentation",
      icon: BookOpen,
      onClick: () => window.open("/docs", "_blank", "noreferrer"),
    },
  ];

  const supportActions = [
    { label: "Keyboard Shortcuts", icon: Keyboard, onClick: () => setShortcutsOpen(true) },
    { label: "Report an Issue", icon: Bug, onClick: () => setBugReportOpen(true) },
    // T-105: settings snapshot for backup / bug-report attachments.
    { label: "Export Settings", icon: Download, onClick: handleExportSettings },
    { label: "GitHub Issues", icon: HelpCircle, onClick: () => window.open("https://github.com/qvesera/fewer/issues", "_blank", "noreferrer") },
  ];

  const renderActions = (actions: typeof learnActions) => (
    <div className="flex flex-col gap-2">
      {actions.map((item, idx) => (
        <Button
          key={idx}
          variant="ghost"
          size="default"
          className="group justify-between h-11 px-3.5 rounded-xl border border-border/30 bg-card/20 hover:bg-accent/50 hover:border-border/60 text-xs font-normal text-foreground transition-[colors,transform,border-color] active:scale-[0.96]"
          onClick={item.onClick}
        >
          <div className="flex items-center gap-3">
            <item.icon className="h-4 w-4 text-muted-foreground transition-colors group-hover:text-foreground" />
            <span>{item.label}</span>
          </div>
          <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/40 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
        </Button>
      ))}
    </div>
  );

  return (
    <div className="flex flex-col gap-5 py-1">
      <div className="space-y-2.5">
        <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground/70">
          Learn
        </Label>
        {renderActions(learnActions)}
      </div>
      <div className="space-y-2.5">
        <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground/70">
          Support
        </Label>
        {renderActions(supportActions)}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Settings dialog shell                                                     */
/* -------------------------------------------------------------------------- */

export function SettingsDialog() {
  const settingsOpen = useGraphStore((s) => s.settingsOpen);
  const setSettingsOpen = useGraphStore((s) => s.setSettingsOpen);
  const tier = useGraphStore((s) => s.tier);
  const [tab, setTab] = useState("appearance");
  const [query, setQuery] = useState("");
  const advancedModeEnabled = useGraphStore((s) => s.advancedModeEnabled);
  const isMobile = useIsMobile();
  // The Advanced tab is empty for non-Pro mobile users: Layout Policy +
  // Node Metrics are Pro-tier and the Scroll to Zoom card is desktop-only.
  const tabs = visibleTabs({ tier, isMobile, advancedMode: advancedModeEnabled });
  const showAdvancedTab = tabs.includes("advanced");

  // Open straight to the Account (profile) tab when the share/gallery flow asks
  // the user to fill in their name + username before publishing to the gallery.
  useEffect(() => {
    const onOpenAccount = () => {
      setSettingsOpen(true);
      setTab("account");
    };
    window.addEventListener("fewer-open-settings-account", onOpenAccount);
    return () => window.removeEventListener("fewer-open-settings-account", onOpenAccount);
  }, []);

  // Search across the settings a person would look for, limited to the tabs
  // this viewer can see (T-436). An empty query leaves the normal tabs alone.
  const results = useMemo(() => searchSettings(query, tabs), [query, tabs]);
  const searching = query.trim().length > 0;

  return (
    <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
      {/* Width matches the Import dialog: DialogContent's base supplies
          w-full + max-w-[calc(100%-2rem)], and sm:max-w-xl (36rem) caps it
          exactly where Import is capped (Import passes that same sm:max-w-xl,
          overriding the base sm:max-w-lg). The tab strip is deliberately wider
          than the dialog (up to eight tabs ≈820px of content in a ~526px strip)
          so it scrolls horizontally on wheel (onWheel below), gliding smoothly
          behind a hidden scrollbar. rem-based so it scales with --ui-scale
          alongside the labels (T-238). */}
      <DialogContent dialogTitle="Settings" dialogIcon={<Settings className="h-3.5 w-3.5" />} className="max-w-[calc(100%-2rem)] sm:max-w-xl h-[36.875rem] max-h-[85vh] overflow-hidden flex flex-col gap-0 p-0 rounded-2xl border-border/60 bg-background/95 backdrop-blur-xl shadow-2xl">
        <DialogHeader className="shrink-0 p-6 pb-4 border-b border-border/40">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 border border-primary/20 text-primary">
              <Settings className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
               <DialogTitle className="text-base font-semibold tracking-tight text-balance">Settings</DialogTitle>
               <DialogDescription className="text-xs text-muted-foreground/80 mt-0.5 text-pretty">
                Manage visual themes, graph metrics, and application preferences
              </DialogDescription>
            </div>
            {/* Find a setting by name instead of guessing a tab (T-436). One
                field: it sits beside the title and wraps under it on a phone. */}
            <div className="relative order-last w-full shrink-0 sm:order-none sm:w-48">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground/70" />
              <Input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Find a setting"
                aria-label="Find a setting"
                className="h-9 w-full pl-8 text-xs sm:h-8"
              />
            </div>
          </div>
        </DialogHeader>

        <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
          <div className="px-6 pt-3 pb-2 border-b border-border/30 bg-muted/10">
            {/* Every tab is on screen: the strip wraps into a grid instead of
                scrolling sideways behind a hidden scrollbar (T-436). */}
            <TabsList className="grid w-full h-auto grid-cols-2 sm:grid-cols-3 gap-1 bg-transparent p-0">
              {tabs.map((id) => {
                const { label, Icon } = TAB_META[id];
                return (
                  <TabsTrigger
                    key={id}
                    value={id}
                    className="h-9 justify-start gap-1.5 rounded-lg px-3 text-xs shrink-0 data-[state=active]:bg-background data-[state=active]:shadow-sm data-[state=active]:text-foreground"
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{label}</span>
                  </TabsTrigger>
                );
              })}
            </TabsList>
          </div>

          <DialogBody>
            {searching ? (
              <div className="space-y-1" aria-live="polite">
                <p className="px-1 pb-1 text-2xs text-muted-foreground">
                  {results.length === 0
                    ? "No setting matches that."
                    : `${results.length} setting${results.length === 1 ? "" : "s"}`}
                </p>
                {results.map((entry) => (
                  <button
                    key={`${entry.tab}:${entry.label}`}
                    type="button"
                    onClick={() => {
                      setTab(entry.tab);
                      setQuery("");
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-xs transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                    <span className="shrink-0 text-2xs text-muted-foreground">
                      {TAB_META[entry.tab].label}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              tabs.map((id) => (
                <TabsContent key={id} value={id} className="m-0">
                  {id === "account" && <AccountTab />}
                  {id === "about" && <AboutTab />}
                  {id === "appearance" && <AppearanceTab />}
                  {id === "accessibility" && <AccessibilityTab />}
                  {id === "watched" && <WatchedIndexesPanel />}
                  {id === "cloud" && <CloudTab />}
                  {id === "advanced" && <AdvancedTab />}
                  {id === "help" && <HelpTab />}
                </TabsContent>
              ))
            )}
          </DialogBody>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}