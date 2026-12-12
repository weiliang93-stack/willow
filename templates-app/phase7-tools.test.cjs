// Phase 7: BP, lipids, asthma scores, peak flow, contraception, travel,
// quick macros, density, and shortcuts. Fictional numbers only.
// Run: node --test templates-app/phase7-tools.test.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Phase7 = require("./phase7-tools.js");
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

function bp(readings, setting) {
  const result = Phase7.averageBp({ readings: readings, setting: setting || "clinic" });
  assert.equal(result.ok, true, result.error);
  return result;
}

test("BP mean uses Singapore MOH stages and rounds to the nearest integer", () => {
  const stage1 = bp([
    { systolic: 142, diastolic: 88 },
    { systolic: 138, diastolic: 86 },
    { systolic: 146, diastolic: 90 },
  ]);
  assert.equal(stage1.systolic, 142);
  assert.equal(stage1.diastolic, 88);
  assert.equal(stage1.stage, "stage1");
  assert.match(stage1.line, /142\/88/);
  assert.match(stage1.line, /Stage 1/);
  assert.equal(stage1.crisis, false);

  const rounded = bp([{ systolic: 130, diastolic: 80 }, { systolic: 131, diastolic: 81 }]);
  assert.equal(rounded.systolic, 131);
  assert.equal(rounded.diastolic, 81);

  assert.equal(bp([{ systolic: 120, diastolic: 76 }, { systolic: 118, diastolic: 78 }]).stage, "normal");
  assert.equal(bp([{ systolic: 129, diastolic: 84 }, { systolic: 129, diastolic: 84 }]).stage, "normal");
  assert.equal(bp([{ systolic: 130, diastolic: 80 }, { systolic: 130, diastolic: 80 }]).stage, "high-normal");
  assert.equal(bp([{ systolic: 129, diastolic: 85 }, { systolic: 129, diastolic: 85 }]).stage, "high-normal");
  assert.equal(bp([{ systolic: 139, diastolic: 89 }, { systolic: 139, diastolic: 89 }]).stage, "high-normal");
  assert.equal(bp([{ systolic: 140, diastolic: 80 }, { systolic: 140, diastolic: 80 }]).stage, "stage1");
  assert.equal(bp([{ systolic: 159, diastolic: 99 }, { systolic: 159, diastolic: 99 }]).stage, "stage1");
  assert.equal(bp([{ systolic: 160, diastolic: 90 }, { systolic: 160, diastolic: 90 }]).stage, "stage2");
  assert.equal(bp([{ systolic: 179, diastolic: 119 }, { systolic: 179, diastolic: 119 }]).stage, "stage2");
  assert.equal(bp([{ systolic: 180, diastolic: 90 }, { systolic: 180, diastolic: 90 }]).stage, "crisis");
  assert.equal(bp([{ systolic: 170, diastolic: 120 }, { systolic: 170, diastolic: 120 }]).crisis, true);
  assert.match(bp([{ systolic: 182, diastolic: 110 }, { systolic: 182, diastolic: 110 }]).summary, /Red flag/);

  assert.equal(bp([{ systolic: 124, diastolic: 78 }, { systolic: 124, diastolic: 78 }], "home").stage, "normal");
  assert.equal(bp([{ systolic: 128, diastolic: 78 }, { systolic: 128, diastolic: 78 }], "home").stage, "high-normal");
  assert.equal(bp([{ systolic: 134, diastolic: 84 }, { systolic: 134, diastolic: 84 }], "home").stage, "high-normal");
  assert.equal(bp([{ systolic: 135, diastolic: 80 }, { systolic: 135, diastolic: 80 }], "home").stage, "stage1");
  assert.equal(bp([{ systolic: 138, diastolic: 86 }, { systolic: 138, diastolic: 86 }], "home").stage, "stage1");
  assert.equal(bp([{ systolic: 149, diastolic: 94 }, { systolic: 149, diastolic: 94 }], "home").stage, "stage1");
  assert.equal(bp([{ systolic: 150, diastolic: 90 }, { systolic: 150, diastolic: 90 }], "home").stage, "stage2");
  assert.equal(bp([{ systolic: 148, diastolic: 95 }, { systolic: 148, diastolic: 95 }], "home").stage, "stage2");
  assert.equal(bp([{ systolic: 180, diastolic: 90 }, { systolic: 180, diastolic: 90 }], "home").stage, "crisis");

  const blankThird = bp([
    { systolic: "150", diastolic: "92" },
    { systolic: "146", diastolic: "90" },
    { systolic: "", diastolic: "" },
  ]);
  assert.equal(blankThird.count, 2);
  assert.equal(blankThird.stage, "stage1");

  assert.equal(Phase7.averageBp({ setting: "clinic", readings: [{ systolic: 120, diastolic: 80 }] }).ok, false);
  assert.equal(Phase7.averageBp({ setting: "clinic", readings: [{ systolic: 120, diastolic: "" }, { systolic: 130, diastolic: 80 }] }).ok, false);
  assert.equal(Phase7.averageBp({ setting: "clinic", readings: [{ systolic: 80, diastolic: 120 }, { systolic: 130, diastolic: 80 }] }).ok, false);
  assert.equal(Phase7.averageBp({ setting: "ward", readings: [{ systolic: 120, diastolic: 80 }, { systolic: 120, diastolic: 80 }] }).ok, false);
  assert.equal(Phase7.BP_LIMITS.clinic.crisis[0], 180);
  assert.equal(Phase7.BP_LIMITS.home.stage1[0], 135);
});

test("lipid tiers use the stated LDL-C targets and statin examples", () => {
  const very = Phase7.lipidGuide("very-high");
  const high = Phase7.lipidGuide("high");
  const moderate = Phase7.lipidGuide("moderate");
  const low = Phase7.lipidGuide("low");
  assert.equal(very.ldl, "<1.4");
  assert.equal(high.ldl, "<1.8");
  assert.equal(moderate.ldl, "<2.6");
  assert.equal(low.ldl, "<3.4");
  assert.match(very.detail, /ASCVD/);
  assert.match(high.detail, /CKD/);
  assert.match(high.detail, /4\.9/);
  assert.ok(high.statins.some((line) => /Rosuvastatin 20-40 mg/.test(line)));
  assert.ok(high.statins.some((line) => /Atorvastatin 40-80 mg/.test(line)));
  assert.ok(moderate.statins.some((line) => /Simvastatin 20-40 mg/.test(line)));
  assert.match(high.ezetimibe, /ezetimibe 10 mg/);
  assert.equal(low.ezetimibe, "");
  assert.match(high.line, /<1\.8/);
  assert.match(low.line, /Lifestyle/);
  assert.equal(Phase7.lipidGuide("nope").ok, false);
});

test("SADMANS and titration pearls stay identifier-free", () => {
  const sheet = Phase7.sickDay();
  assert.equal(sheet.rules.map((row) => row.letter).join(""), "SADMANS");
  ["Sulfonylureas", "ACE inhibitors", "Diuretics", "Metformin", "ARBs", "NSAIDs", "SGLT2 inhibitors"].forEach((name) => {
    assert.ok(sheet.rules.some((row) => row.name === name), name);
  });
  assert.match(sheet.rules.find((row) => row.id === "sglt2").why, /euglycaemic/);
  assert.match(sheet.clinical, /pause sulfonylurea/i);
  assert.match(sheet.patient, /eating and drinking normally/);
  assert.match(sheet.pearls.map((row) => row.text).join(" "), /30%/);
  assert.equal(Phase7.phiFree(sheet.patient), true);
  assert.equal(Phase7.phiFree(sheet.clinical), true);
});

test("ACT and mMRC bands", () => {
  assert.equal(Phase7.ACT_ITEMS.length, 5);
  Phase7.ACT_ITEMS.forEach((item) => {
    assert.equal(item.options.length, 5);
    assert.deepEqual(item.options.map((option) => option.score), [1, 2, 3, 4, 5]);
  });
  assert.equal(Phase7.actScore([5, 5, 5, 5, 5]).label, "Well controlled");
  assert.equal(Phase7.actScore([4, 4, 4, 4, 4]).score, 20);
  assert.equal(Phase7.actScore([4, 4, 4, 4, 4]).band, "well");
  assert.equal(Phase7.actScore([4, 4, 4, 4, 3]).band, "not-well");
  assert.equal(Phase7.actScore([4, 4, 4, 4, 3]).score, 19);
  assert.equal(Phase7.actScore([4, 4, 4, 2, 2]).band, "not-well");
  assert.equal(Phase7.actScore([3, 3, 3, 3, 4]).score, 16);
  assert.equal(Phase7.actScore([3, 3, 3, 3, 3]).band, "poor");
  assert.equal(Phase7.actScore([3, 3, 3, 3, 3]).label, "Very poorly controlled");
  assert.match(Phase7.actScore([1, 1, 1, 1, 1]).line, /ACT 5\/25/);
  assert.equal(Phase7.actScore([5, 5, 5, 5]).ok, false);
  assert.equal(Phase7.actScore([0, 1, 1, 1, 1]).ok, false);

  assert.equal(Phase7.MMRC.length, 5);
  assert.match(Phase7.mmrcGrade(0).line, /mMRC grade 0/);
  assert.match(Phase7.mmrcGrade(4).label, /dressing/);
  assert.equal(Phase7.mmrcGrade(5).ok, false);
});

test("PEFR uses Nunn-Gregg and green yellow red zones", () => {
  assert.equal(Phase7.predictedPefr("male", 30, 175).predicted, 633);
  assert.equal(Phase7.predictedPefr("male", 40, 180).predicted, 644);
  assert.equal(Phase7.predictedPefr("female", 30, 165).predicted, 489);
  assert.equal(Phase7.predictedPefr("female", 25, 160).predicted, 480);
  assert.equal(Phase7.predictedPefr("female", 14, 165).ok, false);
  assert.equal(Phase7.predictedPefr("female", 30, 120).ok, false);

  const yellow = Phase7.pefrAssessment({ sex: "female", age: 30, height: 165, measured: 360 });
  assert.equal(yellow.ok, true, yellow.error);
  assert.equal(yellow.predicted, 489);
  assert.equal(yellow.percentPredicted, 74);
  assert.equal(yellow.zone, "yellow");
  assert.match(yellow.line, /Yellow zone/);

  assert.equal(Phase7.pefrZone(80).id, "green");
  assert.equal(Phase7.pefrZone(79).id, "yellow");
  assert.equal(Phase7.pefrZone(50).id, "yellow");
  assert.equal(Phase7.pefrZone(49).id, "red");

  const best = Phase7.pefrAssessment({ sex: "male", age: 30, height: 175, measured: 500, personalBest: 600 });
  assert.equal(best.percentPredicted, 79);
  assert.equal(best.percentBest, 83);
  assert.equal(best.zone, "green");
  assert.equal(best.zoneFrom, "best");
  assert.match(best.line, /79% of predicted 633/);
  assert.match(best.line, /83% of personal best 600/);
  assert.equal(Phase7.pefrAssessment({ sex: "male", age: 30, height: 175, measured: 40 }).ok, false);
  assert.equal(Phase7.pefrAssessment({ sex: "male", age: 30, height: 175 }).ok, false);
});

test("asthma action plan, GINA, GOLD, and devices", () => {
  const plan = Phase7.asthmaPlan({
    preventer: "budesonide-formoterol",
    preventerPuffs: "1 puff twice a day",
    reliever: "salbutamol",
    relieverPuffs: "2 puffs",
    personalBest: 600,
    date: "12 Dec 2026",
  });
  assert.equal(plan.ok, true, plan.error);
  assert.equal(plan.greenCut, 480);
  assert.equal(plan.redCut, 300);
  assert.match(plan.patient, /GREEN/);
  assert.match(plan.patient, /YELLOW/);
  assert.match(plan.patient, /RED/);
  assert.match(plan.patient, /12 Dec 2026/);
  assert.match(plan.patient, /budesonide-formoterol/);
  assert.match(plan.patient, /salbutamol/);
  assert.match(plan.patient, /995/);
  assert.match(plan.patient, /no name on it/);
  assert.match(plan.summary, /50-79%/);
  assert.equal(Phase7.phiFree(plan.patient), true);
  assert.equal(Phase7.asthmaPlan({ preventer: "S1234567A" }).ok, false);
  assert.equal(Phase7.asthmaPlan({ reliever: "call 91234567" }).ok, false);

  const bare = Phase7.asthmaPlan({ date: "1 Jan 2026" });
  assert.match(bare.patient, /preventer inhaler/);
  assert.equal(bare.personalBest, null);

  assert.match(Phase7.GINA.track1.summary, /ICS-formoterol/);
  assert.match(Phase7.GINA.track1.steps.join(" "), /MART/);
  assert.match(Phase7.GINA.track2.summary, /SABA/);
  assert.deepEqual(Phase7.GOLD.map((row) => row.id), ["A", "B", "E"]);
  assert.equal(Phase7.GOLD.some((row) => row.id === "C" || row.id === "D"), false);
  assert.deepEqual(Phase7.DEVICES.map((row) => row.id), ["mdi", "turbuhaler", "accuhaler", "ellipta", "respimat"]);
  assert.match(Phase7.deviceLine("mdi").line, /spacer/);
  assert.match(Phase7.sgtStamp(new Date("2026-12-11T18:00:00Z")), /12 Dec 2026/);
  assert.match(Phase7.sgtStamp(new Date("2026-12-12T16:30:00Z")), /13 Dec 2026/);
});

test("missed combined pills, emergency contraception, and UKMEC flags", () => {
  [1, 2, 3].forEach((week) => {
    const one = Phase7.missedPill({ count: 1, week: week });
    assert.equal(one.backup, false);
    assert.equal(one.ec, "not-usually");
    assert.match(one.line, /No extra contraception/);
  });
  const week1 = Phase7.missedPill({ count: 2, week: 1 });
  assert.equal(week1.backup, true);
  assert.equal(week1.ec, "consider");
  assert.match(week1.steps.join(" "), /7 days/);
  assert.match(week1.steps.join(" "), /emergency contraception/i);
  const week2 = Phase7.missedPill({ count: 2, week: 2 });
  assert.equal(week2.ec, "not-usually");
  assert.match(week2.steps.join(" "), /7 pills before/);
  const week3 = Phase7.missedPill({ count: 2, week: 3 });
  assert.match(week3.steps.join(" "), /Skip the pill-free interval/);
  assert.equal(week3.backup, true);
  assert.equal(Phase7.missedPill({ count: 3, week: 1 }).ok, false);
  assert.equal(Phase7.missedPill({ count: 2, week: 4 }).ok, false);

  assert.match(Phase7.EC_OPTIONS.find((row) => row.id === "lng").window, /72 hours/);
  assert.match(Phase7.EC_OPTIONS.find((row) => row.id === "upa").window, /120 hours/);
  assert.match(Phase7.EC_OPTIONS.find((row) => row.id === "iud").window, /5 days/);
  ["aura", "vte", "smoke"].forEach((id) => assert.ok(Phase7.COCP_CI.some((row) => row.id === id), id));
  assert.match(Phase7.COCP_CI.find((row) => row.id === "aura").title, /aura/);
  assert.match(Phase7.COCP_CI.find((row) => row.id === "smoke").title, /35/);
});

test("STI quick-ref and travel regions keep their required points", () => {
  const blob = JSON.stringify(Phase7.STI_TOPICS);
  ["NAAT", "ceftriaxone", "doxycycline", "azithromycin", "3 months", "7 days", "aciclovir", "syphilis", "metronidazole", "fluconazole", "clotrimazole", "Kelantan Lane"].forEach((phrase) => {
    assert.match(blob, new RegExp(phrase, "i"));
  });
  assert.match(Phase7.STI_COUNSEL, /Partners need a check/);
  assert.equal(Phase7.phiFree(blob + Phase7.STI_COUNSEL), true);

  assert.deepEqual(Phase7.TRAVEL_REGIONS.map((row) => row.id), ["sea", "east", "south", "africa", "hajj"]);
  Phase7.TRAVEL_REGIONS.forEach((region) => {
    assert.ok(region.vaccines.length >= 3, region.id);
    assert.ok(region.malaria.length > 20, region.id);
    region.vaccines.forEach((vaccine) => {
      assert.ok(vaccine.id && vaccine.name, region.id);
    });
  });
  assert.ok(Phase7.TRAVEL_REGIONS.every((region) => region.vaccines.some((row) => row.id === "hepa")));
  const hajj = Phase7.travelPlan("hajj");
  assert.ok(hajj.vaccines.some((row) => row.id === "menacwy"));
  assert.match(hajj.vaccines.find((row) => row.id === "menacwy").note, /10 days/);
  assert.match(hajj.malaria, /Not routine/);
  const africa = Phase7.travelPlan("africa");
  assert.match(africa.vaccines.find((row) => row.id === "yf").note, /certificate/i);
  assert.match(africa.malaria, /prophylaxis/i);
  assert.match(Phase7.travelPlan("sea").malaria, /Not routine/);
  assert.match(Phase7.travelPlan("east").malaria, /Not routine/);
  assert.match(Phase7.travelPlan("south").malaria, /[Pp]rophylaxis/);
  assert.deepEqual(Phase7.STANDBY.map((row) => row.id), ["ors", "loperamide", "azithromycin", "acetazolamide"]);
  assert.match(hajj.line, /acetazolamide only for high altitude/);
  assert.equal(Phase7.travelPlan("moon").ok, false);
  assert.equal(Phase7.phiFree(hajj.line + africa.line), true);
});

test("quick macros, density, and the settings backup reject identifiers", () => {
  const fresh = memory();
  assert.equal(Phase4.readMacros(fresh).length, 6);
  assert.deepEqual(Phase4.readMacros(fresh).map((row) => row.id), Phase4.DEFAULT_MACROS.map((row) => row.id));
  assert.equal(Phase4.readDensity(fresh), "comfortable");
  assert.equal(Phase4.writeDensity(fresh, "tiny"), false);
  assert.equal(Phase4.writeDensity(fresh, "compact"), true);
  assert.equal(Phase4.readDensity(fresh), "compact");

  const moved = Phase4.moveMacro(fresh, "follow", -1);
  assert.equal(moved.ok, true, moved.error);
  assert.equal(moved.macros[4].id, "follow");
  assert.equal(moved.macros[5].id, "counsel");
  assert.equal(Phase4.moveMacro(fresh, "cardio", -1).ok, false);

  const edited = Phase4.updateMacro(fresh, "cardio", { label: "Chest", text: "Lungs clear on this fictional exam." });
  assert.equal(edited.ok, true, edited.error);
  assert.equal(Phase4.readMacros(fresh)[0].text, "Lungs clear on this fictional exam.");
  assert.equal(Phase4.updateMacro(fresh, "cardio", { label: "Chest", text: "Call 91234567" }).ok, false);
  assert.equal(Phase4.readMacros(fresh)[0].text, "Lungs clear on this fictional exam.");
  assert.equal(Phase4.updateMacro(fresh, "missing", { label: "A", text: "B" }).ok, false);

  const added = Phase4.addMacro(fresh, { label: "Throat", text: "Throat not injected." });
  assert.equal(added.ok, true, added.error);
  assert.equal(Phase4.readMacros(fresh).length, 7);
  assert.equal(Phase4.addMacro(fresh, { label: "Bad", text: "S1234567A" }).ok, false);
  assert.equal(Phase4.writeMacros(fresh, [{ id: "x", label: "Call", text: "Ring 81234567 now" }]), false);
  assert.equal(Phase4.removeMacro(fresh, added.id).ok, true);
  assert.equal(Phase4.readMacros(fresh).some((row) => row.id === added.id), false);
  const reset = Phase4.resetMacros(fresh);
  assert.deepEqual(reset.macros.map((row) => row.id), Phase4.DEFAULT_MACROS.map((row) => row.id));

  Phase4.writeDensity(fresh, "compact");
  Phase4.updateMacro(fresh, "net", { label: "Safety-net", text: "Return if breathing worsens." });
  const exported = Phase4.exportSettings(fresh);
  assert.equal(exported.density, "compact");
  assert.equal(exported.macros.find((row) => row.id === "net").text, "Return if breathing worsens.");
  assert.equal(Phase4.phiFree(JSON.stringify(exported)), true);
  const other = memory({ willow_templates_data: "sentinel" });
  const imported = Phase4.importSettings(other, JSON.stringify(exported));
  assert.equal(imported.ok, true, imported.error);
  assert.equal(Phase4.readDensity(other), "compact");
  assert.equal(Phase4.readMacros(other).find((row) => row.id === "net").text, "Return if breathing worsens.");
  assert.equal(other.dump().willow_templates_data, "sentinel");
  const round = Phase4.exportSettings(other);
  assert.equal(round.density, "compact");
  assert.equal(round.macros.find((row) => row.id === "net").text, "Return if breathing worsens.");

  const legacy = JSON.parse(JSON.stringify(exported));
  delete legacy.macros;
  delete legacy.density;
  const kept = memory();
  Phase4.writeMacros(kept, [{ id: "solo", label: "Solo", text: "A kept line." }]);
  Phase4.writeDensity(kept, "compact");
  assert.equal(Phase4.importSettings(kept, JSON.stringify(legacy)).ok, true);
  assert.equal(Phase4.readDensity(kept), "compact");
  assert.equal(Phase4.readMacros(kept)[0].id, "solo");

  const phone = JSON.parse(JSON.stringify(exported));
  phone.macros[0].text = "Ring 91234567 tonight";
  assert.equal(Phase4.importSettings(memory(), JSON.stringify(phone)).ok, false);
  const nric = JSON.parse(JSON.stringify(exported));
  nric.macros[0].text = "File S1234567D";
  const nricResult = Phase4.importSettings(memory(), JSON.stringify(nric));
  assert.equal(nricResult.ok, false);
  assert.match(nricResult.error, /NRIC|phone/i);
  const extra = JSON.parse(JSON.stringify(exported));
  extra.macros[0].patient = "nope";
  assert.equal(Phase4.importSettings(memory(), JSON.stringify(extra)).ok, false);
  const badDensity = JSON.parse(JSON.stringify(exported));
  badDensity.density = "tiny";
  assert.equal(Phase4.importSettings(memory(), JSON.stringify(badDensity)).ok, false);
  const cleared = JSON.parse(JSON.stringify(exported));
  cleared.macros = [];
  const emptyStore = memory();
  assert.equal(Phase4.importSettings(emptyStore, JSON.stringify(cleared)).ok, true);
  assert.deepEqual(Phase4.readMacros(emptyStore), []);
});

test("shortcut helper and tool registration", () => {
  assert.deepEqual(Phase7.SHORTCUTS.map((row) => row.id), ["search", "jump", "arrows", "enter", "copy", "esc", "help"]);
  assert.match(Phase7.SHORTCUTS.map((row) => row.keys).join(" | "), /Ctrl or Cmd \+ K/);
  assert.match(Phase7.SHORTCUTS.find((row) => row.id === "help").keys, /\?/);
  assert.equal(Phase7.shortcutKey({ key: "?" }), true);
  assert.equal(Phase7.shortcutKey({ key: "/", shiftKey: true }), true);
  assert.equal(Phase7.shortcutKey({ key: "/", shiftKey: false }), false);
  assert.equal(Phase7.shortcutKey({ key: "?", ctrlKey: true }), false);
  assert.equal(Phase7.shortcutKey({ key: "?", target: { tagName: "INPUT" } }), false);
  assert.equal(Phase7.shortcutKey({ key: "?", target: { tagName: "TEXTAREA" } }), false);
  assert.equal(Phase7.shortcutKey({ key: "?", target: { tagName: "DIV", isContentEditable: true } }), false);
  assert.equal(Phase7.shortcutKey({ key: "?", target: { tagName: "BUTTON" } }), true);
  assert.equal(Phase7.isTypingTarget({ tagName: "SELECT" }), true);

  ["cv", "resp", "wh", "macros", "density", "shortcuts"].forEach((id) => {
    const tool = Phase5.TOOLS.find((row) => row.id === id);
    assert.ok(tool, id);
    assert.equal(tool.hub, true, id);
    assert.equal(tool.pinnable, true, id);
    assert.equal(tool.standalone, true, id);
  });
  assert.equal(Phase5.searchPalette("blood pressure", [], Speed)[0].id, "cv");
  assert.equal(Phase5.searchPalette("peak flow", [], Speed)[0].id, "resp");
  assert.equal(Phase5.searchPalette("missed pill", [], Speed)[0].id, "wh");
  assert.equal(Phase5.searchPalette("quick macros", [], Speed)[0].id, "macros");
  assert.equal(Phase5.searchPalette("compact", [], Speed)[0].id, "density");
  assert.equal(Phase5.searchPalette("shortcuts", [], Speed)[0].id, "shortcuts");
  assert.equal(Phase4.normalizePins(["cv", "resp", "wh", "macros"]).length, 4);

  const sw = fs.readFileSync(path.join(__dirname, "../shared/clinic-shell-sw.js"), "utf8");
  assert.match(sw, /VERSION = "20261212g"/);
  assert.match(sw, /phase7-tools\.js\?v=20261212g/);
  assert.match(sw, /phase7-ui\.js\?v=20261212g/);
  assert.match(sw, /phase6-tools\.js\?v=20261212f/);
});
