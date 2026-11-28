# Personal Hub

Wei Liang's own phone page, a sibling of the Loh Family Hub. Five tabs:

| Tab | Shows | Source |
|---|---|---|
| Week | Clinic, locum and TM shifts for this week and next, next shift, clashes | `personal-calendar` Edge Function (live), else `workSnapshot` in the row |
| Health | Latest full scale scan with change, weight sparkline, top set per main lift | `health.scans` in the row; strength read live from the `training` row |
| Business | Open tasks for Inspire Medical, GP MediList, The Admin Doctor, then other tasks | `tasks` snapshot in the row (Google Tasks) |
| Renewals | Car COE / road tax / insurance dates, his own insurance renewals, personal key dates, Drive links | `familyhub.car` and `familyhub.insurance` (read-only), `renewals` and `docs` in the row |
| Habits | Badminton lineup (needs 3 others) and habit tasks | `badminton` and `tasks` in the row; badminton events from the calendar |

Live after merge: https://weiliang93-stack.github.io/willow/personal-hub/

Sign in with the existing willow Supabase account (same as the other apps).

## Files

- `index.html` — shell and tabs. Loads `../family-hub/style.css` for the shared look, then `style.css` for additions. Bump `?v=` on every change.
- `logic.js` — dates, shift classification and clashes, scans, strength, task grouping, renewals, badminton. No network.
- `script.js` — sign-in, reads, rendering, editor.
- `seed.js` — generic starting document (written once if no row exists).
- `logic.test.cjs` — `node --test personal-hub/logic.test.cjs`
- `../supabase/functions/personal-calendar/` — on-demand primary-calendar read. `node --experimental-strip-types --test supabase/functions/personal-calendar/classify.test.ts`
- `../shared/personal-hub.sql` — insert template and `jsonb_set` refresh snippets.

## Rules

- The repo is public. Code, schema and fictional test data only. Real tasks, scans, names and dates go into the live row by SQL.
- The page writes only `app_state` where `app = 'personalhub'`. It reads `familyhub` and `training` and never writes them.
- No money records here: no expenses, income, investments or net worth. No amounts from the car or insurance data are shown.
- Never store NRICs, passport numbers, policy numbers, card numbers or booking codes. Passport is the expiry date only.
- Nothing on this page contacts anyone (no MediList leads, no patients, no badminton messages).
- WhiteCoat TM and FHG TM blocks that overlap are normal and are never shown as a clash.

## The data (`app_state.app = 'personalhub'`)

```json
{
  "version": 1,
  "owner": { "name": "Wei Liang" },
  "workSnapshot": { "syncedAt": "2026-01-05T09:00:00+08:00", "source": "Google Calendar (primary)",
    "events": [{ "id": "e1", "date": "2026-01-05", "start": null, "end": null, "allDay": true, "kind": "clinic", "label": "Inspire Medical Clinic" }] },
  "health": { "scans": [{ "date": "2026-01-02", "weightKg": 70.0, "bodyFatPct": 14.0, "leanKg": 60.0, "source": "Apple Health" }],
    "dashboardUrl": "https://…", "sheetUrl": "https://…" },
  "tasks": { "syncedAt": "…", "source": "Google Tasks",
    "items": [{ "id": "t1", "title": "Example task", "due": "2026-01-06", "url": "https://tasks.google.com/…" }],
    "habitTitles": ["Meditate"], "overrides": { "Example task": "inspire" } },
  "renewals": [{ "id": "r-passport", "title": "Passport expiry", "date": "", "notes": "" }],
  "docs": [{ "id": "d1", "title": "Folder", "subtitle": "Drive", "url": "https://drive.google.com/…" }],
  "badminton": { "needed": 3, "next": { "date": "2026-01-10", "time": "07:00-09:00", "venue": "Example Hall" },
    "last": { "date": "2026-01-03", "venue": "Example Hall", "players": ["A", "B", "C"] },
    "confirmed": ["A"], "pending": ["B", "C"], "notes": "" }
}
```

Event `kind`: `clinic`, `cover`, `locum`, `tm-wc`, `tm-fhg`, `meeting`, `badminton`, `away`, `off`. Override values for tasks: `inspire`, `medilist`, `admindoctor`, `personal`, `habit`.

Edit in the app: personal renewals, Drive links, full scans and the badminton lineup. Tasks, the work snapshot and car/insurance dates are read-only on the page.

## Deploy steps (only after the PR is merged and Wei Liang says go)

1. **Page.** Merging to `main` publishes it via `.github/workflows/deploy-pages.yml`. Open the live URL signed in. The row already exists, so nothing is re-seeded.
2. **Live calendar (optional; the page uses the stored snapshot until then).**
   1. Google Calendar → Settings → the main calendar `weiliang93@gmail.com` → Integrate calendar → copy **Secret address in iCal format**. Treat it like a password; never paste it into git or a chat.
   2. `supabase functions deploy personal-calendar --project-ref fozipnpmmjmmlthkdplf` (keep `verify_jwt` on).
   3. Dashboard → Edge Functions → Secrets → add `PERSONAL_CAL_ICS_URL`. `WILLOW_USER_ID` is already set.
   4. Reload the hub. The Week tab note changes to "Live from your Google Calendar".
   No cron is needed: it runs only when the page opens (a handful of invocations a day against the 500K/month budget).
3. **Tasks and habits refresh.** There is no Google Tasks OAuth in Supabase, by design. An assistant with Google Tasks access refreshes `tasks` with the `jsonb_set` snippet in `shared/personal-hub.sql` (re-read the row first, change only `{tasks}`, bump `updated_at`). If that should be daily, it is a separate routine he must approve.
4. **New scale scans.** Add in the app (Health → +), or the monthly health-dashboard run appends to `{health,scans}` with the same snippet pattern.

## Troubleshooting

- **Edits are paused.** The row could not be read; reload. Nothing is written over a row the page could not see.
- **Live calendar not connected yet.** Step 2 is not done; the snapshot is shown with its date.
- **Couldn't read car and insurance dates.** The `familyhub` row did not load; reload. Edit those dates in the Family Hub, not here.
