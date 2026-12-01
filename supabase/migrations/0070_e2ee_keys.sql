-- 0070_e2ee_keys.sql
--
-- Server-blind envelope for account data keys (ADK) used by E2EE saved graphs
-- (T-279). The wrapped ADK can only be unwrapped client-side with the user's
-- passphrase (KEK = PBKDF2-SHA256, 600k iters). Supabase never sees the ADK or
-- the passphrase; it only stores and returns the blob.
--
-- Idempotent: safe to re-run on a database that already has this table.
-- Numbered above the current max (0069_referrals.sql).

create table if not exists public.e2ee_keys (
  user_id uuid primary key references auth.users (id) on delete cascade,
  wrapped_adk jsonb not null,
  -- Envelope of a known constant sealed under the ADK: lets a recovery code be
  -- verified without the passphrase. Opaque to the server, like wrapped_adk.
  adk_check jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Idempotent column add for databases created by an earlier run of this file.
alter table public.e2ee_keys add column if not exists adk_check jsonb;

alter table public.e2ee_keys enable row level security;

drop policy if exists "e2ee_keys_select" on public.e2ee_keys;
create policy "e2ee_keys_select" on public.e2ee_keys
  for select using (auth.uid() = user_id);

drop policy if exists "e2ee_keys_insert" on public.e2ee_keys;
create policy "e2ee_keys_insert" on public.e2ee_keys
  for insert with check (auth.uid() = user_id);

drop policy if exists "e2ee_keys_update" on public.e2ee_keys;
create policy "e2ee_keys_update" on public.e2ee_keys
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "e2ee_keys_delete" on public.e2ee_keys;
create policy "e2ee_keys_delete" on public.e2ee_keys
  for delete using (auth.uid() = user_id);

-- Auto-update updated_at on save (uses set_updated_at() from 0003).
drop trigger if exists e2ee_keys_set_updated_at on public.e2ee_keys;
create trigger e2ee_keys_set_updated_at
  before update on public.e2ee_keys
  for each row execute function public.set_updated_at();

create index if not exists e2ee_keys_user_idx on public.e2ee_keys (user_id);