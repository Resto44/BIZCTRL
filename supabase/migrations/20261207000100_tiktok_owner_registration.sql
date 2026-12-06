-- Keep marketing delivery independent of signup latency and private ERP records.
create schema if not exists bizctrl_marketing;
revoke all on schema bizctrl_marketing from public, anon, authenticated;
create extension if not exists http with schema bizctrl_marketing;

create table bizctrl_marketing.signup_events (
  event_id uuid primary key default gen_random_uuid(),
  occurred_at timestamptz not null default now(),
  browser_cookie text,
  attempts integer not null default 0,
  next_attempt timestamptz not null default now()
);
revoke all on bizctrl_marketing.signup_events from public, anon, authenticated;

create function bizctrl_marketing.capture_signup() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  marker jsonb := new.raw_user_meta_data->'bizctrl_tiktok_signup_v1';
  cookie_value text := marker->>'ttp';
begin
  -- Only committed new owner accounts can create a delivery. Clear the transient marker.
  update auth.users set raw_user_meta_data = raw_user_meta_data - 'bizctrl_tiktok_signup_v1'
    where id = new.id;
  if new.raw_user_meta_data->>'role' = 'owner'
     and new.raw_app_meta_data->>'provider' = 'email'
     and marker->'consent' = 'true'::jsonb then
    insert into bizctrl_marketing.signup_events(browser_cookie)
    values (case when cookie_value ~ '^[a-zA-Z0-9._-]{1,160}$' then cookie_value end);
  end if;
  return new;
exception when others then
  raise warning 'BizCTRL signup measurement could not be queued';
  return new;
end;
$$;
revoke all on function bizctrl_marketing.capture_signup() from public, anon, authenticated;
create trigger bizctrl_capture_tiktok_signup after insert on auth.users
for each row when (new.raw_user_meta_data ? 'bizctrl_tiktok_signup_v1')
execute function bizctrl_marketing.capture_signup();

create function bizctrl_marketing.deliver_signups() returns void
language plpgsql set search_path = '' as $$
declare
  ids uuid[];
  events jsonb;
  token text;
  response bizctrl_marketing.http_response;
begin
  delete from bizctrl_marketing.signup_events where occurred_at < now() - interval '7 days';
  select array_agg(e.event_id), jsonb_agg(jsonb_build_object(
    'event', 'CompleteRegistration', 'event_id', e.event_id,
    'event_time', floor(extract(epoch from e.occurred_at))::bigint,
    'page', jsonb_build_object('url','https://mybizctrl.site/erp-register'),
    'user', jsonb_strip_nulls(jsonb_build_object('ttp',e.browser_cookie))
  )) into ids, events from (
    select event_id, occurred_at, browser_cookie from bizctrl_marketing.signup_events
    where next_attempt <= now() order by occurred_at limit 25 for update skip locked
  ) e;
  if ids is null then return; end if;
  select decrypted_secret into token from vault.decrypted_secrets where name = 'tiktok_events_api_bizctrl';
  if token is null then return; end if;
  begin
    select * into response from bizctrl_marketing.http((
      'POST','https://business-api.tiktok.com/open_api/v1.3/event/track/',
      array[bizctrl_marketing.http_header('Access-Token',token)], 'application/json',
      jsonb_build_object('event_source','web','event_source_id','DC58ITRC77U8S1HK7T1G','data',events)::text
    )::bizctrl_marketing.http_request);
    if response.status = 200 and response.content::jsonb->>'code' = '0' then
      delete from bizctrl_marketing.signup_events where event_id = any(ids);
      return;
    end if;
  exception when others then
    raise warning 'BizCTRL marketing delivery deferred';
  end;
  update bizctrl_marketing.signup_events set attempts = attempts+1,
    next_attempt = now() + interval '2 minutes' * (1 << least(attempts, 7))
    where event_id = any(ids);
end;
$$;
revoke all on function bizctrl_marketing.deliver_signups() from public, anon, authenticated;
select cron.schedule('bizctrl-tiktok-registrations','*/2 * * * *','select bizctrl_marketing.deliver_signups()');
