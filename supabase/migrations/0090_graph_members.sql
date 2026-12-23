-- Graph membership for saved graphs (T-282 / T-368). Idempotent.
--
-- Workspace-lite: a saved graph keeps its single owner (saved_graphs.user_id),
-- and other accounts join it through graph_members with a role. Invites are
-- email-addressed rows the invitee claims with accept_graph_invite() once they
-- sign in as that address. No workspace entity, no backfill: the membership
-- table is the grant list.
--
-- Member visibility rides SECURITY DEFINER helpers (graph_role, owns_graph)
-- instead of cross-table policy subqueries: a policy on saved_graphs that reads
-- graph_members, paired with a policy on graph_members that reads saved_graphs,
-- would recurse in PostgreSQL. The helpers read as their owner (RLS bypassed)
-- and answer only for auth.uid(), so the policies stay flat.

create table if not exists public.graph_members (
  saved_graph_id uuid not null references public.saved_graphs (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('viewer', 'editor')),
  invited_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (saved_graph_id, user_id)
);

-- "shared with me": every graph a user is a member of.
create index if not exists graph_members_user_idx
  on public.graph_members (user_id, saved_graph_id);

create table if not exists public.graph_invites (
  token text primary key,
  saved_graph_id uuid not null references public.saved_graphs (id) on delete cascade,
  email text not null,
  role text not null check (role in ('viewer', 'editor')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  accepted_at timestamptz,
  accepted_by uuid references auth.users (id) on delete set null
);

-- One pending invite per address per graph (case-insensitive). Accepted rows
-- stay behind as the audit trail, so the uniqueness is partial.
create unique index if not exists graph_invites_pending_idx
  on public.graph_invites (saved_graph_id, lower(email))
  where accepted_at is null;

create index if not exists graph_invites_graph_idx
  on public.graph_invites (saved_graph_id, created_at desc);

-- ── Role helpers: the only places a policy reads membership ─────────────────

-- The caller's role on a graph, or null when they are not a member. A caller
-- without auth.uid() (anon, service role) sees no membership rows.
create or replace function public.graph_role(p_graph uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select m.role
    from public.graph_members m
   where m.saved_graph_id = p_graph
     and m.user_id = auth.uid()
$$;

revoke all on function public.graph_role(uuid) from public;
grant execute on function public.graph_role(uuid) to anon, authenticated;

-- True when the caller owns the graph (saved_graphs.user_id = auth.uid()).
create or replace function public.owns_graph(p_graph uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.saved_graphs g
     where g.id = p_graph
       and g.user_id = auth.uid()
  )
$$;

revoke all on function public.owns_graph(uuid) from public;
grant execute on function public.owns_graph(uuid) to anon, authenticated;

-- ── RLS: graph_members ──────────────────────────────────────────────────────
-- Reads: your own row, plus every row of a graph you own. Writes: the owner
-- manages membership of their graph; a member may delete their own row (leave).

alter table public.graph_members enable row level security;

drop policy if exists "graph_members_select" on public.graph_members;
create policy "graph_members_select" on public.graph_members
  for select using (auth.uid() = user_id or public.owns_graph(saved_graph_id));

drop policy if exists "graph_members_owner_insert" on public.graph_members;
create policy "graph_members_owner_insert" on public.graph_members
  for insert with check (public.owns_graph(saved_graph_id));

drop policy if exists "graph_members_owner_update" on public.graph_members;
create policy "graph_members_owner_update" on public.graph_members
  for update
  using (public.owns_graph(saved_graph_id))
  with check (public.owns_graph(saved_graph_id));

drop policy if exists "graph_members_delete" on public.graph_members;
create policy "graph_members_delete" on public.graph_members
  for delete using (auth.uid() = user_id or public.owns_graph(saved_graph_id));

-- ── RLS: graph_invites ──────────────────────────────────────────────────────
-- Owner-only in every direction. The invitee never reads this table: the token
-- is claimed through accept_graph_invite() / preview_graph_invite(), which
-- check the signed-in email themselves.

alter table public.graph_invites enable row level security;

drop policy if exists "graph_invites_owner_select" on public.graph_invites;
create policy "graph_invites_owner_select" on public.graph_invites
  for select using (public.owns_graph(saved_graph_id));

drop policy if exists "graph_invites_owner_insert" on public.graph_invites;
create policy "graph_invites_owner_insert" on public.graph_invites
  for insert with check (public.owns_graph(saved_graph_id) and created_by = auth.uid());

drop policy if exists "graph_invites_owner_delete" on public.graph_invites;
create policy "graph_invites_owner_delete" on public.graph_invites
  for delete using (public.owns_graph(saved_graph_id));

-- ── RLS: saved_graphs, members read and editors update ──────────────────────
-- The owner policies from 0003 stay; these are additive permissive policies.

drop policy if exists "saved_graphs_member_select" on public.saved_graphs;
create policy "saved_graphs_member_select" on public.saved_graphs
  for select using (public.graph_role(id) is not null);

drop policy if exists "saved_graphs_member_update" on public.saved_graphs;
create policy "saved_graphs_member_update" on public.saved_graphs
  for update
  using (public.graph_role(id) = 'editor')
  with check (public.graph_role(id) = 'editor');

-- Column gate: RLS decides which row you may touch, never which columns, so an
-- editor could otherwise take ownership, trash the graph or pin it for
-- everyone. Those three columns are owner-only; service role has no auth.uid()
-- and passes through untouched.
create or replace function public.saved_graphs_guard_owner_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or auth.uid() = old.user_id then
    return new;
  end if;
  if new.user_id is distinct from old.user_id then
    raise exception 'saved_graphs.user_id is immutable for members' using errcode = '42501';
  end if;
  if new.deleted_at is distinct from old.deleted_at then
    raise exception 'trash is owner-only' using errcode = '42501';
  end if;
  if new.is_favorite is distinct from old.is_favorite then
    raise exception 'pin is owner-only' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists saved_graphs_guard_owner_columns on public.saved_graphs;
create trigger saved_graphs_guard_owner_columns
  before update on public.saved_graphs
  for each row execute function public.saved_graphs_guard_owner_columns();

-- ── RLS: graph_versions, members read history, editors record it ────────────
-- The select policy is replaced rather than added to: a version row written by
-- an editor carries the editor's user_id, so the owner has to see rows of a
-- graph they own, not only rows they wrote. The insert policy is tightened for
-- the same reason: auth.uid() = user_id alone let any signed-in account append
-- versions to a graph it had nothing to do with.

drop policy if exists "graph_versions_select" on public.graph_versions;
create policy "graph_versions_select" on public.graph_versions
  for select using (
    auth.uid() = user_id
    or public.owns_graph(saved_graph_id)
    or public.graph_role(saved_graph_id) is not null
  );

drop policy if exists "graph_versions_insert" on public.graph_versions;
create policy "graph_versions_insert" on public.graph_versions
  for insert with check (
    auth.uid() = user_id
    and (public.owns_graph(saved_graph_id) or public.graph_role(saved_graph_id) = 'editor')
  );

-- Delete (history pruning): the writer prunes its graph's history, so owners
-- and editors both need it. Update stays owner-only (the 0017 policy stands).
drop policy if exists "graph_versions_delete" on public.graph_versions;
create policy "graph_versions_delete" on public.graph_versions
  for delete using (
    auth.uid() = user_id
    or public.owns_graph(saved_graph_id)
    or public.graph_role(saved_graph_id) = 'editor'
  );

-- ── Invite RPCs ─────────────────────────────────────────────────────────────
-- SECURITY DEFINER because the invitee is not the owner: RLS would refuse both
-- the invite read and the membership insert. The token is the credential and the
-- signed-in email must match the invite, the same shape as invite-only shares.

create or replace function public.accept_graph_invite(p_token text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_invite public.graph_invites;
  v_uid uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select * into v_invite
    from public.graph_invites
   where token = p_token
     for update;
  if not found or v_invite.accepted_at is not null or v_invite.expires_at <= now() then
    return null;
  end if;
  if lower(v_invite.email) <> v_email then
    raise exception 'invite is for another address' using errcode = '42501';
  end if;
  insert into public.graph_members (saved_graph_id, user_id, role, invited_by)
  values (v_invite.saved_graph_id, v_uid, v_invite.role, v_invite.created_by)
  on conflict (saved_graph_id, user_id) do update set role = excluded.role;
  update public.graph_invites
     set accepted_at = now(), accepted_by = v_uid
   where token = p_token;
  return v_invite.saved_graph_id;
end;
$$;

revoke all on function public.accept_graph_invite(text) from public;
revoke all on function public.accept_graph_invite(text) from anon;
grant execute on function public.accept_graph_invite(text) to authenticated;

-- Name and role behind a token, for the signed-in invitee only. Lets the accept
-- screen say what is being joined without exposing the invite table.
create or replace function public.preview_graph_invite(p_token text)
returns table (saved_graph_id uuid, graph_name text, role text)
language sql
stable
security definer
set search_path = public
as $$
  select i.saved_graph_id, g.name, i.role
    from public.graph_invites i
    join public.saved_graphs g on g.id = i.saved_graph_id
   where i.token = p_token
     and i.accepted_at is null
     and i.expires_at > now()
     and lower(i.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
$$;

revoke all on function public.preview_graph_invite(text) from public;
revoke all on function public.preview_graph_invite(text) from anon;
grant execute on function public.preview_graph_invite(text) to authenticated;

