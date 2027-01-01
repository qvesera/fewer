"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Search, Bell, Settings, LogIn, LogOut, ChevronRight, FolderOpen, CreditCard, Loader2, CircleHelp } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useGraphStore } from "@/store/graphStore";
import { useToast } from "@/hooks/use-toast";
import { useBilling } from "@/hooks/use-billing";
import { Logo } from "./Logo";
import { cloudFeature } from "@/lib/fewer/features";
import { useAuth } from "@/hooks/use-auth";
import { useProfile, userDisplayName, initialsOf } from "@/hooks/use-profile";
import { getBrowserSupabase } from "@/lib/supabase";
import { isMac } from "@/lib/fewer/platform";
import { FEWER_OPEN_TUTORIAL_GOALS } from "@/lib/fewer/tutorial";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface GlobalNavbarProps {
  onToggleNotifications?: () => void;
  onOpenAuth?: () => void;
}

export function GlobalNavbar({ onToggleNotifications, onOpenAuth }: GlobalNavbarProps) {
  const { history, unreadCount, clearUnread } = useToast();
  const setSearchOpen = useGraphStore((s) => s.setSearchOpen);
  const setSettingsOpen = useGraphStore((s) => s.setSettingsOpen);
  const setSidebarOpen = useGraphStore((s) => s.setSidebarOpen);
  const triggerSavedGraphsExpand = useGraphStore((s) => s.triggerSavedGraphsExpand);
  const { user, loading } = useAuth();
  const { toast } = useToast();
  const profile = useProfile();
  const displayName = userDisplayName(profile, user);
  const initials = initialsOf(displayName || user?.email || "");
  const avatarUrl = user?.user_metadata?.avatar_url;
  const BILLING_UI = process.env.NEXT_PUBLIC_BILLING_ENABLED === "true";
  const { loading: billingBusy, startCheckout, openPortal } = useBilling();

  const handleBilling = async (fn: () => Promise<boolean>) => {
    try { await fn(); } catch (err) {
      toast({ title: "Billing unavailable", description: err instanceof Error ? err.message : undefined, variant: "destructive" });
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


  return (
    <div className="relative w-full flex items-center justify-between gap-4 border-b border-border/40 bg-background/95 px-4 py-2.5">
      {/* Brand Group: links home on the web. Restored (T-209), the desktop
          split-out (#448) meant to drop the shell variant of this block and
          removed the whole ternary, web branch included. */}
      <Link
        href={process.env.NEXT_PUBLIC_HOME_URL || "/"}
        className="z-10 flex items-center gap-2 rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        aria-label="Fewer home"
      >
        <Logo showText />
      </Link>
      {/* One search surface: the launcher itself (T-344). The field here is a
          trigger, because the palette owns the query, the dimming and the chips. */}
      <div className="absolute left-1/2 -translate-x-1/2 w-full max-w-md hidden sm:block z-20">
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          title="Filter cards on the canvas, or press Ctrl+K to launch an action"
          data-tutorial="palette"
          className="relative flex w-full items-center gap-2 rounded-lg border border-border/50 bg-muted/40 py-1.5 pl-9 pr-2.5 text-left text-xs text-muted-foreground transition-all hover:border-orange-500/40 hover:bg-background focus:outline-none focus-visible:border-orange-500/60 focus-visible:ring-1 focus-visible:ring-primary"
        >
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground/80" />
          <span className="truncate">Search cards and actions…</span>
          <kbd className="ml-auto shrink-0 rounded border border-border/60 bg-muted/60 px-1 font-mono text-2xs text-muted-foreground/80">
            {isMac() ? "⌘F" : "Ctrl F"}
          </kbd>
        </button>
      </div>
      
      {/* System Actions Utility Cluster */}
      <div className="z-10 flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 sm:hidden text-muted-foreground min-hit"
            onClick={() => setSearchOpen(true)}
            aria-label="Open search"
            data-tutorial="palette"
          >
            <Search className="h-4 w-4" />
          </Button>

        {onToggleNotifications && (
          <Button
            variant="ghost"
            size="icon"
            className="relative h-8 w-8 text-muted-foreground hover:text-foreground min-hit"
            onClick={() => { clearUnread(); onToggleNotifications(); }}
            title="Notifications"
            aria-label="Toggle notification history"
          >
            <Bell className="h-4 w-4" />
            {unreadCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-primary px-1 text-2xs font-bold text-primary-foreground">
                {unreadCount > 9 ? "9+" : unreadCount}
              </span>
            )}
          </Button>
        )}

        {!loading && !user && cloudFeature("accounts") && (
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground hover:text-foreground"
            onClick={onOpenAuth}
            title="Sign in"
            data-tutorial="auth"
          >
            <LogIn className="mr-1.5 h-3.5 w-3.5" />
            Sign in
          </Button>
        )}

        {!loading && user && cloudFeature("accounts") && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 gap-2 pl-1 pr-2 text-muted-foreground hover:text-foreground min-hit"
                title="Account"
                aria-label="Account menu"
              >
                <Avatar className="h-6 w-6">
                  {avatarUrl && <AvatarImage src={avatarUrl} alt="" />}
                  <AvatarFallback className="text-2xs">{initials}</AvatarFallback>
                </Avatar>
                <span className="hidden sm:inline max-w-[9rem] truncate text-xs font-medium">
                  {displayName || user.email}
                </span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64 p-1">
              {/* Identity row → Account settings */}
              <DropdownMenuItem
                data-testid="account-settings"
                onClick={() => window.dispatchEvent(new Event("fewer-open-settings-account"))}
                className="cursor-pointer gap-2.5 py-2"
              >
                <Avatar className="h-8 w-8">
                  {avatarUrl && <AvatarImage src={avatarUrl} alt="" />}
                  <AvatarFallback className="text-xs">{initials}</AvatarFallback>
                </Avatar>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-medium text-foreground">{displayName || user.email}</span>
                    {profile.plan === "pro" && (
                      <span className="shrink-0 rounded-full bg-primary/10 px-1.5 py-0.5 text-2xs font-semibold text-primary">Pro</span>
                    )}
                  </span>
                  <span className="truncate text-xs text-muted-foreground/70">{user.email}</span>
                </span>
                <ChevronRight className="ml-auto h-3.5 w-3.5 shrink-0 text-muted-foreground/50" />
              </DropdownMenuItem>

              {BILLING_UI && (
                <DropdownMenuItem
                  onClick={() => handleBilling(profile.plan !== "free" ? openPortal : startCheckout)}
                  className="cursor-pointer gap-2 text-xs"
                  disabled={billingBusy}
                >
                  {billingBusy
                    ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                    : <CreditCard className="mr-2 h-3.5 w-3.5" />}
                  {profile.plan !== "free" ? "Manage subscription" : "Upgrade to Pro"}
                </DropdownMenuItem>
              )}

              <DropdownMenuItem
                onClick={() => { setSidebarOpen(true); triggerSavedGraphsExpand(); }}
                className="cursor-pointer gap-2 text-xs"
              >
                <FolderOpen className="mr-2 h-3.5 w-3.5" />
                Your saved graphs
              </DropdownMenuItem>

              <DropdownMenuSeparator />

              <DropdownMenuItem onClick={handleSignOut} className="cursor-pointer gap-2 text-xs text-destructive focus:text-destructive">
                <LogOut className="mr-2 h-3.5 w-3.5" />
                Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}

        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-muted-foreground hover:text-foreground min-hit"
          onClick={() => window.dispatchEvent(new Event(FEWER_OPEN_TUTORIAL_GOALS))}
          title="What can I do?"
          aria-label="What can I do?"
          data-tutorial="help"
        >
          <CircleHelp className="h-4 w-4" />
        </Button>

        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-muted-foreground hover:text-foreground min-hit"
          onClick={() => setSettingsOpen(true)}
          title="Settings"
          aria-label="Open settings"
          data-tutorial="settings"
        >
          <Settings className="h-4 w-4" />
        </Button>

      </div>
    </div>
  );
}