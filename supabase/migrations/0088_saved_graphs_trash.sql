-- Server-side trash for saved graphs (T-283).
--
-- Deleting a saved graph stamps `deleted_at` instead of removing the row, so a
-- mis-click is recoverable from the Trash list. A nightly purge hard-deletes
-- rows past the retention window; graph_versions and shares follow the row
-- through their existing foreign keys.
alter table public.saved_graphs
  add column if not exists deleted_at timestamptz;

-- Trash listing walks (deleted_at desc) over trashed rows only; live rows
-- (deleted_at is null) keep using the existing user index.
create index if not exists saved_graphs_trash_idx
  on public.saved_graphs (deleted_at desc)
  where deleted_at is not null;

-- Hard-delete trashed rows older than p_days (default 30). SECURITY DEFINER so
-- the pg_cron role can sweep every owner; EXECUTE is revoked from the API
-- roles below, so a signed-in session cannot call it with the anon key.
create or replace function public.purge_trashed_saved_graphs(p_days int default 30)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  removed bigint;
begin
  delete from public.saved_graphs
   where deleted_at is not null
     and deleted_at < now() - make_interval(days => greatest(coalesce(p_days, 30), 1));
  get diagnostics removed = row_count;
  return removed;
end;
$$;

revoke execute on function public.purge_trashed_saved_graphs(int) from public;
revoke execute on function public.purge_trashed_saved_graphs(int) from anon;
revoke execute on function public.purge_trashed_saved_graphs(int) from authenticated;

-- Schedule the nightly sweep when pg_cron is available. Guarded: a database
-- without the extension (bare local Postgres) still applies this migration and
-- can call the function by hand; pg_cron is only the caller.
do $$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    raise notice 'pg_cron unavailable: schedule public.purge_trashed_saved_graphs(30) by hand';
    return;
  end if;
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise notice 'pg_cron could not be created (%): schedule the purge by hand', sqlerrm;
    return;
  end;
  if to_regprocedure('cron.schedule(text,text,text)') is null then
    return;
  end if;
  if exists (select 1 from cron.job where jobname = 'purge-trashed-saved-graphs') then
    perform cron.unschedule('purge-trashed-saved-graphs');
  end if;
  perform cron.schedule(
    'purge-trashed-saved-graphs',
    '43 3 * * *',
    'select public.purge_trashed_saved_graphs(30)'
  );
end;
$$;