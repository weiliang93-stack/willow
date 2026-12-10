// Server-side Family Hub calendar sync (token-free; replaces the daily
// agent job once verified). Every 10 minutes via pg_cron it:
//   1. applies pending hub edit requests (state.editRequests) to
//      Wei Liang's primary, the Family calendar or Zhen Ling's
//      calendars — never the Inspire Medical Doctor calendar;
//   2. copies the Inspire roster (WL / WL COVER / WL OVERSEAS, 120
//      days, read-only) into state.roster;
//   3. copies Wei Liang + Zhen Ling events (60 days, title + time
//      only, refs/phones stripped, cancelled + owner-declined
//      dropped, exact and ZL-duplicating-WL deduped) into
//      state.schedule. The Family calendar is NOT read into the
//      schedule: the hub merges it live at display.
// Transform logic lives in calendar.ts (unit-tested); this file is I/O.
//
// Auth: the shared Google service account (same secrets as
// sync-fixed-costs) with the Calendar scope. Each calendar must be
// shared to the service account email: writer for Wei Liang's
// primary, Family and Zhen Ling's calendars (edit requests), reader
// for Inspire. Until a required calendar is shared the run aborts
// before writing anything — roster/schedule stay untouched and edit
// requests stay pending for the daily agent job — and the response
// names the calendars still missing. A Family-calendar share gap only
// holds Family edit requests pending; the rest proceeds.
//
// Trigger: pg_cron net.http_post every 10 minutes, verify_jwt off,
// header x-webhook-secret equal to DB_WEBHOOK_SECRET (same pattern as
// sync-fixed-costs; the cron copies that job's secret server-side).
//
// Required secrets:
//   GOOGLE_SERVICE_ACCOUNT_EMAIL / GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY
//   FAMILYHUB_CALENDAR_CONFIG  JSON {wl:{id,email}, zl:[{id,name}],
//     zlEmail, family:{id}, inspire:{id}} — calendar ids stay out of git
//   WILLOW_USER_ID, DB_WEBHOOK_SECRET
//   SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (injected)
// Before the first run, apply shared/sync-family-calendar.sql so the
// set_familyhub_* RPCs exist (service_role only).
// Logs and responses carry counts and calendar labels only, never
// event titles.

import { createClient } from "npm:@supabase/supabase-js@2";
import { JWT } from "npm:google-auth-library@9";
import {
  addDays,
  buildRosterDays,
  buildScheduleDays,
  matchesRequest,
  planAdd,
  planEdit,
  sgtDateOf,
  type EditRequest,
  type GCalEvent,
} from "./calendar.ts";

const USER_ID = Deno.env.get("WILLOW_USER_ID")!;
const WEBHOOK_SECRET = Deno.env.get("DB_WEBHOOK_SECRET")!;
const SERVICE_ACCOUNT_EMAIL = Deno.env.get("GOOGLE_SERVICE_ACCOUNT_EMAIL")!;
const SERVICE_ACCOUNT_KEY = Deno.env.get("GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY")!.replace(/\\n/g, "\n");

interface CalendarRef {
  id: string;
  name?: string;
}
interface Config {
  wl: { id: string; email: string };
  zl: CalendarRef[];
  zlEmail: string;
  family: CalendarRef;
  inspire: CalendarRef;
}
const CONFIG = JSON.parse(Deno.env.get("FAMILYHUB_CALENDAR_CONFIG")!) as Config;

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const CAL_API = "https://www.googleapis.com/calendar/v3";

async function getAccessToken(): Promise<string> {
  const jwt = new JWT({
    email: SERVICE_ACCOUNT_EMAIL,
    key: SERVICE_ACCOUNT_KEY,
    scopes: ["https://www.googleapis.com/auth/calendar"],
  });
  const { token } = await jwt.getAccessToken();
  if (!token) throw new Error("failed to obtain Google access token");
  return token;
}

class CalendarError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function calFetch(
  token: string,
  path: string,
  init: RequestInit = {},
): Promise<Record<string, unknown> | null> {
  const res = await fetch(`${CAL_API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
  if (res.status === 204) return null;
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = {};
  }
  if (!res.ok) {
    const apiError = (data.error as { message?: string; status?: string } | undefined);
    throw new CalendarError(res.status, apiError?.message || `Calendar API ${res.status}`);
  }
  return data;
}

// accessRole for the service account on one calendar, or null when the
// calendar is not shared to it (404/403). A calendar shared to a service
// account does not join its calendarList automatically, so on 404 insert
// it into the list first — the insert response carries the accessRole,
// and fails 403/404 when the calendar truly is not shared.
async function accessRole(token: string, calendarId: string): Promise<string | null> {
  try {
    const data = await calFetch(token, `/users/me/calendarList/${encodeURIComponent(calendarId)}`);
    return String(data?.accessRole || "") || null;
  } catch (err) {
    if (!(err instanceof CalendarError) || (err.status !== 404 && err.status !== 403)) throw err;
  }
  try {
    const data = await calFetch(token, `/users/me/calendarList`, {
      method: "POST",
      body: JSON.stringify({ id: calendarId }),
    });
    return String(data?.accessRole || "") || null;
  } catch (err) {
    if (err instanceof CalendarError && (err.status === 404 || err.status === 403)) return null;
    throw err;
  }
}

const canRead = (role: string | null) => role === "owner" || role === "writer" || role === "reader";
const canWrite = (role: string | null) => role === "owner" || role === "writer";

async function listEvents(
  token: string,
  calendarId: string,
  timeMinIso: string,
  timeMaxIso: string,
): Promise<GCalEvent[]> {
  const events: GCalEvent[] = [];
  let pageToken = "";
  do {
    const params = new URLSearchParams({
      timeMin: timeMinIso,
      timeMax: timeMaxIso,
      singleEvents: "true",
      orderBy: "startTime",
      maxResults: "250",
      timeZone: "Asia/Singapore",
    });
    if (pageToken) params.set("pageToken", pageToken);
    const data = await calFetch(
      token,
      `/calendars/${encodeURIComponent(calendarId)}/events?${params}`,
    );
    events.push(...((data?.items as GCalEvent[] | undefined) || []));
    pageToken = String(data?.nextPageToken || "");
  } while (pageToken);
  return events;
}

interface Target {
  calendarId: string;
  label: string;
  role: string | null;
}

async function applyRequest(
  token: string,
  request: EditRequest,
  targets: Target[],
): Promise<{ status: "applied" | "failed" | "pending"; reason?: string }> {
  // No writable target shared yet: stay pending (the daily agent job or
  // a later run after sharing picks it up) rather than failing forever.
  const writable = targets.filter((t) => canWrite(t.role));
  if (writable.length === 0) {
    if (targets.some((t) => canRead(t.role))) {
      const label = targets.find((t) => canRead(t.role))!.label;
      return {
        status: "failed",
        reason: request.owner === "ZL"
          ? `That event is on Zhen Ling's ${label} calendar, which is view-only — she needs to change it or grant edit access.`
          : `The ${label} calendar is view-only for the hub sync — grant edit access to apply this.`,
      };
    }
    return { status: "pending" };
  }

  try {
    if (request.type === "add") {
      const target = writable[0];
      const { body, error } = planAdd(request);
      if (error) return { status: "failed", reason: error };
      const created = await calFetch(token, `/calendars/${encodeURIComponent(target.calendarId)}/events`, {
        method: "POST",
        body: JSON.stringify(body),
      });
      const id = String(created?.id || "");
      if (!id) return { status: "failed", reason: "Calendar did not return the new event." };
      await calFetch(token, `/calendars/${encodeURIComponent(target.calendarId)}/events/${encodeURIComponent(id)}`);
      return { status: "applied" };
    }

    // edit / cancel: unique exact title+date(+start) match across targets.
    const matches: { target: Target; event: GCalEvent }[] = [];
    for (const target of writable) {
      const events = await listEvents(
        token,
        target.calendarId,
        `${addDays(request.eventDate, -1)}T00:00:00+08:00`,
        `${addDays(request.eventDate, 2)}T00:00:00+08:00`,
      );
      for (const event of events) {
        if (matchesRequest(event, request)) matches.push({ target, event });
      }
    }
    if (matches.length === 0) {
      return { status: "failed", reason: "No event with that title and date was found — it may already have changed." };
    }
    if (matches.length > 1) {
      return { status: "failed", reason: "More than one event matches that title and date — change it in Google Calendar directly." };
    }
    const { target, event } = matches[0];
    const eventPath = `/calendars/${encodeURIComponent(target.calendarId)}/events/${encodeURIComponent(event.id!)}`;

    if (request.type === "cancel") {
      if (event.recurringEventId || (event.recurrence && event.recurrence.length > 0)) {
        return { status: "failed", reason: "That is a recurring event — cancel it in Google Calendar so the series is handled correctly." };
      }
      await calFetch(token, eventPath, { method: "DELETE" });
      try {
        await calFetch(token, eventPath);
        return { status: "failed", reason: "Delete did not take effect." };
      } catch (err) {
        if (err instanceof CalendarError && (err.status === 404 || err.status === 410)) {
          return { status: "applied" };
        }
        throw err;
      }
    }

    const { body, error } = planEdit(request, event);
    if (error) return { status: "failed", reason: error };
    if (Object.keys(body).length === 0) return { status: "applied" };
    await calFetch(token, eventPath, { method: "PATCH", body: JSON.stringify(body) });
    await calFetch(token, eventPath);
    return { status: "applied" };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { status: "failed", reason: `Calendar update failed: ${message}` };
  }
}

Deno.serve(async (req) => {
  if (req.headers.get("x-webhook-secret") !== WEBHOOK_SECRET) {
    return new Response("Forbidden", { status: 403 });
  }

  const today = sgtDateOf(new Date());
  const syncedAt = new Date().toISOString();
  const notes: string[] = [];

  let token: string;
  try {
    token = await getAccessToken();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`calendar auth failed: ${message}`);
    return new Response(`error: calendar auth failed: ${message}`, { status: 500 });
  }

  // Probe sharing first. Required reads: WL, every ZL calendar, Inspire.
  const zlLabels = CONFIG.zl.map((c) => c.name || "Zhen Ling");
  let roles: Record<string, string | null>;
  try {
    const entries: [string, string][] = [
      ["wl", CONFIG.wl.id],
      ["family", CONFIG.family.id],
      ["inspire", CONFIG.inspire.id],
      ...CONFIG.zl.map((c, i) => [`zl${i}`, c.id] as [string, string]),
    ];
    roles = {};
    for (const [key, id] of entries) roles[key] = await accessRole(token, id);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`calendar probe failed: ${message}`);
    return new Response(`error: calendar probe failed: ${message}`, { status: 500 });
  }

  const missing: string[] = [];
  if (!canRead(roles.wl)) missing.push("Wei Liang primary");
  CONFIG.zl.forEach((c, i) => {
    if (!canRead(roles[`zl${i}`])) missing.push(`Zhen Ling ${zlLabels[i]}`);
  });
  if (!canRead(roles.inspire)) missing.push("Inspire Medical Doctor");
  if (missing.length > 0) {
    // Nothing written: roster/schedule untouched, edit requests stay
    // pending for the daily agent job until sharing lands.
    const note = `waiting on calendar sharing to the service account: ${missing.join(", ")}`;
    console.error(note);
    return new Response(note, { status: 503 });
  }
  if (!canRead(roles.family)) notes.push("Family calendar not shared yet; Family edit requests held pending");

  // Read current editRequests.
  const { data: row, error: rowError } = await supabase
    .from("app_state")
    .select("state")
    .eq("user_id", USER_ID)
    .eq("app", "familyhub")
    .single();
  if (rowError) {
    console.error(`state read failed: ${rowError.message}`);
    return new Response(`error: state read failed: ${rowError.message}`, { status: 500 });
  }
  const requests = ((row.state?.editRequests as EditRequest[] | undefined) || []).slice();
  const pending = requests
    .filter((r) => r.status === "pending")
    .sort((a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")));

  const targetsFor = (owner: EditRequest["owner"]): Target[] => {
    if (owner === "WL") return [{ calendarId: CONFIG.wl.id, label: "Wei Liang", role: roles.wl }];
    if (owner === "Family") return [{ calendarId: CONFIG.family.id, label: "Family", role: roles.family }];
    return CONFIG.zl.map((c, i) => ({ calendarId: c.id, label: zlLabels[i], role: roles[`zl${i}`] }));
  };

  let applied = 0;
  let failed = 0;
  let held = 0;
  let requestsChanged = false;
  for (const request of pending) {
    // Inspire is never a target: owner only ever maps to WL/Family/ZL.
    const outcome = await applyRequest(token, request, targetsFor(request.owner));
    if (outcome.status === "pending") {
      held++;
      continue;
    }
    request.status = outcome.status;
    if (outcome.reason) request.reason = outcome.reason;
    else delete request.reason;
    requestsChanged = true;
    if (outcome.status === "applied") applied++;
    else failed++;
  }
  if (requestsChanged) {
    const { error } = await supabase.rpc("set_familyhub_edit_requests", {
      target_user: USER_ID,
      requests,
    });
    if (error) {
      console.error(`editRequests write failed: ${error.message}`);
      return new Response(`error: editRequests write failed: ${error.message}`, { status: 500 });
    }
  }
  if (pending.length > 0) notes.push(`edit requests: ${applied} applied, ${failed} failed, ${held} held`);

  // Roster (120 days) + schedule (60 days). Any read failure leaves
  // both untouched.
  let rosterDays;
  let scheduleDays;
  const rosterTo = addDays(today, 119);
  const scheduleTo = addDays(today, 60);
  try {
    const inspireEvents = await listEvents(
      token,
      CONFIG.inspire.id,
      `${today}T00:00:00+08:00`,
      `${addDays(rosterTo, 1)}T00:00:00+08:00`,
    );
    rosterDays = buildRosterDays(inspireEvents, today, rosterTo);

    const wlEvents = await listEvents(
      token,
      CONFIG.wl.id,
      `${today}T00:00:00+08:00`,
      `${addDays(scheduleTo, 1)}T00:00:00+08:00`,
    );
    const zlEvents: GCalEvent[] = [];
    for (const cal of CONFIG.zl) {
      zlEvents.push(...await listEvents(
        token,
        cal.id,
        `${today}T00:00:00+08:00`,
        `${addDays(scheduleTo, 1)}T00:00:00+08:00`,
      ));
    }
    scheduleDays = buildScheduleDays([
      { owner: "WL", ownerEmail: CONFIG.wl.email, events: wlEvents },
      { owner: "ZL", ownerEmail: CONFIG.zlEmail, events: zlEvents },
    ], today, scheduleTo);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`calendar read failed: ${message}`);
    return new Response(`error: calendar read failed: ${message}`, { status: 500 });
  }

  const blocks = scheduleDays.flatMap((d) => d.blocks);
  const wlBlocks = blocks.filter((b) => b.owner === "WL").length;
  const zlBlocks = blocks.filter((b) => b.owner === "ZL").length;
  const clinicDays = rosterDays.filter((d) => d.kind === "clinic").length;
  // Sanity guard: an empty side means access or data went wrong; keep
  // the last good roster/schedule rather than blanking the hub.
  if (wlBlocks === 0 || zlBlocks === 0 || clinicDays === 0) {
    const note = `sanity check failed (WL ${wlBlocks}, ZL ${zlBlocks}, clinic ${clinicDays}); roster/schedule untouched`;
    console.error(note);
    return new Response(note, { status: 500 });
  }

  const roster = {
    syncedAt,
    source: "Inspire Medical Doctor calendar",
    from: today,
    to: rosterTo,
    days: rosterDays,
  };
  const schedule = { syncedAt, from: today, to: scheduleTo, days: scheduleDays };

  const { error: rosterError } = await supabase.rpc("set_familyhub_roster", {
    target_user: USER_ID,
    roster,
  });
  if (rosterError) {
    console.error(`roster write failed: ${rosterError.message}`);
    return new Response(`error: roster write failed: ${rosterError.message}`, { status: 500 });
  }
  const { error: scheduleError } = await supabase.rpc("set_familyhub_schedule", {
    target_user: USER_ID,
    schedule,
  });
  if (scheduleError) {
    console.error(`schedule write failed: ${scheduleError.message}`);
    return new Response(`error: schedule write failed: ${scheduleError.message}`, { status: 500 });
  }

  notes.push(
    `roster ${rosterDays.length} days (${clinicDays} clinic), schedule ${blocks.length} blocks (WL ${wlBlocks}, ZL ${zlBlocks}) ${today}..${scheduleTo}`,
  );
  return new Response(notes.join("; "), { status: 200 });
});
