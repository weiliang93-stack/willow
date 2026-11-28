# Personal Hub

Wei Liang's own phone page, a sibling of the Loh Family Hub. Six tabs:

| Tab | Shows | Source |
|---|---|---|
| Week | Clinic, locum and TM shifts for this week and next, next shift, trips as "away", clashes, badminton games from the calendar | `personal-calendar` Edge Function (live), else `workSnapshot` in the row |
| Health | Latest full scale scan with change, weight sparkline, top set per main lift | `health.scans` in the row; strength read live from the `training` row |
| Renewals | His own insurance renewals, personal key dates, Drive links | `familyhub.insurance` (read-only), `renewals` and `docs` in the row. The car stays in the Family Hub only. |
| Diary | The existing diary app, embedded unchanged | `../diary-app/` iframe; that app owns the `diary` row |
| Workout | The existing training app, embedded unchanged | `../training-app/` iframe; that app owns the `training` row |
| Budget | The existing expense tracker, embedded unchanged | `../expense-tracker/` iframe; that app owns the `expenses` row |

Live after merge: https://weiliang93-stack.github.io/willow/personal-hub/

Sign in with the existing willow Supabase account (same as the other apps).

## Files

- `index.html` — shell and tabs. Loads `../family-hub/style.css` for the shared look, then `style.css` for additions. Bump `?v=` on every change.
- `logic.js` — dates, shift classification and clashes, scans, strength, renewals. No network.
- `script.js` — sign-in, reads, rendering, editor. Diary, Workout and Budget are same-origin iframes of the existing apps, loaded on first visit; the hub never reads or writes those apps' `app_state` rows (it still *reads* `training` for the Health tab, as before). `SupaSync.invokeFunction` returns `{ ok, data }`; the Week tab unwraps `result.data` the same way the family hub does.
- `seed.js` — generic starting document (written once if no row exists).
- `logic.test.cjs` — `node --test personal-hub/logic.test.cjs`
- `embed-layout.test.cjs` — phone-width layout check for the six-tab bar and full-height embeds. Needs a local Chrome (`google-chrome`). It writes a fixture screenshot under `screenshots/` (stub content, not committed).
- `../supabase/functions/personal-calendar/` — on-demand primary-calendar read. `node --experimental-strip-types --test supabase/functions/personal-calendar/classify.test.ts`
- `../shared/personal-hub.sql` — insert template and `jsonb_set` refresh snippets.

## Rules

- The repo is public. Code, schema and fictional test data only. Real scans, names and dates go into the live row by SQL.
- The page writes only `app_state` where `app = 'personalhub'`. It reads `familyhub` and `training` and never writes them. It does not read or write `diary` or `expenses`.
- No money records in this hub's own code or row: no expenses, income, investments or net worth, and no amounts from insurance data. The Budget tab only frames the existing expense-tracker, which keeps doing its own saves. Prefer that app over the money shell so this tab does not nest a second tab bar or pull investment figures into the hub.
- Telegram `/diary` and `/exp`, and the sheet syncs, are untouched: they still talk to the same app rows the embedded apps already own.
- Never store NRICs, passport numbers, policy numbers, card numbers or booking codes. Passport is the expiry date only.
- Nothing on this page contacts anyone (no MediList leads, no patients).
- WhiteCoat TM and FHG TM blocks that overlap are normal and are never shown as a clash.
- The car (COE, road tax, insurance, Drive links) lives only in the Family Hub.

## The data (`app_state.app = 'personalhub'`)

```json
{
  "version": 1,
  "owner": { "name": "Wei Liang" },
  "workSnapshot": { "syncedAt": "2026-01-05T09:00:00+08:00", "source": "Google Calendar (primary)",
    "events": [{ "id": "e1", "date": "2026-01-05", "start": null, "end": null, "allDay": true, "kind": "clinic", "label": "Inspire Medical Clinic" }] },
  "health": { "scans": [{ "date": "2026-01-02", "weightKg": 70.0, "bodyFatPct": 14.0, "leanKg": 60.0, "source": "Apple Health" }],
    "dashboardUrl": "https://…", "sheetUrl": "https://…" },
  "renewals": [{ "id": "r-passport", "title": "Passport expiry", "date": "", "notes": "" }],
  "docs": [{ "id": "d1", "title": "Folder", "subtitle": "Drive", "url": "https://drive.google.com/…" }]
}
```

Event `kind`: `clinic`, `cover`, `locum`, `tm-wc`, `tm-fhg`, `meeting`, `badminton`, `away`, `off`.

Edit in the app: personal renewals, Drive links and full scans. The work snapshot and his insurance dates are read-only on the page. Insurance dates are read from the Family Hub, not stored here.

## Deploy steps (only after the PR is merged and Wei Liang says go)

1. **Page.** Merging to `main` publishes it via `.github/workflows/deploy-pages.yml`. Open the live URL signed in. The row already exists, so nothing is re-seeded.
2. **Live calendar (optional; the page uses the stored snapshot until then).**
   1. Google Calendar → Settings → the main calendar `weiliang93@gmail.com` → Integrate calendar → copy **Secret address in iCal format**. Treat it like a password; never paste it into git or a chat.
   2. `supabase functions deploy personal-calendar --project-ref fozipnpmmjmmlthkdplf` (keep `verify_jwt` on). Deploy it with the sibling `family-calendar` folder so `parse.ts` resolves.
   3. Dashboard → Edge Functions → Secrets → add `PERSONAL_CAL_ICS_URL`. `WILLOW_USER_ID` is already set.
   4. Reload the hub. The Week tab note changes to "Live from your Google Calendar".
   No cron is needed: it runs only when the page opens (a handful of invocations a day against the 500K/month budget).
3. **New scale scans.** Add in the app (Health → +), or the monthly health-dashboard run appends to `{health,scans}` with the `jsonb_set` snippet in `shared/personal-hub.sql` (re-read first, change only that key, bump `updated_at`).

## Troubleshooting

- **Edits are paused.** The row could not be read; reload. Nothing is written over a row the page could not see.
- **Live calendar not connected yet.** Step 2 is not done; the snapshot is shown with its date.
- **Couldn't reach the calendar.** Check the function logs first. The client must unwrap `invokeFunction`'s `{ ok, data }` before reading `connected` and `events`. A 200 from the function with a missed unwrap looks like a failed fetch.
- **Couldn't read insurance dates.** The `familyhub` row did not load; reload. Edit those dates in the Family Hub, not here.
