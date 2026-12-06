import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { isParkwayDate, mergeParkwayEmail, PARKWAY, tickedDates, toParkway, type Sent } from "./parkway.ts";

const require = createRequire(import.meta.url);
const SC = require("../../../teleconsult-tracker/shift-check.js");

const MATCH = ["parkway.example.test"];
const mail = (over: Partial<Sent>): Sent => ({ to: "Sam Example <sam@parkway.example.test>", cc: "", subject: "Leave notice", text: "I will be overseas 26 Feb to 4 Mar.", sentAt: Date.parse("2026-12-10T03:00:00Z"), ...over });

test("the Parkway shift rule equals the one the page uses", () => {
  assert.deepEqual(PARKWAY, { from: SC.PARKWAY.from, to: SC.PARKWAY.to, days: SC.PARKWAY.days });
  for (let d = "2026-12-25"; d <= "2027-07-05"; d = SC.addDays(d, 1)) assert.equal(isParkwayDate(d), SC.isParkwayDate(d), d);
});

test("recipient matching: a domain or a full address, To or Cc", () => {
  assert.equal(toParkway({ to: "Sam <sam@parkway.example.test>", cc: "" }, MATCH), true);
  assert.equal(toParkway({ to: "a@b.test", cc: "x@mail.parkway.example.test" }, MATCH), true);
  assert.equal(toParkway({ to: "a@notparkway.example.test", cc: "" }, MATCH), false);
  assert.equal(toParkway({ to: "a@parkway.example.test.evil.test", cc: "" }, MATCH), false);
  assert.equal(toParkway({ to: "Sam <sam@parkway.example.test>", cc: "" }, ["sam@parkway.example.test"]), true);
  assert.equal(toParkway({ to: "Pat <pat@parkway.example.test>", cc: "" }, ["sam@parkway.example.test"]), false);
  assert.equal(toParkway({ to: "sam@parkway.example.test", cc: "" }, []), false);
});

test("an absence email ticks the Monday/Friday shifts it covers, dated by the day it was sent", () => {
  // 26 Feb 2027 is a Friday, 1 Mar a Monday, 4 Mar a Thursday.
  assert.deepEqual(tickedDates([mail({})], MATCH), { "2027-02-26": "2026-12-10", "2027-03-01": "2026-12-10" });
});

test("not ticked: other recipients, no absence wording, quoted dates, past dates, non-Parkway weekdays", () => {
  assert.deepEqual(tickedDates([mail({ to: "a@other.test" })], MATCH), {});
  assert.deepEqual(tickedDates([mail({ text: "Signed Contract attached, start 4 Jan.", subject: "Contract" })], MATCH), {});
  assert.deepEqual(tickedDates([mail({ text: "Thanks.\n\nOn Mon, 7 Dec 2026 at 9:00 AM Sam wrote:\n> overseas 26 Feb" })], MATCH), {});
  assert.deepEqual(tickedDates([mail({ text: "away 1 Jan to 3 Jan" })], MATCH), {}); // before the shifts start, and a Fri that is not a Parkway date yet
  assert.deepEqual(tickedDates([mail({ text: "away 4 Mar" })], MATCH), {}); // a Thursday
  assert.deepEqual(tickedDates([mail({ text: "was away 3 Dec", sentAt: Date.parse("2027-02-01T03:00:00Z") })], MATCH), {});
});

test("the earliest email that names a date wins", () => {
  const later = mail({ sentAt: Date.parse("2027-01-20T03:00:00Z") });
  assert.deepEqual(tickedDates([later, mail({})], MATCH)["2027-02-26"], "2026-12-10");
});

test("merging adds ticks, never removes one, forgets dates long past", () => {
  const a = mergeParkwayEmail({ "2027-01-15": "2026-12-01" }, { "2027-02-26": "2026-12-10" }, "2027-01-10");
  assert.deepEqual(a.value, { "2027-01-15": "2026-12-01", "2027-02-26": "2026-12-10" });
  assert.equal(a.changed, true);
  const b = mergeParkwayEmail(a.value, { "2027-02-26": "2026-12-10" }, "2027-01-10");
  assert.equal(b.changed, false);
  const c = mergeParkwayEmail({ "2026-10-01": "2026-09-01", "2027-02-26": "2026-12-10" }, {}, "2027-01-10");
  assert.deepEqual(c.value, { "2027-02-26": "2026-12-10" });
  assert.equal(c.changed, true); // the old one is dropped
  assert.deepEqual(mergeParkwayEmail(undefined, {}, "2027-01-10"), { value: {}, changed: false });
});
