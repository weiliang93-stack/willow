// Away days the calendar already implies, beyond the "... trip" events that
// classify.ts returns. Only {date, kind} leaves the function: titles never do.
//
// Rules (all-day events only):
//   "S4K Closed"                       -> s4k
//   "Out of office", "Annual leave"... -> leave. Anchored at the start of the
//        title, so someone else's leave ("<Name> Leave") is never read as his.
//   "Stay at <hotel> ... Singapore"    -> staycation (a hotel booking mail
//        Google adds to the calendar). Overseas stays are covered by the trip
//        event, so a stay on a trip date is dropped.
//   Roster calendar "XX OVERSEAS", "YY + XX OVERSEAS" -> overseas, only when XX
//        is one of the owner's own initials (default WL, secret
//        INSPIRE_SELF_INITIALS overrides). Other partners' trips never make
//        him away.
// One kind per date; overseas beats leave beats s4k beats staycation.

export type AutoAwayKind = "overseas" | "leave" | "s4k" | "staycation";
export type AutoAway = { date: string; kind: AutoAwayKind };
type Raw = { title: string; date: string; allDay: boolean };

const ORDER: AutoAwayKind[] = ["overseas", "leave", "s4k", "staycation"];

export function classifyAwayTitle(title: string, allDay: boolean): Exclude<AutoAwayKind, "overseas"> | null {
  if (!allDay) return null;
  const t = String(title || "").trim();
  if (!t) return null;
  if (/^(?=.*\bs4k\b)(?=.*\bclosed?\b)/i.test(t)) return "s4k";
  if (/^(annual leave|on leave|leave|ooo|out of office|vacation)\b/i.test(t)) return "leave";
  if (/^stay at\b/i.test(t) && /\bsingapore\b/i.test(t)) return "staycation";
  return null;
}

export function autoAwayDates(events: Raw[], skipDates: Set<string> = new Set()): AutoAway[] {
  const out: AutoAway[] = [];
  for (const e of events) {
    const kind = classifyAwayTitle(e.title, e.allDay);
    if (!kind || !/^\d{4}-\d{2}-\d{2}$/.test(e.date)) continue;
    if (kind === "staycation" && skipDates.has(e.date)) continue;
    out.push({ date: e.date, kind });
  }
  return out;
}

// The owner's initials on the roster calendar. Initials are the roster's own
// public labels, not sensitive, so they live in code; the secret
// INSPIRE_SELF_INITIALS (comma separated) overrides, and an empty secret turns
// the roster overseas days off.
export const DEFAULT_SELF_INITIALS = ["WL"];

export function selfInitialsFrom(env: string | undefined): string[] {
  if (env === undefined) return DEFAULT_SELF_INITIALS;
  return env.split(",").map((s) => s.trim()).filter(Boolean);
}

// "WL OVERSEAS", "YZ + WL OVERSEAS", "wl overseas", "YZ & WL Overseas"...
// Every name before the word OVERSEAS is a separate set of initials.
const OVERSEAS = /^([A-Za-z]{2,3}(?:\s*(?:[+&,/]|\band\b)\s*[A-Za-z]{2,3})*)\s+overseas\b/i;

export function overseasDates(roster: Raw[], selfInitials: string[]): AutoAway[] {
  const mine = new Set(selfInitials.map((s) => s.trim().toUpperCase()).filter(Boolean));
  if (!mine.size) return [];
  const out: AutoAway[] = [];
  for (const e of roster) {
    if (!e.allDay || !/^\d{4}-\d{2}-\d{2}$/.test(e.date)) continue;
    const m = OVERSEAS.exec(String(e.title || "").trim());
    if (!m) continue;
    if (m[1].split(/\s*(?:[+&,/]|\band\b)\s*/i).some((w) => mine.has(w.trim().toUpperCase()))) out.push({ date: e.date, kind: "overseas" });
  }
  return out;
}

export function mergeAutoAway(...lists: AutoAway[][]): AutoAway[] {
  const best = new Map<string, AutoAway>();
  for (const a of lists.flat()) {
    const cur = best.get(a.date);
    if (!cur || ORDER.indexOf(a.kind) < ORDER.indexOf(cur.kind)) best.set(a.date, a);
  }
  return [...best.values()].sort((x, y) => (x.date < y.date ? -1 : 1));
}
