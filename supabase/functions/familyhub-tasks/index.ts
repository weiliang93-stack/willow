// Supabase Edge Function: the Loh Family Hub's Google Tasks segments —
// "Family tasks" (Home, under Needs you) and "Shopping" (Home, above the
// hub's own shopping list). On demand only, no cron, nothing stored here;
// Google Tasks is the store, so edits in the Google Tasks app and edits in
// the hub are the same list (2-way sync by construction).
//
//   { action: "list" }                              -> both lists
//   { action: "list", list: "family"|"shopping" }   -> one list
//   { action: "add", list?, title, due?, assignee? }-> new task
//   { action: "complete"|"reopen"|"delete", list?, taskId }
//
// `list` defaults to "family". The client names a list by key only; the
// Google list title ("Family" / "Shopping") comes from TASK_LISTS in
// transform.ts, never from the request, so no other list can be reached
// or created. A missing list is created empty, server-side, on first use
// (no seed tasks). Family assignees ride in the title as a "[WL] " /
// "[ZL] " / "[Both] " prefix; Shopping titles are plain, with no assignee
// and no due date. Every action may carry `today`: the user's local date,
// YYYY-MM-DD, accepted when it is a real date within 2 days of the
// server's UTC date, else the Singapore date (same rule as
// personalhub-tasks).
//
// Auth, same pattern as personalhub-tasks / family-calendar: the app calls
// it as the signed-in user (SupaSync.invokeFunction); the Bearer token is
// checked here and the user id must equal WILLOW_USER_ID. The hub login is
// shared by Wei Liang and Zhen Ling, so both use that one account. Keep
// verify_jwt on.
//
// Google credentials are the same ones personalhub-tasks uses (one OAuth
// consent for Wei Liang's own account, scope
// https://www.googleapis.com/auth/tasks): Edge Function secrets
// GTASKS_REFRESH_TOKEN / GTASKS_CLIENT_ID / GTASKS_CLIENT_SECRET if set,
// otherwise the same three names in Supabase Vault, read through
// public.personalhub_tasks_creds() (service_role only). They are held only
// in Supabase, never in the repo, the response or the logs. Until
// credentials exist the function answers
// { connected: false, reason: "not_configured" } and the hub says so.
//
// Safety: adds take a title of 1 to 200 characters (longer is refused, not
// cut), an optional real due date (Family only), and are throttled (1.5 s
// apart, 20 per 10 minutes). complete/reopen/delete resolve the list
// server-side and only ever touch a task in that list; ids are validated;
// only the `status` (and `completed`) fields are ever patched. Titles are
// returned to the signed-in hub only and are never logged.
//
// Deploy: supabase functions deploy familyhub-tasks
// (with transform.ts beside it; keep verify_jwt on)

import { createClient } from "npm:@supabase/supabase-js@2";
import {
  dueTimestamp,
  findTaskList,
  makeAddLimiter,
  normalizeListKey,
  parseNewTaskForList,
  resolveToday,
  selectFamilyTasks,
  TASK_LISTS,
  validId,
  type GList,
  type GTask,
  type ListKey,
} from "./transform.ts";

const USER_ID = Deno.env.get("WILLOW_USER_ID") || "";
const API = "https://tasks.googleapis.com/tasks/v1";
const MAX_PAGES = 10; // 1000 tasks per list is far beyond a household list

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
// Same mechanism (and same Vault RPC) as personalhub-tasks.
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

// Find the named list, creating it empty if it does not exist yet. The
// title always comes from TASK_LISTS, never from the request.
async function ensureList(listKey: ListKey): Promise<GList> {
  const title = TASK_LISTS[listKey];
  const listsRes = await g("/users/@me/lists?maxResults=100");
  if (!listsRes.ok) throw new Error(`lists_failed_${listsRes.status}`);
  const lists: GList[] = ((await listsRes.json()).items ?? []) as GList[];
  const found = findTaskList(lists, title);
  if (found) return found;
  const created = await g("/users/@me/lists", { method: "POST", body: JSON.stringify({ title }) });
  if (created.status === 403) throw new Error("needs_write_scope");
  if (!created.ok) throw new Error(`list_create_failed_${created.status}`);
  const list = (await created.json()) as GList;
  if (!validId(list.id)) throw new Error("list_create_failed_bad_id");
  return list;
}

async function fetchTasks(listId: string): Promise<GTask[]> {
  const tasks: GTask[] = [];
  let pageToken = "";
  for (let page = 0; page < MAX_PAGES; page++) {
    const r = await g(
      `/lists/${encodeURIComponent(listId)}/tasks?showCompleted=true&showHidden=false&maxResults=100${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`,
    );
    if (!r.ok) throw new Error(`tasks_failed_${r.status}`);
    const data = await r.json();
    tasks.push(...((data.items ?? []) as GTask[]));
    pageToken = typeof data.nextPageToken === "string" ? data.nextPageToken : "";
    if (!pageToken) break;
  }
  return tasks;
}

async function listView(listKey: ListKey, today: string) {
  const list = await ensureList(listKey);
  const tasks = await fetchTasks(list.id);
  const { open, completed } = selectFamilyTasks(tasks, today, undefined, listKey);
  return { title: TASK_LISTS[listKey], open, completed };
}

async function toggle(listKey: ListKey, taskId: string, done: boolean): Promise<Response> {
  const list = await ensureList(listKey);
  const path = `/lists/${encodeURIComponent(list.id)}/tasks/${encodeURIComponent(taskId)}`;
  const cur = await g(path);
  if (!cur.ok) return json(cur.status === 404 ? 404 : 502, { error: cur.status === 404 ? "task not found" : "could not read the task" });
  const patch = await g(path, { method: "PATCH", body: JSON.stringify(done ? { status: "completed" } : { status: "needsAction", completed: null }) });
  if (patch.status === 403) return json(403, { error: "needs_write_scope" });
  if (!patch.ok) return json(502, { error: "could not update the task" });
  return json(200, { ok: true, list: listKey, done });
}

async function deleteTask(listKey: ListKey, taskId: string): Promise<Response> {
  const list = await ensureList(listKey);
  const path = `/lists/${encodeURIComponent(list.id)}/tasks/${encodeURIComponent(taskId)}`;
  const res = await g(path, { method: "DELETE" });
  if (res.status === 404) return json(404, { error: "task not found" });
  if (res.status === 403) return json(403, { error: "needs_write_scope" });
  if (!res.ok) return json(502, { error: "could not delete the task" });
  return json(200, { ok: true, list: listKey, deleted: true });
}

async function addTask(listKey: ListKey, storedTitle: string, due: string | null): Promise<Response> {
  const list = await ensureList(listKey);
  const payload: Record<string, string> = { title: storedTitle };
  if (due) payload.due = dueTimestamp(due);
  const res = await g(`/lists/${encodeURIComponent(list.id)}/tasks`, { method: "POST", body: JSON.stringify(payload) });
  if (res.status === 403) return json(403, { error: "needs_write_scope" });
  if (!res.ok) return json(502, { error: "could not add the task" });
  // Only the list key and due date are echoed back; the hub reloads the
  // list itself. The title is never echoed or logged.
  return json(200, { ok: true, list: listKey, due });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return json(401, { error: "missing Authorization header" });
  const { data: authData, error: authError } = await supabase.auth.getUser(token);
  if (authError || !authData?.user || !USER_ID || authData.user.id !== USER_ID) return json(403, { error: "not authorized" });

  if (!(await getCreds())) {
    return json(200, { connected: false, reason: "not_configured", lists: { family: { open: [], completed: [] }, shopping: { open: [], completed: [] } } });
  }

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch (_err) {
    /* empty body means "list" */
  }
  const action = typeof body.action === "string" ? body.action : "list";
  const today = resolveToday(body.today, Date.now());
  const listKey = normalizeListKey(body.list);
  if (!listKey) return json(400, { error: "bad list" });

  try {
    if (action === "list") {
      if (body.list !== undefined && body.list !== null && body.list !== "") {
        return json(200, { connected: true, today, list: listKey, ...(await listView(listKey, today)) });
      }
      const [family, shopping] = await Promise.all([listView("family", today), listView("shopping", today)]);
      return json(200, { connected: true, today, lists: { family, shopping } });
    }
    if (action === "complete" || action === "reopen") {
      if (!validId(body.taskId)) return json(400, { error: "bad task id" });
      return await toggle(listKey, body.taskId, action === "complete");
    }
    if (action === "delete") {
      if (!validId(body.taskId)) return json(400, { error: "bad task id" });
      return await deleteTask(listKey, body.taskId);
    }
    if (action === "add") {
      const parsed = parseNewTaskForList(listKey, body as { title?: unknown; due?: unknown; assignee?: unknown });
      if (!parsed.ok) return json(400, { error: parsed.error });
      if (!allowAdd(Date.now())) return json(429, { error: "too many adds, wait a moment" });
      return await addTask(listKey, parsed.storedTitle, parsed.due);
    }
    return json(400, { error: "unknown action" });
  } catch (err) {
    const code = err instanceof Error ? err.message : "failed";
    console.error(`familyhub-tasks: ${action} failed: ${code}`);
    if (code === "auth_failed") {
      return json(200, { connected: false, reason: "auth_failed", lists: { family: { open: [], completed: [] }, shopping: { open: [], completed: [] } } });
    }
    if (code === "needs_write_scope") return json(403, { error: "needs_write_scope" });
    return json(502, { error: "Google Tasks could not be reached" });
  }
});
