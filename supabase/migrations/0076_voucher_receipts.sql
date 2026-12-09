-- 0076_voucher_receipts.sql
--
-- Voucher receipt email (T-314). Redeeming a voucher used to produce, at best,
-- the generic plan-change receipt — which never mentions the code, the months
-- added or the new end date — and nothing at all when the account was already
-- Pro (no plan change, so 0057's trigger stays quiet). A voucher you paid for
-- or were given deserves its own receipt.
--
-- One pipeline, not two: the receipt rides plan_change_events, so the claim /
-- retry / instant-webhook / cron machinery in planChangeNotify.ts is reused and
-- there is still exactly one outbox. A `kind` column tells the notifier which
-- template to render; `voucher_code`, `months` and `pro_until` carry what the
-- plan-change row cannot.
--
-- Exactly one email per redemption: redeem_voucher sets a transaction-local
-- marker that log_plan_change() honours, so the trigger does not ALSO queue a
-- plain plan-change row for the free → pro transition it is about to see.
--
-- Idempotent: columns use `if not exists`, both functions are replaced.
--
-- Numbered 0076: 0075_vouchers.sql is the voucher schema, and a duplicate
-- version can never be recorded in supabase_migrations.

-- ── What kind of event is this? ─────────────────────────────────────────────
alter table public.plan_change_events
  add column if not exists kind text not null default 'plan';

alter table public.plan_change_events
  add column if not exists voucher_code text;

alter table public.plan_change_events
  add column if not exists months int;

alter table public.plan_change_events
  add column if not exists pro_until timestamptz;

comment on column public.plan_change_events.kind is
  'plan = the plan moved; voucher = a voucher was redeemed (its own receipt template).';

comment on column public.plan_change_events.pro_until is
  'Expiry the change produced, so the receipt can state the new end date.';

-- The pending sweep only ever looks at `sent_at is null`; vouchers do not need
-- an index of their own.

-- ── The plan-change trigger: stand aside for a voucher ──────────────────────
-- `current_setting(..., true)` returns NULL when the marker was never set, so a
-- normal plan change (webhook, operator SQL, referral) is unaffected.
create or replace function public.log_plan_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_from public.plan;
begin
  -- A voucher redemption queues its own, more specific receipt; two emails for
  -- one action would be noise.
  if current_setting('fewer.suppress_plan_email', true) = 'on' then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    -- `is distinct from`: a Stripe status churn that does not move the plan
    -- (trialing → active, past_due → active) is not a plan change.
    if old.plan is distinct from new.plan then
      v_from := old.plan;
    else
      return new;
    end if;
  else
    -- INSERT: only a row created above 'free' is a change (the checkout
    -- upsert in applyCheckoutCompleted writes plan = 'pro' directly).
    if new.plan = 'free'::public.plan then
      return new;
    end if;
    v_from := null;
  end if;

  insert into public.plan_change_events (user_id, email, from_plan, to_plan, pro_until)
  values (
    new.user_id,
    (select u.email from auth.users u where u.id = new.user_id),
    v_from,
    new.plan,
    new.pro_until
  );
  return new;
end;
$$;

revoke execute on function public.log_plan_change() from public;


-- ── Redemption now queues its own receipt ───────────────────────────────────
-- Same transaction, same rules as 0075. The only additions are the marker that
-- silences the plain plan-change row and the receipt row itself, which is
-- written even when nothing was granted (a Team account), so whoever spent a
-- code always hears back.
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

  -- Everything below is one receipt, so the plan-change trigger must not queue
  -- a second, less specific email for the free → pro step.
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

  -- The receipt: same outbox as plan changes, its own template. `email` is
  -- copied from auth.users for the same reason 0057 does it — profiles has no
  -- email column, and the address on file is the one to write to.
  insert into public.plan_change_events
    (user_id, email, from_plan, to_plan, kind, voucher_code, months, pro_until)
  values (
    p_user,
    (select u.email from auth.users u where u.id = p_user),
    v_plan,
    -- The plan after the grant: Team stays Team, anything else is now Pro.
    -- (Not `coalesce(v_plan, 'pro')` — a free account has a non-null 'free',
    -- so that would record the receipt as "pro → free".)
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
