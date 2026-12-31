-- Graph version snapshots: the graph owner may rewrite a row's payload, and
-- row identity stays pinned. Idempotent.
--
-- 0017's update policy only admitted the writer (auth.uid() = user_id), so an
-- owner could not rewrite a snapshot an editor authored. Turning encryption off
-- decrypts every snapshot back to plaintext, which needs the owner to rewrite
-- those rows. The trigger keeps attribution (user_id), the graph link and the
-- timestamp immutable for any caller with a session; the service role has no
-- auth.uid() and passes through.

drop policy if exists "graph_versions_update" on public.graph_versions;
create policy "graph_versions_update" on public.graph_versions
  for update
  using (auth.uid() = user_id or public.owns_graph(saved_graph_id))
  with check (auth.uid() = user_id or public.owns_graph(saved_graph_id));

create or replace function public.graph_versions_guard_identity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if new.user_id is distinct from old.user_id then
    raise exception 'graph_versions.user_id is immutable for owners' using errcode = '42501';
  end if;
  if new.saved_graph_id is distinct from old.saved_graph_id then
    raise exception 'graph_versions.saved_graph_id is immutable' using errcode = '42501';
  end if;
  if new.created_at is distinct from old.created_at then
    raise exception 'graph_versions.created_at is immutable' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists graph_versions_guard_identity on public.graph_versions;
create trigger graph_versions_guard_identity
  before update on public.graph_versions
  for each row execute function public.graph_versions_guard_identity();
