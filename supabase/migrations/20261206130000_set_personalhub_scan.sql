-- Migration: set_personalhub_scan
-- Same function as shared/personalhub-scan-sync.sql (the repo's usual
-- place for app_state helpers). Applied live via apply_migration.

-- personalhub scale-scan write path. Templates only, no secrets.
-- Safe to re-run (CREATE OR REPLACE + grants).
--
-- set_personalhub_scan upserts one scale scan on state.health.scans for
-- the owner's personalhub row: replaces the scan with the same date, or
-- appends, then sorts by date. Other health keys (recovery, labs, urls)
-- and every other top-level key stay as they are. It bumps updated_at
-- and never creates the row. Stored shape matches the Health card:
-- {date, weightKg, bodyFatPct, leanKg, source}. fatKg is not stored
-- (the page derives it as weightKg - leanKg).
--
-- Grants match set_personalhub_recovery: service_role only. Muse uses
-- the same role for recovery writes.

create or replace function public.set_personalhub_scan(
  p_user_id uuid,
  p_date text,
  p_weight_kg numeric,
  p_body_fat_pct numeric,
  p_lean_kg numeric,
  p_source text default 'muse'
)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  ts timestamptz;
  v_date text;
  v_source text;
  v_scans jsonb;
begin
  if p_date is null or p_date !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'date must be YYYY-MM-DD';
  end if;
  begin
    v_date := (p_date::date)::text;
  exception when others then
    raise exception 'date must be a real YYYY-MM-DD day';
  end;
  if v_date is distinct from p_date then
    raise exception 'date must be a real YYYY-MM-DD day';
  end if;

  if p_weight_kg is null or p_body_fat_pct is null or p_lean_kg is null then
    raise exception 'weightKg, bodyFatPct and leanKg are required';
  end if;
  if p_weight_kg <= 0 or p_body_fat_pct <= 0 or p_lean_kg <= 0 then
    raise exception 'weightKg, bodyFatPct and leanKg must be positive';
  end if;
  if p_weight_kg < 30 or p_weight_kg > 200 then
    raise exception 'weightKg must be between 30 and 200';
  end if;
  if p_body_fat_pct < 2 or p_body_fat_pct > 60 then
    raise exception 'bodyFatPct must be between 2 and 60';
  end if;
  if p_lean_kg >= p_weight_kg then
    raise exception 'leanKg must be less than weightKg';
  end if;

  v_source := coalesce(nullif(btrim(p_source), ''), 'muse');
  if char_length(v_source) > 60 then
    raise exception 'source is too long';
  end if;

  select case
           when jsonb_typeof(state->'health'->'scans') = 'array'
             then state->'health'->'scans'
           else '[]'::jsonb
         end
    into v_scans
    from public.app_state
   where user_id = p_user_id
     and app = 'personalhub';
  if not found then
    raise exception 'personalhub row not found';
  end if;

  select coalesce(jsonb_agg(elem order by elem->>'date'), '[]'::jsonb)
    into v_scans
    from (
      select elem
        from jsonb_array_elements(coalesce(v_scans, '[]'::jsonb)) as elem
       where elem->>'date' is distinct from v_date
      union all
      select jsonb_build_object(
               'date', v_date,
               'weightKg', p_weight_kg,
               'bodyFatPct', p_body_fat_pct,
               'leanKg', p_lean_kg,
               'source', v_source
             )
    ) s(elem);

  update public.app_state
     set state = jsonb_set(
           coalesce(state, '{}'::jsonb),
           '{health}',
           (case when jsonb_typeof(state->'health') = 'object' then state->'health' else '{}'::jsonb end)
             || jsonb_build_object('scans', v_scans),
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

revoke all on function public.set_personalhub_scan(uuid, text, numeric, numeric, numeric, text) from public, anon, authenticated;
grant execute on function public.set_personalhub_scan(uuid, text, numeric, numeric, numeric, text) to service_role;
