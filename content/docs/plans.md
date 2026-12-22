---
title: Plans
description: Guest, Free, Pro, and Team tiers: what each includes, prices, and how plans are managed.
---

Fewer's core runs entirely in the browser. Account tiers unlock two things: client features gated to signed-in or Pro accounts (see the Client Features table below), and server features (saved-graph storage, version snapshots, watch crawls, cloud OAuth connectors, invite emails, and large share payloads).

## Tiers

| Tier         | Price                | Included                                                                                                                                                     |
| ------------ | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Guest        | Free                 | Single-canvas layout, all exports (watermarked), hash sharing < 2,000 chars                                                                                  |
| Free account | $0                   | ~3 saved graphs, up to 3 saved themes, 30-day history, public sharing, watermarked exports                                                                   |
| Pro          | See the pricing page | Panel workspace (multi-view dock), tags, unlimited saves, unlimited saved themes, 1-yr history, unwatermarked exports, 5–10 watched indexes, large-payload short links |
| Team         | Ask                  | Org workspaces, private sharing/gallery, shared theme libraries, admin controls                                                                              |

## Client features by tier

Some client-side features require sign-in or a Pro plan. These are cosmetic gates: the server enforces all metered limits regardless.

| Feature                                                      | Guest | Free | Pro |
| ------------------------------------------------------------ | ----- | ---- | --- |
| Panel workspace (multi-view dock, split views, corner grips) | ✗     | ✗    | ✓   |
| Tags (tag panel, tag menus, tag filter)                      | ✗     | ✗    | ✓   |
| Saved graphs sidebar                                         | ✗     | ✓    | ✓   |
| Graph Analytics                                              | ✗     | ✓    | ✓   |
| Connection motion (animated connections)                     | ✗     | ✓    | ✓   |
| Custom theme editor                                          | ✗     | ✓    | ✓   |
| Saved themes (cloud library, 3 on Free)                      | ✗     | ✓    | ✓   |
| Advanced import formats (JSON, script)                       | ✗     | ✓    | ✓   |
| Export without watermark                                     | ✗     | ✗    | ✓   |
| Watch digests (nightly crawl + email)                        | ✗     | ✗    | ✓   |
| Gallery publishing                                           | ✗     | ✓    | ✓   |

### Guest

No account needed. Everything runs locally: disk import, public URLs, all editing and layout, and every export format (SVG, PNG, JSON, CSV, DOT, script, tree). Exports carry the fewer watermark. Share small graphs by encoded-hash link: the compressed hash must stay under **2,000 characters**; larger graphs need a Free account (sign in to store them with a short `#s:` link). No saved graphs, no history, no watched indexes, no cloud connectors.

### Free account

A signed-in account with no recurring price. Around 3 saved graphs and up to 3 saved themes (updating an existing one is never blocked, in either case), a 30-day automatic version history per graph, public "anyone with the link" sharing, the public gallery, and hash/`#s:` short links for moderate payloads. Exports still carry the fewer watermark, and watch digests (and the Watched tab) are Pro. Server quotas are enforced in the API routes themselves: the UI just surfaces the error.

### Pro

For power users: the panel workspace (multi-view dock with split views), tags, unlimited saved graphs, a full year of version history, unlimited cloud-saved custom themes, exports without the fewer watermark, up to 10 watched indexes with the nightly change digest, a crawl quota for large imports, and DB-backed short links for large payloads. Private cloud connectors (GitHub, Drive, OneDrive, SharePoint, Azure), invite-only sharing and sharing a graph with people (members) are also Pro. **The current prices, in four currencies and with the yearly discount, are on the [pricing page](/pricing)**; there is no checkout yet, so a plan is set up by hand.

### Team

Everything in Pro plus org-level tooling for shared workspaces: org workspaces, private sharing and a private gallery, shared theme libraries, and admin controls. Team-specific features are rolling out incrementally; the entitlement row is ready at the account level today.

## How plans are managed

Plans live on each account in the database (`profiles.plan`, one of `free` / `pro` / `team`) and are **assigned by the operator directly in the database**: there is no self-serve checkout while the payment gateway is disabled.

The payment gateway (Stripe) is behind a **feature flag** that is **switched off by default**:

- Server: `BILLING_ENABLED=false`: all `/api/billing/*` routes return 503.
- Client: `NEXT_PUBLIC_BILLING_ENABLED=false`: the app hides upgrade/checkout buttons and shows plan-aware status copy instead.

To change a user's plan while the flag is off, run SQL in Supabase Studio (the service role is the only writer: column-level revokes stop users flipping their own plan):

```sql
-- see the current plan
select user_id, plan from profiles;

-- grant Pro
update profiles set plan = 'pro' where user_id = '<uuid>';

-- grant Team
update profiles set plan = 'team' where user_id = '<uuid>';

-- back to Free
update profiles set plan = 'free' where user_id = '<uuid>';
```

A grant can also be time-bounded: `pro_until` holds the expiry, and `NULL` means “no expiry” (every Stripe and operator grant). The plan in force is computed on read, so a past timestamp reads as Free with nothing to run:

```sql
-- Pro for a month, then back to Free on its own
update profiles set plan = 'pro', pro_until = now() + interval '1 month' where user_id = '<uuid>';

-- clear the expiry to make the grant permanent again
update profiles set pro_until = null where user_id = '<uuid>';
```

Any metered API route re-reads the plan on every request, so a plan change takes effect immediately and requires no deploy (only service-role SQL via Studio: never the anon/authenticated roles).

## Referrals

Every account can create **one code** in **Settings → Account → Invite friends**. The card shows the code, a shareable link (`/app?ref=CODE`) and how many people have joined with it.

- A new account that pastes the code on the signup form gets **Pro for 1 month**.
- The code's owner gets **1 month of Pro** for each account that joins with it.
- One referral per account, ever: a code can be used once by an account, and nobody can redeem their own.
- Referral Pro **stacks with itself** (a second referral extends the current end date) and never downgrades a Team account.
- The grant **lapses on its own**: when the month is up the account is Free again, with nothing to do. Unlike an operator-granted plan, a lapse sends no email; a grant does (see below).
- While it lasts, referral Pro is ordinary Pro: every limit and client feature on this page applies.

Codes are 8 characters from an alphabet without `0`/`O` and `1`/`I`, so they survive being read aloud. Redemption runs server-side in a single database transaction (`redeem_referral`), so two people cannot both spend the last use of a limited code and a retry cannot grant twice.

### What you are told

**Both sides get a receipt** naming the code, how many months were added and the date Pro now runs until:

- the **referee** gets *"ABCD2345 applied: 1 month of Pro added"*,
- the **referrer** gets *"Someone joined with ABCD2345: 1 month of Pro added"*. It never names the person who joined: the referral is between them and fewer.

The receipt is sent even when the grant only **extends** an existing Pro account (nothing about the plan changed, but the time did), and even when nothing was granted because the account is **Team**. Only one case is silent, by design: the **lapse** at the end of the grant (the row is not rewritten; expiry is computed on read).

**Settings → Account** shows the current end date on the plan row ("Pro ends 30 Dec 2026", or "No expiry: nothing to renew" for a subscription), and the Invite friends card below it keeps the referral count.

A paid subscription supersedes a referral grant: the checkout and subscription webhooks clear `pro_until`, so a paying account is never ended by a leftover referral timestamp. The cost is that cancelling the subscription drops any referral month you still had.

Self-hosted installs need migration `0069_referrals.sql`, which carries the tables, the `profiles.pro_until` column and the function, and `0077_referral_receipts.sql` for the two receipts; without the first the card reports that referrals are not configured.

## Vouchers

A **voucher** is a code fewer hands out (a launch, a conference, a sale, a goodwill gesture) that adds Pro time to the account that redeems it. It exists so a promotion does not need anyone to run SQL against `profiles` for every person who asks: the operator creates one code, and whoever has it upgrades themselves.

- Redeem in **Settings → Account → Redeem a voucher**. The code is the only thing you type; the upgrade lands immediately.
- **One code, one account**: an account can redeem each voucher once, but may redeem several different vouchers over time (unlike a referral, which is once ever).
- Voucher Pro **stacks** (it extends a live end date rather than replacing it) and never downgrades a Team account. It uses the same `profiles.pro_until` as a referral, so voucher months and referral months add up.
- **The grant lapses on its own**, exactly like a referral: when the months run out the account is Free again with nothing to run, and no email is sent for the lapse.
- A voucher can be **limited** (a maximum number of redemptions) and can **expire** on a date the operator chose. Redemption runs server-side in one database transaction (`redeem_voucher`), so two people cannot both spend the last use of a limited code and a retry cannot grant twice.
- An **operator-issued** code is at least 8 characters and is normalised to uppercase letters and digits: paste it with or without the dashes.
- **You get a receipt**: redeeming emails the code, how many months were added and the date Pro now runs until. It is sent even when the account already had Pro (the extension case) and even when nothing was added because the account is Team.

Voucher codes are created only with the operator's service-role key (`bun run voucher:new`, below), never from the app. There is no self-serve way to mint one, by design.

### Running a promotion

```bash
# 12 random characters: the safe default when you do not need a readable code
bun run voucher:new -- --months 3 --max-uses 100 --label "Launch 2027"

# a readable code for a campaign, expiring at the end of 31 Jan 2027
bun run voucher:new -- --months 1 --code BLACKFRIDAY --max-uses 500 --expires 2027-01-31

# how a promotion is doing, and who redeemed it
bun run voucher:list
bun run voucher:list -- --code BLACKFRIDAY
```

`voucher:list --code` prints one line per redemption with the account email and the Pro end date it produced, which is the tracking record for the promotion. To **revoke** a code early, set its expiry to now:

```sql
update public.vouchers set expires_at = now() where code = 'BLACKFRIDAY';
```

Self-hosted installs need migration `0075_vouchers.sql` (the tables, the function and the reporting view) and `0076_voucher_receipts.sql` (the receipt email) plus `SUPABASE_SERVICE_ROLE_KEY` in the environment for `voucher:new`/`voucher:list`; without the first the card reports that vouchers are not configured. Voucher receipts ride the same `plan_change_events` outbox as plan changes, so the same webhook or cron delivers them.

## Plan change emails

Whenever your plan changes (an upgrade, a downgrade, a first Pro grant, or a change made by an operator) fewer emails the address on your account. The message says what the plan changed from and to, and points at **Settings → Account** for what your plan includes and how much of it you are using. Plan limits apply immediately; the email is the receipt.

Only real transitions are emailed: a change that leaves your plan exactly as it was sends nothing.

## How limits work

Limits are enforced server-side in the API routes (403 `plan_limit`). Nothing local ever stops working: when you hit a cap you can still edit, export, and use everything in the browser: you just can't add new saved rows until you upgrade or remove some. Existing graphs, themes and watches are never deleted when a limit applies.

## Why this split?

fewer is AGPLv3: you can always self-host the whole app for free. The paid tiers pay for the servers that make the hosted version convenient: encrypted OAuth token storage, nightly crawls, version snapshot storage, and email delivery.

## Next Steps

- [Accounts](/docs/accounts): sign in and saved graphs
- [Watch File Indexes](/docs/watch): the nightly digest
- [Cloud Storage](/docs/cloud): linked cloud accounts
