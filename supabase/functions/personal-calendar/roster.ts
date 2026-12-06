// Reads the clinic's duty roster calendar (a separate all-day calendar, one
// event per day) and says who is on duty each date. Only the duty label
// leaves this function: meetings, overseas markers, holidays and anything
// else on that calendar are dropped here.
//
// Title conventions it understands (all-day events only):
//   "AB"                  a partner doctor's initials (2 or 3 capitals): on duty
//   "AB COVER"            that partner's day is covered by a locum
//   "Name 9--3"           a locum; hours and "$110ph" are stripped
//   "NAME"                a locum written without hours (4+ letters)
//   "Need locum 9--3" / "LOCUM NEEDED"   cover not arranged yet
//   "CLINIC CLOSED"       closed
// Per date: a locum wins, then "needed", then plain partner initials. A COVER
// marker with no locum on the same date is reported as "unclear".

export type DutyKind = "doctor" | "locum" | "needed" | "closed" | "unclear";

export type Duty = { date: string; kind: DutyKind; name: string };

type Raw = { title: string; date: string; allDay: boolean };

const HOURS = /\b\d{1,2}\s*-{1,2}\s*\d{1,2}\b/g;
const PAY = /\$\s*\d+\s*(?:ph|\/h|\/hr)?/gi;
const NOISE = /overseas|holiday|meeting|\bict\b|automation|checkup|closed|cover|needed?|\[|\]/i;

type Part =
  | { type: "closed" }
  | { type: "needed" }
  | { type: "cover"; who: string }
  | { type: "doctor"; who: string }
  | { type: "locum"; who: string }
  | null;

function tidy(name: string): string {
  const t = name.replace(/\s+/g, " ").trim();
  if (t.length > 3 && t === t.toUpperCase()) return t.toLowerCase().replace(/(^|[ '-])([a-z])/g, (_m, a, b) => a + b.toUpperCase());
  return t;
}

export function classifyTitle(title: string): Part {
  const t = String(title || "").trim();
  if (!t) return null;
  if (/clinic closed/i.test(t)) return { type: "closed" };
  if (/\bneed(?:ed)?\b.*\blocum\b|\blocum\b.*\bneed(?:ed)?\b/i.test(t)) return { type: "needed" };
  const cover = t.match(/^([A-Za-z]{2,3})\s+cover$/i);
  if (cover) return { type: "cover", who: cover[1].toUpperCase() };
  if (/^[A-Z]{2,3}$/.test(t)) return { type: "doctor", who: t };
  const hadHours = HOURS.test(t) || PAY.test(t);
  HOURS.lastIndex = 0;
  PAY.lastIndex = 0;
  const rest = t.replace(HOURS, " ").replace(PAY, " ").replace(/\s+/g, " ").trim();
  if (!/^[A-Za-z][A-Za-z .'-]{0,30}$/.test(rest) || NOISE.test(rest)) return null;
  // With hours the name can be several words ("Jo Ann 9--3"); without hours it
  // must be one word of 4+ letters, so stray two-word titles are dropped.
  if (hadHours || /^[A-Za-z]{4,}$/.test(rest)) return { type: "locum", who: tidy(rest) };
  return null;
}

export function dutyByDate(events: Raw[]): Duty[] {
  const byDate = new Map<string, Part[]>();
  for (const e of events) {
    if (!e.allDay) continue;
    const part = classifyTitle(e.title);
    if (!part) continue;
    if (!byDate.has(e.date)) byDate.set(e.date, []);
    byDate.get(e.date)!.push(part);
  }
  const out: Duty[] = [];
  for (const [date, parts] of byDate) {
    const names = (type: string) => [...new Set(parts.filter((p) => p && p.type === type).map((p) => (p as { who: string }).who))];
    if (parts.some((p) => p && p.type === "closed")) { out.push({ date, kind: "closed", name: "" }); continue; }
    const locums = names("locum");
    if (locums.length) { out.push({ date, kind: "locum", name: locums.join(" / ") }); continue; }
    if (parts.some((p) => p && p.type === "needed")) { out.push({ date, kind: "needed", name: "" }); continue; }
    if (names("cover").length) { out.push({ date, kind: "unclear", name: "" }); continue; }
    const doctors = names("doctor");
    if (doctors.length) out.push({ date, kind: "doctor", name: doctors.join(" / ") });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}
