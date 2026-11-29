# renewal-alert

Daily Telegram heads-up for renewals and key dates in the family hub row
(`app_state`, app `familyhub`). It reads `state.insurance` premiums
(`nextDue`, cancelled policies skipped), `keyDates`, `annualDates`, and the
car and MCST dates. It never writes to `app_state`.

- One message at most per run. It lists items that are newly within 7 days,
  and items that are 1 day away or today. Each item alerts once per stage.
  Nothing is sent when nothing newly qualifies.
- The message also lists up to five more items from the next 30 days, for
  context.
- Uses the existing willow bot and secrets (`TELEGRAM_BOT_TOKEN`,
  `TELEGRAM_CHAT_ID`, `WILLOW_USER_ID`, `DB_WEBHOOK_SECRET`). No new bot.
- Dates use Asia/Singapore, not UTC.
- State of what was already sent lives in `renewal_alert_state`
  (`shared/telegram-schema.sql`), never in `app_state`.

## Dry run

`POST .../functions/v1/renewal-alert?dry=1` with the `x-webhook-secret`
header returns the message it would send. It sends nothing and writes
nothing.

## Deploy (after merge and approval, not before)

1. Run the `renewal_alert_state` block from `shared/telegram-schema.sql`.
2. Deploy this folder as the `renewal-alert` function (no JWT, like
   `budget-alert`).
3. Check with `?dry=1`.
4. Schedule it once. 00:00 UTC is 08:00 in Singapore. Use the same secret
   as the other jobs; replace the placeholder, do not commit it:

```sql
select cron.schedule(
  'renewal_alert_daily',
  '0 0 * * *',
  $$select net.http_post(
    url := 'https://fozipnpmmjmmlthkdplf.supabase.co/functions/v1/renewal-alert',
    headers := jsonb_build_object('x-webhook-secret', '<DB_WEBHOOK_SECRET>'),
    body := '{}'::jsonb,
    timeout_milliseconds := 15000
  )$$
);
```

Tests: `node --test supabase/functions/renewal-alert/due.test.mjs`.
