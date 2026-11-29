-- Personal Hub (app_state.app = 'personalhub') helpers.
-- Templates only: the repo is public, so real values are pasted in at run
-- time and never committed. No cron and no secrets here.

-- 1. Create the row once (does nothing if it exists). Uses the same user
--    as the family hub row, so no user id is typed by hand.
insert into app_state (user_id, app, state, updated_at)
select f.user_id, 'personalhub', $hub$
{ "version": 1, "owner": { "name": "Wei Liang" },
  "workSnapshot": { "syncedAt": null, "source": "", "events": [] },
  "health": { "scans": [], "dashboardUrl": "", "sheetUrl": "" },
  "renewals": [{ "id": "r-passport", "title": "Passport expiry", "date": "", "notes": "Expiry date only." }],
  "docs": [] }
$hub$::jsonb, now()
from app_state f
where f.app = 'familyhub'
  and not exists (select 1 from app_state p where p.app = 'personalhub' and p.user_id = f.user_id);

-- 2. Refresh scans (re-read first; touch only this key; bump updated_at).
--    Same shape for {workSnapshot} or {renewals}.
update app_state
set state = jsonb_set(state, '{health,scans}', $scans$
[]
$scans$::jsonb, true),
    updated_at = now()
where app = 'personalhub';

-- 2b. Refresh the Recovery snapshot (health.recovery). Back up the row first,
--     re-read it, then run this. It replaces only {health,recovery}; every
--     other key, including health.scans, is left as it is. Values below are
--     fictional; use real ones at run time, never commit them. One point per
--     day, drop days with no value (never write zeros), "score" may be null.
update app_state
set state = jsonb_set(state, '{health,recovery}', $recovery$
{ "source": "Wellness Project (Apple Health import)", "syncedAt": "2026-01-05T09:00:00+08:00",
  "sleep": [{ "date": "2026-01-04", "hours": 7.2, "score": 82 }],
  "rhr":   [{ "date": "2026-01-04", "bpm": 52 }],
  "hrv":   [{ "date": "2026-01-04", "ms": 48 }] }
$recovery$::jsonb, true),
    updated_at = now()
where app = 'personalhub';

-- 3. Drop leftover habit / badminton keys from an older row.
update app_state
set state = (state - 'tasks' - 'badminton'),
    updated_at = now()
where app = 'personalhub'
  and (state ? 'tasks' or state ? 'badminton');
