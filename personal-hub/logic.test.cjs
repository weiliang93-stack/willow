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

test("renewals: his own policies only, no car, no amounts or numbers", () => {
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
  assert.deepEqual(v.past, []);
  assert.deepEqual(v.soon.map((x) => x.id), ["ins-0"]);
  assert.deepEqual(v.later.map((x) => x.id), ["r2"]);
  assert.deepEqual(v.undated.map((x) => x.title), ["Passport expiry", "Term life"]);
  const text = JSON.stringify(v);
  assert.ok(!text.includes("Spouse") && !text.includes("Old plan"));
  assert.ok(!/premium|amount|1000|500|car-coe|car-roadtax|car-insurance/.test(text));
});

test("a multi-day trip shows as away, badminton stays on the week, next shift is after it", () => {
  const events = [];
  for (let d = 29; d <= 30; d++) events.push({ id: "t" + d, title: "JAPAN TRIP", date: "2026-11-" + d, allDay: true });
  for (let d = 1; d <= 11; d++) events.push({ id: "tDec" + d, title: "JAPAN TRIP", date: "2026-12-" + String(d).padStart(2, "0"), allDay: true });
  events.push({ id: "b", title: "Badminton", date: "2026-11-28", start: "07:00", end: "09:00" });
  events.push({ id: "s", title: "INSPIRE MEDICAL", date: "2026-12-14", allDay: true });
  const weeks = L.workWeeks(events, "2026-11-29");
  assert.equal(weeks[0].days[5].items[0].kind, "badminton");
  assert.equal(weeks[0].days[6].items[0].kind, "away");
  assert.equal(weeks[1].days[4].items[0].kind, "away"); // Fri 4 Dec
  const away = L.currentAway(events, "2026-11-29");
  assert.deepEqual(away, { label: "JAPAN TRIP", start: "2026-11-29", end: "2026-12-11" });
  assert.equal(L.currentAway(events, TODAY), null);
  const next = L.nextShift(events, "2026-11-29");
  assert.equal(next.date, "2026-12-14");
  assert.equal(next.label, "Inspire Medical Clinic");
});

test("seed and repo files carry no identifiers or money", () => {
  const text = JSON.stringify(seed);
  assert.ok(!/[STFG]\d{7}[A-Z]/.test(text), "no NRIC-shaped strings");
  assert.ok(!/\b[A-Z]\d{7}[A-Z]\b/.test(text), "no passport-shaped strings");
  assert.ok(!/\$\s?\d/.test(text), "no amounts");
  for (const file of ["script.js", "logic.js", "money.js", "seed.js", "index.html", "README.md"]) {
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
  for (const tab of ["week", "work", "health", "diary", "workout", "money", "budget"]) {
    assert.match(html, new RegExp(`data-tab="${tab}"`));
  }
  assert.match(html, /data-src="\.\.\/diary-app\/"/);
  assert.match(html, /data-src="\.\.\/training-app\/"/);
  assert.match(html, /data-src="\.\.\/expense-tracker\/"/);
  assert.match(html, /<section id="embed-budget"[^>]*data-embed="budget"[\s\S]*?data-src="\.\.\/expense-tracker\/"/, "the tracker is its own Budget tab");
  assert.doesNotMatch(html, /id="embed-money"|id="money-summary"|embed-money-frame/, "Money no longer embeds the tracker");
  assert.doesNotMatch(html, /data-tab="renewals"/, "Renewals is gone from the nav");
  assert.deepEqual([...html.matchAll(/<button type="button" data-tab="([a-z]+)"/g)].map((m) => m[1]), ["week", "work", "health", "diary", "workout", "money", "budget"], "final tab order");
  assert.doesNotMatch(script, /renderRenewals|renewalRow|pullState\(\s*["']familyhub["']\)/, "no Renewals page and no Family Hub read");
  assert.match(script, /money: renderMoney/, "Money is a plain page now");
  assert.match(script, /EMBED_TABS = \{[\s\S]*budget: \{ src: "\.\.\/expense-tracker\/"/);
  assert.doesNotMatch(html, /data-src="\.\.\/money\//);
  assert.doesNotMatch(html, /data-tab="habits"/);
  assert.match(script, /const TABS = \["week", "work", "health", "diary", "workout", "money", "budget"\]/);
  assert.doesNotMatch(script, /pushState(?:Now)?\(\s*["'](?:expenses|diary|training|investment)["']/);
  assert.doesNotMatch(script, /pullState\(\s*["'](?:expenses|diary|investment)["']/);
  assert.match(script, /pullState\(\s*["']training["']\)|pullState\("training"\)/, "Health still reads the training row");
  assert.doesNotMatch(script, /pushState(?:Now)?\(\s*["']expenses_automation["']/);
  // Money code lives only in money.js: no figure formatting or finance fields elsewhere.
  const logicSrc = fs.readFileSync(path.join(__dirname, "logic.js"), "utf8");
  for (const [name, src] of [["script.js", script], ["logic.js", logicSrc]]) {
    assert.doesNotMatch(src, /formatMoney|monthlyBudget|currentBalance|excludedExpenses|tripSpend\(/, `${name} has no money code`);
  }
  assert.match(html, /<script src="money\.js\?v=/, "money.js is loaded before script.js");
  assert.ok(html.indexOf("money.js") < html.indexOf("script.js?v="), "money.js loads first");
  assert.match(script, /M\.summaryHtml\(/);
  assert.match(html, /<script src="tasks\.js\?v=/, "tasks.js is loaded before script.js");
  assert.ok(html.indexOf("tasks.js") < html.indexOf("script.js?v="), "tasks.js loads first");
  assert.match(script, /invokeFunction\("personalhub-tasks", \{ action: "list", today: TK\.localDay\(new Date\(\)\) \}\)/, "Today's tasks reads through the Edge Function");
  assert.match(script, /action: done \? "complete" : "reopen"/, "ticking goes through the Edge Function too");
  assert.match(script, /TK\.cardHtml\(tasks\)/, "the card sits on the Week tab");
  assert.match(script, /invokeFunction\("personalhub-tasks", \{ action: "add"/, "adding goes through the Edge Function");
  assert.equal((script.match(/today: TK\.localDay\(new Date\(\)\)/g) || []).length, 4, "list, tick, add and the reload after add all send the device's local date");
  assert.match(script, /visibilitychange/, "the card reloads when the page comes back on a new day");
  assert.match(script, /form\[data-task-add\]/, "the add form is handled by event delegation on main");
  assert.doesNotMatch(script + html, /tasks\.googleapis|oauth2\.googleapis|GTASKS_|refresh_token/, "no Google endpoint or credential in the browser code");
  assert.doesNotMatch(script, /expenses_automation|tripRows|tripSpendFromRow|readStatus\.trips/, "trip spend is gone and the hub no longer reads the automation row");
  assert.match(script, /invokeFunction\("personalhub-money-sync"/, "Sync now calls the Edge Function");
  assert.match(script, /state\.money = remote\.state\.money/, "Sync now adopts only the money key");
  assert.doesNotMatch(script, /pushState(?:Now)?\(\s*APP,\s*(?:next|state)[^)]*\)[^;]*money-sync/i);
  assert.match(css, /repeat\(7,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(html, /\?v=20261207a/);
});

test("recovery view: latest, 7 and 30 day windows, nothing invented", () => {
  const recovery = {
    source: "Wellness Project (fictional)",
    syncedAt: "2026-11-25T09:00:00+08:00",
    sleep: [
      { date: "2026-10-30", hours: 5, score: 80 },
      { date: "2026-11-20", hours: 6, score: null },
      { date: "2026-11-24", hours: 8, score: 90 },
      { date: "2026-11-25", hours: 7, score: 85 },
    ],
    rhr: [{ date: "2026-11-24", bpm: 50 }, { date: "2026-11-25", bpm: 52 }],
    hrv: [],
  };
  const v = L.recoveryView(recovery, TODAY);
  const by = Object.fromEntries(v.metrics.map((m) => [m.key, m]));
  assert.equal(v.anyData, true);
  assert.equal(v.newest, "2026-11-25");
  assert.equal(by.sleepHours.latest.value, 7);
  assert.equal(by.sleepHours.latest.daysAgo, 0);
  assert.equal(by.sleepHours.w7.n, 3);
  assert.equal(by.sleepHours.w7.avg, 7);
  assert.equal(by.sleepHours.w30.n, 4, "30-day window starts 27 Oct, so 30 Oct counts");
  assert.equal(by.sleepHours.w30.avg, 6.5);
  assert.equal(by.sleepHours.trend, 0.5);
  assert.equal(by.sleepScore.w7.n, 2, "null scores are skipped, not counted as zero");
  assert.equal(by.sleepScore.latest.value, 85);
  assert.equal(by.rhr.w30.avg, 51);
  assert.equal(by.hrv.available, false);
  assert.equal(by.hrv.latest, null);
  assert.equal(by.hrv.w7.avg, null);
  assert.equal(by.hrv.trend, null);
});

test("recovery view: stale data keeps the latest reading but has no window average", () => {
  const v = L.recoveryView({ rhr: [{ date: "2026-10-20", bpm: 55 }] }, TODAY);
  const rhr = v.metrics.find((m) => m.key === "rhr");
  assert.equal(rhr.latest.daysAgo, 36);
  assert.equal(rhr.w7.n, 0);
  assert.equal(rhr.w7.avg, null);
  assert.equal(rhr.w30.avg, null);
  assert.equal(rhr.trend, null);
  assert.equal(v.metrics.find((m) => m.key === "sleepHours").available, false);
});

test("recovery view: missing or malformed snapshot", () => {
  assert.equal(L.recoveryView(undefined, TODAY), null);
  assert.equal(L.recoveryView([], TODAY), null);
  const empty = L.recoveryView({ sleep: "bad", rhr: [{ date: "nope", bpm: 50 }, { date: "2026-11-25", bpm: "x" }] }, TODAY);
  assert.equal(empty.anyData, false);
  assert.equal(empty.newest, null);
  assert.ok(empty.metrics.every((m) => !m.available));
});

test("recovery card is wired into the Health tab and the public repo holds no snapshot", () => {
  const script = fs.readFileSync(path.join(__dirname, "script.js"), "utf8");
  const seedText = fs.readFileSync(path.join(__dirname, "seed.js"), "utf8");
  assert.match(script, /renderRecovery\(day\)/);
  assert.match(script, /Not available/);
  assert.equal(seed.PERSONAL_HUB_SEED ? seed.PERSONAL_HUB_SEED.health.recovery : seed.health.recovery, undefined);
  assert.doesNotMatch(seedText, /recovery/i);
});

test("saved tab: removed and old values land on a valid tab", () => {
  const tabs = ["week", "work", "health", "diary", "workout", "money", "budget"];
  assert.equal(L.resolveTab("renewals", tabs), "week");
  assert.equal(L.resolveTab("budget", tabs), "budget");
  assert.equal(L.resolveTab("money", tabs), "money");
  assert.equal(L.resolveTab("habits", tabs), "week");
  assert.equal(L.resolveTab(null, tabs), "week");
  assert.equal(L.resolveTab(undefined, tabs), "week");
  assert.equal(L.resolveTab("__proto__", tabs), "week");
});

test("renewals data is kept in the row even though the tab is gone", () => {
  const script = fs.readFileSync(path.join(__dirname, "script.js"), "utf8");
  assert.match(script, /if \(!Array\.isArray\(s\.renewals\)\) s\.renewals = clone\(SEED\.renewals\)/, "normalize keeps the renewals key so whole-state saves don't drop it");
  assert.doesNotMatch(script, /delete s\.renewals|s\.renewals = \[\]/);
});

test("week briefing: needs you first (renewals with their next action, clashes, open tasks), then today in time order", () => {
  const renewals = [
    { id: "r1", title: "Store card", date: "2026-11-20", action: "Use it once" },
    { id: "r2", title: "Policy A", date: "2026-12-20", action: "Check the portal and pay" },
    { id: "r3", title: "Policy B", date: "2026-12-10", action: "GIRO; act only if it fails", auto: true },
    { id: "r4", title: "Licence", date: "2027-03-31", action: "Do the course" },
    { id: "r5", title: "No date" },
  ];
  const events = [
    { date: TODAY, start: "14:00", end: "18:00", kind: "tm-wc", label: "WC TM" },
    { date: TODAY, start: "09:00", end: "13:00", kind: "clinic", label: "Clinic" },
    { date: TODAY, allDay: true, kind: "off", label: "Off" },
    { date: L.addDays(TODAY, 1), start: "09:00", end: "12:00", kind: "clinic", label: "Clinic" },
    { date: L.addDays(TODAY, 1), start: "10:00", end: "11:00", kind: "locum", label: "Locum" },
  ];
  const tasks = { status: "ready", items: [{ overdueDays: 3, done: false }, { overdueDays: 0, done: false }, { overdueDays: 0, done: true }] };
  const view = L.briefingView({ events, tasks, renewals, today: TODAY });
  assert.deepEqual(view.needs.map((n) => n.kind), ["renewal", "renewal", "clash", "tasks"]);
  assert.equal(view.needs[0].id, "r1", "overdue first");
  assert.equal(view.needs[0].action, "Use it once");
  assert.equal(view.needs[0].days, -5);
  assert.equal(view.needs[1].id, "r2");
  assert.ok(!view.needs.some((n) => n.id === "r3"), "automatic renewals stay out until overdue");
  assert.ok(!view.needs.some((n) => n.id === "r4"), "more than 30 days out stays in the list below");
  assert.equal(view.needs[2].date, L.addDays(TODAY, 1));
  assert.deepEqual(view.needs[3], { kind: "tasks", open: 2, overdue: 1 });
  assert.deepEqual(view.today.map((e) => e.label), ["Off", "Clinic", "WC TM"]);
  assert.deepEqual(view.upcoming.map((r) => r.id), ["r3", "r4"]);
  assert.equal(view.renewals.undated.length, 1);
  const quiet = L.briefingView({ events: [], tasks: { status: "loading", items: [] }, renewals: [], today: TODAY });
  assert.deepEqual(quiet.needs, []);
  assert.deepEqual(quiet.today, []);
});

test("week briefing: an automatic renewal that is overdue does need him", () => {
  const view = L.briefingView({ events: [], tasks: null, renewals: [{ id: "a", title: "GIRO policy", date: "2026-11-20", action: "Check it went through", auto: true }], today: TODAY });
  assert.equal(view.needs.length, 1);
  assert.equal(view.needs[0].id, "a");
});

test("labs view: trends over time, newest last, with the recheck date", () => {
  const view = L.labsView(
    {
      recheck: { date: "2027-02-19", note: "Repeat panel" },
      markers: [
        { name: "Marker A", unit: "mmol/L", results: [{ date: "2026-11-01", value: 3.4 }, { date: "2026-05-01", value: "3.9" }, { date: "bad", value: 1 }, { date: "2026-08-01", value: "" }] },
        { name: "Marker B", unit: "%", results: [] },
        { name: "", results: [{ date: "2026-01-01", value: 1 }] },
      ],
    },
    TODAY
  );
  assert.deepEqual(view.recheck, { date: "2027-02-19", note: "Repeat panel", days: 86 });
  assert.equal(view.markers.length, 1, "markers with no usable results are left out");
  assert.deepEqual(view.markers[0].series.map((p) => p.value), [3.9, 3.4]);
  assert.equal(view.markers[0].change, -0.5);
  assert.deepEqual(L.labsView(undefined, TODAY), { recheck: null, markers: [] });
});

test("meal tally entry point is on only from 14 Dec 2026 to 4 Jan 2027", () => {
  assert.equal(L.mealTallyOn("2026-12-13"), false);
  assert.equal(L.mealTallyOn("2026-12-14"), true);
  assert.equal(L.mealTallyOn("2027-01-04"), true);
  assert.equal(L.mealTallyOn("2027-01-05"), false);
  const diary = require("../diary-app/meal-tally.js");
  assert.deepEqual(L.MEAL_TALLY_WINDOW, diary.WINDOW, "hub and diary use the same window");
});

test("Week and Health wiring: briefing above the hero, renewals section, labs and the tally button", () => {
  const script = fs.readFileSync(path.join(__dirname, "script.js"), "utf8");
  assert.match(script, /\$\{header\("Work week"\)\}\$\{briefingHtml\(brief, day\)\}\$\{hero\}/);
  assert.match(script, /L\.briefingView\(\{ events, tasks, renewals: state\.renewals, today: day \}\)/);
  assert.match(script, /renewalsSection\(brief\)/);
  assert.match(script, /Nothing needs you this morning\./);
  assert.match(script, /field\("action", "text", "Next action", item\.action\)/);
  assert.match(script, /sectionHead\("Labs"/);
  assert.match(script, /No lab results saved yet\./);
  assert.match(script, /data-meal-tally/);
  assert.match(script, /#meal-tally/);
  assert.doesNotMatch(script, /pullState\(\s*["']diary["']/, "the hub still never reads the diary row");
});
