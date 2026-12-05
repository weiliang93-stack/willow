// Run from the repo root: node --test templates-app/template-fill.test.cjs
// All templates here are fictional mock notes. No real patient data.
const test = require("node:test");
const assert = require("node:assert/strict");
const F = require("./template-fill.js");

function fill(body, tweak) {
  const parsed = F.parseTemplate(body);
  const state = F.defaultState(parsed);
  if (tweak) tweak(parsed, state);
  return { parsed, state, text: F.renderTemplate(parsed, state), summary: F.summarize(parsed) };
}

test("untouched template round-trips, including trailing spaces and mixed blanks", () => {
  const body = [
    "Photo Identity Verified  ",
    "Teleconsult started",
    "",
    "c/o cough x ___/7",
    "-No fever",
    "-No nausea/vomiting",
    "O/E:",
    "Alert, comfortable",
    "Imp:",
    "URTI",
    "Plan:",
    "symptomatic meds",
    "MC",
  ].join("\n");
  assert.equal(F.roundTrips(body), true);
  const { text } = fill(body);
  assert.equal(text, body);
});

test("CRLF input normalises to LF on render but keeps wording", () => {
  const body = "c/o rash x ___/52\r\nitchy rash\r\nplan\r\nantifungal cream";
  const { text } = fill(body);
  assert.equal(text, "c/o rash x ___/52\nitchy rash\nplan\nantifungal cream");
});

test("underscore blanks become text fields and keep the blank when unfilled", () => {
  const body = "Works as ____\nDear ___ Colleague,\nLMP:________";
  const { parsed, text, summary } = fill(body);
  assert.ok(summary.textFields >= 3);
  assert.equal(text, body);
  const ids = parsed.fields.map((f) => f.id);
  const { text: filled } = fill(body, (_, state) => {
    state.values[ids[0]] = "teacher";
    state.values[ids[1]] = "Dermatology";
    state.values[ids[2]] = "1/1/2026";
  });
  assert.equal(filled, "Works as teacher\nDear Dermatology Colleague,\nLMP:1/1/2026");
});

test("duration placeholders: x ___/7, X/7, X /7, and prefilled x 2/52", () => {
  const body = [
    "Epigastric discomfort x ___/7",
    "Dysuria X/7",
    "c/o Vaginal discharge X /7",
    "c/o rash over inner thighs x 2/52",
  ].join("\n");
  const { parsed, text, summary } = fill(body);
  assert.equal(summary.durationFields, 4);
  assert.equal(text, body);
  const { text: filled } = fill(body, (p, state) => {
    for (const f of p.fields) {
      if (f.kind === "duration") state.values[f.id] = "3";
    }
  });
  assert.equal(
    filled,
    [
      "Epigastric discomfort x 3/7",
      "Dysuria 3/7",
      "c/o Vaginal discharge 3/7",
      "c/o rash over inner thighs x 3/52",
    ].join("\n"),
  );
});

test("does not treat CRT<2s or <5mm as fields, or [eg, ...] as a placeholder", () => {
  const body = [
    "radial pulse well felt. CRT<2s. Sensation intact",
    "Avoiding irritants (eg, detergents [eg, citrus fruit])",
    "2-3 aphthous ulcers <5mm in diameter",
  ].join("\n");
  const { summary, text } = fill(body);
  assert.equal(summary.textFields, 0);
  assert.equal(summary.durationFields, 0);
  assert.equal(text, body);
});

test("[History and O/E findings] is a text field, unfilled keeps the brackets", () => {
  const body = "Dear ___ Colleague,\n[History and O/E findings]\nImp:";
  const { parsed, text, summary } = fill(body);
  assert.equal(text, body);
  assert.ok(summary.textFields >= 2);
  const bracket = parsed.fields.find((f) => f.label === "History and O/E findings");
  assert.ok(bracket);
  const { text: filled } = fill(body, (_, state) => {
    state.values[bracket.id] = "sore throat for 3 days, throat injected";
  });
  assert.match(filled, /sore throat for 3 days, throat injected/);
  assert.doesNotMatch(filled, /\[History and O\/E findings\]/);
});

test("labelled blanks: LMP: and Name: ___ and stacked vitals", () => {
  const body = "LMP:\nName: ___\nHeight:____ Weight:____ BMI:____";
  const { parsed, text, summary } = fill(body);
  assert.equal(text, body);
  assert.equal(summary.textFields, 5);
  const byLabel = Object.fromEntries(parsed.fields.map((f) => [f.label, f.id]));
  const { text: filled } = fill(body, (_, state) => {
    state.values[byLabel.LMP] = "2/2/26";
    state.values[byLabel.Name] = "A. B.";
    state.values[byLabel.Height] = "170";
    state.values[byLabel.Weight] = "65";
    state.values[byLabel.BMI] = "22.5";
  });
  assert.equal(filled, "LMP: 2/2/26\nName: A. B.\nHeight:170 Weight:65 BMI:22.5");
});

test("section headings are not labelled fields, even with a trailing colon", () => {
  const body = "O/E:\nAlert, comfortable\nImp:\nURTI\nPlan:\nMC";
  const { parsed, summary, text } = fill(body);
  assert.equal(text, body);
  assert.equal(summary.headings, 3);
  assert.equal(summary.textFields, 0);
  assert.ok(parsed.lines.filter((l) => l.type === "heading").length === 3);
});

test("heading detection is case-insensitive and tolerates o/e; and a Cyrillic o", () => {
  assert.equal(F.isHeadingLine("o/e"), true);
  assert.equal(F.isHeadingLine("O/E:"), true);
  assert.equal(F.isHeadingLine("o/e;"), true);
  assert.equal(F.isHeadingLine("On examination:"), true);
  assert.equal(F.isHeadingLine("currently p/w:"), true);
  assert.equal(F.isHeadingLine("\u043E/e;"), true); // Cyrillic o
  assert.equal(F.isHeadingLine("LMP:"), false);
  assert.equal(F.isHeadingLine("Occupation:"), false);
});

test("bare BP HR line becomes two vital fields; unfilled stays 'BP HR'", () => {
  const body = "o/e\nBP HR\nno goitre";
  const { parsed, text, summary } = fill(body);
  assert.equal(text, body);
  assert.equal(summary.textFields, 2);
  const { text: filled } = fill(body, (p, state) => {
    state.values[p.fields[0].id] = "120/80";
    state.values[p.fields[1].id] = "72";
  });
  assert.equal(filled, "o/e\nBP 120/80 HR 72\nno goitre");
});

test("dash and undashed symptom lines are include/omit checkboxes, default on", () => {
  const body = [
    "Currently p/w:",
    "Dysuria X/7",
    "-No fever or chills",
    "-No nausea/vomiting",
    "no rashes elsewhere",
    "itchy rash",
  ].join("\n");
  const { parsed, text, summary } = fill(body);
  assert.equal(text, body);
  assert.ok(summary.lineChecks >= 5);
  // "Currently p/w:" is a heading
  assert.ok(parsed.lines.some((l) => l.type === "heading" && l.heading === "currently p/w"));
  // Untick the denial lines — they flip to the positive, they are not dropped
  const { text: trimmed } = fill(body, (p, state) => {
    for (const line of p.lines) {
      if (line.type !== "item") continue;
      if (/-No fever/.test(line.raw) || /-No nausea/.test(line.raw) || /no rashes/.test(line.raw)) {
        state.included[line.id] = false;
      }
    }
  });
  assert.equal(trimmed, "Currently p/w:\nDysuria X/7\nfever or chills\nnausea/vomiting\nrashes elsewhere\nitchy rash");
});

test("no nausea/vomiting stays one line; the slash is not split into options", () => {
  const body = "-No nausea/vomiting\nno heartburn/acid brash\nno URTI symptoms : RN/Blocked nose/sore throat/cough";
  const { summary, text } = fill(body);
  assert.equal(text, body);
  assert.equal(summary.choiceLines, 0);
  assert.equal(summary.lineChecks, 3);
  assert.equal(F.isChoiceList("No nausea/vomiting"), false);
  assert.equal(F.isChoiceList("no heartburn/acid brash"), false);
});

test("whole-line slash lists become option checkboxes; unticked options are omitted", () => {
  const body = [
    "Missed meals/Irregular meals/Eating too quickly/Eating too full",
    "Caffeine/Smoking/Alcohol",
    "-white thick cheesy discharge/frothy yellowish greenish/thin homogenous discharge",
  ].join("\n");
  const { parsed, text, summary } = fill(body);
  assert.equal(text, body);
  assert.equal(summary.choiceLines, 3);
  assert.equal(summary.choiceOptions, 4 + 3 + 3);

  const meals = parsed.lines.find((l) => l.type === "choice" && /Missed meals/.test(l.raw));
  const caf = parsed.lines.find((l) => l.type === "choice" && /Caffeine/.test(l.raw));
  const disc = parsed.lines.find((l) => l.type === "choice" && /cheesy/.test(l.raw));

  const { text: picked } = fill(body, (_, state) => {
    // Keep only Irregular meals and Eating too full
    for (const o of meals.options) {
      state.options[meals.id][o.id] = /Irregular meals|Eating too full/.test(o.text);
    }
    // Untick Smoking
    for (const o of caf.options) {
      if (o.text === "Smoking") state.options[caf.id][o.id] = false;
    }
    // Keep only the first discharge type
    for (const o of disc.options) {
      state.options[disc.id][o.id] = /white thick cheesy/.test(o.text);
    }
  });
  assert.equal(
    picked,
    [
      "Irregular meals/Eating too full",
      "Caffeine/Alcohol",
      "-white thick cheesy discharge",
    ].join("\n"),
  );
});

test("ticking off every option drops the whole line", () => {
  const body = "Plan:\nCaffeine/Smoking/Alcohol\nMC";
  const { text } = fill(body, (p, state) => {
    const line = p.lines.find((l) => l.type === "choice");
    for (const o of line.options) state.options[line.id][o.id] = false;
  });
  assert.equal(text, "Plan:\nMC");
});

test("Not on NSAIDs/TCMs/new medications is a denial line, not a choice list", () => {
  const body = "Not on NSAIDs/TCMs/new medications";
  const { summary, text } = fill(body);
  assert.equal(text, body);
  assert.equal(summary.choiceLines, 0);
  assert.equal(summary.lineChecks, 1);
});

test("mid-sentence medication slashes in a longer line are not split", () => {
  const body = "antibiotic cream - topical fusidic/clindamycin/erythromycin applied twice daily for 14 days";
  const { summary, text } = fill(body);
  assert.equal(text, body);
  assert.equal(summary.choiceLines, 0);
  assert.equal(summary.lineChecks, 1);
});

test("omitting lines collapses leftover blank runs", () => {
  const body = "alert, comfortable\n\n\nTemperature afebrile\n\nImp:\nURTI";
  const { text } = fill(body, (p, state) => {
    const line = p.lines.find((l) => /Temperature/.test(l.raw));
    state.included[line.id] = false;
  });
  assert.equal(text, "alert, comfortable\n\nImp:\nURTI");
});

test("choice option can itself contain a blank field", () => {
  const body = "Continue current regimen/Increase dose to ____";
  const { parsed, text, summary } = fill(body);
  assert.equal(text, body);
  assert.equal(summary.choiceLines, 1);
  assert.ok(summary.textFields >= 1);
  const line = parsed.lines.find((l) => l.type === "choice");
  const { text: filled } = fill(body, (p, state) => {
    for (const o of line.options) {
      state.options[line.id][o.id] = /Increase dose/.test(o.text);
    }
    state.values[p.fields[0].id] = "10mg";
  });
  assert.equal(filled, "Increase dose to 10mg");
});

test("referral-letter mock: labelled fields plus a bracket placeholder", () => {
  const body = [
    "Dear ___ Colleague,",
    "Thank you for seeing this patient:",
    "Name: ___",
    "Age/Sex: ___",
    "NKDA / Allergies: ___",
    "PMHx: ___",
    "[History and O/E findings]",
    "Imp:",
    "Please kindly review and manage accordingly. Thank you.",
  ].join("\n");
  const { parsed, text, summary } = fill(body);
  assert.equal(text, body);
  assert.ok(summary.textFields >= 6);
  assert.ok(summary.headings >= 1);
  const { text: filled } = fill(body, (p, state) => {
    for (const f of p.fields) {
      if (f.label === "Dear") state.values[f.id] = "ENT";
      if (f.label === "Name") state.values[f.id] = "A. B.";
      if (f.label === "Age/Sex") state.values[f.id] = "40 F";
      if (f.label === "NKDA / Allergies") state.values[f.id] = "NKDA";
      if (f.label === "PMHx") state.values[f.id] = "nil";
      if (f.label === "History and O/E findings") state.values[f.id] = "recurrent tonsillitis";
    }
  });
  assert.match(filled, /Dear ENT Colleague/);
  assert.match(filled, /Name: A\. B\./);
  assert.match(filled, /recurrent tonsillitis/);
  assert.doesNotMatch(filled, /___/);
});

test("standard-block boilerplate with no blanks still round-trips and stays in the note (round 8: always included)", () => {
  const body = [
    "Photo Identity Verified",
    "Patient's current location confirmed (address, contact no. verified as per records)",
    "Teleconsult started",
  ].join("\n");
  const { parsed, summary, text } = fill(body);
  assert.equal(text, body);
  assert.equal(summary.textFields, 0);
  assert.equal(summary.lineChecks, 3);
  assert.equal(parsed.lines.filter((l) => l.type === "item").every((l) => l.fixed), true);
  const { text: trimmed } = fill(body, (p, state) => {
    const line = p.lines.find((l) => /location confirmed/.test(l.raw));
    state.included[line.id] = false;
  });
  // Round 8: these opening lines can no longer be omitted.
  assert.equal(trimmed, body);
});

test("running prose with slashes and angles does not invent fields", () => {
  const body = [
    "Advised to seek medical attention if develop ominous symptoms such as weight loss, melena/hematochezia KIV for endoscopic evaluation",
    "Counselled that if the HbA1c is > 6.1%, will consider metformin, especially if the patient is < 60",
    "Not to take if BP <90/50 or >170/110",
  ].join("\n");
  const { summary, text } = fill(body);
  assert.equal(text, body);
  assert.equal(summary.choiceLines, 0);
  assert.equal(summary.textFields, 0);
  assert.equal(summary.durationFields, 0);
});

test("empty body and whitespace-only body are safe", () => {
  assert.equal(fill("").text, "");
  assert.equal(F.roundTrips(""), true);
  assert.equal(F.roundTrips("   \n  \n"), true);
});

test("does not treat a 1/7 or max/7 typo as a duration without an x prefix", () => {
  const body = "take 1/7 of the dose\nmax/7 days is wrong wording";
  const { summary, text } = fill(body);
  assert.equal(text, body);
  assert.equal(summary.durationFields, 0);
});

test("preserves multiple internal blank lines until a line is omitted", () => {
  const body = "Currently p/w:\nDysuria X/7\n\n\nLMP:\nTemperature afebrile\n\nO/E\nAlert, comfortable";
  assert.equal(F.roundTrips(body), true);
  const { text } = fill(body);
  assert.equal(text, body);
  const { text: trimmed } = fill(body, (p, state) => {
    const line = p.lines.find((l) => /Temperature afebrile/.test(l.raw));
    state.included[line.id] = false;
  });
  assert.equal(trimmed, "Currently p/w:\nDysuria X/7\n\nLMP:\n\nO/E\nAlert, comfortable");
});
