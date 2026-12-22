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

/** Human label for a role (badges, email copy). */
export function roleLabel(role: MemberRole): string {
  return role === "editor" ? "Editor" : "Viewer";
}

/**
 * Email link for a membership invite. The `gm:` hash is how the app tells a
 * membership invite from a share invite (`#i:`) and from a share link (`#s:`).
 */
export function memberInviteLink(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, "")}/#gm:${encodeURIComponent(token)}`;
}

/** True when a hash fragment is a membership invite (`gm:<token>`). */
export function isMemberInviteHash(hash: string): boolean {
  return hash.startsWith("gm:");
}

/** Token from a `gm:<token>` hash, or null when it is not one. */
export function parseMemberInviteHash(hash: string): string | null {
  if (!isMemberInviteHash(hash)) return null;
  const token = hash.slice(3).trim();
  if (!token) return null;
  try {
    return decodeURIComponent(token);
  } catch {
    return null;
  }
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