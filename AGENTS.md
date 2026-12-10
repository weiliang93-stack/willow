# Agents

Read [CLAUDE.md](CLAUDE.md) first. It is the source of truth for this repo:
the apps, Supabase `app_state`, the Telegram bot, the sheet syncs, and the
rules for changing them.

## Family hub

`family-hub/` is the Loh Family Hub (Home, Calendar, Trips, Money, Kids, Docs).
The Kids tab switches between Anya and Anna. After merge it is served at
https://weiliang93-stack.github.io/willow/family-hub/

Its Supabase row is `app_state.app = "familyhub"`. Variable household
spend is read-only: `type === "combined"` against `combinedMonthlyBudget`,
with a link to the Household Expenses sheet. Fixed monthly costs are a
read-only copy of the TeoLoh sheet, written only by `sync-fixed-costs`
into `state.fixedCosts`, and the Insurance tab into `state.insurance`
(no policy numbers, in the app or in git), and the Balances tab into
`state.netWorth`. Condo, car, childcare, annual dates, and folder links
are further hand-edited fields on that row.
Children live on `state.kids`, migrated from the older `state.anya` keys.
It may `pullState("expenses")`
and `pullState("expenses_automation")` and must never push those rows.
`family-calendar` is an on-demand Edge Function; its iCal secret
`FAMILY_CAL_ICS_URL` is never committed. The fixed-cost cron is scheduled
by hand and is not committed. Home also carries Family tasks and
Shopping segments backed by the Google Tasks lists "Family" and
"Shopping" through the on-demand `familyhub-tasks` Edge Function
(shared hub login; the same `GTASKS_*` OAuth credentials as
`personalhub-tasks`, in Supabase secrets/Vault only; assignee is a
`[WL]`/`[ZL]`/`[Both]` title prefix). The hub's own `state.lists`
shopping list and restock chips stay separate. Plain-English
notes: `family-hub/HANDOVER.md`.

## Personal hub

`personal-hub/` is Wei Liang's own phone page (Week, Health, Renewals,
Diary, Workout, Budget). After merge it is served at
https://weiliang93-stack.github.io/willow/personal-hub/

Its Supabase row is `app_state.app = "personalhub"`. It may read
`familyhub` and `training` and must never push those rows, or `diary` or
`expenses`. Diary, Workout and Budget embed the existing `diary-app`,
`training-app` and `expense-tracker` as same-origin iframes; those apps
keep owning their own saves. No money figures belong in the hub's own
code or row. The car stays in the Family Hub only. `personal-calendar`
is on-demand; `PERSONAL_CAL_ICS_URL` is never committed. Notes:
`personal-hub/README.md`.
