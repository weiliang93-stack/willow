// Run from the repo root:
//   node --experimental-strip-types --test supabase/functions/personalhub-garmin-recovery/*.test.ts
// Bodies follow the real Garmin layout; every figure is fictional.
import assert from "node:assert/strict";
import test from "node:test";
import { combineReports, parseWeeklyReport, weekEndFromSubject } from "./parse.ts";

const MON = new Date("2026-11-30T20:32:20Z");
const WELLNESS_SUBJ = "Your Garmin Connect Weekly Wellness Report for 23-29 November is here.";
const WELLNESS_BODY = `Garmin Connect\r\n (https://connect.garmin.com)\r\n Loh, here is your Garmin Connect Weekly Wellness Report for 23-29 November.\r\n
  Resting Heart Rate (Daily Avg)\r\n \r\n 61\r\n Avg Resting (bpm)\r\n --> Body Battery Monday, 23 November Charged +40 Drained -40
  Stress (Daily Avg) 30 Avg Overall Stress Level Sleep 7h 5m Avg Total Sleep Respiration (Daily Avg) 15 brpm`;
const FITNESS_SUBJ = "Your Weekly Garmin Connect Fitness Report for 23-29 November is here.";
const FITNESS_BODY = "Health Daily Averages % Change Steps 6,000 -2% Floors 1 +4% % Change Calories 2,100 +1% % Change Sleep 6h 40m -3% REM Sleep 1h 25m -1% Deep Sleep 1h 30m % Change Resting Heart Rate 60bpm -2% Stress 30";

test("week end from subjects", () => {
  assert.equal(weekEndFromSubject(WELLNESS_SUBJ, MON), "2026-11-29");
  assert.equal(weekEndFromSubject("Your Garmin Connect Weekly Wellness Report for 30 November-6 December is here.", new Date("2026-12-07T20:00:00Z")), "2026-12-06");
  assert.equal(weekEndFromSubject("Your Garmin Connect Weekly Wellness Report for 28 December-3 January is here.", new Date("2027-01-04T20:00:00Z")), "2027-01-03");
  assert.equal(weekEndFromSubject("Your Weekly Garmin Connect Fitness Report for 28 Dec. is here.", new Date("2027-01-04T22:00:00Z")), "2027-01-03");
});

test("wellness report", () => {
  assert.deepEqual(parseWeeklyReport(WELLNESS_SUBJ, WELLNESS_BODY, MON), { kind: "wellness", weekEnd: "2026-11-29", rhrBpm: 61, sleepHours: 7.08 });
});

test("fitness report takes the total sleep, not REM/Deep", () => {
  assert.deepEqual(parseWeeklyReport(FITNESS_SUBJ, FITNESS_BODY, MON), { kind: "fitness", weekEnd: "2026-11-29", rhrBpm: 60, sleepHours: 6.67 });
});

test("monthly report and unparseable bodies are ignored", () => {
  assert.equal(parseWeeklyReport("Your Garmin Connect Fitness Report for November is here!", FITNESS_BODY, MON), null);
  assert.equal(parseWeeklyReport(WELLNESS_SUBJ, "nothing useful here", MON), null);
});

test("implausible values become null, never guessed", () => {
  const r = parseWeeklyReport(WELLNESS_SUBJ, WELLNESS_BODY.replace(" 61\r\n", " 7\r\n"), MON)!;
  assert.equal(r.rhrBpm, null);
  assert.equal(r.sleepHours, 7.08);
});

test("wellness wins, fitness fills gaps", () => {
  const w = parseWeeklyReport(WELLNESS_SUBJ, WELLNESS_BODY.replace("Sleep 7h 5m Avg Total Sleep", ""), MON)!;
  const f = parseWeeklyReport(FITNESS_SUBJ, FITNESS_BODY, MON)!;
  assert.deepEqual(combineReports([f, w]).get("2026-11-29"), { rhrBpm: 61, sleepHours: 6.67 });
});
