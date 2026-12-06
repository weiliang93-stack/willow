-- Migration: set_personalhub_labs
-- Same function as shared/personalhub-labs-sync.sql (the repo's usual
-- place for app_state helpers). Applied live via apply_migration.

-- personalhub labs write path. Templates only, no secrets.
-- Safe to re-run (CREATE OR REPLACE + grants).
--
-- set_personalhub_labs replaces state.health.labs.markers on the owner's
-- personalhub row with the given array (whole-array replace; Muse fills
-- from the Lab Results sheet). health.labs.recheck is left as it is unless
-- p_recheck_note and/or p_recheck_date are passed (null = leave unchanged).
-- Other labs keys, other health keys, and every other top-level key stay
-- as they are. It bumps updated_at and never creates the row.
--
-- Stored marker shape matches the Health Labs card (labsView):
--   { name, unit, results: [{ date, value }] }
-- There is no id, label, source, ref range, target or flag; the card
-- does not read those fields. fatKg-style derived fields are not stored.
--
-- Grants match set_personalhub_scan / set_personalhub_recovery:
-- service_role only.

create or replace function public.set_personalhub_labs(
  p_user_id uuid,
  p_markers jsonb,
  p_recheck_note text default null,
  p_recheck_date text default null
)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  ts timestamptz;
  v_markers jsonb := '[]'::jsonb;
  v_marker jsonb;
  v_name text;
  v_unit text;
  v_results jsonb;
  v_by_date jsonb;
  v_result jsonb;
  v_date text;
  v_num numeric;
  v_recheck_date text;
  v_labs jsonb;
  v_recheck jsonb;
  v_health jsonb;
begin
  if p_markers is null or jsonb_typeof(p_markers) <> 'array' then
    raise exception 'markers must be an array';
  end if;
  if jsonb_array_length(p_markers) > 50 then
    raise exception 'too many markers';
  end if;

  for v_marker in select value from jsonb_array_elements(p_markers)
  loop
    if jsonb_typeof(v_marker) <> 'object' then
      raise exception 'each marker must be an object';
    end if;

    if not (v_marker ? 'name') or jsonb_typeof(v_marker->'name') <> 'string' then
      raise exception 'each marker needs a non-empty name';
    end if;
    v_name := btrim(v_marker->>'name');
    if v_name is null or v_name = '' then
      raise exception 'each marker needs a non-empty name';
    end if;
    if char_length(v_name) > 80 then
      raise exception 'marker name is too long';
    end if;

    if v_marker ? 'unit' and jsonb_typeof(v_marker->'unit') not in ('string', 'null') then
      raise exception 'unit must be a string';
    end if;
    v_unit := coalesce(v_marker->>'unit', '');
    if char_length(v_unit) > 40 then
      raise exception 'unit is too long';
    end if;

    if not (v_marker ? 'results') or jsonb_typeof(v_marker->'results') <> 'array' then
      raise exception 'each marker needs a results array';
    end if;
    if jsonb_array_length(v_marker->'results') > 100 then
      raise exception 'too many results for marker %', v_name;
    end if;

    v_by_date := '{}'::jsonb;
    for v_result in select value from jsonb_array_elements(v_marker->'results')
    loop
      if jsonb_typeof(v_result) <> 'object' then
        raise exception 'each result must be an object';
      end if;
      if v_result->>'date' is null or v_result->>'date' !~ '^\d{4}-\d{2}-\d{2}$' then
        raise exception 'result date must be YYYY-MM-DD';
      end if;
      begin
        v_date := (v_result->>'date')::date::text;
      exception when others then
        raise exception 'result date must be a real YYYY-MM-DD day';
      end;
      if v_date is distinct from (v_result->>'date') then
        raise exception 'result date must be a real YYYY-MM-DD day';
      end if;

      if jsonb_typeof(v_result->'value') = 'number' then
        v_num := (v_result->>'value')::numeric;
      elsif jsonb_typeof(v_result->'value') = 'string'
            and btrim(v_result->>'value') ~ '^[+-]?[0-9]+(\.[0-9]+)?([eE][+-]?[0-9]+)?$' then
        v_num := btrim(v_result->>'value')::numeric;
      else
        raise exception 'result value must be a finite number';
      end if;

      v_by_date := v_by_date || jsonb_build_object(v_date, to_jsonb(v_num));
    end loop;

    select coalesce(
             jsonb_agg(jsonb_build_object('date', d.key, 'value', d.value) order by d.key),
             '[]'::jsonb
           )
      into v_results
      from jsonb_each(v_by_date) as d(key, value);

    v_markers := v_markers || jsonb_build_array(
      jsonb_build_object('name', v_name, 'unit', v_unit, 'results', v_results)
    );
  end loop;

  if p_recheck_date is not null then
    if p_recheck_date !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception 'recheck date must be YYYY-MM-DD';
    end if;
    begin
      v_recheck_date := p_recheck_date::date::text;
    exception when others then
      raise exception 'recheck date must be a real YYYY-MM-DD day';
    end;
    if v_recheck_date is distinct from p_recheck_date then
      raise exception 'recheck date must be a real YYYY-MM-DD day';
    end if;
  end if;

  if p_recheck_note is not null and char_length(p_recheck_note) > 200 then
    raise exception 'recheck note is too long';
  end if;

  select case
           when jsonb_typeof(state->'health') = 'object' then state->'health'
           else '{}'::jsonb
         end
    into v_health
    from public.app_state
   where user_id = p_user_id
     and app = 'personalhub';
  if not found then
    raise exception 'personalhub row not found';
  end if;

  v_labs := case
              when jsonb_typeof(v_health->'labs') = 'object' then v_health->'labs'
              else '{}'::jsonb
            end;
  v_labs := v_labs || jsonb_build_object('markers', v_markers);

  if p_recheck_note is not null or p_recheck_date is not null then
    v_recheck := case
                   when jsonb_typeof(v_labs->'recheck') = 'object' then v_labs->'recheck'
                   else '{}'::jsonb
                 end;
    if p_recheck_note is not null then
      v_recheck := v_recheck || jsonb_build_object('note', btrim(p_recheck_note));
    end if;
    if p_recheck_date is not null then
      v_recheck := v_recheck || jsonb_build_object('date', v_recheck_date);
    end if;
    v_labs := v_labs || jsonb_build_object('recheck', v_recheck);
  end if;

  update public.app_state
     set state = jsonb_set(
           coalesce(state, '{}'::jsonb),
           '{health}',
           (case when jsonb_typeof(state->'health') = 'object' then state->'health' else '{}'::jsonb end)
             || jsonb_build_object('labs', v_labs),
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

revoke all on function public.set_personalhub_labs(uuid, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.set_personalhub_labs(uuid, jsonb, text, text) to service_role;
