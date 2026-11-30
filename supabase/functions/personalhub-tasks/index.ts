// Supabase Edge Function: Wei Liang's Google Tasks for the Personal Hub's
// Week tab ("Today's tasks"). On demand only, no cron, nothing stored.
//
//   { action: "list" }                         -> tasks due today or overdue
//   { action: "complete", listId, taskId }     -> mark one of them done
//   { action: "reopen",   listId, taskId }     -> undo a tick
//
// Auth, same pattern as personal-calendar: the app calls it as the signed-in
// user (SupaSync.invokeFunction); the Bearer token is checked here and the
// user id must equal WILLOW_USER_ID (owner only). Keep verify_jwt on.
//
// Google Tasks has no service-account or secret-address route, so this needs
// one OAuth refresh token for his own Google account, stored ONLY in Supabase
// secrets (never in the repo, the response or the logs):
//   GTASKS_REFRESH_TOKEN   refresh token granted with the scope
//                          https://www.googleapis.com/auth/tasks
//                          (listing works with tasks.readonly, ticking needs
//                          the full tasks scope)
//   GTASKS_CLIENT_ID / GTASKS_CLIENT_SECRET  optional; default to the
//                          GMAIL_CLIENT_ID / GMAIL_CLIENT_SECRET OAuth client
//                          the Gmail functions already use
// Until GTASKS_REFRESH_TOKEN exists the function answers
// { connected: false, reason: "not_configured" } and the card says so.
//
// Safety: complete/reopen only act on a task that is currently due today or
// overdue (checked against Google before the write), ids are validated, and
// only the `status` (and `completed`) fields are ever patched. Titles are
// returned to the owner only and are never logged.
//
// Deploy only after the PR is merged and Wei Liang says go:
//   supabase functions deploy personalhub-tasks --project-ref fozipnpmmjmmlthkdplf

import { createClient } from "npm:@supabase/supabase-js@2";
import { canToggle, selectDue, validId, type GList, type GTask } from "./select.ts";

const USER_ID = Deno.env.get("WILLOW_USER_ID") || "";
const REFRESH_TOKEN = (Deno.env.get("GTASKS_REFRESH_TOKEN") || "").trim();
const CLIENT_ID = (Deno.env.get("GTASKS_CLIENT_ID") || Deno.env.get("GMAIL_CLIENT_ID") || "").trim();
const CLIENT_SECRET = (Deno.env.get("GTASKS_CLIENT_SECRET") || Deno.env.get("GMAIL_CLIENT_SECRET") || "").trim();
const API = "https://tasks.googleapis.com/tasks/v1";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...CORS_HEADERS } });
}

function singaporeDay(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Singapore", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

let cached: { token: string; expires: number } | null = null;

async function accessToken(): Promise<string> {
  if (cached && cached.expires > Date.now() + 30_000) return cached.token;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, refresh_token: REFRESH_TOKEN, grant_type: "refresh_token" }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error("auth_failed");
  const data = await res.json();
  if (!data.access_token) throw new Error("auth_failed");
  cached = { token: data.access_token, expires: Date.now() + (Number(data.expires_in) || 3000) * 1000 };
  return cached.token;
}

async function g(path: string, init: RequestInit = {}): Promise<Response> {
  const token = await accessToken();
  return await fetch(`${API}${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers || {}) }, signal: AbortSignal.timeout(8000) });
}

async function listDue(today: string) {
  const listsRes = await g("/users/@me/lists?maxResults=100");
  if (!listsRes.ok) throw new Error(`lists_failed_${listsRes.status}`);
  const lists: GList[] = ((await listsRes.json()).items ?? []) as GList[];
  // Due dates are stored as midnight UTC of the date, so dueMax of the end of
  // today's date UTC includes everything due today or earlier.
  const dueMax = encodeURIComponent(`${today}T23:59:59.999Z`);
  const withTasks = await Promise.all(
    lists
      .filter((l) => validId(l.id))
      .map(async (list) => {
        const r = await g(`/lists/${encodeURIComponent(list.id)}/tasks?showCompleted=false&showHidden=false&dueMax=${dueMax}&maxResults=100`);
        if (!r.ok) throw new Error(`tasks_failed_${r.status}`);
        return { list, tasks: ((await r.json()).items ?? []) as GTask[] };
      }),
  );
  return { ...selectDue(withTasks, today), lists: lists.length };
}

async function toggle(listId: string, taskId: string, done: boolean, today: string): Promise<Response> {
  const path = `/lists/${encodeURIComponent(listId)}/tasks/${encodeURIComponent(taskId)}`;
  const cur = await g(path);
  if (!cur.ok) return json(cur.status === 404 ? 404 : 502, { error: cur.status === 404 ? "task not found" : "could not read the task" });
  if (!canToggle((await cur.json()) as GTask, today)) return json(409, { error: "only tasks due today or overdue can be changed here" });
  const patch = await g(path, { method: "PATCH", body: JSON.stringify(done ? { status: "completed" } : { status: "needsAction", completed: null }) });
  if (patch.status === 403) return json(403, { error: "needs_write_scope" });
  if (!patch.ok) return json(502, { error: "could not update the task" });
  return json(200, { ok: true, done });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return json(401, { error: "missing Authorization header" });
  const { data: authData, error: authError } = await supabase.auth.getUser(token);
  if (authError || !authData?.user || !USER_ID || authData.user.id !== USER_ID) return json(403, { error: "not authorized" });

  if (!REFRESH_TOKEN || !CLIENT_ID || !CLIENT_SECRET) return json(200, { connected: false, reason: "not_configured", tasks: [] });

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch (_err) {
    /* empty body means "list" */
  }
  const action = typeof body.action === "string" ? body.action : "list";
  const today = singaporeDay();

  try {
    if (action === "list") {
      const { items, truncated, lists } = await listDue(today);
      return json(200, { connected: true, today, tasks: items, truncated, lists });
    }
    if (action === "complete" || action === "reopen") {
      if (!validId(body.listId) || !validId(body.taskId)) return json(400, { error: "bad task id" });
      return await toggle(body.listId, body.taskId, action === "complete", today);
    }
    return json(400, { error: "unknown action" });
  } catch (err) {
    const code = err instanceof Error ? err.message : "failed";
    console.error(`personalhub-tasks: ${action} failed: ${code}`);
    if (code === "auth_failed") return json(200, { connected: false, reason: "auth_failed", tasks: [] });
    return json(502, { error: "Google Tasks could not be reached" });
  }
});
