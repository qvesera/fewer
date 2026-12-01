-- 0071_e2ee_passkey_keys.sql
--
-- Optional passkey unlock path for E2EE saved graphs (T-299).
-- One row per WebAuthn credential: the account data key (ADK) sealed under a
-- KEK expanded (HKDF-SHA256) from that credential's PRF extension output. The
-- authenticator computes the PRF secret; Supabase never sees it or the ADK.
--
-- A passkey unlock never replaces the passphrase blob in e2ee_keys — the
-- passphrase + recovery code stay the recovery path, because a lost passkey
-- cannot reproduce its PRF output.
--
-- Idempotent: safe to re-run on a database that already has this table.
-- Numbered above the current max (0070_e2ee_keys.sql).

create table if not exists public.e2ee_passkey_keys (
  user_id uuid not null references auth.users (id) on delete cascade,
  -- base64url WebAuthn credential id (raw bytes, not the JSON id field).
  credential_id text not null,
  -- { v, kdf:"HKDF-SHA256", iter:0, salt, iv, ct } — same shape as e2ee_keys.
  wrapped_adk jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, credential_id)
);

alter table public.e2ee_passkey_keys enable row level security;

drop policy if exists "e2ee_passkey_keys_select" on public.e2ee_passkey_keys;
create policy "e2ee_passkey_keys_select" on public.e2ee_passkey_keys
  for select using (auth.uid() = user_id);

drop policy if exists "e2ee_passkey_keys_insert" on public.e2ee_passkey_keys;
create policy "e2ee_passkey_keys_insert" on public.e2ee_passkey_keys
  for insert with check (auth.uid() = user_id);

drop policy if exists "e2ee_passkey_keys_update" on public.e2ee_passkey_keys;
create policy "e2ee_passkey_keys_update" on public.e2ee_passkey_keys
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "e2ee_passkey_keys_delete" on public.e2ee_passkey_keys;
create policy "e2ee_passkey_keys_delete" on public.e2ee_passkey_keys
  for delete using (auth.uid() = user_id);

-- Auto-update updated_at on save (uses set_updated_at() from 0003).
drop trigger if exists e2ee_passkey_keys_set_updated_at on public.e2ee_passkey_keys;
create trigger e2ee_passkey_keys_set_updated_at
  before update on public.e2ee_passkey_keys
  for each row execute function public.set_updated_at();

create index if not exists e2ee_passkey_keys_user_idx
  on public.e2ee_passkey_keys (user_id);