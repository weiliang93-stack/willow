// NAIS / NCIS / Screen for Life, certificates, EDD, converters, bundles.
// Fictional ages and dates only. Run: node --test templates-app/phase4-tools.test.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const Tools = require("./phase4-tools.js");

function plans(input) {
  const result = Tools.vaccineAdvice(input);
  assert.equal(result.ok, true, result.error);
  return result.items.filter((row) => row.selected).map((row) => row.id);
}

function planText(input) {
  const result = Tools.vaccineAdvice(input);
  assert.equal(result.ok, true, result.error);
  return result.text;
}

test("NAIS adult rules follow age, sex, pregnancy, and chronic disease", () => {
  const older = plans({ years: 67, sex: "F", dm: true });
  ["flu", "pneumo", "shingrix", "tdap", "hepb", "mmr", "varicella", "sfl-cvd", "sfl-fit", "sfl-hpv", "sfl-mammo"].forEach((id) => {
    assert.ok(older.indexOf(id) !== -1, id);
  });
  assert.equal(older.indexOf("hpv"), -1);
  assert.equal(older.indexOf("sfl-pap"), -1);
  assert.match(planText({ years: 67, sex: "F", flags: ["dm"] }), /PCV20 once, or PCV13 then PPSV23/);
  assert.match(planText({ years: 67, sex: "F" }), /priority: 65 or older/);

  const young = plans({ years: 26, sex: "F" });
  assert.ok(young.indexOf("hpv") !== -1);
  assert.ok(young.indexOf("sfl-pap") !== -1);
  assert.equal(young.indexOf("sfl-hpv"), -1);
  assert.equal(young.indexOf("pneumo"), -1);
  assert.equal(young.indexOf("sfl-cvd"), -1);
  const shingles = Tools.vaccineAdvice({ years: 26, sex: "F" }).items.find((row) => row.id === "shingrix");
  assert.equal(shingles.selected, false);

  const man = plans({ years: 45, sex: "M" });
  assert.ok(man.indexOf("sfl-cvd") !== -1);
  assert.equal(man.indexOf("sfl-fit"), -1);
  assert.equal(man.indexOf("sfl-hpv"), -1);
  assert.equal(man.indexOf("hpv"), -1);

  const risk = plans({ years: 18, sex: "M", heart: true });
  assert.ok(risk.indexOf("pneumo") !== -1);
  assert.ok(risk.indexOf("sfl-cvd") !== -1);
  assert.match(planText({ years: 18, sex: "M", renal: true }), /from age 18, chronic disease/);

  const pregnant = Tools.vaccineAdvice({ years: 28, sex: "F", pregnant: true });
  assert.match(pregnant.text, /Tdap once at 16–32 weeks/);
  assert.match(pregnant.text, /priority: 65 or older, chronic disease, or pregnancy/);
  assert.equal(pregnant.items.find((row) => row.id === "mmr").selected, false);
  assert.equal(pregnant.items.find((row) => row.id === "varicella").selected, false);
  assert.match(pregnant.items.find((row) => row.id === "mmr").plan, /contraindicated in pregnancy/);
  assert.equal(plans({ years: 28, sex: "F", pregnant: true }).indexOf("pneumo"), -1);

  assert.ok(plans({ years: 50 }).indexOf("sfl-fit") >= 0);
  assert.equal(plans({ years: 50 }).indexOf("sfl-mammo"), -1);
  assert.equal(plans({ years: 29, sex: "F" }).indexOf("sfl-pap") >= 0, true);
  assert.equal(plans({ years: 30, sex: "F" }).indexOf("sfl-hpv") >= 0, true);
  assert.equal(plans({ years: 30, sex: "F" }).indexOf("sfl-pap"), -1);
  assert.equal(plans({ years: 40, sex: "F" }).indexOf("sfl-mammo-discuss") >= 0, true);
  assert.equal(plans({ years: 49, sex: "F" }).indexOf("sfl-mammo"), -1);
  assert.equal(plans({ years: 69, sex: "F" }).indexOf("sfl-mammo") >= 0, true);
  assert.equal(plans({ years: 70, sex: "F" }).indexOf("sfl-mammo"), -1);
  assert.equal(plans({ years: 70, sex: "F" }).indexOf("sfl-hpv"), -1);
  assert.equal(Tools.vaccineAdvice({ years: "", months: "" }).ok, false);
  assert.equal(Tools.vaccineAdvice({ years: 2, months: 14 }).ok, false);
});

test("NCIS age bands name the Singapore childhood milestones", () => {
  assert.match(planText({ months: 0, years: 0 }), /BCG and hepatitis B dose 1/);
  assert.match(planText({ months: 2 }), /6-in-1 \(DTaP-IPV-Hib-HepB\) dose 1 and PCV dose 1/);
  assert.match(planText({ months: 4 }), /dose 2/);
  assert.match(planText({ months: 8 }), /dose 3 and PCV dose 2/);
  assert.match(planText({ months: 8 }), /Influenza yearly from 6 months until age 5/);
  assert.match(planText({ years: 1, months: 0 }), /MMR dose 1, PCV booster, and varicella dose 1/);
  assert.match(planText({ years: 1, months: 3 }), /MMR dose 2/);
  assert.match(planText({ months: 18 }), /DTaP-IPV-Hib booster/);
  assert.match(planText({ years: 3 }), /until age 5/);
  assert.equal(plans({ years: 6 }).indexOf("ncis-5to9") >= 0, true);
  const girl = planText({ years: 10, sex: "F" });
  assert.match(girl, /Primary 5/);
  assert.match(girl, /HPV vaccine/);
  assert.equal(plans({ years: 10, sex: "M" }).indexOf("hpv"), -1);
  assert.equal(plans({ years: 30 }).some((id) => id.indexOf("ncis-") === 0), false);
  assert.equal(Tools.vaccineAdvice({ months: 2 }).items.some((row) => row.group === "sfl"), false);
});

test("light duty, excuse, and fit-to-fly use inclusive Singapore dates", () => {
  const from = "2026-12-12";
  assert.equal(
    Tools.lightDuty({ days: 1, from: from }).text,
    "Light duties on 12 Dec 2026."
  );
  assert.equal(
    Tools.lightDuty({ days: 3, from: from, restrictions: ["desk", "lift"] }).text,
    "Light duties from 12 Dec 2026 to 14 Dec 2026. No heavy lifting more than 5 kg. Desk-bound duties only."
  );
  assert.equal(
    Tools.lightDuty({ days: 14, from: from }).text,
    "Light duties from 12 Dec 2026 to 25 Dec 2026."
  );
  assert.equal(
    Tools.rangePhrase(3, "2024-02-27").phrase,
    "from 27 Feb 2024 to 29 Feb 2024"
  );
  assert.equal(
    Tools.excuseActivities({ days: 5, from: from }).text,
    "Excuse PE, CCA and swimming from 12 Dec 2026 to 16 Dec 2026."
  );
  assert.equal(
    Tools.excuseActivities({ days: 1, from: from, pe: false, cca: false, swim: true }).text,
    "Excuse swimming on 12 Dec 2026."
  );
  assert.equal(Tools.excuseActivities({ days: 1, from: from, pe: false, cca: false, swim: false }).ok, false);
  assert.equal(
    Tools.fitReturn({ flags: ["hfmd", "fever"], place: "both" }).text,
    "Fit to return to childcare or school. HFMD resolved, all lesions crusted and dry. Afebrile for more than 24 hours without antipyretics."
  );
  assert.match(Tools.fitReturn({ place: "childcare", flags: ["age", "conj"] }).text, /^Fit to return to childcare\. AGE resolved/);
  const early = Tools.fitnessToFly({ from: from, weeks: 27, days: 6, dvt: false });
  assert.match(early.text, /not usually required before 28 weeks/);
  assert.equal(early.warnings.length, 0);
  const windowed = Tools.fitnessToFly({ from: from, weeks: 30, days: 0, multiple: false, ear: true });
  assert.match(windowed.text, /Fit to fly with a certificate: singleton pregnancy at 30\+0w/);
  assert.match(windowed.text, /decline a singleton from 36 weeks/);
  assert.match(windowed.text, /barotrauma/);
  assert.match(windowed.text, /DVT/);
  assert.ok(windowed.warnings.indexOf("certificate-window") !== -1);
  assert.match(Tools.fitnessToFly({ from: from, weeks: 36, days: 0 }).text, /Not fit to fly/);
  assert.match(Tools.fitnessToFly({ from: from, weeks: 31, days: 6, multiple: true, dvt: false }).text, /multiple pregnancy at 31\+6w/);
  assert.match(Tools.fitnessToFly({ from: from, weeks: 32, days: 0, multiple: true, dvt: false }).text, /usual limit 32 weeks/);
  const sgt = Tools.lightDuty({ days: 1, from: new Date("2026-12-12T16:30:00.000Z") });
  assert.equal(sgt.text, "Light duties on 13 Dec 2026.");
});

test("LMP and scan dates give gestation, trimester, EDD, and milestones", () => {
  const dated = Tools.antenatal({ lmp: "2026-06-24", today: "2026-12-12" });
  assert.equal(dated.ok, true, dated.error);
  assert.equal(dated.gaText, "24+3");
  assert.equal(dated.trimester, "2nd");
  assert.equal(dated.eddText, "31 Mar 2027");
  assert.equal(
    dated.sentence,
    "Antenatal: G at 24+3w (2nd trimester), EDD 31 Mar 2027. Due for OGTT (24–28w) and Tdap (16–32w)."
  );
  const byId = Object.fromEntries(dated.milestones.map((row) => [row.id, row.status]));
  assert.equal(byId.fts, "passed");
  assert.equal(byId.anomaly, "passed");
  assert.equal(byId.tdap, "due");
  assert.equal(byId.ogtt, "due");
  assert.equal(byId.gbs, "upcoming");
  assert.equal(dated.milestones.find((row) => row.id === "ogtt").fromText, "9 Dec 2026");

  const scan = Tools.antenatal({ mode: "scan", scanDate: "2026-11-12", scanWeeks: 20, scanDays: 0, today: "2026-12-12" });
  assert.equal(scan.ok, true, scan.error);
  assert.equal(scan.gaText, "24+2");
  assert.equal(scan.eddText, "1 Apr 2027");
  assert.match(scan.sentence, /Due for OGTT \(24–28w\) and Tdap \(16–32w\)/);

  assert.equal(Tools.antenatal({ lmp: "2026-12-20", today: "2026-12-12" }).ok, false);
  assert.equal(Tools.antenatal({ lmp: "2026-02-31", today: "2026-12-12" }).ok, false);
  const first = Tools.antenatal({ lmp: "2026-09-19", today: "2026-12-12" });
  assert.equal(first.gaText, "12+0");
  assert.equal(first.trimester, "1st");
  assert.match(first.sentence, /Due for FTS\/NIPT \(11–13\+6w\)\.$/);
  const third = Tools.antenatal({ lmp: "2026-04-04", today: "2026-12-12" });
  assert.equal(third.trimester, "3rd");
  assert.match(third.sentence, /GBS swab \(35–37w\)/);
});

test("steroid, corrected calcium, HbA1c, and mmol/L conversions", () => {
  const pred = Tools.steroidEquiv("prednisolone", 20);
  assert.equal(pred.ok, true);
  const mg = Object.fromEntries(pred.rows.map((row) => [row.id, row.mg]));
  assert.deepEqual(mg, {
    prednisolone: 20,
    hydrocortisone: 80,
    methylprednisolone: 16,
    dexamethasone: 3,
    betamethasone: 3,
  });
  const base = Tools.steroidEquiv("prednisolone", 5);
  assert.equal(base.rows.find((row) => row.id === "dexamethasone").mg, 0.75);
  assert.equal(Tools.steroidEquiv("dexamethasone", 3).rows.find((row) => row.id === "prednisolone").mg, 20);
  assert.equal(Tools.steroidEquiv("prednisolone", -1).ok, false);

  assert.equal(Tools.correctedCalcium(2.1, 30).mmol, 2.3);
  assert.equal(Tools.correctedCalcium(2.4, 40).mmol, 2.4);
  assert.equal(Tools.correctedCalcium(2.2, 45).mmol, 2.1);
  assert.match(Tools.correctedCalcium(2.1, 30).text, /Corrected calcium 2\.3 mmol\/L/);
  assert.match(Tools.correctedCalcium(2.1, 30).text, /albumin 30 g\/L/);
  assert.equal(Tools.correctedCalcium("", 30).ok, false);

  const a1c = Tools.hba1cConvert({ kind: "pct", value: 7 });
  assert.equal(a1c.pct, 7);
  assert.equal(a1c.ifcc, 53);
  assert.equal(a1c.eagMmol, 8.5);
  assert.equal(a1c.eagMg, 154);
  assert.match(a1c.text, /HbA1c 7% \(53 mmol\/mol\), eAG 8\.5 mmol\/L \(154 mg\/dL\)/);
  assert.equal(Tools.hba1cConvert({ kind: "ifcc", value: 53 }).pct, 7);
  assert.equal(Tools.hba1cConvert({ kind: "eagMmol", value: 8.5 }).pct, 7);
  assert.equal(Tools.hba1cConvert({ kind: "eagMg", value: 154 }).pct, 7);

  assert.equal(Tools.labConvert({ analyte: "glucose", from: "mmol", value: 5.6 }).mg, 100.9);
  assert.equal(Tools.labConvert({ analyte: "glucose", from: "mg", value: 100.9 }).mmol, 5.6);
  assert.equal(Tools.labConvert({ analyte: "cholesterol", from: "mmol", value: 5.2 }).mg, 201.1);
  assert.equal(Tools.labConvert({ analyte: "ldl", from: "mmol", value: 5.2 }).mg, 201.1);
  assert.equal(Tools.labConvert({ analyte: "hdl", from: "mmol", value: 1.3 }).text.indexOf("HDL") === 0, true);
  assert.equal(Tools.labConvert({ analyte: "triglycerides", from: "mmol", value: 1.7 }).mg, 150.6);
  assert.equal(Tools.labConvert({ analyte: "glucose", value: "nope" }).ok, false);
});

test("plan insert lands in the Plan and skips a line already there", () => {
  const note = "Imp:\nURTI\nPlan:\nsymptomatic meds\nAdvice:\nrest";
  const next = Tools.insertIntoPlan(note, "Influenza vaccine annually.\nFIT yearly from age 50.");
  assert.match(next, /Plan:\nsymptomatic meds\nInfluenza vaccine annually\.\nFIT yearly from age 50\.\n\nAdvice:\nrest/);
  const again = Tools.insertIntoPlan(next, "Influenza vaccine annually.");
  assert.equal(again, next);
  assert.equal(Tools.insertIntoPlan("No headings", "Light duties on 12 Dec 2026."), "No headings\nLight duties on 12 Dec 2026.");
});

function memory(seed) {
  const data = Object.assign({}, seed || {});
  return {
    getItem: function (key) { return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null; },
    setItem: function (key, value) { data[key] = String(value); },
    dump: function () { return data; },
  };
}

test("bundles and settings backup keep ids and snippets, never a patient identifier", () => {
  const saved = Tools.captureBundle({
    name: "URTI + MC 2d",
    templateId: "ent-oral-upper-respiratory-tract-infection",
    mode: "tele",
    mcDays: 2,
    snippetIds: ["safetynet"],
    planLine: "Safety-net given.",
    knownSnippetIds: ["safetynet"],
  });
  assert.equal(saved.ok, true, saved.error);
  assert.equal(Tools.captureBundle({ name: "", templateId: "a", mode: "clinic", snippetIds: [] }).ok, false);
  assert.equal(Tools.captureBundle({
    name: "Bad",
    templateId: "a",
    mode: "clinic",
    snippetIds: [],
    planLine: "NRIC S1234567A",
    knownSnippetIds: [],
  }).ok, false);
  assert.equal(Tools.captureBundle({
    name: "Call",
    templateId: "a",
    mode: "clinic",
    snippetIds: [],
    planLine: "Call 91234567",
  }).ok, false);
  assert.equal(Tools.captureBundle({
    name: "Odd MC",
    templateId: "a",
    mode: "clinic",
    mcDays: 5,
    snippetIds: [],
  }).ok, false);

  const store = memory({
    willow_templates_starred: JSON.stringify(["general-urti"]),
    willow_teletemplates_starred: JSON.stringify(["tele-urti"]),
    willow_templates_custom_snippets_v1: JSON.stringify([{ id: "abc123", label: "Fluids", text: "Push fluids." }]),
    willow_templates_bundles_v1: JSON.stringify([saved.bundle]),
    willow_templates_data: "[{\"title\":\"keep\"}]",
  });
  const exported = Tools.exportSettings(store);
  assert.equal(exported.version, 1);
  assert.deepEqual(exported.starred.clinic, ["general-urti"]);
  assert.equal(exported.snippets[0].label, "Fluids");
  assert.equal(exported.bundles[0].templateId, saved.bundle.templateId);
  assert.equal(JSON.stringify(exported).indexOf("keep"), -1);
  assert.equal(Tools.phiFree(JSON.stringify(exported)), true);

  const other = memory({ willow_templates_data: "sentinel" });
  const imported = Tools.importSettings(other, JSON.stringify(exported));
  assert.equal(imported.ok, true, imported.error);
  assert.equal(other.dump().willow_templates_data, "sentinel");
  assert.equal(JSON.parse(other.dump().willow_templates_bundles_v1)[0].name, "URTI + MC 2d");
  const round = Tools.exportSettings(other);
  assert.deepEqual(round.starred, exported.starred);
  assert.deepEqual(round.snippets, exported.snippets);
  assert.equal(round.bundles[0].mcDays, 2);

  const dirty = JSON.parse(JSON.stringify(exported));
  dirty.snippets[0].text = "S1234567D on file";
  assert.equal(Tools.importSettings(memory(), JSON.stringify(dirty)).ok, false);
  const extra = JSON.parse(JSON.stringify(exported));
  extra.nric = "S1234567D";
  assert.equal(Tools.importSettings(memory(), JSON.stringify(extra)).ok, false);
  const unknown = JSON.parse(JSON.stringify(exported));
  unknown.bundles[0].snippetIds = ["not-a-snippet"];
  assert.equal(Tools.importSettings(memory(), JSON.stringify(unknown)).ok, false);
  assert.equal(Tools.importSettings(memory(), "{").ok, false);

  const actions = Tools.bundleActions(saved.bundle, [
    { id: "safetynet", text: "Safety-netting given." },
  ]);
  assert.deepEqual(actions.snippetTexts, ["Safety-netting given."]);
  assert.equal(actions.mcDays, 2);
  const found = Tools.resolveBundleTemplate(
    { query: "URTI" },
    [{ id: "1", title: "Upper Respiratory Tract Infection" }],
    function (list, q) { return q === "URTI" ? [{ template: list[0] }] : []; }
  );
  assert.equal(found.id, "1");
  assert.equal(Tools.STARTERS.length, 3);
  assert.equal(Tools.STARTERS[0].starter, true);
});
