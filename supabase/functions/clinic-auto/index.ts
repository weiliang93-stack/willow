// Supabase Edge Function: the Clinic card's automatic parts, read from the
// owner's Gmail (read-only) and written to his own two app_state rows.
//
//   task=bookings  Air Doctor booking notices -> airdoctor.bookings
//                  (reference number, visit date/time, status; nothing else)
//   task=parkway   Sent mail to Parkway naming an away date -> clinicshift.parkwayEmail
//   task=check     Gmail token check: says whether the refresh token works
//   (no task)      bookings and parkway, each on its own: one failing never stops the other
//
// Trigger: pg_cron through net.http_post, header x-webhook-secret =
// DB_WEBHOOK_SECRET; deploy with verify_jwt off (shared/clinic-auto.sql has the
// schedules). Safe to run any number of times: results depend only on the mail
// and the stored rows, and a stored edit made after a notice is never undone.
//
// Privacy: patient details sit in the notices. They are never stored, returned
// or logged: see bookings.ts. Invoices and attachments are never opened (see
// gmail.ts). Responses and logs carry counts only.
//
// Secrets (all already set for the other Gmail functions): GMAIL_CLIENT_ID,
// GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN, WILLOW_USER_ID, DB_WEBHOOK_SECRET.
// Optional: CLINIC_AIRDOCTOR_FROM (default air-dr.com: the notices come from numbered senders, info1, info2, info3 and so on, so the whole domain is searched and the subject decides), CLINIC_PARKWAY_MATCH
// (comma-separated domains or addresses, default parkwayshenton.com.sg).

import { createClient } from "npm:@supabase/supabase-js@2";
import { GmailReader } from "./gmail.ts";
import { classifySubject, decide, mergeBookings, parseVisit, type Booking, type Seen } from "./bookings.ts";
import { mergeParkwayEmail, tickedDates, type Sent } from "./parkway.ts";

const USER_ID = Deno.env.get("WILLOW_USER_ID") || "";
const WEBHOOK_SECRET = Deno.env.get("DB_WEBHOOK_SECRET") || "";
const AD_FROM = (Deno.env.get("CLINIC_AIRDOCTOR_FROM") || "air-dr.com").trim();
const PARKWAY_MATCH = (Deno.env.get("CLINIC_PARKWAY_MATCH") || "parkwayshenton.com.sg").split(",").map((s) => s.trim()).filter(Boolean);

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

function gmail(): GmailReader {
  return new GmailReader(Deno.env.get("GMAIL_CLIENT_ID") || "", Deno.env.get("GMAIL_CLIENT_SECRET") || "", Deno.env.get("GMAIL_REFRESH_TOKEN") || "");
}

function days(url: URL, fallback: number, max: number): number {
  const n = Number(url.searchParams.get("days"));
  return Number.isInteger(n) && n >= 1 && n <= max ? n : fallback;
}

// Fresh read, change one path, write it back only if the row has not moved
// since the read (set_clinic_auto checks updated_at). Retries on a race.
async function writePath<T>(app: string, path: string, compute: (state: any) => { value: unknown; changed: boolean; info: T }): Promise<{ written: boolean; info: T }> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data, error } = await supabase.from("app_state").select("state, updated_at").eq("user_id", USER_ID).eq("app", app).maybeSingle();
    if (error) throw new Error(`read ${app} failed: ${error.message}`);
    const out = compute(data ? data.state : null);
    if (!out.changed) return { written: false, info: out.info };
    const { data: ts, error: rpcError } = await supabase.rpc("set_clinic_auto", { p_user_id: USER_ID, p_app: app, p_path: path, p_value: out.value, p_expected: data ? data.updated_at : null });
    if (rpcError) throw new Error(`write ${app}.${path} failed: ${rpcError.message}`);
    if (ts) return { written: true, info: out.info };
  }
  throw new Error(`${app} kept changing; try again later`);
}

async function bookingsTask(url: URL): Promise<string> {
  const g = gmail();
  const ids = await g.listIds(`from:${AD_FROM} newer_than:${days(url, 21, 90)}d`, 100);
  const seen: Seen[] = [];
  for (let i = 0; i < ids.length; i += 5) {
    const metas = await Promise.all(ids.slice(i, i + 5).map((id) => g.meta(id)));
    for (const m of metas) {
      const notice = classifySubject(m.subject);
      if (notice) seen.push({ id: m.id, at: m.internalDate, notice });
    }
  }
  // Only the newest deciding notice per reference has its text read, and only
  // the visit line is taken from it.
  const outcomes = await decide(seen, async (id, ref) => parseVisit(await g.text(id), ref));
  if (!outcomes.length) return `bookings: ${ids.length} notices scanned, nothing to apply`;
  const { written, info } = await writePath("airdoctor", "bookings", (state) => {
    const r = mergeBookings(state?.bookings as Record<string, Booking> | undefined, outcomes, new Date().toISOString());
    return { value: r.bookings, changed: r.changed, info: r.counts };
  });
  return `bookings: ${ids.length} notices scanned, ${outcomes.length} references; created ${info.created}, changed ${info.changed}, cancelled ${info.cancelled}, unchanged ${info.skipped}${written ? "" : " (no write)"}`;
}

async function parkwayTask(url: URL): Promise<string> {
  const g = gmail();
  const q = `in:sent newer_than:${days(url, 60, 180)}d (${PARKWAY_MATCH.map((m) => `to:${m} OR cc:${m}`).join(" OR ")})`;
  const ids = await g.listIds(q, 30);
  const sent: Sent[] = [];
  for (const id of ids) {
    const meta = await g.meta(id);
    sent.push({ to: meta.to, cc: meta.cc, subject: meta.subject, text: await g.text(id), sentAt: meta.internalDate });
  }
  const found = tickedDates(sent, PARKWAY_MATCH);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Singapore", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const { written, info } = await writePath("clinicshift", "parkwayEmail", (state) => {
    const r = mergeParkwayEmail(state?.parkwayEmail, found, today);
    return { value: r.value, changed: r.changed, info: Object.keys(found).length };
  });
  return `parkway: ${ids.length} sent emails read, ${info} Parkway dates named${written ? ", ticks updated" : ", no change"}`;
}

Deno.serve(async (req) => {
  if (!WEBHOOK_SECRET || req.headers.get("x-webhook-secret") !== WEBHOOK_SECRET) return new Response("Forbidden", { status: 403 });
  const url = new URL(req.url);
  let task = url.searchParams.get("task") || "";
  if (!task) {
    try { task = String((await req.json())?.task || ""); } catch (_e) { /* empty body: run everything */ }
  }
  const lines: string[] = [];
  let failed = false;
  const run = async (name: string, fn: () => Promise<string>) => {
    try { lines.push(await fn()); } catch (err) {
      failed = true;
      const message = err instanceof Error ? err.message : String(err);
      console.error(`${name}: ${message}`);
      lines.push(`${name}: error: ${message}`);
    }
  };
  if (task === "check") await run("gmail", async () => ((await gmail().ok()) ? "gmail: token works" : "gmail: not ok"));
  else if (task === "bookings") await run("bookings", () => bookingsTask(url));
  else if (task === "parkway") await run("parkway", () => parkwayTask(url));
  else if (!task) {
    await run("bookings", () => bookingsTask(url));
    await run("parkway", () => parkwayTask(url));
  } else return new Response("unknown task", { status: 400 });
  return new Response(lines.join("\n"), { status: failed ? 500 : 200 });
});
