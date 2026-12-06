import assert from "node:assert/strict";
import test from "node:test";
import { extractRanges, hasAbsenceIntent, ownText } from "./dates.ts";

const SENT = new Date("2026-12-10T03:00:00Z"); // Thu 10 Dec 2026, Singapore morning
const r = (s: string) => extractRanges(s, SENT);

test("single dates and ranges in the usual written shapes", () => {
  assert.deepEqual(r("I will be away on 26 Feb."), [{ from: "2027-02-26", to: "2027-02-26" }]);
  assert.deepEqual(r("away 26 Feb to 4 Mar 2027"), [{ from: "2027-02-26", to: "2027-03-04" }]);
  assert.deepEqual(r("away 26 Feb - 4 Mar"), [{ from: "2027-02-26", to: "2027-03-04" }]);
  assert.deepEqual(r("away 26 Feb \u2013 4 Mar"), [{ from: "2027-02-26", to: "2027-03-04" }]);
  assert.deepEqual(r("away 26-28 February 2027"), [{ from: "2027-02-26", to: "2027-02-28" }]);
  assert.deepEqual(r("away from Fri 15th January until 19 January"), [{ from: "2027-01-15", to: "2027-01-19" }]);
  assert.deepEqual(r("away Feb 26 - Mar 4"), [{ from: "2027-02-26", to: "2027-03-04" }]);
  assert.deepEqual(r("away 26/2 to 4/3"), [{ from: "2027-02-26", to: "2027-03-04" }]);
  assert.deepEqual(r("away on 26/02/27"), [{ from: "2027-02-26", to: "2027-02-26" }]);
  assert.deepEqual(r("away on 15 Jan, 22 Jan and 5 Feb"), [{ from: "2027-01-15", to: "2027-01-15" }, { from: "2027-01-22", to: "2027-01-22" }, { from: "2027-02-05", to: "2027-02-05" }]);
});

test("the year is inferred forwards, and month-year or prose is not a date", () => {
  assert.deepEqual(r("on 3 Dec"), [{ from: "2026-12-03", to: "2026-12-03" }]); // a week before the email: this year
  assert.deepEqual(r("on 3 Oct"), [{ from: "2027-10-03", to: "2027-10-03" }]); // long past: next year
  assert.deepEqual(r("the Contract for Service (August 2025) and Feb 2027 plans"), []);
  assert.deepEqual(r("no dates here"), []);
  assert.deepEqual(r("on 31 Feb"), []);
  assert.deepEqual(r("version 1.2 and room 12/ 4"), []);
});

test("a range over 90 days is dropped", () => {
  assert.deepEqual(r("away 1 Jan to 30 Jun"), []);
});

test("absence wording gates the email", () => {
  assert.equal(hasAbsenceIntent("I will be overseas from 26 Feb"), true);
  assert.equal(hasAbsenceIntent("Unable to make the Friday session"), true);
  assert.equal(hasAbsenceIntent("Please find the signed Contract for Service attached"), false);
});

test("quoted history is cut so only the owner's own words are read", () => {
  const mail = "I am away 26 Feb.\n\nOn Mon, 7 Dec 2026 at 9:00 AM Someone <x@example.test> wrote:\n> please reply by 3 Mar\n";
  assert.deepEqual(r(ownText(mail)), [{ from: "2027-02-26", to: "2027-02-26" }]);
  const lines = "Away 26 Feb\n> quoted 3 Mar\nthanks";
  assert.deepEqual(r(ownText(lines)), [{ from: "2027-02-26", to: "2027-02-26" }]);
  assert.deepEqual(r(ownText("Hi\n-----Original Message-----\nFrom: A\nthe 4 Mar session")), []);
});
