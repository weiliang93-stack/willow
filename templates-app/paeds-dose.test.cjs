// Paediatric dosing: adult caps, 0.5 mL rounding, age bands.
// node --test templates-app/paeds-dose.test.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const Dose = require("./paeds-dose.js");

function drug(result, id) {
  return result.drugs.find((d) => d.id === id);
}

function prep(result, drugId, prepId) {
  return drug(result, drugId).preparations.find((p) => p.id === prepId);
}

test("rejects weights outside 1–120 kg and nonsense ages", () => {
  assert.equal(Dose.calculate({ weightKg: "" }).ok, false);
  assert.equal(Dose.calculate({ weightKg: 0 }).ok, false);
  assert.equal(Dose.calculate({ weightKg: 0.5 }).ok, false);
  assert.equal(Dose.calculate({ weightKg: 121 }).ok, false);
  assert.match(Dose.calculate({ weightKg: "heavy" }).error, /weight/i);
  assert.equal(Dose.calculate({ weightKg: 10, ageYears: -1 }).ok, false);
  assert.equal(Dose.calculate({ weightKg: 10, ageYears: 19 }).ok, false);
  assert.equal(Dose.calculate({ weightKg: 10 }).ok, true);
});

test("paracetamol 10 kg is 15 mg/kg, both syrups, q6h, max 4 doses", () => {
  const result = Dose.calculate({ weightKg: 10 });
  const low = prep(result, "paracetamol", "120");
  const high = prep(result, "paracetamol", "250");
  assert.equal(low.mg, 156);
  assert.equal(low.ml, 6.5);
  assert.equal(low.frequency, "q6h PRN");
  assert.equal(low.maxDayMg, 624);
  assert.equal(low.line, "Paracetamol 156 mg (6.5 mL of 120 mg/5 mL) q6h PRN. Max 624 mg/day.");
  assert.equal(high.mg, 150);
  assert.equal(high.ml, 3);
  assert.equal(high.maxDayMg, 600);
  assert.equal(high.line, "Paracetamol 150 mg (3 mL of 250 mg/5 mL) q6h PRN. Max 600 mg/day.");
});

test("paracetamol for a heavy child never passes 1000 mg or 4 g/day", () => {
  const result = Dose.calculate({ weightKg: 80 });
  const low = prep(result, "paracetamol", "120");
  const high = prep(result, "paracetamol", "250");
  assert.ok(low.mg <= 1000);
  assert.ok(high.mg <= 1000);
  assert.equal(high.mg, 1000);
  assert.equal(high.ml, 20);
  assert.equal(high.maxDayMg, 4000);
  assert.equal(low.mg, 996);
  assert.equal(low.ml, 41.5);
  assert.ok(low.maxDayMg <= 4000);
  assert.ok(low.line.includes("Max"));
});

test("ibuprofen 12 kg and the adult 400 mg cap", () => {
  const child = prep(Dose.calculate({ weightKg: 12, ageYears: 2 }), "ibuprofen", "100");
  assert.equal(child.mg, 120);
  assert.equal(child.ml, 6);
  assert.equal(child.frequency, "q8h PRN");
  assert.equal(child.maxDayMg, 360);
  assert.match(drug(Dose.calculate({ weightKg: 12 }), "ibuprofen").caution, /dengue/i);
  const heavy = prep(Dose.calculate({ weightKg: 50, ageYears: 14 }), "ibuprofen", "100");
  assert.equal(heavy.mg, 400);
  assert.equal(heavy.ml, 20);
  assert.equal(heavy.maxDayMg, 1200);
});

test("ibuprofen is withheld under 6 months and still calculated when age is omitted", () => {
  const young = drug(Dose.calculate({ weightKg: 8, ageYears: 0.4 }), "ibuprofen");
  assert.equal(young.blocked, true);
  assert.equal(young.preparations.length, 0);
  assert.match(young.blockReason, /6 months/i);
  const omitted = drug(Dose.calculate({ weightKg: 8 }), "ibuprofen");
  assert.equal(omitted.blocked, false);
  assert.equal(omitted.preparations[0].mg, 80);
  const sixMonths = drug(Dose.calculate({ weightKg: 8, ageYears: 0.5 }), "ibuprofen");
  assert.equal(sixMonths.blocked, false);
});

test("cetirizine follows the Singapore age bands", () => {
  const missing = drug(Dose.calculate({ weightKg: 16 }), "cetirizine");
  assert.equal(missing.blocked, true);
  const infant = drug(Dose.calculate({ weightKg: 10, ageYears: 1 }), "cetirizine");
  assert.equal(infant.blocked, true);
  const preschool = prep(Dose.calculate({ weightKg: 16, ageYears: 4 }), "cetirizine", "2.5");
  assert.equal(preschool.mg, 2.5);
  assert.equal(preschool.ml, 2.5);
  assert.equal(preschool.frequency, "OD");
  assert.equal(preschool.line, "Cetirizine 2.5 mg (2.5 mL of 5 mg/5 mL) OD. Max 2.5 mg/day.");
  const school = Dose.calculate({ weightKg: 25, ageYears: 8 });
  assert.equal(prep(school, "cetirizine", "5").mg, 5);
  assert.equal(prep(school, "cetirizine", "5").ml, 5);
  assert.equal(prep(school, "cetirizine", "10").mg, 10);
  assert.equal(prep(school, "cetirizine", "10").maxDayMg, 10);
  assert.equal(drug(Dose.calculate({ weightKg: 20, ageYears: 6 }), "cetirizine").preparations.length, 2);
  assert.equal(drug(Dose.calculate({ weightKg: 18, ageYears: 5.9 }), "cetirizine").preparations[0].mg, 2.5);
});

test("amoxicillin standard 45 mg/kg/day TDS caps at 500 mg", () => {
  const light = Dose.calculate({ weightKg: 10 });
  assert.equal(prep(light, "amoxicillin", "125").mg, 150);
  assert.equal(prep(light, "amoxicillin", "125").ml, 6);
  assert.equal(prep(light, "amoxicillin", "250").ml, 3);
  assert.equal(prep(light, "amoxicillin", "125").frequency, "TDS");
  assert.equal(prep(light, "amoxicillin", "125").maxDayMg, 450);
  const heavy = Dose.calculate({ weightKg: 50 });
  assert.equal(prep(heavy, "amoxicillin", "125").mg, 500);
  assert.equal(prep(heavy, "amoxicillin", "125").ml, 20);
  assert.equal(prep(heavy, "amoxicillin", "250").mg, 500);
  assert.equal(prep(heavy, "amoxicillin", "250").ml, 10);
  assert.equal(prep(heavy, "amoxicillin", "250").maxDayMg, 1500);
  assert.match(drug(heavy, "amoxicillin").detail, /500 mg/);
});

test("amoxicillin high-dose AOM uses 90 mg/kg/day and caps at 1 g TDS", () => {
  const light = Dose.calculate({ weightKg: 10, amoxHigh: true });
  assert.equal(prep(light, "amoxicillin", "250").mg, 300);
  assert.equal(prep(light, "amoxicillin", "250").ml, 6);
  assert.match(prep(light, "amoxicillin", "250").line, /90 mg\/kg\/day/);
  const heavy = Dose.calculate({ weightKg: 50, amoxHigh: true });
  assert.equal(prep(heavy, "amoxicillin", "250").mg, 1000);
  assert.equal(prep(heavy, "amoxicillin", "250").ml, 20);
  assert.equal(prep(heavy, "amoxicillin", "125").ml, 40);
  assert.equal(prep(heavy, "amoxicillin", "250").maxDayMg, 3000);
  assert.match(drug(heavy, "amoxicillin").detail, /80–90/);
});

test("Augmentin uses the amoxicillin component, BD, and the 875 mg cap", () => {
  const child = Dose.calculate({ weightKg: 16 });
  const low = prep(child, "augmentin", "228");
  const high = prep(child, "augmentin", "457");
  assert.equal(low.mg, 200);
  assert.equal(low.ml, 5);
  assert.equal(low.frequency, "BD");
  assert.equal(low.maxDayMg, 400);
  assert.match(low.line, /25 mg\/kg\/day/);
  assert.equal(high.mg, 360);
  assert.equal(high.ml, 4.5);
  assert.equal(high.maxDayMg, 720);
  const heavy = prep(Dose.calculate({ weightKg: 60 }), "augmentin", "457");
  assert.ok(heavy.mg <= 875);
  assert.equal(heavy.mg, 840);
  assert.equal(heavy.ml, 10.5);
  assert.ok(heavy.maxDayMg <= 1750);
});

test("prednisolone is 1 mg/kg OD and never passes 40 mg", () => {
  const child = Dose.calculate({ weightKg: 12 });
  assert.equal(prep(child, "prednisolone", "5").mg, 12);
  assert.equal(prep(child, "prednisolone", "5").ml, 12);
  assert.equal(prep(child, "prednisolone", "15").mg, 12);
  assert.equal(prep(child, "prednisolone", "15").ml, 4);
  assert.equal(prep(child, "prednisolone", "5").frequency, "OD");
  const heavy = Dose.calculate({ weightKg: 45 });
  const syrup = prep(heavy, "prednisolone", "5");
  const strong = prep(heavy, "prednisolone", "15");
  assert.equal(syrup.mg, 40);
  assert.equal(syrup.ml, 40);
  assert.equal(syrup.maxDayMg, 40);
  assert.ok(strong.mg <= 40);
  assert.equal(strong.mg, 39);
  assert.equal(strong.ml, 13);
});
