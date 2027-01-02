import { describe, expect, it } from "bun:test";
import {
  buildProfileSaveBody,
  classifyAccountDelete,
  classifyProfileSave,
  minimapBounds,
  normalizeProfileResponse,
  planRenewalLabel,
  profileIsDirty,
  profileNeedsSave,
  searchSettings,
  strokeStyleOptions,
  themeModeOptions,
  UI_SCALE_OPTIONS,
  uiScaleFromValue,
  uiScaleValue,
  normalizeUiScale,
  usageMeter,
  validateProfileFields,
  visibleTabs,
} from "./settingsModel";

// The Settings dialog's pure decisions. Its JSX wires the store; everything
// below is the decision logic that used to live inline, untested.

// ─── normalizeProfileResponse ─────────────────────────────────────

describe("normalizeProfileResponse", () => {
  it("keeps the happy path untouched", () => {
    const out = normalizeProfileResponse({
      profile: { first_name: "Ada", last_name: "Lovelace", username: "ada", plan: "pro" },
      counts: { savedGraphs: 3, savedThemes: 1, watchedIndexes: 1 },
    });
    expect(out).toEqual({
      first_name: "Ada",
      last_name: "Lovelace",
      username: "ada",
      plan: "pro",
      proUntil: null,
      usage: { savedGraphs: 3, savedThemes: 1, watchedIndexes: 1 },
    });
  });

  it("returns null when there is no profile (signed out)", () => {
    expect(normalizeProfileResponse({})).toBeNull();
    expect(normalizeProfileResponse({ counts: { savedGraphs: 1 } })).toBeNull();
    expect(normalizeProfileResponse(null)).toBeNull();
  });

  it("coerces wrong-typed fields instead of trusting the API", () => {
    const out = normalizeProfileResponse({
      profile: { first_name: 42, last_name: null, username: {}, plan: "enterprise" },
      counts: { savedGraphs: "many", savedThemes: null, watchedIndexes: true },
    });
    expect(out).toEqual({
      first_name: "",
      last_name: "",
      username: "",
      plan: "free",
      proUntil: null,
      usage: { savedGraphs: -1, savedThemes: -1, watchedIndexes: -1 },
    });
  });

  it("defaults missing counts to unknown (-1) and team plans pass through", () => {
    const out = normalizeProfileResponse({ profile: { username: "z", plan: "team" } });
    expect(out!.plan).toBe("team");
    expect(out!.proUntil).toBeNull();
    expect(out!.usage).toEqual({ savedGraphs: -1, savedThemes: -1, watchedIndexes: -1 });
  });

  it("carries the referral Pro expiry through for the account card", () => {
    const out = normalizeProfileResponse({
      profile: { plan: "pro", pro_until: "2026-12-30T12:00:00Z" },
    });
    expect(out!.proUntil).toBe("2026-12-30T12:00:00Z");
    // A non-string is not an expiry: the card renders no date rather than "null".
    expect(
      normalizeProfileResponse({ profile: { plan: "pro", pro_until: 42 } })!.proUntil,
    ).toBeNull();
  });
});

// ─── plan renewal line ───────────────────────────────────────────

describe("planRenewalLabel", () => {
  const now = new Date("2026-11-30T12:00:00Z");
  const fmt = (d: Date) => d.toISOString().slice(0, 10);

  it("shows when a live referral grant ends", () => {
    expect(planRenewalLabel("pro", "2026-12-30T12:00:00Z", fmt, now)).toBe("Pro ends 2026-12-30");
  });

  it("says when a lapsed grant ended, on a now-free account", () => {
    expect(planRenewalLabel("free", "2026-11-01T00:00:00Z", fmt, now)).toBe("Pro ended 2026-11-01");
    // Exactly at the boundary the grant is over.
    expect(planRenewalLabel("pro", "2026-11-30T12:00:00Z", fmt, now)).toBe("Pro ended 2026-11-30");
  });

  it("a permanent plan has no date to show", () => {
    expect(planRenewalLabel("pro", null, fmt, now)).toBe("No expiry: nothing to renew");
    expect(planRenewalLabel("pro", "not-a-date", fmt, now)).toBe("No expiry: nothing to renew");
    // Team is set by an organization: no renewal line at all.
    expect(planRenewalLabel("team", "2026-12-30T12:00:00Z", fmt, now)).toBeNull();
    // Free that never had a grant has nothing to report.
    expect(planRenewalLabel("free", null, fmt, now)).toBeNull();
  });
});

// ─── save body + unsaved-changes check ────────────────────────────

describe("buildProfileSaveBody", () => {
  it("trims names and lowercases the username like the server stores it", () => {
    expect(
      buildProfileSaveBody({ firstName: "  Ada ", lastName: " Lovelace ", username: "  ADA " }),
    ).toEqual({ first_name: "Ada", last_name: "Lovelace", username: "ada" });
  });
});

describe("profileIsDirty", () => {
  it("ignores surrounding whitespace but not username case", () => {
    const saved = { first_name: "Ada", last_name: "Lovelace", username: "ada" };
    expect(profileIsDirty({ firstName: " Ada ", lastName: "Lovelace", username: "ada" }, saved)).toBe(false);
    // The stored username is lowercase; a case-only edit will rewrite on save.
    expect(profileIsDirty({ firstName: "Ada", lastName: "Lovelace", username: "ADA" }, saved)).toBe(true);
    expect(profileIsDirty({ firstName: "Ada", lastName: "Byron", username: "ada" }, saved)).toBe(true);
  });

  it("is false for the untouched defaults", () => {
    const empty = { first_name: "", last_name: "", username: "" };
    expect(profileIsDirty({ firstName: "", lastName: "", username: "" }, empty)).toBe(false);
  });
});

// ─── profile save validation ───────────────────────────────────

describe("validateProfileFields", () => {
  it("accepts a complete valid profile", () => {
    expect(validateProfileFields({ firstName: "Ada", lastName: "Lovelace", username: "ada" })).toEqual({ ok: true });
  });

  it("rejects a username containing '@'", () => {
    expect(
      validateProfileFields({ firstName: "Ada", lastName: "Lovelace", username: "bad@name" }),
    ).toEqual({ ok: false, message: "Username can't contain \"@\"." });
  });

  it("stops at the first failure: a dangerous first name short-circuits the rest", () => {
    expect(
      validateProfileFields({ firstName: "null", lastName: "Lovelace", username: "bad@name" }),
    ).toEqual({ ok: false, message: "First name has an invalid value and can't be saved." });
  });

  it("does not enforce required names: empty is allowed, mirroring the dialog", () => {
    expect(validateProfileFields({ firstName: "", lastName: "", username: "" })).toEqual({ ok: true });
  });

  it("rejects names over 100 characters", () => {
    expect(
      validateProfileFields({ firstName: "a".repeat(101), lastName: "", username: "" }),
    ).toEqual({ ok: false, message: "First name must be 100 characters or fewer." });
  });

  it("accepts a username with surrounding spaces: trim happens only in buildProfileSaveBody", () => {
    expect(validateProfileFields({ firstName: "Ada", lastName: "Lovelace", username: "  ada  " })).toEqual({ ok: true });
  });
});

// ─── pre-save dirty decision ──────────────────────────────────

describe("profileNeedsSave", () => {
  const saved = { first_name: "Ada", last_name: "Lovelace", username: "ada" };
  const edited = { firstName: "Ada", lastName: "Lovelace", username: "ada_new" };

  it("is false when nothing was edited", () => {
    expect(profileNeedsSave(saved, saved, { firstName: "Ada", lastName: "Lovelace", username: "ada" })).toBe(false);
  });

  it("is true when the edit differs from both the loaded and the live profile", () => {
    expect(profileNeedsSave(saved, saved, edited)).toBe(true);
  });

  it("is false when the live server profile already matches the edit (re-fetch correction)", () => {
    const fresh = { first_name: "Ada", last_name: "Lovelace", username: "ada_new" };
    expect(profileNeedsSave(saved, fresh, edited)).toBe(false);
  });

  it("ignores surrounding whitespace the same way the save path normalises it", () => {
    expect(profileNeedsSave(saved, saved, { firstName: " Ada ", lastName: "Lovelace", username: "ada" })).toBe(false);
  });
});

// ─── save-outcome classification ─────────────────────────────────

describe("classifyProfileSave", () => {
  const saved = { first_name: "Ada", last_name: "Lovelace", username: "ada" };
  const edited = { firstName: "Ada", lastName: "Lovelace", username: "ada_new" };

  it("classifies a 200 as saved with the exact toast the dialog shows", () => {
    const outcome = classifyProfileSave(new Response(null, { status: 200 }), {}, saved, edited);
    expect(outcome).toEqual({ kind: "saved", toast: { title: "Profile updated" } });
  });

  it("classifies a non-2xx response as an error carrying the server message, with revert", () => {
    const res = new Response(JSON.stringify({ error: "Username taken" }), { status: 409 });
    const outcome = classifyProfileSave(res, { error: "Username taken" }, saved, edited);
    expect(outcome).toEqual({
      kind: "error",
      toast: { title: "Could not save profile", description: "Username taken", variant: "destructive" },
      revert: true,
    });
  });

  it("falls back to a generic description when the error body carries no message", () => {
    const res = new Response(null, { status: 500 });
    const outcome = classifyProfileSave(res, null, saved, edited);
    expect(outcome).toEqual({
      kind: "error",
      toast: { title: "Could not save profile", description: "Could not save profile", variant: "destructive" },
      revert: true,
    });
  });
});

// ─── delete-outcome classification ────────────────────────────────

describe("classifyAccountDelete", () => {
  it("classifies a 200 as scheduled with the exact toast the dialog shows", () => {
    const outcome = classifyAccountDelete(new Response(null, { status: 200 }), {});
    expect(outcome).toEqual({
      kind: "scheduled",
      toast: {
        title: "Deletion scheduled",
        description:
          "Your account will be permanently deleted in 7 days. Sign in again before then to cancel.",
      },
    });
  });

  it("classifies a non-2xx response as an error carrying the server message", () => {
    const res = new Response(JSON.stringify({ error: "Too many requests" }), { status: 429 });
    const outcome = classifyAccountDelete(res, { error: "Too many requests" });
    expect(outcome).toEqual({
      kind: "error",
      toast: { title: "Could not delete account", description: "Too many requests", variant: "destructive" },
    });
  });

  it("falls back to a generic description when the error body carries no message", () => {
    const outcome = classifyAccountDelete(new Response(null, { status: 500 }), null);
    expect(outcome).toEqual({
      kind: "error",
      toast: { title: "Could not delete account", description: "Could not delete account", variant: "destructive" },
    });
  });
});

// ─── usage meters ─────────────────────────────────────────────────

describe("usageMeter", () => {
  it("caps the fill at 100 and flags the limit as reached", () => {
    expect(usageMeter(3, 5)).toEqual({ visible: true, pct: 60, over: false });
    expect(usageMeter(5, 5)).toEqual({ visible: true, pct: 100, over: true });
    expect(usageMeter(12, 5)).toEqual({ visible: true, pct: 100, over: true });
  });

  it("hides the bar for an unlimited quota", () => {
    expect(usageMeter(999, Infinity)).toEqual({ visible: false, pct: 0, over: false });
  });
});

// ─── tab visibility ───────────────────────────────────────────────

describe("visibleTabs", () => {
  it("shows the advanced tab on desktop even without advanced mode", () => {
    expect(visibleTabs({ tier: "guest", isMobile: false, advancedMode: false })).toEqual([
      "account",
      "about",
      "appearance",
      "accessibility",
      "advanced",
      "help",
    ]);
  });

  it("hides advanced for a guest mobile user: the tab would be empty", () => {
    expect(visibleTabs({ tier: "guest", isMobile: true, advancedMode: false })).toEqual([
      "account",
      "about",
      "appearance",
      "accessibility",
      "help",
    ]);
  });

  it("advanced mode brings the tab back on mobile; signed-in tabs append", () => {
    expect(visibleTabs({ tier: "pro", isMobile: true, advancedMode: true })).toEqual([
      "account",
      "about",
      "appearance",
      "accessibility",
      "watched",
      "cloud",
      "advanced",
      "help",
    ]);
  });

  it("the accessibility tab is never gated: no tier, mode or viewport takes it away", () => {
    for (const opts of [
      { tier: "guest", isMobile: true, advancedMode: false },
      { tier: "free", isMobile: false, advancedMode: false },
      { tier: "team", isMobile: true, advancedMode: true },
    ]) {
      expect(visibleTabs(opts)).toContain("accessibility");
    }
  });

  it("watches and cloud are sign-in only", () => {
    const tabs = visibleTabs({ tier: "guest", isMobile: false, advancedMode: true });
    expect(tabs).toContain("advanced");
    expect(tabs).not.toContain("watched");
    expect(tabs).not.toContain("cloud");
  });

  it("the Watched tab is Pro-only; a free account keeps Cloud", () => {
    const free = visibleTabs({ tier: "free", isMobile: false, advancedMode: false });
    expect(free).toContain("cloud");
    expect(free).not.toContain("watched");
    const pro = visibleTabs({ tier: "pro", isMobile: false, advancedMode: false });
    expect(pro).toContain("watched");
    // Tab-strip order stays account · about · appearance · accessibility ·
    // watched · cloud · advanced · help.
    expect(pro.indexOf("watched")).toBeLessThan(pro.indexOf("cloud"));
  });

  it("web tabs carry account and never a License tab", () => {
    const tabs = visibleTabs({ tier: "free", isMobile: false, advancedMode: false });
    expect(tabs).toContain("account");
    expect(tabs).not.toContain("license");
  });
});

// ─── option lists ─────────────────────────────────────────────────

describe("strokeStyleOptions", () => {
  it("keeps Solid while some edges stay solid", () => {
    expect(strokeStyleOptions(false).map((o) => o.value)).toEqual(["solid", "dashed", "dotted"]);
  });

  it("drops Solid when ALL edges are animated", () => {
    expect(strokeStyleOptions(true).map((o) => o.value)).toEqual(["dashed", "dotted"]);
  });
});

describe("themeModeOptions", () => {
  it("offers the custom editor only in advanced mode", () => {
    expect(themeModeOptions(false)).toEqual(["light", "dark"]);
    expect(themeModeOptions(true)).toEqual(["light", "dark", "custom"]);
  });
});

// ─── minimap bounds ───────────────────────────────────────────────

describe("minimapBounds", () => {
  it("keeps the minimap on-canvas with a floor for unmeasured canvases", () => {

    expect(minimapBounds({ width: 1000, height: 800 }, 160)).toEqual({ maxX: 840, maxY: 640 });
    // Canvas smaller than the minimap (not yet measured): the floor wins.
    expect(minimapBounds({ width: 0, height: 0 }, 160)).toEqual({ maxX: 160, maxY: 160 });
  });
});

// ─── interface scale (T-216 / #516) ────────────────────────────────────────

describe("interface scale", () => {
  it("offers Auto plus the three steps as toggle values", () => {
    expect(UI_SCALE_OPTIONS.map((o) => o.value)).toEqual(["auto", "100", "125", "150"]);
    expect(UI_SCALE_OPTIONS.map((o) => o.scale)).toEqual([null, 1, 1.25, 1.5]);
  });

  it("round-trips stored scale ⇄ toggle value", () => {
    for (const opt of UI_SCALE_OPTIONS) {
      expect(uiScaleValue(opt.scale)).toBe(opt.value);
      expect(uiScaleFromValue(opt.value)).toBe(opt.scale);
    }
    // An unknown control value reads as Auto, never a silent 100%.
    expect(uiScaleFromValue("200")).toBeNull();
  });

  it("snaps a persisted scale to the nearest step and rejects unusable values", () => {
    expect(normalizeUiScale(1)).toBe(1);
    expect(normalizeUiScale(1.31)).toBe(1.25);
    expect(normalizeUiScale(1.7)).toBe(1.5);
    expect(normalizeUiScale(0.2)).toBe(1); // below every step → the floor
    expect(normalizeUiScale(null)).toBeNull();
    expect(normalizeUiScale(undefined)).toBeNull();
    expect(normalizeUiScale("1.25")).toBeNull();
    expect(normalizeUiScale(Infinity)).toBeNull();
    expect(normalizeUiScale(NaN)).toBeNull();
  });
});

describe("searchSettings (T-436)", () => {
  const allTabs = ["account", "about", "appearance", "accessibility", "watched", "cloud", "advanced", "help"] as const;

  it("finds a control by its name, whatever the case", () => {
    expect(searchSettings("crown", [...allTabs])).toEqual([
      { tab: "advanced", label: "Crown shyness", keywords: "spacing gap branch" },
    ]);
    expect(searchSettings("CROWN", [...allTabs]).length).toBe(1);
  });

  it("matches the words a person would use, not only the label", () => {
    const ids = searchSettings("text size", [...allTabs]).map((e) => e.label);
    expect(ids).toContain("Interface scale");
    expect(searchSettings("dark", [...allTabs]).map((e) => e.label)).toContain("Theme");
  });

  it("never offers a tab the viewer cannot see", () => {
    const guest = ["account", "about", "appearance", "accessibility"] as const;
    expect(searchSettings("crown", [...guest])).toEqual([]);
    expect(searchSettings("cloud", [...guest])).toEqual([]);
    // The same query is answered for a Pro viewer.
    expect(searchSettings("cloud", [...allTabs]).map((e) => e.label)).toContain("Cloud accounts");
  });

  it("a blank query returns nothing, so the dialog keeps its tabs", () => {
    expect(searchSettings("", [...allTabs])).toEqual([]);
    expect(searchSettings("   ", [...allTabs])).toEqual([]);
  });
});
