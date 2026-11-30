// Supabase Edge Function: Wei Liang's Google Tasks for the Personal Hub's
// Week tab ("Today's tasks"). On demand only, no cron, nothing stored.
//
//   { action: "list" }                         -> tasks due today or overdue
//   { action: "complete", listId, taskId }     -> mark one of them done
//   { action: "reopen",   listId, taskId }     -> undo a tick
//   { action: "add", title, due? }             -> new task in his default list
//                                                 (due is YYYY-MM-DD, default today)
// Every action may carry `today`: the user's local date, YYYY-MM-DD. It is used
// when it is a real date within 2 days of the server's UTC date, else the
// Singapore date. "Due today or overdue" compares the date part of Google's
// due (midnight UTC of the date) with it, never a time-zone conversion.
//
// Auth, same pattern as personal-calendar: the app calls it as the signed-in
// user (SupaSync.invokeFunction); the Bearer token is checked here and the
// user id must equal WILLOW_USER_ID (owner only). Keep verify_jwt on.
//
// Google Tasks has no service-account or secret-address route, so this needs
// one OAuth refresh token for his own Google account (scope
// https://www.googleapis.com/auth/tasks, from his own OAuth client, not the
// Gmail one). It is held only in Supabase, never in the repo, the response or
// the logs: Edge Function secrets GTASKS_REFRESH_TOKEN / GTASKS_CLIENT_ID /
// GTASKS_CLIENT_SECRET if set, otherwise the same three names in Supabase
// Vault, read through public.personalhub_tasks_creds() (service_role only,
// shared/personalhub-tasks-vault.sql). Until credentials exist the function
// answers { connected: false, reason: "not_configured" } and the card says so.
//
// Safety: add is owner-only, takes a title of 1 to 200 characters (longer is
// refused, not cut) and an optional real date, and is throttled (1.5 s apart,
// 20 per 10 minutes). complete/reopen only act on a task that is currently due today or
// overdue (checked against Google before the write), ids are validated, and
// only the `status` (and `completed`) fields are ever patched. Titles are
// returned to the owner only and are never logged.
//
// Deploy: supabase functions deploy personalhub-tasks --project-ref fozipnpmmjmmlthkdplf

import { createClient } from "npm:@supabase/supabase-js@2";
import { canToggle, dueTimestamp, makeAddLimiter, parseNewTask, resolveToday, selectDue, validId, type GList, type GTask } from "./select.ts";

const USER_ID = Deno.env.get("WILLOW_USER_ID") || "";
const API = "https://tasks.googleapis.com/tasks/v1";
const MAX_PAGES = 10; // 1000 open tasks per list is far beyond what he has

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...CORS_HEADERS } });
}

type Creds = { refreshToken: string; clientId: string; clientSecret: string };
let creds: Creds | null = null;

// Env secrets first, then Supabase Vault. Only a complete set is cached.
async function getCreds(): Promise<Creds | null> {
  if (creds) return creds;
  const found: Record<string, string> = {};
  for (const name of ["GTASKS_REFRESH_TOKEN", "GTASKS_CLIENT_ID", "GTASKS_CLIENT_SECRET"]) {
    const v = (Deno.env.get(name) || "").trim();
    if (v) found[name] = v;
  }
  if (Object.keys(found).length < 3) {
    const { data, error } = await supabase.rpc("personalhub_tasks_creds");
    if (!error && Array.isArray(data)) {
      for (const row of data as { name: string; value: string }[]) if (!found[row.name] && row.value) found[row.name] = String(row.value).trim();
    }
  }
  if (!found.GTASKS_REFRESH_TOKEN || !found.GTASKS_CLIENT_ID || !found.GTASKS_CLIENT_SECRET) return null;
  creds = { refreshToken: found.GTASKS_REFRESH_TOKEN, clientId: found.GTASKS_CLIENT_ID, clientSecret: found.GTASKS_CLIENT_SECRET };
  return creds;
}

const allowAdd = makeAddLimiter();

let cached: { token: string; expires: number } | null = null;

async function accessToken(): Promise<string> {
  if (cached && cached.expires > Date.now() + 30_000) return cached.token;
  const c = await getCreds();
  if (!c) throw new Error("auth_failed");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, refresh_token: c.refreshToken, grant_type: "refresh_token" }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    creds = null; // re-read after a rotation
    throw new Error("auth_failed");
  }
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
  // No dueMax filter on purpose: Google applies it to the due date in a way
  // that drops tasks due on the cut-off day itself (a dueMax of the end of
  // 1 Dec returned none of the tasks due 1 Dec, which made the card say
  // "Nothing due today"). Fetch every open task and compare the DATE PART of
  // `due` (stored as midnight UTC of the date) with the user's date in selectDue.
  const withTasks = await Promise.all(
    lists
      .filter((l) => validId(l.id))
      .map(async (list) => {
        const tasks: GTask[] = [];
        let pageToken = "";
        for (let page = 0; page < MAX_PAGES; page++) {
          const r = await g(`/lists/${encodeURIComponent(list.id)}/tasks?showCompleted=false&showHidden=false&maxResults=100${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`);
          if (!r.ok) throw new Error(`tasks_failed_${r.status}`);
          const data = await r.json();
          tasks.push(...((data.items ?? []) as GTask[]));
          pageToken = typeof data.nextPageToken === "string" ? data.nextPageToken : "";
          if (!pageToken) break;
        }
        return { list, tasks };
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

async function addTask(title: string, due: string, today: string): Promise<Response> {
  const res = await g("/lists/@default/tasks", { method: "POST", body: JSON.stringify({ title, due: dueTimestamp(due) }) });
  if (res.status === 403) return json(403, { error: "needs_write_scope" });
  if (!res.ok) return json(502, { error: "could not add the task" });
  // Only the due date is echoed back; the card reloads the list itself.
  return json(200, { ok: true, due, shown: due <= today });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return json(401, { error: "missing Authorization header" });
  const { data: authData, error: authError } = await supabase.auth.getUser(token);
  if (authError || !authData?.user || !USER_ID || authData.user.id !== USER_ID) return json(403, { error: "not authorized" });

  if (!(await getCreds())) return json(200, { connected: false, reason: "not_configured", tasks: [] });

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch (_err) {
    /* empty body means "list" */
  }
  const action = typeof body.action === "string" ? body.action : "list";
  const today = resolveToday(body.today, Date.now());

  try {
    if (action === "list") {
      const { items, truncated, lists } = await listDue(today);
      return json(200, { connected: true, today, tasks: items, truncated, lists });
    }
    if (action === "complete" || action === "reopen") {
      if (!validId(body.listId) || !validId(body.taskId)) return json(400, { error: "bad task id" });
      return await toggle(body.listId, body.taskId, action === "complete", today);
    }
    if (action === "add") {
      const parsed = parseNewTask(body as { title?: unknown; due?: unknown }, today);
      if (!parsed.ok) return json(400, { error: parsed.error });
      if (!allowAdd(Date.now())) return json(429, { error: "too many adds, wait a moment" });
      return await addTask(parsed.title, parsed.due, today);
    }
    return json(400, { error: "unknown action" });
  } catch (err) {
    const code = err instanceof Error ? err.message : "failed";
    console.error(`personalhub-tasks: ${action} failed: ${code}`);
    if (code === "auth_failed") return json(200, { connected: false, reason: "auth_failed", tasks: [] });
    return json(502, { error: "Google Tasks could not be reached" });
  }
});
