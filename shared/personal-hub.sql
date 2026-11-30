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

-- 4. Refresh the Money snapshots (money.savings, money.bucketList,
--    money.investments, money.miles). NOTE: the Edge Function personalhub-money-sync now does
--    this monthly and on the Sync now button (see
--    shared/personalhub-money-sync.sql); use this snippet only as the
--    manual fallback. money.bucketList is amounts only (fund and monthly
--    amount, no items); an old items list in the row is left in place and
--    never shown. Read the Google Sheets first (read
--    only), back up the row to a file, then run this. It merges only the
--    `money` key and bumps updated_at; every other key is left as it is.
--    Values below are fictional: use real ones at run time, never commit
--    them. A blank cell is null, never 0. Leave out Anya, Zhen Ling and
--    joint rows. Refresh a single snapshot by replacing the object under
--    its own key; keys you leave out keep their current value.
update app_state
set state = jsonb_set(state, '{money}', coalesce(state->'money', '{}'::jsonb) || $money$
{ "savings": { "syncedAt": "2026-01-05T09:00:00+08:00", "asOf": "2026-01-01",
    "savings": 0, "investments": 0, "cpfOa": 0, "cpfSa": 0, "cpfMa": 0, "total": 0 },
  "bucketList": { "syncedAt": "2026-01-05T09:00:00+08:00",
    "fund": { "amount": 0, "month": "2026-01" }, "monthlyContribution": { "amount": 0, "month": "2026-01" } },
  "investments": { "syncedAt": "2026-01-05T09:00:00+08:00", "asOf": "2026-01-05",
    "positions": [{ "ticker": "EXAMPLE", "qty": 0, "price": 0, "currency": "USD", "valueSgd": 0,
      "portfolioPct": 0, "costSgd": 0, "gainLossPct": 0, "gainLossSgd": 0 }],
    "totals": { "valueSgd": 0, "costSgd": 0, "gainLossSgd": 0, "gainLossPct": 0, "xirr": 0 } },
  "miles": { "syncedAt": "2026-01-05T09:00:00+08:00",
    "rows": [{ "name": "Example", "points": 0, "miles": 0, "expiry": "2027-01-01", "expiring": 0 }],
    "totalMiles": 0 } }
$money$::jsonb, true),
    updated_at = now()
where app = 'personalhub';
