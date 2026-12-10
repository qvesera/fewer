import { describe, expect, test } from "bun:test";
import {
  emailParts,
  isReferralEvent,
  isVoucherEvent,
  monthsLabel,
  planChangeEmailHtml,
  planChangeEmailText,
  planChangeRecordId,
  planChangeSubject,
  planLabel,
  proUntilLabel,
  receiptDetail,
  referralRefereeEmailHtml,
  referralRefereeEmailText,
  referralRefereeSubject,
  referralReferrerEmailHtml,
  referralReferrerEmailText,
  referralReferrerSubject,
  voucherEmailHtml,
  voucherEmailText,
  voucherSubject,
  type PlanChangeRow,
} from "./planChangeNotify";

const upgrade: PlanChangeRow = { id: 1, email: "user@example.com", from_plan: "free", to_plan: "pro" };
const downgrade: PlanChangeRow = { id: 2, email: "user@example.com", from_plan: "pro", to_plan: "free" };
const createdPro: PlanChangeRow = { id: 3, email: "user@example.com", from_plan: null, to_plan: "pro" };

// T-314: a voucher redemption queues its own receipt through the same outbox.
const redeemed: PlanChangeRow = {
  id: 4,
  email: "user@example.com",
  from_plan: "free",
  to_plan: "pro",
  kind: "voucher",
  code: "VCHRTEST1",
  months: 3,
  pro_until: "2027-03-08T10:00:00+00:00",
};
const teamRedeemed: PlanChangeRow = {
  ...redeemed,
  id: 5,
  from_plan: "team",
  to_plan: "team",
  pro_until: null,
};

// T-315: a referral emails both sides.
const referee: PlanChangeRow = {
  id: 6,
  email: "referee@example.com",
  from_plan: "free",
  to_plan: "pro",
  kind: "referral_referee",
  code: "ABCD2345",
  months: 1,
  pro_until: "2027-01-08T10:00:00+00:00",
};
const referrer: PlanChangeRow = {
  ...referee,
  id: 7,
  email: "referrer@example.com",
  kind: "referral_referrer",
};

describe("planLabel", () => {
  test("maps the stored enum values", () => {
    expect(planLabel("free")).toBe("Free");
    expect(planLabel("pro")).toBe("Pro");
    expect(planLabel("team")).toBe("Team");
  });

  test("passes an unknown value through and stringifies null", () => {
    expect(planLabel("enterprise")).toBe("enterprise");
    expect(planLabel(null)).toBe("");
    expect(planLabel(undefined)).toBe("");
  });
});

describe("planChangeSubject", () => {
  test("names the destination plan", () => {
    expect(planChangeSubject(upgrade)).toBe("Your fewer plan is now Pro");
    expect(planChangeSubject(downgrade)).toBe("Your fewer plan is now Free");
  });
});

describe("planChangeEmailHtml", () => {
  test("states the transition for an upgrade", () => {
    expect(planChangeEmailHtml(upgrade)).toContain("Your fewer plan changed from Free to Pro.");
  });

  test("states the transition for a downgrade", () => {
    expect(planChangeEmailHtml(downgrade)).toContain("Your fewer plan changed from Pro to Free.");
  });

  test("states the new plan when there is no previous one (checkout upsert)", () => {
    expect(planChangeEmailHtml(createdPro)).toContain("Your fewer plan is now Pro.");
    expect(planChangeEmailHtml(createdPro)).not.toContain("changed from");
  });

  test("ships inside the shared shell with the brand footer", () => {
    const html = planChangeEmailHtml(upgrade);
    expect(html).toContain("fewer.directory");
    expect(html).toContain("Interactive File &amp; System Graph Visualizer");
    expect(html).toContain("Your plan changed");
  });

  test("escapes a hostile plan value", () => {
    const html = planChangeEmailHtml({ ...upgrade, to_plan: "<script>alert(1)</script>" });
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  test("points at Settings → Account instead of the hidden plans doc", () => {
    const html = planChangeEmailHtml(upgrade);
    expect(html).toContain("Settings → Account");
    expect(html).not.toContain("/docs/plans");
  });
});

describe("planChangeEmailText", () => {
  test("mirrors the html copy in plain text", () => {
    const text = planChangeEmailText(downgrade);
    expect(text).toContain("Your fewer plan changed from Pro to Free.");
    expect(text).toContain("Settings -> Account");
    expect(text).not.toContain("<");
  });
});

describe("voucher receipt (T-314)", () => {
  test("months read as words", () => {
    expect(monthsLabel(1)).toBe("1 month");
    expect(monthsLabel(3)).toBe("3 months");
    expect(monthsLabel(null)).toBe("0 months");
  });

  test("the end date is formatted in UTC and survives junk", () => {
    expect(proUntilLabel("2027-03-08T10:00:00+00:00")).toBe("8 March 2027");
    expect(proUntilLabel("2027-01-01T00:30:00+00:00")).toBe("1 January 2027");
    expect(proUntilLabel(null)).toBeNull();
    expect(proUntilLabel("not-a-date")).toBeNull();
  });

  test("only a kind=voucher row is a voucher event", () => {
    expect(isVoucherEvent(redeemed)).toBe(true);
    expect(isVoucherEvent(upgrade)).toBe(false);
  });

  test("the subject names the code and the months added", () => {
    expect(voucherSubject(redeemed)).toBe("VCHRTEST1 redeemed — 3 months of Pro added");
    // Nothing was granted to a Team account, so the subject claims no months.
    expect(voucherSubject(teamRedeemed)).toBe("VCHRTEST1 redeemed");
  });

  test("the body states the code, the grant and the new end date", () => {
    const html = voucherEmailHtml(redeemed);
    expect(html).toContain("VCHRTEST1");
    expect(html).toContain("3 months of Pro");
    expect(html).toContain("Pro now runs until 8 March 2027");
    expect(html).toContain("Voucher redeemed");

    const text = voucherEmailText(redeemed);
    expect(text).toContain("VCHRTEST1");
    expect(text).toContain("8 March 2027");
    expect(text).not.toContain("<");
  });

  test("a Team redemption says the plan is unchanged instead of inventing a date", () => {
    const text = voucherEmailText(teamRedeemed);
    expect(text).toContain("Team");
    expect(text).toContain("plan is unchanged");
    expect(text).not.toContain("runs until");
    expect(voucherSubject(teamRedeemed)).not.toContain("added");
  });

  test("the sender dispatches on kind, so plan changes keep their template", () => {
    expect(emailParts(redeemed).subject).toBe(voucherSubject(redeemed));
    expect(emailParts(redeemed).html).toContain("VCHRTEST1");
    expect(emailParts(upgrade).subject).toBe("Your fewer plan is now Pro");
    expect(emailParts(upgrade).html).not.toContain("Voucher redeemed");
  });
});

describe("referral receipts (T-315)", () => {
  test("only the two referral kinds are referral events", () => {
    expect(isReferralEvent(referee)).toBe(true);
    expect(isReferralEvent(referrer)).toBe(true);
    expect(isReferralEvent(redeemed)).toBe(false);
    expect(isReferralEvent(upgrade)).toBe(false);
  });

  test("the referee is told the code and the time it bought", () => {
    expect(referralRefereeSubject(referee)).toBe("ABCD2345 applied — 1 month of Pro added");
    const text = referralRefereeEmailText(referee);
    expect(text).toContain("Referral code ABCD2345 was applied");
    expect(text).toContain("Pro now runs until 8 January 2027");
    expect(referralRefereeEmailHtml(referee)).toContain("Referral applied");
  });

  test("the referrer is told someone joined, and is never told who", () => {
    expect(referralReferrerSubject(referrer)).toBe(
      "Someone joined with ABCD2345 — 1 month of Pro added",
    );
    const text = referralReferrerEmailText(referrer);
    expect(text).toContain("Someone joined fewer with your code ABCD2345");
    expect(text).toContain("1 month of Pro for you");
    // No identity leak: not the referee's address, not their id, not their plan.
    expect(text).not.toContain("referee@example.com");
    expect(text).not.toContain("@");
    const html = referralReferrerEmailHtml(referrer);
    expect(html).not.toContain("referee@example.com");
    expect(html).toContain("Someone used your code");
  });

  test("a Team referrer is told the plan is unchanged, not given a fake date", () => {
    const teamReferrer = { ...referrer, from_plan: "team", to_plan: "team", pro_until: null };
    expect(referralReferrerSubject(teamReferrer)).toBe("Someone joined with ABCD2345");
    const text = referralReferrerEmailText(teamReferrer);
    expect(text).toContain("plan is unchanged");
    expect(text).not.toContain("runs until");
  });

  test("emailParts routes each kind to its own template", () => {
    expect(emailParts(referee).subject).toBe(referralRefereeSubject(referee));
    expect(emailParts(referrer).subject).toBe(referralReferrerSubject(referrer));
    expect(emailParts(redeemed).subject).toBe(voucherSubject(redeemed));
    expect(emailParts(upgrade).subject).toBe("Your fewer plan is now Pro");
    // A plain plan change must never pick up receipt wording.
    expect(emailParts(upgrade).html).not.toContain("Someone joined");
    expect(emailParts(upgrade).html).not.toContain("Voucher redeemed");
  });

  test("every receipt shares one closing sentence", () => {
    const granted = receiptDetail("2027-03-08T10:00:00+00:00");
    expect(granted).toContain("Pro now runs until 8 March 2027");
    expect(receiptDetail(null)).toContain("plan is unchanged");
    // ASCII mode is for the text body: no em dash, no arrow glyph.
    expect(receiptDetail("2027-03-08T10:00:00+00:00", true)).not.toContain("→");
  });
});

describe("planChangeRecordId", () => {
  test("reads the id from a Supabase Database Webhook body", () => {
    expect(planChangeRecordId({ type: "INSERT", table: "plan_change_events", record: { id: 42 } })).toBe(42);
  });

  test("accepts a numeric string id", () => {
    expect(planChangeRecordId({ record: { id: "42" } })).toBe(42);
  });

  test("rejects anything without a usable id", () => {
    expect(planChangeRecordId(null)).toBeNull();
    expect(planChangeRecordId({})).toBeNull();
    expect(planChangeRecordId({ record: {} })).toBeNull();
    expect(planChangeRecordId({ record: { id: "abc" } })).toBeNull();
    expect(planChangeRecordId({ record: { id: 1.5 } })).toBeNull();
    expect(planChangeRecordId("not a body")).toBeNull();
  });
});
