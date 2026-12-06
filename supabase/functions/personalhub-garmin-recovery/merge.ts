// Merges weekly Garmin points into the stored health.recovery snapshot.
// Shape (see personal-hub/README.md, Recovery):
//   { source, syncedAt, sleep:[{date,hours,score}], rhr:[{date,bpm}], hrv:[{date,ms}] }
// - A Garmin point replaces a stored point on the same date; every other
//   stored point (e.g. daily ones written by hand from the Wellness
//   Project) is kept. hrv is never touched (Garmin's email has no HRV).
// - Only the newest KEEP points per list are kept, sorted by date.
// - A null value adds nothing; zeros are never written.

export const KEEP = 90;
export const GARMIN_SOURCE = "Garmin Connect weekly report (weekly averages)";

type Point = Record<string, unknown> & { date: string };
export type Recovery = { source?: string; syncedAt?: string; sleep?: Point[]; rhr?: Point[]; hrv?: Point[]; [k: string]: unknown };

function list(v: unknown): Point[] {
  return Array.isArray(v) ? v.filter((p) => p && typeof p === "object" && typeof (p as Point).date === "string") as Point[] : [];
}

function upsert(points: Point[], add: Point[]): Point[] {
  const byDate = new Map<string, Point>();
  for (const p of points) byDate.set(p.date, p);
  for (const p of add) byDate.set(p.date, p);
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-KEEP);
}

export function mergeRecovery(
  existing: unknown,
  weeks: Map<string, { rhrBpm: number | null; sleepHours: number | null }>,
  syncedAt: string,
): Recovery {
  const base: Recovery = existing && typeof existing === "object" && !Array.isArray(existing) ? { ...(existing as Recovery) } : {};
  const sleepAdd: Point[] = [];
  const rhrAdd: Point[] = [];
  for (const [date, v] of weeks) {
    if (v.sleepHours != null && v.sleepHours > 0) sleepAdd.push({ date, hours: v.sleepHours, score: null });
    if (v.rhrBpm != null && v.rhrBpm > 0) rhrAdd.push({ date, bpm: v.rhrBpm });
  }
  const prior = typeof base.source === "string" ? base.source : "";
  return {
    ...base,
    source: !prior || prior === GARMIN_SOURCE || prior.includes("Garmin") ? GARMIN_SOURCE : `${GARMIN_SOURCE}; earlier days: ${prior}`,
    syncedAt,
    sleep: upsert(list(base.sleep), sleepAdd),
    rhr: upsert(list(base.rhr), rhrAdd),
    hrv: list(base.hrv),
  };
}
