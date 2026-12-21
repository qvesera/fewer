import { describe, expect, test } from "bun:test";
import { FREE_LIMITS, PRO_LIMITS, TEAM_LIMITS, GUEST_LIMITS, countOwned, effectivePlan, limitsFor, overLimit, formatUsage } from "./plans";

describe("plans", () => {
  test("unknown or missing plans fall back to free limits", () => {
    expect(limitsFor("pro")).toBe(PRO_LIMITS);
    expect(limitsFor("team")).toBe(TEAM_LIMITS);
    expect(limitsFor("free")).toBe(FREE_LIMITS);
    expect(limitsFor(null)).toBe(FREE_LIMITS);
    expect(limitsFor(undefined)).toBe(FREE_LIMITS);
    expect(limitsFor("bogus" as "free")).toBe(FREE_LIMITS);
  });

  test("guest tier is entirely local: no saved graphs, no themes, no short links", () => {
    expect(GUEST_LIMITS.savedGraphs).toBe(0);
    expect(GUEST_LIMITS.watchedIndexes).toBe(0);
    expect(GUEST_LIMITS.historyDays).toBe(0);
    expect(GUEST_LIMITS.savedThemes).toBe(0);
    expect(GUEST_LIMITS.largeShareLinks).toBe(false);
    expect(GUEST_LIMITS.cloudConnections).toBe(false);
    expect(GUEST_LIMITS.inviteSharing).toBe(false);
  });

  test("free = 3 saved graphs, 3 saved themes, 30-day history; pro/team = unlimited, 1-year", () => {
    expect(FREE_LIMITS.savedGraphs).toBe(3);
    expect(FREE_LIMITS.savedThemes).toBe(3);
    expect(FREE_LIMITS.historyDays).toBe(30);
    expect(PRO_LIMITS.savedGraphs).toBe(Infinity);
    expect(PRO_LIMITS.savedThemes).toBe(Infinity);
    expect(PRO_LIMITS.historyDays).toBe(365);
    expect(TEAM_LIMITS.historyDays).toBe(365);
  });

  test("watch digests are Pro only (T-256)", () => {
    // A cap of zero stops the first watch: overLimit is count >= limit, and
    // 0 >= 0 is true.
    expect(FREE_LIMITS.watchedIndexes).toBe(0);
    expect(overLimit(0, FREE_LIMITS.watchedIndexes)).toBe(true);
    expect(PRO_LIMITS.watchedIndexes).toBe(10);
  });

  test("saved themes are metered like graphs; large-payload share links are pro+", () => {
    // Free keeps a small library (3, the graph cap); Pro is unlimited. Updates
    // to an existing theme are never counted, only new saves.
    expect(FREE_LIMITS.savedThemes).toBe(3);
    expect(overLimit(3, FREE_LIMITS.savedThemes)).toBe(true);
    expect(overLimit(2, FREE_LIMITS.savedThemes)).toBe(false);
    expect(PRO_LIMITS.savedThemes).toBe(Infinity);
    expect(overLimit(1000, PRO_LIMITS.savedThemes)).toBe(false);
    expect(TEAM_LIMITS.savedThemes).toBe(Infinity);
    expect(FREE_LIMITS.largeShareLinks).toBe(false);
    expect(PRO_LIMITS.largeShareLinks).toBe(true);
  });

  test("overLimit respects the exact boundary and ignores failed counts", () => {
    expect(overLimit(FREE_LIMITS.savedGraphs, FREE_LIMITS.savedGraphs)).toBe(true);
    expect(overLimit(FREE_LIMITS.savedGraphs - 1, FREE_LIMITS.savedGraphs)).toBe(false);
    expect(overLimit(-1, FREE_LIMITS.savedGraphs)).toBe(false);
    expect(overLimit(1000, PRO_LIMITS.savedGraphs)).toBe(false); // Infinity = never over
  });

  test("pro watches are metered at 10 (free stays 3)", () => {
    expect(PRO_LIMITS.watchedIndexes).toBe(10);
    expect(overLimit(PRO_LIMITS.watchedIndexes, PRO_LIMITS.watchedIndexes)).toBe(true);
    expect(overLimit(PRO_LIMITS.watchedIndexes - 1, PRO_LIMITS.watchedIndexes)).toBe(false);
  });
});

describe("formatUsage", () => {
  test("renders capped, unlimited, and failed-count labels", () => {
    expect(formatUsage(2, 3)).toBe("2 of 3");
    expect(formatUsage(12, 10)).toBe("12 of 10");
    expect(formatUsage(-1, 3)).toBe("-");
    expect(formatUsage(40, Infinity)).toBe("Unlimited");
  });
});

describe("countOwned", () => {
  test("saved_graphs counts live rows only: trashed ones hold no plan slot (T-283)", async () => {
    const calls: string[] = [];
    const builder: any = {
      select: () => builder,
      eq: () => { calls.push("eq:user_id"); return builder; },
      is: (col: string, val: unknown) => { calls.push(`is:${col}=${val}`); return builder; },
      then: (r: (v: { count: number; error: null }) => void) => r({ count: 2, error: null }),
    };
    const supabase = { from: () => builder } as any;
    expect(await countOwned(supabase, "saved_graphs", "u1")).toBe(2);
    expect(calls).toContain("eq:user_id");
    expect(calls).toContain("is:deleted_at=null");
  });

  test("saved_themes has no trash filter: every row counts", async () => {
    const calls: string[] = [];
    const builder: any = {
      select: () => builder,
      eq: () => { calls.push("eq:user_id"); return builder; },
      is: (col: string, val: unknown) => { calls.push(`is:${col}=${val}`); return builder; },
      then: (r: (v: { count: number; error: null }) => void) => r({ count: 1, error: null }),
    };
    const supabase = { from: () => builder } as any;
    expect(await countOwned(supabase, "saved_themes", "u1")).toBe(1);
    expect(calls.some((c) => c.startsWith("is:"))).toBe(false);
  });
});

describe("effectivePlan (time-bounded Pro, 0069)", () => {
  const now = new Date("2026-11-30T12:00:00Z");

  test("no expiry means permanent: every pre-existing pro row is unchanged", () => {
    expect(effectivePlan("pro", null, now)).toBe("pro");
    expect(effectivePlan("pro", undefined, now)).toBe("pro");
    expect(effectivePlan("team", null, now)).toBe("team");
    expect(effectivePlan("free", null, now)).toBe("free");
  });

  test("a live grant reads as pro, a lapsed one as free", () => {
    expect(effectivePlan("pro", "2026-12-30T12:00:00Z", now)).toBe("pro");
    expect(effectivePlan("pro", new Date("2026-12-30T12:00:00Z"), now)).toBe("pro");
    expect(effectivePlan("pro", "2026-11-01T00:00:00Z", now)).toBe("free");
    // Exactly at the boundary the grant is over.
    expect(effectivePlan("pro", "2026-11-30T12:00:00Z", now)).toBe("free");
  });

  test("team never expires and an unparsable expiry fails closed", () => {
    expect(effectivePlan("team", "2020-01-01T00:00:00Z", now)).toBe("team");
    expect(effectivePlan("pro", "not-a-date", now)).toBe("free");
  });
});
