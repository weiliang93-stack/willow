// Supabase Edge Function: daily Telegram heads-up for renewals and key dates
// from the family hub (state.insurance premiums, keyDates, annualDates, car
// and MCST dates). One message at most per run, at about 7 days and 1 day
// before each item, and nothing at all when nothing newly qualifies.
//
// Uses the existing willow Telegram bot and secrets (same as budget-alert):
//   TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, WILLOW_USER_ID, DB_WEBHOOK_SECRET.
// Requires the renewal_alert_state table from shared/telegram-schema.sql.
//
// Call it with the x-webhook-secret header. Add ?dry=1 to see the message it
// would send without sending anything or writing any state.
//
// This function only reads the familyhub row. It never writes to app_state.

import { createClient } from "npm:@supabase/supabase-js@2";
import { collectItems, formatMessage, markSent, pickAlerts, todayInSingapore } from "./due.mjs";

const BOT_TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN")!;
const CHAT_ID = Deno.env.get("TELEGRAM_CHAT_ID")!;
const USER_ID = Deno.env.get("WILLOW_USER_ID")!;
const WEBHOOK_SECRET = Deno.env.get("DB_WEBHOOK_SECRET")!;

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

async function sendMessage(text: string): Promise<boolean> {
  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: CHAT_ID, text }),
  });
  return res.ok;
}

Deno.serve(async (req) => {
  if (req.headers.get("x-webhook-secret") !== WEBHOOK_SECRET) {
    return new Response("Forbidden", { status: 403 });
  }
  const dry = new URL(req.url).searchParams.get("dry") === "1";

  const { data: row, error } = await supabase
    .from("app_state")
    .select("state")
    .eq("user_id", USER_ID)
    .eq("app", "familyhub")
    .maybeSingle();
  if (error) {
    console.error(error);
    return new Response("error reading app_state", { status: 500 });
  }
  if (!row) return new Response("no familyhub data yet");

  // Never guess "nothing sent yet" when the read fails: that would repeat
  // alerts. Skip the run instead (a dry run ignores the table).
  let sent: Record<string, Record<string, string>> = {};
  if (!dry) {
    const { data: alertRow, error: alertError } = await supabase
      .from("renewal_alert_state")
      .select("sent")
      .eq("user_id", USER_ID)
      .maybeSingle();
    if (alertError) {
      console.error("error reading renewal_alert_state, skipping this run:", alertError);
      return new Response("error reading renewal_alert_state", { status: 500 });
    }
    sent = alertRow?.sent ?? {};
  }

  const today = todayInSingapore();
  const picked = pickAlerts(collectItems(row.state ?? {}, today), today, sent);
  const text = formatMessage(picked, today);

  if (dry) {
    return new Response(JSON.stringify({ today, wouldSend: Boolean(text), count: picked.due.length, text }, null, 2), {
      headers: { "Content-Type": "application/json" },
    });
  }
  if (!text) return new Response("nothing due");

  // Record first, then send, and undo the record if Telegram refuses. A
  // failed state write must never lead to the same alert every day.
  const { error: writeError } = await supabase
    .from("renewal_alert_state")
    .upsert({ user_id: USER_ID, sent: markSent(sent, picked.due, today), updated_at: new Date().toISOString() });
  if (writeError) {
    console.error("error writing renewal_alert_state, not sending:", writeError);
    return new Response("error writing renewal_alert_state", { status: 500 });
  }
  const ok = await sendMessage(text);
  if (!ok) {
    // Put the old state back so tomorrow's run retries the alert.
    await supabase
      .from("renewal_alert_state")
      .upsert({ user_id: USER_ID, sent, updated_at: new Date().toISOString() });
  }
  return new Response(ok ? `sent ${picked.due.length}` : "telegram send failed", { status: ok ? 200 : 502 });
});
