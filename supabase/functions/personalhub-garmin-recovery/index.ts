// Supabase Edge Function: weekly Recovery refresh for the Personal Hub.
//
// Reads Garmin Connect's weekly summary emails (Wellness and Fitness
// reports) from Wei Liang's Gmail, read-only, and merges one point per week
// (resting HR and average sleep, dated on the Sunday the week ends) into
// personalhub.state.health.recovery. HRV and sleep score are not in the
// emails, so they are never written here. Scans stay manual.
//
// Why email: the Wellness Project has no API his stack can call (only an
// AI-assistant MCP connector), and Garmin has no personal API without a
// developer programme. The weekly emails already arrive and are trashed
// after reading, so the search includes Trash (kept ~30 days).
//
// Trigger: pg_cron, Mondays 02:00 UTC = 10:00 SGT (Garmin sends ~04:30 SGT),
// header x-webhook-secret = DB_WEBHOOK_SECRET, deploy with verify_jwt off.
// Idempotent: re-running rewrites the same garmin-email points. A week that
// already has Muse (or any non-garmin-email) daily points is skipped, so a
// weekly average never sits next to daily readings or overwrites them. Writes only through set_personalhub_recovery
// (shared/personalhub-recovery-sync.sql). Logs carry counts and dates only.
//
// Secrets (already set for expense-email-sync): GMAIL_CLIENT_ID,
// GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN, WILLOW_USER_ID, DB_WEBHOOK_SECRET.

import { createClient } from "npm:@supabase/supabase-js@2";
import { GmailReader } from "./gmail.ts";
import { mergeRecovery } from "./merge.ts";
import { combineReports, parseWeeklyReport, type WeeklyReport } from "./parse.ts";

const USER_ID = Deno.env.get("WILLOW_USER_ID") || "";
const WEBHOOK_SECRET = Deno.env.get("DB_WEBHOOK_SECRET") || "";
const QUERY =
  'from:connect.noreply@garmin.com newer_than:35d (subject:"Weekly Wellness Report" OR subject:"Weekly Garmin Connect Fitness Report")';

Deno.serve(async (req) => {
  if (!WEBHOOK_SECRET || req.headers.get("x-webhook-secret") !== WEBHOOK_SECRET) {
    return new Response("Forbidden", { status: 403 });
  }
  try {
    const gmail = new GmailReader(Deno.env.get("GMAIL_CLIENT_ID") || "", Deno.env.get("GMAIL_CLIENT_SECRET") || "", Deno.env.get("GMAIL_REFRESH_TOKEN") || "");
    const ids = await gmail.listIds(QUERY, 20);
    const reports: WeeklyReport[] = [];
    for (const id of ids) {
      const msg = await gmail.get(id);
      const r = parseWeeklyReport(msg.subject, msg.text, new Date(msg.internalDate));
      if (r) reports.push(r);
    }
    const weeks = combineReports(reports);
    if (!weeks.size) return new Response(`no Garmin weekly reports parsed (${ids.length} emails found); nothing written`, { status: 200 });

    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data, error } = await supabase.from("app_state").select("state").eq("user_id", USER_ID).eq("app", "personalhub").maybeSingle();
    if (error) throw new Error(`read personalhub failed: ${error.message}`);
    if (!data) throw new Error("personalhub row not found");
    const existing = data.state?.health?.recovery;
    const { recovery, applied, skipped } = mergeRecovery(existing, weeks, new Date().toISOString());
    if (!applied.length) {
      return new Response(`no weeks written (${skipped.length} already have daily points); nothing written`, { status: 200 });
    }
    const { error: rpcError } = await supabase.rpc("set_personalhub_recovery", { p_user_id: USER_ID, p_recovery: recovery });
    if (rpcError) throw new Error(`write failed: ${rpcError.message}`);
    const skip = skipped.length ? `, skipped ${skipped.length} with daily points` : "";
    return new Response(`merged ${applied.length} week(s), ${applied[0]} to ${applied[applied.length - 1]}${skip}`, { status: 200 });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(message);
    return new Response(`error: ${message}`, { status: 500 });
  }
});
