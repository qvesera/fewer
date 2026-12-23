-- Owner display names for the "shared with me" list (T-282 / T-369).
--
-- profiles is owner-only by RLS (0019), so a member cannot read the name of the
-- account that shared a graph with them through a plain select. This returns
-- the owner's display name for graphs the caller is already a member of, and
-- nothing else: one row per membership, no way to look up a stranger.
create or replace function public.shared_graph_owners()
returns table (saved_graph_id uuid, owner_name text)
language sql
stable
security definer
set search_path = public
as $$
  select g.id,
         coalesce(
           nullif(btrim(p.username), ''),
           nullif(btrim(p.first_name), ''),
           'a fewer user'
         )
    from public.graph_members m
    join public.saved_graphs g on g.id = m.saved_graph_id
    left join public.profiles p on p.user_id = g.user_id
   where m.user_id = auth.uid()
$$;

revoke all on function public.shared_graph_owners() from public;
revoke all on function public.shared_graph_owners() from anon;
grant execute on function public.shared_graph_owners() to authenticated;