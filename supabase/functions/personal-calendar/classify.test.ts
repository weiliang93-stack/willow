import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { classifyEvent, toWorkEvents } from "./classify.ts";

const require = createRequire(import.meta.url);
const logic = require("../../../personal-hub/logic.js");

// Fictional titles shaped like the real calendar.
const CASES: [string, boolean, string | null][] = [
  ["INSPIRE MEDICAL", true, "clinic"],
  ["Inspire Medical Clinic", false, "clinic"],
  ["INSPIRE COVER", true, "cover"],
  ["[CT] Vendor - Inspire Medical Clinic (Checklist)", false, "meeting"],
  ["WC TM 8am-1pm", false, "tm-wc"],
  ["WhiteCoat teleconsult", false, "tm-wc"],
  ["FHG TM 8am-1pm", false, "tm-fhg"],
  ["FHG locum (Emedicus) Bukit Batok", false, "locum"],
  ["Emedicus shift", false, "locum"],
  ["Clinic meeting", false, "meeting"],
  ["Badminton Fernvale", false, "badminton"],
  ["Game at Example Hall - A, B, C", false, "badminton"],
  ["JAPAN TRIP", true, "away"],
  ["Dentist appointment - NO WORK", true, "off"],
  ["Lunch with a friend", false, null],
  ["Meeting - Someone", false, null],
  ["Stay at Some Hotel", true, null],
  ["Trip planning call", false, null],
];

test("work, badminton and away events are kept; everything else is dropped", () => {
  for (const [title, allDay, kind] of CASES) {
    const got = classifyEvent(title, allDay);
    assert.equal(got ? got.kind : null, kind, title);
  }
});

test("the page's classifier agrees with the function's", () => {
  for (const [title, allDay] of CASES) {
    assert.deepEqual(logic.classifyEvent(title, allDay), classifyEvent(title, allDay), title);
  }
});

test("dropped events never appear in the output and labels replace raw titles", () => {
  const out = toWorkEvents([
    { id: "1", title: "Private thing", date: "2026-11-30", start: "10:00", end: "11:00", allDay: false },
    { id: "2", title: "WC TM 8am-1pm", date: "2026-11-30", start: "08:00", end: "13:00", allDay: false },
    { id: "3", title: "Dentist - NO WORK", date: "2026-12-01", start: null, end: null, allDay: true },
  ]);
  assert.deepEqual(out.map((e) => [e.id, e.kind, e.label]), [["2", "tm-wc", "WhiteCoat TM"], ["3", "off", "No work"]]);
  assert.ok(!JSON.stringify(out).includes("Dentist"));
  assert.ok(!JSON.stringify(out).includes("Private"));
});
