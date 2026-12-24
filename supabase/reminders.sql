-- RANGE reminders: run once in your Supabase project, after setup.sql
-- (SQL Editor → New query → paste → Run). Running it again is safe.
--
-- Every five minutes the database checks what's due and sends it to the devices where you turned reminders on:
--   08:00  plan the day, unless you already planned or skipped it
--   10:00  a bill due tomorrow
--   20:00  close the day, unless you already closed or skipped it
-- Each one goes out once a day at most.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- One row per device. The keys belong to that device's push address and only you can read them.
create table if not exists public.range_push (
  id            text        primary key,
  user_id       uuid        not null default auth.uid() references auth.users on delete cascade,
  device        text        not null default '',
  endpoint      text        not null,
  p256dh        text        not null,
  auth          text        not null,
  vapid_public  text        not null,
  vapid_private text        not null,
  relay         text        not null check (relay ~ '^https://[a-z0-9.-]+$'),
  tz            text        not null default 'Africa/Nairobi',
  test_at       timestamptz,
  last_sent_at  timestamptz,
  last_title    text,
  updated_at    timestamptz not null default now()
);
alter table public.range_push enable row level security;
drop policy if exists "Own devices only" on public.range_push;
create policy "Own devices only" on public.range_push
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
revoke all on public.range_push from anon;
grant select, insert, update, delete on public.range_push to authenticated;

-- What has gone out, so nothing is sent twice. Not reachable from the app.
create schema if not exists range_private;
revoke all on schema range_private from public;
create table if not exists range_private.sent (
  device  text not null references public.range_push (id) on delete cascade,
  kind    text not null,
  day     date not null,
  primary key (device, kind, day)
);

create or replace function range_private.push(d public.range_push, title text, body text, url text, tag text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform net.http_post(
    url := d.relay || '/api/push',
    body := jsonb_build_object(
      'endpoint', d.endpoint, 'p256dh', d.p256dh, 'auth', d.auth,
      'publicKey', d.vapid_public, 'privateKey', d.vapid_private,
      'title', title, 'body', body, 'url', url, 'tag', tag),
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 10000);
  update public.range_push set last_sent_at = now(), last_title = title where id = d.id;
end $$;

-- True the first time a device gets this kind of reminder on this day.
create or replace function range_private.first_time(p_device text, p_kind text, p_day date)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  insert into range_private.sent (device, kind, day) values (p_device, p_kind, p_day) on conflict do nothing;
  return found;
end $$;

-- Has this day been planned (dayPlan) or closed (dayClose) on any of your devices?
create or replace function range_private.marked(p_user uuid, p_key text, p_day date)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.range_records r
    where r.user_id = p_user and r.tbl = 'kv' and r.id = p_key and not r.deleted
      and r.data -> 'value' ->> 'date' = to_char(p_day, 'YYYY-MM-DD'))
$$;

create or replace function range_private.send_due(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = '' as $$
declare
  d public.range_push;
  b record;
  day date;
  hour int;
begin
  for d in select * from public.range_push loop
    day := (p_now at time zone d.tz)::date;
    hour := extract(hour from p_now at time zone d.tz);

    if d.test_at is not null then
      update public.range_push set test_at = null where id = d.id;
      perform range_private.push(d, 'Reminders work', 'This came from your Supabase project, with RANGE closed.', '/#/settings', 'range-test');
    end if;

    if hour = 8 and not range_private.marked(d.user_id, 'dayPlan', day) and range_private.first_time(d.id, 'plan', day) then
      perform range_private.push(d, 'Plan your day', 'One minute: what''s left over, and your one thing.', '/#/plan', 'range-plan');
    end if;

    if hour = 20 and not range_private.marked(d.user_id, 'dayClose', day) and range_private.first_time(d.id, 'close', day) then
      perform range_private.push(d, 'Close the day', 'One minute: any spends you missed, and tomorrow''s one thing.', '/#/close', 'range-close');
    end if;

    if hour = 10 then
      for b in
        select r.id, r.data ->> 'name' as name, (r.data ->> 'amount')::numeric as amount
        from public.range_records r
        where r.user_id = d.user_id and r.tbl = 'bills' and not r.deleted
          and r.data ->> 'due' = to_char(day + 1, 'YYYY-MM-DD')
      loop
        if range_private.first_time(d.id, 'bill-' || b.id, day) then
          perform range_private.push(d, b.name || ' is due tomorrow', 'KES ' || trim(to_char(b.amount, 'FM999,999,999')), '/#/money/plan', 'range-bill-' || b.id);
        end if;
      end loop;
    end if;
  end loop;

  delete from range_private.sent where sent.day < (p_now - interval '30 days')::date;
  delete from cron.job_run_details where end_time < p_now - interval '3 days';
end $$;

revoke all on all functions in schema range_private from public;

select cron.schedule('range-reminders', '*/5 * * * *', 'select range_private.send_due()');
