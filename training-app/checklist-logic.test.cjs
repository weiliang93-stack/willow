// Run from the repo root: node --test training-app/checklist-logic.test.cjs
// All data here is fictional.
const test = require("node:test");
const assert = require("node:assert/strict");
const L = require("./checklist-logic.js");

test("weekKeyFor is the Monday of that week", () => {
  assert.equal(L.weekKeyFor(new Date(2026, 10, 30)), "2026-11-30"); // Monday
  assert.equal(L.weekKeyFor(new Date(2026, 11, 5)), "2026-11-30"); // Saturday
  assert.equal(L.weekKeyFor(new Date(2026, 11, 6)), "2026-11-30"); // Sunday
  assert.equal(L.weekKeyFor(new Date(2026, 11, 7)), "2026-12-07"); // next Monday
});

test("dateForSlot maps Mon=0 .. Sun=6 onto calendar dates", () => {
  assert.equal(L.dateForSlot("2026-11-30", 0), "2026-11-30");
  assert.equal(L.dateForSlot("2026-11-30", 5), "2026-12-05");
  assert.equal(L.dateForSlot("2026-11-30", 6), "2026-12-06");
});

test("future day tabs store ticks under today, not the future date", () => {
  // Saturday tab opened on Monday 30 Nov
  assert.equal(L.checklistDateForSlot("2026-11-30", 5, "2026-11-30"), "2026-11-30");
  // Sunday tab opened on Monday 30 Nov
  assert.equal(L.checklistDateForSlot("2026-11-30", 6, "2026-11-30"), "2026-11-30");
  // The real Saturday later in the week uses Saturday's date
  assert.equal(L.checklistDateForSlot("2026-11-30", 5, "2026-12-05"), "2026-12-05");
  // Sunday on Sunday
  assert.equal(L.checklistDateForSlot("2026-11-30", 6, "2026-12-06"), "2026-12-06");
  // Friday tab on Saturday (late) still uses Friday's date
  assert.equal(L.checklistDateForSlot("2026-11-30", 4, "2026-12-05"), "2026-12-04");
  // Today's tab uses today
  assert.equal(L.checklistDateForSlot("2026-11-30", 1, "2026-12-01"), "2026-12-01");
});

test("checklist keys include the calendar date", () => {
  assert.equal(L.checklistKey("2026-11-30", 5, 0, 0), "2026-11-30-5-0-0");
  assert.equal(L.isDatedChecklistKey("2026-11-30-5-0-0"), true);
  assert.equal(L.isDatedChecklistKey("5-0-0"), false);
  assert.equal(L.isLegacyChecklistKey("5-0-0"), true);
  assert.equal(L.isLegacyChecklistKey("2026-11-30-5-0-0"), false);
});

test("migrate moves week-scoped ticks onto the log date and drops legacy keys", () => {
  const state = {
    done: {
      "0-0-0": true,
      "0-0-1": true,
      "0-0-2": true,
      "0-1-0": true,
      "0-1-1": true,
      "5-0-0": true,
      "5-0-1": true,
      "1-0-0": true,
    },
    actualWeight: { "5-0-0": "16", "5-0-1": "16", "0-0-0": "57", "1-0-0": "58" },
    actualReps: { "5-0-0": "10", "5-0-1": "10", "0-0-0": "5", "1-0-0": "5" },
    rpe: { "5-0-0": "8", "5-0-1": "9", "0-0-0": "7", "1-0-0": "8" },
    log: [
      { date: "2026-11-30", templateIdx: 5, exIdx: 0, setNumber: 1, weight: "16", reps: "10", rpe: "8" },
      { date: "2026-11-30", templateIdx: 5, exIdx: 0, setNumber: 2, weight: "16", reps: "10", rpe: "9" },
      { date: "2026-11-30", templateIdx: 0, exIdx: 0, setNumber: 1, weight: "57", reps: "5", rpe: "7" },
      { date: "2026-11-30", templateIdx: 0, exIdx: 0, setNumber: 2, weight: "57", reps: "5", rpe: "7" },
      { date: "2026-11-30", templateIdx: 0, exIdx: 0, setNumber: 3, weight: "57", reps: "5", rpe: "7" },
      { date: "2026-11-30", templateIdx: 0, exIdx: 1, setNumber: 1, weight: "38", reps: "10", rpe: "8" },
      { date: "2026-11-30", templateIdx: 0, exIdx: 1, setNumber: 2, weight: "38", reps: "10", rpe: "8" },
      { date: "2026-12-01", templateIdx: 1, exIdx: 0, setNumber: 1, weight: "58", reps: "5", rpe: "8" },
      { date: "2026-11-21", templateIdx: 5, exIdx: 0, setNumber: 1, weight: "15", reps: "10", rpe: "8" },
    ],
  };

  assert.equal(L.migrateChecklistState(state, "2026-11-30"), true);

  assert.equal(state.done["5-0-0"], undefined);
  assert.equal(state.done["0-0-0"], undefined);
  assert.equal(state.done["1-0-0"], undefined);
  assert.equal(state.done["2026-11-30-5-0-0"], true);
  assert.equal(state.done["2026-11-30-5-0-1"], true);
  assert.equal(state.done["2026-11-30-0-0-0"], true);
  assert.equal(state.done["2026-11-30-0-0-2"], true);
  assert.equal(state.done["2026-11-30-0-1-1"], true);
  assert.equal(state.done["2026-12-01-1-0-0"], true);
  // Previous week's log stays in history only — no tick under that date
  assert.equal(state.done["2026-11-21-5-0-0"], undefined);
  assert.equal(state.actualWeight["2026-11-30-5-0-0"], "16");
  assert.equal(state.rpe["2026-11-30-5-0-1"], "9");

  const satKey = L.checklistKey(L.checklistDateForSlot("2026-11-30", 5, "2026-12-05"), 5, 0, 0);
  assert.equal(satKey, "2026-12-05-5-0-0");
  assert.equal(state.done[satKey], undefined, "Saturday 5 Dec must not inherit the Monday makeup ticks");

  const sunKey = L.checklistKey(L.checklistDateForSlot("2026-11-30", 6, "2026-12-06"), 0, 0, 0);
  assert.equal(sunKey, "2026-12-06-0-0-0");
  assert.equal(state.done[sunKey], undefined);

  // Viewing Sunday a day early (on Saturday) also must not inherit Monday's ticks
  const sunEarly = L.checklistKey(L.checklistDateForSlot("2026-11-30", 6, "2026-12-05"), 0, 0, 0);
  assert.equal(sunEarly, "2026-12-05-0-0-0");
  assert.equal(state.done[sunEarly], undefined);

  const tueKey = L.checklistKey(L.checklistDateForSlot("2026-11-30", 1, "2026-12-01"), 1, 0, 0);
  assert.equal(state.done[tueKey], true, "Tuesday's real session still shows as done on Tuesday");
});

test("migrate is a no-op when keys are already dated for this week", () => {
  const state = {
    done: { "2026-12-01-1-0-0": true },
    actualWeight: { "2026-12-01-1-0-0": "58" },
    actualReps: { "2026-12-01-1-0-0": "5" },
    rpe: { "2026-12-01-1-0-0": "8" },
    log: [{ date: "2026-12-01", templateIdx: 1, exIdx: 0, setNumber: 1, weight: "58", reps: "5", rpe: "8" }],
  };
  assert.equal(L.migrateChecklistState(state, "2026-11-30"), false);
  assert.deepEqual(state.done, { "2026-12-01-1-0-0": true });
});

test("migrate keeps dated prefills that have no log entry", () => {
  const state = {
    done: {},
    actualWeight: { "2026-12-03-2-2-0": "29" },
    actualReps: { "2026-12-03-2-2-0": "10" },
    rpe: {},
    log: [],
  };
  assert.equal(L.migrateChecklistState(state, "2026-11-30"), false);
  assert.equal(state.actualWeight["2026-12-03-2-2-0"], "29");
});

test("unlog only matches the session date, not an earlier week", () => {
  const older = { date: "2026-11-21", templateIdx: 5, exIdx: 0, setNumber: 1 };
  const makeup = { date: "2026-11-30", templateIdx: 5, exIdx: 0, setNumber: 1 };
  assert.equal(L.logEntryMatchesSet(older, 5, 0, 0, ["2026-12-05", "2026-12-05"]), false);
  assert.equal(L.logEntryMatchesSet(makeup, 5, 0, 0, ["2026-11-30", "2026-12-05"]), true);
  assert.equal(L.logEntryMatchesSet(makeup, 5, 0, 0, ["2026-12-05"]), false);
});

test("ad-hoc log rows with a negative template index are skipped", () => {
  const state = {
    done: {},
    actualWeight: {},
    actualReps: {},
    rpe: {},
    log: [{ date: "2026-11-30", templateIdx: -1, exIdx: -1, setNumber: 1, weight: "20", reps: "8", rpe: "7" }],
  };
  assert.equal(L.migrateChecklistState(state, "2026-11-30"), false);
  assert.deepEqual(state.done, {});
});
