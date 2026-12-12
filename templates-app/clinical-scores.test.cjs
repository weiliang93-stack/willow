// Clinical scores, including CKD-EPI 2021 (µmol/L) and HPB Asian BMI.
// node --test templates-app/clinical-scores.test.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const Scores = require("./clinical-scores.js");

test("Centor / McIsaac scores age bands and strep guidance", () => {
  const high = Scores.centor({ exudate: true, nodes: true, fever: true, noCough: true, age: 10 });
  assert.equal(high.score, 5);
  assert.equal(high.band, "likely");
  assert.match(high.summary, /empiric antibiotics/i);
  const mid = Scores.centor({ exudate: true, nodes: true, fever: false, noCough: false, age: 30 });
  assert.equal(mid.score, 2);
  assert.equal(mid.band, "intermediate");
  assert.match(mid.summary, /throat swab/i);
  const low = Scores.centor({ age: 20 });
  assert.equal(low.score, 0);
  assert.equal(low.band, "unlikely");
  const older = Scores.centor({ exudate: true, nodes: true, fever: true, noCough: true, age: 50 });
  assert.equal(older.score, 3);
  assert.equal(Scores.centor({ age: 14 }).score, 1);
  assert.equal(Scores.centor({ age: 15 }).score, 0);
  assert.equal(Scores.centor({ age: 44 }).score, 0);
  assert.equal(Scores.centor({ age: 45 }).score, -1);
  assert.equal(Scores.centor({}).error !== undefined, true);
});

test("CRB-65 disposition bands", () => {
  assert.equal(Scores.crb65({}).score, 0);
  assert.match(Scores.crb65({}).summary, /home treatment/i);
  const one = Scores.crb65({ age65: true });
  assert.equal(one.score, 1);
  assert.match(one.summary, /hospital assessment/i);
  const two = Scores.crb65({ confusion: true, respiratoryRate: true });
  assert.equal(two.score, 2);
  assert.match(two.summary, /hospital assessment/i);
  const severe = Scores.crb65({ confusion: true, respiratoryRate: true, bloodPressure: true, age65: true });
  assert.equal(severe.score, 4);
  assert.match(severe.summary, /urgent hospital/i);
});

test("Ottawa ankle rules", () => {
  assert.equal(Scores.ottawa({}).indicated, false);
  assert.match(Scores.ottawa({}).summary, /not indicated/);
  assert.match(Scores.ottawa({ lateralMalleolus: true }).summary, /indicated \(ankle\)/);
  assert.match(Scores.ottawa({ medialMalleolus: true }).summary, /indicated \(ankle\)/);
  assert.match(Scores.ottawa({ fifthMetatarsal: true }).summary, /indicated \(foot\)/);
  assert.match(Scores.ottawa({ navicular: true }).summary, /indicated \(foot\)/);
  assert.match(Scores.ottawa({ lateralMalleolus: true, fifthMetatarsal: true }).summary, /ankle and foot/);
  assert.match(Scores.ottawa({ unableToBearWeight: true }).summary, /unable to bear weight 4 steps/);
  assert.equal(Scores.ottawa({ unableToBearWeight: true }).indicated, true);
});

test("Wells DVT uses the 9 criteria and the alternative-diagnosis minus 2", () => {
  const none = Scores.wells({});
  assert.equal(none.score, 0);
  assert.equal(none.likely, false);
  assert.match(none.summary, /unlikely/);
  const one = Scores.wells({ previous: true });
  assert.equal(one.score, 1);
  assert.equal(one.likely, false);
  const two = Scores.wells({ previous: true, calf: true });
  assert.equal(two.score, 2);
  assert.equal(two.likely, true);
  assert.match(two.summary, /likely/);
  const all = Scores.wells({
    cancer: true, paralysis: true, bedridden: true, tenderness: true, legSwollen: true,
    calf: true, oedema: true, collateral: true, previous: true,
  });
  assert.equal(all.score, 9);
  const alt = Scores.wells({ alternate: true, previous: true });
  assert.equal(alt.score, -1);
  assert.equal(alt.likely, false);
  assert.equal(Scores.wells({ alternate: true }).score, -2);
  assert.equal(Scores.WELLS.length, 10);
});

test("CHA2DS2-VASc scores age once and guides by sex", () => {
  assert.equal(Scores.cha2ds2vasc({ age: 40 }).score, 0);
  assert.match(Scores.cha2ds2vasc({ age: 40 }).summary, /male.*not recommended/i);
  assert.equal(Scores.cha2ds2vasc({ age: 40, female: true }).score, 1);
  assert.match(Scores.cha2ds2vasc({ age: 40, female: true }).summary, /not recommended/i);
  assert.equal(Scores.cha2ds2vasc({ age: 64, hypertension: true }).score, 1);
  assert.match(Scores.cha2ds2vasc({ age: 70 }).summary, /consider anticoagulation/i);
  assert.equal(Scores.cha2ds2vasc({ age: 70 }).score, 1);
  assert.equal(Scores.cha2ds2vasc({ age: 74, female: true }).score, 2);
  assert.match(Scores.cha2ds2vasc({ age: 74, female: true }).summary, /consider anticoagulation/i);
  assert.equal(Scores.cha2ds2vasc({ age: 75 }).score, 2);
  assert.match(Scores.cha2ds2vasc({ age: 80 }).summary, /recommended/i);
  assert.equal(Scores.cha2ds2vasc({ age: 80, female: true, stroke: true }).score, 5);
  const full = Scores.cha2ds2vasc({
    age: 80, female: true, heartFailure: true, hypertension: true, diabetes: true, stroke: true, vascular: true,
  });
  assert.equal(full.score, 9);
  assert.equal(Scores.cha2ds2vasc({}).error !== undefined, true);
});

test("CKD-EPI 2021 race-free eGFR from µmol/L and mg/dL", () => {
  const male = Scores.egfr({ creatinine: 80, unit: "umol", age: 40, sex: "male" });
  assert.equal(male.egfr, 110);
  assert.equal(male.stage, "G1");
  assert.match(male.summary, /CKD-EPI 2021/);
  const female = Scores.egfr({ creatinine: 80, age: 40, sex: "female" });
  assert.equal(female.egfr, 82);
  assert.equal(female.stage, "G2");
  const fromMg = Scores.egfr({ creatinine: 1, unit: "mg/dl", age: 55, sex: "male" });
  assert.equal(fromMg.egfr, 89);
  const same = Scores.egfr({ creatinine: 88.4, unit: "umol", age: 55, sex: "male" });
  assert.equal(same.egfr, fromMg.egfr);
  assert.equal(Scores.egfr({ creatinine: 1.2, unit: "mg/dl", age: 60, sex: "male" }).egfr, 69);
  assert.equal(Scores.egfr({ creatinine: 88.4, age: 70, sex: "female" }).stage, "G2");
  assert.equal(Scores.egfr({ creatinine: 0.8, unit: "mg/dl", age: 30, sex: "male" }).egfr, 122);
  assert.match(Scores.egfr({ creatinine: 80, age: 17, sex: "male" }).error, /18/);
  assert.equal(Scores.egfr({ creatinine: 5, age: 40, sex: "male" }).error !== undefined, true);
  assert.equal(Scores.ckdStage(90), "G1");
  assert.equal(Scores.ckdStage(89), "G2");
  assert.equal(Scores.ckdStage(60), "G2");
  assert.equal(Scores.ckdStage(59), "G3a");
  assert.equal(Scores.ckdStage(45), "G3a");
  assert.equal(Scores.ckdStage(44), "G3b");
  assert.equal(Scores.ckdStage(30), "G3b");
  assert.equal(Scores.ckdStage(29), "G4");
  assert.equal(Scores.ckdStage(15), "G4");
  assert.equal(Scores.ckdStage(14), "G5");
});

test("BMI uses Singapore HPB Asian cutoffs", () => {
  const normal = Scores.bmi({ weightKg: 60, heightCm: 170 });
  assert.equal(normal.bmi, 20.8);
  assert.equal(normal.category, "normal");
  assert.match(normal.summary, /HPB Asian/);
  assert.equal(Scores.bmi({ weightKg: 70, heightCm: 170 }).category, "moderate risk / overweight");
  assert.equal(Scores.bmi({ weightKg: 80, heightCm: 170 }).category, "high risk / obese");
  assert.equal(Scores.bmi({ weightKg: 50, heightCm: 170 }).category, "underweight");
  assert.equal(Scores.bmi({ weightKg: 18.5 * 1.7 * 1.7, heightCm: 170 }).category, "normal");
  assert.equal(Scores.bmi({ weightKg: 23 * 1.7 * 1.7, heightCm: 170 }).category, "moderate risk / overweight");
  assert.equal(Scores.bmi({ weightKg: 27.5 * 1.7 * 1.7, heightCm: 170 }).category, "high risk / obese");
  const justUnder = Scores.bmi({ weightKg: 27.49 * 1.7 * 1.7, heightCm: 170 });
  assert.equal(justUnder.category, "moderate risk / overweight");
  assert.equal(Scores.bmi({ weightKg: 1, heightCm: 170 }).error !== undefined, true);
  assert.equal(Scores.bmi({ weightKg: 60, heightCm: 10 }).error !== undefined, true);
});

test("PHQ-2 and GAD-7 bands", () => {
  assert.equal(Scores.phq2([1, 1]).score, 2);
  assert.equal(Scores.phq2([1, 1]).positive, false);
  assert.match(Scores.phq2([1, 1]).summary, /negative screen/);
  assert.equal(Scores.phq2([1, 2]).positive, true);
  assert.equal(Scores.phq2([3, 3]).score, 6);
  assert.equal(Scores.phq2([1]).error !== undefined, true);
  assert.equal(Scores.phq2([4, 0]).error !== undefined, true);
  assert.equal(Scores.gad7([0, 0, 0, 0, 0, 0, 0]).severity, "minimal");
  assert.equal(Scores.gad7([1, 1, 1, 1, 0, 0, 0]).severity, "minimal");
  assert.equal(Scores.gad7([1, 1, 1, 1, 1, 0, 0]).severity, "mild");
  assert.equal(Scores.gad7([2, 2, 1, 1, 1, 1, 2]).severity, "moderate");
  assert.equal(Scores.gad7([3, 3, 3, 2, 2, 1, 1]).severity, "severe");
  assert.equal(Scores.gad7([3, 3, 3, 3, 3, 3, 3]).score, 21);
  assert.equal(Scores.gad7([1, 1, 1, 1, 1, 1]).error !== undefined, true);
  assert.equal(Scores.PHQ2_ITEMS.length, 2);
  assert.equal(Scores.GAD7_ITEMS.length, 7);
});
