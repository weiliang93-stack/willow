// Parses Garmin Connect's weekly summary emails into weekly averages.
//
// Two emails arrive every Monday (Singapore) for the week Mon-Sun before:
//   "Your Garmin Connect Weekly Wellness Report for 23-29 November is here."
//     body: "Resting Heart Rate (Daily Avg) 58 Avg Resting (bpm)" ...
//           "Sleep 6h 52m Avg Total Sleep"
//   "Your Weekly Garmin Connect Fitness Report for 23 Nov. is here." (varies)
//     body: "Sleep 6h 52m -3%" ... "Resting Heart Rate 58bpm -2%"
// Neither carries HRV, a sleep score or per-day values, so each report
// becomes ONE point per metric dated on the last day of its week.
// Anything that doesn't parse is null, never 0 or a guess.

export type WeeklyReport = {
  kind: "wellness" | "fitness";
  weekEnd: string; // YYYY-MM-DD, the Sunday the week ends on
  rhrBpm: number | null;
  sleepHours: number | null;
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function monthIndex(word: string): number {
  return MONTHS.indexOf(word.slice(0, 3).toLowerCase());
}

function iso(y: number, m: number, d: number): string {
  return new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
}

function addDaysISO(date: string, days: number): string {
  const t = Date.parse(`${date}T00:00:00Z`) + days * 86400000;
  return new Date(t).toISOString().slice(0, 10);
}

// The subject has no year. Take the received date's year, and step back a
// year if that would put the week after the email arrived (Dec→Jan).
function withYear(m: number, d: number, received: Date): string {
  let y = received.getUTCFullYear();
  const receivedISO = received.toISOString().slice(0, 10);
  if (iso(y, m, d) > addDaysISO(receivedISO, 1)) y -= 1;
  return iso(y, m, d);
}

export function weekEndFromSubject(subject: string, received: Date): string | null {
  const s = subject.replace(/\s+/g, " ");
  // "23-29 November", "30 November-6 December", "28 Dec - 3 Jan"
  let m = /for (\d{1,2})\s*[-–]\s*(\d{1,2}) ([A-Za-z]+)/.exec(s);
  if (m && monthIndex(m[3]) >= 0) return withYear(monthIndex(m[3]), Number(m[2]), received);
  m = /for (\d{1,2}) ([A-Za-z]+)\s*[-–]\s*(\d{1,2}) ([A-Za-z]+)/.exec(s);
  if (m && monthIndex(m[4]) >= 0) return withYear(monthIndex(m[4]), Number(m[3]), received);
  // Fitness subject names only the start: "for 23 Nov" → week ends 6 days later.
  m = /for (\d{1,2}) ([A-Za-z]+)/.exec(s);
  if (m && monthIndex(m[2]) >= 0) return addDaysISO(withYear(monthIndex(m[2]), Number(m[1]), received), 6);
  return null;
}

function hoursFrom(h: string, mins: string | undefined): number | null {
  const v = Number(h) + (mins ? Number(mins) / 60 : 0);
  return Number.isFinite(v) && v > 0 && v < 24 ? Math.round(v * 100) / 100 : null;
}

function bpm(v: string): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n >= 25 && n <= 150 ? n : null;
}

export function parseWeeklyReport(subject: string, text: string, received: Date): WeeklyReport | null {
  const subj = subject.replace(/\s+/g, " ");
  const kind = /Weekly Wellness Report/i.test(subj) ? "wellness" : /Weekly Garmin Connect Fitness Report/i.test(subj) ? "fitness" : null;
  if (!kind) return null; // monthly reports and anything else are ignored
  const weekEnd = weekEndFromSubject(subj, received);
  if (!weekEnd) return null;
  const body = text.replace(/\(https?:[^)]*\)/g, " ").replace(/\s+/g, " ");
  let rhr: number | null = null;
  let sleep: number | null = null;
  if (kind === "wellness") {
    const r = /Resting Heart Rate \(Daily Avg\) (\d{2,3}) Avg Resting/i.exec(body);
    if (r) rhr = bpm(r[1]);
    const s = /Sleep (\d{1,2})h(?: (\d{1,2})m)? Avg Total Sleep/i.exec(body);
    if (s) sleep = hoursFrom(s[1], s[2]);
  } else {
    const r = /Resting Heart Rate (\d{2,3}) ?bpm/i.exec(body);
    if (r) rhr = bpm(r[1]);
    // The first "Sleep" figure; REM/Deep/Light lines carry their own prefix.
    const s = /(?:^|[^A-Za-z])Sleep (\d{1,2})h(?: (\d{1,2})m)?/.exec(body);
    if (s) sleep = hoursFrom(s[1], s[2]);
  }
  if (rhr == null && sleep == null) return null;
  return { kind, weekEnd, rhrBpm: rhr, sleepHours: sleep };
}

// One value per week: the wellness report wins, the fitness report fills gaps.
export function combineReports(reports: WeeklyReport[]): Map<string, { rhrBpm: number | null; sleepHours: number | null }> {
  const out = new Map<string, { rhrBpm: number | null; sleepHours: number | null }>();
  const ordered = [...reports].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "wellness" ? -1 : 1));
  for (const r of ordered) {
    const cur = out.get(r.weekEnd) ?? { rhrBpm: null, sleepHours: null };
    if (cur.rhrBpm == null) cur.rhrBpm = r.rhrBpm;
    if (cur.sleepHours == null) cur.sleepHours = r.sleepHours;
    out.set(r.weekEnd, cur);
  }
  return out;
}
