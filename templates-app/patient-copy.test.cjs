// Patient-facing counselling from a filled plan.
// node --test templates-app/patient-copy.test.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const Copy = require("./patient-copy.js");

test("medicines, timing, MC and safety-net become plain language", () => {
  const note = [
    "Imp:",
    "URTI",
    "Plan:",
    "Paracetamol 1g QDS PRN x 5/7",
    "Amoxicillin 500mg TDS x 5 days",
    "Omeprazole 20mg BD x 20",
    "Paracetamol 500mg 2 QDS-PRN x 30",
    "Acyclovir 400mg 3 times a day x 5 days",
    "symptomatic meds",
    "MC for 2 days",
    "2 days MC from 12 Dec 2026 to 13 Dec 2026",
    "Safety-netting given. Return earlier if worsening, breathless, persistent high fever, drowsiness, or unable to drink.",
  ].join("\n");
  const text = Copy.patientCopy(note);
  assert.match(text, /Paracetamol 1g — four times a day, when needed, for 5 days/);
  assert.match(text, /Amoxicillin 500mg — three times a day, for 5 days/);
  assert.match(text, /Omeprazole 20mg — twice a day, supply of 20/);
  assert.match(text, /Paracetamol 500mg — 2 tablets, four times a day, when needed, supply of 30/);
  assert.match(text, /Acyclovir 400mg — three times a day, for 5 days/);
  assert.match(text, /Medicines for your symptoms, as discussed/);
  assert.match(text, /Medical certificate: 2 days\./);
  assert.match(text, /from 12 Dec 2026 to 13 Dec 2026/);
  assert.match(text, /Rest and fluids/);
  assert.match(text, /Rest, and drink enough fluids/);
  assert.match(text, /you feel worse/);
  assert.match(text, /short of breath/);
  assert.match(text, /cannot drink/);
  assert.equal(text.startsWith("Medications"), true);
});

test("a one-day MC and a bare MC line stay friendly", () => {
  assert.equal(Copy.plainMc("1 day MC on 12 Dec 2026"), "Medical certificate: 1 day, on 12 Dec 2026.");
  assert.equal(Copy.plainMc("MC"), "A medical certificate was given, as discussed.");
  const text = Copy.patientCopy("Plan:\nContinue current medicines\nMC");
  assert.match(text, /Continue your current medicines/);
  assert.match(text, /medical certificate was given/i);
});

test("teleconsult red-flag wording is rewritten and identifiers are dropped", () => {
  const note = [
    "Photo Identity Verified",
    "no fever",
    "Plan:",
    "antifungal cream",
    "Name: Should Not Appear",
    "S1234567A",
    "91234567",
    "Red flags and return advice given - see doctor if fever persistent, develop shortness of breath, develop new/worsening/persistent symptoms, feeling unwell",
    "Limits of Teleconsult explained. Patient advised to monitor progress, and to consult a doctor face to face should symptoms worsen or new symptoms develop. Patient understands.",
  ].join("\n");
  const text = Copy.patientCopy(note);
  assert.match(text, /Antifungal cream, as discussed/);
  assert.match(text, /When to see a doctor again/);
  assert.match(text, /a fever will not settle/);
  assert.equal(text.includes("S1234567A"), false);
  assert.equal(text.includes("91234567"), false);
  assert.equal(text.includes("Should Not Appear"), false);
  assert.equal(text.includes("Limits of Teleconsult"), false);
  assert.equal(text.includes("Photo Identity"), false);
});

test("an empty note still offers rest and a return precaution", () => {
  const text = Copy.patientCopy("");
  assert.equal(text.includes("Medications"), false);
  assert.match(text, /Rest, and drink enough fluids/);
  assert.equal(text.includes(Copy.DEFAULT_FLAG), true);
});

test("fluids in the plan replace the generic rest line", () => {
  const text = Copy.patientCopy("Plan:\nEncourage oral fluids\nlight diet");
  assert.match(text, /Drink enough fluids/);
  assert.match(text, /light diet/i);
  assert.equal(text.includes(Copy.DEFAULT_REST), false);
});

test("the generator never mentions storage or the network", () => {
  const src = fs.readFileSync(path.join(__dirname, "patient-copy.js"), "utf8");
  assert.equal(/localStorage|sessionStorage|indexedDB|supabase|fetch\(|XMLHttpRequest/i.test(src), false);
});
