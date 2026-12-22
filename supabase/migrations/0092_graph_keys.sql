-- Per-graph content keys for shared encrypted graphs (T-282 / T-371). Idempotent.
--
-- One random graph content key (GCK) seals a shared encrypted graph as a v2
-- envelope. Each reader keeps its own copy of the GCK wrapped under its own
-- account data key; the server stores an opaque blob and never a usable key.
-- The owner's row exists first, a member's row is written when they accept the
-- invite (the encoded key rides the invite link, never this table).

create table if not exists public.graph_keys (
  saved_graph_id uuid not null references public.saved_graphs (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  wrapped_key jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (saved_graph_id, user_id)
);

alter table public.graph_keys enable row level security;

-- A reader only ever touches its own wrapped copy: the server has no reason to
-- read one account's blob for another, and RLS is the gate.
drop policy if exists "graph_keys_own_select" on public.graph_keys;
create policy "graph_keys_own_select" on public.graph_keys
  for select using (auth.uid() = user_id);

drop policy if exists "graph_keys_own_insert" on public.graph_keys;
create policy "graph_keys_own_insert" on public.graph_keys
  for insert with check (auth.uid() = user_id);

drop policy if exists "graph_keys_own_update" on public.graph_keys;
create policy "graph_keys_own_update" on public.graph_keys
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "graph_keys_own_delete" on public.graph_keys;
create policy "graph_keys_own_delete" on public.graph_keys
  for delete using (auth.uid() = user_id);

drop trigger if exists graph_keys_set_updated_at on public.graph_keys;
create trigger graph_keys_set_updated_at
  before update on public.graph_keys
  for each row execute function public.set_updated_at();

-- Removing a member takes their wrapped copy with them: the row would be
-- useless once they have no membership anyway, and a revocation should not
-- leave a blob behind. SECURITY DEFINER because the caller (the owner) is not
-- the row's user_id, so graph_keys RLS would refuse the delete.
create or replace function public.drop_graph_key_on_member_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.graph_keys k
   where k.saved_graph_id = old.saved_graph_id
     and k.user_id = old.user_id;
  return old;
end;
$$;

drop trigger if exists graph_members_drop_key on public.graph_members;
create trigger graph_members_drop_key
  after delete on public.graph_members
  for each row execute function public.drop_graph_key_on_member_delete();