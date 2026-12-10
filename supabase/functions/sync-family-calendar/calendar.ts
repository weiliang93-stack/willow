// Pure transform logic for sync-family-calendar. No I/O here so the
// declined/dedupe/kind/edit decisions are unit-testable (calendar.test.ts).
// Mirrors the daily agent sync procedure in family-hub/HANDOVER.md and
// tagScheduleTitle/stripScheduleTitle in family-hub/logic.js.

export interface GCalDateTime {
  date?: string;
  dateTime?: string;
  timeZone?: string;
}

export interface GCalAttendee {
  email?: string;
  self?: boolean;
  responseStatus?: string;
}

export interface GCalEvent {
  id?: string;
  summary?: string;
  status?: string;
  description?: string;
  recurringEventId?: string;
  recurrence?: string[];
  start?: GCalDateTime;
  end?: GCalDateTime;
  attendees?: GCalAttendee[];
}

export type Owner = "WL" | "ZL";

export interface ScheduleBlock {
  owner: Owner;
  kind: string;
  title: string;
  start: string | null;
  end: string | null;
  allDay: boolean;
}

export interface EditRequest {
  id: string;
  createdAt?: string;
  type: "edit" | "cancel" | "add";
  eventTitle: string;
  eventDate: string;
  eventStart?: string | null;
  eventEnd?: string | null;
  owner: "WL" | "ZL" | "Family";
  newTitle?: string;
  newDate?: string;
  newTime?: string;
  newEndTime?: string;
  note?: string;
  status: string;
  reason?: string;
  [key: string]: unknown;
}

const TZ = "Asia/Singapore";

// --- date helpers (all hub dates are Asia/Singapore calendar dates) ---

export function sgtDateOf(instant: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}

export function sgtTimeOf(instant: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(instant);
  return parts === "24:00" ? "00:00" : parts;
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T12:00:00Z`);
  const b = Date.parse(`${toIso}T12:00:00Z`);
  return Math.round((b - a) / 86400000);
}

// SGT is UTC+8 year-round, so a wall-clock SGT datetime is a fixed offset.
export function sgtDateTimeIso(date: string, time: string): string {
  return `${date}T${time}:00+08:00`;
}

function minutesOf(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

function timeOfMinutes(total: number): string {
  const wrapped = ((total % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

// --- title handling (mirror of logic.js) ---

export function tagScheduleTitle(title: string): string {
  const text = String(title || "");
  if (/parkway.*telemed|telemed.*parkway/i.test(text)) return "telemed";
  if (/\bFHG\b.*\bTM\b|fullerton/i.test(text)) return "telemed";
  if (/\bWC\b.*\bTM\b|whitecoat/i.test(text)) return "telemed";
  if (/telemedicine|telemed/i.test(text)) return "telemed";
  if (/clinic meeting/i.test(text)) return "work";
  if (/mob manning|reservist/i.test(text)) return "work";
  if (/inspire.*cover|cover.*inspire/i.test(text)) return "cover";
  if (/inspire medical|clinic at inspire/i.test(text)) return "clinic";
  if (/family|zhen|anya|anna|wife|play date|o&g|antenatal/i.test(text)) return "family";
  if (/badminton|open house|birthday party|lunch|dinner|gathering|\bparty\b/i.test(text)) return "out";
  if (/meeting|conference|course|training|workshop/i.test(text)) return "work";
  return "other";
}

export function stripScheduleTitle(title: string): string {
  let text = String(title || "");
  text = text.replace(
    /\b(?:booking\s*(?:ref(?:erence)?|code|id)|ref(?:erence)?|confirmation(?:\s*(?:code|no\.?|number))?|pnr|code)(?![A-Za-z])\s*[:#]?\s*[A-Za-z0-9][A-Za-z0-9-]{3,}\b/gi,
    " ",
  );
  text = text.replace(/\+\d{1,3}[\s-]?\d{4}[\s-]?\d{4}\b/g, " ");
  text = text.replace(/\b[689]\d{3}[\s-]?\d{4}\b/g, " ");
  text = text.replace(/\b(?=[A-Z0-9-]{6,}\b)(?=[A-Z0-9-]*\d)(?=[A-Z0-9-]*[A-Z])[A-Z0-9][A-Z0-9-]*\b/g, " ");
  text = text.replace(/\b\d{7,}\b/g, " ");
  return text
    .replace(/\(\s*\)|\[\s*\]/g, " ")
    .replace(/\s*[-–—:]\s*$/, "")
    .replace(/^\s*[-–—:]\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
}

// --- event filtering ---

export function isCancelled(event: GCalEvent): boolean {
  return String(event.status || "").toLowerCase() === "cancelled";
}

// Declined rule (10 Dec 2026): drop when the calendar owner's own
// attendee entry declined. `self` marks the entry for the calendar the
// event copy lives on; the owner email match covers copies where self
// is absent. Accepted/tentative/needsAction/no-entry all stay.
export function ownerDeclined(event: GCalEvent, ownerEmail: string): boolean {
  for (const attendee of event.attendees || []) {
    const isOwner = attendee.self === true ||
      (ownerEmail && String(attendee.email || "").toLowerCase() === ownerEmail.toLowerCase());
    if (isOwner && String(attendee.responseStatus || "").toLowerCase() === "declined") {
      return true;
    }
  }
  return false;
}

// --- roster (Inspire calendar, read-only) ---

const ROSTER_KINDS: Record<string, string> = {
  "WL": "clinic",
  "WL COVER": "cover",
  "WL OVERSEAS": "overseas",
};

export function buildRosterDays(
  events: GCalEvent[],
  from: string,
  to: string,
): { date: string; kind: string }[] {
  const byDate = new Map<string, string>();
  for (const event of events) {
    if (isCancelled(event)) continue;
    const kind = ROSTER_KINDS[String(event.summary || "").trim()];
    if (!kind) continue;
    const startDate = event.start?.date;
    if (!startDate) continue; // roster entries are all-day only
    const endExclusive = event.end?.date || addDays(startDate, 1);
    for (let date = startDate; date < endExclusive; date = addDays(date, 1)) {
      if (date < from || date > to) continue;
      // One kind per date; a later duplicate never replaces the first.
      if (!byDate.has(date)) byDate.set(date, kind);
    }
  }
  return [...byDate.entries()]
    .map(([date, kind]) => ({ date, kind }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

// --- schedule blocks ---

function eventBlocks(
  event: GCalEvent,
  owner: Owner,
  from: string,
  to: string,
): { date: string; block: ScheduleBlock }[] {
  const title = stripScheduleTitle(event.summary || "");
  if (!title) return [];
  const kind = tagScheduleTitle(title);
  const out: { date: string; block: ScheduleBlock }[] = [];
  const push = (date: string, start: string | null, end: string | null, allDay: boolean) => {
    if (date < from || date > to) return;
    out.push({ date, block: { owner, kind, title, start, end, allDay } });
  };

  if (event.start?.date) {
    const endExclusive = event.end?.date || addDays(event.start.date, 1);
    for (let date = event.start.date; date < endExclusive; date = addDays(date, 1)) {
      push(date, null, null, true);
    }
    return out;
  }
  if (!event.start?.dateTime) return out;
  const startInstant = new Date(event.start.dateTime);
  const endInstant = event.end?.dateTime
    ? new Date(event.end.dateTime)
    : new Date(startInstant.getTime() + 3600000);
  const startDate = sgtDateOf(startInstant);
  const startTime = sgtTimeOf(startInstant);
  // An end exactly at SGT midnight belongs to the previous day.
  const endDateRaw = sgtDateOf(endInstant);
  const endTimeRaw = sgtTimeOf(endInstant);
  const endsAtMidnight = endTimeRaw === "00:00" && endInstant.getTime() > startInstant.getTime();
  const endDate = endsAtMidnight ? addDays(endDateRaw, -1) : endDateRaw;
  const endTime = endsAtMidnight ? null : endTimeRaw;

  if (startDate === endDate) {
    push(startDate, startTime, endTime, false);
    return out;
  }
  // Multi-day timed event: one block per date covered.
  push(startDate, startTime, null, false);
  for (let date = addDays(startDate, 1); date < endDate; date = addDays(date, 1)) {
    push(date, null, null, true);
  }
  push(endDate, null, endTime, false);
  return out;
}

export function buildScheduleDays(
  sources: { owner: Owner; ownerEmail: string; events: GCalEvent[] }[],
  from: string,
  to: string,
): { date: string; blocks: ScheduleBlock[] }[] {
  const byDate = new Map<string, ScheduleBlock[]>();
  const seen = new Set<string>();
  // WL first so a ZL block duplicating a WL block (same title+start+end
  // on the same date) drops out and the WL copy stays.
  const ordered = [...sources].sort((a, b) => a.owner.localeCompare(b.owner));
  for (const source of ordered) {
    for (const event of source.events) {
      if (isCancelled(event)) continue;
      if (ownerDeclined(event, source.ownerEmail)) continue;
      for (const { date, block } of eventBlocks(event, source.owner, from, to)) {
        const exactKey = `${date}|${block.owner}|${block.title.toLowerCase()}|${block.start || ""}|${block.end || ""}`;
        if (seen.has(exactKey)) continue;
        if (block.owner === "ZL") {
          const wlKey = `${date}|WL|${block.title.toLowerCase()}|${block.start || ""}|${block.end || ""}`;
          if (seen.has(wlKey)) continue;
        }
        seen.add(exactKey);
        if (!byDate.has(date)) byDate.set(date, []);
        byDate.get(date)!.push(block);
      }
    }
  }
  return [...byDate.entries()]
    .map(([date, blocks]) => ({
      date,
      blocks: blocks.sort((a, b) =>
        Number(b.allDay) - Number(a.allDay) ||
        String(a.start || "").localeCompare(String(b.start || "")) ||
        a.owner.localeCompare(b.owner) ||
        a.title.localeCompare(b.title)
      ),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

// --- edit requests ---

export function eventSgtDate(event: GCalEvent): string | null {
  if (event.start?.date) return event.start.date;
  if (event.start?.dateTime) return sgtDateOf(new Date(event.start.dateTime));
  return null;
}

export function eventSgtStart(event: GCalEvent): string | null {
  if (event.start?.dateTime) return sgtTimeOf(new Date(event.start.dateTime));
  return null;
}

// Exact title + date (+ start when the request carries one) match.
export function matchesRequest(event: GCalEvent, request: EditRequest): boolean {
  if (isCancelled(event)) return false;
  if (String(event.summary || "").trim() !== String(request.eventTitle || "").trim()) return false;
  if (eventSgtDate(event) !== request.eventDate) return false;
  if (request.eventStart && eventSgtStart(event) !== request.eventStart) return false;
  return true;
}

function appendNote(description: string | undefined, note: string | undefined): string | undefined {
  if (!note) return undefined;
  const line = `Via Family Hub: ${note}`;
  return description ? `${description}\n${line}` : line;
}

export interface PlannedWrite {
  body: Record<string, unknown>;
  error?: string;
}

// Body for an "add" request. No time = all-day; a time without an end
// defaults to one hour.
export function planAdd(request: EditRequest): PlannedWrite {
  const body: Record<string, unknown> = { summary: request.eventTitle };
  const description = appendNote(undefined, request.note);
  if (description) body.description = description;
  if (!request.newTime) {
    body.start = { date: request.eventDate };
    body.end = { date: addDays(request.eventDate, 1) };
    return { body };
  }
  const endTime = request.newEndTime || timeOfMinutes(minutesOf(request.newTime) + 60);
  const endDate = minutesOf(endTime) <= minutesOf(request.newTime) && !request.newEndTime
    ? addDays(request.eventDate, 1)
    : request.eventDate;
  if (request.newEndTime && minutesOf(request.newEndTime) <= minutesOf(request.newTime)) {
    return { body, error: "End time must be after the start time." };
  }
  body.start = { dateTime: sgtDateTimeIso(request.eventDate, request.newTime), timeZone: TZ };
  body.end = { dateTime: sgtDateTimeIso(endDate, endTime), timeZone: TZ };
  return { body };
}

// Patch body for an "edit" request against the matched event.
// Rules (9-10 Dec 2026): newEndTime sets the end on the (possibly new)
// date and must be after the effective start; moving only the start
// shifts the end by the same delta so duration is preserved.
export function planEdit(request: EditRequest, event: GCalEvent): PlannedWrite {
  const body: Record<string, unknown> = {};
  if (request.newTitle) body.summary = request.newTitle;
  const description = appendNote(event.description, request.note);
  if (description !== undefined) body.description = description;

  const curDate = eventSgtDate(event);
  if (!curDate) return { body, error: "Could not read the event's current date." };
  const effDate = request.newDate || curDate;

  if (event.start?.date && !request.newTime) {
    if (request.newEndTime) {
      return { body, error: "Set a start time as well as an end time for an all-day event." };
    }
    if (request.newDate) {
      const delta = daysBetween(curDate, effDate);
      const curEnd = event.end?.date || addDays(curDate, 1);
      body.start = { date: effDate };
      body.end = { date: addDays(curEnd, delta) };
    }
    return { body };
  }

  const curStart = eventSgtStart(event);
  const effStart = request.newTime || curStart;
  if (!effStart) return { body, error: "Set a start time for this event." };

  let effEndDate = effDate;
  let effEndTime: string;
  if (request.newEndTime) {
    effEndTime = request.newEndTime;
    if (minutesOf(effEndTime) <= minutesOf(effStart)) {
      return { body, error: "End time must be after the start time." };
    }
  } else if (event.end?.dateTime && curStart) {
    // Preserve duration: shift the current end by the start delta
    // (date move + time move combined).
    const curEndInstant = new Date(event.end.dateTime);
    const curStartInstant = new Date(event.start!.dateTime!);
    const durationMin = Math.round((curEndInstant.getTime() - curStartInstant.getTime()) / 60000);
    const effStartMin = minutesOf(effStart);
    const effEndMin = effStartMin + durationMin;
    effEndTime = timeOfMinutes(effEndMin);
    effEndDate = addDays(effDate, Math.floor(effEndMin / 1440));
  } else {
    effEndTime = timeOfMinutes(minutesOf(effStart) + 60);
    if (minutesOf(effEndTime) <= minutesOf(effStart)) effEndDate = addDays(effDate, 1);
  }

  body.start = { dateTime: sgtDateTimeIso(effDate, effStart), timeZone: TZ };
  body.end = { dateTime: sgtDateTimeIso(effEndDate, effEndTime), timeZone: TZ };
  return { body };
}
