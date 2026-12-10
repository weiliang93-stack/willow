# Loh Family Hub — handover

This note is for Muse (or any later assistant) editing the family hub.
The app is a normal phone page in this repo. It is not a mockup.

## What it is

Wei Liang and Zhen Ling's shared home screen: the week ahead, a simple
calendar, trips, money, the kids (Anya and Anna), and baby #2 plus household
document links. Bottom tabs (9 Dec 2026): Home, Calendar, Trips, Money,
Kids, Docs — Loh asked for a separate Trips tab; trip sections no longer
sit under each child.

After this branch is merged to `main`, the live page is:

https://weiliang93-stack.github.io/willow/family-hub/

Sign in with the family Supabase account. Zhen Ling does not have
her own login yet; the code is ready for it and the live steps are
at the end of this note. An account that cannot see the shared row
gets "Not added yet", never a blank seeded hub.

## Files

- `index.html` — page shell, sign-in slot, bottom tabs. CSS and JS use
  `?v=YYYYMMDD`. Bump that query on every change to `style.css` or any
  script, or a phone will keep the old file.
- `style.css` — layout. Warm linen page, Fraunces for titles, Outfit for
  the rest.
- `script.js` — screen rendering, sign-in boot, and saves.
- `logic.js` — dates, the week agenda, and the money maths. No network.
- `seed.js` — the starting hub document. Same object as the SQL below.
- `logic.test.cjs` — checks the dates, the money rules, and the kids
  migration. Run from the repo root: `node --test family-hub/logic.test.cjs`
- `supabase/functions/familyhub-tasks/` — on-demand Google Tasks read/write
  for the Home Family tasks + Shopping segments (see below).
  `transform.ts` is the pure half;
  `node --experimental-strip-types --test supabase/functions/familyhub-tasks/transform.test.ts`
- `supabase/functions/family-calendar/` — on-demand Family calendar
  read. `parse.ts` turns the iCal feed into events;
  `node --experimental-strip-types --test supabase/functions/family-calendar/parse.test.ts`
- `supabase/functions/sync-fixed-costs/` — hourly one-way read of the
  TeoLoh sheet into `familyhub.state.fixedCosts`, `.moneyPlanned`
  (category plan), `.insurance` and `.netWorth` (incl. earmarked joint
  funds + month movement). Same run, four keys, server-side only
  (pg_cron → edge function, no Muse tokens). `node --experimental-strip-types --test supabase/functions/sync-fixed-costs/parse.test.ts supabase/functions/sync-fixed-costs/insurance.test.ts supabase/functions/sync-fixed-costs/networth.test.ts`
- `shared/sync-fixed-costs.sql` — one-time `jsonb_set` helpers for those
  four keys. No cron and no secrets.
- `shared/familyhub-members.sql` — Zhen Ling login allow-list,
  documentation only until run by hand (see Adding Zhen Ling).

Shared code, unchanged by this app: `shared/supabase-config.js` and
`shared/supabase-sync.js`. The public anon key in the config file is
meant to be public. Row Level Security is what keeps each person's rows
private. Do not add a service-role key, an OAuth secret, or a `.env`.

## The data

One new `app_state` row, `app = 'familyhub'`. The `state` column is a
JSON document. The app does not write any other `app` value.

Shape, shortened:

```json
{
  "version": 1,
  "family": { "name": "Loh Family Hub", "members": [] },
  "trips": [{ "id": "japan-2026", "title": "Japan trip", "start": "2026-11-29", "end": "2026-12-11", "notes": "" }],
  "keyDates": [{ "id": "mcst-dec", "title": "MCST bill due", "date": "2026-12-01", "kind": "bill", "notes": "" }],
  "recurring": [{ "id": "clinic-mon-wed-2026", "title": "Clinic at Inspire Medical", "rruleNote": "Mondays and Wednesdays", "start": "2026-11-01", "end": "2027-01-31" }],
  "roster": { "syncedAt": "2026-12-07T01:00:00.000Z", "source": "Inspire Medical Doctor calendar", "from": "2026-12-07", "to": "2027-04-06", "days": [{ "date": "2026-12-13", "kind": "cover" }, { "date": "2026-12-14", "kind": "clinic" }] },
  "schedule": { "syncedAt": "2026-12-08T01:00:00.000Z", "from": "2026-12-08", "to": "2027-02-06", "days": [{ "date": "2026-12-19", "blocks": [{ "owner": "WL", "kind": "out", "title": "Badminton - Example Hall", "start": "08:00", "end": "10:00", "allDay": false }] }] },
  "lists": [{ "id": "shopping", "title": "Shopping list", "shared": true, "items": [{ "id": "s1", "text": "Birthday candles and cake", "done": false }] }],
  "anya": {
    "born": "2025-11-27",
    "sleep": { "napsPerDay": 2, "napNote": "Morning and afternoon", "bedtime": "19:00", "bedtimeNote": "About 7 pm, wind-down first" },
    "milestones": [{ "id": "m1", "text": "Sits steadily on her own", "done": false }],
    "vaccines": [{ "id": "v1", "name": "MMR, 1st dose", "status": "due", "notes": "Per NCIS schedule, around 12 months" }],
    "notes": "Milestone ticks are a starter checklist, not a clinical record."
  },
  "kids": [
    { "id": "anya", "name": "Anya", "bornDate": "2025-11-27", "milestones": [], "vaccines": [], "notes": "", "prep": [] },
    { "id": "anna", "name": "Anna", "dueDate": "2027-05-10", "bornDate": null, "prep": [] }
  ],
  "baby2": { "due": "2027-05-10", "prep": [{ "id": "p1", "text": "Move crib to Bedroom 3", "done": false }] },
  "docs": [{ "id": "d-car", "title": "Car", "subtitle": "Add the Drive folder link", "url": "" }]
}
```

Dates are `YYYY-MM-DD`. "Today" is always the Asia/Singapore calendar
day, including near midnight. Do not use UTC or the phone's zone.

Do not store policy numbers, account numbers, NRICs, card numbers,
booking codes, or unit addresses in this document. The one exception is
the trip card's optional `bookingRef` fields, which Wei Liang may keep in the
live `familyhub` row only. Never commit one to this repo, the seed, or a test. The Car, Insurance,
and Home links start blank so Wei Liang can paste a Drive folder URL
in the app. Life Archive already has its folder and index-sheet URLs.

Milestones are age-banded (catalogue in logic.js, 6–36 months) from the HPB Child Health Booklet developmental checklists (Denver Developmental Screening Test, Singapore), where the number beside each milestone is the age by which 90% of Singapore children achieve it; each catalogue item sits in the first band at or after that 90% age (6mo: laughs 4.5, rolls over 5, excites at toy 5.5, regards raisin 5.5, bears weight 6; 9mo: works for toy 6.5, sits alone/passes cube/responds to sounds 7.5; 12mo: pulls to stand/finger-thumb grasp/single syllables 10, waves/bangs cubes 10.5, claps 11; 15mo: indicates wants/pincer grasp 13.5, Papa/Mama specifically/stands alone 14.5; 18mo: stoops 15.5, walks well/scribbles/imitates household 16, tower of 2 cubes 17, drinks from cup 18.5; 24mo: 3 words 21, walks up steps 21.5, uses spoon 22, tower of 4 cubes 23, removes garment 24; 30mo: imaginative play/walks down steps 24.5, kicks ball 26, combines 2 words 27, tower of 6 cubes 29, names 2 pictures 30; 36mo: jumps up 32.5, puts on clothing 34, tower of 8 cubes 35.5, names 4 pictures 37). Source edition: items and 90% ages read from the 2014 booklet PDF (storage.googleapis.com/technet-media hbr-sgp-2014.pdf); a newer Dec 2025 edition is on HealthHub (healthhub.sg/programmes/parent-hub/child-health-booklet, booklet PDF via ch-api.healthhub.sg) with shifted screening windows (15–22mo, 24–36mo, touchpoints 18mo/30mo) and the added Childhood Health Behaviours Checklist — its checklist pages are image-only in the PDF text layer, so item wording/90% ages could not be diffed; re-check against a printed Dec 2025 booklet when one is to hand. Legacy pre-HPB starter labels migrate via catalogue aliases. Screening bands in the booklet are 4–8wk, 3–5mo, 6–12mo, 15–18mo (15–22mo in Dec 2025), 2–3y (24–36mo), 4–6y; the finer catalogue bands are supported by the per-item 90% ages. Unticked items from bands already reached show on the Kids tab, the next band previews as Coming up, and ticked items move to a collapsed Achieved section with their ticked date (doneOn, Asia/Singapore; legacy ticks have no date and none is invented). Stored ticks match catalogue items by catalogueId/id/text, so starter items migrate in place. Needs-you prompts unticked items from the most recent reached band once it is over 30 days old, capped at 2 — prompt only, never auto-ticked. A prompt list, not a clinical record.

### Kids

The bottom tab is labelled Kids. A switch at the top chooses Anya or
Anna, and the last choice is remembered on the phone
(`familyhub.activeChild`).

`state.kids` is the list of children. On load, if Anya is missing from
that list, she is copied from the older `state.anya` object (`born`
becomes `bornDate`, and sleep, milestones, vaccines, and notes come
across). Those arrays stay shared with `state.anya`, so an older reader
still sees her. Nothing already stored on a child is overwritten.
Anna is added if she is missing: due 10 May 2027, `bornDate` null.
There is **one** Anna prep list, canonical on `kids[anna].prep`. The
Docs "Anna & home" checklist used to be a second list on
`baby2.prep`; on every load `mergeAnnaPrep` folds any `baby2.prep`
items not already on Anna's list (by id, then normalised text) into
hers and points `baby2.prep` at the same array, so both tabs render
and edit one list and the next save persists the merge. Do not
invent prep items for her. The Home member pills come from
`familyMembers` in `logic.js`, which adds Anna (short "An", due date
in the tooltip) when the stored `family.members` predates her.

**Her name.** The second child was first stored under a placeholder name and
the id `yuna`. Her name is Anna and her id is `anna`. A row saved before the
rename still has the old id. On every load `normalizeKids` renames that kid's
id and label to `anna`, and re-tags any key date with `child` or `person` set
to the old name. The next save writes the new ids back. A key date's own `id`
(for example `kd-yuna-og-…`) is just an id and is left alone. A kid can carry
`docLinks: [{ "label", "url" }]`; the Kids page lists them under Links.

While `bornDate` is null she shows a due-date countdown, antenatal
appointments, and that prep checklist (add, tick, edit, delete).
Past antenatal appointments drop off (`antenatalFor` with today);
Family calendar events only cover the loaded 14-day window, so a
calendar appointment further out appears once the window reaches it,
while tagged key dates have no such limit. An
appointment is hers when a key date has `child` or `person` set to
`anna` or `Anna`, or when a Family calendar event title contains her
name. Family calendar events with antenatal words in the title (antenatal,
O&G, gynae, obstetric, anomaly scan, OGTT) also count while she is unborn.
Her page also shows the week, trimester and a list of typical Singapore
checkpoints (`ANTENATAL_CHECKPOINTS` in `logic.js`, computed from the due
date; generic windows, not medical advice). Real appointment dates are
key dates tagged `child: "anna"` in the state row. Untagged dates stay
where they are. Set a birth date and she gets
the same cards as Anya: age, birthday, childcare, milestones, vaccines,
sleep, and notes. Childcare still reads `state.childcare` for Anya.
Another child uses `kid.childcare` only, so Anna does not inherit
Anya's centre.

The seed file stays on the older `anya` shape. The migration runs in
the page, so a phone that already has data does not lose it, and the
repo does not gain a second copy of her lists.

Clinic recurring items follow Wei Liang's Inspire rotation, one item
per period, each with an inclusive `start`/`end` window (`occursOn` in
`logic.js`; a present-but-invalid bound fails closed, an absent bound
is unbounded, `skipDates` still wins): Mon/Wed Nov 2026–Jan 2027,
Tue/Fri Feb–Apr 2027, Thu/Sun May–Jul 2027, Mon/Wed Aug–Oct 2027,
Tue/Fri Nov 2027–Jan 2028. Add the next period's item before Jan 2028
ends or clinic stops showing. **COVER standby is not a clinic day**
(the partner on call if the locum cannot work) and is deliberately
not shown as clinic in the hub at all — there are no COVER items.
When this rotation code first deploys, the live row's `recurring`
must be updated to these items only after the new code is live: older
code ignores `start`/`end` and would show clinic on every matching
weekday of every period at once.

### Clinic roster sync (Inspire Medical Doctor calendar)

The rotation above is the fallback. The real roster lives on the
**Inspire Medical Doctor** Google Calendar
(`inspire.medical.clinics@gmail.com`), which has its own AI agent —
**read it only, never write to it**. Event titles: `WL` = Wei
Liang's clinic day, `WL COVER` = standby to cover the locum (not a
worked clinic day), `WL OVERSEAS` = away; `CH`/`YZ` are the other
partners and `JING ZHAN …` is the locum's actual shift — ignore all
of those.

A sync job copies the WL entries into `state.roster`:

```json
{ "syncedAt": "2026-12-07T01:00:00.000Z",
  "source": "Inspire Medical Doctor calendar",
  "from": "2026-12-07", "to": "2027-04-06",
  "days": [{ "date": "2026-12-13", "kind": "cover" },
           { "date": "2026-12-14", "kind": "clinic" }] }
```

`kind` is `clinic`, `cover` or `overseas`; only WL entries, deduped,
sorted, every date inside `from`..`to`. The seed carries
`roster: null` until the first sync.

How the hub uses it (`rosterOn`/`rosterFresh`/`rosterView` in
`logic.js`): a **fresh** roster — synced within three days and the
date inside `from`..`to` — is authoritative for clinic/cover. The
rotation recurring clinic items are suppressed, a clinic day shows
"Clinic at Inspire Medical" (Lina taxi), a cover day shows the
distinct "On cover standby (Inspire)" (standby only, never clinic),
an overseas day and a day with no WL entry show neither. Absent,
stale or out-of-range roster falls back to the rotation exactly.
Mid-trip suppression still applies to clinic and cover; childcare
is unaffected. Needs-you flags "Clinic roster sync is stale" when
the roster was synced more than three days ago, and the Calendar
tab carries a roster sync badge.

Sync procedure (for the scheduled job; daily is plenty, the roster
changes rarely and freshness allows three days):

1. Read the Inspire Medical Doctor calendar for the next 120 days
   through the Google Calendar connector (`events list` with
   `calendarId` `inspire.medical.clinics@gmail.com`,
   `singleEvents: true`, ordered by start; page through
   `nextPageToken`). Read-only — no insert/patch/delete on that
   calendar, ever.
2. Keep all-day events whose title is exactly `WL`, `WL COVER` or
   `WL OVERSEAS` (trimmed, case-sensitive); map to
   clinic/cover/overseas. A multi-day all-day event covers each
   date from its start up to but not including its exclusive end.
   Ignore everything else.
3. Build the roster JSON: `from` = today (Asia/Singapore), `to` =
   today + 120 days, `syncedAt` = now (ISO), `source` as above.
4. Write it with the Supabase helper, dry-run first:
   `supabase.py familyhub-set-roster --roster-file <json> --dry-run`,
   then without `--dry-run`. Only `state.roster` changes; the write
   is conditional on `updated_at` and verified by read-back.
5. If the calendar read fails, leave the roster untouched — the
   staleness flag surfaces it within three days and the hub falls
   back to the rotation meanwhile.
6. First-sync verification (Dec 2026): clinic 14, 16, 21, 23, 28,
   30; cover 12, 13, 17; **no clinic on Sun 13 Dec** (COVER), and
   Mon 14 / Wed 16 Dec show clinic.

### Calendar schedule sync (Wei Liang's calendar, Zhen Ling's when shared)

Zhen Ling shares the hub login, so the hub syncs Wei Liang's whole
primary calendar (`weiliang93@gmail.com`) for the next 60 days into
`state.schedule` — every event, **title + time only**. Locations,
attendees and descriptions never reach the hub. Titles sync as-is
except anything that looks like a booking reference/code or a phone
number, which `stripScheduleTitle` in `logic.js` (and its mirror in
the sync helper) removes; flight numbers stay. Cancelled events and
exact duplicates are dropped by the sync. Expected volume at first
sync (inspected 8 Dec 2026): 68 events over 60 days, 29 unique
titles. The seed carries `schedule: null` until the first sync.

```json
{ "syncedAt": "2026-12-08T01:00:00.000Z",
  "from": "2026-12-08", "to": "2027-02-06",
  "days": [{ "date": "2026-12-19", "blocks": [
    { "owner": "WL", "kind": "out", "title": "Badminton - Example Hall",
      "start": "08:00", "end": "10:00", "allDay": false } ] }] }
```

Each block carries `owner` (`WL` or `ZL`) and a display `kind` tag
from `tagScheduleTitle` in `logic.js` — `telemed` (Parkway/FHG/WC TM,
telemedicine), `clinic` (Inspire Medical), `cover` (Inspire cover),
`work` (clinic meeting, mob manning/reservist, meetings/courses),
`family` (family/Zhen/Anya/Anna, play dates, O&G/antenatal), `out`
(badminton, open house, birthday party, lunch/dinner/gathering),
else `other`. Tagging never excludes: an untagged event still shows.
Times come from the event start/end in Asia/Singapore, never parsed
from the title; all-day events carry `start`/`end` null and
`allDay: true`. A multi-day event gets one block per date it covers
(all-day on the middle days).

How the hub uses it (`scheduleBlocksOn`/`scheduleFresh`/
`scheduleView`/`isOffDay` in `logic.js`): blocks appear in the Home
and Calendar agendas with an owner pill in the one calendar
palette (below) plus the time range and kind label, and they
feed the week-strip dots. Dedupe happens at display time in
`eventsOn`, so the agenda never doubles: a clinic/cover block
yields to the roster (a fresh roster owns clinic/cover; with no
fresh roster, a clinic block yields to the rotation clinic event
already listed), a block matching a Family calendar event that day
(same date, identical/contained/strongly-overlapping title,
`scheduleTitlesSimilar`) yields to the Family event, and the same
event on both owners' calendars shows once, labelled WL+ZL
"together" (similar distinctive title tokens — generic words like
lunch/meeting ignored, word order irrelevant — plus overlapping
time that date; distinct same-time events and similar titles at
different times stay separate). Away (`out`) blocks are
suppressed mid-trip; telemedicine/work blocks are not — Needs you
flags a WL telemedicine/work block inside a trip as
"Telemedicine scheduled during <trip title>" (or "Work scheduled
during …") instead of hiding it. Needs you also flags "Calendar
sync is stale" when the schedule was synced more than three days
ago, and Home/Calendar carry a calendar sync badge like the roster
one. The badge names Zhen Ling's calendar only once ZL blocks
exist; zero ZL blocks renders nothing extra.

**Off day** (`isOffDay`): the schedule is fresh (synced within
three days) and covers the date, Wei Liang has no
clinic/cover/telemedicine/other-work block, the fresh roster has no
clinic/cover (or, with no fresh roster, the rotation has no clinic
day), and the family is not on a trip. Away/social blocks do not
cancel it — off work but out shows the "Off day" badge (Home day
heading and Calendar selected day) with the out block listed.
Zhen Ling's blocks never affect it.

**Zhen Ling's calendar.** As of 8 Dec 2026 no calendar of hers is
shared to `weiliang93@gmail.com` yet (checked: only the primary,
Family, Inspire Medical Doctor, Holidays in Singapore and a CME
calendar). One step for her: in Google Calendar settings, share her
calendar with `weiliang93@gmail.com` with "See all event details".
Then record that calendar's ID in the sync job (below) — never guess
an ID — and the next daily sync picks her events up as `ZL` blocks,
same title + time only, same dedupe. Until then the sync is WL only.

Sync procedure (extend the daily roster job; silent on success):

1. Read the primary calendar (`weiliang93@gmail.com`) for the next
   60 days through the Google Calendar connector (`events list`,
   `singleEvents: true`, ordered by start; page through
   `nextPageToken`). Read-only. If Zhen Ling's calendar ID has been
   recorded in the job, read that calendar the same way.
2. Drop cancelled events. For each event keep only title, date(s),
   start/end times (Asia/Singapore `HH:MM`) and the all-day flag.
   Never copy location, attendees or description. Strip
   ref/code/phone-looking tokens from titles (the helper does this
   again), tag the kind with the `tagScheduleTitle` rules above,
   set `owner` `WL` (primary) or `ZL` (hers), and dedupe exact
   owner + title + start + end copies.
3. Build the schedule JSON: `from` = today (Asia/Singapore), `to` =
   today + 60 days, `syncedAt` = now (ISO), days sorted, blocks
   sorted all-day first then by start.
4. Write it with the Supabase helper, dry-run first:
   `supabase.py familyhub-set-schedule --schedule-file <json> --dry-run`,
   then without `--dry-run`. Only `state.schedule` changes; the
   write is conditional on `updated_at` and verified by read-back;
   output is counts only, never titles.
5. If a calendar read fails, leave the schedule untouched — the
   staleness flag surfaces it within three days.
6. First-sync verification (Dec 2026): Sat 19 Dec shows badminton
   08:00 and a 12:00 lunch as out blocks with an Off day badge;
   Sun 20 Dec shows a 12:00 lunch and the 19:30 Christmas open
   house; clinic days show one clinic entry (roster), not two.

### Month view (Calendar tab)

Zhen Ling asked for a monthly view on top of the weekly one
(9 Dec 2026). The Calendar tab now opens on a **Month / Week
toggle**, Month first; Week is the old week strip and agenda,
unchanged. Month is a Monday-first grid (blank cells before the
1st and after the last day, never neighbouring months' dates)
with prev/next month arrows; tapping the month title returns to
the current month and selects today. Today carries a sage ring,
the selected day is ink-filled like the week strip, and trip days
carry a pale green wash. Tapping a day shows that day's agenda
below the grid (the same rows as the weekly view, plus a trip row
on mid-trip days, where `eventsOn` only lists fly-out and back
days, and the Off day badge where it applies). The selected day
is shared between the two views: tap a month day, switch to Week,
and that week is shown with the day selected. Paging to another
month invents no selection — the detail area asks for a tap,
except in the current month, where it defaults to today. Trips
and Key dates sections sit below both views, as before.

Per-day markers were simplified 10 Dec 2026 (Loh: eleven legend
colours were too many to tell apart at a glance). At most four
dots, legend under the grid, full labels in each cell's
aria-label, from `monthMarkersOn` / `monthView` in `logic.js`,
derived from `eventsOn` so the grid can never disagree with the
agenda: **WL working** navy (clinic / telemed / work collapsed;
cover-only standby is a hollow navy ring, absorbed if he also
works that day), **WL off / out** light green (a real out block
always shows, even on a working day; the derived off dot only
shows when nothing else explains the day), **Zhen Ling** rose
(any of her blocks), **Together / Family** amber (deduped WL+ZL
events and Family calendar extras). Trip days keep the pale
green wash with no dot, key dates (snapshot reminders included,
insurance excluded — see below) are a small star, and childcare has **no
marker** — it is a given. **One palette everywhere** (10 Dec
2026, Loh: agenda pills must match the dots): `--cal-*` variables
in `style.css` — WL working navy, cover hollow navy, WL off/out
light green (dark text), Zhen Ling rose `#b94f60` (white text,
4.8:1), together/Family amber (dark text), trip wash, key-date
star. Month dots, legend, week-strip dots, header member pills
and agenda/day-detail pills all read it; `pillFor` in `script.js`
derives its class from `markerKindForEvent` in `logic.js`, the
same function behind the dots, so they cannot drift apart. Only
pill labels stay detailed (Clinic / Cover / WL / ZL / Family). The roster still owns clinic/cover when
fresh and schedule copies still dedupe against the roster and
the Family calendar. **No new sync and no data-shape change** —
the grid reads the existing `roster` / `schedule` / `recurring`
/ `trips` / `keyDates` state plus the Family extras already
merged at display.

Coverage is labelled honestly under the grid. Synced calendar
blocks run about 60 days and Family extras about 14, so a month
outside the schedule window says so ("Calendar blocks synced
<from> – <to> — days outside that show roster, recurring, trips
and key dates only"); with no schedule synced it says that
instead. A blank cell beyond the sync is "not synced", not
"free" — in particular the off marker never appears there,
because `isOffDay` already requires a fresh schedule covering
the date, and working/out/ZL markers only exist where blocks
were synced. Roster markers run about 120 days, after which the
rotation recurring clinic items take over exactly as in the
weekly view.

### Calendar edit requests (9 Dec 2026)

The hub never edits Google Calendar directly (no Google OAuth in a
public static page). Tapping a synced agenda event (schedule block or
Family calendar event; roster/trip/key-date rows are not tappable)
opens a "Request a change" sheet — change title/date/start/end
time, cancel, or a note — and "+ Add event" in the Calendar tab's
Calendar changes section queues a new event (title/date/start/end
time/whose calendar). End time (10 Dec 2026): the sheet prefills
the current end from the schedule block (`eventEnd`); only a
changed end is stored (`newEndTime`, validated after the effective
start). Moving only the start preserves duration — the apply step
shifts the end by the same delta; the sheet says so.
Requests save through the normal conditional-write path into
`state.editRequests`:

```json
[{ "id": "…", "createdAt": "2026-12-09T12:00:00.000Z",
   "type": "edit", "eventTitle": "Badminton", "eventDate": "2026-12-19",
   "eventStart": "08:00", "owner": "WL", "newDate": "2026-12-20",
   "newTime": "09:00", "status": "pending" }]
```

`type` is `edit|cancel|add`; `owner` is `WL|ZL|Family`; only fields
that actually change are stored (`newTitle`/`newDate`/`newTime`/
`newEndTime`/`note`; `eventStart`/`eventEnd` record the current
times for matching). Pure helpers in `logic.js`: `editRequestOwner`,
`buildEditRequest` (validates; a no-op edit is rejected, a note-only
edit is allowed), `editRequestsView`, `addEditRequest` (resolved
history trims to 30, pending never trimmed), `withdrawEditRequest`
(pending-only). The queue shows in the Calendar tab (pending count,
Withdraw on pending, applied/failed history) and on Home
while anything is pending. UI copy states the deal plainly: Willow
applies requests to Google Calendar, usually at the next morning
sync, to the owning calendar — Wei Liang's primary, the Family
calendar, or Zhen Ling's (she granted edit access 9 Dec 2026; her
primary calendar is writer, her Personal/Work/Calendar/Wei Liang/
Anya School sub-calendars are still reader, so an event living on
one of those fails with that reason in the queue).

Applying them is step 0 of the daily roster/schedule sync job
(`familyhub-roster-sync-daily`): read pending requests, apply
edits/adds/cancels via the Google Calendar connector to the owning
calendar (WL primary, Family, or Zhen Ling's — search hers for the
unique title + date match; never the Inspire Medical Doctor
calendar), mark each `applied`/`failed` (with `reason`) in state,
then run the normal sync so the hub
reflects the result. The sync reports applied requests only when
there were any.

### Server-side calendar sync (10 Dec 2026)

`supabase/functions/sync-family-calendar` does the roster +
schedule sync and the edit-request apply step server-side every
10 minutes (pg_cron `sync-family-calendar`, `*/10 * * * *`,
token-free, same pattern as `sync-fixed-costs`): apply pending
`editRequests`, then roster (Inspire, 120 days, read-only) and
schedule (Wei Liang + Zhen Ling, 60 days, title + time only,
cancelled and owner-declined dropped, exact and
ZL-duplicating-WL deduped; the Family calendar is still merged
live at display, never read into `state.schedule`). Transform
logic is `calendar.ts` beside it, unit-tested
(`calendar.test.ts`); writes go through the
`set_familyhub_roster` / `set_familyhub_schedule` /
`set_familyhub_edit_requests` RPCs (`shared/sync-family-calendar.sql`,
service_role only — apply once before first run).

Auth is the shared Google service account
(`sheet-budget-sync@willow-budget-sync.iam.gserviceaccount.com`,
same secrets as the sheet syncs) with the Calendar scope.
Calendar ids live in the `FAMILYHUB_CALENDAR_CONFIG` function
secret, not in git. Sharing needed, once: Wei Liang's primary,
the Family calendar and Zhen Ling's six calendars shared to the
service account as writer ("Make changes to events" — Zhen Ling
must share hers herself; writer access shared to Wei Liang does
not let him share onwards), Inspire shared as reader ("See all
event details"). Until every required calendar is shared, a run
aborts before writing anything (roster/schedule untouched, edit
requests stay pending) and answers 503 naming the missing
calendars; a Family-only gap holds just Family edit requests
pending. Sanity guard: zero WL blocks, zero ZL blocks or zero
clinic days leaves the last good roster/schedule in place.

The daily agent job (`familyhub-roster-sync-daily`, 06:43 SGT)
stays as fallback until the server sync is verified live with
real data; then retire or reduce it — do not run both apply
steps long-term (double-apply race on edit requests).

### Kids renewals; Trips tab and trip checklist

Renewals live on the Kids tab. Everything trip-related — upcoming and
past trip list with grouped itinerary, coverage gaps, trip editor entry,
and the trip checklist below — lives on the Trips tab (added 9 Dec 2026
at Loh's request, superseding the old no-new-tabs stance for Trips).
Home keeps the trip hero/countdown and near-term trip card, and Needs-you
trip flags stay on Home; tapping either goes to the Trips tab. Calendar
links to the Trips tab instead of duplicating the trip list. Nothing
here is seeded with real data.

- **Renewals** (next 13 months, per child): the child's active policies from
  `state.insurance` that have a `nextDue`, plus key dates of kind renewal,
  document, bill, subscription, task, professional or car that are tagged to
  the child (`child` or `person`) or name them in the title. Antenatal and
  other `family` dates are not renewals and stay in their own list.
- **Trip checklist** (on the Trips tab, not under either child):
  one card for each hub trip that
  starts after today and within 240 days. It shows dates, nights, days to go,
  and the stay name, "Hotel to be confirmed" while the trip has no
  stays, or the stay name plus "gap <dates>" when stays cover only
  part of the trip (`tripCoverage` in `logic.js`).
  Items start from `defaultTripItems()` in `logic.js` (flights and seats,
  passports, insurance, car seat, packing list, airline rules for the
  pregnancy, what the hotel supplies). The default list says nothing about
  sleeping arrangements. The first tick, edit or new item copies the list into
  `state.tripPrep[tripId].items`; after that the stored list wins. Two free-text
  notes sit beside it, `state.tripPrep[tripId].packing` and `.carSeat`. Links in
  `state.docLinks` with group `Travel` show on each card (the packing sheet).
- Two checklist rows are **derived from the trip details** and never
  stored as manual ticks: flights on the trip tick "Flights and seats
  confirmed", and a hotel row is done only when stays cover every
  night (otherwise it reads "Hotel gap <dates>" or "Hotel to be
  confirmed"). Derived rows render disabled, labelled "From trip
  details"; editing the trip updates them, and a stored unticked
  flights item cannot contradict booked flights.
- Bangkok (14–19 Jan 2027) and Korea (26 Feb–4 Mar 2027) are in
  `state.trips` on the live row but are shells there: stays/flights are
  not populated yet, so Bangkok's hotel gap and Korea's hotel TBD are
  flagged by Needs you (below). Populate them in the live row only,
  never in the seed — see the population checklist under Trip card.

### Money: month-end checklist

A card on the Money tab with a Last month / This month switch. It reads the same
`expenses_automation.excludedExpenses` rows as the cards above and never writes
them. Steps: pay the card bills from your own account, then reclaim combined
plus trip for that month from the joint account in one transfer. The reclaim
amount is combined + trip rows dated in that Singapore month.

Amounts, money owed and ticks refresh from the expense log every
time the hub opens or returns to the foreground; the card shows
"Updated from expense log · HH:MM" (Singapore time) from the last
successful log read, and the Last month / This month switch rolls
automatically at month boundaries (January looks back to December).

Auto-tick is deliberately narrow, because the expense sync skips
self-transfers and bill payments to tracked cards — most months the
log holds no evidence either step happened, which is why the
Sunday upkeep Gmail-evidence procedure below exists. The **pay**
step never auto-ticks from the log. The **reclaim** step
auto-ticks (derived, disabled, "reclaimed, from the log" with the
evidence date(s), never stored) when labelled reclaim rows in
either log — note/category containing both "joint" and "reclaim",
or "household settlement", dated from the last week of the month
to 45 days after it ends — sum to the computed reclaim within
S$1, whether one transfer or several instalments. A labelled
total short of the reclaim shows the partial amount and what is
left, unticked; an over-matching total is ambiguous and also
never ticks. Combined/trip/wife_personal rows never count as
evidence, and the same row in both logs counts once. Convention:
when a reclaim transfer is logged, its note must say "joint
account reclaim". A hand tick always wins. From 3 days after
month end, last month's unticked pay and reclaim steps each sit
prominently at the top of Needs you (reclaim with its amount),
tappable through to the Money tab checklist; the current month
never flags, and hand/derived ticks never flag. Only judged when
the expense log loaded, so a derived tick is honoured. Below it,
**Money owed by Zhen Ling** auto-nets (`moneyChecklistView` in
`logic.js`, called with `expensesState.cards`). Only positive
`type === "wife_personal"` charges whose `cardId` is in the expense
app's card list — cards Loh pays — are receivables; a wife_personal
charge on Zhen Ling's own card is a budget tag, not money owed.
Negative wife_personal rows are her repayment offsets: they net FIFO
against the oldest open receivables, auto-settling fully covered rows
and leaving a partial remainder on the row they partly cover, and
offset rows are never listed. Hand ticks still win and do not consume
offsets. If the card list cannot be read, owed is not shown rather
than guessed. There is no typed-in balance and no change to the
expense schema: the expense log has no "settled" field, so ticks live
on the hub row as `state.moneyChecklist`:

```json
{ "months": { "2026-11": { "pay": true, "reclaim": false } }, "settledIds": ["<expense row id>"] }
```

If the expense log cannot be read the card says so and shows no figures.

Upkeep evidence procedure (Sunday `familyhub-upkeep-weekly` and
the month-end close run both do this; conservative, exact matches
only):

- For the most recent completed month with an unticked reclaim
  step, search Gmail bank alerts for joint-account reclaim
  transfer(s) in the month-end window whose amount(s) sum to the
  computed reclaim within S$1. On an exact match, tick
  `moneyChecklist.months[<month>].reclaim` via the guarded
  familyhub patch helper, citing the alert date/amount as
  evidence in the run report. Partial or ambiguous matches stay
  unticked and are reported, never guessed.
- Likewise for an unticked pay step: search Gmail for card bill
  payment confirmations covering that month's combined/trip cards;
  tick `pay` only on unambiguous evidence (payment confirmation
  for the relevant card(s) after month end), otherwise leave it.
- Never log a synthetic expense row to force the derived tick;
  the stored tick plus cited evidence is the record.

Post-merge data cleanup for the money/lifecycle change (live row only,
after this code deploys; not done by the PR itself):

- Tick ONUI as settled in `moneyChecklist.settledIds` (it was settled
  separately), after which Money owed reads S$0 with no manual ticking.
- Add `recur`/`endsOn` and title fixes to live key dates: iCloud+
  annual, MCST quarterly, Anya's birthday annual, Anya's Singlife
  Shield annual and Cancer Cover annual on 2 Jan, Grok retitled
  "ends (cancelled)" with `endsOn` 2026-12-13, "Baby #2 due" retitled
  "Anna due".
- Correct `car.roadTax.end` to the verified renewed end date so the
  car card false alarm and the Needs-you snapshot flag clear.

### Home: Needs you and restock chips

Overdue key dates used to vanish: the agenda starts today and upcoming
key dates filter to today onwards. Home shows a **Needs you** card
above the date strip (moved there 8 Dec 2026 at Loh's request; the
calendar/roster badges stay with the strip), only when something
needs attention (`needsAttention` in `logic.js`, at most eight,
oldest/most urgent first, deduped across sources). One list from
every source, so a
past-due date cannot hide by living in a snapshot:

- overdue effective key dates whose kind is task, bill, renewal,
  subscription, professional, car, document or home (birthday, family,
  trip and unknown kinds are events that have passed, not actions);
- past-due active insurance policies (`insurance.policies` nextDue
  before today; cancelled policies never flag, and neither do
  auto-paid ones — GIRO / MediSave / CPF in the sheet payment label
  or an explicit `paymentMethod` deduct themselves, so their
  effective nextDue rolls forward by frequency instead: yearly
  12 months, anything else monthly, shown labelled "GIRO · auto");
- past snapshot dates: MCST `home.mcst.nextDue`, car COE / road-tax /
  insurance end dates, and warranties whose `until` has passed
  (past childcare closures are events, not actions, and do not flag);
- stale daily syncs: `fixedCosts`, `insurance` or `netWorth` whose
  `syncedAt` (preferred) or `asOf` is more than two days old.
  Net-worth `asOf` is the Balances month column and lags by design,
  so a net-worth block with only `asOf` gets a 35-day threshold;
- a clinic roster or calendar schedule synced more than three days
  ago, and a WL telemedicine/work block synced inside a trip
  ("Telemedicine scheduled during <trip title>");
- hotel gaps on trips starting within 90 days: nights not covered by
  any stay (`tripCoverage` / `tripStayGaps`), grouped. A zero-stay
  trip flags as "hotel to be confirmed"; a partial stay flags as
  "hotel gap <dates>" with nights covered. A fully covered trip
  never flags.

Tapping a key-date row opens the usual editor, and a trip-gap row
opens the trip editor; insurance, snapshot and sync rows are plain
(no editor fits them).

**Key dates declutter (10 Dec 2026, Loh):** insurance policies no
longer appear in the Home Key dates list, the Calendar Key dates /
Further ahead lists, or as month-grid stars — GIRO-auto renewals are
not actionable and only add mental clutter (`upcomingKeyDates` /
`remindersAfter` no longer merge `insuranceReminders`;
`markerKindForEvent` returns null for insurance). Insurance data,
Money bills, the Docs insurance view and the day-agenda insurance row
are unchanged; Needs-you already excluded auto-paid policies.
Wei Liang's personal key dates (Instarem amaze, iCloud+, SMC
practising certificate, BCLS/AED) were removed from the live row and
the seed the same day — personal items stay out of the family hub.

Key dates have a lifecycle. A key date may carry
`recur: "monthly" | "quarterly" | "annual"` and `endsOn: "YYYY-MM-DD"`
(both editable in the key-date editor). The stored date is the first
occurrence; the effective date (`effectiveKeyDate`) rolls forward by
whole periods anchored on the stored day and clamped to short months
(31 Jan monthly → 28 Feb → 31 Mar; 29 Feb annual → 28 Feb in common
years, 29 Feb in leap years), so an annual subscription due yesterday
shows next year's date instead of nagging as overdue forever. Once
today passes `endsOn` the item expires everywhere — agenda, upcoming,
bills, Needs you. A recurring item whose final occurrence has passed
but whose `endsOn` has not keeps that final date until it expires.
Without `recur`/`endsOn`, behaviour is exactly as before.

Under the Shopping list card are restock quick-add chips for the
household top movers (`RESTOCK_ITEMS` in `logic.js`): Tissue
carton, Baby wipes (blue anti-bacterial), Diapers — Anya M, then
Kitchen towel, Bin liners, Baby laundry detergent, Dishwasher
packs and Toothpaste behind a "More restock" toggle. A tap adds
that exact text to the shopping list through the usual save path,
unless an unchecked item with the same text (trimmed,
case-insensitive) is already there, in which case a toast says so
(`hasOpenListItem`). A ticked-off item does not block re-adding.
A chip tap only adds to the list — it never orders anything.
Muse checks the shopping list in the morning briefing and the
household re-check, price-checks across stores, and confirms the
total with Wei Liang before any buy; that confirm-before-buying
rule stands. Bought items clear themselves: ticking a shopping
item stamps `doneAt` (Singapore date), and `visibleListItems`
hides done items older than seven days, plus legacy done items
with no stamp (the ones that used to linger forever). Display
only — stored items are not deleted, and a "n bought items
cleared" line says what was hidden.

The Docs tab heading is "Anna & home" and the seed key date is "Anna
due". The `baby2` object key and the `baby2-due` id stay as they are
for compatibility with rows already saved.

Docs tab document links (`state.docs`) render grouped — Identity /
Family / Kids & travel / Home & car, then Other — via `groupDocs` in
`logic.js`: an entry's `group` field wins, known legacy ids are
inferred, anything else lands in Other. Passports, NRIC, driving
licence, birth/marriage certificates and the LPA were linked
(link only, no document numbers) on 9 Dec 2026 at Loh's approval.
Caution: the hub login is shared, so anyone with the login sees
these links; the files themselves stay gated by Drive permissions —
keep sensitive scans unshared in Drive and never commit their URLs
or numbers to the repo. Docs declutter 10 Dec 2026: Life Archive +
Index removed from the hub (files stay in Drive; a second index goes
stale), and the Folder links section retired — marriage certificate
already in Docs, TeoLoh/Household Expenses already linked from Money,
ledger superseded by the Money sync, Anna support checklist dropped
at Loh's request; S4K and the travel packing list moved into Docs
Kids & travel (`d-s4k`, `d-travel-packing`; Trips packing link reads
from Docs). `state.docLinks` is cleared live and no longer rendered.


### Family tasks and Shopping (Google Tasks, 10 Dec 2026)

Home carries two Google Tasks segments, both 2-way synced by
construction — Google Tasks is the store, nothing about either list is
kept in the `familyhub` row, so a tick in the hub and a tick in the
Google Tasks app are the same tick:

- **Family tasks**, directly under Needs you (Needs you stays). Open
  tasks with a checkbox, an assignee pill (WL navy / ZL rose / Both
  amber, the `--cal-*` palette), an optional due date with overdue
  highlighted, and a delete button (with a confirm). The add form takes
  a title, an optional due date and an assignee (WL / ZL / Both,
  default Both). Completed tasks sit in a collapsed "Show completed"
  section (most recent 20) and can be unticked there.
- **Shopping**, directly above the hub's own Shopping list card. Add /
  tick / delete only — no assignee, no due date. This **augments** the
  hub shopping list, it does not replace it: the `state.lists` shopping
  list, its restock chips and the bought-items auto-clear are unchanged
  (the morning briefing and upkeep still read that list), and the
  Google Shopping list is the shared quick list that also lives in the
  Google Tasks app.

Both go through the `familyhub-tasks` Edge Function
(`supabase/functions/familyhub-tasks/`, on demand, `verify_jwt` on,
owner-only against `WILLOW_USER_ID` — the hub login is shared, so Wei
Liang and Zhen Ling both use that one account). Actions: `list` (both
lists, or one with `list: "family"|"shopping"`), `add`, `complete`,
`reopen`, `delete`. The client names a list by key only; the Google
list titles ("Family" / "Shopping") come from `TASK_LISTS` in
`transform.ts`, never from the request, so no other list can be reached
or created. A missing list is created empty, server-side, on first use
(no seed tasks). The assignee rides in the Family task title as a
`[WL] ` / `[ZL] ` / `[Both] ` prefix so it survives in Google Tasks
itself and parses back; a task added directly in Google Tasks with no
prefix reads as Both. Shopping titles are plain. Open tasks sort
overdue first, then by due date, then by creation; undated tasks sit
after the dated ones. Adds are throttled like `personalhub-tasks`
(1.5 s apart, 20 per 10 minutes); titles are 1–200 characters and are
never logged.

Credentials are the same Google Tasks OAuth ones `personalhub-tasks`
uses (Wei Liang's own account, scope `auth/tasks`, from its own Desktop
client): `GTASKS_REFRESH_TOKEN` / `GTASKS_CLIENT_ID` /
`GTASKS_CLIENT_SECRET` as Edge Function secrets if set, otherwise in
Supabase Vault via `public.personalhub_tasks_creds()` (service_role
only). Nothing new to consent and nothing in git. Until credentials
exist the function answers `connected: false` and each card says it
"isn't connected yet". The segments load when Home opens, on the
foreground refresh, and on their Refresh buttons; a failed quiet
refresh keeps the list already on screen.

Deploy: `supabase functions deploy familyhub-tasks` with
`transform.ts` beside `index.ts`, keeping `verify_jwt` on. No cron —
a handful of invocations a day against the 500K/month budget.

### Auto-refresh, trips and the trip card

Coming back to the page refreshes the data quietly: on
`visibilitychange` to visible and on window `focus`, the hub re-pulls
the `familyhub` row, Money and the Family calendar and re-renders, at
most once per 30 seconds (`shouldRefresh` in `logic.js`). It is skipped
while signed out, while the editor dialog is open, while an inline-add
input holds unsaved text, or while a save is in flight, and a failed
pull keeps the copy already on screen with no toast. The same return
also checks for new code: it fetches `index.html` with
`cache: "no-store"`, parses the deployed `script.js?v=` version
(`parseScriptVersion` / `compareVersions` in `logic.js`) and reloads
only when that version is strictly newer than `APP_VERSION` in
`script.js` and nothing is being edited, typed or saved. Offline or
unparseable means silent. **`APP_VERSION` and the `?v=` cache-bust
in `index.html` must move together on every deploy**, or phones will
either reload-loop (index newer than APP_VERSION forever) or never
pick up new code.

Place-bound recurring items are suppressed while the family is away.
Clinic: after a trip's departure day through its return day
inclusive (`awayOnTrip` in `logic.js`), so no clinic day shows
mid-trip, and departure morning still counts. Childcare drop-off is
off for the whole trip including departure day, on Singapore public
holidays (`SG_PUBLIC_HOLIDAYS` in `logic.js`, MOM 2026–2027 lists
including observed Mondays; Hari Raya dates are subject to
moon-sighting confirmation — add 2028 when MOM publishes it), and on
centre closure days (`state.childcare.closures`, or a kid's own
`childcare.closures`); the closure itself still shows as a
"Childcare closed" event. Clinic is **not** suppressed on a public
holiday — a clinic day that falls on one is still a clinic day.
Bills, key dates and Family events are unchanged. The Home week
agenda repeats weekday routines through the week (it used to hide
childcare after today). Clinic comes from the synced roster when it
is fresh (cover shows as standby, never as clinic) and from the
rotation periods described under The data otherwise; see "Clinic
roster sync" above.

The Money cards for fixed costs, insurance and net worth carry a
sync-age badge (`syncAge` in `logic.js`: "synced today / yesterday /
Nd ago", highlighted when over two days old, matching the Needs-you
staleness flag), and Home/Calendar show a "Family calendar
connected" badge when that feed is ready instead of only warning
when it is not.

The trip card carries its own padding (`.trip-card` in `style.css`);
`.card` itself is unpadded, which used to clip the trip title at the
card's rounded edge.

### Privacy

The page is public on GitHub Pages, so the files are readable by anyone. The
data is not: `app_state` rows are RLS-scoped to the signed-in user. A signed-out
visitor sees only the sign-in form. If the sign-in library fails to load the hub
stays hidden (it used to fall back to showing the seed); a device that has
signed in before may show its cached copy read-only. Signing out clears the
cached copy and reloads. Keep the seed free of Drive links and document dates.

### Trip card

A trip in `state.trips` can carry `stays`, `flights`, `cars` and a
day-by-day `itinerary`. The Home
tab then shows a "<Place> trip" card from 7 days before the first day to
the last day. Every field is optional and a blank field is not shown.
Nothing is guessed. The seed has none of these arrays, and so must the repo:
real hotels, flights and booking refs go into the live row only.

Trips are editable in the app (PR #6): Calendar has a Trips section
(add/edit trip, + Stay, + Flight, + Plan), the Kids trip-checklist cards and
the Home trip card carry the same edit/add buttons, and a Needs-you
hotel-gap row opens the trip editor. The editor covers trip
title/dates/notes, stays (hotel name, address, check-in/out dates and
times, phone, notes), flights (flight number, from/to,
departure/arrival dates, times and notes) and itinerary items
(date, optional time, title, notes, optional Maps link) — deliberately **no
booking-ref field** and no cars editor. Saves go through the usual
`commit()` pull-then-push, are validated by `validateTrip` in
`logic.js` before saving (invalid input keeps the editor open with
the first error), and preserve fields the form does not show
(`bookingRef`, `mapsUrl`, `cars`). Deleting a trip also drops its
`tripPrep` entry; deleting a stay/flight/plan item removes just that part.

For Muse's travel workflow there is a narrow helper instead of raw
`jsonb_set`: `familyhub-upsert-trip --trip-file <json> [--dry-run]`
in the custom Supabase connector. It validates the same shape
(Python mirror of `validateTrip`), replaces the trip with the same
`id` in place or appends it, changes only `state.trips` under the
guarded conditional-PATCH pattern, verifies by read-back, and prints
titles/dates/counts only — booking refs in the input are stored on
the live row and never echoed.

```json
{
  "id": "japan-2026", "title": "Japan trip", "start": "2026-11-29", "end": "2026-12-11",
  "bookingRef": "",
  "stays": [{ "id": "s1", "name": "Hotel name", "address": "Street, city", "mapsUrl": "",
    "phone": "+81 ...", "checkIn": "2026-11-29", "checkInTime": "15:00",
    "checkOut": "2026-12-01", "checkOutTime": "11:00", "bookingRef": "", "notes": "" }],
  "flights": [{ "id": "f1", "label": "XX123", "from": "SIN", "to": "KIX",
    "departDate": "2026-11-29", "departTime": "08:25", "departNote": "Singapore time, T2",
    "arriveDate": "2026-11-29", "arriveTime": "15:30", "arriveNote": "Osaka time, T1",
    "bookingRef": "", "notes": "" }],
  "cars": [{ "id": "c1", "company": "Rental firm", "label": "Car class",
    "pickupDate": "2026-12-01", "pickupTime": "10:00", "pickupPlace": "Office",
    "pickupPhone": "", "returnDate": "2026-12-09", "returnTime": "16:00",
    "returnPlace": "Office", "bookingRef": "", "notes": "" }],
  "itinerary": [{ "id": "p1", "date": "2026-11-29", "time": "15:30",
    "title": "Land, train to hotel", "notes": "", "mapsUrl": "" }]
}
```

- Dates are `YYYY-MM-DD` and times are local `HH:MM` at the place named. The
  `*Note` fields say which clock a time is on.
- Stays: the card shows who is leaving today (check-out time), tonight's
  stay (check-in or "Night n of m"), and the next stay. The Google Maps link
  is built from `name` and `address` unless `mapsUrl` is set (http or https
  only). `phone` becomes a call link when it looks like a number.
- Flights: the next three that have not departed yet. Cars: any rental whose
  return date has not passed.
- Itinerary is the canonical day-by-day trip plan from the Bangkok
  Jan 2027 trip onwards (decided 8 Dec 2026): restaurants,
  activities, trains, who is on Anya duty. Muse populates it from
  bookings and chat decisions via `familyhub-upsert-trip` (or the
  in-app + Plan editor); artifact trip packs are no longer
  maintained for new trips — the Japan Dec 2026 artifact finishes
  its life with that trip. Items are `{id, date, time, title,
  notes, mapsUrl}`; time is optional `HH:MM` local, untimed items
  sort first that day, dates must fall inside the trip (validation
  blocks outside dates with a clear error), and `mapsUrl` must be
  http/https. The Home trip card shows the next three items before
  the trip and today + tomorrow during it; the Calendar Trips
  section shows the full itinerary grouped by day, past days
  dimmed, today highlighted. An empty itinerary shows no section.
- Booking refs are tap-to-edit on the card (`data-edit="tripref"`, id
  `tripId|stay|stayId`). They save into the same trip object. That
  button and the Muse helper are the only ways refs get in; the
  stay/flight editor forms have no ref field.
- `tripCoverage(trip)` is the one source for nights covered, gap
  ranges, `hotelStatus` (`tbc` / `gap` / `booked`) and flight/stay/car
  counts — Needs you, the trip card, the Kids checklist and the
  Calendar Trips list all read it, so the copy cannot drift.
- The Korea trip (26 Feb to 4 Mar 2027) reuses this shape. Nothing in the
  code is Japan-specific.

Population checklist (live row only, after PR #6 merges — details and
any refs supplied by file at run time, never committed):

- Bangkok (`bangkok-2027`, 14–19 Jan 2027): upsert the trip with the
  Aman stay 14–16 Jan and the outbound/return flights (14 and 19
  Jan). Nights 16–19 Jan have no stay yet, so Needs you and the
  checklist must keep flagging "hotel gap 16 Jan–19 Jan" until that
  stay is booked and added the same way.
- Korea (`korea-2027`, 26 Feb–4 Mar 2027): upsert the trip with the
  outbound/return flights (26 Feb and 4 Mar) and no stays — hotel
  is still to be confirmed, so the TBC flag stays until a hotel is
  booked.
- Verify after each upsert: helper read-back verified, then in the
  hub the checklist flights row is derived-done, Bangkok shows the
  16–19 Jan gap (not "hotel to be confirmed"), Korea shows hotel
  TBC, and Japan is untouched.


### First save

The app never seeds. On a signed-in open it reads `familyhub`; if
the row is visible it uses it. If no row is visible and the phone
has no cached copy, it shows "Not added yet — ask Wei Liang to add
you" and writes nothing. That covers both a read failure and a
second family member whose account cannot see the shared row yet
(see Adding Zhen Ling below): signing up must never create a blank
hub of her own. The owner's row already exists; recreating it from
scratch is the one-off SQL insert below, not app behaviour.

You can also insert that seed yourself. Replace `USER_ID_HERE` with
Wei Liang's Supabase user id (the `WILLOW_USER_ID` secret). This insert
does nothing if the row already exists. The JSON is `seed.js`.

```sql
insert into app_state (user_id, app, state, updated_at)
select 'USER_ID_HERE', 'familyhub', $hub$
{
  "version": 1,
  "family": {
    "name": "Loh Family Hub",
    "members": [
      {
        "id": "wl",
        "name": "Wei Liang",
        "short": "WL"
      },
      {
        "id": "zl",
        "name": "Zhen Ling",
        "short": "ZL"
      },
      {
        "id": "anya",
        "name": "Anya",
        "short": "A",
        "born": "2025-11-27"
      }
    ]
  },
  "trips": [
    {
      "id": "japan-2026",
      "title": "Japan trip",
      "start": "2026-11-29",
      "end": "2026-12-11",
      "notes": "Leaves Sunday 29 Nov, back Friday 11 Dec."
    },
    {
      "id": "korea-2027",
      "title": "Korea trip",
      "start": "2027-02-26",
      "end": "2027-03-04",
      "notes": "Zhen Ling will be about 7 months along."
    }
  ],
  "keyDates": [
    {
      "id": "anya-birthday-1",
      "title": "Anya's birthday",
      "date": "2026-11-27",
      "kind": "birthday",
      "recur": "annual",
      "child": "anya"
    },
    {
      "id": "mcst-dec",
      "title": "MCST bill due",
      "date": "2026-12-01",
      "kind": "bill",
      "recur": "quarterly",
      "notes": "Approximate due date, quarterly."
    },
    {
      "id": "icloud-renew",
      "title": "iCloud+ renews",
      "date": "2026-12-07",
      "kind": "subscription",
      "recur": "annual"
    },
    {
      "id": "grok-renew",
      "title": "Grok Bot Premium ends (cancelled)",
      "date": "2026-12-13",
      "kind": "subscription",
      "endsOn": "2026-12-13"
    },
    {
      "id": "instarem-useby",
      "title": "Instarem amaze card — use by, to stay active",
      "date": "2026-12-14",
      "kind": "task"
    },
    {
      "id": "anya-cancer-renew",
      "title": "Anya's Singlife Cancer Cover Plus II renewal",
      "date": "2027-01-02",
      "kind": "renewal",
      "recur": "annual",
      "child": "anya",
      "notes": "Paid by cash, so it will not auto-deduct."
    },
    {
      "id": "anya-shield-renew",
      "title": "Anya's Singlife Shield + Health Plus renewal",
      "date": "2026-12-29",
      "kind": "renewal",
      "recur": "annual",
      "child": "anya"
    },
    {
      "id": "baby2-due",
      "title": "Anna due",
      "date": "2027-05-10",
      "kind": "family"
    },
    {
      "id": "bcls-expiry",
      "title": "BCLS+AED certification expires",
      "date": "2027-08-09",
      "kind": "professional"
    },
    {
      "id": "smc-pc-expiry",
      "title": "SMC Practising Certificate expires",
      "date": "2027-12-31",
      "kind": "professional"
    },
    {
      "id": "anya-passport",
      "title": "Anya's passport expires",
      "date": "2031-01-26",
      "kind": "document"
    },
    {
      "id": "wl-passport",
      "title": "Wei Liang's passport expires",
      "date": "2033-06-14",
      "kind": "document"
    },
    {
      "id": "coe-expiry",
      "title": "Car COE expires",
      "date": "2034-10-27",
      "kind": "car"
    }
  ],
  "recurring": [
    {
      "id": "childcare-dropoff",
      "title": "Childcare drop-off",
      "where": "Skool4Kidz",
      "rruleNote": "Weekday mornings (typical school day)"
    },
    {
      "id": "clinic-mon-wed-2026",
      "title": "Clinic at Inspire Medical",
      "where": "Inspire Medical",
      "rruleNote": "Mondays and Wednesdays",
      "notes": "Lina taxi",
      "start": "2026-11-01",
      "end": "2027-01-31"
    },
    {
      "id": "clinic-tue-fri-2027",
      "title": "Clinic at Inspire Medical",
      "where": "Inspire Medical",
      "rruleNote": "Tuesdays and Fridays",
      "notes": "Lina taxi",
      "start": "2027-02-01",
      "end": "2027-04-30"
    },
    {
      "id": "clinic-thu-sun-2027",
      "title": "Clinic at Inspire Medical",
      "where": "Inspire Medical",
      "rruleNote": "Thursdays and Sundays",
      "notes": "Lina taxi",
      "start": "2027-05-01",
      "end": "2027-07-31"
    },
    {
      "id": "clinic-mon-wed-2027b",
      "title": "Clinic at Inspire Medical",
      "where": "Inspire Medical",
      "rruleNote": "Mondays and Wednesdays",
      "notes": "Lina taxi",
      "start": "2027-08-01",
      "end": "2027-10-31"
    },
    {
      "id": "clinic-tue-fri-2027b",
      "title": "Clinic at Inspire Medical",
      "where": "Inspire Medical",
      "rruleNote": "Tuesdays and Fridays",
      "notes": "Lina taxi",
      "start": "2027-11-01",
      "end": "2028-01-31"
    },
    {
      "id": "geneco-monthly",
      "title": "Geneco electricity",
      "rruleNote": "Monthly",
      "kind": "bill"
    },
    {
      "id": "simba-monthly",
      "title": "Simba mobile",
      "rruleNote": "Monthly",
      "kind": "bill"
    }
  ],
  "lists": [
    {
      "id": "shopping",
      "title": "Shopping list",
      "shared": true,
      "items": []
    }
  ],
  "anya": {
    "born": "2025-11-27",
    "sleep": {
      "napsPerDay": 2,
      "napNote": "Morning and afternoon",
      "bedtime": "19:00",
      "bedtimeNote": "About 7 pm, wind-down first"
    },
    "milestones": [
      {
        "id": "m1",
        "text": "Sits steadily on her own",
        "done": false
      },
      {
        "id": "m2",
        "text": "Crawls and cruises furniture",
        "done": false
      },
      {
        "id": "m3",
        "text": "Pulls to stand",
        "done": false
      },
      {
        "id": "m4",
        "text": "First clear words",
        "done": false
      },
      {
        "id": "m5",
        "text": "Walking independently",
        "done": false
      }
    ],
    "vaccines": [
      {
        "id": "v1",
        "name": "MMR, 1st dose",
        "status": "due",
        "notes": "Per NCIS schedule, around 12 months"
      },
      {
        "id": "v2",
        "name": "PCV booster",
        "status": "due",
        "notes": "Per NCIS schedule, around 12 months"
      },
      {
        "id": "v3",
        "name": "Varicella",
        "status": "due",
        "notes": "Per NCIS schedule, around 12 months"
      }
    ],
    "notes": "Milestone ticks are a starter checklist to edit in the app — not a clinical record."
  },
  "baby2": {
    "due": "2027-05-10",
    "prep": [
      {
        "id": "p1",
        "text": "Move crib to Bedroom 3",
        "done": false
      },
      {
        "id": "p2",
        "text": "Anya's floor bed with guards, Bedroom 2",
        "done": false
      },
      {
        "id": "p3",
        "text": "Set up the new nursery corner",
        "done": false
      },
      {
        "id": "p4",
        "text": "Pack a hospital bag",
        "done": false
      }
    ]
  },
  "docs": [
    {
      "id": "d-archive",
      "title": "Life Archive",
      "subtitle": "Index in Drive — add the folder link",
      "url": ""
    },
    {
      "id": "d-archive-sheet",
      "title": "Life Archive Index",
      "subtitle": "Spreadsheet — add the link",
      "url": ""
    },
    {
      "id": "d-car",
      "title": "Car",
      "subtitle": "Insurance and road tax — add the Drive folder link",
      "url": ""
    },
    {
      "id": "d-insurance",
      "title": "Insurance",
      "subtitle": "Family cover — add the Drive folder link",
      "url": ""
    },
    {
      "id": "d-home",
      "title": "Home",
      "subtitle": "Loan and MCST — add the Drive folder link",
      "url": ""
    }
  ]
}
$hub$::jsonb, now()
where not exists (
  select 1 from app_state
  where user_id = 'USER_ID_HERE' and app = 'familyhub'
);
```

That JSON is the object in `seed.js`. If you change the seed, change this statement too.

## Editing

### In the app

- Shopping, milestones, and the baby prep list: tick the box. Tap the
  pencil to rename or delete. Type in the box underneath and press Add.
- Vaccinations: the icon marks done or due. The pencil edits the name
  and the note. Add is the + on the heading. Notes stay labelled as the
  NCIS schedule.
- Anya's note and the sleep tiles: tap the note, or Edit on Sleep.
- Key dates: tap the row. Add is the + on Key dates (Home, Calendar, or
  Money). Kinds include bill, renewal, subscription, birthday, home,
  family, task, professional, document, car, and trip.
- Documents: a card with a link opens it. The pencil edits the title,
  subtitle, and URL. Only `http` and `https` links are opened. An empty
  URL asks you to add one.
- Calendar has week arrows and a link to https://calendar.google.com.
  There is no Google Calendar login in this app. The week list is the
  hub's own trips, key dates, and recurring items.

Every save reads `familyhub` again, applies that one change to the
fresh copy, then writes it back conditionally: the update only
lands if the row's `updated_at` is still the one just pulled
(`pushFamilyHub` in `script.js`). If another phone — or a sync RPC
— wrote in between, the save re-pulls and re-applies the one small
edit once; a second conflict stops with a toast and shows the
fresh copy. Nothing is silently clobbered either way. Writing by
`app = 'familyhub'` update (not upsert by user) is also what lets
a second family member on the allow-list edit the shared row
instead of a private copy.

### In SQL

Prefer the app. If you use SQL:

1. `select state, updated_at from app_state where app = 'familyhub' and user_id = 'USER_ID_HERE';`
2. Change only paths inside that JSON.
3. Set `updated_at` to `now()` in the same update.
4. Do not `insert` or `update` a row whose `app` is anything other than
   `familyhub`. In particular, do not touch `expenses` or
   `expenses_automation`.

Example: mark shopping item `s1` done, without depending on array order.

```sql
update app_state
set state = jsonb_set(
      state,
      '{lists}',
      (
        select jsonb_agg(
          case
            when list->>'id' <> 'shopping' then list
            else jsonb_set(
              list,
              '{items}',
              (
                select jsonb_agg(
                  case
                    when item->>'id' <> 's1' then item
                    else jsonb_set(item, '{done}', 'true'::jsonb, false)
                  end
                )
                from jsonb_array_elements(list->'items') item
              ),
              false
            )
          end
        )
        from jsonb_array_elements(state->'lists') list
      ),
      false
    ),
    updated_at = now()
where app = 'familyhub'
  and user_id = 'USER_ID_HERE';
```

If the phone has the hub open, its next edit pulls this version first
and then applies the tap. Close the page first if you need the SQL to
be the last write with no further taps.

`jsonb_set` on a guessed index such as `{lists,0,items,0,done}` is easy
to aim at the wrong item. Look up the id, as above.

## How Money gets its numbers

Money never writes. It only reads.

The variable-spend card is labelled **Variable household spend**. It is
the combined household month, the same numbers as expense-tracker's
Combined tab plus the household budget figure `sheet-budget-sync`
stores. Open the Household Expenses sheet from the card:
https://docs.google.com/spreadsheets/d/13JBXgENPoin92lAHq7BAHTcvV2YMqEY9a-_wtywoLY0/edit
Its Summary tab shows Household Budget (Monthly) and Spent This Month.
The hub still computes those live rather than typing them in:

- Spent: sum of `expenses_automation.excludedExpenses` whose `type` is
  `"combined"` and whose `date` falls in the current Singapore calendar
  month (`YYYY-MM`). That is the Combined tab's "this month" total
  (`renderCombinedExpenseList`). Personal `expenses`, `type: "fixed"`,
  `type: "wife_personal"`, and `type: "trip"` are not in this sum.
  `expenses.monthlyBudget` is not shown.
- Budget: `expenses_automation.combinedMonthlyBudget`. That field is
  filled from Household Expenses sheet Summary!B1. If it is null or
  missing, the card says no combined budget is set and still shows the
  spent figure. It does not copy the personal budget across and it does
  not estimate one.
- Category bars: those same combined rows, grouped by `category`. Width
  is relative to the largest category. There are no per-category
  budgets, so the card does not invent them.
- If the automation row cannot be read, the card says so. It does not
  show S$0 as if that were a real month.

Trip spend is its own card, still outside the household total:

- Rows with `type === "trip"` on `excludedExpenses`.
- Any row on `expenses` that has `type === "trip"` or a `trip` label
  (in case one was logged on the personal list). A line says so. Those
  dollars are not part of the household budget above.
- The current trip is the hub trip that has not ended and starts within
  45 days (Japan, while that trip is close).
- `expenses_automation.tripRules` has `{ from, to, label }`. The rule
  whose dates overlap the hub trip supplies the label (for Japan,
  `Japan Dec 2026`). Every trip row with that `trip` label is included,
  including deposits paid before departure. Trip-type rows whose `date`
  falls inside the hub trip are included too.
- The card states which window it used. Other trip labels (Korea,
  Shanghai, and so on) are listed underneath and are not added into the
  Japan total.
- If there are no trip-type rows at all, the card says
  "No trip-type entries found in expenses_automation." If the label
  window is empty, it says no trip-type entries were found for that
  window. It does not estimate a trip budget or a "set aside" amount.
  There is no such field.

Bills and renewals are effective hub key dates of kind `bill`,
`renewal`, or `subscription` in the next 70 days, plus insurance
renewals in the same window and the MCST snapshot `nextDue`, deduped
against key-date bills describing the same thing (same brand or same
core title within a week), plus monthly recurring items of kind
`bill` (Geneco, Simba) when a dated row does not already cover that
name. A monthly recurring item may carry `dayOfMonth` (1–31, clamped
to short months) and then occurs on that day in the agenda and shows
its next due date here; Geneco and Simba have no known due day, so
none is invented for them and they stay dateless. An amount is shown only when a charge in `expenses` or
`excludedExpenses` has that brand in its note or category: mcst, geneco,
simba, grok, icloud, empress, singlife, instarem, amaze. The amount is
the latest matching charge, with the date it was charged. Rows with
`type === "trip"` are ignored for this match, so a trip-tagged Singlife
charge is not shown as Anya's renewal premium. If nothing matches, the
row has a name and a date and no amount.

The footer says "Figures synced from the household expense log" and
links to https://weiliang93-stack.github.io/willow/money/ to edit the
variable spend. Do not put a person's or a bot's name on that line.

### Fixed monthly costs

These are not computed. They live on the `familyhub` row as
`state.fixedCosts`, copied from TeoLoh Financial Planning, tab
Saving/Spending, table Fixed Monthly Expense. The card links to
https://docs.google.com/spreadsheets/d/1JboHp21d8kCjBpLLxrCV0Q1Ok5hgbrSLYlxK3yb4tkY/edit

```json
{
  "source": "TeoLoh Financial Planning",
  "asOf": "2026-01-15",
  "items": [
    { "name": "Example rent", "amount": 1, "note": "fake" },
    { "name": "Example levy", "amount": 2 }
  ],
  "total": 3,
  "monthlyContribution": 4,
  "householdFixedCosts": 5,
  "variableAllocations": { "Example groceries": 6 }
}
```

`variableAllocations` may be a number or an object of name to amount.
If `fixedCosts` is missing, the card says "Fixed costs not loaded yet"
and still shows the sheet link. The seed does not include this object.
Do not commit real amounts.

The sheet is the master. The card is read-only. It shows
"Synced from sheet" plus the `asOf` date (Asia/Singapore). There is no
pencil and no "Add an item". A save from an old copy of the page cannot
rewrite the list: the editor ignores `fixedItem`, and the page no longer
recomputes `total` as the sum of the rows. `total` stays the Total cell
from the sheet, even when that cell is a cent off the item sum.

`sync-fixed-costs` reads tab Saving/Spending
(`valueRenderOption=UNFORMATTED_VALUE`), finds the Fixed Monthly Expense
header wherever it sits in the grid, and copies the name and amount rows
until Total. It then reads Monthly contribution, Household fixed costs,
and Variable allocations. Buffer is skipped. If any of those three
summaries or Total is missing, the run fails and writes nothing. It
updates only `state.fixedCosts` on `app = 'familyhub'` for
`WILLOW_USER_ID`, via `set_familyhub_fixed_costs` in
`shared/sync-fixed-costs.sql` (`jsonb_set` on `{fixedCosts}`, and it
bumps `updated_at`). The same run then updates `state.insurance` through
`set_familyhub_insurance`. It does not write to Google and it does not
touch any other table or any other key. If one of the two parses fails,
the other is still written, and the call returns an error.

Apply that SQL once in the SQL editor before the first run. Then schedule
the function the same way as the other sheet jobs: `POST` to
`/functions/v1/sync-fixed-costs` with the existing webhook header, cron
`0 * * * *` UTC (hourly). Add that cron in the dashboard or the SQL
editor. Do not commit the statement or the secret. Deploy with
`verify_jwt` off, same as the other sheet crons. This note does not
deploy it.

Hourly, server-side only (Loh, 8 Dec 2026): the schedule is pg_cron
`net.http_post` to the edge function — deterministic data movement, no
Muse agent, no tokens. A sheet edit shows in the hub within the hour;
there is deliberately no Apps Script webhook. To move the existing
daily job (`0 21 * * *` UTC) to hourly, alter it in place in the SQL
editor — find its id with `select jobid, jobname, schedule from cron.job;`
then `select cron.alter_job(<jobid>, schedule := '0 * * * *');` — do not
add a second job, and do not change the command/headers. The function
is idempotent, so frequency changes need no code change.

Replace the whole object (fake numbers only):

```sql
update app_state
set state = jsonb_set(
      state,
      '{fixedCosts}',
      '{
        "source": "TeoLoh Financial Planning",
        "asOf": "2026-01-15",
        "items": [
          {"name": "Example rent", "amount": 1, "note": "fake"},
          {"name": "Example levy", "amount": 2}
        ],
        "total": 3,
        "monthlyContribution": 4,
        "householdFixedCosts": 5,
        "variableAllocations": {"Example groceries": 6}
      }'::jsonb,
      true
    ),
    updated_at = now()
where app = 'familyhub'
  and user_id = 'USER_ID_HERE';
```

Read the row first. Change the path and the numbers to the real snapshot
only in the database, not in git.

### Insurance

Also on the Money tab. The sheet is the master. The same daily
`sync-fixed-costs` run reads the Insurance tab and writes
`state.insurance` through `set_familyhub_insurance`. The card is
read-only. It shows "Synced from sheet" plus the `asOf` date. There is
no pencil and no "Add a cover". "Show cancelled" stays. Renewals in the
next 60 days still feed Home and Calendar. No policy numbers, in the
app or in this file.

The live tab is one block per person (Wei Liang, Zhen Ling, Anya).
Under each name the header is Type, Cover, Monthly, Yearly, Bought
date, Policy No, Remarks, Verified. Then LIFE, HEALTH, and EXTRAS
bands. The parser finds those columns by their labels. Policy No is
dropped, including a policy token written in brackets in the name.
Remarks are not stored. They are read only for an explicit next-due
date, the word cancelled, a payment label (MediSave, CPF, GIRO, AMEX,
Cash, Card), and, when both Monthly and Yearly are filled, which of
those two cells is the one being paid. A date marked with a tilde stays
null. A blank next due stays null. The run does not multiply a monthly
figure to make a yearly one. If the remarks name monthly or yearly, that
cell is stored alone. If both amounts are filled and the remarks do not
name a frequency, `frequency` is `both` and `premium` is
`{ monthly, yearly }` with both cells unchanged. The card shows both
figures. Nothing in the app adds those two figures into a total.

```json
{
  "asOf": "2026-01-01",
  "policies": [
    {
      "person": "Wei Liang",
      "category": "Life",
      "name": "Example life",
      "cover": "Sample sum",
      "premium": 2,
      "frequency": "monthly",
      "payment": "Card",
      "nextDue": "2026-11-30",
      "status": "active"
    }
  ]
}
```

`person` is Wei Liang, Zhen Ling, Anya, or Anna. `category` is Life, Health,
or Extras. `frequency` is monthly or yearly. `status` is active or
cancelled. `nextDue` is `YYYY-MM-DD` or null. `cover` is the Cover cell,
not a policy number. `premium` is the Monthly or Yearly cell that the
sheet says is being paid.

The card groups active policies by person and hides cancelled ones
until "Show cancelled". "Renewals in next 60 days" lists active
policies with a `nextDue` in that window, soonest first. If `insurance`
is missing, the card says "Insurance not loaded yet".

Re-apply `shared/sync-fixed-costs.sql` once so `set_familyhub_insurance`
exists, then redeploy `sync-fixed-costs` with `verify_jwt` off. The cron
already pointed at that function does not need a second schedule. The
SQL file has no secret.

### Condo, car, childcare, net worth, annual dates, folder links

These also live only on the `familyhub` row. The seed does not include them. If a block is missing, the card says it is not loaded yet. Do not commit real amounts, unit numbers, plate numbers, or policy numbers. The examples below are fake.

Condo data, `state.home` (the Condo (MCST) + Warranties card was removed
from Home on 10 Dec 2026 at Loh's request, render only — the data stays,
and Needs-you / key dates still read MCST `nextDue` and warranty `until`
dates from it. It was not moved to Docs: Docs is document links only
since the same day's declutter, so a reference card does not fit there.
`homeCondoView` in `logic.js` is kept and tested if the card ever returns):

```json
{
  "mcst": {
    "agent": "Example agent",
    "mcstNo": "0000",
    "quarterlyTotal": 9,
    "breakdown": { "management": 4, "sinking": 4, "gst": 1 },
    "currentPeriod": { "start": "2026-11-01", "end": "2027-01-31" },
    "nextDue": "2026-12-03",
    "folderUrl": "https://drive.google.com/drive/folders/example-home"
  },
  "warranties": [
    { "item": "Example fridge", "until": null, "note": "Show this note" }
  ],
  "facts": [{ "label": "Example floor", "value": "Sample" }]
}
```

`nextDue` is added to key dates. Warranties with `until` in the past are hidden. `until: null` shows the note.

Car card on Docs. There are no plate, chassis, or policy-number fields. If `roadTax.end` or `insurance.end` is before today, the card shows "Renewal not on file — check". `coeExpiry`, `roadTax.end`, and `insurance.end` join key dates when they are still ahead.

```json
{
  "model": "Example hatch",
  "registered": "2020-01-01",
  "owner": "Example owner",
  "coeExpiry": "2027-02-01",
  "loan": { "lender": "Example bank", "monthly": 7, "method": "GIRO" },
  "roadTax": { "amount": 8, "start": "2025-10-01", "end": "2026-10-01" },
  "insurance": { "insurer": "Example insurer", "premium": 5, "start": "2026-03-01", "end": "2027-03-01", "ncd": "10%" },
  "folderUrl": "https://drive.google.com/drive/folders/example-car"
}
```

Anya's childcare, `state.childcare`. Upcoming closures join key dates.

```json
{
  "centre": "Example centre",
  "className": "Sample class",
  "monthlyFee": 3,
  "closures": [{ "date": "2026-12-04", "reason": "Example holiday" }],
  "folderUrl": "https://drive.google.com/drive/folders/example-care"
}
```

Household net worth on Money, `state.netWorth`. The link text is "Open Balances sheet".
Synced hourly by `sync-fixed-costs` (same job as fixed costs, plan and insurance)
from TeoLoh Financial Planning > Balances: the latest month column where all three
blocks are filled and Overall Total matches their sum. `byPerson` is Wei Liang,
Zhen Ling and Joint (each block's Total, CPF included). If no column passes, the
previous figures stay. Written only through `set_familyhub_net_worth`
(`shared/sync-fixed-costs.sql`); logs carry the date, never amounts.

Under the total, the card shows month movement and earmarked joint
funds (Household Ledger folded into the hub, 8 Dec 2026; the ledger
Space is retired once this is verified live):

```json
{
  "earmarked": {
    "childInvestment": 2, "pregnancyFund": 1, "stupidFund": 1,
    "travel": 8, "miscFund": 8, "jointTotal": 20
  },
  "movement": { "amount": -3, "vsMonth": "2026-11-01" }
}
```

Earmarked rows are read label-driven from the JOINT ACCOUNT block of
the same Balances column (Child Investment / Pregnancy / Stupid /
Travel / Misc; `jointTotal` is the block Total). `movement` is Overall
Total minus the previous complete month column. The Bucket List fund
is Wei Liang's personal money: it lives in the Personal Hub only and
must never appear in the Family Hub — the sync does not read it and
the view does not render it even if a stale `bucketList` is still on
the row. Any missing figure drops its row; no `earmarked` hides the
section.

Category planned vs actual sits on the Money category bars.
`state.moneyPlanned` is synced hourly from Saving/Spending variable
items, label-driven: `food` = Grocery + Empress Porridge, `transport`
= Petrol + Clinic Taxi + Car cashcard, `bills` = Electricity/Water,
`housekeeping` = HouseKeeping, `buffer` = Buffer row. Shape:
`{ "source", "asOf", "syncedAt", "food", "transport", "bills",
"housekeeping", "buffer" }`, written only through
`set_familyhub_money_planned`. Actuals are the combined category
totals; categories with no plan (Shopping, Health, anything else) are
labelled unplanned and measured together against `buffer`. Fixed
items stay out of both sides. No `moneyPlanned` = bars stay
actual-only.

```json
{
  "asOf": "2026-01-15",
  "total": 10,
  "byPerson": [{ "name": "Example person", "amount": 10 }],
  "sourceUrl": "https://docs.google.com/spreadsheets/d/example"
}
```

Annual dates, `state.annualDates`: `{ "label", "month", "day", "sinceYear" }`. The hub shows the next occurrence on or after today, and not before `sinceYear`.

```json
[{ "label": "Example anniversary", "month": 1, "day": 2, "sinceYear": 2020 }]
```

Docs folder list, `state.docLinks`: `{ "group", "label", "url" }`. Links only. No previews.

```json
[{ "group": "Home", "label": "Example folder", "url": "https://drive.google.com/drive/folders/example" }]
```

One fake write for the condo block. Repeat the same shape for the other keys (`car`, `childcare`, `netWorth`, `annualDates`, `docLinks`), and read the row first.

```sql
update app_state
set state = jsonb_set(
      state,
      '{home}',
      '{
        "mcst": {
          "agent": "Example agent",
          "mcstNo": "0000",
          "quarterlyTotal": 9,
          "breakdown": {"management": 4, "sinking": 4, "gst": 1},
          "currentPeriod": {"start": "2026-11-01", "end": "2027-01-31"},
          "nextDue": "2026-12-03",
          "folderUrl": "https://drive.google.com/drive/folders/example-home"
        },
        "warranties": [{"item": "Example fridge", "until": null, "note": "Show this note"}],
        "facts": [{"label": "Example floor", "value": "Sample"}]
      }'::jsonb,
      true
    ),
    updated_at = now()
where app = 'familyhub'
  and user_id = 'USER_ID_HERE';
```

## What not to touch

- Do not write `expenses`, `expenses_automation`, or any other app's row
  from this app or from a "helpful" SQL update.
- Do not commit a cron statement or a webhook secret. `family-calendar`
  runs only when the app asks, and its iCal secret stays in Supabase.
  `sync-fixed-costs` is the scheduled reader for the fixed-cost card and
  the insurance card. Its cron is created by hand, not in git. Do not add a Google
  Calendar OAuth client.
- Do not change Auth or Row Level Security in order to add Zhen Ling
  inside this piece of work. That is a later, separate change.
- The Personal Hub (`personal-hub/`) reads `car` and `insurance.policies`
  (`name`, `person`, `status`, `nextDue`, `category`, `frequency`) and the
  Car, Insurance and Life Archive entries in `docs` from this row,
  read-only. Keep those key names if you reshape the row.
- `teleconsult-check-roster` reads the clinic roster. It is not the
  Family calendar. Leave it alone.

## Family calendar

Home and Calendar show hub items (childcare, clinic, trips, key dates)
and, when connected, events from the Google calendar named Family.

The browser never sees the calendar address. It calls the Edge Function
`family-calendar` with the signed-in session. The function reads the
secret `FAMILY_CAL_ICS_URL`, fetches that iCal feed, and returns the
next 14 days in Asia/Singapore. Hub items stay. Family events are extra
rows tagged Family.

Until the secret is set, the page says "Family calendar not connected
yet." The "Open Google Calendar" link stays.

### What to do by hand

1. On the phone or computer, open Google Calendar → Settings → the
   calendar named **Family** (not the main account calendar, and not
   the clinic calendar).
2. Under **Integrate calendar**, copy **Secret address in iCal format**.
   It looks like `https://calendar.google.com/calendar/ical/.../basic.ics`.
   Treat it like a password. Anyone with it can read that calendar.
   Do not paste it into git, this file, or a chat.
3. The function is already deployed with `verify_jwt` on. If you ever
   need to deploy it again:

   ```bash
   supabase functions deploy family-calendar --project-ref fozipnpmmjmmlthkdplf
   ```

   Leave `verify_jwt` on. The function also checks the caller is
   `WILLOW_USER_ID`, which is already set for the other functions.
4. In the Supabase dashboard, Edge Functions → Secrets, add
   `FAMILY_CAL_ICS_URL` with that secret address. There is no MCP or
   repo path for secrets. Do not put it in `.env` in this repo.
5. Open the hub, signed in, and pull to refresh. Family events for the
   next 14 days should appear on Home and Calendar. Moving further than
   that in the calendar asks for the next 14 days.

The feed URL must be `https://calendar.google.com/...`. The function
refuses anything else and does not echo the address back.

## Deploy

GitHub Pages publishes on push to `main` (`.github/workflows/deploy-pages.yml`).
Merge the pull request. Do not commit straight to `main`.

After the workflow is green, open the live URL on the phone while signed
in. If the phone shows an old page, the `?v=` on the stylesheet and
scripts in `index.html` was not bumped. Bump it (and `APP_VERSION` in
`script.js`, to the same value) and merge again. With both bumped, an
open phone picks the new code up by itself on its next return to the
page.

## Troubleshooting

- **Sign-in card.** Expected until signed in. Use the family
  account. Signing up creates a different empty user; don't — the
  gate copy says so, and a new account that signs in anyway gets
  "Not added yet", never a seeded blank hub.
- **"Not added yet".** Signed in, but no `familyhub` row is visible
  to this account and the phone has no cached copy. Either the read
  failed (reload on a working connection) or this is Zhen Ling's
  account before the allow-list below is applied. Nothing was
  written either way.
- **Edits are paused.** The app could not refresh `familyhub` and is
  showing the phone's cached copy read-only. Reload on a working
  connection. If it keeps happening, read the row in SQL before
  doing anything else.
- **Money has no figures.** He is signed out, the automation row could
  not be read, or this month has no combined expenses. If the card says
  no combined budget is set, `combinedMonthlyBudget` is null. Do not
  type sample numbers into the page, and do not substitute
  `monthlyBudget`.
- **Family calendar not connected yet.** The function is not deployed,
  or `FAMILY_CAL_ICS_URL` is not set. Hub items still show. Follow the
  steps above. "Couldn't reach the Family calendar" means the fetch
  failed after the secret was set.
- **A SQL edit vanished.** An open phone saved afterwards. It does pull
  first, so this only happens if that save started from an older read.
  Edit again, or edit in the app.
- **RLS.** A signed-in user only sees their own `app_state` rows,
  plus the shared `familyhub` row once the allow-list below is
  applied. A second account before that sees no hub and gets "Not
  added yet" — it is never seeded a separate row.

## Adding Zhen Ling

Code is ready; the live steps are Wei Liang's and Zhen Ling's to do
together. Nothing below has been run: no account created, no Auth
or RLS change made, no SQL executed.

Already in code: a signed-in account that cannot see the shared
row gets "Not added yet" instead of a seeded blank hub; saves
update the shared row by `app = 'familyhub'` (conditional on
`updated_at`), so her edits land on the same row; the
`family-calendar` Edge Function accepts a comma-separated
`FAMILYHUB_USER_IDS` allow-list secret when set.

Live steps, in order:

1. Create her Supabase Auth user (dashboard invite, or she signs up
   in the hub and confirms the email — she will see "Not added
   yet", which is correct at that point). Note her user id from
   Authentication → Users. Never commit either user id.
2. Run `shared/familyhub-members.sql` in the SQL editor, then the
   commented insert with both user ids. That adds the allow-list
   table and select/update policies for `app = 'familyhub'` only.
3. Set the Edge Function secret `FAMILYHUB_USER_IDS` to both user
   ids, comma-separated, and redeploy `family-calendar` — otherwise
   her Family calendar shows not connected (the function currently
   allows only Wei Liang's id).
4. She signs in on her phone and reloads: Home, Calendar, Kids and
   Docs are the shared hub; a shopping tick from her phone appears
   on Wei Liang's after the usual return-refresh, and vice versa.
   Test both accounts before relying on it.

Decision still open — expenses visibility: the allow-list grants
**no** access to `expenses` / `expenses_automation`, so her Money
tab shows fixed costs, insurance and net worth (they live on the
familyhub row) but the expense-log cards and month-end checklist
say the log could not be read. Granting those rows is a separate
policy change and a separate decision; do not bundle it in
silently.

Rollback: drop the two policies and the members table (see the SQL
file) and unset `FAMILYHUB_USER_IDS`; the hub returns to Wei
Liang's login only, data untouched. Either way, do not put her
NRIC or policy numbers into the hub.

## Shared login; no Personal Hub link (7 Dec 2026)

Wei Liang and Zhen Ling share the same hub login — the separate
login / allow-list steps above are not needed unless that changes.
At Wei Liang's request the "Personal Hub →" link was removed from
the Family Hub Home header on 7 Dec 2026, so the shared hub does
not link into his personal page. Do not re-add it. (The Personal
Hub still reads `car` / `insurance.policies` from this row
read-only; that data flow is unchanged.)
