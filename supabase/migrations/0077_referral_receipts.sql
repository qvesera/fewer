-- 0077_referral_receipts.sql
--
-- Referral receipts (T-315). The referral program had the same hole the voucher
-- receipt just closed: a referral that only extends an existing Pro account
-- queues nothing (no plan change), and the code's owner hears nothing after
-- their first grant. Both sides should be told, because both sides got time.
--
-- Reuses the receipt mechanism from 0076 rather than adding a second pipeline:
-- the outbox, its claim/retry/webhook/cron delivery and the notifier are shared.
--
--   kind = 'referral_referee'  → "your code was applied, N months of Pro"
--   kind = 'referral_referrer' → "someone joined with your code, N months of Pro"
--
-- The referrer's copy never names the referee: the referral is between the
-- referrer and fewer, and the referee's identity is not theirs to receive.
--
-- `voucher_code` becomes `code`: one column describes the code an email is
-- about, whichever program issued it. Guarded so this stays re-runnable.
--
-- Idempotent: the rename is conditional, the function is replaced.
-- Numbered 0077 (0076_voucher_receipts.sql is the previous one).

-- ── One column for "the code this email is about" ───────────────────────────
do $$
begin
  if exists (
    select 1 from information_schema.columns
     where table_schema = 'public'
       and table_name = 'plan_change_events'
       and column_name = 'voucher_code'
  ) and not exists (
    select 1 from information_schema.columns
     where table_schema = 'public'
       and table_name = 'plan_change_events'
       and column_name = 'code'
  ) then
    alter table public.plan_change_events rename column voucher_code to code;
  end if;
end;
$$;

comment on column public.plan_change_events.code is
  'The voucher or referral code this receipt is about (NULL for a plain plan change).';


-- ── Redemption, both sides, one transaction ─────────────────────────────────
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
  v_code           public.referral_codes;
  v_referee_plan   public.plan;
  v_referrer_plan  public.plan;
  v_referee_until  timestamptz;
  v_referrer_until timestamptz;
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

  -- Both grants below are receipts of their own, so the plan-change trigger
  -- must not also queue the generic email for either side.
  perform set_config('fewer.suppress_plan_email', 'on', true);

  -- Referee: Pro for p_referee_months. Stacking extends the current expiry
  -- (never shortens it). Team outranks Pro: nothing is written, and the receipt
  -- says so.
  select p.plan into v_referee_plan from public.profiles p where p.user_id = p_referee;
  if v_referee_plan is distinct from 'team'::public.plan then
    insert into public.profiles as p (user_id, plan, pro_until)
    values (p_referee, 'pro'::public.plan, now() + make_interval(months => p_referee_months))
    on conflict (user_id) do update
      set plan = 'pro'::public.plan,
          pro_until = greatest(now(), coalesce(p.pro_until, now()))
                      + make_interval(months => p_referee_months)
    returning pro_until into v_referee_until;
  end if;

  -- Referrer: the same rules, and the same Team exception.
  if p_referrer_months > 0 then
    select p.plan into v_referrer_plan from public.profiles p where p.user_id = v_code.owner;
    if v_referrer_plan is distinct from 'team'::public.plan then
      insert into public.profiles as p (user_id, plan, pro_until)
      values (v_code.owner, 'pro'::public.plan, now() + make_interval(months => p_referrer_months))
      on conflict (user_id) do update
        set plan = 'pro'::public.plan,
            pro_until = greatest(now(), coalesce(p.pro_until, now()))
                        + make_interval(months => p_referrer_months)
      returning pro_until into v_referrer_until;
    end if;
  end if;

  -- Receipts. A zero-month side did nothing, so it gets no email; the plan
  -- after the grant is Team for Team, Pro for everyone else.
  if p_referee_months > 0 then
    insert into public.plan_change_events
      (user_id, email, from_plan, to_plan, kind, code, months, pro_until)
    values (
      p_referee,
      (select u.email from auth.users u where u.id = p_referee),
      v_referee_plan,
      case when v_referee_plan = 'team'::public.plan then 'team'::public.plan else 'pro'::public.plan end,
      'referral_referee',
      v_code.code,
      p_referee_months,
      v_referee_until
    );
  end if;

  if p_referrer_months > 0 then
    insert into public.plan_change_events
      (user_id, email, from_plan, to_plan, kind, code, months, pro_until)
    values (
      v_code.owner,
      (select u.email from auth.users u where u.id = v_code.owner),
      v_referrer_plan,
      case when v_referrer_plan = 'team'::public.plan then 'team'::public.plan else 'pro'::public.plan end,
      'referral_referrer',
      v_code.code,
      p_referrer_months,
      v_referrer_until
    );
  end if;

  return 'ok';
end;
$$;

-- Service role only: a signed-in session must not call this with someone else's
-- uuid, and must not reach it with the public anon key at all.
revoke execute on function public.redeem_referral(text, uuid, int, int) from public;
revoke execute on function public.redeem_referral(text, uuid, int, int) from anon;

-- ── The voucher function, on the renamed column ─────────────────────────────
-- `voucher_code` is `code` now, so redeem_voucher() has to be replaced too —
-- otherwise it inserts into a column that no longer exists and every redemption
-- fails. Same body as 0076, one identifier changed.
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

  perform set_config('fewer.suppress_plan_email', 'on', true);

  select p.plan into v_plan from public.profiles p where p.user_id = p_user;
  if v_plan is distinct from 'team'::public.plan then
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

  insert into public.plan_change_events
    (user_id, email, from_plan, to_plan, kind, code, months, pro_until)
  values (
    p_user,
    (select u.email from auth.users u where u.id = p_user),
    v_plan,
    case when v_plan = 'team'::public.plan then 'team'::public.plan else 'pro'::public.plan end,
    'voucher',
    v_voucher.code,
    v_voucher.months,
    v_until
  );

  return 'ok';
end;
$$;

revoke execute on function public.redeem_voucher(text, uuid) from public;
revoke execute on function public.redeem_voucher(text, uuid) from anon;
revoke execute on function public.redeem_voucher(text, uuid) from authenticated;

revoke execute on function public.redeem_referral(text, uuid, int, int) from authenticated;
