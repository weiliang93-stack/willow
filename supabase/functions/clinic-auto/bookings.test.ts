// node --experimental-strip-types --test supabase/functions/clinic-auto/*.test.ts
// Every name, number and reference below is made up. The body mimics the shape of
// a notice, with fake patient details that must never come out.
import assert from "node:assert/strict";
import test from "node:test";
import { classifySubject, decide, mergeBookings, parseVisit, type Booking, type Outcome, type Seen } from "./bookings.ts";

const BODY = (ref: string, when: string) => `Example Doctor Email
You have a scheduled appointment
An appointment with Pat Example, S1234567A is scheduled for 12/6/26 at 2:00 PM.
Call 91234567 or write to 1 Example Road, Singapore 000000. DOB 01/02/1980.
Appointment details (ref #${ref})
Clinic visit, ${when}
Pat Example
Appointment details (https://example.test/x?id=1)`;

test("subjects: only booking notices with a reference are read; invoices, payments and guarantees are not", () => {
  const c = classifySubject;
  assert.deepEqual(c("You have a scheduled appointment (ref #123456)"), { kind: "scheduled", ref: "123456" });
  assert.deepEqual(c("New appointment request: Review & Approve (ref #123456)"), { kind: "request", ref: "123456" });
  assert.deepEqual(c("The appointment request was canceled (ref #123456)"), { kind: "cancelled", ref: "123456" });
  assert.deepEqual(c("Your appointment has been canceled (ref #123456)"), { kind: "cancelled", ref: "123456" });
  assert.deepEqual(c("Your appointment has been cancelled (ref #1234567)"), { kind: "cancelled", ref: "1234567" });
  assert.deepEqual(c("Your appointment was rescheduled (ref #123456)"), { kind: "changed", ref: "123456" });
  assert.deepEqual(c("Appointment details updated (ref #123456)"), { kind: "changed", ref: "123456" });
  assert.equal(c("Please confirm the visit took place (ref #123456)"), null);
  assert.equal(c("You have a new Guarantee of Payment (ref #123456)"), null);
  assert.equal(c("Invoice for visit (ref #123456)"), null);
  assert.equal(c("Air Doctor Payment 1/2/26"), null);
  assert.equal(c("#123456 Invoice"), null);
  assert.equal(c("You have a scheduled appointment (ref #12)"), null);
  assert.equal(c("You have a scheduled appointment"), null);
  assert.equal(c(""), null);
});

test("visit line: date, time and weekday check; month-first as Air Doctor writes it", () => {
  assert.deepEqual(parseVisit(BODY("123456", "Sunday, 12/6/26, 2:00 PM"), "123456"), { date: "2026-12-06", time: "14:00" });
  assert.deepEqual(parseVisit(BODY("123456", "Friday, 12/4/26, 11:44 AM"), "123456"), { date: "2026-12-04", time: "11:44" });
  assert.deepEqual(parseVisit(BODY("123456", "Sunday, 11/22/2026, 12:05 AM"), "123456"), { date: "2026-11-22", time: "00:05" });
  assert.deepEqual(parseVisit(BODY("123456", "Sunday, 11/22/26, 12:30 PM"), "123456"), { date: "2026-11-22", time: "12:30" });
  // day-first only if the weekday says so
  assert.deepEqual(parseVisit(BODY("123456", "Monday, 28/6/27, 9:00 AM"), "123456"), { date: "2027-06-28", time: "09:00" });
});

test("visit line: wrong weekday, wrong reference, or no marker gives nothing", () => {
  assert.equal(parseVisit(BODY("123456", "Monday, 12/6/26, 2:00 PM"), "123456"), null); // 6 Dec 2026 is a Sunday
  assert.equal(parseVisit(BODY("123456", "Sunday, 12/6/26, 2:00 PM"), "654321"), null);
  assert.equal(parseVisit("An appointment with someone is scheduled", "123456"), null);
  assert.equal(parseVisit(BODY("123456", "Sunday, 13/13/26, 2:00 PM"), "123456"), null);
  assert.equal(parseVisit(BODY("123456", "Sunday, 12/6/26, 14:00"), "123456"), null);
});

test("decide: newest cancel wins, request alone does nothing, a scheduled notice's text is read once", async () => {
  const read: string[] = [];
  const visit = async (id: string, ref: string) => {
    read.push(id);
    return { date: "2027-01-04", time: "10:00" };
  };
  const seen: Seen[] = [
    { id: "m1", at: 1000, notice: { kind: "request", ref: "111111" } },
    { id: "m2", at: 2000, notice: { kind: "scheduled", ref: "111111" } },
    { id: "m3", at: 3000, notice: { kind: "request", ref: "222222" } },
    { id: "m4", at: 1000, notice: { kind: "scheduled", ref: "333333" } },
    { id: "m5", at: 2000, notice: { kind: "cancelled", ref: "333333" } },
    { id: "m6", at: 1000, notice: { kind: "scheduled", ref: "444444" } },
    { id: "m7", at: 2000, notice: { kind: "changed", ref: "444444" } },
  ];
  const out = await decide(seen, visit);
  assert.deepEqual(out.map((o) => [o.ref, o.status, o.at]).sort(), [["111111", "active", 2000], ["333333", "cancelled", 2000], ["444444", "active", 2000]]);
  assert.deepEqual(read.sort(), ["m2", "m7"]); // a cancelled or request-only reference never has its text read
});

test("decide: falls back to an older notice when the newest cannot be read", async () => {
  const seen: Seen[] = [
    { id: "a", at: 1000, notice: { kind: "scheduled", ref: "111111" } },
    { id: "b", at: 2000, notice: { kind: "changed", ref: "111111" } },
  ];
  const out = await decide(seen, async (id) => (id === "a" ? { date: "2027-01-04", time: "10:00" } : null));
  assert.deepEqual(out, [{ ref: "111111", status: "active", date: "2027-01-04", time: "10:00", at: 1000 }]);
  assert.deepEqual(await decide(seen, async () => null), []);
});

const NOW = "2027-01-02T00:00:00.000Z";
const active = (ref: string, date: string, time: string, at: string): Outcome => ({ ref, status: "active", date, time, at: Date.parse(at) });
const cancel = (ref: string, at: string): Outcome => ({ ref, status: "cancelled", date: "", time: "", at: Date.parse(at) });

test("merge: creates new bookings with only the safe fields, and is idempotent", () => {
  const r = mergeBookings({}, [active("111111", "2027-01-04", "10:00", "2027-01-01T01:00:00Z")], NOW);
  assert.deepEqual(r.bookings["111111"], { ref: "111111", date: "2027-01-04", time: "10:00", covered: false, steps: {}, src: "email", updatedAt: NOW });
  assert.deepEqual(Object.keys(r.bookings["111111"]).sort(), ["covered", "date", "ref", "src", "steps", "time", "updatedAt"]);
  assert.deepEqual(r.counts, { created: 1, changed: 0, cancelled: 0, skipped: 0 });
  const again = mergeBookings(r.bookings, [active("111111", "2027-01-04", "10:00", "2027-01-01T01:00:00Z")], "2027-01-03T00:00:00.000Z");
  assert.equal(again.changed, false);
  assert.deepEqual(again.bookings, r.bookings);
});

test("merge: a manual booking is kept; same details change nothing, a newer notice changes date and time only", () => {
  const manual: Booking = { ref: "111111", date: "2027-01-04", time: "10:00", covered: true, steps: { visit: "2027-01-04" }, updatedAt: "2027-01-01T00:00:00.000Z" };
  const same = mergeBookings({ "111111": manual }, [active("111111", "2027-01-04", "10:00", "2027-01-01T05:00:00Z")], NOW);
  assert.equal(same.changed, false);
  assert.deepEqual(same.bookings["111111"], manual);
  const moved = mergeBookings({ "111111": manual }, [active("111111", "2027-01-06", "15:30", "2027-01-01T05:00:00Z")], NOW);
  assert.deepEqual(moved.bookings["111111"], { ...manual, date: "2027-01-06", time: "15:30", updatedAt: NOW });
  assert.equal(moved.bookings["111111"].src, undefined); // a manual booking never becomes an email one
  assert.deepEqual(moved.counts, { created: 0, changed: 1, cancelled: 0, skipped: 0 });
});

test("merge: an edit made after the notice is never undone", () => {
  const edited: Booking = { ref: "111111", date: "2027-01-09", time: "", covered: false, steps: {}, updatedAt: "2027-01-02T08:00:00.000Z" };
  const r = mergeBookings({ "111111": edited }, [active("111111", "2027-01-04", "10:00", "2027-01-02T01:00:00Z"), cancel("111111", "2027-01-02T02:00:00Z")], "2027-01-03T00:00:00.000Z");
  assert.equal(r.changed, false);
  assert.deepEqual(r.bookings["111111"], edited);
});

test("merge: cancel marks, never deletes; unknown or deleted references write nothing; a later notice reactivates", () => {
  const start: Record<string, Booking> = {
    "111111": { ref: "111111", date: "2027-01-04", time: "10:00", covered: false, steps: { visit: "2027-01-04" }, src: "email", updatedAt: "2027-01-01T00:00:00.000Z" },
    "222222": { ref: "222222", deleted: true, updatedAt: "2027-01-01T00:00:00.000Z" },
  };
  const r = mergeBookings(start, [cancel("111111", "2027-01-01T06:00:00Z"), cancel("999999", "2027-01-01T06:00:00Z"), active("222222", "2027-01-05", "09:00", "2027-01-01T06:00:00Z")], NOW);
  assert.deepEqual(r.bookings["111111"], { ...start["111111"], status: "cancelled", updatedAt: NOW });
  assert.equal(r.bookings["999999"], undefined);
  assert.deepEqual(r.bookings["222222"], start["222222"]);
  assert.deepEqual(r.counts, { created: 0, changed: 0, cancelled: 1, skipped: 2 });
  const back = mergeBookings(r.bookings, [active("111111", "2027-01-08", "11:00", "2027-01-05T00:00:00Z")], "2027-01-05T01:00:00.000Z");
  assert.deepEqual(back.bookings["111111"], { ...start["111111"], date: "2027-01-08", time: "11:00", updatedAt: "2027-01-05T01:00:00.000Z" });
  const twice = mergeBookings(r.bookings, [cancel("111111", "2027-01-01T06:00:00Z")], "2027-01-06T00:00:00.000Z");
  assert.equal(twice.changed, false);
});

test("merge: bad references, dates or times are skipped", () => {
  const r = mergeBookings({}, [active("12", "2027-01-04", "10:00", "2027-01-01T01:00:00Z"), active("111111", "04/01/2027", "10:00", "2027-01-01T01:00:00Z"), active("222222", "2027-01-04", "25:00", "2027-01-01T01:00:00Z")], NOW);
  assert.deepEqual(r.bookings, {});
  assert.equal(r.counts.skipped, 3);
});

test("end to end on a fake notice: only the reference, date and time come out", async () => {
  const subject = "You have a scheduled appointment (ref #123456)";
  const notice = classifySubject(subject)!;
  const body = BODY("123456", "Sunday, 12/6/26, 2:00 PM");
  const out = await decide([{ id: "x", at: Date.parse("2026-12-06T00:29:00Z"), notice }], async (_id, ref) => parseVisit(body, ref));
  const { bookings } = mergeBookings({}, out, NOW);
  const json = JSON.stringify(bookings);
  for (const secret of ["Pat", "Example", "S1234567A", "91234567", "Road", "1980", "Clinic visit", "000000"]) assert.equal(json.includes(secret), false, secret);
  assert.equal(bookings["123456"].date, "2026-12-06");
  assert.equal(bookings["123456"].time, "14:00");
});
