// Run from the repo root:
//   node --experimental-strip-types --test supabase/functions/personalhub-garmin-recovery/*.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { GARMIN_POINT_SOURCE, GARMIN_SOURCE, KEEP, mergeRecovery } from "./merge.ts";

const AT = "2026-12-07T02:00:00.000Z";
const weeks = new Map([
  ["2026-11-29", { rhrBpm: 61, sleepHours: 7.08 }],
  ["2026-11-22", { rhrBpm: null, sleepHours: 6.5 }],
]);

test("first run builds a snapshot the Recovery card can read, tagged garmin-email", () => {
  const { recovery: r, applied, skipped } = mergeRecovery(undefined, weeks, AT);
  assert.deepEqual(applied, ["2026-11-22", "2026-11-29"]);
  assert.deepEqual(skipped, []);
  assert.equal(r.source, GARMIN_SOURCE);
  assert.equal(r.syncedAt, AT);
  assert.deepEqual(r.sleep, [
    { date: "2026-11-22", hours: 6.5, score: null, source: GARMIN_POINT_SOURCE },
    { date: "2026-11-29", hours: 7.08, score: null, source: GARMIN_POINT_SOURCE },
  ]);
  assert.deepEqual(r.rhr, [{ date: "2026-11-29", bpm: 61, source: GARMIN_POINT_SOURCE }]);
  assert.deepEqual(r.hrv, []);
});

test("keeps hand-entered and muse points, skips a week that already has daily data, leaves source and HRV alone", () => {
  const existing = {
    source: "muse",
    syncedAt: "2026-11-30T09:00:00+08:00",
    sleep: [
      { date: "2026-10-30", hours: 7, score: 80, source: "muse" },
      { date: "2026-11-24", hours: 8, score: 90, source: "muse" },
      { date: "2026-11-29", hours: 5, score: 70, source: "muse" },
    ],
    rhr: [{ date: "2026-10-30", bpm: 55, source: "muse" }],
    hrv: [{ date: "2026-10-30", ms: 45, source: "muse" }],
    extra: "kept",
  };
  const { recovery: r, applied, skipped } = mergeRecovery(existing, weeks, AT);
  assert.deepEqual(skipped, ["2026-11-29"]);
  assert.deepEqual(applied, ["2026-11-22"]);
  assert.equal(r.source, "muse");
  assert.equal(r.extra, "kept");
  assert.equal(r.syncedAt, AT);
  assert.deepEqual(r.sleep!.map((p) => p.date), ["2026-10-30", "2026-11-22", "2026-11-24", "2026-11-29"]);
  assert.equal(r.sleep!.find((p) => p.date === "2026-11-29")!.hours, 5, "muse Sunday is not replaced by the weekly average");
  assert.equal(r.sleep!.find((p) => p.date === "2026-11-22")!.source, GARMIN_POINT_SOURCE);
  assert.deepEqual(r.hrv, [{ date: "2026-10-30", ms: 45, source: "muse" }]);
});

test("an untagged mid-week point also causes the week to be skipped", () => {
  const existing = { sleep: [{ date: "2026-11-25", hours: 7, score: null }] };
  const { applied, skipped, recovery: r } = mergeRecovery(existing, weeks, AT);
  assert.deepEqual(skipped, ["2026-11-29"]);
  assert.deepEqual(applied, ["2026-11-22"]);
  assert.equal(r.sleep!.find((p) => p.date === "2026-11-25")!.hours, 7);
});

test("re-running is idempotent and may refresh its own garmin-email points", () => {
  const once = mergeRecovery(undefined, weeks, AT).recovery;
  const twice = mergeRecovery(once, weeks, AT);
  assert.deepEqual(twice.applied, ["2026-11-22", "2026-11-29"]);
  assert.deepEqual(twice.recovery, { ...once, syncedAt: AT });
});

test("when every week already has daily points, nothing is written", () => {
  const existing = {
    source: "muse",
    syncedAt: "2026-11-30T09:00:00+08:00",
    sleep: [
      { date: "2026-11-20", hours: 7, score: 80, source: "muse" },
      { date: "2026-11-24", hours: 8, score: 90, source: "muse" },
    ],
  };
  const { recovery: r, applied, skipped } = mergeRecovery(existing, weeks, AT);
  assert.deepEqual(applied, []);
  assert.deepEqual(skipped, ["2026-11-22", "2026-11-29"]);
  assert.deepEqual(r, existing);
});

test("only the newest KEEP points stay", () => {
  const many = Array.from({ length: KEEP + 10 }, (_, i) => ({
    date: `2025-${String(1 + Math.floor(i / 28)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`,
    bpm: 60,
    source: GARMIN_POINT_SOURCE,
  }));
  const { recovery: r } = mergeRecovery({ rhr: many }, weeks, AT);
  assert.equal(r.rhr!.length, KEEP);
  assert.equal(r.rhr![KEEP - 1].date, "2026-11-29");
});
