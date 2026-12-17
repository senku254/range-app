-- RANGE sync: run once in your Supabase project (SQL Editor → New query → paste → Run).
-- One table holds every record from the app as JSON. Row Level Security keeps
-- each signed-in account to its own rows.

create table if not exists public.range_records (
  user_id    uuid        not null default auth.uid() references auth.users on delete cascade,
  tbl        text        not null,
  id         text        not null,
  data       jsonb,
  deleted    boolean     not null default false,
  updated_at bigint      not null,
  synced_at  timestamptz not null default now(),
  primary key (user_id, tbl, id)
);

create index if not exists range_records_pull on public.range_records (user_id, synced_at);

alter table public.range_records enable row level security;

drop policy if exists "Own records only" on public.range_records;
create policy "Own records only" on public.range_records
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

revoke all on public.range_records from anon;
grant select, insert, update, delete on public.range_records to authenticated;

-- Last change wins: an older edit arriving late never overwrites a newer one.
create or replace function public.range_records_stamp()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.updated_at < old.updated_at then
    return null;
  end if;
  new.synced_at := clock_timestamp();
  return new;
end;
$$;

drop trigger if exists range_records_stamp on public.range_records;
create trigger range_records_stamp
  before insert or update on public.range_records
  for each row execute function public.range_records_stamp();
