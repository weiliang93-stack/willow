// Pure helpers for familyhub-tasks. No network, no Deno APIs, so they run
// under `node --experimental-strip-types --test`. Google Tasks stores a due
// date as a date only (midnight UTC), so "overdue" is decided on the date
// part and never shifted by a timezone.
//
// The assignee lives in the task title as a prefix — "[WL] …", "[ZL] …" or
// "[Both] …" — so it survives in Google Tasks itself and parses back here
// and in the hub. A task with no prefix (added directly in Google Tasks)
// reads as "Both".

export type GList = { id: string; title?: string };
export type GTask = {
  id: string;
  title?: string;
  status?: string;
  due?: string;
  created?: string;
  updated?: string;
  completed?: string;
  deleted?: boolean;
  hidden?: boolean;
};
export type Assignee = "WL" | "ZL" | "Both";
export type ListKey = "family" | "shopping";
export type FamilyTaskItem = {
  id: string;
  title: string;
  assignee: Assignee | null;
  due: string | null;
  overdueDays: number;
  created: string | null;
  completed: string | null;
};

export const FAMILY_LIST_TITLE = "Family";
export const SHOPPING_LIST_TITLE = "Shopping";
// The only two Google Tasks lists this function may touch. The client
// names a list by key; the title is never taken from the request, so a
// caller cannot create or reach an arbitrary list.
export const TASK_LISTS: Record<ListKey, string> = {
  family: FAMILY_LIST_TITLE,
  shopping: SHOPPING_LIST_TITLE,
};
export const MAX_NEW_TITLE = 200;
export const COMPLETED_CAP = 20;

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const ASSIGNEE_PREFIX = /^\[(WL|ZL|Both)\]\s*/i;

export function dueDay(due: unknown): string {
  const day = typeof due === "string" ? due.slice(0, 10) : "";
  return ISO_DAY.test(day) ? day : "";
}

export function dayNumber(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}

// Google ids are URL-safe base64-ish; anything else never reaches a URL.
export function validId(id: unknown): id is string {
  return typeof id === "string" && /^[A-Za-z0-9_-]{1,200}$/.test(id);
}

export function normalizeAssignee(value: unknown): Assignee | null {
  if (value === undefined || value === null || value === "") return "Both";
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  if (v === "wl") return "WL";
  if (v === "zl") return "ZL";
  if (v === "both") return "Both";
  return null;
}

export function formatFamilyTaskTitle(title: string, assignee: Assignee): string {
  const clean = String(title || "").replace(/\s+/g, " ").trim();
  return `[${assignee}] ${clean}`;
}

export function parseFamilyTaskTitle(raw: unknown): { assignee: Assignee; title: string } {
  const text = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  const match = text.match(ASSIGNEE_PREFIX);
  if (!match) return { assignee: "Both", title: text || "(untitled task)" };
  const assignee = normalizeAssignee(match[1]) || "Both";
  const title = text.slice(match[0].length).trim();
  return { assignee, title: title || "(untitled task)" };
}

export function normalizeListKey(value: unknown): ListKey | null {
  if (value === undefined || value === null || value === "") return "family";
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  if (v === "family") return "family";
  if (v === "shopping") return "shopping";
  return null;
}

// A list this function touches, matched by title (trimmed,
// case-insensitive; an exact-case match wins if there are several).
export function findTaskList(lists: GList[], title: string): GList | null {
  const usable = (lists || []).filter((l) => l && validId(l.id));
  return (
    usable.find((l) => String(l.title || "").trim() === title) ||
    usable.find((l) => String(l.title || "").trim().toLowerCase() === title.toLowerCase()) ||
    null
  );
}

export function findFamilyList(lists: GList[]): GList | null {
  return findTaskList(lists, FAMILY_LIST_TITLE);
}

function stamp(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

function toItem(task: GTask, today: string, listKey: ListKey): FamilyTaskItem {
  // Shopping items are plain titles: no assignee prefix is read or shown.
  const parsed = listKey === "family"
    ? parseFamilyTaskTitle(task.title)
    : { assignee: null, title: String(task.title || "").replace(/\s+/g, " ").trim() || "(untitled task)" };
  const { assignee, title } = parsed;
  const due = dueDay(task.due) || null;
  return {
    id: task.id,
    title,
    assignee,
    due,
    overdueDays: due && due < today ? dayNumber(today) - dayNumber(due) : 0,
    created: stamp(task.created),
    completed: stamp(task.completed),
  };
}

// Open tasks: overdue first, then by due date, then by when they were
// created; tasks with no due date sit after the dated ones, oldest first.
// Completed tasks: most recently completed first, capped.
export function selectFamilyTasks(
  tasks: GTask[],
  today: string,
  completedCap = COMPLETED_CAP,
  listKey: ListKey = "family",
): { open: FamilyTaskItem[]; completed: FamilyTaskItem[] } {
  const open: FamilyTaskItem[] = [];
  const completed: FamilyTaskItem[] = [];
  for (const t of tasks || []) {
    if (!t || !validId(t.id) || t.deleted || t.hidden) continue;
    if (t.status === "completed") completed.push(toItem(t, today, listKey));
    else open.push(toItem(t, today, listKey));
  }
  open.sort((a, b) => {
    if (a.due && b.due && a.due !== b.due) return a.due < b.due ? -1 : 1;
    if (a.due && !b.due) return -1;
    if (!a.due && b.due) return 1;
    const ca = a.created || "";
    const cb = b.created || "";
    if (ca !== cb) return ca < cb ? -1 : 1;
    return a.title.localeCompare(b.title);
  });
  completed.sort((a, b) => {
    const ca = a.completed || a.created || "";
    const cb = b.completed || b.created || "";
    if (ca !== cb) return ca > cb ? -1 : 1;
    return a.title.localeCompare(b.title);
  });
  return { open, completed: completed.slice(0, completedCap) };
}

// A real calendar date, YYYY-MM-DD (2026-02-31 is rejected).
export function validDay(day: unknown): day is string {
  if (typeof day !== "string" || !ISO_DAY.test(day)) return false;
  const [y, m, d] = day.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

// Input check for "add a family task". The title is trimmed and its
// whitespace collapsed; empty or over-long titles are refused (never
// silently cut). The due date is optional — no date means no date, unlike
// the Personal Hub card, which defaults to today. A title the user typed
// with an assignee prefix of its own is re-prefixed with the chosen
// assignee, so the stored title carries exactly one prefix.
export function parseNewFamilyTask(
  body: { title?: unknown; due?: unknown; assignee?: unknown },
): { ok: true; title: string; storedTitle: string; assignee: Assignee; due: string | null } | { ok: false; error: string } {
  const raw = typeof body.title === "string" ? body.title.replace(/\s+/g, " ").trim() : "";
  const title = raw.replace(ASSIGNEE_PREFIX, "").trim();
  if (!title) return { ok: false, error: "title required" };
  if (title.length > MAX_NEW_TITLE) return { ok: false, error: "title too long" };
  const assignee = normalizeAssignee(body.assignee);
  if (!assignee) return { ok: false, error: "bad assignee" };
  const due = body.due === undefined || body.due === null || body.due === "" ? null : body.due;
  if (due !== null && !validDay(due)) return { ok: false, error: "bad due date" };
  return { ok: true, title, storedTitle: formatFamilyTaskTitle(title, assignee), assignee, due };
}

// Add-input check for either list. Shopping takes a plain title only:
// any assignee or due date sent with it is ignored, never stored.
export function parseNewTaskForList(
  listKey: ListKey,
  body: { title?: unknown; due?: unknown; assignee?: unknown },
): { ok: true; title: string; storedTitle: string; assignee: Assignee | null; due: string | null } | { ok: false; error: string } {
  if (listKey === "family") return parseNewFamilyTask(body);
  const title = typeof body.title === "string" ? body.title.replace(/\s+/g, " ").trim() : "";
  if (!title) return { ok: false, error: "title required" };
  if (title.length > MAX_NEW_TITLE) return { ok: false, error: "title too long" };
  return { ok: true, title, storedTitle: title, assignee: null, due: null };
}

// Google Tasks keeps a due date as midnight UTC of the date.
export function dueTimestamp(day: string): string {
  return `${day}T00:00:00.000Z`;
}

// Light throttle for creating tasks: at least `gapMs` between adds and at
// most `max` per `windowMs`. Held in memory per function instance, so it
// is a guard against a stuck button or a loop, not a hard quota. Same
// shape as personalhub-tasks.
export function makeAddLimiter(max = 20, windowMs = 600_000, gapMs = 1500) {
  let stamps: number[] = [];
  return function allow(now: number): boolean {
    stamps = stamps.filter((t) => now - t < windowMs);
    if (stamps.length >= max) return false;
    if (stamps.length && now - stamps[stamps.length - 1] < gapMs) return false;
    stamps.push(now);
    return true;
  };
}

export function utcDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

// Fallback when the app sends no date: the calendar date in Singapore (home).
export function singaporeDayOf(ms: number): string {
  return new Date(ms + 8 * 3600_000).toISOString().slice(0, 10);
}

// "Today" is the date on the user's own clock, sent by the app as
// YYYY-MM-DD. Accepted only if it is a real date within 2 days of the
// server's UTC date, which covers every real time zone with room to
// spare; otherwise (missing, garbage, a wildly wrong clock) the Singapore
// date is used. Never a UTC date. Same rule as personalhub-tasks.
export function resolveToday(sent: unknown, nowMs: number): string {
  if (validDay(sent) && Math.abs(dayNumber(sent) - dayNumber(utcDay(nowMs))) <= 2) return sent;
  return singaporeDayOf(nowMs);
}
