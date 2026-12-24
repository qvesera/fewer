/**
 * Client-side tier vocabulary and feature access control.
 *
 * `Tier` represents who the visitor is. `MIN_TIER` maps each client-visible
 * feature to the minimum tier that unlocks it. `can()` answers the gate check.
 *
 * Server-side enforcement lives in `plans.ts` (PlanLimits, getUserPlan,
 * overLimit). Client checks are cosmetic: they hide UI, never deny API calls.
 *
 * ## Tier derivation
 *   - `guest`:  signed out
 *   - `free`:   signed in, plan === "free"
 *   - `pro`:    signed in, plan === "pro" || plan === "team"
 *
 * Fail-safe: missing plan / unknown plan → free; no user → guest.
 */

// ── Tiers ─

export type Tier = "guest" | "free" | "pro";

const RANK: Record<Tier, number> = { guest: 0, free: 1, pro: 2 };

/**
 * Auth + profile → one tier. Fail-safe: no user → guest, unknown/missing
 * plan → free (mirrors `limitsFor` in plans.ts).
 */
export function tierOf(
  user: { id?: string } | null | undefined,
  plan?: string | null,
): Tier {
  if (!user) return "guest";
  return plan === "pro" || plan === "team" ? "pro" : "free";
}

// ── Features & minimum tier ─

export type Feature =
  // ── Pro workspace ──
  | "panelWorkspace"  // docking, split views, corner grips
  | "tags"            // tag panel, tag menus, tag filter, tag ring (inert data stays)
  | "rules"           // automation rules: the Rules panel and running rule sets (T-272)
  // ── Saved graphs & sharing ──
  | "savedGraphs"     // sidebar "Your Directories", save/load/rename/delete
  | "galleryPublish"  // publish to the theme gallery
  | "largeShareLinks" // DB-backed short share links for large payloads
  | "versionHistory"  // per-graph version snapshots
  // ── Cloud connectors ──
  | "watchIndexes"    // watched public file indexes
  | "cloudImport"     // OneDrive / GitHub / Google Drive import origins
  // ── Power-user tools (free tier gets these) ──
  | "edgeMotion"           // animated edges, dash clock
  // ── Enhanced import/export ──
  | "advancedImportFormats" // JSON / script import formats
  | "unbrandedExport"      // export without the fewer watermark
  | "customTheme"          // custom theme mode in Settings
  | "nodeMetrics"          // card width/height sliders
  | "canvasAddChild"       // right-click → Add Child Node
  | "batchActions"         // batch rename, batch tag, batch move
  | "layoutOrientation"    // left-to-right / bottom-to-top layouts
  | "historyTools"         // undo/redo toolbar block
  | "graphAnalytics"       // graph statistics panel
  | "nodeGroups"           // canvas group frames, notes, collapse (T-124/T-125)
  // ── Cloud-saved custom themes ──
  | "savedThemes";

/** Minimum tier that unlocks each client feature. */
export const MIN_TIER: Record<Feature, Tier> = {
  panelWorkspace: "pro",
  tags: "pro",
  // Automation rules act on tags (auto-tagging) and reshape the canvas, so they
  // sit on the same tier as tags (T-272): the whole feature is Pro, the engine
  // stays inert for anyone below it.
  rules: "pro",
  largeShareLinks: "pro",  // server: SHARE_FREE_MAX_CHARS threshold + planLimits.largeShareLinks
  // Saved themes are metered, not gated: free saves up to 3 (server-enforced in
  // /api/themes, the same cap as saved graphs), Pro is unlimited. This tier gate
  // only reveals the saved-theme list; the cap lives in plans.ts.
  savedThemes: "free",
  // The watermark stays on every tier below Pro: exports carry a smaller fewer
  // credit (a linked logo on PNG/SVG, a line on the other formats) until the
  // account is Pro (T-256). Nobody below Pro can turn it off.
  unbrandedExport: "pro",
  // Watch digests cost a nightly crawl per watched index, so they are a Pro
  // feature (T-256). The nightly job skips non-Pro rows before crawling, so
  // the gate holds even for watches created earlier.
  watchIndexes: "pro",

  // Everything else: any signed-in account.
  savedGraphs: "free",
  galleryPublish: "free",
  versionHistory: "free",  // server: 30-day retention for Free, 365-day for Pro; GUEST = 0
  cloudImport: "free",
  edgeMotion: "free",
  advancedImportFormats: "free",
  customTheme: "free",
  nodeMetrics: "free",
  canvasAddChild: "free",
  batchActions: "free",
  layoutOrientation: "free",
  historyTools: "free",
  graphAnalytics: "free",
  // Groups are pure client-side canvas state (no server, no cost to serve)
  // so they sit on the free tier: every signed-in account on the web and every
  // desktop-shell user (licensed or not) has them; signed-out guests do not,
  // per the app-wide rule that no feature is guest-accessible. Monetizing
  // later is this one line: raise it to "pro".
  nodeGroups: "free",
};

/** True when the given tier meets or exceeds the feature's minimum. */
export function can(feature: Feature, tier: Tier): boolean {
  return RANK[tier] >= RANK[MIN_TIER[feature]];
}

