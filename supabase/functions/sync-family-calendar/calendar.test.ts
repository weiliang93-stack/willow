import assert from "node:assert/strict";
import test from "node:test";
import {
  buildRosterDays,
  buildScheduleDays,
  matchesRequest,
  ownerDeclined,
  planAdd,
  planEdit,
  stripScheduleTitle,
  tagScheduleTitle,
  type EditRequest,
  type GCalEvent,
} from "./calendar.ts";

const WL_EMAIL = "wl@example.com";
const ZL_EMAIL = "zl@example.com";

function timed(summary: string, start: string, end: string, extra: Partial<GCalEvent> = {}): GCalEvent {
  return { summary, start: { dateTime: start }, end: { dateTime: end }, ...extra };
}

test("kind tagging mirrors logic.js", () => {
  assert.equal(tagScheduleTitle("FHG TM 8am-1pm"), "telemed");
  assert.equal(tagScheduleTitle("Clinic at Inspire Medical"), "clinic");
  assert.equal(tagScheduleTitle("Inspire cover standby"), "cover");
  assert.equal(tagScheduleTitle("Badminton - Example Hall"), "out");
  assert.equal(tagScheduleTitle("O&G appointment"), "family");
  assert.equal(tagScheduleTitle("Smart Project Meeting"), "work");
  assert.equal(tagScheduleTitle("Helpling"), "other");
});

test("title stripping removes refs and phones, keeps flight numbers", () => {
  assert.equal(stripScheduleTitle("SQ619 flight ref ABC1234"), "SQ619 flight");
  assert.equal(stripScheduleTitle("Call 91234567 about lunch"), "Call about lunch");
  // Regression (10 Dec 2026): keyword must be a whole word — "ref"
  // inside "refractive" is not a booking ref.
  assert.equal(stripScheduleTitle("PM refractive retreat & dinner"), "PM refractive retreat & dinner");
  assert.equal(stripScheduleTitle("Refractive surgery talk"), "Refractive surgery talk");
  assert.equal(stripScheduleTitle("Coder meetup"), "Coder meetup");
  assert.equal(stripScheduleTitle("Dinner Ref: ABC123"), "Dinner");
  assert.equal(stripScheduleTitle("Hotel booking ref XYZ789"), "Hotel");
  assert.equal(stripScheduleTitle("Flight confirmation code: QW12ER"), "Flight");
});

test("declined: owner declined drops, others stay", () => {
  const declined = timed("Lunch", "2026-12-15T12:00:00+08:00", "2026-12-15T13:00:00+08:00", {
    attendees: [{ email: ZL_EMAIL, self: true, responseStatus: "declined" }],
  });
  assert.equal(ownerDeclined(declined, ZL_EMAIL), true);
  const byEmail = timed("Lunch", "2026-12-15T12:00:00+08:00", "2026-12-15T13:00:00+08:00", {
    attendees: [{ email: ZL_EMAIL, responseStatus: "declined" }, { email: WL_EMAIL, responseStatus: "accepted" }],
  });
  assert.equal(ownerDeclined(byEmail, ZL_EMAIL), true);
  assert.equal(ownerDeclined(byEmail, WL_EMAIL), false);
  for (const status of ["accepted", "tentative", "needsAction"]) {
    const ev = timed("Lunch", "2026-12-15T12:00:00+08:00", "2026-12-15T13:00:00+08:00", {
      attendees: [{ self: true, responseStatus: status }],
    });
    assert.equal(ownerDeclined(ev, ZL_EMAIL), false, status);
  }
  assert.equal(ownerDeclined(timed("Solo", "2026-12-15T12:00:00+08:00", "2026-12-15T13:00:00+08:00"), ZL_EMAIL), false);
});

test("schedule: cancelled + declined drop, exact and ZL-duplicating-WL dedupe", () => {
  const days = buildScheduleDays([
    {
      owner: "WL",
      ownerEmail: WL_EMAIL,
      events: [
        timed("Eli & BQ lunch", "2026-12-20T12:00:00+08:00", "2026-12-20T14:00:00+08:00"),
        timed("Cancelled thing", "2026-12-20T09:00:00+08:00", "2026-12-20T10:00:00+08:00", { status: "cancelled" }),
        timed("FHG TM 8am-1pm", "2026-12-21T08:00:00+08:00", "2026-12-21T13:00:00+08:00"),
        timed("FHG TM 8am-1pm", "2026-12-21T08:00:00+08:00", "2026-12-21T13:00:00+08:00"),
      ],
    },
    {
      owner: "ZL",
      ownerEmail: ZL_EMAIL,
      events: [
        timed("Eli & BQ lunch", "2026-12-20T12:00:00+08:00", "2026-12-20T14:00:00+08:00"),
        timed("Declined meeting", "2026-12-20T15:00:00+08:00", "2026-12-20T16:00:00+08:00", {
          attendees: [{ self: true, responseStatus: "declined" }],
        }),
        timed("PM retreat", "2026-12-21T13:00:00+08:00", "2026-12-21T14:00:00+08:00"),
      ],
    },
  ], "2026-12-10", "2027-02-08");
  const flat = days.flatMap((d) => d.blocks.map((b) => `${d.date} ${b.owner} ${b.kind} ${b.title} ${b.start}-${b.end}`));
  assert.deepEqual(flat, [
    "2026-12-20 WL out Eli & BQ lunch 12:00-14:00",
    "2026-12-21 WL telemed FHG TM 8am-1pm 08:00-13:00",
    "2026-12-21 ZL other PM retreat 13:00-14:00",
  ]);
});

test("schedule: all-day multi-day and timed multi-day expand per date", () => {
  const days = buildScheduleDays([{
    owner: "WL",
    ownerEmail: WL_EMAIL,
    events: [
      { summary: "Trip away", start: { date: "2026-12-24" }, end: { date: "2026-12-27" } },
      timed("Overnight thing", "2026-12-28T22:00:00+08:00", "2026-12-29T02:00:00+08:00"),
    ],
  }], "2026-12-10", "2027-02-08");
  assert.deepEqual(days.map((d) => d.date), ["2026-12-24", "2026-12-25", "2026-12-26", "2026-12-28", "2026-12-29"]);
  assert.equal(days[0].blocks[0].allDay, true);
  assert.deepEqual(
    [days[3].blocks[0].start, days[3].blocks[0].end, days[4].blocks[0].start, days[4].blocks[0].end],
    ["22:00", null, null, "02:00"],
  );
});

test("roster: WL titles only, cover is not clinic, multi-day expands", () => {
  const days = buildRosterDays([
    { summary: "WL", start: { date: "2026-12-14" }, end: { date: "2026-12-15" } },
    { summary: "WL COVER", start: { date: "2026-12-13" }, end: { date: "2026-12-14" } },
    { summary: "WL OVERSEAS", start: { date: "2026-12-24" }, end: { date: "2026-12-27" } },
    { summary: "CH", start: { date: "2026-12-15" }, end: { date: "2026-12-16" } },
    { summary: "JING ZHAN 9--3", start: { date: "2026-12-15" }, end: { date: "2026-12-16" } },
    { summary: "WL", status: "cancelled", start: { date: "2026-12-16" }, end: { date: "2026-12-17" } },
  ], "2026-12-10", "2027-04-08");
  assert.deepEqual(days, [
    { date: "2026-12-13", kind: "cover" },
    { date: "2026-12-14", kind: "clinic" },
    { date: "2026-12-24", kind: "overseas" },
    { date: "2026-12-25", kind: "overseas" },
    { date: "2026-12-26", kind: "overseas" },
  ]);
});

const baseRequest: EditRequest = {
  id: "r1",
  type: "edit",
  eventTitle: "Badminton",
  eventDate: "2026-12-19",
  eventStart: "08:00",
  owner: "WL",
  status: "pending",
};

test("matchesRequest needs exact title, date and start", () => {
  const ev = timed("Badminton", "2026-12-19T08:00:00+08:00", "2026-12-19T10:00:00+08:00");
  assert.equal(matchesRequest(ev, baseRequest), true);
  assert.equal(matchesRequest(ev, { ...baseRequest, eventStart: "09:00" }), false);
  assert.equal(matchesRequest(ev, { ...baseRequest, eventTitle: "badminton" }), false);
  assert.equal(matchesRequest({ ...ev, status: "cancelled" }, baseRequest), false);
});

test("planEdit: start-only move preserves duration", () => {
  const ev = timed("Badminton", "2026-12-19T08:00:00+08:00", "2026-12-19T10:00:00+08:00");
  const { body, error } = planEdit({ ...baseRequest, newTime: "09:30" }, ev);
  assert.equal(error, undefined);
  assert.deepEqual(body.start, { dateTime: "2026-12-19T09:30:00+08:00", timeZone: "Asia/Singapore" });
  assert.deepEqual(body.end, { dateTime: "2026-12-19T11:30:00+08:00", timeZone: "Asia/Singapore" });
});

test("planEdit: explicit end, end-before-start rejected, date move shifts both", () => {
  const ev = timed("Badminton", "2026-12-19T08:00:00+08:00", "2026-12-19T10:00:00+08:00");
  const ok = planEdit({ ...baseRequest, newEndTime: "09:00" }, ev);
  assert.deepEqual(ok.body.end, { dateTime: "2026-12-19T09:00:00+08:00", timeZone: "Asia/Singapore" });
  assert.match(planEdit({ ...baseRequest, newEndTime: "07:00" }, ev).error || "", /after the start/);
  const moved = planEdit({ ...baseRequest, newDate: "2026-12-20" }, ev);
  assert.deepEqual(moved.body.start, { dateTime: "2026-12-20T08:00:00+08:00", timeZone: "Asia/Singapore" });
  assert.deepEqual(moved.body.end, { dateTime: "2026-12-20T10:00:00+08:00", timeZone: "Asia/Singapore" });
});

test("planEdit: all-day date move, note appended, rename", () => {
  const ev: GCalEvent = {
    summary: "Family day",
    description: "Existing",
    start: { date: "2026-12-25" },
    end: { date: "2026-12-26" },
  };
  const { body } = planEdit(
    { ...baseRequest, eventTitle: "Family day", eventDate: "2026-12-25", eventStart: null, newDate: "2026-12-26", newTitle: "Family day out", note: "bring cake" },
    ev,
  );
  assert.deepEqual(body.start, { date: "2026-12-26" });
  assert.deepEqual(body.end, { date: "2026-12-27" });
  assert.equal(body.summary, "Family day out");
  assert.equal(body.description, "Existing\nVia Family Hub: bring cake");
});

test("planAdd: all-day, timed default hour, explicit end validated", () => {
  const allDay = planAdd({ ...baseRequest, type: "add", eventTitle: "New thing" });
  assert.deepEqual(allDay.body.start, { date: "2026-12-19" });
  assert.deepEqual(allDay.body.end, { date: "2026-12-20" });
  const timedAdd = planAdd({ ...baseRequest, type: "add", newTime: "10:00" });
  assert.deepEqual(timedAdd.body.end, { dateTime: "2026-12-19T11:00:00+08:00", timeZone: "Asia/Singapore" });
  assert.match(planAdd({ ...baseRequest, type: "add", newTime: "10:00", newEndTime: "09:00" }).error || "", /after the start/);
});
