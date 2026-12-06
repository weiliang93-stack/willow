// "Told Parkway" from Sent mail. Pure functions.
//
// The Parkway shift rule mirrors PARKWAY in teleconsult-tracker/shift-check.js
// (a test keeps them equal): Monday and Friday, from 4 Jan to 30 Jun 2027.
// An email counts when it went to a Parkway address, is not just quoted
// history, reads like an absence/cover notice, and names the date.

import { extractRanges, hasAbsenceIntent, ownText } from "./dates.ts";

export const PARKWAY = { from: "2027-01-04", to: "2027-06-30", days: [1, 5] };

export type Sent = { to: string; cc: string; subject: string; text: string; sentAt: number };

export function isParkwayDate(date: string): boolean {
  if (date < PARKWAY.from || date > PARKWAY.to) return false;
  return PARKWAY.days.includes(new Date(date + "T00:00:00Z").getUTCDay());
}

export function toParkway(m: { to: string; cc: string }, matchers: string[]): boolean {
  const addrs = `${m.to},${m.cc}`.toLowerCase().match(/[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}/g) ?? [];
  const wants = matchers.map((s) => s.trim().toLowerCase()).filter(Boolean);
  return addrs.some((a) => wants.some((w) => (w.includes("@") ? a === w : a.endsWith("@" + w) || a.endsWith("." + w))));
}

const SGT = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Singapore", year: "numeric", month: "2-digit", day: "2-digit" });

// { "2027-03-01": "2027-02-14", ... }: Parkway date -> the day (Singapore) the
// earliest email that names it was sent. Past dates are never ticked.
export function tickedDates(messages: Sent[], matchers: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of messages) {
    if (!toParkway(m, matchers)) continue;
    const text = ownText(m.text);
    if (!hasAbsenceIntent(`${m.subject}\n${text}`)) continue;
    const sent = new Date(m.sentAt);
    const sentDay = SGT.format(sent);
    for (const r of extractRanges(text, sent)) {
      for (let d = r.from; d <= r.to; d = new Date(Date.parse(d) + 86400000).toISOString().slice(0, 10)) {
        if (d < sentDay || !isParkwayDate(d)) continue;
        if (!out[d] || sentDay < out[d]) out[d] = sentDay;
      }
    }
  }
  return out;
}

// Adds new ticks to what is stored, never removes one, and forgets dates more
// than 60 days past.
export function mergeParkwayEmail(existing: Record<string, string> | undefined, found: Record<string, string>, today: string): { value: Record<string, string>; changed: boolean } {
  const floor = new Date(Date.parse(today) - 60 * 86400000).toISOString().slice(0, 10);
  const value: Record<string, string> = {};
  for (const [d, v] of Object.entries(existing && typeof existing === "object" ? existing : {})) if (d >= floor && /^\d{4}-\d{2}-\d{2}$/.test(v)) value[d] = v;
  let changed = Object.keys(value).length !== Object.keys(existing ?? {}).length;
  for (const [d, v] of Object.entries(found)) {
    if (d < floor) continue;
    if (!value[d] || v < value[d]) { value[d] = v; changed = true; }
  }
  return { value, changed };
}
