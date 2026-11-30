// Pure helpers for personalhub-tasks. No network, no Deno APIs, so they run
// under `node --experimental-strip-types --test`. Google Tasks stores a due
// date as a date only (midnight UTC), so "due today" is decided on the date
// part and never shifted by a timezone.

export type GList = { id: string; title?: string };
export type GTask = { id: string; title?: string; status?: string; due?: string; deleted?: boolean; hidden?: boolean };
export type TaskItem = { id: string; listId: string; listTitle: string; title: string; due: string; overdueDays: number };

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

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

export function cleanTitle(title: unknown): string {
  const t = typeof title === "string" ? title.replace(/\s+/g, " ").trim() : "";
  return t ? t.slice(0, 200) : "(untitled task)";
}

// A task may be ticked or un-ticked only while it is one the card shows:
// not deleted, and due today or earlier.
export function canToggle(task: GTask | null | undefined, today: string): boolean {
  if (!task || task.deleted) return false;
  const day = dueDay(task.due);
  return day !== "" && day <= today;
}

// Tasks due today or overdue, still open. Overdue ones first (oldest first),
// then today's by list and title. Tasks with no due date are left out.
export function selectDue(lists: { list: GList; tasks: GTask[] }[], today: string, cap = 60): { items: TaskItem[]; truncated: boolean } {
  const items: TaskItem[] = [];
  for (const { list, tasks } of lists) {
    if (!validId(list.id)) continue;
    for (const t of tasks || []) {
      if (!t || !validId(t.id) || t.deleted || t.hidden || t.status === "completed") continue;
      const day = dueDay(t.due);
      if (!day || day > today) continue;
      items.push({ id: t.id, listId: list.id, listTitle: cleanTitle(list.title).replace("(untitled task)", "Tasks"), title: cleanTitle(t.title), due: day, overdueDays: dayNumber(today) - dayNumber(day) });
    }
  }
  items.sort((a, b) => b.overdueDays - a.overdueDays || a.listTitle.localeCompare(b.listTitle) || a.title.localeCompare(b.title));
  return { items: items.slice(0, cap), truncated: items.length > cap };
}

// A real calendar date, YYYY-MM-DD (2026-02-31 is rejected).
export function validDay(day: unknown): day is string {
  if (typeof day !== "string" || !ISO_DAY.test(day)) return false;
  const [y, m, d] = day.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

export const MAX_NEW_TITLE = 200;

// Input check for "add a task". The title is trimmed and its whitespace
// collapsed; empty or over-long titles are refused (never silently cut). The
// due date is optional and defaults to today (Singapore day, passed in).
export function parseNewTask(body: { title?: unknown; due?: unknown }, today: string): { ok: true; title: string; due: string } | { ok: false; error: string } {
  const title = typeof body.title === "string" ? body.title.replace(/\s+/g, " ").trim() : "";
  if (!title) return { ok: false, error: "title required" };
  if (title.length > MAX_NEW_TITLE) return { ok: false, error: "title too long" };
  const due = body.due === undefined || body.due === null || body.due === "" ? today : body.due;
  if (!validDay(due)) return { ok: false, error: "bad due date" };
  return { ok: true, title, due };
}

// Google Tasks keeps a due date as midnight UTC of the date.
export function dueTimestamp(day: string): string {
  return `${day}T00:00:00.000Z`;
}

// Light throttle for creating tasks: at least `gapMs` between adds and at most
// `max` per `windowMs`. Held in memory per function instance, so it is a
// guard against a stuck button or a loop, not a hard quota.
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

// "Today" for the card is the date on the user's own clock, sent by the app as
// YYYY-MM-DD (he is in Japan, UTC+9, until 11 Dec; home is UTC+8). Accepted
// only if it is a real date within 2 days of the server's UTC date, which
// covers every real time zone with room to spare; otherwise (missing, garbage,
// a wildly wrong clock) the Singapore date is used. Never a UTC date.
export function resolveToday(sent: unknown, nowMs: number): string {
  if (validDay(sent) && Math.abs(dayNumber(sent) - dayNumber(utcDay(nowMs))) <= 2) return sent;
  return singaporeDayOf(nowMs);
}
