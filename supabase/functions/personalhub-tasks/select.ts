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
