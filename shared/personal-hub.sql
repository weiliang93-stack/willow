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

-- 3. Drop leftover habit / badminton keys from an older row.
update app_state
set state = (state - 'tasks' - 'badminton'),
    updated_at = now()
where app = 'personalhub'
  and (state ? 'tasks' or state ? 'badminton');
