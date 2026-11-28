// Keeps only work, badminton, "away" and "no work" events from the
// primary calendar and replaces titles with fixed labels where it can.
// Anything it does not recognise is dropped, so private appointments
// never leave the function. Keep in step with classifyEvent in
// personal-hub/logic.js (classify.test.ts checks they agree).

export type Kind = "clinic" | "cover" | "locum" | "tm-wc" | "tm-fhg" | "meeting" | "badminton" | "away" | "off";

export type WorkEvent = {
  id: string;
  date: string;
  start: string | null;
  end: string | null;
  allDay: boolean;
  kind: Kind;
  label: string;
};

export function classifyEvent(title: string, allDay: boolean): { kind: Kind; label: string } | null {
  const t = String(title || "").trim();
  const low = t.toLowerCase();
  if (!t) return null;
  if (/no work/.test(low)) return { kind: "off", label: "No work" };
  if (/badminton/.test(low) || /^game at\b/.test(low)) return { kind: "badminton", label: t };
  if (allDay && /\btrip\b/.test(low)) return { kind: "away", label: t.replace(/\s+/g, " ") };
  const tele = /\btm\b|tele/.test(low);
  if (tele && (/\bwc\b/.test(low) || /white\s*coat/.test(low))) return { kind: "tm-wc", label: "WhiteCoat TM" };
  if (tele && /\bfhg\b/.test(low)) return { kind: "tm-fhg", label: "FHG TM" };
  if (/emedicus|locum/.test(low) || /\bfhg\b/.test(low)) return { kind: "locum", label: "FHG locum" };
  if (/inspire/.test(low)) {
    if (/cover/.test(low)) return { kind: "cover", label: "Inspire cover" };
    if (allDay || /^inspire\b/.test(low)) return { kind: "clinic", label: "Inspire Medical Clinic" };
    return { kind: "meeting", label: "Inspire meeting" };
  }
  if (/clinic meeting/.test(low)) return { kind: "meeting", label: "Clinic meeting" };
  return null;
}

export function toWorkEvents(
  events: { id: string; title: string; date: string; start: string | null; end: string | null; allDay: boolean }[],
): WorkEvent[] {
  const out: WorkEvent[] = [];
  for (const e of events) {
    const cls = classifyEvent(e.title, e.allDay);
    if (!cls) continue;
    out.push({ id: e.id, date: e.date, start: e.allDay ? null : e.start, end: e.allDay ? null : e.end, allDay: e.allDay, kind: cls.kind, label: cls.label });
  }
  return out;
}
