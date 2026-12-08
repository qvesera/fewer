-- 0075_vouchers.sql
--
-- Vouchers (T-313). A voucher is an operator-minted code that grants a fixed
-- number of Pro months to whoever redeems it. It is the referral program's
-- mirror image: same grant model (`profiles.pro_until` + effectivePlan, 0069),
-- same single-transaction redemption, but the code is created by the operator
-- (a promotion, a conference, a support goodwill gesture) rather than by a
-- user, and the number of months is per voucher instead of hardcoded.
--
-- Why this exists while BILLING_ENABLED is off: plans are assigned by operator
-- SQL, which does not scale to a promotion. A voucher is one row the operator
-- inserts; redemption is self-serve and recorded.
--
-- Public-repo safety: nothing here can be minted from application code. The
-- tables carry RLS with no grants for anon/authenticated, `redeem_voucher` has
-- EXECUTE revoked from both roles, and no HTTP route creates a voucher — the
-- only mint path is scripts/vouchers.ts, which needs SUPABASE_SERVICE_ROLE_KEY
-- (never in the repo or the client bundle). Reading this file grants nobody the
-- ability to create a voucher or to grant themselves Pro.
--
-- Numbered 0075: 0073 and 0074 are the content_pages reseeds that shipped with
-- the passkey work, and a duplicate version can never be recorded in
-- supabase_migrations (see the migrations rules). A gap is fine; a collision is
-- not.
--
-- Idempotent: tables/indexes use `if not exists`, the function and view are
-- replaced.

-- ── Vouchers ────────────────────────────────────────────────────────────────
-- `label` is the campaign name for the ops report ("Launch 2027", "FOSDEM").
-- `months` is what a redemption grants; the check caps a typo at five years.
-- `max_uses` NULL = unlimited, `expires_at` NULL = never expires
-- (set `expires_at = now()` to revoke one).
create table if not exists public.vouchers (
  code       text primary key,
  label      text,
  months     int not null default 1 check (months > 0 and months <= 60),
  max_uses   int check (max_uses is null or max_uses > 0),
  used_count int not null default 0,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

comment on table public.vouchers is
  'Operator-minted promo codes. Mint with scripts/vouchers.ts (service role); no app route writes here.';

-- ── Redemptions ─────────────────────────────────────────────────────────────
-- The tracking record: one row per code per account, so a promotion can be
-- measured after the fact. `unique (code, user_id)` lets one account redeem
-- several different vouchers (unlike referral_usages, which is one ever) while
-- a retry or a race cannot grant the same voucher twice.
--
-- `granted_until` is the Pro expiry the redemption produced, NULL when nothing
-- was granted because the account is Team (Team outranks Pro).
--
-- `on delete restrict`: deleting a voucher must not silently erase who used it.
-- Revoke a voucher by setting expires_at, not by deleting the row.
create table if not exists public.voucher_redemptions (
  id            bigserial primary key,
  code          text not null references public.vouchers (code) on delete restrict,
  user_id       uuid not null references auth.users (id) on delete cascade,
  months        int not null,
  granted_until timestamptz,
  redeemed_at   timestamptz not null default now(),
  unique (code, user_id)
);

create index if not exists voucher_redemptions_user_idx
  on public.voucher_redemptions (user_id);

comment on table public.voucher_redemptions is
  'One row per (voucher, account): who redeemed which promotion, when, and what it granted.';

-- Both tables are read and written only with the service role (the redeem route
-- and scripts/vouchers.ts): RLS on, no grants, no policies. Same posture as
-- referral_codes/referral_usages (0069) — a user session never sees who else
-- used a code, and never writes its own grant.
alter table public.vouchers enable row level security;
alter table public.voucher_redemptions enable row level security;
revoke all on public.vouchers from anon, authenticated;
revoke all on public.voucher_redemptions from anon, authenticated;


-- ── Redemption ──────────────────────────────────────────────────────────────
-- One transaction: lock the voucher row, validate, record the redemption, then
-- grant the months. Status comes back as text so the route maps it to an HTTP
-- code without parsing exceptions:
--   ok | unknown_code | expired | exhausted | already_used
--
-- `p_user` must come from the caller's session (never the request body): the
-- function runs with the definer's privileges, so a signed-in session with the
-- public anon key can never call it with someone else's uuid (EXECUTE revoked
-- below).
create or replace function public.redeem_voucher(
  p_code text,
  p_user uuid
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_voucher public.vouchers;
  v_plan    public.plan;
  v_until   timestamptz;
begin
  if p_code is null or p_user is null then
    return 'unknown_code';
  end if;

  -- for update: two accounts spending the last use of a limited voucher at the
  -- same moment must serialise on the row, not both pass the max_uses check.
  select * into v_voucher
    from public.vouchers v
   where v.code = upper(btrim(p_code))
     for update;

  if not found then
    return 'unknown_code';
  end if;
  if v_voucher.expires_at is not null and v_voucher.expires_at <= now() then
    return 'expired';
  end if;
  if v_voucher.max_uses is not null and v_voucher.used_count >= v_voucher.max_uses then
    return 'exhausted';
  end if;
  if exists (
    select 1 from public.voucher_redemptions r
     where r.code = v_voucher.code and r.user_id = p_user
  ) then
    return 'already_used';
  end if;

  -- Team outranks Pro: record the redemption, change nothing. v_until stays
  -- NULL, which is what granted_until means. `is distinct from` is NULL-safe:
  -- an account with no profiles row yet (NULL plan) must still get its grant,
  -- and `null <> 'team'` would be null and silently skip it.
  select p.plan into v_plan from public.profiles p where p.user_id = p_user;
  if v_plan is distinct from 'team'::public.plan then
    -- Stacking extends the current expiry (never shortens it); a lapsed or
    -- missing one starts from now. Identical to redeem_referral (0069), so a
    -- voucher month and a referral month add up instead of overwriting.
    -- The write fires profiles_plan_changed (0057) when the plan moves, which
    -- is the receipt.
    insert into public.profiles as p (user_id, plan, pro_until)
    values (p_user, 'pro'::public.plan, now() + make_interval(months => v_voucher.months))
    on conflict (user_id) do update
      set plan = 'pro'::public.plan,
          pro_until = greatest(now(), coalesce(p.pro_until, now()))
                      + make_interval(months => v_voucher.months)
    returning pro_until into v_until;
  end if;

  insert into public.voucher_redemptions (code, user_id, months, granted_until)
  values (v_voucher.code, p_user, v_voucher.months, v_until);

  update public.vouchers
     set used_count = used_count + 1
   where code = v_voucher.code;

  return 'ok';
end;
$$;

-- Service role only: a signed-in session must not call this with someone
-- else's uuid, and must not reach it with the public anon key at all.
revoke execute on function public.redeem_voucher(text, uuid) from public;
revoke execute on function public.redeem_voucher(text, uuid) from anon;
revoke execute on function public.redeem_voucher(text, uuid) from authenticated;

-- ── The ops report ──────────────────────────────────────────────────────────
-- Who redeemed which promotion, with the account email (profiles has none, and
-- auth.users is not exposed through PostgREST). Owner-rights view on purpose:
-- reading emails needs the definer, so the GRANT is the gate, not RLS — anon
-- and authenticated are revoked below and only the service role can select.
create or replace view public.voucher_usage as
select
  v.code,
  v.label,
  v.months,
  v.max_uses,
  v.used_count,
  v.expires_at,
  r.user_id,
  u.email,
  r.months as granted_months,
  r.granted_until,
  r.redeemed_at
from public.vouchers v
left join public.voucher_redemptions r on r.code = v.code
left join auth.users u on u.id = r.user_id;

revoke all on public.voucher_usage from anon, authenticated;
