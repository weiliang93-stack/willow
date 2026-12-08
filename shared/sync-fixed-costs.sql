-- One-time helper for supabase/functions/sync-fixed-costs.
-- Run in the SQL editor before the first sync. Safe to re-run.
--
-- Updates only one key on app_state.state for app = 'familyhub':
--   set_familyhub_fixed_costs  → fixedCosts
--   set_familyhub_insurance    → insurance
--   set_familyhub_net_worth    → netWorth (from the Balances tab)
--   set_familyhub_money_planned → moneyPlanned (category plan)
-- Does not schedule a cron job and contains no secrets.
-- The hourly job (0 * * * * UTC) is added by hand, the same way as
-- the other sheet syncs, posting to /functions/v1/sync-fixed-costs.
-- That one call syncs all four keys, server-side only (no Muse
-- tokens). To move an existing daily job to hourly, alter its
-- schedule in place (see family-hub/HANDOVER.md); do not add a
-- second job.
-- See family-hub/HANDOVER.md.

create or replace function public.set_familyhub_fixed_costs(target_user uuid, costs jsonb)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  ts timestamptz;
begin
  if costs is null or jsonb_typeof(costs) <> 'object' then
    raise exception 'fixed costs payload must be an object';
  end if;
  update public.app_state
     set state = jsonb_set(coalesce(state, '{}'::jsonb), '{fixedCosts}', costs, true),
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

revoke all on function public.set_familyhub_fixed_costs(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.set_familyhub_fixed_costs(uuid, jsonb) to service_role;

create or replace function public.set_familyhub_insurance(target_user uuid, snapshot jsonb)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  ts timestamptz;
begin
  if snapshot is null or jsonb_typeof(snapshot) <> 'object' then
    raise exception 'insurance payload must be an object';
  end if;
  update public.app_state
     set state = jsonb_set(coalesce(state, '{}'::jsonb), '{insurance}', snapshot, true),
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

revoke all on function public.set_familyhub_insurance(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.set_familyhub_insurance(uuid, jsonb) to service_role;

create or replace function public.set_familyhub_net_worth(target_user uuid, snapshot jsonb)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  ts timestamptz;
begin
  if snapshot is null or jsonb_typeof(snapshot) <> 'object'
     or jsonb_typeof(snapshot->'total') <> 'number'
     or jsonb_typeof(snapshot->'byPerson') <> 'array'
     or coalesce(snapshot->>'asOf', '') !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'net worth payload must be an object with asOf, total and byPerson';
  end if;
  update public.app_state
     set state = jsonb_set(coalesce(state, '{}'::jsonb), '{netWorth}', snapshot, true),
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

revoke all on function public.set_familyhub_net_worth(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.set_familyhub_net_worth(uuid, jsonb) to service_role;

-- Category planned figures (Saving/Spending variable items) →
-- state.moneyPlanned. Added with the earmarked-funds / planned-vs-actual
-- Money cards; re-apply this file once before deploying that version.
create or replace function public.set_familyhub_money_planned(target_user uuid, snapshot jsonb)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  ts timestamptz;
begin
  if snapshot is null or jsonb_typeof(snapshot) <> 'object'
     or jsonb_typeof(snapshot->'food') <> 'number'
     or jsonb_typeof(snapshot->'transport') <> 'number'
     or jsonb_typeof(snapshot->'bills') <> 'number'
     or jsonb_typeof(snapshot->'housekeeping') <> 'number'
     or jsonb_typeof(snapshot->'buffer') <> 'number' then
    raise exception 'money planned payload must be an object with food, transport, bills, housekeeping and buffer';
  end if;
  update public.app_state
     set state = jsonb_set(coalesce(state, '{}'::jsonb), '{moneyPlanned}', snapshot, true),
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

revoke all on function public.set_familyhub_money_planned(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.set_familyhub_money_planned(uuid, jsonb) to service_role;
