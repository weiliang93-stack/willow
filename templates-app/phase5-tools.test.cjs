// Command palette, dengue / emergency / MD131, derm FTU, pins, and print.
// Fictional titles only. Run: node --test templates-app/phase5-tools.test.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Phase5 = require("./phase5-tools.js");
const Phase4 = require("./phase4-tools.js");
const Speed = require("./consult-speed.js");

function memory(seed) {
  const data = Object.assign({}, seed || {});
  return {
    getItem: function (key) { return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null; },
    setItem: function (key, value) { data[key] = String(value); },
    dump: function () { return data; },
  };
}

const TEMPLATES = [
  { id: "tele-urti", title: "Upper Respiratory Tract Infection", category: "ENT / Oral", mode: "tele" },
  { id: "clinic-urti", title: "URTI", category: "General", mode: "clinic" },
  { id: "gout", title: "Gout", category: "MSK/Ortho", mode: "clinic" },
];

test("palette ranks tools and both template sets with the clinical matcher", () => {
  const urti = Phase5.searchPalette("URTI", TEMPLATES, Speed);
  assert.equal(urti[0].kind, "template");
  assert.equal(urti[0].template.id, "clinic-urti");
  assert.ok(urti.some((hit) => hit.template && hit.template.id === "tele-urti"));
  assert.ok(urti.some((hit) => hit.template && hit.template.mode === "clinic"));
  assert.ok(urti.some((hit) => hit.template && hit.template.mode === "tele"));

  const centor = Phase5.searchPalette("centor", TEMPLATES, Speed);
  assert.equal(centor[0].kind, "tool");
  assert.equal(centor[0].id, "centor");
  assert.equal(centor[0].tool.action, "score:centor");

  ["crb-65", "ottawa", "wells", "cha2ds2", "egfr", "bmi", "phq-2", "g6pd", "dengue", "edd", "sofradex"].forEach((query) => {
    const hits = Phase5.searchPalette(query, TEMPLATES, Speed);
    assert.equal(hits[0].kind, "tool", query + " " + (hits[0] && hits[0].label));
  });
  assert.equal(Phase5.searchPalette("crb-65", TEMPLATES, Speed)[0].id, "crb");
  assert.equal(Phase5.searchPalette("egfr", TEMPLATES, Speed)[0].id, "egfr");
  assert.equal(Phase5.searchPalette("g6pd", TEMPLATES, Speed)[0].tool.action, "ref:g6pd");
  assert.equal(Phase5.searchPalette("dengue", TEMPLATES, Speed)[0].id, "dengue");
  assert.equal(Phase5.searchPalette("sofradex", TEMPLATES, Speed)[0].id, "derm");

  const empty = Phase5.searchPalette("", TEMPLATES, Speed);
  assert.ok(empty.every((hit) => hit.kind === "tool"));
  assert.ok(empty.some((hit) => hit.id === "dengue"));
  assert.ok(empty.some((hit) => hit.id === "centor"));
  assert.equal(Phase5.searchPalette("zzzz-not-a-tool", TEMPLATES, Speed).length, 0);
});

test("dengue safety-net, emergency doses, and MD131 timings", () => {
  const labels = Phase5.WARNING_SIGNS.map((row) => row.label.toLowerCase());
  ["persistent vomiting", "severe abdominal pain", "mucosal bleeding", "lethargy", "hepatomegaly", "platelet"].forEach((phrase) => {
    assert.ok(labels.some((label) => label.includes(phrase)), phrase);
  });
  assert.match(Phase5.AE_CRITERIA.join(" "), /Platelets <50/);
  assert.match(Phase5.AE_CRITERIA.join(" "), /20%/);
  assert.match(Phase5.FOLLOW_UP.join(" "), /Paracetamol only/);
  assert.match(Phase5.FOLLOW_UP.join(" "), /NSAID/);
  assert.match(Phase5.DENGUE_NET, /Paracetamol only/);
  assert.match(Phase5.DENGUE_NET, /FBC/);
  assert.equal(Phase4.phiFree(Phase5.DENGUE_NET), true);

  assert.equal(Phase5.dengueDisposition({}).refer, false);
  assert.equal(Phase5.dengueDisposition({ warningCount: 1 }).refer, true);
  assert.equal(Phase5.dengueDisposition({ platelets: 40 }).refer, true);
  assert.equal(Phase5.dengueDisposition({ platelets: 80 }).refer, false);
  assert.equal(Phase5.dengueDisposition({ hctRise: 20 }).refer, true);
  assert.equal(Phase5.dengueDisposition({ hctRise: 19 }).refer, false);
  assert.equal(Phase5.dengueDisposition({ risk: true }).refer, true);

  const note = "Imp:\nURTI\nPlan:\nsymptomatic meds\nAdvice:\nrest";
  const next = Phase4.insertIntoPlan(note, Phase5.DENGUE_NET);
  assert.match(next, /Plan:\nsymptomatic meds\nDengue safety-net:/);
  assert.match(next, /Advice:\nrest/);
  assert.equal(Phase4.insertIntoPlan(next, Phase5.DENGUE_NET), next);

  assert.equal(Phase5.adrenaline(10).ml, 0.1);
  assert.equal(Phase5.adrenaline(15).ml, 0.15);
  assert.equal(Phase5.adrenaline(18).ml, 0.18);
  assert.equal(Phase5.adrenaline(70).ml, 0.5);
  assert.equal(Phase5.adrenaline(70).capped, true);
  assert.match(Phase5.adrenaline(18).text, /anterolateral thigh/);
  assert.deepEqual(Phase5.ADRENALINE_BANDS.map((row) => row.ml), [0.15, 0.3, 0.5]);
  assert.equal(Phase5.prednisolone(18).mg, 18);
  assert.equal(Phase5.prednisolone(55).mg, 40);
  assert.match(Phase5.ASTHMA.bronchodilator, /4–10 puffs/);
  assert.match(Phase5.ASTHMA.bronchodilator, /2\.5–5 mg/);
  assert.match(Phase5.EMERGENCY_995.map((row) => row.points.join(" ")).join(" "), /995/);

  function names(timing, query) {
    return Phase5.filterDiseases(query, timing).map((row) => row.name);
  }
  assert.ok(names("24h", "dengue").some((name) => name === "Dengue fever"));
  assert.ok(names("immediate", "diphtheria").some((name) => name === "Diphtheria"));
  assert.ok(names("immediate", "sars").length);
  assert.ok(names("immediate", "mers").length);
  assert.ok(names("24h", "measles").some((name) => name === "Measles"));
  assert.ok(names("24h", "zika").length);
  assert.ok(names("24h", "chikungunya").length);
  assert.ok(names("24h", "malaria").length);
  assert.ok(names("24h", "typhoid").some((name) => name === "Typhoid"));
  assert.ok(names("soon", "measles").length);
  assert.equal(names("72h", "measles").length, 0);
  assert.ok(names("72h", "tb").some((name) => name === "Tuberculosis"));
  assert.ok(names("72h", "hiv").some((name) => name === "HIV infection"));
  assert.equal(names("all", "zzzz").length, 0);
  assert.equal(Phase4.phiFree(JSON.stringify(Phase5.DISEASES)), true);
});

test("steroid ladder, FTU maths, and eye / ear safety", () => {
  const drugs = Phase5.STEROID_LADDER.flatMap((step) => step.drugs).join(" | ");
  ["Hydrocortisone 1%", "Clobetasone butyrate 0.05%", "Betamethasone valerate 0.025%", "Betamethasone valerate 0.1%", "Mometasone furoate 0.1%", "Clobetasol propionate 0.05%"].forEach((name) => {
    assert.ok(drugs.includes(name), name);
  });
  assert.match(Phase5.STEROID_LADDER.map((step) => step.sites).join(" "), /Face/);
  assert.match(Phase5.STEROID_LADDER.map((step) => step.sites).join(" "), /Palms/);
  assert.match(Phase5.DERM_COUNSEL, /0\.5 g/);
  assert.equal(Phase4.phiFree(Phase5.DERM_COUNSEL), true);

  const face = Phase5.ftu({ areas: ["face"], days: 7, freq: "od", who: "adult" });
  assert.equal(face.ok, true, face.error);
  assert.equal(face.totalFtu, 17.5);
  assert.equal(face.grams, 8.75);
  assert.equal(face.tube, 15);
  const twice = Phase5.ftu({ areas: ["face"], days: 7, freq: "bd", who: "adult" });
  assert.equal(twice.totalFtu, 35);
  assert.equal(twice.grams, 17.5);
  assert.equal(twice.tube, 30);
  const child = Phase5.ftu({ areas: ["face"], days: 7, freq: "od", who: "child" });
  assert.equal(child.totalFtu, 8.75);
  assert.equal(child.grams, 4.38);
  const infant = Phase5.ftu({ areas: ["face"], days: 7, freq: "od", who: "infant" });
  assert.equal(infant.totalFtu, 4.38);
  assert.equal(Phase5.ftu({ areas: [], days: 7, freq: "od", who: "adult" }).ok, false);
  assert.equal(Phase5.ftu({ areas: ["face"], days: 0, freq: "od", who: "adult" }).ok, false);

  const plan = Phase4.insertIntoPlan("Plan:\ncream", Phase5.DERM_COUNSEL);
  assert.match(plan, /Plan:\ncream\nDerm counselling:/);

  assert.ok(Phase5.EYE_RED_FLAGS.some((line) => /contact lens/i.test(line)));
  assert.ok(Phase5.EYE_RED_FLAGS.some((line) => /photophobia/i.test(line)));
  assert.ok(Phase5.EYE_RED_FLAGS.some((line) => /mid-dilated/i.test(line)));
  assert.match(Phase5.EYE_STEROID_WARNING, /glaucoma/i);
  assert.match(Phase5.EYE_STEROID_WARNING, /herpes simplex/i);
  assert.match(Phase5.EYE_DROPS.map((row) => row.detail).join(" "), /olopatadine/i);
  assert.match(Phase5.EYE_DROPS.map((row) => row.detail).join(" "), /moxifloxacin/i);

  assert.ok(Phase5.EAR_SAFE.some((line) => /ciprofloxacin/i.test(line)));
  assert.ok(Phase5.EAR_SAFE.some((line) => /ofloxacin/i.test(line)));
  ["Neomycin", "Gentamicin", "Framycetin", "Sofradex"].forEach((name) => {
    assert.ok(Phase5.EAR_AVOID.includes(name), name);
  });
  assert.match(Phase5.EAR_WAX, /bicarbonate/i);
  assert.match(Phase5.EAR_RED_FLAGS.join(" "), /mastoiditis/i);
  assert.match(Phase5.EAR_RED_FLAGS.join(" "), /otitis externa/i);
});

test("pinned tools persist and ride in the settings backup", () => {
  const fresh = memory();
  assert.deepEqual(Phase4.readPins(fresh), ["paeds", "scores", "sgref", "dengue"]);
  assert.deepEqual(Phase4.exportSettings(fresh).pinned, ["paeds", "scores", "sgref", "dengue"]);
  assert.equal(Phase4.writePins(fresh, ["edd", "paeds", "centor", "derm"]), true);
  assert.deepEqual(Phase4.readPins(fresh), ["edd", "paeds", "centor", "derm"]);
  assert.equal(Phase4.writePins(fresh, ["a", "b", "c", "d", "e"]), false);
  assert.equal(Phase4.readPins(fresh).length, 4);
  assert.equal(Phase4.writePins(fresh, []), true);
  assert.deepEqual(Phase4.readPins(fresh), []);

  const store = memory();
  Phase4.writePins(store, ["edd", "dengue"]);
  const exported = Phase4.exportSettings(store);
  assert.deepEqual(exported.pinned, ["edd", "dengue"]);
  assert.equal(Phase4.phiFree(JSON.stringify(exported)), true);
  const other = memory({ willow_templates_data: "sentinel" });
  const imported = Phase4.importSettings(other, JSON.stringify(exported));
  assert.equal(imported.ok, true, imported.error);
  assert.deepEqual(Phase4.readPins(other), ["edd", "dengue"]);
  assert.equal(other.dump().willow_templates_data, "sentinel");

  const old = JSON.parse(JSON.stringify(exported));
  delete old.pinned;
  const kept = memory();
  Phase4.writePins(kept, ["derm"]);
  assert.equal(Phase4.importSettings(kept, JSON.stringify(old)).ok, true);
  assert.deepEqual(Phase4.readPins(kept), ["derm"]);

  const tooMany = JSON.parse(JSON.stringify(exported));
  tooMany.pinned = ["paeds", "scores", "sgref", "dengue", "edd"];
  assert.equal(Phase4.importSettings(memory(), JSON.stringify(tooMany)).ok, false);
  const dirty = JSON.parse(JSON.stringify(exported));
  dirty.pinned = ["S1234567D"];
  assert.equal(Phase4.importSettings(memory(), JSON.stringify(dirty)).ok, false);
});

test("print formatting is A4 or A5 and the styles hide app chrome", () => {
  const a4 = Phase5.formatPrint({ title: "Referral", text: "Please review.\nNo name is written.", size: "nope" });
  assert.equal(a4.size, "a4");
  assert.equal(a4.page, "A4");
  assert.equal(a4.title, "Referral");
  assert.match(a4.text, /Please review/);
  const a5 = Phase5.formatPrint({ title: "Certificate", text: "Light duties on 12 Dec 2026.", size: "a5" });
  assert.equal(a5.size, "a5");
  assert.equal(a5.page, "A5");
  assert.equal(a5.htmlClass, "print-a5");

  const css = fs.readFileSync(path.join(__dirname, "style.css"), "utf8");
  assert.match(css, /@media print/);
  assert.match(css, /@page a5sheet/);
  assert.match(css, /size:\s*A4/);
  assert.match(css, /size:\s*A5/);
  assert.match(css, /#printRoot/);
  assert.match(css, /html\.print-ready body > \*:not\(#printRoot\)/);
  assert.match(css, /\.command-palette/);
  assert.match(css, /\.hub-source/);
  const clinic = fs.readFileSync(path.join(__dirname, "../clinic/style.css"), "utf8");
  assert.match(clinic, /@media print/);
  assert.match(clinic, /#floatPanel/);
  assert.match(clinic, /\.clinic-tabbar/);
});
