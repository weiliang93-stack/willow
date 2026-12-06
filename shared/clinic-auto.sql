-- clinic-auto: database side of the Clinic card's automatic parts. Templates
-- only, no secrets. Run once in the SQL editor before the first run. Safe to re-run.
--
-- set_clinic_auto lets the clinic-auto Edge Function (service role only) replace
-- exactly ONE key of one of the owner's two Clinic rows:
--     airdoctor   -> bookings
--     clinicshift -> parkwayEmail
-- Anything else is refused. It bumps updated_at, leaves every other key of the row
-- alone (settings, away days, hand ticks), and writes only if the row has not
-- changed since the function read it (p_expected = the updated_at it read), so a
-- save made from the page in between is never overwritten; the function re-reads
-- and retries. With p_expected null it creates a missing row; for airdoctor that
-- is the same empty shape the page creates.

create or replace function public.set_clinic_auto(
  p_user_id uuid, p_app text, p_path text, p_value jsonb, p_expected timestamptz
) returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  ts timestamptz;
  base jsonb;
begin
  if not ((p_app = 'airdoctor' and p_path = 'bookings') or (p_app = 'clinicshift' and p_path = 'parkwayEmail')) then
    raise exception 'path not allowed';
  end if;
  if p_value is null or jsonb_typeof(p_value) <> 'object' then
    raise exception 'value must be an object';
  end if;
  if p_expected is null then
    base := case p_app
      when 'airdoctor' then jsonb_build_object('version', 1, 'bookings', '{}'::jsonb, 'settings', jsonb_build_object('financeTo', '', 'signOff', ''))
      else jsonb_build_object('version', 1, 'away', '[]'::jsonb, 'parkwayTold', '{}'::jsonb)
    end;
    insert into public.app_state (user_id, app, state, updated_at)
    values (p_user_id, p_app, jsonb_set(base, array[p_path], p_value, true), now())
    on conflict (user_id, app) do nothing
    returning updated_at into ts;
    return ts;
  end if;
  update public.app_state
     set state = jsonb_set(coalesce(state, '{}'::jsonb), array[p_path], p_value, true),
         updated_at = now()
   where user_id = p_user_id
     and app = p_app
     and updated_at = p_expected
  returning updated_at into ts;
  return ts;
end;
$$;

revoke all on function public.set_clinic_auto(uuid, text, text, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.set_clinic_auto(uuid, text, text, jsonb, timestamptz) to service_role;

-- Schedules (by hand, only after the manual checks in DEPLOY.md pass). They
-- reuse the URL and secret header of an existing job so the secret is never
-- typed: the command of personalhub-money-sync-daily is copied with the function
-- name swapped.
--
-- Air Doctor notices: 07:00, 10:00, 13:00, 16:00, 19:00, 22:00 Singapore (6 a day).
--   select cron.schedule('clinic-auto-bookings', '0 23,2,5,8,11,14 * * *',
--     (select replace(command, '/functions/v1/personalhub-money-sync', '/functions/v1/clinic-auto?task=bookings')
--        from cron.job where jobname = 'personalhub-money-sync-daily'));
--
-- Parkway told-ticks: once a day, 21:30 Singapore.
--   select cron.schedule('clinic-auto-parkway', '30 13 * * *',
--     (select replace(command, '/functions/v1/personalhub-money-sync', '/functions/v1/clinic-auto?task=parkway')
--        from cron.job where jobname = 'personalhub-money-sync-daily'));
--
-- About 217 calls a month in total, against the 500K free-tier ceiling.
--
-- Rollback (stops everything; the page keeps working by hand):
--   select cron.unschedule('clinic-auto-bookings');
--   select cron.unschedule('clinic-auto-parkway');
--   -- and, if wanted: drop function public.set_clinic_auto(uuid, text, text, jsonb, timestamptz);
