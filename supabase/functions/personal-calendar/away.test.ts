// node --experimental-strip-types --test supabase/functions/personal-calendar/away.test.ts
// Made-up titles shaped like the real conventions.
import assert from "node:assert/strict";
import test from "node:test";
import { autoAwayDates, classifyAwayTitle, DEFAULT_SELF_INITIALS, mergeAutoAway, overseasDates, selfInitialsFrom } from "./away.ts";

const ev = (date: string, title: string, allDay = true) => ({ date, title, allDay });

test("titles are read by convention; other people's leave and timed events are ignored", () => {
  assert.equal(classifyAwayTitle("S4K Closed", true), "s4k");
  assert.equal(classifyAwayTitle("s4k closed", true), "s4k");
  assert.equal(classifyAwayTitle("Out of office", true), "leave");
  assert.equal(classifyAwayTitle("Annual leave", true), "leave");
  assert.equal(classifyAwayTitle("OOO", true), "leave");
  assert.equal(classifyAwayTitle("Stay at Example Hotel Singapore", true), "staycation");
  assert.equal(classifyAwayTitle("Stay at Example Hotel Tokyo", true), null);
  assert.equal(classifyAwayTitle("Sam PM Leave", true), null); // someone else's leave
  assert.equal(classifyAwayTitle("Sam Leave", true), null);
  assert.equal(classifyAwayTitle("S4K Closed", false), null);
  assert.equal(classifyAwayTitle("S4K staff meeting", true), null);
  assert.equal(classifyAwayTitle("", true), null);
});

test("a staycation on a trip date is dropped, other kinds are kept", () => {
  const out = autoAwayDates(
    [ev("2027-04-01", "Stay at Example Hotel Singapore"), ev("2027-04-02", "Stay at Example Hotel Singapore"), ev("2027-04-02", "S4K Closed"), ev("bad", "S4K Closed")],
    new Set(["2027-04-01"]),
  );
  assert.deepEqual(out, [{ date: "2027-04-02", kind: "staycation" }, { date: "2027-04-02", kind: "s4k" }]);
});

test("roster overseas only counts for the owner's own initials", () => {
  const roster = [ev("2027-03-01", "AB OVERSEAS"), ev("2027-03-02", "cd Overseas"), ev("2027-03-03", "AB + CD OVERSEAS"), ev("2027-03-04", "AB"), ev("2027-03-05", "AB OVERSEAS", false)];
  assert.deepEqual(overseasDates(roster, ["AB"]).map((a) => a.date), ["2027-03-01", "2027-03-03"]);
  assert.deepEqual(overseasDates(roster, ["cd"]).map((a) => a.date), ["2027-03-02", "2027-03-03"]);
  assert.deepEqual(overseasDates(roster, []), []);
  assert.deepEqual(overseasDates(roster, [" "]), []);
});

test("one kind per date, overseas first, sorted", () => {
  const out = mergeAutoAway(
    [{ date: "2027-03-02", kind: "staycation" }, { date: "2027-03-01", kind: "s4k" }],
    [{ date: "2027-03-02", kind: "overseas" }, { date: "2027-03-01", kind: "leave" }],
  );
  assert.deepEqual(out, [{ date: "2027-03-01", kind: "leave" }, { date: "2027-03-02", kind: "overseas" }]);
});

test("WL counts for 'WL OVERSEAS' and combined entries, any case, never for other doctors", () => {
  const roster = [
    ev("2027-03-01", "WL OVERSEAS"),
    ev("2027-03-02", "YZ + WL OVERSEAS"),
    ev("2027-03-03", "wl overseas"),
    ev("2027-03-04", "yz+wl Overseas"),
    ev("2027-03-05", "WL + YZ OVERSEAS"),
    ev("2027-03-06", "YZ & CH and WL Overseas"),
    ev("2027-03-08", "CH Overseas"),
    ev("2027-03-09", "YZ overseas"),
    ev("2027-03-10", "YZ + CH OVERSEAS"),
    ev("2027-03-11", "WLS OVERSEAS"),
    ev("2027-03-12", "AWL OVERSEAS"),
    ev("2027-03-13", "WL"),
    ev("2027-03-14", "YZ + WL COVER"),
    ev("2027-03-15", "WL OVERSEAS", false),
    ev("2027-03-16", "Dr WL overseas"),
  ];
  assert.deepEqual(overseasDates(roster, DEFAULT_SELF_INITIALS).map((a) => a.date), [
    "2027-03-01", "2027-03-02", "2027-03-03", "2027-03-04", "2027-03-05", "2027-03-06",
  ]);
  assert.deepEqual(overseasDates(roster, ["wl"]).length, 6);
});

test("initials default to WL; the secret overrides it, and an empty secret switches it off", () => {
  assert.deepEqual(selfInitialsFrom(undefined), ["WL"]);
  assert.deepEqual(selfInitialsFrom("AB, cd"), ["AB", "cd"]);
  assert.deepEqual(selfInitialsFrom(""), []);
  assert.deepEqual(selfInitialsFrom(" , "), []);
  const roster = [ev("2027-03-01", "WL OVERSEAS"), ev("2027-03-02", "AB OVERSEAS")];
  assert.deepEqual(overseasDates(roster, selfInitialsFrom("AB")).map((a) => a.date), ["2027-03-02"]);
  assert.deepEqual(overseasDates(roster, selfInitialsFrom("")), []);
});
