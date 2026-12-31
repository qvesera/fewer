-- Identity keys and owner-managed graph key rows (T-373). Idempotent.
--
-- Design A upgrade path for 0092_graph_keys.sql: an account that shares
-- encrypted graphs publishes an ECDH P-256 identity public key and keeps its
-- private half wrapped under its ADK. An owner wraps a graph's content key to
-- each member's public key (graph_keys v2 blobs), so the key stops riding the
-- invite email and a removal can rotate the key for everyone who remains.
-- The server stores only blobs it cannot open: the public half is published on
-- purpose, the private half is under the account's own ADK.

create table if not exists public.e2ee_identity_public (
  user_id uuid primary key references auth.users (id) on delete cascade,
  public_key text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.e2ee_identity_public enable row level security;

-- Published on purpose: an owner needs a member's public key to wrap the graph
-- key to them, so any signed-in account may read it. A public key is not secret.
drop policy if exists "e2ee_identity_public_read" on public.e2ee_identity_public;
create policy "e2ee_identity_public_read" on public.e2ee_identity_public
  for select using (auth.uid() is not null);

drop policy if exists "e2ee_identity_public_own_insert" on public.e2ee_identity_public;
create policy "e2ee_identity_public_own_insert" on public.e2ee_identity_public
  for insert with check (auth.uid() = user_id);

drop policy if exists "e2ee_identity_public_own_update" on public.e2ee_identity_public;
create policy "e2ee_identity_public_own_update" on public.e2ee_identity_public
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "e2ee_identity_public_own_delete" on public.e2ee_identity_public;
create policy "e2ee_identity_public_own_delete" on public.e2ee_identity_public
  for delete using (auth.uid() = user_id);

drop trigger if exists e2ee_identity_public_set_updated_at on public.e2ee_identity_public;
create trigger e2ee_identity_public_set_updated_at
  before update on public.e2ee_identity_public
  for each row execute function public.set_updated_at();

create table if not exists public.e2ee_identity_private (
  user_id uuid primary key references auth.users (id) on delete cascade,
  wrapped_private jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.e2ee_identity_private enable row level security;

-- Owner-only, like e2ee_keys.wrapped_adk: it is a blob wrapped under the ADK,
-- so nobody else has any use for it and nobody else may fetch it.
drop policy if exists "e2ee_identity_private_own_select" on public.e2ee_identity_private;
create policy "e2ee_identity_private_own_select" on public.e2ee_identity_private
  for select using (auth.uid() = user_id);

drop policy if exists "e2ee_identity_private_own_insert" on public.e2ee_identity_private;
create policy "e2ee_identity_private_own_insert" on public.e2ee_identity_private
  for insert with check (auth.uid() = user_id);

drop policy if exists "e2ee_identity_private_own_update" on public.e2ee_identity_private;
create policy "e2ee_identity_private_own_update" on public.e2ee_identity_private
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "e2ee_identity_private_own_delete" on public.e2ee_identity_private;
create policy "e2ee_identity_private_own_delete" on public.e2ee_identity_private
  for delete using (auth.uid() = user_id);

drop trigger if exists e2ee_identity_private_set_updated_at on public.e2ee_identity_private;
create trigger e2ee_identity_private_set_updated_at
  before update on public.e2ee_identity_private
  for each row execute function public.set_updated_at();

-- The owner now manages every reader's wrapped copy: they write a member's row
-- when they wrap the key to that member, and overwrite it after a rekey. A
-- member still reaches only its own row (the existing graph_keys_own_* family).
drop policy if exists "graph_keys_owner_select" on public.graph_keys;
create policy "graph_keys_owner_select" on public.graph_keys
  for select using (
    exists (
      select 1 from public.saved_graphs g
       where g.id = graph_keys.saved_graph_id
         and g.user_id = auth.uid()
    )
  );

drop policy if exists "graph_keys_owner_insert" on public.graph_keys;
create policy "graph_keys_owner_insert" on public.graph_keys
  for insert with check (
    exists (
      select 1 from public.saved_graphs g
       where g.id = graph_keys.saved_graph_id
         and g.user_id = auth.uid()
    )
  );

drop policy if exists "graph_keys_owner_update" on public.graph_keys;
create policy "graph_keys_owner_update" on public.graph_keys
  for update using (
    exists (
      select 1 from public.saved_graphs g
       where g.id = graph_keys.saved_graph_id
         and g.user_id = auth.uid()
    )
  ) with check (
    exists (
      select 1 from public.saved_graphs g
       where g.id = graph_keys.saved_graph_id
         and g.user_id = auth.uid()
    )
  );
