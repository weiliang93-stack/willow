-- personalhub-garmin-recovery: database side. Templates only, no secrets.
-- Run once in the SQL editor before the first run. Safe to re-run.
--
-- set_personalhub_recovery replaces only state.health.recovery on the
-- owner's personalhub row (other health keys such as scans stay), bumps
-- updated_at, and never creates the row.

create or replace function public.set_personalhub_recovery(p_user_id uuid, p_recovery jsonb)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  ts timestamptz;
begin
  if p_recovery is null or jsonb_typeof(p_recovery) <> 'object' then
    raise exception 'recovery payload must be an object';
  end if;
  update public.app_state
     set state = jsonb_set(
           coalesce(state, '{}'::jsonb),
           '{health}',
           (case when jsonb_typeof(state->'health') = 'object' then state->'health' else '{}'::jsonb end)
             || jsonb_build_object('recovery', p_recovery),
           true),
         updated_at = now()
   where user_id = p_user_id
     and app = 'personalhub'
  returning updated_at into ts;
  if ts is null then
    raise exception 'personalhub row not found';
  end if;
  return ts;
end;
$$;

revoke all on function public.set_personalhub_recovery(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.set_personalhub_recovery(uuid, jsonb) to service_role;

-- Schedule (by hand, after the first manual run succeeds). Mondays 02:00 UTC
-- = 10:00 Singapore. Reuses the URL and secret header pattern of an existing
-- sheet-sync job so the secret is never typed: copy that job's command and
-- swap the function name.
--
--   select cron.schedule('personalhub-garmin-recovery-weekly', '0 2 * * 1',
--     (select replace(command, '/functions/v1/sync-fixed-costs', '/functions/v1/personalhub-garmin-recovery')
--        from cron.job where jobname = 'sync-fixed-costs'));
--
-- Rollback: select cron.unschedule('personalhub-garmin-recovery-weekly');
