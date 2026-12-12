// Phase 6 calculators, dosing rules, escalation lines, and theme backup.
// Fictional numbers only. Run: node --test templates-app/phase6-tools.test.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Phase6 = require("./phase6-tools.js");
const Phase4 = require("./phase4-tools.js");
const Phase5 = require("./phase5-tools.js");
const Speed = require("./consult-speed.js");

function memory(seed) {
  const data = Object.assign({}, seed || {});
  return {
    getItem: function (key) { return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null; },
    setItem: function (key, value) { data[key] = String(value); },
    removeItem: function (key) { delete data[key]; },
    dump: function () { return data; },
  };
}

function drug(egfr, id) {
  const check = Phase6.renalCheck(egfr);
  assert.equal(check.ok, true, check.error);
  return check.drugs.find((row) => row.id === id);
}

test("renal dosing follows the Singapore GP bands and stays free of identifiers", () => {
  assert.equal(drug(60, "metformin").level, "green");
  assert.match(drug(59, "metformin").text, /monitor/i);
  assert.equal(drug(59, "metformin").level, "amber");
  assert.match(drug(32, "metformin").text, /1 g\/day/);
  assert.match(drug(32, "metformin").text, /Do not start/);
  assert.equal(drug(29, "metformin").level, "red");
  assert.match(drug(29, "metformin").text, /Stop/);

  assert.equal(drug(45, "nitrofurantoin").level, "green");
  assert.equal(drug(44, "nitrofurantoin").level, "red");
  assert.match(drug(44, "nitrofurantoin").text, /Avoid/);

  assert.match(drug(50, "dabigatran").text, /150 mg/);
  assert.equal(drug(50, "dabigatran").level, "green");
  assert.match(drug(49, "dabigatran").text, /110 mg/);
  assert.equal(drug(29, "dabigatran").level, "red");

  assert.match(drug(50, "rivaroxaban").text, /20 mg/);
  assert.match(drug(15, "rivaroxaban").text, /15 mg/);
  assert.equal(drug(15, "rivaroxaban").level, "amber");
  assert.equal(drug(14, "rivaroxaban").level, "red");

  assert.match(drug(30, "apixaban").text, /5 mg/);
  assert.match(drug(30, "apixaban").text, /2\.5 mg/);
  assert.match(drug(20, "apixaban").text, /2\.5 mg/);
  assert.equal(drug(20, "apixaban").level, "amber");
  assert.equal(drug(14, "apixaban").level, "red");

  assert.equal(drug(30, "amoxclav").level, "green");
  assert.match(drug(15, "amoxclav").text, /12 hours/);
  assert.match(drug(9, "amoxclav").text, /24 hours/);

  assert.match(drug(30, "ciprofloxacin").text, /500 mg/);
  assert.match(drug(20, "ciprofloxacin").text, /24 hours/);
  assert.equal(drug(31, "cotrimoxazole").level, "green");
  assert.match(drug(30, "cotrimoxazole").text, /half/i);
  assert.equal(drug(14, "cotrimoxazole").level, "red");

  assert.equal(drug(60, "gabapentin").level, "green");
  assert.match(drug(45, "gabapentin").text, /twice daily/);
  assert.match(drug(20, "gabapentin").text, /once daily/);
  assert.match(drug(10, "gabapentin").text, /100–300 mg/);
  assert.match(drug(45, "pregabalin").text, /300 mg/);
  assert.match(drug(10, "pregabalin").text, /25–75 mg/);

  assert.equal(drug(70, "nsaid").level, "amber");
  assert.match(drug(70, "nsaid").text, /triple|ACE inhibitor/i);
  assert.equal(drug(40, "nsaid").level, "red");

  assert.equal(drug(60, "allopurinol").level, "green");
  assert.match(drug(45, "allopurinol").text, /200 mg/);
  assert.match(drug(30, "allopurinol").text, /100 mg/);
  assert.match(drug(10, "allopurinol").text, /alternate days/);

  Phase6.EGFR_PRESETS.forEach((preset) => {
    const check = Phase6.renalCheck(preset.egfr);
    assert.equal(check.bandLabel, preset.label === "<15" ? "<15" : Phase6.bandLabel(preset.egfr));
    check.drugs.forEach((row) => {
      assert.ok(["green", "amber", "red"].includes(row.level), row.id);
      assert.equal(Phase4.phiFree(row.text + row.brief), true, row.id);
    });
  });

  const line = Phase6.renalReviewLine(32);
  assert.equal(line.ok, true, line.error);
  assert.match(line.line, /eGFR 32/);
  assert.match(line.line, /metformin: do not start/);
  assert.match(line.line, /nitrofurantoin: avoid/);
  assert.equal(line.line.includes("\n"), false);
  assert.equal(Phase4.phiFree(line.line), true);
  assert.equal(Phase6.renalCheck("").ok, false);
  assert.equal(Phase6.renalCheck(0).ok, false);
  assert.equal(Phase6.parseEgfr(45).bandLabel, "45–59");
});

test("interaction lookup and Beers flags stay offline and specific", () => {
  const clarithro = Phase6.filterInteractions("clarithromycin");
  ["clarithromycin-simvastatin", "clarithromycin-atorvastatin", "clarithromycin-warfarin", "clarithromycin-doac", "clarithromycin-colchicine"].forEach((id) => {
    assert.ok(clarithro.some((row) => row.id === id), id);
  });
  const triple = Phase6.filterInteractions("triple whammy");
  assert.equal(triple.length, 1);
  assert.match(triple[0].summary, /acute kidney injury/i);
  assert.match(Phase6.filterInteractions("metronidazole")[0].summary + Phase6.filterInteractions("alcohol").map((r) => r.summary).join(" "), /alcohol|INR/);
  assert.equal(Phase6.filterInteractions("zzzz").length, 0);
  assert.equal(Phase6.filterInteractions("").length, Phase6.INTERACTIONS.length);

  const beers = Phase6.BEERS.map((row) => (row.examples + " " + row.safer).toLowerCase());
  assert.ok(beers.some((text) => text.includes("chlorpheniramine") && text.includes("loratadine")));
  assert.ok(beers.some((text) => text.includes("glibenclamide") && text.includes("gliclazide")));
  assert.ok(beers.some((text) => text.includes("diazepam")));
  assert.ok(beers.some((text) => text.includes("amitriptyline")));
  Phase6.INTERACTIONS.concat(Phase6.BEERS).forEach((row) => {
    assert.equal(Phase4.phiFree(JSON.stringify(row)), true, row.id);
  });
});

test("FBC Mentzer, LFT R-factor, TFT, and KDIGO use Singapore units", () => {
  const thal = Phase6.fbc({ hb: 10.2, mcv: 72, rbc: 5.8, ferritin: 80 });
  assert.equal(thal.ok, true, thal.error);
  assert.equal(thal.mentzer, 12.4);
  assert.equal(thal.klass, "microcytic");
  assert.equal(thal.anaemic, true);
  assert.match(thal.summary, /thalassaemia trait/);
  assert.match(thal.patient, /Singapore/);
  assert.equal(Phase4.phiFree(thal.summary + thal.patient), true);

  const iron = Phase6.fbc({ hb: 9, mcv: 75, rbc: 5, ferritin: 18, sex: "female" });
  assert.equal(iron.mentzer, 15);
  assert.match(iron.summary, /iron deficiency is more likely/);
  assert.match(iron.summary, /supports iron deficiency/);
  const both = Phase6.fbc({ hb: 10, mcv: 68, rbc: 5.8, ferritin: 18 });
  assert.ok(both.mentzer < 13);
  assert.match(both.summary, /can occur together/);

  const normo = Phase6.fbc({ hb: 14, mcv: 90, rbc: 4.8, sex: "male" });
  assert.equal(normo.klass, "normocytic");
  assert.equal(normo.anaemic, false);
  const macro = Phase6.fbc({ hb: 10, mcv: 110, rbc: 3 });
  assert.equal(macro.klass, "macrocytic");
  assert.equal(Phase6.fbc({ hb: 10, mcv: 70, rbc: 0 }).ok, false);

  const hep = Phase6.lft({ alt: 200, ast: 80, alp: 130 });
  assert.equal(hep.r, 5);
  assert.equal(hep.pattern, "Hepatocellular");
  const chol = Phase6.lft({ alt: 80, ast: 160, alp: 260 });
  assert.equal(chol.r, 1);
  assert.equal(chol.pattern, "Cholestatic");
  assert.ok(chol.ratio >= 2);
  const mixed = Phase6.lft({ alt: 160, ast: 100, alp: 130 });
  assert.equal(mixed.r, 4);
  assert.equal(mixed.pattern, "Mixed");
  const edge = Phase6.lft({ alt: 80, ast: 40, alp: 130 });
  assert.equal(edge.r, 2);
  assert.equal(edge.pattern, "Cholestatic");
  assert.equal(Phase4.phiFree(hep.patient), true);

  assert.equal(Phase6.tft({ tsh: 2, ft4: 16 }).klass, "Euthyroid");
  assert.equal(Phase6.tft({ tsh: 8, ft4: 16 }).klass, "Subclinical hypothyroidism");
  assert.equal(Phase6.tft({ tsh: 8, ft4: 8 }).klass, "Overt hypothyroidism");
  assert.equal(Phase6.tft({ tsh: 0.1, ft4: 16 }).klass, "Subclinical hyperthyroidism");
  assert.equal(Phase6.tft({ tsh: 0.1, ft4: 30 }).klass, "Overt hyperthyroidism");
  assert.match(Phase6.tft({ tsh: 0.1, ft4: 8 }).klass, /central/i);
  assert.match(Phase6.tft({ tsh: 6, ft4: 30 }).klass, /Discordant/);
  assert.equal(Phase6.tft({ tsh: 4.5, ft4: 16, tshHigh: 5 }).klass, "Euthyroid");
  assert.match(Phase6.tft({ tsh: 2, ft4: 16 }).summary, /pmol\/L/);

  assert.equal(Phase6.kdigo({ egfr: 95, acr: 1 }).g, "G1");
  assert.equal(Phase6.kdigo({ egfr: 95, acr: 1 }).risk, "Low");
  assert.equal(Phase6.kdigo({ egfr: 60, acr: 2 }).g, "G2");
  assert.equal(Phase6.kdigo({ egfr: 60, acr: 2 }).a, "A1");
  assert.equal(Phase6.kdigo({ egfr: 59, acr: 2 }).risk, "Moderate");
  assert.equal(Phase6.kdigo({ egfr: 45, acr: 3 }).a, "A2");
  assert.equal(Phase6.kdigo({ egfr: 45, acr: 3 }).risk, "High");
  assert.equal(Phase6.kdigo({ egfr: 44, acr: 1 }).g, "G3b");
  assert.equal(Phase6.kdigo({ egfr: 44, acr: 1 }).risk, "High");
  assert.equal(Phase6.kdigo({ egfr: 15, acr: 1 }).g, "G4");
  assert.equal(Phase6.kdigo({ egfr: 15, acr: 1 }).risk, "Very high");
  assert.equal(Phase6.kdigo({ egfr: 14, acr: 1 }).g, "G5");
  assert.equal(Phase6.kdigo({ egfr: 90, acr: 30 }).a, "A2");
  assert.equal(Phase6.kdigo({ egfr: 90, acr: 30 }).risk, "Moderate");
  assert.equal(Phase6.kdigo({ egfr: 90, acr: 30.1 }).a, "A3");
  assert.equal(Phase6.kdigo({ egfr: 90, acr: 30.1 }).risk, "High");
  assert.equal(Phase6.kdigo({ egfr: 50, acr: 40 }).risk, "Very high");
  assert.match(Phase6.kdigo({ egfr: 20, acr: 80 }).prompt, /nephrology/i);
  assert.match(Phase6.kdigo({ egfr: 20, acr: 80 }).summary, /mg\/mmol/);
  assert.equal(Phase4.phiFree(Phase6.kdigo({ egfr: 48, acr: 8 }).patient), true);

  const note = "Plan:\nsymptomatic care\nAdvice:\nrest";
  const next = Phase4.insertIntoPlan(note, thal.summary);
  assert.match(next, /Plan:\nsymptomatic care\nFBC:/);
  assert.equal(Phase6.fbc({ hb: 10.2, mcv: 72, rbc: 5.8 }).summary, Phase6.fbc({ hb: "10.2", mcv: "72", rbc: "5.8" }).summary);
});

test("tetanus matrix, lignocaine caps, knee, Wells PE, and PERC", () => {
  const pairs = [
    ["clean", "lt5", false, false],
    ["clean", "5to10", false, false],
    ["clean", "gt10", true, false],
    ["clean", "unknown", true, false],
    ["dirty", "lt5", false, false],
    ["dirty", "5to10", true, false],
    ["dirty", "gt10", true, false],
    ["dirty", "unknown", true, true],
  ];
  pairs.forEach((row) => {
    const plan = Phase6.tetanusPlan(row[0], row[1]);
    assert.equal(plan.ok, true, plan.error);
    assert.equal(plan.toxoid, row[2], row.join(" "));
    assert.equal(plan.tig, row[3], row.join(" "));
    assert.equal(Phase4.phiFree(plan.line), true);
  });
  assert.match(Phase6.tetanusPlan("dirty", "unknown").line, /TIG/);
  assert.match(Phase6.tetanusPlan("clean", "lt5").line, /No tetanus toxoid/);
  assert.equal(Phase6.tetanusPlan("odd", "lt5").ok, false);

  const adult = Phase6.laDose(70);
  assert.equal(adult.ok, true, adult.error);
  const byId = Object.fromEntries(adult.rows.map((row) => [row.id, row]));
  assert.equal(byId["plain3-1"].mg, 210);
  assert.equal(byId["plain3-1"].ml, 21);
  assert.equal(byId["plain3-2"].ml, 10.5);
  assert.equal(byId["plain45-1"].mg, 300);
  assert.equal(byId["plain45-1"].capped, true);
  assert.equal(byId["plain45-1"].ml, 30);
  assert.equal(byId["plain45-2"].ml, 15);
  assert.equal(byId["adr-1"].mg, 490);
  assert.equal(byId["adr-1"].ml, 49);
  assert.equal(byId["adr-2"].ml, 24.5);
  const heavy = Phase6.laDose(80);
  const heavyBy = Object.fromEntries(heavy.rows.map((row) => [row.id, row]));
  assert.equal(heavyBy["adr-1"].mg, 500);
  assert.equal(heavyBy["adr-1"].capped, true);
  assert.equal(heavyBy["adr-1"].ml, 50);
  assert.equal(heavyBy["adr-2"].ml, 25);
  assert.equal(Phase6.laDose(0).ok, false);
  Phase6.SUTURE_REMOVAL.forEach((row) => assert.equal(Phase4.phiFree(row.site + row.days), true));
  assert.match(Phase6.SUTURE_REMOVAL.map((row) => row.site + " " + row.days).join(" | "), /Face 3–5 days/);
  assert.match(Phase6.SUTURE_REMOVAL.map((row) => row.site + " " + row.days).join(" | "), /Scalp 7–10/);
  assert.match(Phase6.SUTURE_REMOVAL.map((row) => row.site + " " + row.days).join(" | "), /Legs 10–14/);
  assert.match(Phase6.SUTURE_REMOVAL.map((row) => row.site + " " + row.days).join(" | "), /joint 10–14/i);

  assert.equal(Phase6.ottawaKnee({}).indicated, false);
  assert.equal(Phase6.ottawaKnee({ age55: true }).indicated, true);
  assert.match(Phase6.ottawaKnee({ fibula: true, weight: true }).summary, /fibula/);

  assert.equal(Phase6.wellsPe({}).likely, false);
  assert.equal(Phase6.wellsPe({ dvt: true, haemoptysis: true }).score, 4);
  assert.equal(Phase6.wellsPe({ dvt: true, haemoptysis: true }).likely, false);
  const likely = Phase6.wellsPe({ dvt: true, hr: true });
  assert.equal(likely.score, 4.5);
  assert.equal(likely.likely, true);
  assert.match(likely.summary, /PE likely/);

  assert.equal(Phase6.percRule({}).exclude, false);
  assert.match(Phase6.percRule({}).summary, /not applied/);
  assert.equal(Phase6.percRule({ lowRisk: true }).exclude, true);
  assert.match(Phase6.percRule({ lowRisk: true }).summary, /no D-dimer/);
  assert.equal(Phase6.percRule({ lowRisk: true, age50: true }).exclude, false);
  assert.match(Phase6.percRule({ lowRisk: true, hr: true }).summary, /PERC positive/);

  ["laceration", "abrasion", "burn"].forEach((id) => {
    const sheet = Phase6.aftercare(id);
    assert.equal(sheet.ok, true, sheet.error);
    assert.equal(Phase4.phiFree(sheet.patient + sheet.clinical), true, id);
    assert.ok(sheet.patient.length > 40);
  });
  assert.match(Phase6.aftercare("burn").patient, /20 minutes/);
  assert.match(Phase6.aftercare("laceration").clinical, /Suture removal/);
});

test("escalation lines, shift pace, palette registration, and theme backup", () => {
  const lines = Phase6.ESCALATIONS.map((row) => row.line).join("\n");
  assert.match(lines, /physical examination/);
  assert.match(lines, /auscultation/);
  assert.match(lines, /995/);
  assert.match(lines, /not to drive/);
  assert.match(lines, /limitations acknowledged/i);
  Phase6.ESCALATIONS.forEach((row) => {
    const item = Phase6.escalation(row.id);
    assert.equal(item.line, row.line);
    assert.equal(Phase4.phiFree(row.line), true, row.id);
  });
  const note = "Plan:\nvideo review\n";
  const next = Phase4.insertIntoPlan(note, Phase6.escalation("ae").line);
  assert.match(next, /call 995/);
  assert.equal(Phase4.insertIntoPlan(next, Phase6.escalation("ae").line), next.replace(/\n+$/, ""));

  assert.equal(Phase6.shiftPace({ cases: 0, startedAt: 1, now: 2 }).label, "No cases yet");
  assert.equal(Phase6.shiftPace({ cases: 1, startedAt: 0, now: 1000 }).active, false);
  const slow = Phase6.shiftPace({ cases: 2, startedAt: 1000, now: 1000 + 90 * 60 * 1000 });
  assert.equal(slow.label, "1h 30m · 1.3 cases/hr");
  const busy = Phase6.shiftPace({ cases: 12, startedAt: 1000, now: 1000 + 90 * 60 * 1000 });
  assert.equal(busy.label, "1h 30m · 8.0 cases/hr");
  const fresh = Phase6.shiftPace({ cases: 1, startedAt: 1000, now: 31000 });
  assert.equal(fresh.label, "<1 min");
  assert.equal(fresh.label.includes("cases/hr"), false);
  assert.equal(Phase6.shiftPace({ cases: 1, startedAt: 5000, now: 1000 }).ok, false);
  assert.equal(Phase6.shiftPace({ cases: -1 }).ok, false);

  ["renal", "labs", "wound", "escalate", "theme"].forEach((id) => {
    const tool = Phase5.TOOLS.find((row) => row.id === id);
    assert.ok(tool, id);
    assert.equal(tool.hub, true, id);
    assert.equal(tool.pinnable, true, id);
    assert.equal(tool.standalone, true, id);
  });
  assert.equal(Phase5.searchPalette("renal", [], Speed)[0].id, "renal");
  assert.equal(Phase5.searchPalette("mentzer", [], Speed)[0].id, "labs");
  assert.equal(Phase5.searchPalette("tetanus", [], Speed)[0].id, "wound");
  assert.equal(Phase5.searchPalette("escalate", [], Speed)[0].id, "escalate");
  assert.equal(Phase5.searchPalette("a&e", [], Speed)[0].id, "escalate");
  assert.equal(Phase5.searchPalette("in-person", [], Speed)[0].id, "escalate");
  assert.equal(Phase5.searchPalette("dark", [], Speed)[0].id, "theme");
  assert.equal(Phase5.searchPalette("egfr", [], Speed)[0].id, "egfr");
  assert.equal(Phase5.searchPalette("wells", [], Speed)[0].id, "wells");
  assert.equal(Phase5.searchPalette("ottawa", [], Speed)[0].id, "ottawa");
  assert.equal(Phase4.normalizePins(["renal", "labs", "wound", "theme"]).length, 4);

  const store = memory();
  assert.equal(Phase4.readTheme(store), "system");
  assert.equal(Phase4.writeTheme(store, "dark"), true);
  const exported = Phase4.exportSettings(store);
  assert.equal(exported.theme, "dark");
  assert.equal(exported.version, 1);
  assert.equal(Phase4.phiFree(JSON.stringify(exported)), true);
  const other = memory({ willow_templates_data: "sentinel" });
  const imported = Phase4.importSettings(other, JSON.stringify(exported));
  assert.equal(imported.ok, true, imported.error);
  assert.equal(imported.theme, "dark");
  assert.equal(Phase4.readTheme(other), "dark");
  assert.equal(other.dump().willow_templates_data, "sentinel");
  const round = Phase4.exportSettings(other);
  assert.equal(round.theme, "dark");
  assert.deepEqual(round.pinned, exported.pinned);

  const legacy = JSON.parse(JSON.stringify(exported));
  delete legacy.theme;
  const legacyStore = memory();
  assert.equal(Phase4.importSettings(legacyStore, JSON.stringify(legacy)).ok, true);
  assert.equal(Phase4.readTheme(legacyStore), "system");
  const bad = JSON.parse(JSON.stringify(exported));
  bad.theme = "blue";
  assert.equal(Phase4.importSettings(memory(), JSON.stringify(bad)).ok, false);
  const phone = JSON.parse(JSON.stringify(exported));
  phone.theme = "91234567";
  assert.equal(Phase4.importSettings(memory(), JSON.stringify(phone)).ok, false);

  const sw = fs.readFileSync(path.join(__dirname, "../shared/clinic-shell-sw.js"), "utf8");
  assert.match(sw, /phase6-tools\.js\?v=20261212f/);
  assert.match(sw, /phase6-ui\.js\?v=20261212f/);
  assert.match(sw, /20261212f/);
  const tracker = fs.readFileSync(path.join(__dirname, "../teleconsult-tracker/script.js"), "utf8");
  assert.match(tracker, /teleconsult-tracker-pace-v1/);
  assert.equal(tracker.includes("startedAt: paceStartedAt") && tracker.includes("shifts:"), true);
  const persistBlock = tracker.slice(tracker.indexOf("function persist()"), tracker.indexOf("function persist()") + 500);
  assert.equal(persistBlock.includes("startedAt"), false);
  assert.equal(persistBlock.includes("pace"), false);
});
