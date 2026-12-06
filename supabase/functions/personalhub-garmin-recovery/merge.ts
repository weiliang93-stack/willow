// Merges weekly Garmin email points into the stored health.recovery snapshot.
// Shape (see personal-hub/README.md, Recovery):
//   { source, syncedAt, sleep:[{date,hours,score}], rhr:[{date,bpm}], hrv:[{date,ms}] }
//
// Muse may also write daily points (source: "muse") into the same lists.
// This function is the fallback only:
//   - Each Garmin point is tagged source: "garmin-email".
//   - A week (Mon–Sun, Sunday = weekEnd) is skipped if it already has any
//     point that is not garmin-email (Muse daily, a hub edit, or untagged).
//   - A Garmin point never replaces a stored point on the same date unless
//     that point is already garmin-email. Muse daily always wins.
//   - The snapshot `source` stays "muse" (or any non-Garmin label) once set;
//     this function only writes the Garmin label when the snapshot has no
//     other source yet.
//   - hrv is never written (the emails have no HRV).
//   - Only the newest KEEP points per list are kept, sorted by date.
//   - A null value adds nothing; zeros are never written.
// If every week is skipped, applied is empty and the caller should not write.

export const KEEP = 90;
export const GARMIN_SOURCE = "Garmin Connect weekly report (weekly averages)";
export const GARMIN_POINT_SOURCE = "garmin-email";

type Point = Record<string, unknown> & { date: string };
export type Recovery = { source?: string; syncedAt?: string; sleep?: Point[]; rhr?: Point[]; hrv?: Point[]; [k: string]: unknown };
export type MergeResult = { recovery: Recovery; applied: string[]; skipped: string[] };

function list(v: unknown): Point[] {
  return Array.isArray(v) ? v.filter((p) => p && typeof p === "object" && typeof (p as Point).date === "string") as Point[] : [];
}

function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
}

function isGarminPoint(p: Point): boolean {
  return p.source === GARMIN_POINT_SOURCE;
}

function weekHasDaily(base: Recovery, weekEnd: string): boolean {
  const mon = addDays(weekEnd, -6);
  for (const key of ["sleep", "rhr", "hrv"] as const) {
    for (const p of list(base[key])) {
      if (p.date < mon || p.date > weekEnd) continue;
      if (!isGarminPoint(p)) return true;
    }
  }
  return false;
}

function upsertGarmin(points: Point[], add: Point[]): Point[] {
  const byDate = new Map<string, Point>();
  for (const p of points) byDate.set(p.date, p);
  for (const p of add) {
    const cur = byDate.get(p.date);
    if (cur && !isGarminPoint(cur)) continue;
    byDate.set(p.date, p);
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-KEEP);
}

export function mergeRecovery(
  existing: unknown,
  weeks: Map<string, { rhrBpm: number | null; sleepHours: number | null }>,
  syncedAt: string,
): MergeResult {
  const base: Recovery = existing && typeof existing === "object" && !Array.isArray(existing) ? { ...(existing as Recovery) } : {};
  const applied: string[] = [];
  const skipped: string[] = [];
  const sleepAdd: Point[] = [];
  const rhrAdd: Point[] = [];
  const ends = [...weeks.keys()].sort();
  for (const date of ends) {
    if (weekHasDaily(base, date)) {
      skipped.push(date);
      continue;
    }
    const v = weeks.get(date)!;
    if (v.sleepHours != null && v.sleepHours > 0) sleepAdd.push({ date, hours: v.sleepHours, score: null, source: GARMIN_POINT_SOURCE });
    if (v.rhrBpm != null && v.rhrBpm > 0) rhrAdd.push({ date, bpm: v.rhrBpm, source: GARMIN_POINT_SOURCE });
    applied.push(date);
  }
  const prior = typeof base.source === "string" ? base.source : "";
  const keepSource = prior !== "" && prior !== GARMIN_SOURCE && !prior.startsWith("Garmin");
  const recovery: Recovery = {
    ...base,
    source: keepSource ? prior : applied.length ? GARMIN_SOURCE : prior,
    ...(applied.length ? { syncedAt } : prior ? {} : {}),
    sleep: upsertGarmin(list(base.sleep), sleepAdd),
    rhr: upsertGarmin(list(base.rhr), rhrAdd),
    hrv: list(base.hrv),
  };
  if (!applied.length && existing && typeof existing === "object") {
    return { recovery: base, applied, skipped };
  }
  return { recovery, applied, skipped };
}
