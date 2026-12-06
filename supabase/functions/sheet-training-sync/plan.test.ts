// Run from the repo root:
//   node --experimental-strip-types --test supabase/functions/sheet-training-sync/plan.test.ts
// All data here is fictional.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { applyPlanRow, parsePlanRows, planSummary, syncPlan } from "./plan.ts";

function fixture(): any {
  return {
    templates: [
      { focus: "Push", exercises: [{ name: "Press A", sets: 5, reps: 5 }, { name: "Press B", sets: 3, reps: 8 }] },
      { focus: "Pull", exercises: [{ name: "Row A", sets: 5, reps: 5 }, { name: "Row B", sets: 3, reps: 10 }, { name: "Curl", sets: 2, reps: 12 }] },
      { focus: "Rest", exercises: [] },
      { focus: "Legs", exercises: [{ name: "Squat X", sets: 5, reps: 5 }, { name: "Hinge X", sets: 3, reps: 5 }, { name: "Lunge X", sets: 3, reps: 8 }] },
      { focus: "Rest", exercises: [] },
    ],
    exerciseOverrides: { "0-0": { weight: "50" } },
    customExercises: {},
    deletedExercises: { "3-2": true },
    done: { "2026-12-01-1-2-0": true, "2026-12-01-1-2-1": true, "2026-12-07-0-1-0": true },
    log: [{ id: "l1", date: "2026-12-01", templateIdx: 1, exIdx: 2, exercise: "Curl", setNumber: 1, weight: "10", reps: "12" }],
    actualWeight: { "2026-12-01-1-2-0": "10" },
    actualReps: {},
    rpe: {},
  };
}

const ALL_ROWS = [
  ["Push", "Press A", 5, 5, 50, ""],
  ["Push", "Press B", 3, 8, "", ""],
  ["Pull", "Row A", 5, 5, "", ""],
  ["Pull", "Row B", 3, 10, "", ""],
  ["Pull", "Curl", 2, 12, "", ""],
  ["Legs", "Squat X", 5, 5, "", ""],
  ["Legs", "Hinge X", 3, 5, "", ""],
];

test("an exercise deleted from the sheet is hidden; history and indexes stay", () => {
  const state = fixture();
  const before = JSON.stringify({ done: state.done, log: state.log, actualWeight: state.actualWeight, templates: state.templates });
  const rows = parsePlanRows(ALL_ROWS.filter((r) => r[1] !== "Curl"));
  const r = syncPlan(state, rows);
  assert.deepEqual(r.removed, ["1-2"]);
  assert.equal(r.changed, true);
  assert.equal(state.deletedExercises["1-2"], true);
  assert.equal(state.deletedExercises["3-2"], true, "already hidden stays hidden");
  assert.equal(JSON.stringify({ done: state.done, log: state.log, actualWeight: state.actualWeight, templates: state.templates }), before, "ticks, logs and template arrays untouched");
  assert.equal(planSummary(r), "0 added, 0 updated, 1 hidden (1-2)");
  // Running again with the same sheet changes nothing.
  const again = syncPlan(state, rows);
  assert.equal(again.changed, false);
  assert.deepEqual(again.removed, []);
});

test("putting the row back brings the same exercise back, not a duplicate", () => {
  const state = fixture();
  syncPlan(state, parsePlanRows(ALL_ROWS.filter((r) => r[1] !== "Curl")));
  const r = syncPlan(state, parsePlanRows([...ALL_ROWS.filter((r) => r[1] !== "Curl"), ["Pull", "curl", 2, 15, "", ""]]));
  assert.equal(r.restored, 1);
  assert.equal(state.deletedExercises["1-2"], undefined);
  assert.deepEqual(state.exerciseOverrides["1-2"], { reps: 15 });
  assert.deepEqual(state.customExercises, {}, "no duplicate custom exercise");
});

test("a row for an exercise hidden earlier un-hides it", () => {
  const state = fixture();
  const r = syncPlan(state, parsePlanRows([...ALL_ROWS, ["Legs", "Lunge X", 3, 8, "", ""]]));
  assert.equal(r.restored, 1);
  assert.equal(state.deletedExercises["3-2"], undefined);
  assert.deepEqual(r.removed, []);
});

test("a sheet-added exercise is hidden again when its row goes", () => {
  const state = fixture();
  syncPlan(state, parsePlanRows([...ALL_ROWS, ["Legs", "Calf X", 3, 12, 20, "Machine"]]));
  assert.deepEqual(state.customExercises[3], [{ name: "Calf X", sets: 3, reps: 12, sub: "Machine", weight: "20" }]);
  const r = syncPlan(state, parsePlanRows(ALL_ROWS));
  assert.deepEqual(r.removed, ["3-3"]);
  assert.equal(state.customExercises[3].length, 1, "kept in the array so indexes don't shift");
});

test("guard: an empty Plan tab or a failed parse never hides anything", () => {
  for (const raw of [[], [[]], [["", ""]], [["Focus only"]]] as unknown[][][]) {
    const state = fixture();
    const r = syncPlan(state, parsePlanRows(raw));
    assert.deepEqual(r.removed, []);
    assert.equal(r.changed, false);
    assert.deepEqual(state.deletedExercises, { "3-2": true });
    assert.match(r.notes.join(" "), /not hiding 7 exercise\(s\).*no exercise rows/);
  }
});

test("guard: a row with an unknown focus (e.g. a renamed day) stops all hiding that run", () => {
  const state = fixture();
  const rows = parsePlanRows([...ALL_ROWS.filter((r) => r[0] !== "Legs"), ["Leg day", "Squat X", 5, 5, "", ""]]);
  const r = syncPlan(state, rows);
  assert.deepEqual(r.removed, []);
  assert.equal(state.deletedExercises["3-0"], undefined);
  assert.match(r.notes.join(" "), /no template with focus "Leg day"/);
});

test("guard: hiding more than half, or all, of the plan in one run is refused", () => {
  const state = fixture();
  const r = syncPlan(state, parsePlanRows(ALL_ROWS.slice(0, 3)));
  assert.deepEqual(r.removed, []);
  assert.match(r.removalBlocked, /hide 4 of 7 exercises in one run/);
  const r2 = syncPlan(fixture(), parsePlanRows([["Rest", "Walk", 1, 1, "", ""]]));
  assert.deepEqual(r2.removed, []);
  assert.ok(r2.removalBlocked, "the duplicated Rest focus is skipped and nothing is hidden");
  // Exactly half is allowed (3 of 7 hidden).
  const r3 = syncPlan(fixture(), parsePlanRows(ALL_ROWS.slice(0, 4)));
  assert.deepEqual(r3.removed, ["1-2", "3-0", "3-1"]);
});

test("templates sharing a focus are never touched", () => {
  const state = fixture();
  state.templates[2].exercises = [{ name: "Walk", sets: 1, reps: 1 }];
  state.templates[4].exercises = [{ name: "Walk", sets: 1, reps: 1 }];
  const r = syncPlan(state, parsePlanRows(ALL_ROWS));
  assert.deepEqual(r.removed, []);
  assert.equal(r.changed, false);
});

test("no templates yet: nothing applied, nothing hidden", () => {
  const r = syncPlan({ log: [] }, parsePlanRows(ALL_ROWS));
  assert.equal(r.changed, false);
  assert.equal(r.skipped, 7);
});

test("updates still work as before", () => {
  const state = fixture();
  assert.equal(applyPlanRow(state, { focus: "Push", exercise: "Press B", sets: 4 }).status, "updated");
  assert.deepEqual(state.exerciseOverrides["0-1"], { sets: 4 });
  assert.equal(applyPlanRow(state, { focus: "Push", exercise: "Press A", weight: "50" }).status, "unchanged");
});

test("the function re-reads the row before writing and never splices exercises out", () => {
  const src = fs.readFileSync(path.join(import.meta.dirname, "index.ts"), "utf8");
  const plan = fs.readFileSync(path.join(import.meta.dirname, "plan.ts"), "utf8");
  assert.match(src, /import \{ parsePlanRows, planSummary, syncPlan \} from "\.\/plan\.ts";/);
  assert.match(src, /target = freshRow\.state;\s*result = syncPlan\(target, rows\);/);
  assert.match(src, /state: target, updated_at/);
  assert.doesNotMatch(plan, /\.splice\(|delete state\.(done|log|actualWeight|actualReps|rpe)\b/);
});
