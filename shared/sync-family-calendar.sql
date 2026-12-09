-- One-time helper for supabase/functions/sync-family-calendar.
-- Run in the SQL editor (or via the Management API query endpoint)
-- before the first sync. Safe to re-run.
--
-- Updates only one key on app_state.state for app = 'familyhub':
--   set_familyhub_roster        → roster
--   set_familyhub_schedule      → schedule
--   set_familyhub_edit_requests → editRequests
-- Does not schedule a cron job and contains no secrets. The
-- 10-minute job (*/10 * * * *) posts to
-- /functions/v1/sync-family-calendar with the x-webhook-secret
-- header, server-side only (no Muse tokens). See
-- family-hub/HANDOVER.md.

create or replace function public.set_familyhub_roster(target_user uuid, roster jsonb)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  ts timestamptz;
begin
  if roster is null or jsonb_typeof(roster) <> 'object'
     or jsonb_typeof(roster->'days') <> 'array' then
    raise exception 'roster payload must be an object with days';
  end if;
  update public.app_state
     set state = jsonb_set(coalesce(state, '{}'::jsonb), '{roster}', roster, true),
         updated_at = now()
   where user_id = target_user
     and app = 'familyhub'
  returning updated_at into ts;
  if ts is null then
    raise exception 'familyhub row not found';
  end if;
  return ts;
end;
$$;

revoke all on function public.set_familyhub_roster(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.set_familyhub_roster(uuid, jsonb) to service_role;

create or replace function public.set_familyhub_schedule(target_user uuid, schedule jsonb)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  ts timestamptz;
begin
  if schedule is null or jsonb_typeof(schedule) <> 'object'
     or jsonb_typeof(schedule->'days') <> 'array' then
    raise exception 'schedule payload must be an object with days';
  end if;
  update public.app_state
     set state = jsonb_set(coalesce(state, '{}'::jsonb), '{schedule}', schedule, true),
         updated_at = now()
   where user_id = target_user
     and app = 'familyhub'
  returning updated_at into ts;
  if ts is null then
    raise exception 'familyhub row not found';
  end if;
  return ts;
end;
$$;

revoke all on function public.set_familyhub_schedule(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.set_familyhub_schedule(uuid, jsonb) to service_role;

create or replace function public.set_familyhub_edit_requests(target_user uuid, requests jsonb)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  ts timestamptz;
begin
  if requests is null or jsonb_typeof(requests) <> 'array' then
    raise exception 'edit requests payload must be an array';
  end if;
  update public.app_state
     set state = jsonb_set(coalesce(state, '{}'::jsonb), '{editRequests}', requests, true),
         updated_at = now()
   where user_id = target_user
     and app = 'familyhub'
  returning updated_at into ts;
  if ts is null then
    raise exception 'familyhub row not found';
  end if;
  return ts;
end;
$$;

revoke all on function public.set_familyhub_edit_requests(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.set_familyhub_edit_requests(uuid, jsonb) to service_role;
