// Run from the repo root: node --test personal-hub/logic.test.cjs
// All data here is fictional.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const L = require("./logic.js");
const seed = require("./seed.js");

const TODAY = "2026-11-25"; // a Wednesday

test("Singapore day, not UTC", () => {
  assert.equal(L.sgToday(new Date("2026-11-24T16:30:00Z")), "2026-11-25");
  assert.equal(L.sgToday(new Date("2026-11-25T15:59:00Z")), "2026-11-25");
});

test("work week covers this Monday to next Sunday", () => {
  const weeks = L.workWeeks([], TODAY);
  assert.equal(weeks.length, 2);
  assert.equal(weeks[0].start, "2026-11-23");
  assert.equal(weeks[1].start, "2026-11-30");
  assert.equal(weeks[1].days[6].date, "2026-12-06");
  assert.equal(weeks[0].days[2].isToday, true);
});

test("WhiteCoat TM and FHG TM overlapping is not a clash; other overlaps are", () => {
  const events = [
    { id: "a", title: "WC TM 8am-1pm", date: "2026-11-24", start: "08:00", end: "13:00", allDay: false },
    { id: "b", title: "FHG TM 8am-1pm", date: "2026-11-24", start: "08:00", end: "13:00", allDay: false },
    { id: "c", title: "WC TM 2pm-6pm", date: "2026-11-26", start: "14:00", end: "18:00", allDay: false },
    { id: "d", title: "FHG locum Emedicus", date: "2026-11-26", start: "15:00", end: "19:00", allDay: false },
  ];
  const week = L.workWeeks(events, TODAY)[0];
  const tue = week.days[1].items;
  assert.deepEqual(tue.map((e) => [e.kind, e.clash]), [["tm-wc", false], ["tm-fhg", false]]);
  const thu = week.days[3].items;
  assert.deepEqual(thu.map((e) => e.clash), [true, true]);
  assert.equal(week.shifts, 4);
  assert.equal(week.clashes, 2);
});

test("private events are dropped and titles become labels", () => {
  const events = L.normalizeEvents([
    { id: "x", title: "Lunch with someone", date: "2026-11-25", start: "12:00", end: "13:00", allDay: false },
    { id: "y", title: "INSPIRE MEDICAL", date: "2026-11-26", allDay: true },
    { id: "z", title: "Appointment - NO WORK", date: "2026-11-27", allDay: true },
  ]);
  assert.deepEqual(events.map((e) => [e.kind, e.label]), [["clinic", "Inspire Medical Clinic"], ["off", "No work"]]);
});

test("snapshot events keep their stored kind", () => {
  const events = L.normalizeEvents([{ id: "s", kind: "cover", label: "Inspire cover", date: "2026-11-28", allDay: true }]);
  assert.equal(events[0].kind, "cover");
  assert.equal(L.nextShift(events, TODAY), null, "cover is not his shift");
});

test("only full scans count; fat mass is weight minus lean", () => {
  const s = L.scanSummary([
    { date: "2026-10-02", weightKg: 70.0, bodyFatPct: 14.0, leanKg: 60.0 },
    { date: "2026-10-20", weightKg: 70.0 },
    { date: "2026-11-03", weightKg: 71.0, bodyFatPct: 13.5, leanKg: 61.5 },
  ], TODAY);
  assert.equal(s.count, 2);
  assert.equal(s.latest.fatKg, 9.5);
  assert.equal(s.deltas.weightKg, 1);
  assert.equal(s.deltas.leanKg, 1.5);
  assert.equal(s.deltas.fatKg, -0.5);
  assert.equal(s.daysSince, 22);
  assert.equal(L.scanSummary([], TODAY), null);
});

test("strength reads the top set per day from the training log", () => {
  const log = [
    { date: "2026-10-20", exercise: "Squat", weight: "60" },
    { date: "2026-10-27", exercise: "Squat", weight: "62" },
    { date: "2026-11-24", exercise: "Squat", weight: "66" },
    { date: "2026-11-24", exercise: "Squat", weight: "68" },
    { date: "2026-11-24", exercise: "Lateral Raise", weight: "9" },
    { date: "2026-11-23", exercise: "Deadlift", weight: "" },
  ];
  const [squat, deadlift] = L.strengthView(log, TODAY);
  assert.equal(squat.latest.kg, 68);
  assert.equal(squat.base.date, "2026-10-27");
  assert.equal(squat.change, 6);
  assert.equal(squat.sessions, 3);
  assert.equal(deadlift.latest, null);
  assert.equal(L.trainingDays(log, TODAY, 28), 2, "23 and 24 Nov; October is outside 4 weeks");
});

test("habit tasks are those named in habitTitles; done items are left out", () => {
  const snap = {
    items: [
      { id: "1", title: "Renew clinic licence", due: "2026-11-20" },
      { id: "4", title: "Meditate", due: "2026-11-25" },
      { id: "6", title: "Meditate", done: true, due: "2026-11-24" },
      { id: "7", title: "Daily Cardio", due: "2026-11-20" },
    ],
    habitTitles: ["Meditate", "Daily Cardio"],
  };
  const habits = L.habitsView(snap, TODAY);
  assert.deepEqual(habits.map((t) => [t.id, t.dueToday, t.overdue]), [["7", false, true], ["4", true, false]]);
  assert.equal(L.isHabit({ title: "Renew clinic licence" }, snap.habitTitles), false);
});

test("renewals: his own policies and car dates only, no amounts or numbers", () => {
  const family = {
    car: { model: "Example car", coeExpiry: "2034-01-01", roadTax: { end: "2026-11-01", amount: 500 }, insurance: { end: "2026-12-10", insurer: "Example Insurer", premium: 1000 } },
    insurance: {
      policies: [
        { name: "Health plan", person: "Wei Liang", status: "active", nextDue: "2026-12-04", category: "Health", frequency: "monthly", premium: 50 },
        { name: "Old plan", person: "Wei Liang", status: "cancelled", nextDue: "2026-12-01" },
        { name: "Spouse plan", person: "Zhen Ling", status: "active", nextDue: "2026-12-02" },
        { name: "Term life", person: "Wei Liang", status: "active", nextDue: null },
      ],
    },
  };
  const personal = { renewals: [{ id: "r1", title: "Passport expiry", date: "" }, { id: "r2", title: "Course renewal", date: "2027-11-01" }] };
  const v = L.renewalsView(personal, family, TODAY);
  assert.deepEqual(v.past.map((x) => x.id), ["car-roadtax"]);
  assert.deepEqual(v.soon.map((x) => x.id), ["ins-0", "car-insurance"]);
  assert.deepEqual(v.later.map((x) => x.id), ["r2", "car-coe"]);
  assert.deepEqual(v.undated.map((x) => x.title), ["Passport expiry", "Term life"]);
  const text = JSON.stringify(v);
  assert.ok(!text.includes("Spouse") && !text.includes("Old plan"));
  assert.ok(!/premium|amount|1000|500/.test(text));
});

test("badminton: chasing until 3 others confirm", () => {
  const state = { badminton: { needed: 3, next: { date: "2026-11-28", time: "07:00-09:00", venue: "Example Hall" }, confirmed: ["A", "B"], pending: ["C"] } };
  let b = L.badmintonView(state, [], TODAY);
  assert.equal(b.status, "chasing");
  assert.equal(b.missing, 1);
  state.badminton.confirmed.push("C");
  b = L.badmintonView(state, [], TODAY);
  assert.equal(b.status, "full");
  const past = L.badmintonView({ badminton: { next: { date: "2026-11-01" }, last: { date: "2026-11-01" } } }, [], TODAY);
  assert.equal(past.status, "none");
  const cal = L.badmintonView({}, [{ id: "g", title: "Badminton Example", date: "2026-11-29", start: "08:00", end: "10:00" }], TODAY);
  assert.equal(cal.calendarGame.date, "2026-11-29");
});

test("seed and repo files carry no identifiers or money", () => {
  const text = JSON.stringify(seed);
  assert.ok(!/[STFG]\d{7}[A-Z]/.test(text), "no NRIC-shaped strings");
  assert.ok(!/\b[A-Z]\d{7}[A-Z]\b/.test(text), "no passport-shaped strings");
  assert.ok(!/\$\s?\d/.test(text), "no amounts");
  for (const file of ["script.js", "logic.js", "seed.js", "index.html", "README.md"]) {
    const body = fs.readFileSync(path.join(__dirname, file), "utf8");
    assert.ok(!/calendar\.google\.com\/calendar\/ical\//.test(body), `${file} has no iCal address`);
    assert.ok(!/[STFG]\d{7}[A-Z]/.test(body), `${file} has no NRIC-shaped strings`);
    assert.ok(!/penny/i.test(body), `${file} does not name the finance assistant`);
  }
});

test("safe links only", () => {
  assert.equal(L.safeUrl("javascript:alert(1)"), "");
  assert.equal(L.safeUrl("https://drive.google.com/x"), "https://drive.google.com/x");
});

test("hub shells diary, training and expenses; it does not take over their rows", () => {
  const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  const script = fs.readFileSync(path.join(__dirname, "script.js"), "utf8");
  const css = fs.readFileSync(path.join(__dirname, "style.css"), "utf8");
  for (const tab of ["week", "health", "renewals", "habits", "diary", "workout", "budget"]) {
    assert.match(html, new RegExp(`data-tab="${tab}"`));
  }
  assert.match(html, /data-src="\.\.\/diary-app\/"/);
  assert.match(html, /data-src="\.\.\/training-app\/"/);
  assert.match(html, /data-src="\.\.\/expense-tracker\/"/);
  assert.doesNotMatch(html, /data-src="\.\.\/money\//);
  assert.match(script, /const TABS = \["week", "health", "renewals", "habits", "diary", "workout", "budget"\]/);
  assert.doesNotMatch(script, /pushState(?:Now)?\(\s*["'](?:expenses|diary|training|investment)["']/);
  assert.doesNotMatch(script, /pullState\(\s*["'](?:expenses|diary|investment)["']/);
  assert.match(script, /pullState\(\s*["']training["']\)|pullState\("training"\)/, "Health still reads the training row");
  assert.doesNotMatch(script, /formatMoney|monthlyBudget|currentBalance/);
  assert.match(css, /repeat\(7,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(html, /\?v=20261129c/);
});
