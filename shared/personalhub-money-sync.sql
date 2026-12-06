-- personalhub-money-sync: database side. Templates only, no secrets.
-- The Edge Function never writes app_state with a whole-row upsert. It calls
-- these two functions, which can only touch the `money` key of the
-- personalhub row (additive jsonb_set) and bump updated_at.

-- 1. Merge new snapshots into money. Sections you pass replace their own
--    key; sections you leave out keep their current value. Does nothing
--    (returns false) when the row does not exist; it never creates a row.
create or replace function public.personalhub_money_merge(p_user_id uuid, p_money jsonb)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  if p_money is null or jsonb_typeof(p_money) <> 'object' then
    raise exception 'p_money must be a JSON object';
  end if;
  update app_state
  set state = jsonb_set(state, '{money}', coalesce(state->'money', '{}'::jsonb) || p_money, true),
      updated_at = now()
  where user_id = p_user_id and app = 'personalhub';
  get diagnostics n = row_count;
  return n = 1;
end;
$$;

-- 2. Rate limit for the "Sync now" button. Atomically records an attempt
--    in money.lastAttemptAt and returns true, unless the last attempt was
--    less than p_min_seconds ago (then false and nothing changes).
create or replace function public.personalhub_money_claim(p_user_id uuid, p_min_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  update app_state
  set state = jsonb_set(state, '{money}',
        coalesce(state->'money', '{}'::jsonb) || jsonb_build_object('lastAttemptAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')), true),
      updated_at = now()
  where user_id = p_user_id and app = 'personalhub'
    and (state #>> '{money,lastAttemptAt}' is null
         or (state #>> '{money,lastAttemptAt}')::timestamptz < now() - make_interval(secs => p_min_seconds));
  get diagnostics n = row_count;
  return n = 1;
end;
$$;

-- Only the service role (the Edge Function) may call them.
revoke all on function public.personalhub_money_merge(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.personalhub_money_claim(uuid, integer) from public, anon, authenticated;
grant execute on function public.personalhub_money_merge(uuid, jsonb) to service_role;
grant execute on function public.personalhub_money_claim(uuid, integer) to service_role;

-- 3. Monthly schedule: 01:00 UTC on the 2nd = 09:00 Singapore. Same
--    pg_net + x-webhook-secret pattern as the other sync jobs. Put the real
--    DB_WEBHOOK_SECRET in at run time (copy it from an existing job's
--    command); never commit it.
select cron.schedule(
  'personalhub-money-sync-monthly',
  '0 1 2 * *',
  $cron$
  select net.http_post(
    url := 'https://fozipnpmmjmmlthkdplf.supabase.co/functions/v1/personalhub-money-sync',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', '<DB_WEBHOOK_SECRET>'),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
  $cron$
);

-- 3. Schedule (run by hand in the SQL editor; not applied by any migration).
--    Daily at 01:00 UTC = 09:00 Singapore. Copies the command (URL and
--    x-webhook-secret header) from the old monthly job inside the database,
--    so the secret is never typed or printed, then removes the monthly job.
--    Rollback: the reverse, with schedule '0 1 2 * *' and the old name.
--
--   select cron.schedule('personalhub-money-sync-daily', '0 1 * * *',
--     (select command from cron.job where jobname = 'personalhub-money-sync-monthly'));
--   select cron.unschedule('personalhub-money-sync-monthly');
