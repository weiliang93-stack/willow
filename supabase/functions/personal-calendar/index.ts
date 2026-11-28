// On-demand read of Wei Liang's primary Google Calendar for the Personal
// Hub's work week. Same pattern as family-calendar:
// - the app calls it as the signed-in user (SupaSync.invokeFunction);
// - verify_jwt stays on and the user id must equal WILLOW_USER_ID;
// - no cron, no writes, no Google OAuth client.
//
// The calendar's secret iCal address lives only in the function secret
// PERSONAL_CAL_ICS_URL. It is never written to the repo, the response or
// the logs. Only work shifts, badminton, all-day trips and "no work" days
// are returned (see classify.ts); every other event is dropped here, so
// private appointments never reach the browser. No event descriptions,
// locations or attendees are returned.
//
// Deploy only after the PR is merged and Wei Liang says go:
//   supabase functions deploy personal-calendar --project-ref fozipnpmmjmmlthkdplf
// Then add the secret in the dashboard (Edge Functions → Secrets):
//   PERSONAL_CAL_ICS_URL = primary calendar's "Secret address in iCal format"

import { createClient } from "npm:@supabase/supabase-js@2";
import { parseIcs } from "../family-calendar/parse.ts";
import { toWorkEvents } from "./classify.ts";

const USER_ID = Deno.env.get("WILLOW_USER_ID") || "";
const ICS_URL = (Deno.env.get("PERSONAL_CAL_ICS_URL") || "").trim();
const DAYS = 28;

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...CORS_HEADERS } });
}

function singaporeMonday(): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Singapore", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const [y, m, d] = today.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - ((dt.getUTCDay() + 6) % 7));
  return dt.toISOString().slice(0, 10);
}

function allowedIcsUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && (parsed.hostname === "calendar.google.com" || parsed.hostname.endsWith(".calendar.google.com"));
  } catch (_err) {
    return false;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return jsonResponse(401, { error: "missing Authorization header" });
  const { data: authData, error: authError } = await supabase.auth.getUser(token);
  if (authError || !authData?.user || !USER_ID || authData.user.id !== USER_ID) return jsonResponse(403, { error: "not authorized" });

  if (!ICS_URL) return jsonResponse(200, { connected: false, reason: "not_configured", events: [] });
  if (!allowedIcsUrl(ICS_URL)) return jsonResponse(200, { connected: false, reason: "bad_url", events: [] });

  // 28 days from this Monday covers this week, next week, a two-week
  // trip, and the next shift after it. parseIcs caps at 31 days.
  let from = singaporeMonday();
  try {
    const body = await req.json();
    if (body && typeof body.from === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.from)) from = body.from;
  } catch (_err) {
    /* empty body means "from this Monday" */
  }

  try {
    const response = await fetch(ICS_URL, { redirect: "follow", signal: AbortSignal.timeout(8000) });
    if (!response.ok) return jsonResponse(502, { connected: false, error: "calendar fetch failed", events: [] });
    const text = await response.text();
    if (text.length > 8_000_000) return jsonResponse(502, { connected: false, error: "calendar feed is too large", events: [] });
    return jsonResponse(200, { connected: true, from, days: DAYS, events: toWorkEvents(parseIcs(text, from, DAYS)) });
  } catch (_err) {
    console.error("personal-calendar fetch failed");
    return jsonResponse(502, { connected: false, error: "calendar fetch failed", events: [] });
  }
});
