"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { getGraphsBackend } from "@/lib/fewer/graphsData";
import type { SavedGraph } from "@/lib/fewer/savedGraphs";
import {
  GRAPHS_CHANGED_EVENT,
  MEMBER_ROLES,
  memberDisplayName,
  normalizeMemberEmail,
  roleLabel,
  type GraphInvite,
  type GraphMember,
  type MemberRole,
} from "@/lib/fewer/memberModel";
import { Loader2, Trash2, UserPlus } from "lucide-react";

/**
 * People dialog for a saved graph the caller owns (T-282 / T-370): invite an
 * address with a role, see who is in, change a role, remove a member, revoke a
 * pending invite. Every write goes through the membership API; RLS is the
 * authority, this is the screen.
 */
export function GraphMembersDialog({
  graph,
  onClose,
}: {
  graph: SavedGraph;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [backend] = useState(() => getGraphsBackend());
  const [members, setMembers] = useState<GraphMember[]>([]);
  const [invites, setInvites] = useState<GraphInvite[]>([]);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<MemberRole>("viewer");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const payload = await backend.listMembers(graph.id);
      setMembers(payload.members ?? []);
      setInvites(payload.invites ?? []);
    } catch (err) {
      toast({
        title: "Could not load members",
        description: err instanceof Error ? err.message : "Try again.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }, [backend, graph.id, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const fail = (title: string, err: unknown) =>
    toast({
      title,
      description: err instanceof Error ? err.message : "Try again.",
      variant: "destructive",
    });

  const handleInvite = async () => {
    const address = normalizeMemberEmail(email);
    if (!address) {
      toast({ title: "Enter a valid email address", variant: "destructive" });
      return;
    }
    setBusy(true);
    try {
      // An encrypted account shares an encrypted graph: move the graph onto a
      // per-graph key first (T-371), so the invite link can carry that key and
      // the member can open the payload.
      let graphKey: string | null = null;
      const { e2eeState } = await import("@/lib/fewer/e2eeKeys");
      if (e2eeState().status === "unlocked") {
        const [{ prepareSharedGraphKey }, state] = await Promise.all([
          import("@/lib/fewer/e2eeGraphKeys"),
          Promise.resolve(e2eeState()),
        ]);
        graphKey = await prepareSharedGraphKey(graph.id, graph.name, graph.data, {
          adk: state.adk,
          userId: state.userId,
        });
      }
      await backend.inviteMember(graph.id, address, role, graphKey);
      setEmail("");
      await load();
      toast({ title: "Invite sent", description: `${address} was invited as ${roleLabel(role)}.` });
    } catch (err) {
      fail("Could not invite", err);
    } finally {
      setBusy(false);
    }
  };

  const handleRole = async (userId: string, next: MemberRole) => {
    try {
      await backend.setMemberRole(graph.id, userId, next);
      await load();
    } catch (err) {
      fail("Could not change the role", err);
    }
  };

  const handleRemove = async (userId: string) => {
    try {
      await backend.removeMember(graph.id, userId);
      await load();
      window.dispatchEvent(new Event(GRAPHS_CHANGED_EVENT));
    } catch (err) {
      fail("Could not remove the member", err);
    }
  };

  const handleRevoke = async (token: string) => {
    try {
      await backend.revokeInvite(graph.id, token);
      await load();
    } catch (err) {
      fail("Could not revoke the invite", err);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm">
            <UserPlus className="h-4 w-4 text-primary" />
            People with access to “{graph.name}”
          </DialogTitle>
          <DialogDescription className="text-xs">
            Members open this graph from their own sidebar. Viewers can read it, editors can save to it.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="member-email" className="text-xs font-medium">Invite by email</Label>
            <div className="flex items-center gap-1.5">
              <Input
                id="member-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") void handleInvite(); }}
                placeholder="ada@example.com"
                className="h-8 text-xs"
              />
              <Select value={role} onValueChange={(v) => setRole(v === "editor" ? "editor" : "viewer")}>
                <SelectTrigger aria-label="Role" className="h-8 w-28 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MEMBER_ROLES.map((r) => (
                    <SelectItem key={r} value={r}>{roleLabel(r)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button size="sm" onClick={() => void handleInvite()} disabled={busy} className="h-8 gap-1.5 cursor-pointer">
                {busy && <Loader2 className="h-3 w-3 animate-spin" />}
                Invite
              </Button>
            </div>
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-3 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
            </div>
          ) : (
            <div className="space-y-1.5">
              {members.length === 0 && invites.length === 0 && (
                <p className="text-xs text-muted-foreground/70">Nobody else has access yet.</p>
              )}
              {members.map((m) => {
                const name = memberDisplayName(m.user_id);
                return (
                  <div key={m.user_id} className="flex items-center gap-1.5 rounded-lg border border-border/30 bg-muted/10 p-1.5">
                    <span className="truncate text-xs flex-1 min-w-0">{name}</span>
                    <Select value={m.role} onValueChange={(v) => void handleRole(m.user_id, v === "editor" ? "editor" : "viewer")}>
                      <SelectTrigger aria-label={`Role for ${name}`} className="h-6 w-24 text-2xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {MEMBER_ROLES.map((r) => (
                          <SelectItem key={r} value={r}>{roleLabel(r)}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <button
                      type="button"
                      onClick={() => void handleRemove(m.user_id)}
                      className="h-5 w-5 shrink-0 flex items-center justify-center rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer"
                      title={`Remove ${name}`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
              {invites.map((inv) => (
                <div key={inv.token ?? inv.email} className="flex items-center gap-1.5 rounded-lg border border-dashed border-border/40 bg-muted/5 p-1.5">
                  <span className="truncate text-xs text-muted-foreground flex-1 min-w-0">
                    {inv.email}
                    <span className="ml-1 text-2xs text-muted-foreground/60">invited · {roleLabel(inv.role)}</span>
                  </span>
                  {inv.token && (
                    <button
                      type="button"
                      onClick={() => void handleRevoke(inv.token as string)}
                      className="h-5 w-5 shrink-0 flex items-center justify-center rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer"
                      title={`Revoke the invite for ${inv.email}`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={onClose} className="cursor-pointer">Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}