// Air Doctor booking notices -> bookings. Pure functions: no network, no DB.
//
// Privacy: a notice contains the patient's details. Nothing here keeps them.
// The only things ever extracted are the reference number (from the subject),
// the visit date and time (one fixed line), and a status. The output records
// have exactly the fields of the Air Doctor tracker's booking and no free text.
// Invoices, payments and guarantees of payment are never booking notices and
// are rejected by subject before any body is read.
//
// Notice subjects (Air Doctor's own, one reference per notice):
//   "You have a scheduled appointment (ref #N)"            scheduled
//   "New appointment request: Review & Approve (ref #N)"   request (not yet a booking)
//   "The appointment request was canceled (ref #N)"        cancelled
//   "Your appointment has been canceled (ref #N)"          cancelled
// "changed" has no real example yet: a subject saying rescheduled / changed /
// updated / modified is treated like a scheduled notice with a new time.
// "Please confirm the visit took place", "Guarantee of Payment" and payment
// mails are ignored.

export type NoticeKind = "request" | "scheduled" | "changed" | "cancelled";
export type Notice = { kind: NoticeKind; ref: string };
export type Visit = { date: string; time: string };
export type Outcome = { ref: string; status: "active" | "cancelled"; date: string; time: string; at: number };
export type Booking = {
  ref: string;
  date?: string;
  time?: string;
  covered?: boolean;
  steps?: Record<string, string>;
  status?: "cancelled";
  src?: "email";
  deleted?: boolean;
  updatedAt: string;
};

const SUBJECT_REF = /\(\s*ref\s*#?\s*(\d{5,8})\s*\)\s*$/i;

export function classifySubject(subject: string): Notice | null {
  const s = String(subject || "").trim();
  const m = SUBJECT_REF.exec(s);
  if (!m) return null;
  const head = s.slice(0, m.index).trim();
  if (/invoice|payment|guarantee|receipt|remittance/i.test(head)) return null;
  if (/^please confirm the visit/i.test(head)) return null;
  const ref = m[1];
  if (/cancel/i.test(head)) return { kind: "cancelled", ref };
  if (/^new appointment request/i.test(head)) return { kind: "request", ref };
  if (/reschedul|\b(changed|updated|modified)\b/i.test(head)) return { kind: "changed", ref };
  if (/^you have a scheduled appointment/i.test(head)) return { kind: "scheduled", ref };
  return null;
}

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

function validDate(y: number, m: number, d: number): boolean {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

// Reads "Appointment details (ref #N)" followed by one line like
//   "Clinic visit, Sunday, 12/6/26, 2:00 PM"
// (month/day/year, as Air Doctor writes it). The weekday is checked against the
// date, which also settles day-first versus month-first. Anything else, or a
// reference that differs from the subject's, gives null. Nothing else in the
// body is read.
export function parseVisit(text: string, ref: string): Visit | null {
  const marker = new RegExp(`Appointment\\s+details\\s*\\(\\s*ref\\s*#?\\s*${ref}\\s*\\)`, "i");
  const at = marker.exec(text);
  if (!at) return null;
  const rest = text.slice(at.index + at[0].length, at.index + at[0].length + 300);
  const line = /^\s*[A-Za-z][A-Za-z ]{1,40}?\s*,\s*(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\s*,\s*(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})\s*,\s*(\d{1,2}):(\d{2})\s*(AM|PM)\b/i.exec(rest);
  if (!line) return null;
  const weekday = line[1].toLowerCase();
  const a = Number(line[2]);
  const b = Number(line[3]);
  let year = Number(line[4]);
  if (year < 100) year += 2000;
  const pick = [[a, b], [b, a]].find(([m, d]) => validDate(year, m, d) && WEEKDAYS[new Date(Date.UTC(year, m - 1, d)).getUTCDay()] === weekday);
  if (!pick) return null;
  let hour = Number(line[5]) % 12;
  if (/pm/i.test(line[7])) hour += 12;
  const minute = Number(line[6]);
  if (Number(line[5]) < 1 || Number(line[5]) > 12 || minute > 59) return null;
  const [month, day] = pick;
  const pad = (n: number) => String(n).padStart(2, "0");
  return { date: `${year}-${pad(month)}-${pad(day)}`, time: `${pad(hour)}:${pad(minute)}` };
}

// The latest notice per reference that decides the booking: cancelled wins if it
// is the newest; otherwise the newest scheduled/changed notice with a readable
// visit line. `visit` is called only for the notice that needs its body read.
export type Seen = { id: string; at: number; notice: Notice };

export function pickLatest(seen: Seen[]): Map<string, Seen[]> {
  const byRef = new Map<string, Seen[]>();
  for (const s of seen) {
    if (s.notice.kind === "request") continue;
    const list = byRef.get(s.notice.ref) ?? [];
    list.push(s);
    byRef.set(s.notice.ref, list);
  }
  for (const list of byRef.values()) list.sort((x, y) => y.at - x.at);
  return byRef;
}

export async function decide(seen: Seen[], visit: (id: string, ref: string) => Promise<Visit | null>): Promise<Outcome[]> {
  const out: Outcome[] = [];
  for (const [ref, list] of pickLatest(seen)) {
    if (list[0].notice.kind === "cancelled") {
      out.push({ ref, status: "cancelled", date: "", time: "", at: list[0].at });
      continue;
    }
    for (const s of list) {
      if (s.notice.kind === "cancelled") break; // an older live notice behind a newer cancel can't happen; stop at any cancel
      const v = await visit(s.id, ref);
      if (v) {
        out.push({ ref, status: "active", date: v.date, time: v.time, at: s.at });
        break;
      }
    }
  }
  return out;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const REF = /^\d{5,8}$/;

export type Counts = { created: number; changed: number; cancelled: number; skipped: number };

// Applies outcomes to the stored bookings and returns the new `bookings` object
// (the only path the function writes). Rules:
//  - a deleted booking stays deleted;
//  - a booking whose updatedAt is not older than the notice is left alone (the
//    owner edited it after the notice, or this function already applied it);
//  - an unknown reference is created only from a scheduled/changed notice, and a
//    cancel for an unknown reference writes nothing;
//  - an existing booking keeps its steps and "covered" flag; only date, time,
//    status and updatedAt change, and src "email" is set only on creation.
export function mergeBookings(existing: Record<string, Booking> | undefined, outcomes: Outcome[], nowISO: string): { bookings: Record<string, Booking>; counts: Counts; changed: boolean } {
  const bookings: Record<string, Booking> = { ...(existing && typeof existing === "object" ? existing : {}) };
  const counts: Counts = { created: 0, changed: 0, cancelled: 0, skipped: 0 };
  for (const o of outcomes) {
    if (!REF.test(o.ref)) { counts.skipped++; continue; }
    const cur = bookings[o.ref];
    const atISO = new Date(o.at).toISOString();
    if (cur?.deleted) { counts.skipped++; continue; }
    if (cur && (cur.updatedAt || "") >= atISO) { counts.skipped++; continue; }
    if (o.status === "cancelled") {
      if (!cur || cur.status === "cancelled") { counts.skipped++; continue; }
      bookings[o.ref] = { ...cur, status: "cancelled", updatedAt: nowISO };
      counts.cancelled++;
      continue;
    }
    if (!ISO.test(o.date) || (o.time && !TIME.test(o.time))) { counts.skipped++; continue; }
    if (!cur) {
      bookings[o.ref] = { ref: o.ref, date: o.date, time: o.time, covered: false, steps: {}, src: "email", updatedAt: nowISO };
      counts.created++;
      continue;
    }
    if (cur.status !== "cancelled" && cur.date === o.date && (cur.time || "") === o.time) { counts.skipped++; continue; }
    const next: Booking = { ...cur, date: o.date, time: o.time, updatedAt: nowISO };
    delete next.status;
    bookings[o.ref] = next;
    counts.changed++;
  }
  return { bookings, counts, changed: counts.created + counts.changed + counts.cancelled > 0 };
}
