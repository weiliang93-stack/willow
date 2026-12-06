// node --test teleconsult-tracker/shift-check.test.cjs
// Fictional calendar events only; no real trips, patients or bookings.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const SC = require("./shift-check.js");

let n = 0;
function ev(date, kind, extra) {
  n += 1;
  return Object.assign({ id: "e" + n, date, kind, allDay: true, start: null, end: null, label: kind }, extra || {});
}
const wc = (date, start, end) => ev(date, "tm-wc", { allDay: false, start: start || "08:00", end: end || "13:00", label: "WhiteCoat TM" });
const fhg = (date) => ev(date, "tm-fhg", { allDay: false, start: "08:00", end: "13:00", label: "FHG TM" });
const inspire = (date) => ev(date, "clinic", { label: "Inspire Medical Clinic" });
const trip = (date, label) => ev(date, "away", { label: label || "Example trip" });
const noWork = (date) => ev(date, "off", { label: "No work" });

function days(first, last, events, manual) {
  return SC.buildDays(first, last, { events, manualAway: manual || [] });
}

test("date helpers use plain ISO days", () => {
  assert.equal(SC.addDays("2027-02-28", 1), "2027-03-01");
  assert.equal(SC.diffDays("2026-12-06", "2027-01-04"), 29);
  assert.equal(SC.weekday("2027-01-04"), 1);
  assert.equal(SC.todayISO(new Date("2026-12-06T17:30:00Z")), "2026-12-07"); // Singapore is UTC+8
  assert.deepEqual(SC.monthsFrom("2026-11-20", 3).map((m) => m.key), ["2026-11", "2026-12", "2027-01"]);
  assert.equal(SC.monthsFrom("2027-02-10", 1)[0].last, "2027-02-28");
  assert.equal(SC.isISO("2027-02-30"), false);
});

test("calendar windows cover the whole range in 28-day steps", () => {
  const w = SC.calendarWindows("2026-12-01", "2027-02-28");
  assert.deepEqual(w, ["2026-12-01", "2026-12-29", "2027-01-26", "2027-02-23"]);
  assert.ok(SC.addDays(w[w.length - 1], 27) >= "2027-02-28");
});

test("projection follows the locum-tm-income rules", () => {
  // Mon 4 Jan, Sat 9 Jan, Sun 10 Jan 2027
  const d = days("2027-01-04", "2027-01-10", [inspire("2027-01-06"), inspire("2027-01-10"), trip("2027-01-07"), noWork("2027-01-08")]);
  const p = (date) => SC.projectDay(d[date]);
  assert.deepEqual([p("2027-01-04").wc, p("2027-01-04").fhg], [1, 1]); // plain weekday
  assert.deepEqual([p("2027-01-05").wc, p("2027-01-05").fhg], [1, 1]);
  assert.deepEqual([p("2027-01-06").wcKind, p("2027-01-06").fhg], ["inspire", 0]); // Inspire weekday: WC only
  assert.deepEqual([p("2027-01-07").wc, p("2027-01-07").fhg], [0, 0]); // trip
  assert.deepEqual([p("2027-01-08").wc, p("2027-01-08").fhg], [0, 0]); // no work
  assert.deepEqual([p("2027-01-09").wc, p("2027-01-09").fhg], [0, 0]); // plain Saturday
  assert.deepEqual([p("2027-01-10").wcKind, p("2027-01-10").fhg], ["inspire", 0]); // Inspire on a Sunday still projects WC
});

test("a genuine Inspire event beats a trip or a public holiday, and unusual overlaps are flagged", () => {
  const d = days("2027-02-08", "2027-02-10", [inspire("2027-02-08"), inspire("2027-02-09"), noWork("2027-02-09"), trip("2027-02-10"), inspire("2027-02-10")]);
  assert.equal(d["2027-02-08"].holiday, "Chinese New Year (observed)");
  assert.equal(d["2027-02-08"].away, false); // Inspire wins over the holiday
  assert.equal(d["2027-02-09"].away, false);
  assert.deepEqual(d["2027-02-09"].conflicts, ["inspire-and-no-work"]);
  assert.deepEqual(d["2027-02-10"].conflicts, ["inspire-in-away"]);
});

test("public holidays are away days for the projection", () => {
  const d = days("2027-03-25", "2027-03-29", []);
  assert.equal(d["2027-03-26"].holiday, "Good Friday");
  assert.deepEqual(SC.projectDay(d["2027-03-26"]), { wc: 0, wcKind: null, fhg: 0 });
  assert.equal(d["2027-03-26"].unavailable, false); // not away for Parkway or Air Doctor
  assert.deepEqual(SC.projectDay(d["2027-03-25"]), { wc: 1, wcKind: "std", fhg: 1 });
});

test("hand-added away days count, and removed ones do not", () => {
  const manual = [
    { id: "a-1111", kind: "s4k", from: "2027-04-12", to: "2027-04-12", updatedAt: "x" },
    { id: "a-2222", kind: "staycation", from: "2027-04-13", to: "2027-04-14", updatedAt: "x", deleted: true },
  ];
  const d = days("2027-04-12", "2027-04-14", [], manual);
  assert.equal(d["2027-04-12"].away, true);
  assert.deepEqual(d["2027-04-12"].labels, ["S4K closed"]);
  assert.equal(d["2027-04-13"].away, false);
});

function month(first, last, events, manual) {
  const key = first.slice(0, 7);
  const dm = days(first, last, events, manual);
  return SC.monthCheck({ key, first, last }, dm);
}

test("nothing on the calendar yet: projected counts, 'not confirmed' status, no mismatch", () => {
  // Jun 2027: 22 weekdays, one is Inspire (Wed 2 Jun), one is a trip day (Mon 7 Jun)
  const m = month("2027-06-01", "2027-06-30", [inspire("2027-06-02"), trip("2027-06-07")]);
  assert.equal(m.status, "unconfirmed");
  assert.equal(m.projected.fhg, 20); // 22 weekdays - 1 Inspire - 1 trip
  assert.equal(m.projected.wcStd, 20);
  assert.equal(m.projected.wcInspire, 1);
  assert.equal(m.projected.wc, 21);
  assert.deepEqual(m.confirmed, { wc: 0, wcStd: 0, wcInspire: 0, wcOther: 0, fhg: 0 });
});

test("confirmed shifts that match the projection report a match", () => {
  const events = [inspire("2027-05-03"), wc("2027-05-03", "09:00", "13:00"), wc("2027-05-04"), fhg("2027-05-04"), trip("2027-05-05"), trip("2027-05-06"), trip("2027-05-07")];
  // Only 3 and 4 May and the trip days: give every other weekday a pair so the month fully matches.
  for (let d = "2027-05-10"; d <= "2027-05-31"; d = SC.addDays(d, 1)) {
    if (SC.weekday(d) > 0 && SC.weekday(d) < 6 && !SC.HOLIDAYS[d]) { events.push(wc(d)); events.push(fhg(d)); }
  }
  const m = month("2027-05-03", "2027-05-31", events);
  assert.equal(m.confirmed.wcInspire, 1);
  assert.equal(m.confirmed.wcStd, m.confirmed.fhg);
  assert.equal(m.status, "match", JSON.stringify(m.flags));
});

test("FHG and WC standard counts that differ are a mismatch, with the dates", () => {
  const m = month("2027-07-05", "2027-07-09", [wc("2027-07-05"), fhg("2027-07-05"), wc("2027-07-06"), fhg("2027-07-06"), wc("2027-07-07")]);
  assert.equal(m.confirmed.fhg, 2);
  assert.equal(m.confirmed.wcStd, 3);
  assert.equal(m.status, "mismatch");
  const f = m.flags.find((x) => /differ/.test(x.text));
  assert.ok(f && /WC only: Wed 7 Jul/.test(f.text), JSON.stringify(m.flags));
});

test("projected but unconfirmed dates are listed but are not a mismatch on their own", () => {
  const m = month("2027-07-05", "2027-07-07", [wc("2027-07-05"), fhg("2027-07-05"), wc("2027-07-06"), fhg("2027-07-06"), inspire("2027-07-07")]);
  assert.equal(m.status, "differs");
  assert.ok(m.flags.some((x) => /WhiteCoat projected but not confirmed: Wed 7 Jul/.test(x.text)), JSON.stringify(m.flags));
});

test("an FHG TM event on an Inspire day stops and asks; a shift on an away day is flagged", () => {
  const m = month("2027-08-02", "2027-08-04", [inspire("2027-08-02"), fhg("2027-08-02"), trip("2027-08-03"), wc("2027-08-03"), inspire("2027-08-04")]);
  assert.equal(m.confirmed.fhg, 0);
  assert.ok(m.flags.some((x) => x.level === "stop" && /Inspire day/.test(x.text)));
  assert.ok(m.flags.some((x) => /away day/.test(x.text)));
  assert.equal(m.status, "mismatch");
});

test("a month with no Inspire events asks whether the roster is entered", () => {
  const m = month("2027-09-01", "2027-09-30", []);
  assert.ok(m.flags.some((x) => /roster may not be entered/.test(x.text)));
});

test("away blocks group consecutive days, count Inspire days to cover, and give the warning window", () => {
  const events = [trip("2027-03-12"), trip("2027-03-13"), trip("2027-03-14"), trip("2027-03-15"), inspire("2027-03-14"), noWork("2027-03-30")];
  const d = days("2027-03-01", "2027-03-31", events);
  const blocks = SC.awayBlocks(d, "2027-03-01");
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].start, "2027-03-12");
  assert.equal(blocks[0].end, "2027-03-15");
  assert.deepEqual(blocks[0].inspireDates, ["2027-03-14"]);
  assert.equal(blocks[0].warnFrom, "2027-02-12"); // 28 days before
  assert.equal(blocks[0].deadline, "2027-02-19"); // 21 days before
  assert.equal(SC.awayBlocks(d, "2027-03-01")[0].status, "late"); // 11 days out
});

test("away warning status: later, due (3 to 4 weeks), late, now", () => {
  const d = days("2027-03-12", "2027-03-14", [trip("2027-03-12"), trip("2027-03-13")]);
  const status = (today) => SC.awayBlocks(d, today)[0].status;
  assert.equal(status("2027-02-01"), "later"); // 39 days
  assert.equal(status("2027-02-12"), "due"); // 28 days
  assert.equal(status("2027-02-19"), "due"); // 21 days
  assert.equal(status("2027-02-20"), "late"); // 20 days
  assert.equal(status("2027-03-12"), "now");
  assert.deepEqual(SC.awayBlocks(d, "2027-03-14"), []); // over
});

test("a public holiday alone is not an away block", () => {
  const d = days("2027-03-24", "2027-03-28", []);
  assert.deepEqual(SC.awayBlocks(d, "2027-03-24"), []);
});

test("Parkway shifts on away dates become 'tell Parkway'; holidays become 'confirm'; others stay quiet", () => {
  const events = [trip("2027-03-12"), trip("2027-03-13"), trip("2027-03-14"), trip("2027-03-15"), trip("2027-03-16")];
  const d = days("2027-03-01", "2027-03-31", events);
  const acts = SC.parkwayActions(d, "2027-03-01", {});
  assert.deepEqual(acts.map((a) => [a.date, a.action]), [["2027-03-12", "tell"], ["2027-03-15", "tell"], ["2027-03-26", "confirm"]]);
  assert.equal(acts[0].deadline, "2027-02-19");
  assert.equal(acts[0].told, false);
  const told = SC.parkwayActions(d, "2027-03-01", { "2027-03-12": "2027-02-14" });
  assert.equal(told[0].told, true);
  assert.equal(told[1].told, false);
});

test("Parkway only runs Mon and Fri between 4 Jan and 30 Jun 2027", () => {
  const d = days("2026-12-28", "2027-07-05", [trip("2026-12-28"), trip("2027-01-01"), trip("2027-07-02"), trip("2027-07-05"), trip("2027-01-04"), trip("2027-06-30"), trip("2027-06-29")]);
  const dates = SC.parkwayActions(d, "2026-12-01", {}).filter((a) => a.action === "tell").map((a) => a.date);
  assert.deepEqual(dates, ["2027-01-04"]); // 28 Dec / 1 Jan / 2 Jul / 5 Jul are outside; 29 and 30 Jun are Tue and Wed
  assert.equal(SC.isParkwayDate("2027-06-28"), true);
  assert.equal(SC.isParkwayDate("2027-06-29"), false);
});

test("an Inspire day does not hide a Parkway clash when he is on a trip", () => {
  const d = days("2027-03-12", "2027-03-12", [trip("2027-03-12"), inspire("2027-03-12")]);
  assert.equal(SC.parkwayActions(d, "2027-03-01", {})[0].action, "tell");
});

test("shiftCheck puts it together", () => {
  const out = SC.shiftCheck({
    today: "2026-12-06",
    months: 3,
    events: [trip("2027-01-15"), trip("2027-01-16"), inspire("2027-01-04")],
    state: { away: [{ id: "a-aaaa", kind: "s4k", from: "2026-12-10", to: "2026-12-10", updatedAt: "z" }] },
  });
  assert.deepEqual(out.months.map((m) => m.key), ["2026-12", "2027-01", "2027-02"]);
  assert.ok(out.away.some((b) => b.start === "2026-12-10"));
  assert.ok(out.parkway.some((p) => p.date === "2027-01-15" && p.action === "tell"));
  assert.equal(out.days["2026-12-10"].away, true);
});

test("state: only known fields survive, merges are per record, deletions stick", () => {
  const dirty = {
    version: 1,
    note: "should vanish",
    away: [
      { id: "a-1111", kind: "staycation", from: "2027-05-01", to: "2027-05-02", updatedAt: "2026-12-01T00:00:00Z", extra: "x" },
      { id: "a-2222", kind: "bogus", from: "2027-05-01", to: "2027-05-02" },
      { id: "bad id", kind: "s4k", from: "2027-05-01", to: "2027-05-02" },
      { id: "a-3333", kind: "s4k", from: "2027-05-03", to: "2027-05-01" },
    ],
    parkwayTold: { "2027-03-12": "2027-02-14", "not a date": "2027-02-14", "2027-03-15": "nope" },
  };
  const s = SC.normalizeState(dirty);
  assert.equal(s.away.length, 1);
  assert.deepEqual(Object.keys(s.away[0]).sort(), ["from", "id", "kind", "to", "updatedAt"]);
  assert.deepEqual(s.parkwayTold, { "2027-03-12": "2027-02-14" });
  assert.equal("note" in s, false);

  const t1 = new Date("2026-12-02T00:00:00Z");
  const t2 = new Date("2026-12-03T00:00:00Z");
  const a = SC.addAway(SC.emptyState(), { kind: "s4k", from: "2027-05-10" }, t1);
  assert.ok(a.id);
  const deleted = SC.removeAway(a.state, a.id, t2);
  const merged = SC.mergeStates(a.state, deleted);
  assert.equal(merged.away[0].deleted, true); // newer tombstone wins
  const back = SC.mergeStates(deleted, a.state);
  assert.equal(back.away[0].deleted, true);
  assert.equal(SC.addAway(SC.emptyState(), { kind: "nope", from: "2027-05-10" }, t1).error.length > 0, true);
});

test("marking Parkway told stores a date only and can be undone", () => {
  let s = SC.markTold(SC.emptyState(), ["2027-03-12", "junk"], "2027-02-14", true, new Date());
  assert.deepEqual(s.parkwayTold, { "2027-03-12": "2027-02-14" });
  s = SC.markTold(s, ["2027-03-12"], "2027-02-14", false, new Date());
  assert.deepEqual(s.parkwayTold, {});
});

test("holiday table covers 2026 and 2027 observed days", () => {
  assert.equal(SC.HOLIDAYS["2027-02-08"], "Chinese New Year (observed)");
  assert.equal(SC.HOLIDAYS["2026-12-25"], "Christmas Day");
  for (const date of Object.keys(SC.HOLIDAYS)) assert.equal(SC.isISO(date), true, date);
});

test("roster duty is attached to day records; bad roster rows are ignored", () => {
  const roster = [
    { date: "2027-03-01", kind: "doctor", name: "AB" },
    { date: "2027-03-02", kind: "locum", name: "Zed Locum" },
    { date: "2027-03-03", kind: "needed", name: "" },
    { date: "2027-03-04", kind: "bogus", name: "Nope" },
    { date: "not a date", kind: "doctor", name: "CD" },
  ];
  const d = SC.buildDays("2027-03-01", "2027-03-05", { events: [], roster });
  assert.deepEqual(d["2027-03-01"].duty, { kind: "doctor", name: "AB" });
  assert.deepEqual(d["2027-03-02"].duty, { kind: "locum", name: "Zed Locum" });
  assert.deepEqual(d["2027-03-03"].duty, { kind: "needed", name: "" });
  assert.equal(d["2027-03-04"].duty, null);
  assert.equal(d["2027-03-05"].duty, null);
  assert.equal(SC.buildDays("2027-03-01", "2027-03-01", { events: [] })["2027-03-01"].duty, null);
});

test("away blocks carry what the roster says about each Inspire day inside them", () => {
  const events = [trip("2027-03-12"), trip("2027-03-13"), inspire("2027-03-12"), inspire("2027-03-13")];
  const roster = [{ date: "2027-03-12", kind: "locum", name: "Zed Locum" }];
  const out = SC.shiftCheck({ today: "2027-03-01", months: 1, events, roster, state: null });
  assert.deepEqual(out.away[0].inspireCover, [
    { date: "2027-03-12", duty: { kind: "locum", name: "Zed Locum" } },
    { date: "2027-03-13", duty: null },
  ]);
});

test("calendar-derived away days (S4K closed, leave, stays, own overseas) count as away with their own labels", () => {
  const autoAway = [
    { date: "2027-03-08", kind: "s4k" },
    { date: "2027-03-09", kind: "leave" },
    { date: "2027-03-10", kind: "staycation" },
    { date: "2027-03-11", kind: "overseas" },
    { date: "2027-03-12", kind: "bogus" },
    { date: "not a date", kind: "s4k" },
  ];
  const d = SC.buildDays("2027-03-08", "2027-03-12", { events: [], autoAway });
  assert.deepEqual(d["2027-03-08"].labels, ["S4K closed"]);
  assert.deepEqual(d["2027-03-09"].labels, ["Leave"]);
  assert.deepEqual(d["2027-03-10"].labels, ["Staycation"]);
  assert.deepEqual(d["2027-03-11"].labels, ["Overseas (roster)"]);
  for (const date of ["2027-03-08", "2027-03-09", "2027-03-10", "2027-03-11"]) assert.equal(d[date].unavailable, true, date);
  assert.equal(d["2027-03-12"].unavailable, false);
  assert.deepEqual(d["2027-03-12"].reasons, []);
});

test("a hand-added 'Not away' override cancels calendar-derived away for those dates only", () => {
  const events = [trip("2027-03-08"), trip("2027-03-09"), { id: "n1", date: "2027-03-09", kind: "off", allDay: true, label: "No work" }];
  const autoAway = [{ date: "2027-03-09", kind: "s4k" }, { date: "2027-03-10", kind: "leave" }];
  const manualAway = [
    { id: "aaaa1", kind: "here", from: "2027-03-09", to: "2027-03-09", updatedAt: "" },
    { id: "aaaa2", kind: "other", from: "2027-03-09", to: "2027-03-09", updatedAt: "" },
    { id: "aaaa3", kind: "here", from: "2027-03-12", to: "2027-03-12", updatedAt: "", deleted: true },
  ];
  const d = SC.buildDays("2027-03-08", "2027-03-12", { events, autoAway, manualAway });
  assert.equal(d["2027-03-08"].unavailable, true);
  assert.deepEqual(d["2027-03-09"].reasons, ["manual"]); // trip, no-work and S4K cancelled; the hand-added Other stays
  assert.deepEqual(d["2027-03-09"].labels, ["Other"]);
  assert.equal(d["2027-03-10"].unavailable, true);
  const noOther = SC.buildDays("2027-03-08", "2027-03-12", { events, autoAway, manualAway: [manualAway[0]] });
  assert.equal(noOther["2027-03-09"].unavailable, false);
  assert.ok(SC.MANUAL_AWAY_KINDS.some((k) => k.id === "here") && SC.MANUAL_AWAY_KINDS.some((k) => k.id === "leave"));
  assert.deepEqual(SC.addAway(SC.emptyState(), { kind: "here", from: "2027-03-09" }, new Date()).state.away.map((a) => a.kind), ["here"]);
});

test("Parkway told: an email tick counts, a hand untick beats it, a hand tick beats everything", () => {
  const events = [trip("2027-03-01"), trip("2027-03-05")]; // Mon 1 Mar and Fri 5 Mar are Parkway days
  const mk = (state) => SC.shiftCheck({ today: "2027-02-01", months: 2, events, state }).parkway.filter((p) => p.action === "tell");
  const email = SC.normalizeState({ parkwayEmail: { "2027-03-01": "2027-01-15" } });
  let p = mk(email);
  assert.deepEqual(p.map((x) => [x.date, x.told, x.toldBy, x.toldOn]), [["2027-03-01", true, "email", "2027-01-15"], ["2027-03-05", false, "", ""]]);
  const undone = SC.markTold(email, ["2027-03-01"], "2027-02-01", false, new Date("2027-02-01T05:00:00Z"));
  assert.deepEqual(mk(undone).map((x) => x.told), [false, false]);
  const again = SC.markTold(undone, ["2027-03-01", "2027-03-05"], "2027-02-02", true, new Date("2027-02-02T05:00:00Z"));
  assert.deepEqual(mk(again).map((x) => [x.told, x.toldBy]), [[true, "you"], [true, "you"]]);
});

test("merging keeps an untick (the newer hand action wins) and unions email ticks", () => {
  const remote = SC.markTold(SC.emptyState(), ["2027-03-01"], "2027-01-10", true, new Date("2027-01-10T01:00:00Z"));
  const local = SC.markTold(remote, ["2027-03-01"], "2027-01-11", false, new Date("2027-01-11T01:00:00Z"));
  const merged = SC.mergeStates(local, remote);
  assert.deepEqual(merged.parkwayTold, {});
  assert.equal(merged.parkwayAt["2027-03-01"], "2027-01-11T01:00:00.000Z");
  const other = SC.mergeStates(remote, local); // order does not matter
  assert.deepEqual(other.parkwayTold, {});
  const email = SC.mergeStates({ parkwayEmail: { "2027-03-05": "2027-01-20" } }, { parkwayEmail: { "2027-03-05": "2027-01-15", "2027-03-08": "2027-01-15", "bad": "x" } });
  assert.deepEqual(email.parkwayEmail, { "2027-03-05": "2027-01-20", "2027-03-08": "2027-01-15" });
  // old rows with no stamps still union
  const legacy = SC.mergeStates({ parkwayTold: { "2027-03-01": "2027-01-10" } }, { parkwayTold: { "2027-03-05": "2027-01-11" } });
  assert.deepEqual(legacy.parkwayTold, { "2027-03-01": "2027-01-10", "2027-03-05": "2027-01-11" });
});
