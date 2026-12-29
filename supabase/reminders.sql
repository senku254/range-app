-- RANGE reminders: run once in your Supabase project, after setup.sql
-- (SQL Editor → New query → paste → Run). Running it again is safe.
-- Copy it from RANGE (Settings → Reminders), which fills in your RANGE link further down.
--
-- Every five minutes the database checks what's due and sends it to the devices where you turned reminders on:
--   08:00  plan the day, unless you already planned or skipped it
--   10:00  a bill due tomorrow
--   20:00  close the day, unless you already closed or skipped it
--   09:00 to 20:00  the week's money: once when 80% is gone with days still to come, once when all of it is
-- The first and third say something from your own records. RANGE writes those lines a week ahead whenever it syncs,
-- so they know what you've logged and synced, and nothing else. Without a line, the plain reminder goes out.
-- Each one goes out once a day at most. If a send fails, it's tried again on the next checks, four times in all.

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
  tz            text        not null default 'Africa/Nairobi',
  test_at       timestamptz,
  last_sent_at  timestamptz,
  last_title    text,
  updated_at    timestamptz not null default now()
);
alter table public.range_push drop column if exists relay;
-- Which setup this is, so RANGE can say when a newer one is waiting.
alter table public.range_push add column if not exists setup int not null default 2;
alter table public.range_push alter column setup set default 2;
update public.range_push set setup = 2 where setup <> 2;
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
alter table range_private.sent add column if not exists request bigint;
alter table range_private.sent add column if not exists tries int not null default 1;

-- Where reminders are passed on: your own RANGE. Kept here so nobody can point it somewhere else from the app.
create table if not exists range_private.config (
  id     boolean primary key default true check (id),
  relay  text    not null check (relay ~ '^https://[a-z0-9.-]+$')
);
insert into range_private.config (relay) values ('https://YOUR-RANGE-LINK')
  on conflict (id) do update set relay = excluded.relay;

drop function if exists range_private.push(public.range_push, text, text, text, text);
drop function if exists range_private.first_time(text, text, date);

create function range_private.push(d public.range_push, title text, body text, url text, tag text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  request bigint;
begin
  select net.http_post(
    url := c.relay || '/api/push',
    body := jsonb_build_object(
      'endpoint', d.endpoint, 'p256dh', d.p256dh, 'auth', d.auth,
      'publicKey', d.vapid_public, 'privateKey', d.vapid_private,
      'title', title, 'body', body, 'url', url, 'tag', tag),
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 10000) into request
  from range_private.config c;
  update public.range_push set last_sent_at = now(), last_title = title where id = d.id;
  return request;
end $$;

-- Sends one reminder unless this device already got it today. An attempt that failed is tried again.
-- 410 means the device dropped its address, so trying again wouldn't help.
create or replace function range_private.remind(d public.range_push, p_kind text, p_day date, title text, body text, url text, tag text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s range_private.sent;
begin
  select * into s from range_private.sent x where x.device = d.id and x.kind = p_kind and x.day = p_day;
  if found and (s.tries >= 4 or not exists (
    select 1 from net._http_response r
    where r.id = s.request and (r.status_code is null or (r.status_code not between 200 and 299 and r.status_code <> 410))
  )) then
    return;
  end if;
  insert into range_private.sent (device, kind, day, request)
    values (d.id, p_kind, p_day, range_private.push(d, title, body, url, tag))
    on conflict (device, kind, day) do update set request = excluded.request, tries = sent.tries + 1;
end $$;

-- Has this day been planned (dayPlan) or closed (dayClose) on any of your devices?
create or replace function range_private.marked(p_user uuid, p_key text, p_day date)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.range_records r
    where r.user_id = p_user and r.tbl = 'kv' and r.id = p_key and not r.deleted
      and r.data -> 'value' ->> 'date' = to_char(p_day, 'YYYY-MM-DD'))
$$;

-- Has this device been sent this kind today, or been tried?
create or replace function range_private.went(p_device text, p_kind text, p_day date)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from range_private.sent s where s.device = p_device and s.kind = p_kind and s.day = p_day)
$$;

-- What RANGE wrote for this day, if it did.
create or replace function range_private.day_line(p_user uuid, p_day date)
returns jsonb language sql stable security definer set search_path = '' as $$
  select r.data -> 'value' -> 'days' -> to_char(p_day, 'YYYY-MM-DD') from public.range_records r
  where r.user_id = p_user and r.tbl = 'kv' and r.id = 'reminderLines' and not r.deleted
$$;

-- The money alert goes out once per week and level, and never two in a day. Trying again after a failed send is up to remind().
create or replace function range_private.money_sent(p_device text, p_kind text, p_day date)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from range_private.sent s
    where s.device = p_device and s.kind like 'money-%' and ((s.kind = p_kind and s.day < p_day) or (s.kind <> p_kind and s.day = p_day)))
$$;

-- When there's a warning in the morning, the 8 AM line gives it, or a stronger one (nothing spare until payday), so the
-- alert counts as sent with it. If that send fails, the alert still goes.
-- `p_first` = that line just went out for the first time, so it had what RANGE says now in it.
create or replace function range_private.money_said(p_device text, p_kind text, p_day date, p_first boolean)
returns void language sql security definer set search_path = '' as $$
  insert into range_private.sent (device, kind, day, request)
  select s.device, p_kind, s.day, s.request from range_private.sent s
  where s.device = p_device and s.kind = 'plan' and s.day = p_day
    and (p_first or exists (select 1 from range_private.sent m where m.device = p_device and m.kind = p_kind and m.day = p_day))
  on conflict (device, kind, day) do update set request = excluded.request
$$;

create or replace function range_private.send_due(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = '' as $$
declare
  d public.range_push;
  b record;
  day date;
  hour int;
  wrote jsonb;
  alert jsonb;
  first boolean;
begin
  for d in select * from public.range_push loop
    -- One device's trouble (a bad time zone, say) never holds up the others.
    begin
      day := (p_now at time zone d.tz)::date;
      hour := extract(hour from p_now at time zone d.tz);
      wrote := range_private.day_line(d.user_id, day);
      alert := wrote -> 'money';

      if d.test_at is not null then
        update public.range_push set test_at = null where id = d.id;
        perform range_private.push(d, 'Reminders work', 'This came from your Supabase project, with RANGE closed.', '/#/settings', 'range-test');
      end if;

      if hour = 8 and not range_private.marked(d.user_id, 'dayPlan', day) then
        first := not range_private.went(d.id, 'plan', day);
        perform range_private.remind(d, 'plan', day, 'Plan your day', coalesce(nullif(left(wrote ->> 'am', 300), ''), 'One minute: what''s left over, and your one thing.'), '/#/plan', 'range-plan');
        if alert ->> 'kind' ~ '^money-' and not range_private.money_sent(d.id, alert ->> 'kind', day) then
          perform range_private.money_said(d.id, alert ->> 'kind', day, first);
        end if;
      end if;

      if hour = 20 and not range_private.marked(d.user_id, 'dayClose', day) then
        perform range_private.remind(d, 'close', day, 'Close the day', coalesce(nullif(left(wrote ->> 'pm', 300), ''), 'One minute: any spends you missed, and tomorrow''s one thing.'), '/#/close', 'range-close');
      end if;

      if hour between 9 and 19 and alert ->> 'kind' ~ '^money-' and not range_private.money_sent(d.id, alert ->> 'kind', day) then
        perform range_private.remind(d, alert ->> 'kind', day, coalesce(left(alert ->> 'title', 120), 'This week''s money'), left(alert ->> 'body', 300), '/#/money', 'range-money');
      end if;

      if hour = 10 then
        for b in
          select r.id, r.data ->> 'name' as name, (r.data ->> 'amount')::numeric as amount
          from public.range_records r
          where r.user_id = d.user_id and r.tbl = 'bills' and not r.deleted
            and r.data ->> 'due' = to_char(day + 1, 'YYYY-MM-DD')
        loop
          perform range_private.remind(d, 'bill-' || b.id, day, b.name || ' is due tomorrow', 'KES ' || trim(to_char(b.amount, 'FM999,999,999')), '/#/money/plan', 'range-bill-' || b.id);
        end loop;
      end if;
    exception when others then
      raise warning 'RANGE reminder skipped for one device: %', sqlerrm;
    end;
  end loop;

  delete from range_private.sent where sent.day < (p_now - interval '30 days')::date;
  delete from cron.job_run_details
    where end_time < p_now - interval '3 days' and jobid in (select jobid from cron.job where jobname = 'range-reminders');
end $$;

revoke all on all functions in schema range_private from public;

select cron.schedule('range-reminders', '*/5 * * * *', 'select range_private.send_due()');

-- So RANGE sees the new column straight away.
notify pgrst, 'reload schema';
