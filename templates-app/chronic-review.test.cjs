// Chronic review block: targets, overdue screening, plan insertion.
// node --test templates-app/chronic-review.test.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const Chronic = require("./chronic-review.js");

const TODAY = new Date("2026-12-12T04:00:00.000Z"); // 12 Dec 2026, Singapore

test("Singapore date rolls over at UTC+8", () => {
  assert.deepEqual(Chronic.sgtParts(new Date("2026-12-12T15:30:00.000Z")), { y: 2026, m: 12, d: 12 });
  assert.deepEqual(Chronic.sgtParts(new Date("2026-12-12T16:30:00.000Z")), { y: 2026, m: 12, d: 13 });
});

test("formats a Healthier SG chronic block and flags targets", () => {
  const out = Chronic.format({
    hba1c: "7.4",
    ldl: "2.1",
    systolic: "146",
    diastolic: "92",
    egfr: "58",
    uacr: "4.2",
    eye: "2024-06",
    foot: "2025-12",
    carePlan: true,
    lifestyle: true,
    adherence: true,
    homeReadings: false,
  }, TODAY);
  assert.equal(out.empty, false);
  assert.equal(out.flags.hba1c, "above");
  assert.equal(out.flags.ldl, "target");
  assert.equal(out.flags.bp, "above");
  assert.equal(out.flags.eye, "overdue");
  assert.equal(out.flags.foot, "within");
  assert.equal(out.text, [
    "Chronic review (DM / HTN / HLD)",
    "HbA1c 7.4% — above general target (<7%)",
    "LDL 2.1 mmol/L — at general target (<2.6)",
    "BP 146/92 — above general target (<140/90)",
    "eGFR 58 mL/min/1.73m²",
    "uACR 4.2 mg/mmol",
    "Eye screening Jun 2024 — overdue (>12 months)",
    "Foot screening Dec 2025 — within 12 months",
    "Healthier SG care plan reviewed",
    "Lifestyle, diet and exercise counselling done",
    "Medication adherence good",
  ].join("\n"));
});

test("values on the general target line count as above target", () => {
  const out = Chronic.format({
    hba1c: "7",
    ldl: "2.6",
    systolic: "140",
    diastolic: "90",
  }, TODAY);
  assert.equal(out.flags.hba1c, "above");
  assert.equal(out.flags.ldl, "above");
  assert.equal(out.flags.bp, "above");
  const at = Chronic.format({ hba1c: "6.9", ldl: "1.8", systolic: "139", diastolic: "89" }, TODAY);
  assert.equal(at.flags.hba1c, "target");
  assert.equal(at.flags.ldl, "target");
  assert.equal(at.flags.bp, "target");
  assert.match(at.text, /at general target \(<140\/90\)/);
});

test("eye and foot screening are overdue only after 12 months", () => {
  const exact = Chronic.screenStatus("2025-12-12", Chronic.sgtParts(TODAY));
  const dayBefore = Chronic.screenStatus("11/12/2025", Chronic.sgtParts(TODAY));
  const monthSame = Chronic.screenStatus("2025-12", Chronic.sgtParts(TODAY));
  const monthPrior = Chronic.screenStatus("Nov 2025", Chronic.sgtParts(TODAY));
  const future = Chronic.screenStatus("2027-01", Chronic.sgtParts(TODAY));
  const blank = Chronic.screenStatus("", Chronic.sgtParts(TODAY));
  const junk = Chronic.screenStatus("last year", Chronic.sgtParts(TODAY));
  assert.equal(exact.state, "within");
  assert.equal(dayBefore.state, "overdue");
  assert.equal(monthSame.state, "within");
  assert.equal(monthPrior.state, "overdue");
  assert.equal(future.state, "within");
  assert.equal(blank.state, "blank");
  assert.equal(junk.state, "unreadable");
  const named = Chronic.screenStatus("12 Dec 2025", Chronic.sgtParts(TODAY));
  assert.equal(named.state, "within");
  assert.equal(named.label, "12 Dec 2025");
});

test("a partial review still names missing screening and skips an empty form", () => {
  const partial = Chronic.format({ hba1c: "8" }, TODAY);
  assert.match(partial.text, /Eye screening: not entered/);
  assert.match(partial.text, /Foot screening: not entered/);
  assert.equal(partial.flags.eye, "blank");
  const empty = Chronic.format({}, TODAY);
  assert.equal(empty.empty, true);
  assert.equal(empty.text, "");
  const bad = Chronic.format({ hba1c: "nope", systolic: "10", eye: "2026-13" }, TODAY);
  assert.equal(bad.empty, true);
});

test("ticks are optional lines and an incomplete BP is not scored", () => {
  const out = Chronic.format({
    systolic: "150",
    homeReadings: true,
    carePlan: true,
  }, TODAY);
  assert.equal(out.flags.bp, "incomplete");
  assert.match(out.text, /BP 150\/— — enter both numbers/);
  assert.match(out.text, /SMBG \/ home BP reviewed/);
  assert.equal(out.text.includes("Medication adherence"), false);
});

test("insertBlock lands in the Plan and does not duplicate", () => {
  const note = ["Imp:", "URTI", "Plan:", "symptomatic meds", "Advice:", "Rest"].join("\n");
  const block = "Chronic review (DM / HTN / HLD)\nHbA1c 7.4% — above general target (<7%)";
  const next = Chronic.insertBlock(note, block);
  const lines = next.split("\n");
  assert.ok(lines.indexOf("symptomatic meds") < lines.indexOf("Chronic review (DM / HTN / HLD)"));
  assert.ok(lines.indexOf("Chronic review (DM / HTN / HLD)") < lines.indexOf("Advice:"));
  assert.equal(Chronic.insertBlock(next, block), next);
  const noPlan = Chronic.insertBlock("Imp:\nURTI", "G6PD: avoid nitrofurantoin");
  assert.match(noPlan, /URTI\nG6PD: avoid nitrofurantoin$/);
});

test("the helper never mentions storage or the network", () => {
  const src = fs.readFileSync(path.join(__dirname, "chronic-review.js"), "utf8");
  assert.equal(/localStorage|sessionStorage|indexedDB|supabase|fetch\(|XMLHttpRequest/i.test(src), false);
});
