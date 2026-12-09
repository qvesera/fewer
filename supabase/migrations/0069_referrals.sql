-- 0069_referrals.sql
--
-- Referral program (T-280). Every account can mint one code; a new account that
-- pastes that code at signup gets Pro for a fixed number of months, and the code
-- owner earns the same number of months for every successful referral.
--
-- Why `profiles.pro_until` rather than a new plan value: `profiles.plan` is the
-- static entitlement enum (free | pro | team) and stays the record of what the
-- account *is*. `pro_until` adds the missing time dimension:
--   NULL          → no expiry (every row the Stripe webhook writes today, and
--                   every operator-granted plan: unchanged behaviour),
--   future        → Pro until then,
--   past          → the grant has lapsed.
-- The effective plan is computed on read (src/lib/fewer/plans.ts::
-- effectivePlan), so an expired referral needs no cron and no second writer.
--
-- Writes: `plan` and `pro_until` remain service-role-only. 0022/0026 revoked
-- table-level INSERT/UPDATE on profiles and granted only the account-form
-- columns, and privileges are additive per column — so a column added here is
-- writable by nobody but the service role and the table owner. Redemption runs
-- in redeem_referral(), a security-definer function called with the service
-- role, so a user session never writes `plan`.
--
-- Idempotent: tables/indexes use `if not exists`, the function is replaced.

-- ── Time-bounded Pro ────────────────────────────────────────────────────────
alter table public.profiles
  add column if not exists pro_until timestamptz;

comment on column public.profiles.pro_until is
  'Referral-granted Pro expiry. NULL = no expiry (permanent grant / Stripe subscription).';

-- ── Codes and redemptions ───────────────────────────────────────────────────
-- `owner` is unique: one code per account.
create table if not exists public.referral_codes (
  code       text primary key,
  owner      uuid not null unique references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz,                       -- NULL = never expires
  max_uses   int check (max_uses is null or max_uses > 0),  -- NULL = unlimited
  used_count int not null default 0
);

-- `referee` is unique: one referral per account, ever. The rule lives in the
-- schema, not in the route, so a retry or a race cannot redeem twice.
create table if not exists public.referral_usages (
  id         bigserial primary key,
  code       text not null references public.referral_codes (code) on delete cascade,
  referee    uuid not null unique references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Both tables are read and written only through the API routes with the service
-- role (getServiceSupabase), so: RLS on, no grants, no policies. Same posture as
-- plan_change_events (0057) — never expose referral usage to a user session.
alter table public.referral_codes enable row level security;
alter table public.referral_usages enable row level security;
revoke all on public.referral_codes from anon, authenticated;
revoke all on public.referral_usages from anon, authenticated;

-- ── Redemption ──────────────────────────────────────────────────────────────
-- One transaction: lock the code row, validate, record the usage, then grant the
-- months to both accounts. Status is returned as text so the route can map it to
-- an HTTP code without parsing exceptions:
--   ok | unknown_code | expired | exhausted | already_used | self_referral
--
-- `p_referee` must come from the caller's session (never the request body); the
-- function runs with the definer's privileges, so callers are limited by the
-- execute revoke below.
create or replace function public.redeem_referral(
  p_code            text,
  p_referee         uuid,
  p_referee_months  int default 1,
  p_referrer_months int default 1
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code public.referral_codes;
begin
  if p_code is null or p_referee is null then
    return 'unknown_code';
  end if;
  if p_referee_months < 0 or p_referrer_months < 0 then
    return 'unknown_code';
  end if;

  -- One referral per account, ever (also enforced by referral_usages.referee).
  if exists (select 1 from public.referral_usages u where u.referee = p_referee) then
    return 'already_used';
  end if;

  -- for update: two referees pasting the last single-use code at the same
  -- moment must serialise on the row, not both pass the max_uses check.
  select * into v_code
    from public.referral_codes c
   where c.code = upper(btrim(p_code))
     for update;

  if not found then
    return 'unknown_code';
  end if;
  if v_code.owner = p_referee then
    return 'self_referral';
  end if;
  if v_code.expires_at is not null and v_code.expires_at <= now() then
    return 'expired';
  end if;
  if v_code.max_uses is not null and v_code.used_count >= v_code.max_uses then
    return 'exhausted';
  end if;

  insert into public.referral_usages (code, referee)
  values (v_code.code, p_referee);

  update public.referral_codes
     set used_count = used_count + 1
   where code = v_code.code;

  -- Referee: Pro for p_referee_months. Stacking extends the current expiry
  -- (never shortens it) and a Team account keeps its plan — Team outranks Pro.
  -- This write fires profiles_plan_changed (0057), so the referee gets the usual
  -- plan-change email as the receipt.
  insert into public.profiles as p (user_id, plan, pro_until)
  values (p_referee, 'pro'::public.plan, now() + make_interval(months => p_referee_months))
  on conflict (user_id) do update
    set plan = case when p.plan = 'team' then p.plan else 'pro'::public.plan end,
        pro_until = case
          when p.plan = 'team' then p.pro_until
          else greatest(now(), coalesce(p.pro_until, now()))
               + make_interval(months => p_referee_months)
        end;

  -- Referrer: Pro for p_referrer_months, same rules. A zero-month side is
  -- skipped so it leaves no spurious plan-change event.
  if p_referrer_months > 0 then
    insert into public.profiles as p (user_id, plan, pro_until)
    values (v_code.owner, 'pro'::public.plan, now() + make_interval(months => p_referrer_months))
    on conflict (user_id) do update
      set plan = case when p.plan = 'team' then p.plan else 'pro'::public.plan end,
          pro_until = case
            when p.plan = 'team' then p.pro_until
            else greatest(now(), coalesce(p.pro_until, now()))
                 + make_interval(months => p_referrer_months)
          end;
  end if;

  return 'ok';
end;
$$;

-- Service role only: a signed-in session must not call this with someone else's
-- uuid.
revoke execute on function public.redeem_referral(text, uuid, int, int) from public;
revoke execute on function public.redeem_referral(text, uuid, int, int) from anon;
revoke execute on function public.redeem_referral(text, uuid, int, int) from authenticated;
