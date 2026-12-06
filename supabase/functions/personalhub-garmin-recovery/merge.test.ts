// Run from the repo root:
//   node --experimental-strip-types --test supabase/functions/personalhub-garmin-recovery/*.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { GARMIN_SOURCE, KEEP, mergeRecovery } from "./merge.ts";

const AT = "2026-12-07T02:00:00.000Z";
const weeks = new Map([
  ["2026-11-29", { rhrBpm: 61, sleepHours: 7.08 }],
  ["2026-11-22", { rhrBpm: null, sleepHours: 6.5 }],
]);

test("first run builds a snapshot the Recovery card can read", () => {
  const r = mergeRecovery(undefined, weeks, AT);
  assert.equal(r.source, GARMIN_SOURCE);
  assert.equal(r.syncedAt, AT);
  assert.deepEqual(r.sleep, [
    { date: "2026-11-22", hours: 6.5, score: null },
    { date: "2026-11-29", hours: 7.08, score: null },
  ]);
  assert.deepEqual(r.rhr, [{ date: "2026-11-29", bpm: 61 }]);
  assert.deepEqual(r.hrv, []);
});

test("keeps hand-entered points and HRV, replaces the same date, notes the older source", () => {
  const existing = {
    source: "Wellness Project (Apple Health import)",
    syncedAt: "2026-11-01T09:00:00+08:00",
    sleep: [{ date: "2026-10-30", hours: 7, score: 80 }, { date: "2026-11-29", hours: 5, score: 70 }],
    rhr: [{ date: "2026-10-30", bpm: 55 }],
    hrv: [{ date: "2026-10-30", ms: 45 }],
    extra: "kept",
  };
  const r = mergeRecovery(existing, weeks, AT);
  assert.equal(r.extra, "kept");
  assert.match(String(r.source), /^Garmin.*earlier days: Wellness Project/);
  assert.deepEqual(r.sleep!.map((p) => p.date), ["2026-10-30", "2026-11-22", "2026-11-29"]);
  assert.equal(r.sleep![2].hours, 7.08);
  assert.deepEqual(r.hrv, [{ date: "2026-10-30", ms: 45 }]);
  assert.deepEqual(r.rhr!.map((p) => p.date), ["2026-10-30", "2026-11-29"]);
});

test("re-running is idempotent", () => {
  const once = mergeRecovery(undefined, weeks, AT);
  const twice = mergeRecovery(once, weeks, AT);
  assert.deepEqual(twice, once);
});

test("only the newest KEEP points stay", () => {
  const many = Array.from({ length: KEEP + 10 }, (_, i) => ({ date: `2025-${String(1 + Math.floor(i / 28)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`, bpm: 60 }));
  const r = mergeRecovery({ rhr: many }, weeks, AT);
  assert.equal(r.rhr!.length, KEEP);
  assert.equal(r.rhr![KEEP - 1].date, "2026-11-29");
});
