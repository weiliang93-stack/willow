# Personal Hub

Wei Liang's own phone page, a sibling of the Loh Family Hub. Eight tabs, in this order: Week, Work, Health, Diary, Workout, Money, Docs, Budget.

| Tab | Shows | Source |
|---|---|---|
| Week | Clinic, locum and TM shifts for this week and next, next shift, trips as "away", clashes, badminton games from the calendar, and a **Today's tasks** card (Google Tasks due today or overdue, each with a checkbox that marks it done, plus an Add task box) | `personal-calendar` Edge Function (live), else `workSnapshot` in the row. Tasks: `personalhub-tasks` Edge Function (see Today's tasks below) |
| Work | **Shift check** (away days from the calendar and your own overrides, Parkway Mon/Fri with "Tell Parkway" and told ticks, WhiteCoat and Fullerton projected against confirmed) on top, and **Air Doctor bookings** (reference number, date, time, the six-step checklist (ending with Record payment in Plato), draft invoice email) below. Moved here from the Clinic app; same data and sign-in. No patient name or identifier is ever read or stored. | Rows `clinicshift` and `airdoctor` (the cards own and write them; the `clinic-auto` function adds email bookings and Parkway ticks). Calendar: `personal-calendar` Edge Function. Code: `shift-check.js`, `airdoctor.js`, `clinic-tools.js`, `work.css` |
| Health | Latest full scale scan with change, weight / body-fat / lean-mass sparklines with value labels, Blood pressure (latest, average, systolic sparkline with value labels, synced from Apple Health or hand-entered), Recovery card (sleep, sleep score, resting HR, HRV with 7- and 30-day averages and min/max/latest spark labels), Ankle routine daily streak tap, top set per main lift with value-labelled sparkline, Labs trends with value labels | `health.scans`, `health.bp`, `health.recovery`, `health.ankle` and `health.labs` in the row; strength read live from the `training` row |
| Diary | The existing diary app, embedded unchanged | `../diary-app/` iframe; that app owns the `diary` row |
| Workout | The existing training app, embedded unchanged | `../training-app/` iframe; that app owns the `training` row |
| Money | The read-only summary cards (savings and investments, IBKR holdings, bucket list fund, monthly amount and breakdown, miles) and the Sync now button. | `money.*` snapshots in this app's own row |
| Budget | The existing expense tracker, embedded unchanged in its own tab (it used to sit under the Money cards). | `../expense-tracker/` iframe; that app owns the `expenses` row |

The Renewals tab and the Week tab's **Needs you** card are gone. Dates that used to live in `state.renewals` now live in Google Tasks (for example "Renew passport"); the `renewals` key is still kept in the row so a whole-state save never drops it, but the page no longer shows or edits it. `docs` are shown on the Docs tab as grouped Drive links (title/group/subtitle/url only; personal documents, never in the Family Hub). An old saved tab of `renewals` opens Week; an old `budget` opens the Budget tab.

**Week** shows **Today** in time order, then the next-shift card, **Today's tasks** (open Google Tasks due today or overdue, with an open count and Refresh), and the two weeks. A future-dated task appears here once it is due or overdue.

**Health** adds **Labs**: the recheck date (counted in weeks when it is 2–17 weeks out) and one full-width, value-labelled trend line per marker from `health.labs`. It shows an empty state until results are added. Sparse Health sparklines label every point; dense recovery lines label the minimum, maximum and latest. **Blood pressure** readings sync from Apple Health each morning into `health.bp`, or can be entered by hand on the tab (Health → + beside Blood pressure) — one reading per date, adding the same date again replaces it; none are seeded. The **Ankle routine** card is a one-tap daily streak stored in `health.ankle.days`; yesterday done and today pending keeps the streak alive, tapping again undoes today. From 14 Dec 2026 to 4 Jan 2027 a **Meal tally** card opens the Diary tab at its tally panel (`diary-app/meal-tally.js`); both hide after 4 Jan.

Live after merge: https://weiliang93-stack.github.io/willow/personal-hub/

Sign in with the existing willow Supabase account (same as the other apps).

## Files

- `index.html` — shell and tabs. Loads `../family-hub/style.css` for the shared look, then `style.css` for additions. Bump `?v=` on every change.
- `logic.js` — dates, shift classification and clashes, scans, strength, today's agenda. No network.
- `money.js` — everything for the Money tab's summary cards: reshapes the `money.*` snapshots, formats figures, builds the card HTML and the Sync now bar. All money code lives here and nowhere else (`script.js` only holds the click handler).
- `money.test.cjs` — `node --test personal-hub/money.test.cjs` (fictional data)
- `tasks.js` — the Today's tasks card: reshapes the `personalhub-tasks` reply, builds the card and the Add task form, tick, add and error wording. `tasks.test.cjs` tests it (fictional data).
- `script.js` — sign-in, reads, rendering, editor. Diary, Workout and Budget (the tracker) are same-origin iframes of the existing apps, loaded on first visit; the hub never reads or writes those apps' `app_state` rows (it still *reads* `training` for the Health tab, as before). `SupaSync.invokeFunction` returns `{ ok, data }`; the Week tab unwraps `result.data` the same way the family hub does.
- `seed.js` — generic starting document (written once if no row exists).
- `logic.test.cjs` — `node --test personal-hub/logic.test.cjs`
- `embed-layout.test.cjs` — phone-width layout check for the six-tab bar and the full-height embeds (Budget's tracker frame fills its tab). Needs a local Chrome (`google-chrome`). It writes a fixture screenshot under `screenshots/` (stub content, not committed).
- `../supabase/functions/personalhub-tasks/` — Google Tasks list, tick and add. `node --experimental-strip-types --test supabase/functions/personalhub-tasks/select.test.ts`
- `../supabase/functions/personal-calendar/` — on-demand primary-calendar read. `node --experimental-strip-types --test supabase/functions/personal-calendar/classify.test.ts`
- `../shared/personal-hub.sql` — insert template and `jsonb_set` refresh snippets.

## Rules

- The repo is public. Code, schema and fictional test data only. Real scans, names and dates go into the live row by SQL.
- The page writes only `app_state` where `app = 'personalhub'`. It reads `training` and never writes it (it no longer reads `familyhub` or `expenses_automation`). It does not read or write `diary` or `expenses`.
- Money lives in two places only. The `money.*` snapshots (below) are figures from Wei Liang's own Google Sheets, written into the live row by the `personalhub-money-sync` Edge Function (daily and the Sync now button) or by SQL, never committed. The code that reads them is `money.js`; `script.js` and `logic.js` hold no money code (a test enforces it). The page no longer reads the `expenses_automation` row (the trip spend card was removed), and it never reads or writes the `expenses` row (the embedded tracker does its own saves). The Bucket list card shows the fund and the amount put aside that month (each labelled with the monthly tab it came from), then the breakdown rows synced from the "Bucket List Fund" block on the LWL sheet's Saving Goals tab (Wei Liang asked for the breakdown on the card, 9 Dec 2026; personal money, never in the Family Hub). Its old items list may still sit in `money.bucketList` (additive-only rule, nothing deletes it) but nothing fetches or shows it; a test enforces that. No figures, tickers, balances or miles in the repo, only fictional test data. Anya's, Zhen Ling's and joint rows are never synced.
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
    "bp": [{ "date": "2026-01-02", "systolic": 120, "diastolic": 80 }],
    "ankle": { "days": ["2026-01-01", "2026-01-02"] },
    "dashboardUrl": "https://…", "sheetUrl": "https://…", "labSheetUrl": "https://…",
    "labs": { "recheck": { "date": "2027-01-01", "note": "" }, "markers": [{ "name": "Example marker", "unit": "mmol/L", "results": [{ "date": "2026-01-01", "value": 0 }] }] } },
  "renewals": [],
  "docs": [{ "id": "d1", "title": "Folder", "subtitle": "Drive", "url": "https://drive.google.com/…" }]
}
```

Event `kind`: `clinic`, `cover`, `locum`, `tm-wc`, `tm-fhg`, `meeting`, `badminton`, `away`, `off`.

The Money tab also reads `money` (written by SQL only, same style as scans):

```json
"money": {
  "savings": { "syncedAt": "2026-01-05T09:00:00+08:00", "asOf": "2026-01-01", "savings": 0, "investments": 0, "cpfOa": 0, "cpfSa": 0, "cpfMa": 0, "total": 0 },
  "bucketList": { "syncedAt": "…", "fund": { "amount": 0, "month": "2026-01" }, "monthlyContribution": { "amount": 0, "month": "2026-01" }, "breakdown": [{ "label": "Example row", "amount": 0, "note": null }, { "label": "Example subheading", "amount": null, "note": null }] },
  "investments": { "syncedAt": "…", "asOf": "2026-01-05", "positions": [{ "ticker": "EXAMPLE", "qty": 0, "price": 0, "currency": "USD", "valueSgd": 0, "portfolioPct": 0, "costSgd": 0, "gainLossPct": 0, "gainLossSgd": 0 }], "totals": { "valueSgd": 0, "costSgd": 0, "gainLossSgd": 0, "gainLossPct": 0, "xirr": 0 } },
  "miles": { "syncedAt": "…", "rows": [{ "name": "Example", "points": 0, "miles": 0, "expiry": "2027-01-01", "expiring": 0 }], "totalMiles": 0 }
}
```

Every number may be `null`; the card then says "Not available". `expiry` is an ISO date or the sheet's own text (for example `NIL`).

Edit in the app: full scans, blood pressure readings (`health.bp`, mmHg, systolic 60–260, diastolic 30–180, systolic above diastolic; one per date; Apple Health syncs each morning and the + button adds one by hand) and the ankle streak tap (`health.ankle.days`, Singapore dates). The Health tab links to the training app, the Workouts sheet (`health.sheetUrl`) and the Lab Results sheet (`health.labSheetUrl`) when those URLs are present; the old `health.dashboardUrl` key is kept in the row but no longer rendered. `health.labs.markers` is written by `set_personalhub_labs` (`shared/personalhub-labs-sync.sql`, service_role only — same grants as the scan and recovery RPCs). Muse fills the whole `markers` array from the Lab Results sheet. `recheck.date` is left alone unless `p_recheck_date` is passed; `p_recheck_note` (null = leave unchanged) can set the note the Labs card shows under the recheck date. Drive links stay in the row but are no longer shown. The work snapshot is read-only on the page. The `renewals` key is kept but not shown or edited here.

## Recovery (`health.recovery`)

The Recovery card on the Health tab reads a snapshot stored in the live row. The repo never holds real values; the snapshot is written by SQL, the same way as scans.

Shape (fictional values):

```json
{ "source": "Wellness Project (Apple Health import)", "syncedAt": "2026-01-05T09:00:00+08:00",
  "sleep": [{ "date": "2026-01-04", "hours": 7.2, "score": 82 }],
  "rhr":   [{ "date": "2026-01-04", "bpm": 52 }],
  "hrv":   [{ "date": "2026-01-04", "ms": 48 }] }
```

Rules the card follows:

- One point per day and metric, newest 30 or so days. `score` may be `null`.
- A metric with no points shows "Not available". Nothing is estimated or filled in.
- The big number is the latest reading with its date. The 7-day and 30-day averages cover the days up to today (Singapore), with the number of readings in brackets. If the snapshot is older than the window it says "no readings" instead of averaging old data.
- "7d vs 30d" is the 7-day average minus the 30-day average, shown only when both windows have readings.

Automatic (weekly): the Edge Function `supabase/functions/personalhub-garmin-recovery/` runs Mondays at 10:00 Singapore (pg_cron `personalhub-garmin-recovery-weekly`). It reads Garmin Connect's two weekly summary emails (Weekly Wellness Report, Weekly Fitness Report) from Gmail, read-only and including Trash, and merges one point per week, dated on the Sunday the week ends: average resting heart rate and average total sleep, each tagged `source: "garmin-email"`. The emails carry no HRV, no sleep score and no daily values, so HRV shows "Not available" unless Muse or a hand edit adds it, the score is `null`, and the 7-day average is that one weekly reading. A week that already has Muse daily points (`source: "muse"`, or any point that is not `garmin-email`) is skipped entirely, and a Garmin point never overwrites a daily point on the same date — Muse daily wins. This job is the fallback for weeks Muse has not covered. Writes go through `set_personalhub_recovery` (`shared/personalhub-recovery-sync.sql`), which replaces only `health.recovery`.

Refresh by hand (adds daily points and HRV; optional):

1. Pull the last 30 days from the Wellness Project connector: `list_sleep` (duration, score) and `list_wearable_data` (resting heart rate, HRV), each in a window of at most 31 days. The connector's free tier allows 3 analysis calls a day, so fetch both in one session. Drop days with no value rather than writing zeros.
2. Back up the `personalhub` row to a file first.
3. Run the `health.recovery` snippet in `shared/personal-hub.sql`. It uses `jsonb_set` on that one path and bumps `updated_at`, so no other key changes. Re-read the row right before writing; if the page edited it meanwhile, only your path is replaced.
4. Reload the page. The footnote shows the newest reading date and when the snapshot was refreshed.

If the Apple Health import into the Wellness Project stops (it has gaps), the card keeps showing the last readings with their dates and says "no readings" for the windows. Re-run the refresh after the import resumes.

## Money snapshot refresh

The cards show whatever the last sync wrote. The sync now runs on Supabase, not on an agent:

- **Daily:** pg_cron job `personalhub-money-sync-daily` (`0 1 * * *`, 01:00 UTC = 09:00 Singapore, replacing the old monthly `personalhub-money-sync-monthly` on the 2nd) calls the Edge Function `supabase/functions/personalhub-money-sync/` with the same `x-webhook-secret` header the other sheet-sync jobs use. The job itself holds the secret; it is never in the repo.
- **On demand:** the **Sync now** button at the top of the Money tab calls the same function with the signed-in user's token. Only the `WILLOW_USER_ID` account is accepted. The function allows one manual run a minute (it records `money.lastAttemptAt`), and the button also waits a minute on the phone. It shows a spinner, then which cards updated and the new time, and re-reads only `money` from the row.
- **What it does:** reads the sheets with the existing service account (`sheet-budget-sync`, Viewer on each sheet), rebuilds the four snapshots by label or date (`parse.ts`, tested with fictional grids), and merges them into `money` with the `personalhub_money_merge` SQL function (`shared/personalhub-money-sync.sql`). It never touches another key. A card whose sheet cannot be read keeps its earlier copy and is reported as not updated. Re-running is safe: the snapshots are rebuilt whole, so only `syncedAt` changes when the sheets have not. Daily is about 30 calls a month. Savings, bucket list and miles still move only when the sheets do (monthly); the investments card picks up Portfolio sheet changes by the next morning.
- **Sharing:** TeoLoh Financial Planning, LWL Income & Expenses & Savings and LWL Portfolio Tracking Spreadsheet must each be shared with the service account as Viewer, or their cards are skipped.
- **Scale scans:** `health.scans` are written in the app (Health → +) or by the `set_personalhub_scan` RPC (`shared/personalhub-scan-sync.sql`, service_role only — same grants as `set_personalhub_recovery`). Muse uses that RPC. It upserts one `{date, weightKg, bodyFatPct, leanKg, source}` (source defaults to `muse`), replaces any scan with the same date, sorts by date, and leaves every other key alone. `fatKg` is not stored; the page derives it. The Wellness Project has no API Supabase can call (only an AI-assistant MCP connector). Recovery is weekly from Garmin's emails (above); daily points and HRV from the Wellness Project are still by hand.
- **Labs:** `health.labs.markers` is written by `set_personalhub_labs` (service_role only). It replaces the whole markers array with `{name, unit, results: [{date, value}]}` rows, keeps `health.labs.recheck` unless `p_recheck_note` or `p_recheck_date` is passed, and leaves every other key alone. The Labs card has no built-in marker list: it shows every marker with a non-empty `name` and at least one valid result, in array order.

The manual route below still works if the function is down. Read the sheets only (Drive connector `sheets_read_range`, `sheets_get_spreadsheet`); never write to them.

Sources and rules (find things by label or date, not by a fixed cell, because rows and columns shift):

| Key | Sheet and tab | What to read |
|---|---|---|
| `money.savings` | TeoLoh Financial Planning, `Balances` | The WEI LIANG block (rows Savings, Investments, CPF OA, CPF SA, CPF MA, Total, about A5:B10). Use the month column with the latest date in the "Updated On" header row that has values (read with raw numbers). Record that header date as `asOf`. Never read the ZHEN LING or JOINT ACCOUNT rows. |
| `money.bucketList` | LWL Income & Expenses & Savings, latest monthly tab + `Saving Goals` tab | Fund: the "Bucket List" label under "Annual Funds"; monthly amount: the "Bucket List" label under "Savings Breakdown". The latest tab is the newest month by title (titles are not consistent); the month comes from cell A1. Breakdown: label/amount/note rows under the "Bucket List Fund" heading on Saving Goals, label-driven (never fixed rows), amount-less rows are subheadings, first blank label ends the block; if that block cannot be read the earlier breakdown is kept and the fund amounts still update. Keep any existing keys of the stored object (such as an old `items` list); never delete them. |
| `money.investments` | LWL Portfolio Tracking Spreadsheet, `Summary` | The holdings table (header row 1: Ticker, QTY, Current Price, Currency, SGD Equivalent, Portfolio %, SGD Cost Basis and the gain columns) down to the first blank ticker, plus the Total Value, Total Cost, Gain/Loss, Gain/Loss % and XIRR cells found by label. Leave out the Equity Summary advisory lines. Prices are live quotes, so `asOf` is the sync day. |
| `money.miles` | TeoLoh Financial Planning, `Miles` | Rows of the LWL block only (A1:E9: Points, Miles, Expiry date, Expiring Points/Miles; stop at the Total row). The TZL block below is not his. Dates come back as serial numbers; store ISO dates, and keep text such as `NIL` or `NA` as text. |

Steps:

1. Back up the `personalhub` row to a file first.
2. Build the four snapshot objects with a `syncedAt` each. A blank cell is `null`, never zero. Anything you cannot find stays out and the card says "Not available".
3. Run the `money` snippet in `shared/personal-hub.sql`. It merges only the `money` key and bumps `updated_at`; every other key is untouched. Re-read the row first.
4. Compare the other top-level keys before and after (they must be identical), then reload the page.


## Deploy steps (only after the PR is merged and Wei Liang says go)

1. **Page.** Merging to `main` publishes it via `.github/workflows/deploy-pages.yml`. Open the live URL signed in. The row already exists, so nothing is re-seeded.
2. **Live calendar (optional; the page uses the stored snapshot until then).**
   1. Google Calendar → Settings → the main calendar `weiliang93@gmail.com` → Integrate calendar → copy **Secret address in iCal format**. Treat it like a password; never paste it into git or a chat.
   2. `supabase functions deploy personal-calendar --project-ref fozipnpmmjmmlthkdplf` (keep `verify_jwt` on). Deploy it with the sibling `family-calendar` folder so `parse.ts` resolves.
   3. Dashboard → Edge Functions → Secrets → add `PERSONAL_CAL_ICS_URL`. `WILLOW_USER_ID` is already set.
   4. Reload the hub. The Week tab note changes to "Live from your Google Calendar".
   No cron is needed: it runs only when the page opens (a handful of invocations a day against the 500K/month budget).
3. **Today's tasks (Google Tasks; the card says "isn't connected yet" until the credentials exist).** Google Tasks has no service-account or secret-address route, so it uses one OAuth consent for Wei Liang's own account, from its own OAuth client (`personalhub-tasks`, a Desktop client in project `willow-budget-sync`, scope `https://www.googleapis.com/auth/tasks`; not the Gmail client). Nothing here goes in git or a chat.
   1. The refresh token, client id and client secret live in Supabase only, under the names `GTASKS_REFRESH_TOKEN`, `GTASKS_CLIENT_ID`, `GTASKS_CLIENT_SECRET`: as Edge Function secrets if set (Dashboard → Edge Functions → Secrets), otherwise in Supabase Vault, which the function reads through `public.personalhub_tasks_creds()` (service_role only; `../shared/personalhub-tasks-vault.sql`, no values in it). To rotate, update the Vault rows (`vault.update_secret`) or set the Edge Function secrets, which win.
   2. `supabase functions deploy personalhub-tasks --project-ref fozipnpmmjmmlthkdplf` (keep `verify_jwt` on). Reload the hub.
   The function runs only when the Week tab opens, Refresh is pressed, or a task is ticked or added, and is owner-only (signed-in user id must equal `WILLOW_USER_ID`). It lists tasks due today or overdue (overdue are flagged), and a tick or untick only works on a task that is currently due today or overdue. Only the task's status is changed. Tasks with no due date are not shown. Titles are never logged.
   **What "today" means here.** The app sends the date on the device's clock (`today`, YYYY-MM-DD) with every call, so in Japan the card follows Japan's date. The function accepts it only if it is a real date within 2 days of the server's UTC date, else it falls back to the Singapore date (never UTC). Google stores a due date as midnight UTC of that date, so tasks are matched on the date part only. The function reads all open tasks and filters them itself: Google's `dueMax` filter was dropping tasks due on the cut-off day, which made 1 Dec tasks vanish on 1 Dec. The card also reloads when the page comes back to the Week tab on a new day. The rest of the hub (Week range, "Today" label, Health dates) uses the Singapore calendar day by design (`logic.js`).
   **Add task.** Under the list, a title box, a due date (defaults to today; clear it and the function uses today) and **Add**. The function creates the task in the default Google Tasks list (`@default`) and the card reloads the list, so a task due today or earlier appears straight away; one dated later says "Task added for <date>" and shows when it is due. The title must be 1 to 200 characters (longer is refused, not cut), the date a real YYYY-MM-DD. Adds are throttled in the function (1.5 s apart, 20 per 10 minutes per instance) and the button is locked while one is in flight. If the title is refused or the call fails, the text stays in the box.
4. **New scale scans.** Add in the app (Health → +), or call `set_personalhub_scan` (service_role; see `shared/personalhub-scan-sync.sql`). The monthly health-dashboard run should use that RPC rather than a raw `jsonb_set`: it replaces the scan for that date (or appends), keeps every other scan and every other key, and bumps `updated_at`. The `jsonb_set` snippet in `shared/personal-hub.sql` remains a manual fallback (re-read first, change only that key, bump `updated_at`).
5. **Labs.** Call `set_personalhub_labs` (service_role; see `shared/personalhub-labs-sync.sql`) with the full `markers` array. It replaces only `health.labs.markers`, keeps `recheck` unless you pass `p_recheck_note` / `p_recheck_date`, and bumps `updated_at`.

## Troubleshooting

- **Edits are paused.** The row could not be read; reload. Nothing is written over a row the page could not see.
- **Live calendar not connected yet.** Step 2 is not done; the snapshot is shown with its date.
- **Couldn't reach the calendar.** Check the function logs first. The client must unwrap `invokeFunction`'s `{ ok, data }` before reading `connected` and `events`. A 200 from the function with a missed unwrap looks like a failed fetch.
