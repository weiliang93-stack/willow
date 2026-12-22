# willow

Personal multi-app repo, deployed as static sites via GitHub Pages. Owner
uses these mainly from their phone. This file exists so a fresh Claude
Code session (e.g. after a subscription lapse/renewal) has full context
without the user needing to re-explain anything — read this first.

## Apps in this repo

- **root (`index.html`/`script.js`/`style.css`)** — FitBot, a rule-based
  (no AI/API) fitness chatbot. Keyword-matches messages against a rules
  list. Not connected to Supabase or the Telegram bot.
- **training-app/** — workout tracker. Weekly schedule of templates (one
  per day-of-week slot, reorderable), exercises with planned
  weight/reps/sets, logging actual weight/reps/RPE per set, custom
  exercises, exercise overrides/deletions, a training log, a progress
  chart. Synced to Supabase. Drives the Telegram bot's `/set` flow.
- **expense-tracker/** — expense logging with categories, credit
  cards/payment methods (each with its own spending cap and billing
  cycle — calendar month or a statement day), a monthly budget, a
  category breakdown chart. Synced to Supabase (`app_state` app
  `"expenses"`). Drives the Telegram bot's `/exp` flow and both
  budget-alert paths (overall budget + per-card caps). Expenses are
  mostly written *by other things* — `expense-email-sync` (bank alert
  emails, see its own section), `/exp`, and `sheet-budget-sync`'s
  `monthlyBudget` — so `save()` never blindly pushes its local copy: it
  pulls the latest server state and three-way merges against the last
  synced base first (expenses per id; cards/categories/monthlyBudget as
  whole values), via an awaitable `SupaSync.pushStateNow`, so a tab left
  open for hours can't erase entries written since it loaded. Also embedded
  unmodified, as its own tab, inside `money/` (below) — still a
  fully standalone app in its own right, opened directly by nothing
  else in this repo.
- **diary-app/** — journal entries with title/body/date, Day One import,
  media/thumbnail handling. Synced to Supabase using its own smarter
  per-entry merge (`mergeEntries`, keyed by each entry's own
  `updatedAt`/`createdAt`) rather than the whole-state last-write-wins
  approach the other two apps use.
  Photo/video bytes stay in this browser's IndexedDB and are also backed
  up to the private Cloudflare R2 bucket `diary-media` via the JWT-gated
  Worker `https://diary-media.willow-lwl.workers.dev` (object path
  `<auth user id>/<attachment id>`; see `workers/diary-media/`). The
  original Supabase Storage bucket (schema in `shared/diary-media-storage.sql`)
  is kept as a read fallback. The Worker refuses uploads that would take
  total usage past 9.5 GB, so the free 10 GB R2 allowance is never crossed.
  See `diary-app/README.md` before touching `media-store.js` / `media-sync.js`:
  the backup is strictly additive (no deletes, never writes entries or
  `app_state`, never changes local IndexedDB on a failure).
- **investment-planner/** — synced to Supabase (`app_state` app
  `"investment"`); not connected to the Telegram bot, but
  `sheet-investment-sync` (see below) writes account balances into it
  from a household net-worth Google Sheet. Also embedded unmodified,
  as its own tab, inside `money/` (below).
- **money/** — a merged "Money" shell over expense-tracker and
  investment-planner, for the owner to open one app instead of two.
  Deliberately embeds both unchanged as `<iframe>`s (its Spending and
  Investments tabs) rather than merging their markup/CSS/JS into one
  page — each app has its own DOM ids, CSS class names, and global JS
  scope (e.g. both independently define `save()`, `cards`/`accounts`,
  `STORAGE_KEYS`), and a real single-page merge would have to rename
  around every collision. The iframe boundary means neither app's code
  changed at all: `/exp`, budget-alert, `sheet-budget-sync`, and
  `sheet-investment-sync` all keep reading/writing the same `app_state`
  rows exactly as before, since nothing about their `app_state` key or
  shape moved. A signed-in session syncs across all three tabs for
  free — Supabase's JS client persists the session in `localStorage`,
  which same-origin iframes on GitHub Pages already share, so signing
  in once (in the shell or in either iframe) signs in everywhere; no
  separate sign-in per tab. The one genuinely new piece is its
  Dashboard tab: read-only, it `pullState`s both `"expenses"` and
  `"investment"` directly (same as each app already does on its own
  boot) and renders a combined net-worth-style summary (total
  invested, this month's spend vs. budget, monthly contributions,
  each card's cap usage) — it never `pushState`s; editing still only
  happens inside the Spending/Investments tabs, which stay each app's
  own source of truth. Not connected to the Telegram bot itself
  (nothing here needs to be — the two embedded apps' own bot/sync
  integrations are untouched).
- **taxi-compare/** — standalone, not connected to Supabase or the bot.
- **templates-app/** — search/browse/copy UI for consult-note templates,
  used at the point of care to find and copy the right template into the
  owner's clinic management system. A mode toggle (In-Clinic /
  Teleconsult) switches between two completely separate template sets,
  each with its own Google Doc source, sync function, `app_state` app
  key, categories, and starred list:
  - **In-Clinic** (~185 templates, 12 categories) — from the WILLOW doc,
    synced by `sheet-templates-sync` into app `"templates"`.
  - **Teleconsult** (~74 templates, 9 categories incl. a "Standard
    Blocks" category for reusable opening/closing/referral/MC-disclaimer
    snippets) — from the WILLOW TM doc, synced by
    `sheet-teletemplates-sync` into app `"teletemplates"`.
  Templates themselves are one-way, doc → app, for both — each sync
  function is its data's only writer, the app just `pullState`s them —
  with two exceptions, both for either mode: an edit button on the
  detail view lets the owner fix a template's body in-app, which writes
  straight back into the live source doc via the `template-edit` Edge
  Function (see its own section below for the safety design) rather
  than just updating the local copy; and an "Add template" button lets
  the owner create a brand-new template in-app, appended into the live
  source doc via the `template-add` Edge Function (see its own section
  below — it needs a different insertion strategy per doc, since
  In-Clinic's categories aren't headings the way Teleconsult's are).
  Starring is the one thing the app itself owns, scoped per mode: it
  `pushState`s `{templates, starred}` (starred = array of template ids)
  under that mode's app key, and each sync function preserves its own
  `starred` across its own periodic overwrite of `templates` rather than
  clobbering it. Starred templates surface in their own section above
  the category list on the home screen. Caches both modes'
  templates/starred/updatedAt in localStorage (namespaced per mode) so
  it still works if opened offline in clinic, and remembers the last
  selected mode. A "Fill note" button on the template detail view opens
  an interactive panel driven by `templates-app/template-fill.js` (pure
  parse/render; original template text stays the source of truth; it
  does not call `template-edit` / `template-add` or change the Google
  Doc sync). Underscore blanks, duration placeholders (`x ___/7`,
  `X/7`, `x 2/52`), `[placeholders]` (except `[eg, ...]`), empty
  `Label:` / vital lines, slash-separated option lists, and each other
  non-heading line become fields; section headings stay static. Render
  rules: an untouched template round-trips; unfilled blanks keep their
  original marker; symptom lines flip polarity when unticked (a
  positive `a/w sore throat` becomes `no sore throat`; a negative
  `no fever` becomes `fever`, with a details box; NKDA / PMHx lines
  take a free-text box and keep the template's label wording);
  lines that cannot be safely rewritten are omitted and marked
  with an “omit” hint. Slash-list options are still omitted when
  unticked. The existing
  Copy buttons still copy the raw template; the panel has its own
  "Copy note" for the filled text, which can also be hand-edited
  (Reset note from ticks restores it). On narrow screens the panel is a
  resizable, collapsible bottom sheet so the template stays visible
  above it; at 900px and up it's a side panel. The sheet lives inside
  the templates-app iframe, which already ends above clinic/'s tab
  bar, and cannot cover the floating teleconsult tracker (parent
  document / PiP, z-index 1000). Search understands clinical shorthand
  (`URTI`, `AGE`, `UTI`, `HLD`, `DM`, `HTN`, `GORD`, eczema, gout, `MC`,
  memo, referral) plus acronyms and close spellings. `/` focuses search;
  Ctrl/Cmd+K opens the command palette (templates and clinical tools).
  Arrows and Enter open a result; Ctrl/Cmd+Enter copies the filled note;
  Esc closes the palette, then resets a dirty note, then closes the panel.
  Fill note adds duration chips (`1d` `2d` `3d` `1w`), inclusive
  Singapore MC dates (UTC+8), pick-one chips for `mild / moderate /
  severe` and similar, safety-net / fit-for-work / NKDA snippets, and
  "Add complaint" which appends another template's history and plan
  without clearing what is already filled. Dictation stays on this
  device: each changed field has its own Undo, and Undo all restores
  the note from before that fill. Editing a template shows a line diff
  before anything is written to the live Google Doc, with Undo for the
  draft and one Undo save after a successful write. Recent template ids
  and the offline copy stay in localStorage only. Fill note also has
  on-device tools that never leave the browser and never store a patient
  identifier: a paediatric dosing drawer (Singapore GP syrups, adult max
  caps, 0.5 mL rounding), eight score calculators (Centor/McIsaac,
  CRB-65, Ottawa ankle, Wells DVT, CHA2DS2-VASc, CKD-EPI 2021 eGFR in
  µmol/L, HPB Asian BMI, PHQ-2 and GAD-7), personal snippet chips in
  `willow_templates_custom_snippets_v1`, and a referral/memo letter that
  is copied and not saved. In Teleconsult mode inside `clinic/`, Copy + WC
  and Copy + FHG copy the note and `postMessage` a +1 with-meds Whitecoat
  or Fullerton tally (Undo included). Those two buttons stay hidden when
  the templates page is opened on its own. On a narrow screen inside
  `clinic/`, that copy row keeps a right-hand gutter so the three buttons
  stay clear of the parent Float control. An Audit button runs the fill
  parser over the loaded templates and jumps into the existing diff editor;
  it never writes the Google Doc. Fill note also has a chronic review
  helper (DM/HTN/HLD targets and >12-month eye/foot screening flags), a
  patient-chat rewrite of the plan, an offline Singapore GP reference
  (MOH targets, antibiotics, pregnancy/lactation, G6PD), and the last five
  copied notes kept only in memory for two hours. The same Fill note
  has a vaccine checker (NAIS / NCIS / Screen for Life), light-duty and
  fitness letters, an antenatal EDD calculator, and steroid / calcium /
  HbA1c / lab converters, all kept in memory. Consult bundles
  (`willow_templates_bundles_v1`) and a JSON backup of starred ids,
  custom snippets, bundles, and pinned tools live in localStorage only
  — no note text and no patient details. Fill note shows a Tools button
  and up to four pinned chips (`willow_templates_pinned_tools_v1`,
  defaults Paeds, Scores, SG Ref, Dengue/Acute) instead of one button
  per tool. The same palette and hub open an offline dengue / emergency
  / MD131 card and a derm / eye / ear guide (steroid ladder, fingertip
  units, red-eye and perforated-drum safety). Referral, certificate,
  and patient-copy drawers can print an A4 or A5 sheet. Phase 6 adds
  three more on-device drawers — Renal / Rx Safety (eGFR bands,
  GP interactions, Beers flags), Labs (Mentzer, R-factor, TFT, KDIGO;
  numbers stay in memory), and Wound / MSK (tetanus, lignocaine caps,
  Ottawa knee, Wells PE, PERC, aftercare) — plus Escalate lines in the
  same Tools hub, Jump palette, and settings backup. Phase 7 adds
  CV / BP (mean and MOH stage, lipid targets, SADMANS sick-day rules),
  Resp / Asthma (ACT, mMRC, PEFR zones, GINA/GOLD, a printable action
  plan), and WH / STI / Travel (missed-pill helper, DSC quick-ref,
  pre-travel vaccines), plus quick macros
  (`willow_templates_quick_macros_v1`), a compact density toggle
  (`willow_templates_density_v1`), and a `?` shortcut sheet. Macros
  and density sit in the same PHI-rejecting settings backup. Numbers
  in those drawers stay in memory. None of those
  clinical tools write `app_state` or call the network. `clinic/` and
  `templates-app/` register
  a small service worker (cache-first shell, network-first API calls so
  the existing localStorage fallback still runs). Tests: `node --test
  templates-app/template-fill.test.cjs templates-app/template-fill-polarity.test.cjs templates-app/template-fill-numbers.test.cjs templates-app/template-fill-round4.test.cjs templates-app/template-fill-round5.test.cjs templates-app/template-fill-dictation.test.cjs templates-app/template-fill-fixed.test.cjs templates-app/template-fill-speed.test.cjs templates-app/consult-speed.test.cjs templates-app/paeds-dose.test.cjs templates-app/clinical-scores.test.cjs templates-app/consult-tools.test.cjs templates-app/chronic-review.test.cjs templates-app/patient-copy.test.cjs templates-app/sg-ref.test.cjs templates-app/recent-copies.test.cjs templates-app/phase4-tools.test.cjs templates-app/phase5-tools.test.cjs templates-app/phase6-tools.test.cjs templates-app/phase7-tools.test.cjs templates-app/fill-panel.e2e.cjs templates-app/phase2.e2e.cjs templates-app/phase3.e2e.cjs templates-app/phase4.e2e.cjs templates-app/phase5.e2e.cjs templates-app/phase6.e2e.cjs templates-app/phase7.e2e.cjs`.
  Not connected to the Telegram bot. Light/dark follows
  the OS via `prefers-color-scheme` when `willow_templates_theme_v1` is
  unset. The header toggle can pin light or dark; that value is in the
  settings backup and is shared with the clinic shell. Print stays
  black on white.
- **teleconsult-tracker/** — live per-patient earnings clicker for running three
  simultaneous teleconsult jobs, Whitecoat TM, Fullerton TM and Parkway
  Shenton TM. Not connected to the Telegram bot. Session state lives in `localStorage`, keyed to
  the current calendar date (a new day resets patient counts/history but
  keeps the target-$ and shift-length settings), and since 22 Dec 2026
  today's live counts also sync cross-device via their own `app_state`
  row `"teleconsult-live"` (whole-state last-write-wins by `updatedAt`;
  `persist()` pushes debounced via SupaSync, boot/focus/30s pulls adopt a
  newer same-day remote; guards: stale-date remote never replaces today,
  all-zero remote never zeroes non-zero local, pushes gated until first
  pull settles so a fresh device can't clobber real counts — the 22 Dec
  incident where a cloud browser showed 0 and End Shift logged zeros).
  Pace anchor rides along in the live row. The `"teleconsult"` history row
  is separate and unchanged: `pushState("teleconsult", ...)` fired by a
  successful **"End shift"** — see that bullet below for why and its exact shape. It
  does sit behind the same Supabase Auth gate as templates-app/training-
  app/expense-tracker (`#authGate` +
  `SupaSync.mountAuthGate`, whole app hidden until signed in), added
  specifically so **"End shift"** can call the `teleconsult-end-shift` Edge
  Function as the signed-in user — see its own bullet below. If Supabase is
  unreachable (offline, CDN blocked), `mountAuthGate`'s existing no-op
  fallback boots the app straight into local-only mode same as before; only
  "End shift" itself needs a working, signed-in session — everything else
  (tallying, copy-for-sheet, float tracker) works without one.
  Pay logic, validated against the real Accounts Google Sheet before
  building:
  - **Whitecoat TM** — $13/patient with meds, $10/patient without. This is
    the same rate whether or not WC TM is formally rostered — the owner
    sometimes gets ad-hoc permission to log on and see patients on an
    otherwise not-rostered day, at the identical per-patient rate (an
    earlier version of this app instead paid $0 and disabled the tap
    buttons whenever "Rostered" was off, which was simply wrong — fixed
    after the owner clarified the real pay rule). What *does* change with
    the toggle: rostered tallies against an editable $ target (not a fixed
    patient count, since the with-meds/no-meds mix varies) and shows a
    progress bar toward it; not-rostered/ad-hoc has no target or progress
    bar at all, just a running patient tally and total, mirroring exactly
    how Fullerton TM already handles its own not-rostered ad-hoc case (see
    below) — including reusing the same `.rostered-only` element/CSS
    convention (elements shown/hidden via inline `style.display` in JS,
    toggled in `wcSetActive`/`fhgSetActive`, not a CSS rule keyed off the
    card's own dataset) rather than each card inventing its own mechanism.
    The one thing that *does* disappear when not rostered is the
    "Fullerton" reservation row in "Copy for sheet"/"End shift" (see
    `wcReservationRowCells` below) — there's no formal shift target to
    reserve against on an ad-hoc day.
  - **Fullerton TM** — when rostered: base pay is `hours × $70`, paid in
    full regardless of pace (this mirrors the real monthly locum-claim
    formula in the `telemed-locum-claims` skill: `E24 = B24*C24`, i.e.
    hours × rate with no per-hour forfeiture — not the "only if you hit
    5/hr" rule the owner first described it as). A $10/patient bonus starts
    once patient count exceeds `hours × 5`. A shift timer/pace pill is
    informational only (on-pace/behind-pace vs elapsed time), it doesn't
    change the math. When not rostered: flat $10/patient, no base, no
    threshold — the owner can still log on ad hoc.
  - **Parkway Shenton TM** — fixed Mon & Fri 12:00–14:00 shift, from Mon 4 Jan
    2027 through the first half of 2027. When rostered: base pay is a flat
    `2 × $50 = $100` plus $10/patient from the first patient (no bonus
    threshold, no timer — the shift length never varies). When not rostered:
    flat $10/patient, no base, same ad-hoc rule as Fullerton. Roster
    auto-detection is a client-side weekday rule in `script.js`
    (`pshRosteredFor`: Mon/Fri within 4 Jan–30 Jun 2027), not the
    `teleconsult-check-roster` Edge Function, which only knows WC/FHG —
    the shift is fixed, so the calendar isn't consulted for it. Rows fill
    E:I with `#cfe2f3` in the Accounts sheet copy, and the month view totals
    it over the plain calendar month, like Whitecoat.
  - Because the real FHG TM claim nets hours and patients across the whole
    month (see `telemed-locum-claims`), this app's per-session bonus figure
    is only an estimate for that one session — the monthly claim is what
    actually reconciles pay.
  - **"Copy for sheet"** buttons build a row matching the owner's Accounts
    sheet's daily transaction log exactly (columns A–J: Date, Day, blank
    Start/End, Company, Venue, blank Pay/h, Hours, Pay, Comment), written
    to the clipboard as real HTML (not just tab-separated plain text) so
    pasting into Sheets carries the sheet's own real formatting — read
    directly off the Aug 2026 tab rather than guessed: Whitecoat rows fill
    E:I with `#f4cccc`, Fullerton rows with `#9900ff`, columns A–D and J
    stay white; Date/Day are center-aligned, Start/End/Company/Venue left,
    Pay-h/Hours/Pay right, and Comment left-aligned with a black box
    border (the only column with an explicit border). The Whitecoat
    comment is `{no-meds count}/{meds count}` — confirmed against 8+ of
    the owner's real logged rows (e.g. `694` ⇄ comment `7/48` = 7×$10 +
    48×$13) — same format and same $13/$10 rate whether or not WC TM is
    rostered that day. What *does* change: the leading "Fullerton" `-650`/
    `-target` reservation row only gets copied above the Whitecoat row
    when WC TM is rostered (see `wcReservationRowCells`/`wcRowsForCopy` in
    `teleconsult-tracker/script.js`) — an ad-hoc not-rostered session that
    still sees patients has no formal shift target to reserve against, so
    "Copy for sheet"/"End shift" emits just the single Whitecoat row. The
    Fullerton comment/pay is bonus-only when rostered
    (`{n} over` / `n×$10`) since the owner still enters that session's
    base-pay row into the sheet themselves, the same way the existing
    `-650`-style rows already work; it's the full `patients×$10` with an
    "`{n} adhoc`" comment when not rostered, since there's no separate
    base row for that case.
  - **"Float tracker"** opens both jobs' live totals and tap buttons in a
    single combined always-on-top window via Chrome's Document
    Picture-in-Picture API (`documentPictureInPicture.requestWindow`) —
    deliberately one combined window rather than one per job, because
    Chrome only allows a single Document PiP window per page at a time.
    The existing `#floatPanel` DOM node is moved wholesale into the PiP
    window (carrying its live event listeners/state with it, not a copy)
    and moved back to the main page on close. Falls back to an in-page
    draggable panel (pinned via `position:fixed`, dragged by its header)
    on browsers without the API — the owner uses Chrome exclusively so
    this is a safety net, not the primary path. Chrome's Document PiP
    windows don't inherit the page's stylesheet, so `copyStylesInto` clones
    matching `<link rel="stylesheet">` tags into the new window's
    `<head>`. The panel also carries a live wall clock (`#floatClock`,
    updated every second via `setInterval`) and a computed pace line
    (`#floatPace`: time since the first case today, and cases/hr). The
    anchor is only in `teleconsult-tracker-pace-v1` (localStorage). It
    is not part of the `teleconsult` `app_state` row. Note that the PiP window's own
    native title bar (showing the page's origin, e.g.
    "weiliang93-stack.github.io") is *not* something a web page can put
    content into — it's browser chrome, not DOM — so the clock lives inside
    the panel itself instead. It's a direct child of `.float-panel`
    (a sibling of `fp-body`, not nested inside it) specifically so it can
    never scroll away: a real PiP window can be resized by the owner
    smaller than its content, and only `fp-body` (the job cards) scrolls
    internally (`overflow-y: auto`, with `.float-panel` laid out as a
    column flex container so `fp-body` can flex/shrink to fill the
    remaining space below the clock). An earlier version tried keeping the
    clock inside `fp-body` with `position: sticky; top: 0` instead — this
    looked right in testing but the owner still saw it scroll away for real
    (twice), so it was replaced with this simpler, more robust structural
    split rather than chasing the sticky-positioning quirk further. `fp-head`
    (the "⠿ Double Shift" title bar + close button) is deliberately hidden
    while docked in a real PiP window (`.float-panel.in-pip .fp-head`)
    since the PiP window already supplies its own native title bar — the
    clock has no such rule, so it stays visible in both the real PiP window
    and the in-page fallback panel regardless.
    `fp-body` actually being scrollable/bounded at all (rather than just
    growing to fit everything) depends on `.float-panel.in-pip`'s
    `height: 100%` resolving to something — a percentage height only
    resolves against an ancestor with its own *defined* height, and the PiP
    popup's `html`/`body` don't have one by default. `openFloat` sets
    `documentElement.style.height` and `body.style.height` to `"100%"`
    explicitly right when the window opens (alongside the existing
    margin/background inline styles) to fix this — without it, the popup's
    own document scrolls instead of `fp-body` internally.
  - Light/dark follows the OS via `prefers-color-scheme`, same reasoning
    as templates-app — this gets opened at whatever hour the owner is
    doing teleconsults.
  - **"End shift"** writes the same rows "Copy for sheet"/"Copy both rows"
    build straight into the real Accounts sheet via the
    `teleconsult-end-shift` Edge Function (see its own section below),
    instead of the owner pasting them by hand — the copy buttons remain as
    a fallback. The button disables itself after a successful write
    (label flips to "Shift added ✓") so a second accidental click can't
    double-log the same numbers; any further count/target/hours/rostered
    change re-enables it (`markShiftDirty`, called from both render
    functions so every state-changing action is covered in one place
    rather than needing to be wired at each call site individually). On
    success it also opens the sheet automatically (`window.open`, called
    synchronously inside the click handler's own promise chain so Chrome
    still treats it as user-gesture-triggered) to a deep link the Edge
    Function builds and returns (`sheetUrl` — Google Sheets' own
    `#gid=<tab>&range=<A1 notation>` URL fragment, using the exact
    `tab.sheetId`/`startRow`/row count that write just used), landing
    directly on the new rows rather than the sheet's bare edit URL. A
    fallback "Open sheet ⧉" link renders in `endShiftMsg` alongside the
    success text too, in case a popup blocker catches the automatic one.
    A successful "End shift" also fires one `SupaSync.pushState("teleconsult",
    {shifts})` call — the single exception to this app's state otherwise
    being localStorage-only (see this app's own intro bullet above). This
    exists specifically to feed the `telemed-locum-claims` skill's monthly
    Supabase query (see that skill's own `SKILL.md`): it expects an
    `app_state` row `app = "teleconsult"` whose `state.shifts` is a JSON
    object keyed by `"YYYY-MM-DD"`, each entry carrying `weekday`,
    `wc: {rostered, target, meds, nomeds}`, and `fhg: {rostered, hours,
    patients}` — the skill only reads the `fhg.*` fields today, but `wc` is
    pushed too since it's the same object already in memory and costs
    nothing extra. This was a real, previously-undiscovered gap: the skill
    was written expecting this row to exist, but nothing ever actually
    pushed to it — confirmed by querying the live table directly and
    finding no `app = 'teleconsult'` row at all, so the skill's "pull the
    count automatically" path had never actually worked and always fell
    back to asking the owner by hand. The push itself is `recordShift`
    (see "Month-to-date history" below): #111 first added a separate
    pull-merge-push for this, and the month-view branch independently
    added its own per-record merge of the same row; when the two were
    merged together, the #111 push was dropped in favor of `recordShift`'s,
    whose records are a superset of the fields the skill reads (plus
    `date`/`loggedAt`/pay fields and `{deleted: true}` tombstones from the
    in-app "Remove" button, which the skill's `coalesce` on `deleted`
    already handles). Records #111 pushed before that merge (no `date`/
    `loggedAt`/pay) are still read correctly — `shiftRecord` normalizes
    them, taking the date from the key and recomputing pay from counts.
  - **"Check calendar"** auto-detects whether the owner is rostered for WC
    TM / FHG TM on the "Logging for" date by reading their real Google
    Calendar via the `teleconsult-check-roster` Edge Function (see its own
    section below), instead of tapping the "Rostered" toggles by hand.
    Auto-runs once on a genuinely fresh day (no same-day localStorage
    state yet) right after boot; never re-runs automatically after that,
    so a manual toggle change made mid-session is never silently
    overridden — the button itself is always available for an on-demand
    re-check (e.g. a roster added after the session was already open),
    and a manual re-check's result does overwrite whatever's currently
    set, same as the first auto-run would have.
  - **Month-to-date history.** Each successful "End shift" also records
    that day's raw counts (`recordShift`) into `app_state` app `"teleconsult"` as
    `{shifts: {"YYYY-MM-DD": {date, weekday, wc: {rostered, target, meds,
    nomeds, pay}, fhg: {rostered, hours, patients, sessionPay}, psh: {rostered,
    hours, patients, sessionPay}, loggedAt}}}`
    — the one piece of this app that *is* synced (the live session itself
    still stays localStorage-only). Keyed by date, so re-ending the same
    day replaces that day's record. Merged per-record by `loggedAt` (the
    diary-app approach, not whole-state last-write-wins), with removals kept
    as `{deleted: true}` tombstones so a merge can't resurrect them. A
    "This month" section totals it, both windows following the "Logging
    for" date: Fullerton over its **claim period, the 26th to the 25th of
    the next month** (owner-specified; e.g. 26 Sep – 25 Oct is one claim —
    `fhgPeriodFor`), netted across that period exactly like the real claim
    (`hours×$70 + max(0, rostered patients − hours×5)×$10`, ad-hoc patients
    flat $10); Whitecoat over the plain calendar month, and Parkway over
    the plain calendar month too (base $100 per rostered shift + $10/patient,
    summed per shift, no netting). No combined total,
    since the two windows don't line up. Also shows "Claim cases" — the completed-case count the
    `telemed-locum-claims` skill needs, readable directly via
    `select state from app_state where app = 'teleconsult'`. Whitecoat is
    summed per shift (no netting), and counts ad-hoc not-rostered days
    that saw patients too — same $13/$10 rate either way (#108). "Remove" drops a day from the history
    only; it never touches the Accounts sheet. Only days ended via "End
    shift" are recorded — the copy-for-sheet fallback doesn't record.
  - **Shift check and Air Doctor tracker — moved to the Personal Hub's
    Work tab** (`personal-hub/`; they used to be two cards under "This
    month" here and in `clinic/`, and are gone from both: the Clinic app is
    templates plus this case tracker only, and the case tracker never read
    their data — its own "rostered" switches are separate). Nothing about
    the data changed: same `app_state` rows `clinicshift` and `airdoctor`,
    same keys, same sign-in, so there was no migration, and the
    `clinic-auto` and `personal-calendar` Edge Functions are untouched.
    The files moved with `git mv`: `personal-hub/shift-check.js`,
    `airdoctor.js`, `clinic-tools.js` (+ their tests and the e2e). The
    hub's `index.html` has `<section id="work-panel">` holding
    `<div id="clinicTools">` beside (not inside) `<main>`, loads the three
    scripts before `script.js`, and `script.js` mounts the cards the first
    time the Work tab opens (`ensureWork`). Styling: `personal-hub/work.css`
    (the old rules, remapped onto the hub's palette). Logic is pure and
    tested (`personal-hub/shift-check.test.cjs`, `airdoctor.test.cjs`); the
    DOM/integration check is `personal-hub/clinic-tools.e2e.cjs` (stubbed
    Supabase, frozen clock, fictional fixture; run with
    `CHROME_PATH=/opt/google/chrome/chrome node --test
    personal-hub/clinic-tools.e2e.cjs`). The text below describes how the
    two cards behave; paths in it are now under `personal-hub/`.
    - *Shift check.* Reads the primary calendar through the existing
      `personal-calendar` Edge Function (28 days per call, so four calls
      from the 1st of the month cover three months; no new function, no
      deploy). Per month it shows WhiteCoat and Fullerton **projected**
      (locum-tm-income PROJECT rules: Inspire day any weekday → WC 4h
      only; other weekday not away → WC and FHG 5h; away or weekend →
      none) beside **confirmed** (`tm-wc` / `tm-fhg` events on the
      calendar), with a status — Not confirmed yet, Matches, Differs
      (dates projected but not confirmed or the reverse), Mismatch
      (FHG standard count ≠ WC standard count, an FHG TM event on an
      Inspire day, a shift on an away day, Inspire + NO WORK on one date,
      a month with no INSPIRE MEDICAL event). Away = trip (all-day
      "… trip"), "no work", Singapore public holiday (built-in table in
      `personal-hub/shift-check.js`, MOM's list incl. observed Mondays; add the next
      year when MOM publishes it), or an away date added in the card
      (fixed type list: S4K closed, Staycation, Trip, No work, Leave,
      Other, and the override "Not away"). Most of those now arrive by
      themselves, see *Away days from the calendar* below; hand-added
      ones stay and always count, and "Not away" cancels calendar-derived
      away for its dates. A genuine Inspire event on the same date wins,
      as in the skill.
      *Away warnings*: each upcoming away block shows "Warn from" 28
      days ahead, "tell people now" from 28 to 21 days, "under 3 weeks"
      after that, plus Inspire days inside the block that need cover.
      *Parkway* (Mon/Fri 12–2pm, 4 Jan–30 Jun 2027, same rule as
      `pshRosteredFor`) is assumed available; a Parkway date on a trip,
      no-work or hand-added away day is a "Tell Parkway" action with a
      "Mark told" button; one on a public holiday is "Confirm with
      Parkway". A date also shows "Told (auto, <day>)" when the
      clinic-auto function found a Sent email to Parkway naming it, see
      *Parkway ticks from Sent mail* below. Confirmed/projected and away
      blocks are never stored.
    - *Away days from the calendar.* `personal-calendar` takes an optional
      `{away: true}` and returns `autoAway: [{date, kind}]` (kind s4k |
      leave | staycation | overseas; `away.ts`). Only date and kind leave
      the function. Rules (all-day events): "S4K Closed"; a title that
      *starts* with out of office / annual leave / leave / OOO /
      vacation (so "<Name> Leave", a colleague's, is ignored); "Stay at
      … Singapore" (the hotel-booking events Google adds; overseas
      stays are covered by the trip event and a stay on a trip date is
      dropped); and the roster calendar's "WL OVERSEAS" or a combined
      "YZ + WL OVERSEAS" (case-insensitive; separators + & , / and),
      for his initials only: **WL is the code default**, the secret
      `INSPIRE_SELF_INITIALS` (comma-separated; empty = off) overrides.
      Other doctors' entries ("CH Overseas", "YZ overseas") never make
      him away. Trips ("… trip") and "no work"
      were already derived. Nothing is stored: the page recomputes
      them on every load, so there is no cron and nothing to go stale.
      `personal-hub/shift-check.js` maps them with `AUTO_AWAY` (overseas counts as a
      trip, the others as hand-added away). The old function ignores
      `away` and the page then shows only trips and no-work days.
    - *Duty roster.* `personal-calendar` takes an optional `{roster:
      true}` and then also reads a **second** calendar, the "Inspire
      Medical Doctor" roster, through the function secret
      `INSPIRE_ROSTER_ICS_URL` (that calendar's secret iCal address; never
      in the repo, response or logs). Parsing happens on the server
      (`roster.ts`, `dutyByDate`): per date it returns only `{date, kind,
      name}` with kind doctor | locum | needed | closed | unclear, so
      titles, descriptions and attendees never reach the browser and the
      app stores none of it. Roster conventions it reads (all-day events):
      partner initials ("AB"), "<initials> COVER" plus a locum event,
      locums as "Name 9--3" / "Name 9--7 $110ph" or a single word, "Need
      locum" / "LOCUM NEEDED", "CLINIC CLOSED"; overseas/holiday/meeting
      type titles are ignored. The response keys `roster` and
      `rosterStatus` (ok | not_configured | bad_url | unreachable) are
      additive. Until the function is redeployed and the secret is set,
      the client gets no `roster` and falls back to the generic text.
      Initials stay initials (they are the roster's own labels). The
      roster is **only** a duty-name source: never count TM income from
      it. Away blocks list, for each Inspire day inside them, who the
      roster says covers it.
    - *Storage.* `app_state` app `clinicshift` (this card's own row):
      `{version, away: [{id, kind, from, to, updatedAt, deleted?}],
      parkwayTold: {date: toldOn}, parkwayAt: {date: stamp}, parkwayEmail:
      {date: sentOn}}`. Away records merge per record by `updatedAt`.
      `parkwayTold` and `parkwayAt` are the hand ticks: `parkwayAt` is
      when a date was last ticked *or unticked* by hand, and the newer
      side wins in a merge, so "Undo told" survives a sync (before this,
      an undo could be merged back from the cloud copy). `parkwayEmail`
      is written only by the clinic-auto function; the page reads it and
      never changes it. Effective told = the hand decision if there is
      one, else `parkwayEmail`.
    - *Air Doctor.* `app_state` app `airdoctor` (own row):
      `{version, bookings: {"<ref>": {ref, date, time, covered, steps:
      {visit, draft, send, confirm, paid, plato → ISO date}, updatedAt} |
      {ref, deleted, updatedAt}}, settings: {financeTo, signOff}}`. **No patient
      names or identifiers anywhere**: the ref is 5–8 digits only, there
      is no free-text field, and `normalizeState` rebuilds every record
      from those fields (a test pushes names/NRIC/notes through it).
      Bookings can be entered by hand (ref, date, optional time) or arrive
      by themselves from Air Doctor's booking notices, see *Bookings from
      email* below; such a booking carries `src: "email"`, and one Air
      Doctor cancelled carries `status: "cancelled"` (shown under
      "Cancelled by Air Doctor" for two weeks, left out of counts, lists
      and invoicing; adding the ref again by hand brings it back).
      Shows today's count and times, who is on duty (you, or
      the clinic cover when he is away or has a trip/no-work day — he
      then invoices after, "Clinic covered" defaults on for such days;
      the **named duty doctor** comes from the clinic roster calendar, see
      *Duty roster* below, and without it the text is the generic wording),
      the six-step checklist per ref (visit, draft, send, confirm, paid, then Record payment in Plato), "still open from earlier" and
      "coming up". **Draft email** builds subject/body from the refs on
      click (`draftEmail`), shows it with Copy and Open-in-mail, and
      keeps it only in a variable until Close — never stored, never
      attached (invoices are never opened). The two draft-email settings
      (finance address, sign-off name) are typed once under Settings, or
      pre-filled with `shared/clinic-shift.sql` (placeholders only).
      Reads of the cloud row go
      straight to `getClient()` so a failed read can't be mistaken for
      "no row" and overwrite it.
    - *Bookings from email* and *Parkway ticks from Sent mail*: the
      `clinic-auto` Edge Function (`supabase/functions/clinic-auto/`),
      pg_cron through `net.http_post` with `x-webhook-secret`, deployed with
      verify_jwt off; `shared/clinic-auto.sql` has the RPC and the schedules.
      Gmail is read-only through the same `GMAIL_*` secrets as
      expense-email-sync and personalhub-garmin-recovery. It never
      labels, trashes or sends, never fetches an attachment (parts with a
      filename or attachmentId are skipped) and logs counts only.
      - *Bookings* (`task=bookings`, 07/10/13/16/19/22 SGT): searches
        `from:air-dr.com` (the notices come from numbered senders, info1/info2/info3@; override: secret `CLINIC_AIRDOCTOR_FROM`)
        for the last 21 days, classifies by **subject only** ("… (ref
        #N)": scheduled / request / cancelled / changed; invoices,
        payments, guarantees of payment and "please confirm the visit"
        are rejected before any body is read), then reads the text of the
        newest deciding notice per reference and takes **one line**:
        "Appointment details (ref #N)" followed by "<visit type>,
        <weekday>, M/D/YY, h:mm AM/PM" (weekday checked, reference must
        match the subject). Everything else in the body, which holds the
        patient's details, is discarded in memory; a test runs a fake
        notice full of names/NRIC/phone through it. A *request* is not a
        booking (Air Doctor sends "scheduled" once it is approved); a
        scheduled notice creates, a later one with another date or time
        updates only date and time, a cancel marks `status: cancelled`
        (never deletes) and writes nothing for an unknown ref. A deleted
        booking stays deleted, and a booking edited after the notice is
        never touched (`updatedAt` vs the notice time, which also makes
        every run idempotent). Existing steps and "Clinic covered" are
        kept; a new booking starts uncovered (the page already warns when
        the day is an away day). The "changed" subject is a guess: no real
        example exists yet.
      - *Parkway* (`task=parkway`, daily 21:30 SGT): Sent mail to the
        domain in `CLINIC_PARKWAY_MATCH` (default the Parkway Shenton
        domain; domains or full addresses, comma-separated) in the last
        60 days; own words only (quoted history is cut); it must read as
        an absence/cover notice and name dates (`dates.ts`: "26 Feb",
        "26 Feb - 4 Mar 2027", "26-28 February", "Feb 26", "26/2",
        year inferred forwards). Parkway Mondays/Fridays (rule kept equal
        to `personal-hub/shift-check.js` by a test) from the send day onwards get
        `parkwayEmail[date] = send day`. Ticks are only ever added.
      - Both write through `set_clinic_auto` (one allowed key per row,
        `updated_at` compare-and-set, retry on a race). `task=check`
        reports whether the Gmail token works.
- **clinic/** — a merged shell over templates-app and teleconsult-tracker,
  for the owner to open one app instead of two, same motivation as
  `money/`. Unlike `money/`, only **one** of the two apps is embedded as
  an unmodified `<iframe>` (templates-app, exactly the `money/` pattern —
  zero changes to that app's own files); teleconsult-tracker's markup is
  instead **vendored directly into `clinic/index.html`** and runs in this
  shell's own top-level document. This split is deliberate, not an
  oversight: teleconsult-tracker's "Float tracker" button calls
  `documentPictureInPicture.requestWindow()`, and that API hard-refuses
  to open from inside *any* iframe — confirmed by testing
  (`NotAllowedError: Opening a PiP window is only allowed from a
  top-level browsing context`), identically whether or not the iframe
  carries `allow="document-picture-in-picture"` (it's a structural
  restriction, not a Permissions-Policy grant). Iframing teleconsult-
  tracker the same way as templates-app would have silently broken the
  one feature the whole app was originally built around.
  "Vendored" means the `#authGate`/`#app`/`#floatPanel` markup inside
  `clinic/index.html`'s Teleconsult panel is a manually-kept-in-sync copy
  of `teleconsult-tracker/index.html`'s own markup — **but its behavior
  isn't duplicated**: `clinic/index.html` loads `teleconsult-tracker/
  script.js` and `teleconsult-tracker/style.css` directly by reference
  (`<script src="../teleconsult-tracker/script.js">`, unmodified,
  unminified, same file), so the actual logic and styling stay
  single-sourced in teleconsult-tracker's own files. Only the HTML
  skeleton (element ids/structure) is copied, since `script.js` finds
  everything via `getElementById` and needs those exact ids present in
  whichever document it's running in. **If teleconsult-tracker's own
  `index.html` structure changes (a new button, a new card, a changed
  id), `clinic/index.html`'s vendored copy needs the same edit** — this
  is the one real maintenance cost of this approach, called out
  explicitly here since it's easy to forget when only editing
  teleconsult-tracker/index.html directly.
  No id actually collides between the two embedded apps despite neither
  being touched: templates-app's own `#app`/`#authGate` live safely
  inside its iframe's separate document, invisible to (and unaffected
  by) the shell's top-level DOM, so the vendored teleconsult-tracker
  copy can keep its own `#app`/`#authGate` ids completely unchanged.
  `#floatPanel` is deliberately a direct `<body>` child — a sibling of
  `#clinicApp`, not nested inside the Teleconsult tab's own hideable
  panel — specifically so switching to the Templates tab while the
  tracker is floating open never hides it along with its hidden ancestor
  (confirmed by testing: the panel stays `display:flex` with no hidden
  ancestor after a tab switch). The shell has its own sign-in gate
  (`#clinicAuthGate`/`#clinicApp`, wired in `clinic/script.js`, same
  `SupaSync.mountAuthGate` pattern as every other app here) wrapping the
  whole tabbed UI, matching `money/`'s single-gate UX rather than letting
  each panel show its own separate sign-in screen — teleconsult-tracker's
  own internal `SupaSync.mountAuthGate` call against the vendored
  `#authGate` still fires independently underneath this, which is
  harmless and redundant once signed in once, since the session is
  shared via `localStorage` same-origin. The bottom tab bar (icon +
  label, active tab tinted WC teal for Templates / FHG orange for
  Teleconsult) matches `money/`'s own bottom-nav convention rather than
  the top-of-page tab switcher an earlier mockup of this shell showed —
  chosen for consistency with the one other multi-app shell already in
  this repo. Last-active tab remembered via `localStorage`
  (`clinic.activeTab`), same as `money/`'s `money.activeTab`.
  Both `teleconsult-tracker/index.html` and `templates-app/index.html`
  remain fully working, directly bookmarkable standalone pages in their
  own right — `clinic/` doesn't replace them, and shares the exact same
  `localStorage` keys/Supabase session as either standalone page, so
  switching between "opened via clinic/" and "opened directly" is
  seamless.
- **family-hub/** — Loh Family Hub, a phone-first home screen for the
  week ahead, a family calendar, the kids, and baby #2 / household documents.
  Tabs are Home, Calendar, Money, Kids, and Docs. Kids switches between
  Anya and Anna (`state.kids`, migrated from the older `anya` keys; Anna
  is due 10 May 2027 and stays on the unborn cards until `bornDate` is
  set). Its own Supabase row is
  `app_state.app = "familyhub"` (the app never seeds: an account that
  cannot see the row gets "Not added yet", so a second family member
  signing up cannot create a blank hub of her own). Lists,
  milestones, vaccines, notes, baby prep, key dates, trips, and doc
  links are edited in the app and written only to that row: each save
  `pullState`s `"familyhub"`, applies the one change, then updates
  conditionally on the pulled `updated_at` (one re-pull/re-apply on
  conflict, never a silent clobber). The Money tab reads `expenses` and
  `expenses_automation` and never pushes them. Variable household spend
  is `excludedExpenses` with `type === "combined"` this Singapore month,
  against `combinedMonthlyBudget`, with a link to the Household Expenses
  sheet. Fixed monthly costs (`fixedCosts`) and insurance (`insurance`)
  are read-only in the app. `sync-fixed-costs` copies both, plus
  household net worth (`netWorth`, from the Balances tab), from the
  TeoLoh workbook once a day and writes only those three keys. Policy
  numbers are not stored. None is seeded with real amounts. The same
  row can also hold `home` (MCST, warranties, facts), `car` (no plate or
  policy number), `childcare`, `annualDates`, and `docLinks`, which stay
  hand-edited (no sheet holds them).
  Dates from those blocks join the key-date list. The
  budget bar is the combined household month:
  `excludedExpenses` with `type === "combined"` in the current Singapore
  calendar month, against `expenses_automation.combinedMonthlyBudget`
  (Household Expenses Summary!B1 via `sheet-budget-sync`). Personal
  `monthlyBudget` is not shown. Category bars use those combined rows.
  Trip spend stays separate (`type === "trip"`, matched via `tripRules`
  / the row's `trip` label). If `combinedMonthlyBudget` is null the card
  says so. Bill amounts render only when a real non-trip charge matches.
  Home and Calendar also merge the Google Family calendar for the next
  14 days via the on-demand `family-calendar` Edge Function (user JWT,
  no cron). The secret iCal URL is `FAMILY_CAL_ICS_URL` and is never
  committed; until it is set the page says the Family calendar is not
  connected. No OAuth client. Zhen Ling does not have her own login yet; the code and `shared/familyhub-members.sql` (documentation only, not run) are ready for it — see HANDOVER.
  The Kids tab also lists each child's renewals and a trip checklist for
  upcoming hub trips (`state.tripPrep`), and the Money tab has a
  month-end checklist (reclaim auto-ticks only on one unambiguous
  labelled joint-account transfer in the log; pay stays a hand tick
  because bill payments never enter the log) and a "money owed" line
  from `type === "wife_personal"` rows (ticks in
  `state.moneyChecklist`; the expense log is never written). Home
  shopping has restock chips for the household top movers (tap adds
  to the list only, never orders) and bought items clear from
  display after a week.
  A signed-out visitor never sees the hub, even if the sign-in library
  fails to load.
  Home also carries **Family tasks** (under Needs you, which stays) and
  **Shopping** (above the hub's own shopping list) segments backed by
  the Google Tasks lists "Family" and "Shopping" via the on-demand
  `familyhub-tasks` Edge Function (`supabase/functions/familyhub-tasks/`,
  user JWT, owner-only against `WILLOW_USER_ID`; the shared hub login
  means both Wei Liang and Zhen Ling use that account). Google Tasks is
  the store — nothing about either list lives in the `familyhub` row —
  and the client names a list by key only, so no other list can be
  reached or created; a missing list is created empty on first use.
  Family assignees ride in the task title as a `[WL]` / `[ZL]` /
  `[Both]` prefix (no prefix reads as Both); Shopping titles are plain
  with no assignee or due date. Credentials are the same `GTASKS_*`
  Google Tasks OAuth ones `personalhub-tasks` uses (Edge Function
  secrets, else Vault via `personalhub_tasks_creds()`), never in git.
  The hub's own `state.lists` shopping list and restock chips are
  unchanged and separate — Shopping augments them, it does not replace
  them. Pure helpers mirror each other in `family-hub/logic.js` and
  `supabase/functions/familyhub-tasks/transform.ts`.
  Handover for later edits: `family-hub/HANDOVER.md`.
- **personal-hub/** — Wei Liang's own phone page, a sibling of the family
  hub, at `personal-hub/` (live after merge:
  https://weiliang93-stack.github.io/willow/personal-hub/). Tabs are Week,
  Health, Renewals, Diary, Workout, and Budget. It writes only
  `app_state.app = "personalhub"` and may read `familyhub` and `training`
  (never write them). The tabs are now Week, **Work**, Health, Diary,
  Workout, Money and Budget. **Work** (second tab) is the Clinic app's old
  Shift check (away days, Parkway Mon/Fri, told ticks) on top and the Air
  Doctor bookings below, mounted from `clinic-tools.js`; see the entry
  under teleconsult-tracker above for how they work. The one exception to
  the sentence above: the Work cards own and write the two rows
  `clinicshift` and `airdoctor` (`personal-hub/clinic-tools.js`, same as
  before the move); the hub's own `script.js` still never touches them. Diary, Workout and Budget are same-origin `<iframe>`s
  of `diary-app/`, `training-app/` and `expense-tracker/` respectively —
  the same unmodified-embed pattern as `money/` — loaded on first visit to
  that tab. The hub does not `pullState` or `pushState` `diary` or
  `expenses`, and it still does not write `training`; each embedded app
  keeps doing its own whole-state (or diary per-entry merge) saves, so
  Telegram `/diary` and `/exp` and the sheet syncs are untouched. The
  Budget tab frames expense-tracker rather than the money shell, so the
  hub does not nest a second tab bar or copy any money figures into its
  own code or row. The car stays in the Family Hub only. Session
  carry-over is the same as `money/`: Supabase
  stores the JWT in `localStorage`, which same-origin iframes on GitHub
  Pages already share, so signing in on the hub signs the embedded apps
  in too. `personal-calendar` is the on-demand Week-tab function; its
  iCal secret `PERSONAL_CAL_ICS_URL` is never committed. Scale scans
  (`state.health.scans`) are written from the Health tab or by
  `set_personalhub_scan` (service_role only, same grants as
  `set_personalhub_recovery`): one `{date, weightKg, bodyFatPct, leanKg, source}`
  upserted by date; `fatKg` is never stored. Labs markers are written by
  `set_personalhub_labs` (service_role only, same grants): whole-array replace of
  `state.health.labs.markers` as `{name, unit, results: [{date, value}]}`;
  `recheck` is left unchanged unless `p_recheck_note` or `p_recheck_date` is passed.
  Blood pressure (`state.health.bp`, `[{date, systolic, diastolic}]` mmHg) syncs
  from Apple Health each morning and can also be hand-entered on the Health tab;
  the ankle-routine streak (`state.health.ankle.days`, Singapore dates) is tapped
  there through the usual pull-merge-push save. Neither is seeded, and
  the recheck countdown reads in weeks when it is 2–17 weeks out. Health
  sparklines show value labels (every point on sparse series; minimum, maximum
  and latest on dense lines). The Health links are the training app,
  Workouts sheet (`health.sheetUrl`) and Lab Results sheet
  (`health.labSheetUrl`); `health.dashboardUrl` is kept in the row but not rendered.
  Notes:
  `personal-hub/README.md`.

## Sync architecture (shared/)

- `shared/supabase-config.js` — Supabase client init.
- `shared/supabase-schema.sql` — creates `app_state` (one JSONB blob per
  `(user_id, app)`, RLS-scoped to the owning user) plus Supabase Auth.
- `shared/supabase-sync.js` — `mountAuthGate`, `pullState`/`pushState`
  (return/accept `{state, updatedAt}`), graceful no-op fallback if
  `window.supabase` fails to load (CDN failure shouldn't crash the app),
  retries failed pushes on the `online` event.
- Each app's boot function compares `remote.updatedAt` against a local
  `updatedAt` in localStorage before deciding to adopt remote state or
  keep-and-repush local — this is what prevents an offline edit from
  being silently clobbered by a stale pull on reconnect.
- **diary-app is the one exception**: it does its own per-entry merge
  instead of whole-state timestamp comparison. If you touch the
  `pullState`/`pushState` contract, diary-app's boot function needs
  updating too (`remote.state.entries`, not `remote.entries`) — this
  broke once already (see git history, PR #61 fix).
- training-app's `saveState()` includes `templates: TEMPLATES` in its
  synced payload specifically so the Telegram bot can resolve "today's
  planned workout" server-side without needing its own copy of the
  schedule logic to drift out of sync.

## Telegram bot (supabase/functions/telegram-poll, budget-alert)

Single-user personal bot, not multi-tenant. Talks to Supabase's
`app_state` table directly using the service-role key, so it reads/writes
the exact same data the apps themselves use.

**Polling, not webhook.** Telegram webhook push was tried first and
never worked on this specific Supabase project — Telegram's servers
could not reach the function's public URL even though identical requests
from a browser/dashboard/webhook.site all succeeded. Root cause was
never identified (suspected network/WAF layer specific to this
project's edge). Pivoted permanently to polling `getUpdates`.

**Polling cadence**: a `pg_cron` job (`telegram_poll_fast`) calls the
`telegram-poll` function on an interval — **every minute** (`* * * * *`)
as of Sep 2026. It was originally `'2 seconds'`, which alone is ~1.3M
invocations/month and pushed the project over Supabase's free-tier
500K Edge Function invocations; the owner cut it back to 1 minute.
Budget new cron jobs against that 500K/month ceiling (Sep 2026 total
≈110K/month: telegram-poll and budget-alert ~43K each, five 10-minute
syncs ~22K, expense-email-sync ~3K). Consequence: bot replies and
button taps can take up to ~60s to be picked up. This has to be set up
via raw SQL in the SQL Editor, not the dashboard's cron UI, which only
exposes 5-field cron expressions (1-minute minimum) — interval literals
like `'2 seconds'` require calling `cron.schedule` directly.

**Why each invocation is a single quick poll-and-exit**, not a loop:
`pg_net` (which the cron job uses to call the function) hard-caps its
own HTTP response wait at 5000ms regardless of what `timeout_milliseconds`
is requested — confirmed by direct testing. An earlier design that
looped inside the function for ~100s to reduce cron overhead never
actually worked because of this; it was reverted. Responsiveness now
comes entirely from polling frequently via cron, not from any single
invocation waiting longer.

**Overlap lock**: at a 2-second interval, invocations can overlap. Since
Telegram's `getUpdates` doesn't "consume" an update until you ack it
with a higher offset, two overlapping invocations reading the same
not-yet-advanced offset would both receive (and both reply to) the same
message — this actually happened (duplicate bot replies) before the fix.
`telegram_poll_state.locked_at` + `claimPollLock`/`releasePollLock` in
`telegram-poll/index.ts` now serialize invocations, with a 20s staleness
timeout so a crashed run self-heals instead of deadlocking.

**Timezone**: Edge Functions run in UTC. Every "what day is it"
computation (expense dates, workout day-of-week resolution, card billing
cycles) uses `Intl.DateTimeFormat` with an explicit `Asia/Singapore`
timeZone — without this, anything near midnight SGT lands on the wrong
day. Same fix was applied client-side in expense-tracker's `todayStr()`.

### Commands

Power-user (single message, logs instantly):
- `/exp <amount> [category] [payment] [note]` — `$` prefix on the amount
  is accepted. Everything after the amount is greedily matched against
  actual category and payment-method names (longest-prefix match, so
  multi-word names like "Chase Sapphire" work as one unit); leftover
  words become the note. Category defaults to the last one in the list,
  payment defaults to cash, if not recognized — see `matchLongestPrefix`.
- `/set <exercise> <weight> <reps>`
- `/diary <text>`

Guided (button-driven, multi-step, state kept in
`telegram_session_state` with a 15-minute staleness timeout):
- `/exp` — asks for amount (optionally with a note after it, e.g.
  "12.50 lunch with team") → category buttons (pulled live from actual
  expense-tracker categories) → payment method buttons (cards + Cash),
  then logs immediately — no separate note-prompt step (that was tried
  and reverted; the note is captured with the amount instead)
- `/set` — resolves *today's actual planned workout* from
  training-app's own schedule/override/deletion logic (mirrored
  server-side in `resolveTodayExercises`, matching
  `training-app/script.js`'s `contentFor`/`exercisesFor`/etc.) → exercise
  buttons → set buttons → weight/reps (with "same as planned" and "same
  as last time [weight×reps, incl. last RPE]" quick-fill shortcuts, each
  on its own keyboard row — cramming two onto one row got them truncated
  on-screen) → RPE (shows last RPE as reference). On a rest day, offers
  ad-hoc exercise logging instead, which routes through a dedicated
  `finishAdhocSet` path (not the templated `finishSet`, which would
  otherwise write garbage keys like `done['-1--1-0']`).

Job-posting watcher (any group/channel the bot is added to — **never**
scans the owner's own DM with the bot):
- `/addkeyword <text>`, `/removekeyword <text>`, `/keywords`
- `/block <text>`, `/unblock <text>`, `/blocked` — block list: a message
  containing any blocked phrase never alerts, even if a keyword matches
  (e.g. `/block doctor anywhere` after a rejection). Stored in
  `telegram_job_watch.blocked_keywords` (run the `alter table` in
  `shared/telegram-schema.sql` before deploying).
- Case-insensitive substring match on every group/channel message,
  alerts via DM with chat name, matched keyword(s), message text, and a
  deep link (`t.me/<username>/<id>` or `t.me/c/<internal_id>/<id>`,
  where linkable).
- **Requires group privacy mode disabled** via @BotFather (`/setprivacy`)
  — otherwise the bot only sees messages that @-mention it or are
  commands. Also, **privacy mode changes aren't retroactive**: a bot
  already in a group keeps the old behavior until it's removed and
  re-added (or promoted to admin) — this bit us once on a group the bot
  had joined before privacy mode was disabled; fixed by calling
  `leaveChat` via the bot API directly (works regardless of who added
  the bot — no group-admin permission needed) and rejoining.

### Budget alerts (budget-alert function, cron `* * * * *`)

Self-queries `app_state` on every run rather than relying on a Database
Webhook — Database Webhooks are broken on this project
(`schema "supabase_functions" does not exist`, even with `pg_net`
enabled), so this polls state directly instead. Two independent alert
paths, each tracked with its own tier (`none`/`warn`/`over`) in
`budget_alert_state` so it only messages on a genuine threshold
crossing, not every run:
- **Overall monthly budget**: 70% / 100% of `monthlyBudget`.
- **Per credit card**: 90% / 100% of that card's `cap` (bonus-earn cap;
  insurance premiums — MCC 6300/5960, excluded from bonus earn — do not
  count toward it, same `capSpent`/`isInsuranceCharge` rule as the
  tracker's card bars in `expense-tracker/budget-logic.js`, mirrored in
  `budget-alert/budget.ts` and the Money dashboard), computed against
  *that card's own billing cycle* (calendar month, or a statement-day
  cycle — mirrors `getCardCycleRange` from expense-tracker/script.js
  exactly, just with UTC arithmetic since Edge Functions run in UTC).
  Tiers tracked per-card in `budget_alert_state.card_tiers` (jsonb map).

## Google Sheets sync (sheet-budget-sync, sheet-training-sync, sheet-investment-sync)

Three more self-querying, cron-triggered Edge Functions (same pattern as
`budget-alert` — no Database Webhooks on this project) that sync
`app_state` against separate personal Google Sheets, each authenticated
via one shared Google service account (JWT, not the owner's own Google
login) so they run unattended on a schedule.

- **sheet-budget-sync** — two-way with the expenses budget sheet: pulls
  `monthlyBudget` from cell R15 of the sheet's leftmost tab (a new tab is
  added each month with no fixed name, so "leftmost" is always used
  instead of guessing a tab name from the date), pushes the computed
  current-month budget spend back into R16 (entries with `scope`
  `"one-off"` left out, same rule as the tracker and budget-alert —
  `supabase/functions/sheet-budget-sync/spend.ts`).
- **sheet-training-sync** — two-way with a separate training sheet: pulls
  exercise plan edits from a "Plan" tab (Focus/Exercise/Sets/Reps/Weight/
  Equipment columns), matched against `state.templates` by exact focus
  text then by effective exercise name (checking deleted exercises too,
  so a sheet row can't resurrect something soft-deleted in the app) —
  add-or-update only, sheet edits never delete anything app-side. Also
  pushes newly logged sets to the leftmost tab, append-only, tracked by
  log-entry `id` in `training_sheet_sync_state` (idempotent re-runs).
- **sheet-investment-sync** — one-way, sheet → app: pulls Wei Liang's and
  Zhen Ling's latest investment balances out of a wide "Balances" tab
  (one column per month, always reads whichever column in the date row
  is the last non-empty one) into investment-planner's matching accounts
  by exact name match; creates the account if missing, never touches
  `monthlyContribution`/`annualReturnPct`.

**Known caveat shared by all three** (and by `budget-alert`): `app_state`
is a single JSON blob synced whole-state last-write-wins. If the app is
open in a browser tab when one of these runs, its write can be silently
overwritten the next time that tab's own `save()` fires. Not fixed —
just something to know if a sheet-driven change seems to "disappear."
`sheet-templates-sync` (below) mostly avoids this: templates-app only
ever writes the `starred` field, and the sync function reads-then-merges
that field back in rather than overwriting `state` wholesale — so a
star set from the app can't be clobbered by the next sync (see
templates-app's entry above for how `starred` itself is kept in sync).

Extra required secrets beyond the Telegram bot's:
- `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` —
  from the service account's downloaded JSON key, shared across all
  three functions
- `GOOGLE_SHEET_ID` (budget), `GOOGLE_TRAINING_SHEET_ID` (training),
  `GOOGLE_BALANCES_SHEET_ID` (investment) — three separate sheets, each
  shared with the service account's email (Editor for budget/training
  since they write back, Viewer is enough for the balances sheet since
  it's read-only)

## Google Doc sync (sheet-templates-sync, sheet-teletemplates-sync)

Same self-querying, cron-triggered pattern as the sheet syncs above (and
the same shared Google service account), but the source is a Google
*Doc*, not a Sheet — the WILLOW consult-templates doc — and it's fetched
via Drive's plain-text export (`files/{id}/export?mimeType=text/plain`)
rather than the Sheets API, since that already gives clean
paragraph-per-line text without walking Docs API structuralElements.

One-way, doc → app, every 10 minutes (bumped up from a daily cadence so
an in-progress doc edit shows up in the app almost immediately — the
owner edits these mid-shift more often than the other synced sheets).
Parsing relies on two things the doc
already has: each template is separated from the next by a paragraph
that's just a long run of `=` characters (title = the first non-blank
line after it), and the doc's own table of contents lists every
condition under a category heading in the same top-to-bottom order the
body follows. Category is assigned by walking the TOC in step with the
body — each block's title is loosely matched (case/punctuation-
insensitive containment) against the next few not-yet-consumed TOC
entries; a hit advances to that entry's category, a miss means the block
is a variant of the current condition (e.g. "URTI (COVID)" / "URTI" /
"Paeds URTI" all under one TOC entry) and inherits the category
unchanged. This ordering approach replaced an earlier version that tried
reading category off a restated header line at the top of each
category's first body block — the doc only does that consistently for a
handful of categories, so for the rest it silently dumped everything
after the last correctly-detected category into that one category
(caught by comparing parsed counts against the TOC's own per-category
counts before shipping). Because it's order-based rather than a hard
structural anchor, category is still best-effort — occasionally a block
can land one category off — while titles and bodies, read directly off
the block, are always exact. If fewer than 20 templates parse out, the
function aborts without writing, on the theory that's a doc-structure
change rather than a real 0-template day — better to leave the last
synced copy in place than silently overwrite it with garbage.

If the doc's variant naming ever needs actual "one condition, several
variants" grouping (e.g. "URTI (COVID)" / "URTI" / "Paeds URTI" shown as
tabs under one shared condition rather than three separate list entries)
— that grouping isn't attempted here, since there's no reliable shared
key across blocks to cluster on beyond the doc's own free-text titles.
Each block is a standalone, independently searchable template.

Extra required secret beyond the sheet syncs' own:
- `GOOGLE_WILLOW_DOC_ID` — the id from the doc's URL
  (`docs.google.com/document/d/<id>/edit`); the doc must be shared with
  the same service account email as the sheet syncs (Viewer is enough,
  read-only).

**sheet-teletemplates-sync** is the companion sync for WILLOW TM (the
teleconsultation-note equivalent of the same doctor's WILLOW doc — see
templates-app's entry above for how the two feed the app's In-Clinic/
Teleconsult mode toggle). Its parsing is much simpler than
sheet-templates-sync's, because the source doc is authored with real
Google Docs heading styles instead of `====` separators: it's fetched as
Markdown (`export?mimeType=text/markdown`, not plain text) and parsed
directly off the resulting `#`/`##`/`###` markers — `##` headings are
categories, `###` headings under them are templates, no table-of-
contents cross-referencing or label-guessing needed. The doc's own
"Table of Contents" section is skipped outright (just a bullet list of
links). One quirk: the doc's "Standard Teleconsult Blocks" section
(reusable opening/closing scripts, MC disclaimer footer, a specialist
referral letter template, paediatric medication precautions) doesn't use
`###` for its sub-items — each is a paragraph that's *only* bold text
(e.g. `**Opening (use for every teleconsult):**`) — so a trimmed line
matching `^\*\*(.+)\*\*$` is treated the same as a heading, filed under
its own `"Standard Blocks"` category. Same starred-preserving upsert and
<20-templates abort safety net as sheet-templates-sync.

Extra required secret beyond sheet-templates-sync's own:
- `GOOGLE_WILLOW_TM_DOC_ID` — the id from the WILLOW TM doc's URL; same
  service account, Viewer access.

## Doc editing (template-edit)

The one place in the sync architecture where an app writes *into* a doc
rather than just reading from it — templates-app's edit button lets the
owner fix a template's body in-app and have that change written straight
back into the live WILLOW or WILLOW TM doc, for both In-Clinic and
Teleconsult. Templates and categories otherwise stay one-way (doc →
app); this is the single exception.

Unlike every other Edge Function here, `template-edit` is called by the
app itself as the signed-in user (`SupaSync.invokeFunction`, which
attaches the session's access token) rather than by cron, so
`verify_jwt` is left on and the resolved user id is also checked against
`WILLOW_USER_ID` as a second layer — the service-role client this
function uses to read/write `app_state` bypasses RLS, so that check is
what actually stops another Supabase user from hitting the function and
editing the doctor's real doc.

Safety design, since a wrong edit here corrupts the doctor's real
clinical reference doc, not just a cached copy: given a template id, it
looks up that template's stored `title` from the last successful sync
(already known to exist verbatim in the live doc as of that sync),
fetches the doc via the Docs API (not the plain-text/markdown export the
read syncs use — this needs real paragraph start/end indices to build a
batchUpdate request), and searches for paragraphs matching each doc's
own boundary/title rules (`====` separator or age-variant marker for
WILLOW; heading or bold-only paragraph for WILLOW TM — mirroring each
read parser's own boundary logic exactly). It requires **exactly one**
match — zero means the doc changed since the last sync, more than one is
an ambiguous doc it refuses to guess at — and aborts with a clear error
in either case rather than editing the wrong section. The body's end
boundary is the next boundary paragraph, trimmed to the innermost
non-blank paragraphs so surrounding blank-line spacing is preserved. The
actual edit is a delete-then-insert `batchUpdate` with
`writeControl.requiredRevisionId` set to the revision just read, so a
concurrent doc edit between the read and the write fails the call
cleanly instead of silently clobbering it. On success, the template's
`body` in `app_state` is updated immediately too (preserving `starred`
and everything else), rather than waiting for the next periodic sync.

Requires Editor (not just Viewer) access on both docs for the shared
Google service account — no new secrets beyond what the sheet-sync
functions already use.

## Doc adding (template-add)

The other place an app writes *into* a doc rather than reading from
it — templates-app's "Add template" button lets the owner create a
brand-new template in-app and have it appended straight into the live
WILLOW or WILLOW TM doc, for both In-Clinic and Teleconsult. Same
auth pattern as `template-edit` (`verify_jwt` on, resolved user id
checked against `WILLOW_USER_ID`, CORS handled explicitly for the
browser call).

The two docs need genuinely different insertion strategies, mirroring
how their read syncs parse them:
- **Teleconsult (WILLOW TM)** — categories are their own `"## "`
  headings in the doc, so the target category is looked up directly
  (exactly one match required) and the new template is appended right
  before the next `"## "`-or-higher heading. Excludes "Standard
  Blocks" (different bold-only-paragraph convention).
- **In-Clinic (WILLOW)** — categories aren't headings at all;
  `sheet-templates-sync` assigns category by walking the doc's table
  of contents in step with the body, so there's no single heading to
  anchor a new entry on. Instead, `template-add` takes the *last*
  existing template already stored under the chosen category
  (`app_state`'s array order mirrors doc order), locates that exact
  template's title paragraph live in the doc, then scans forward for
  the next real `"===="` separator — deliberately skipping over any
  embedded age-variant marker lines along the way, so a new entry can
  never get spliced into the middle of an existing multi-variant block
  (which would otherwise carve something like "Balanitis (Paeds)" out
  into its own raw block and change how *existing* content parses).
  The new template is appended right after that separator, with its
  own new `"===="` closing it off. Since `sheet-templates-sync`
  assigns category purely by sequential TOC-matching — a title with no
  TOC entry just inherits whatever category is "current" when that
  block is reached, the same fallback age-variants rely on — appending
  right after the category's last known block makes the parser assign
  the new entry that same category correctly, with no TOC entry
  required.

Safety design mirrors `template-edit`: the insertion anchor must match
**exactly once** in the doc (0 or >1 aborts with a clear error); the
new title must not already exist (case-insensitive); insertion only
ever appends at a boundary already computed from the live doc, never
touching or reordering existing content; and
`writeControl.requiredRevisionId` locks the whole `batchUpdate` to the
revision just read.

The inserted text is always plain — no markdown syntax, no style
embedded in the string. This was learned the hard way: the insertion
point sits at the start of the *next* boundary paragraph, and Docs'
`insertText` splits that paragraph at the insertion point, so every
new paragraph created by the inserted text's own newlines inherits
that split paragraph's style (bold + heading, not `NORMAL_TEXT`) —
first found when a real "TEST" addition in Teleconsult came back with
its whole body silently turned into bold headings, which
`sheet-teletemplates-sync` then parsed as separate empty templates.
The same bug turned out to already be live in `template-edit` too
(its delete-then-insert lands at the same kind of boundary), and had
silently corrupted a real "Primary Dysmenorrhoea" template's body at
some point before it was caught. Fix in both functions: explicitly
reset the *entire* inserted range to `NORMAL_TEXT` + not bold first,
then (Teleconsult only) re-apply Heading 3 + bold to just the title
paragraph as a later, overriding request. In-Clinic's own parser never
looks at paragraph style at all — it's a plain-text export parsed
purely by `"===="` text and TOC matching — so the reset there is a
cosmetic safeguard against an ugly inherited style, not a correctness
fix, but cheap enough to apply uniformly.

`template-cleanup` (see its own header comment) carries a
`fixCorruptedBody` mode that narrowly repairs one named template's
body back to plain text if this class of bug ever recurs, and a
`previewAddClinic`/`previewAdd` read-only mode used to verify
`template-add`'s anchor-finding and insertion-point math against the
real live docs before trusting a real write — needed since
`template-add` itself requires real user auth that can't be faked to
test directly.

On a successful real write, the new template is also appended to
`app_state[app].templates` immediately (preserving `starred` and
everything else), and the matching sheet sync is re-triggered so the
doc's own re-parse is cross-checked against what was just written.

Requires the same Editor access already granted for `template-edit` —
no new secrets.

## Accounts sheet writing (teleconsult-end-shift)

The other place an app writes rather than reads: teleconsult-tracker's
"End shift" button. Same `verify_jwt`-on + `WILLOW_USER_ID`-check pattern
as `template-edit` (called by the app as the signed-in user via
`SupaSync.invokeFunction`, not by cron), but simpler — it doesn't re-derive
Whitecoat/Fullerton pay logic server-side at all. The client sends
already-computed rows (same shape "Copy for sheet" builds:
company/venue/hours/pay/comment/bg) plus the session's `{year, month, day,
weekday}`, and the function only writes exactly what it's given. Trusting
the client like this is a deliberate single-user-app tradeoff — duplicating
the pay-rate math here would just be a second place for it to drift out of
sync with `teleconsult-tracker/script.js`.

Always targets the leftmost tab of the Accounts sheet — same "no fixed tab
name, a new one is added every month" convention as
sheet-budget-sync/sheet-training-sync, confirmed against the real sheet
(newest month tab is always frontmost, e.g. "Aug 2026").

**Where in the tab new rows land** has bitten this function twice, both
times because the real per-day log doesn't start at row 1 — rows 1-10 are
always a header + summary/bonus block with column A blank throughout,
regardless of what month or how much data exists:
- First: `values.append`'s own table auto-detection (anchored at A1) read
  that blank column A as "table is empty" and inserted new rows at the
  very top of a tab that already had ~55 rows of real log data.
  Fixed by dropping `values.append` for a targeted `values.update` (PUT),
  with the write position found by explicitly scanning column A for the
  first blank row once the log's own data had been seen.
- Second: that scan itself still anchored at row 1, so it failed
  identically on a brand-new month's tab with *no* log rows logged yet —
  column A is blank for the entire fetched range, "seen some data" never
  becomes true, and the fallback resolved to row 1 again.
  Fixed by anchoring the scan to a fixed `LOG_START_ROW = 11` constant
  (`findLogEndRow` in `teleconsult-end-shift/index.ts`) instead of
  scanning from row 1 — this matches the same fixed row the
  `telemed-locum-claims`/`confirm-tm-income` skills already use by hand,
  rather than something to auto-detect. Everything from row 11 down is
  unambiguously either a real logged day or genuinely unused, never a
  header row.

**A second "End shift" for a day that's already in the sheet updates
those rows in place instead of appending a duplicate set.** The button
disables itself after a successful write, but any further count/target/
hours/rostered change re-enables it (`markShiftDirty`), and clicking it
again re-runs this whole function — plainly logging into today's rows a
second time, not into a new day. Before deciding where to write,
`findTodaysBlock` scans the same column-A data `findLogEndRow` already
fetched for any rows whose date serial matches this call's date; a
contiguous run of matches is treated as "today's existing block" and
overwritten there rather than appended after the log's current end. If
this write's row count differs from what's already there (e.g. toggling
WC "Rostered" on between two clicks adds the `-target` reservation row,
growing the block from 2 rows to 3), `resizeRowBlock` first inserts or
deletes real rows — `insertDimension`/`deleteDimension`, not just
overwriting cells — so everything below the block shifts correctly
before the new values land. A non-contiguous match (today's date serial
appearing in more than one disconnected place, e.g. an unrelated row
entered by hand that happens to share the date) is deliberately treated
the same as "no existing block" rather than guessed at — better to
append an extra row-set in that rare case than risk overwriting the
wrong rows. Validated directly against the real Sheets API (both the
grow and shrink paths) on a throwaway scratch spreadsheet before
trusting this on the real Accounts sheet — confirmed no gaps, no
corruption of the rows immediately before or after the resized block.

Two more things it deliberately avoids doing the "obvious" way, both
learned from bugs already hit once in this app's clipboard-copy path:

- **The date is sent as `{year, month, day}` integers, converted to a
  Sheets serial number (`days since 1899-12-30`) server-side**, not sent
  as a "D/M/YYYY" string for `values.append` to smart-parse — a string
  would depend on the spreadsheet's locale actually being day-first to
  parse correctly, which the served value is never allowed to gamble on.
  A separate `batchUpdate` right after sets that cell's `numberFormat` to
  `d/m/yyyy` explicitly, matching the sheet's existing date columns.
- **Column J (Comment) values like `7/48` or `2 over` are appended under
  `valueInputOption=RAW` as genuine JSON strings**, not left to Sheets'
  own smart-parsing (which is what turned a real comment like `13/5` into
  a right-aligned "number" once already, via the clipboard-paste path —
  see the git history around that fix). Hours/Pay are sent as genuine
  JSON numbers instead of numeric-looking strings, which under RAW still
  land as real numbers (RAW only suppresses *string* reinterpretation,
  not the JSON value's own type) — this is what keeps them usable by any
  `SUMIF`-style formula elsewhere in the sheet that reads column I.

Row formatting — the background fill per column E–I (`#f4cccc` Whitecoat /
`#9900ff` Fullerton), alignment, and the Comment column's black box
border — is applied via a `batchUpdate` `repeatCell` request per
row/column-group, using the same `startRow` the values write itself just
used (from `findLogEndRow`), so it can never touch a row it didn't just
write. If that formatting call fails after the values write already
succeeded, the function still reports success (with a warning) — the
numbers are correctly in the sheet either way, just possibly uncoloured;
reporting failure there would wrongly imply nothing was written.

Every successful response (the plain-success and the formatting-warning
path alike) also carries `sheetUrl`: a deep link built from `SHEET_ID` +
`tab.sheetId` (the tab's numeric gid) + the exact `startRow`/`endRow` that
write just used
(`https://docs.google.com/spreadsheets/d/<id>/edit#gid=<gid>&range=A<start>:J<end>`)
— Google Sheets' own URL fragment for landing on a specific tab and
range, not just the spreadsheet's bare edit URL. The app opens this
automatically after a successful "End shift" (see teleconsult-tracker's
own entry above).

Requires **Editor** (not just Viewer) access to the Accounts sheet for the
shared Google service account (`sheet-budget-sync@willow-budget-sync.iam.gserviceaccount.com`)
— already granted as of this feature shipping, confirmed via the sheet's
own Share dialog (turned out this account already had Editor on Accounts,
despite every *other* thing that's touched this sheet — the
`telemed-locum-claims` skill, etc. — going through the owner's own Google
login via Composio instead).

Required secret, beyond what the other sheet-sync functions already use:
- `GOOGLE_ACCOUNTS_SHEET_ID` — the id from the Accounts sheet's URL
  (`docs.google.com/spreadsheets/d/<this>/edit`), set to
  `1qQf7-bPLkHpvVPSwAU1Mj8AXshOvdy85whs0fo61mAc`

## Calendar reading (teleconsult-check-roster)

The one place in this repo's sync architecture that *reads* Google
Calendar via the shared service account rather than via `mcp__Google_Calendar__*`
(Composio, the owner's own login) — teleconsult-tracker's "Check calendar"
button and its once-per-fresh-day auto-run. Same `verify_jwt`-on +
`WILLOW_USER_ID`-check pattern as the other user-invoked functions.

Matching mirrors the `confirm-tm-income` skill's own documented rules
exactly, so a day this function calls "rostered" agrees with how the
owner's calendar is already interpreted everywhere else in this repo: an
event summary containing "WC TM" (case-insensitive) → Whitecoat TM
rostered; containing "FHG TM" → Fullerton TM rostered; trimmed/case-folded
*exactly* "inspire medical" (not "INSPIRE COVER") → today is an Inspire
day, which drops the suggested Whitecoat TM target from $650 to $250 (the
same two figures the owner already logs against — this never invents a
third). Events are read for the target date's Singapore calendar day
specifically (`T00:00:00+08:00` to `T23:59:59+08:00` — Singapore has no
DST, so this fixed offset needs no `Intl` timezone gymnastics), since the
Edge Function runtime itself runs in UTC.

Deliberately does not overwrite a rostered toggle the owner already
changed by hand mid-session — the app only calls this automatically once,
on a genuinely fresh day (see teleconsult-tracker's own entry above). A
result the owner didn't ask for right now can't clobber one they did.

Requires the calendar shared with the service account (Viewer / "See all
event details" — this only reads) and the **Calendar API enabled** on
whichever Google Cloud project the service account belongs to — a
separate one-time toggle from the Sheets/Docs APIs the other functions
use, easy to miss since nothing else in this repo needed it yet.

Required secret, beyond what the other Google-touching functions already
use:
- `GOOGLE_CALENDAR_ID` — the owner's calendar id, which for a personal
  Google Calendar is just their email address (`weiliang93@gmail.com`)

## Bank alert emails → expenses (expense-email-sync)

Code replacement for the nightly Claude Code routine "Auto-log expenses
from bank emails + email report" (trigger `trig_01W1kYad6ndCH8MPqxces2ZP`,
session "Willow — Auto Expense Logger"), which cost ~$260 in its first
four weeks because each nightly run resumed one ever-growing conversation.
Runs every 15 minutes via pg_cron instead of nightly, so charges land in
the app within ~15 minutes and budget/cap alerts fire the same day.

Files (`supabase/functions/expense-email-sync/`):
- `parse.ts` — one regex parser per alert format, all run on
  `normalizeText` output (tags stripped, entities decoded, table pipes
  removed, whitespace collapsed) so text/plain and HTML bodies parse the
  same. Formats covered, each with a test built from a real Sep 2026
  email: UOB card charge / reversal / PayNow out / funds transfer /
  scheduled own-account + FAST transfer / bill payment / PayNow received;
  DBS card charge (yearless date → email's year, stepping back across New
  Year) / PayNow out; Citi charge + reversal; HSBC (incl. the `.hk`
  notification domain); CDG Zig e-receipt (card-number vs wallet
  payment). UOB's "Your PayNow transfer to X is successful" follow-ups are
  `info` (no amount — the "You made a PayNow transfer…" alert is the
  record). **No StanChart transaction alert had arrived as of Sep 2026**,
  so there's no parser for one yet: any alert-sender email that looks
  like money moved but matches no parser becomes `unknown` → a Telegram
  "couldn't log this" prompt, never a guess. Add a parser + test when the
  first one shows up.
- `rules.ts` — the routine's decision process, verbatim: card last-4 →
  app card (`config.ts` `cardMap`; UOB 4828 splits Overseas/Contactless on
  currency, UOB 3602 splits Online/Contactless on `onlineMerchantHints`
  and is flagged low-confidence), `exclusionRules` (merchant / cardLast4 /
  paynowRecipient / paynowSourceAccount; `not_expense` skips entirely),
  `selfTransferAccounts`, bill payments to a tracked card skipped,
  reversals cancel a same-batch charge or remove an already-logged one,
  wallet-paid CDG Zig receipts de-dup against the card's "Cabcharge Asia"
  alert (wait up to 2 days, then ask), unmapped card → `cash` with a
  `[card ending XXXX — not mapped]` note prefix. Reads the same
  `exclusionRules`/`categoryRules`/`selfTransferAccounts`/
  `excludedExpenses` from `app_state` `"expenses_automation"` the routine
  used, and writes entries with the same `gm-<gmail message id>` ids.
- Category: owner's `categoryRules`, then `config.ts` `categoryKeywords`
  (incl. restaurant-sounding words — sushi/ramen/izakaya/omakase/… →
  Restaurant; deliberately no "bar"/"cafe"), then a Claude Haiku guess if
  `ANTHROPIC_API_KEY` is set, else `config.defaultCategory` —
  **Restaurant**, because the owner's unmatched one-off merchants are
  mostly restaurants (owner chose no Haiku: it needs a separate paid API
  account). 16 `categoryRules` were seeded on 26 Sep 2026 from the
  owner's own history (merchants seen ≥2× with one consistent category,
  e.g. SHOPEE→Shopping, Grab→Transport, HELPLING→Bills, Spotify→Bills).
  **Max Now** deliberately has no rule — it's Food or Transport depending
  on the day, so the owner wants to be asked each time.
  Every guessed one gets a Telegram "Logged $X at M as C. Change it?"
  prompt; changing it offers "Always use C for <merchant>?", which appends
  a `categoryRule` — so unknown merchants become rule-driven over time.
  `merchantKey` strips trailing reference codes ("Grab* A-9SF6…" →
  "Grab*") so the saved rule matches future charges.
- Incoming PayNow → Telegram prompt listing the last ~3 days' charges;
  tapping one adds a negative `cash` expense (`offset-<message id>`) in
  that charge's category, same as the routine did by chat.
- Button taps land in `telegram-poll` (callback prefix `xs:<pending
  id>:<choice>`, `handleExpenseSyncCallback`), backed by
  `expense_sync_pending` rows. Both functions write `app_state` with a
  read-modify-write guarded on `updated_at` (retry on conflict), not a
  blind upsert.
- Daily HTML + plain-text report email (same content as the routine's)
  on the first run after `REPORT_HOUR_SGT` (default 0), covering the
  previous SGT day's decisions + month-to-date budget and every card cap.
- Processed alerts get the "Expense Logged" label and are **archived, not
  trashed** (the routine trashed them; Trash auto-deletes after 30 days).
- A failing run messages Telegram at most once per 6 hours.

**Modes** (`EXPENSE_SYNC_MODE`): `shadow` (default) decides everything
and records it in `expense_sync_log` but writes nothing else — no
app_state, labels, Telegram or email — deciding as if the routine hadn't
run yet, and reading Trash too since the routine trashes what it
processes. `POST ?compare=1&days=7` (with the cron secret header) diffs
shadow decisions against what the routine actually logged: `mismatches`
(different card/target/amount, or logged by one and not the other) are
real problems; `categoryDiffs` are two different guesses and are
expected. Cutover plan: shadow for a week alongside the routine, fix any
mismatches, then set `EXPENSE_SYNC_MODE=live` and **disable (not delete)**
the routine trigger. Live mode skips any `gm-` id already present, so a
night where both run can't double-log.

Tests (run from `supabase/functions/`): `deno test --allow-env
--allow-read --allow-net=localhost expense-email-sync/ telegram-poll/` —
parser + rules unit tests, and end-to-end runs of both real handlers
against in-memory fakes of Gmail, PostgREST and Telegram
(`_test/fake_backend.ts`): shadow writes nothing, live applies/labels/
prompts/reports once, overlap with routine-logged ids, and a concurrent
app write mid-run being retried rather than clobbered.

**Gmail access** is the owner's own login (OAuth refresh token), not the
shared service account — a service account can't read a personal
@gmail.com inbox. One-time setup, in the same Google Cloud project as the
service account:
1. APIs & Services → enable **Gmail API**.
2. OAuth consent screen: External, add the owner as a test user, then
   **Publish app** ("In production"; unverified is fine for personal
   use). This step matters: refresh tokens for an app left in "Testing"
   expire after 7 days and the sync would silently stop.
3. Credentials → Create OAuth client ID → Web application, authorised
   redirect URI `https://developers.google.com/oauthplayground`.
4. In the OAuth Playground (gear icon → "Use your own OAuth
   credentials", paste the client id/secret), authorise scopes
   `https://www.googleapis.com/auth/gmail.modify` and
   `https://www.googleapis.com/auth/gmail.send`, then "Exchange
   authorization code for tokens" and copy the refresh token.

Required secrets, beyond what the other functions already use:
- `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`
- `ANTHROPIC_API_KEY` (optional — Haiku category guesses)
- `EXPENSE_SYNC_MODE` (`shadow` until cutover, then `live`)

Schema: `shared/expense-sync-schema.sql` (`expense_sync_log`,
`expense_sync_pending`, `expense_sync_state`, and the commented
`cron.schedule` for the 15-minute job).

**Deployment status (26 Sep 2026):** tables created; `expense-email-sync`
v1 deployed (`verify_jwt` off — cron-secret auth like the other cron
functions), shadow mode. Gmail secrets set (OAuth app "Willow expense
sync" in project willow-budget-sync, published to production); pg_cron
job `expense_email_sync` (jobid 24, `*/15 * * * *`) running — its
secret was copied from an existing job's command inside SQL, never
typed out. First shadow run matched all 7 charges the routine had
logged (target/amount/card), and caught one the routine **missed**: a
$140 PayNow to PESTOPIA from the joint a/c 7831 on 25 Sep (both alert
emails labelled "Expense Logged" by the routine, but no entry written).
**Cutover also includes (owner-approved):** moving `budget_alert_check`
from every minute to `1-59/15 * * * *` (one minute after each
expense-email-sync run, since expenses only change then) — saves ~40K
invocations/month on the free tier.
**Deployed v1 predates the Restaurant default/keywords** (it still
defaults to Shopping) — harmless in shadow mode, but redeploy
`expense-email-sync` at cutover along with telegram-poll.
**Not yet done:** deploying `telegram-poll`'s `xs:` handler — deliberately
left for cutover, since only live mode sends those buttons. Note when deploying
telegram-poll: the **live** telegram-poll (v25, deployed 20 Aug) is an
*older* build than this repo's — it still uses the separate
`acquirePollLock`/`getOffset`/`setOffset` lock, not the repo's combined
`claimPollLock` — so deploying the repo file also ships that
never-deployed lock rewrite. The lower-risk option is to deploy the live
source plus only the `xs:` additions (`mutateAppState`,
`handleExpenseSyncCallback`, and the `data.startsWith("xs:")` branch at
the top of `handleCallback`'s `try`).

## Required secrets (Edge Functions)

- `TELEGRAM_BOT_TOKEN` — from @BotFather
- `TELEGRAM_CHAT_ID` — owner's personal chat id; messages from any other
  chat are ignored for command/flow handling (group/channel messages
  still get scanned for job keywords, separately)
- `WILLOW_USER_ID` — the Supabase auth user id all `app_state` rows
  belong to (single-user bot)
- `DB_WEBHOOK_SECRET` — shared secret checked via the `x-webhook-secret`
  header, used by both `budget-alert` and `telegram-poll` to reject calls
  that didn't come from their own cron jobs
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` — auto-injected by
  Supabase, never set manually (the dashboard rejects the `SUPABASE_`
  prefix on manual secrets)

No MCP tool manages Edge Function secrets — even with Supabase MCP
connected, secrets still have to be set via the dashboard. Supabase MCP
*can* deploy function code directly (`deploy_edge_function`, project id
`fozipnpmmjmmlthkdplf`) — that part doesn't need the dashboard, only the
secrets themselves do.

## Schema files

Run once each, in order, via the SQL Editor:
1. `shared/supabase-schema.sql` — `app_state` + Auth
2. `shared/telegram-schema.sql` — `budget_alert_state` (+ `card_tiers`
   column), `telegram_poll_state` (+ `locked_at` column),
   `telegram_session_state`, `telegram_job_watch`. All idempotent
   (`create table if not exists`, `add column if not exists`), safe to
   re-run.
3. `shared/training-sheet-sync-schema.sql` — `training_sheet_sync_state`
   (tracks which logged-set ids have already been pushed to the training
   sheet, for `sheet-training-sync`'s append-only idempotency). Also
   idempotent, safe to re-run.
4. `shared/expense-sync-schema.sql` — `expense_sync_log`,
   `expense_sync_pending`, `expense_sync_state` for `expense-email-sync`,
   plus its cron SQL (commented, fill in project ref + secret). Also
   idempotent.

## Working conventions established in this repo

- Keep power-user one-line bot commands working alongside any guided
  flow — never remove the fast path when adding a guided one.
- Prefer fewer/cheaper cron invocations when a little latency is fine —
  the project is on Supabase's free tier (500K Edge Function
  invocations/month) and has hit that limit once already, via the
  original 2-second `telegram_poll_fast` interval (since cut to 1 minute).
- Job-posting monitoring is scoped to public groups/channels the owner
  can add their own bot to — never private DMs or groups they don't
  control.
- Diary photo-upload-via-bot is explicitly out of scope (user said
  "leave it").
- Regular Telegram reply keyboard is fine; no custom numeric keypad
  needed.
- This is a single-user personal project — RLS-enabled-with-zero-policies
  (service-role-only access) on the Telegram-related tables is
  intentional, not an oversight.
- **Every app's `index.html` should reference its own `script.js`/
  `style.css` with a `?v=YYYYMMDD` version query param, bumped on every
  meaningful change to either file** — phone browsers (and GitHub Pages'
  own CDN) cache these aggressively, so a plain unversioned `<script
  src="script.js">`/`<link href="style.css">` can keep serving a stale
  copy after a real deploy, making a shipped fix look like it silently
  didn't take. First hit on expense-tracker (its dropdown-picker change
  looked like it hadn't shipped — fixed in the "Cache-bust expense-
  tracker's script.js/style.css" commit) and hit again on
  teleconsult-tracker (the float panel's PiP-scroll-height fix looked
  like it hadn't shipped, for the same reason — `index.html` there had
  never had a version param at all until that point). When adding this
  to an app that doesn't have it yet, version *both* files even if only
  one changed, so the pattern stays consistent everywhere.

## GP MediList outreach (locum-group lead digest)

Lead-gen for the owner's GP MediList business: clinic owners/admins who
post locum slots in the three locum Telegram groups the bot is in
(SgLokun Singapore Locum Jobs, SgLokun Chat, LokunLocumSG - Free
Forever) get queued as outreach leads, and a daily digest lands in the
owner's DM with the bot. **The bot never messages leads itself** — the
owner sends every first DM by hand from his own account (a bot can't
start a chat with a user anyway).

Pieces (schema in `shared/outreach-schema.sql`, all service-role-only
like the other Telegram tables):
- `telegram-poll` → `captureGroupPost`: saves every text/caption message
  from any group/channel the bot is in into `locum_posts` (poster's real
  Telegram user id, message id, text, link). Never the owner's DM. Errors
  are logged, never thrown, so capture can't stall polling. There's no
  backfill — bots only see messages from when they receive them.
  `outreach-digest` prunes posts older than 45 days.
- A daily Claude scheduled task ("GP MediList Telegram Locum Outreach
  Digest", ~7:52am SGT) does all the judgment — clinic admin vs doctor
  advertising themselves, independent vs chain, one contact per chain,
  excluding current/former subscribers (e.g. Minmed), drafting — and
  just writes rows: one `outreach_digest_runs` row (summary header,
  status `pending`) and up to 10 `outreach_contacts` rows (status
  `pending_send`, with `draft`, `digest_order`). `outreach_contacts` is
  keyed by Telegram user id and is the dedup source of truth.
- `outreach-digest` (pg_cron `outreach_digest_every_5_min`, exits
  immediately when nothing's pending) sends the summary, then per
  contact: `forwardMessage` of the original post (falls back to the
  captured text if forwarding fails), then a reply card with an
  Independent/Chain label, the poster's name as a `tg://user?id=` link
  (tap → profile → Message; the forward's "Forwarded from" header is
  only tappable when the poster's privacy allows it, the id link isn't
  subject to that), the draft in a `<pre>` block (tap to copy), and
  ✅ Sent / ⏭ Skip buttons. Rows are claimed pending → sending with a
  conditional UPDATE so overlapping runs can't double-send; a card that
  fails 3 times goes to `failed` instead of retrying forever.
- Buttons: callback `out:<sent|skip|undo>:<tg_user_id>`, routed in
  `pollOnce` (before `handleCallback`) to `handleOutreachCallback`, which
  sets `sent`/`skipped` (or back to `digested` on undo) and swaps the
  buttons for an undo button.

**Deployed vs repo, as of the outreach deploy (telegram-poll v29,
2026-09-28):** live telegram-poll = the older live source (separate
`acquirePollLock`/`getOffset`/`setOffset` lock — the repo's combined
`claimPollLock` rewrite is still undeployed) **plus** the outreach
additions above, following the "live source + only the new additions"
approach noted for the `xs:` handler. The outreach additions are purely
additive (a new section before "Command parsing", plus the `out:` routing
and two `captureGroupPost` calls in `pollOnce`), and sit alongside the
`xs:` handler in the repo file. The live function does **not** have the
`xs:` handler yet — when it's deployed at expense-sync cutover, deploy
live source + outreach + xs (or the repo file wholesale if the lock
rewrite is meant to ship too) — never a build without the outreach
section, or capture and the digest buttons silently stop.
