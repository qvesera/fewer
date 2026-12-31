import { isValidEmail } from "./authValidation";
import { emailShell } from "./emailTemplate";

/**
 * Pure decisions for graph membership (T-282 / T-369): the role vocabulary,
 * email normalisation, the invite link shape and the invite email copy. The
 * routes and the panel share these so one rule has one home.
 */

export type MemberRole = "viewer" | "editor";

/** Every role a member can hold, in the order a picker shows them. */
export const MEMBER_ROLES: readonly MemberRole[] = ["viewer", "editor"];

/** Normalised invite address, or null when it is not a usable email. */
export function normalizeMemberEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  return isValidEmail(email) ? email : null;
}

/** Validated role from a request body, or null when it is neither. */
export function memberRole(raw: unknown): MemberRole | null {
  return raw === "viewer" || raw === "editor" ? raw : null;
}

/** Window event fired when graph membership changed (an invite was accepted,
 *  a member was added or removed), so the panel reloads its lists. */
export const GRAPHS_CHANGED_EVENT = "fewer-graphs-changed";

/** A membership row as the members API returns it. */
export interface GraphMember {
  user_id: string;
  role: MemberRole;
  created_at?: string;
}

/** A pending invite as the members API returns it. `token` is present for the
 *  owner's listing only, so they can revoke it. */
export interface GraphInvite {
  email: string;
  role: MemberRole;
  created_at?: string;
  expires_at?: string;
  token?: string;
}

/** True when this role may save back over a graph shared with the caller. */
export function canSaveShared(role: MemberRole | null | undefined): boolean {
  return role === "editor";
}

/** Destination label for a shared graph in the save dialog's picker. */
export function sharedSaveOptionLabel(name: string, ownerName: string): string {
  return `Update “${name}” (shared by ${ownerName})`;
}

/** Label for a member row when only the account id is known (members API). */
export function memberDisplayName(userId: string): string {
  return `Member ${userId.slice(0, 8)}`;
}

/** Human label for a role (badges, email copy). */
export function roleLabel(role: MemberRole): string {
  return role === "editor" ? "Editor" : "Viewer";
}

/**
 * Email link for a membership invite. The `gm:` hash is how the app tells a
 * membership invite from a share invite (`#i:`) and from a share link (`#s:`).
 * An encrypted graph appends its encoded graph key after a second colon, the
 * same out-of-band trick share invites use (T-371).
 *
 * The link targets the app path (`/app`), not the origin root: `/` is the
 * marketing homepage on every host, so a root link only worked on the app
 * hostname where middleware redirects `/` to `/app`. With the path explicit
 * the link opens the app in dev, self-hosted and production alike.
 */
export function memberInviteLink(
  origin: string,
  token: string,
  graphKey?: string | null,
): string {
  const base = `${origin.replace(/\/+$/, "")}/app#gm:${encodeURIComponent(token)}`;
  return graphKey ? `${base}:${encodeURIComponent(graphKey)}` : base;
}

/** True when a hash fragment is a membership invite (`gm:<token>[:<key>]`). */
export function isMemberInviteHash(hash: string): boolean {
  return hash.startsWith("gm:");
}

/** Token (and optional graph key) from a `gm:` hash, or null when malformed. */
export function parseMemberInvite(hash: string): { token: string; key: string | null } | null {
  if (!isMemberInviteHash(hash)) return null;
  const rest = hash.slice(3);
  const sep = rest.indexOf(":");
  const rawToken = (sep >= 0 ? rest.slice(0, sep) : rest).trim();
  const rawKey = sep >= 0 ? rest.slice(sep + 1) : "";
  if (!rawToken) return null;
  try {
    return {
      token: decodeURIComponent(rawToken),
      key: rawKey ? decodeURIComponent(rawKey) : null,
    };
  } catch {
    return null;
  }
}

/** Token from a `gm:` hash, or null. Kept for callers that only need the token. */
export function parseMemberInviteHash(hash: string): string | null {
  return parseMemberInvite(hash)?.token ?? null;
}

/** HTML body of the membership invite email. */
export function memberInviteEmailHtml(
  inviterEmail: string,
  graphName: string,
  role: MemberRole,
  link: string,
): string {
  return emailShell({
    preheader: `${inviterEmail} shared "${graphName}" with you on fewer`,
    heading: `You've been added as ${roleLabel(role)}`,
    intro: `${inviterEmail} shared "${graphName}" with you on fewer as ${roleLabel(role)}.`,
    body: "",
    cta: { text: "Open the graph", href: link },
    footnote:
      "This invite works for the address that received it only. If you did not expect it, ignore this message.",
  });
}

/** Plain-text body of the membership invite email. */
export function memberInviteEmailText(
  inviterEmail: string,
  graphName: string,
  role: MemberRole,
  link: string,
): string {
  return `${inviterEmail} shared "${graphName}" with you on fewer as ${roleLabel(role)}.\n\nOpen the graph: ${link}\n\nThis invite works for the address that received it only. If you did not expect it, ignore this message.`;
}