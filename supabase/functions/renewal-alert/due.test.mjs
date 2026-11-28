import test from "node:test";
import assert from "node:assert/strict";
import { collectItems, diffDays, formatMessage, markSent, pickAlerts, todayInSingapore } from "./due.mjs";

const state = {
  insurance: {
    policies: [
      { name: "Example Shield", person: "Alex", nextDue: "2026-12-04" },
      { name: "Example Term", person: "Alex", nextDue: "2027-09-04" },
      { name: "Old Plan", person: "Alex", nextDue: "2026-12-02", status: "cancelled" },
      { name: "No Date", person: "Alex", nextDue: null },
    ],
  },
  keyDates: [
    { id: "coe", title: "Car COE expires", date: "2026-12-20" },
    { id: "sub", title: "Example subscription renews", date: "2026-12-05" },
    { id: "far", title: "Far away", date: "2031-01-01" },
  ],
  annualDates: [{ label: "Example anniversary", month: 12, day: 3, sinceYear: 2020 }, { label: "Bad", month: 2, day: 30 }],
  car: { coeExpiry: "2026-12-20", insurance: { end: "2026-12-05" } },
  home: { mcst: { nextDue: "2026-12-01" } },
};

test("collects insurance, key dates, annual dates, car and MCST, minus cancelled, undated, invalid and duplicates", () => {
  const items = collectItems(state, "2026-11-27");
  const titles = items.map((i) => i.title).sort();
  assert.ok(titles.includes("Alex · Example Shield premium"));
  assert.ok(titles.includes("Example anniversary"));
  assert.ok(titles.includes("Car insurance ends"));
  assert.ok(titles.includes("MCST bill due"));
  assert.equal(titles.filter((t) => t === "Car COE expires").length, 1);
  assert.equal(titles.some((t) => /Old Plan|No Date|Bad/.test(t)), false);
});

test("alerts at 7 days and 1 day, once each, silent otherwise", () => {
  const items = collectItems(state, "2026-11-27");
  // 27 Nov: MCST (1 Dec, 4 days), the 3 Dec anniversary (6) and the 4 Dec premium (exactly 7) are inside 7 days.
  let sent = {};
  const d1 = pickAlerts(items, "2026-11-27", sent);
  assert.deepEqual(d1.due.map((i) => i.title), ["MCST bill due", "Example anniversary", "Alex · Example Shield premium"]);
  assert.match(formatMessage(d1, "2026-11-27"), /In 4 days \(Tue 1 Dec\): MCST bill due/);
  sent = markSent(sent, d1.due, "2026-11-27");
  // Same day again: nothing new, so no message.
  const again = pickAlerts(items, "2026-11-27", sent);
  assert.equal(again.due.length, 0);
  assert.equal(formatMessage(again, "2026-11-27"), "");
  // The day before the MCST bill: the 1-day alert fires once.
  const eve = pickAlerts(items, "2026-11-30", sent);
  assert.ok(eve.due.some((i) => i.title === "MCST bill due" && i.stage === "1"));
  assert.match(formatMessage(eve, "2026-11-30"), /Tomorrow \(Tue 1 Dec\): MCST bill due/);
  sent = markSent(sent, eve.due, "2026-11-30");
  assert.equal(pickAlerts(items, "2026-11-30", sent).due.some((i) => i.title === "MCST bill due"), false);
  // Quiet day: nothing within 7 days and nothing unsent.
  const quiet = pickAlerts([{ key: "key:x:2026-12-25", title: "X", date: "2026-12-25", source: "key" }], "2026-12-01", {});
  assert.equal(quiet.due.length, 0);
  assert.equal(formatMessage(quiet, "2026-12-01"), "");
});

test("items beyond 30 days or in the past never alert", () => {
  const items = [
    { key: "a", title: "Far", date: "2027-02-01", source: "key" },
    { key: "b", title: "Past", date: "2026-11-01", source: "key" },
  ];
  const r = pickAlerts(items, "2026-11-27", {});
  assert.equal(r.due.length + r.upcoming.length, 0);
});

test("a 1-day alert marks the 7-day stage too, and old entries are pruned", () => {
  const sent = markSent({ "key:old:2026-01-01": { "7": "2025-12-25" } }, [{ key: "key:n:2026-12-02", stage: "1" }], "2026-12-01");
  assert.deepEqual(sent["key:n:2026-12-02"], { "1": "2026-12-01", "7": "2026-12-01" });
  assert.equal("key:old:2026-01-01" in sent, false);
});

test("annual dates roll to next year and Singapore date is used", () => {
  const items = collectItems({ annualDates: [{ label: "Anniv", month: 3, day: 19, sinceYear: 2022 }] }, "2026-11-27");
  assert.equal(items[0].date, "2027-03-19");
  assert.equal(todayInSingapore(new Date("2026-11-27T17:00:00Z")), "2026-11-28");
  assert.equal(diffDays("2026-11-27", "2026-12-04"), 7);
});
