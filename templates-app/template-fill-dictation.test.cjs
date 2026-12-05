// Round 6: "Dictate" - on-device keyword matching of text typed by the
// device's own dictation. Fictional mock templates only.
// Run: node --test templates-app/template-fill-dictation.test.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const TF = require("./template-fill.js");

const GASTRO = [
  "DA: NIL",
  "PMHx: NIL",
  "Diarrhea x 1/7",
  "-total times 4",
  "-brown loose stools or watery stools, nil PR bleed",
  "-no nausea/vomiting",
  "-still able to tolerate well orally",
  "-mild central abdominal discomfort, colicky in nature",
  "-No fever",
  "-no body aches",
  "-no URTI symptoms: No cough/runny nose/sore throat",
  "O/E:",
  "Alert, comfortable, Non-toxic",
  "Temperature afebrile (According to patient)",
  "No abdo pain on self palpation",
  "Imp:",
  "Gastroenteritis",
  "Plan:",
  "Advised to see doctor if high fever/bloody diarrhoea",
].join("\n");

const URTI = [
  "DA: NIL",
  "PMH: NIL",
  "Cough x 1/7",
  "Dry",
  "a/w rhinorrhoea and nasal congestion, clear mucus",
  "a/w Sore throat",
  "no fever",
  "no headache",
  "no generalised body aches",
  "No vomiting/diarrhoea. Able to hydrate and take meals",
  "No SOB/Chest pain",
  "No rashes",
  "O/E:",
  "Temperature afebrile according to patient",
  "Imp",
  "Acute URTI",
  "Plan:",
  "Red flags given - see doctor if fever persistent, develop shortness of breath",
].join("\n");

function run(template, text) {
  const parsed = TF.parseTemplate(template);
  const state = TF.defaultState(parsed);
  const before = JSON.stringify(state);
  const out = TF.applyDictation(parsed, state, text);
  assert.equal(JSON.stringify(state), before, "input state must not be mutated");
  return { parsed, out, note: TF.renderTemplate(parsed, out.state), base: TF.renderTemplate(parsed, state) };
}
const lines = (s) => s.split("\n");
function has(note, line) {
  assert.ok(lines(note).includes(line), "expected line " + JSON.stringify(line) + " in:\n" + note);
}
function lacks(note, line) {
  assert.ok(!lines(note).includes(line), "unexpected line " + JSON.stringify(line) + " in:\n" + note);
}

test("empty or unrelated dictation changes nothing", () => {
  for (const t of ["", "   ", "hello can you hear me", "ok thank you doctor"]) {
    const r = run(GASTRO, t);
    assert.equal(r.out.changes.length, 0, t);
    assert.equal(r.note, r.base);
  }
});

test("gastroenteritis: duration, counts, A-or-B, vitals, allergy", () => {
  const r = run(GASTRO, "Diarrhoea for 2 days, about 6 times, watery stools. Vomited 3 times. No fever. Mild tummy pain. No blood in stool. Temperature 38.2. Allergic to penicillin.");
  has(r.note, "Diarrhea x 2/7");
  has(r.note, "-total times 6");
  has(r.note, "-watery stools, nil PR bleed");
  has(r.note, "Temperature 38.2");
  has(r.note, "DA: penicillin");
  has(r.note, "-No fever");
  // Only vomiting was reported, nausea was not mentioned: left alone and flagged.
  has(r.note, "-no nausea/vomiting");
  assert.ok(r.out.flags.includes("no nausea/vomiting"));
  assert.match(r.out.summary, /^\d+ fields updated; 1 to check$/);
});

test("gastroenteritis: cannot eat unticks 'able to tolerate'; denial of every symptom flips a denial line", () => {
  const r = run(GASTRO, "loose stools since yesterday. cannot eat. having nausea and vomiting 2 times");
  lacks(r.note, "-still able to tolerate well orally");
  // A flipped denial is written without its bullet (existing renderer rule).
  has(r.note, "nausea/vomiting");
  has(r.note, "Diarrhea x 1/7");
});

test("URTI: presence, Tmax into flipped fever line, phlegm unticks Dry, negation keeps denials", () => {
  const r = run(URTI, "Cough for 3 days with phlegm. Sore throat. Fever since yesterday, temp 38.5. No runny nose, no blocked nose. Denies shortness of breath or chest pain. No headache.");
  has(r.note, "Cough x 3/7");
  lacks(r.note, "Dry");
  has(r.note, "fever 1 day, Tmax 38.5");
  has(r.note, "Temperature 38.5");
  has(r.note, "No SOB/Chest pain");
  has(r.note, "no headache");
  lacks(r.note, "a/w rhinorrhoea and nasal congestion, clear mucus");
});

test("URTI: partial denial of a combined line is flagged, not changed", () => {
  const r = run(URTI, "no runny nose");
  has(r.note, "a/w rhinorrhoea and nasal congestion, clear mucus");
  assert.deepEqual(r.out.flags, ["a/w rhinorrhoea and nasal congestion, clear mucus"]);
});

test("allergies and PMHx", () => {
  let r = run(URTI, "no known drug allergies. no past medical history");
  has(r.note, "DA: NIL");
  has(r.note, "PMH: NIL");
  assert.equal(r.out.changes.length, 0);
  r = run(URTI, "allergic to penicillin and aspirin. history of asthma and hypertension");
  has(r.note, "DA: penicillin, aspirin");
  has(r.note, "PMH: asthma, hypertension");
  r = run(URTI, "family history of diabetes. no history of asthma");
  has(r.note, "PMH: NIL");
  r = run("NKDA\nno PMHx of STD", "history of hypertension");
  has(r.note, "no PMHx of STD");
});

test("vitals: temp, BP spoken as 'over', HR, SpO2, pain score", () => {
  const t = "T ___\nBP ___\nHR ___\nSpO2 ___\nPain score /10";
  const r = run(t, "temp thirty eight point two, BP one hundred and thirty over eighty, heart rate 96, sats 98 percent, pain score 6");
  has(r.note, "T 38.2");
  has(r.note, "BP 130/80");
  has(r.note, "HR 96");
  has(r.note, "SpO2 98");
  has(r.note, "Pain score 6/10");
});

test("negation edge cases", () => {
  // contradictory: fever yesterday but not today -> unchanged + flagged
  let r = run(URTI, "fever yesterday but not today");
  has(r.note, "no fever");
  assert.ok(r.out.flags.includes("no fever"));
  // denial scope across short comma list
  r = run(GASTRO, "no fever, body aches or cough");
  assert.equal(r.out.changes.length, 0);
  // a presence cue resets the denial
  r = run(URTI, "no cough, got phlegm");
  lacks(r.note, "Dry");
  // a comma followed by a finding with a number ends the denial
  r = run(GASTRO, "no fever, vomited 4 times, nausea");
  has(r.note, "nausea/vomiting");
  has(r.note, "-No fever");
  // unsure statements are ignored
  r = run(URTI, "not sure got fever or not");
  assert.equal(r.out.changes.length, 0);
  r = run(URTI, "fever got or not also not sure");
  assert.equal(r.out.changes.length, 0);
  // "... but now ok already" reverses the clause before it: unchanged
  r = run(GASTRO, "got diarrhea but now ok already");
  has(r.note, "Diarrhea x 1/7");
  assert.equal(r.out.changes.length, 0);
  // "without", "nil", "denies" all deny
  for (const d of ["without headache", "nil headache", "denies headache", "never have headache"]) {
    r = run("headache x 1/7", d);
    assert.equal(r.note, "no headache", d);
  }
  // "no appetite" is a symptom phrase, not a denial
  r = run(GASTRO, "no appetite");
  lacks(r.note, "-still able to tolerate well orally");
});

test("Singlish: got X, particles never flip polarity, dun have / no have", () => {
  for (const p of ["leh", "lah", "lor", "meh", "sia", "already", "liao", "hor"]) {
    let r = run(URTI, "no fever " + p);
    has(r.note, "no fever");
    assert.equal(r.out.changes.length, 0, p);
    r = run(URTI, "got fever " + p);
    has(r.note, "fever");
  }
  for (const d of ["dun have headache", "don't have headache", "no have headache", "never have headache"]) {
    assert.equal(run("a/w headache", d).note, "no headache", d);
  }
  const r = run(URTI, "got cough got phlegm, sore throat also. no runny nose leh");
  lacks(r.note, "Dry");
  has(r.note, "a/w Sore throat");
});

test("Singlish: lao sai / lousy, throw up, pengsan / pen san, giddy, spoken counts and durations", () => {
  let r = run(GASTRO, "lao sai since 2 days ago, five times already. vomit three times lah. no fever lor");
  has(r.note, "Diarrhea x 2/7");
  has(r.note, "-total times 5");
  has(r.note, "-No fever");
  r = run(GASTRO, "lousy 3 times since last night");
  has(r.note, "-total times 3");
  r = run(GASTRO, "feeling lousy");
  assert.equal(r.out.changes.length, 0, "'lousy' alone is not diarrhoea");
  for (const d of ["pengsan this morning", "pen san just now", "fainted"]) {
    assert.equal(run("no syncope", d).note, "syncope", d);
  }
  assert.equal(run("no giddiness", "head spin since yesterday").note, "giddiness 1 day");
  assert.equal(run("no giddiness", "giddy cannot tahan").note, "giddiness");
  r = run(GASTRO, "stomach jialat, throw up 2 times");
  has(r.note, "-mild central abdominal discomfort, colicky in nature");
  assert.equal(run("no runny nose", "got flu").note, "runny nose");
  assert.equal(run("no insomnia", "cannot sleep").note, "insomnia");
  assert.equal(run("No SOB", "cannot breathe properly").note, "SOB");
});

test("medication: frequency, dose and days when the drug is named", () => {
  const t = "Augmentin 625mg BD x 5 days\nParacetamol 1g QDS PRN";
  let r = run(t, "augmentin three times a day for 7 days");
  has(r.note, "Augmentin 625mg TDS x 7 days");
  has(r.note, "Paracetamol 1g QDS PRN");
  r = run("Zopiclone 3.75mg OD", "zopiclone at night");
  assert.equal(r.note, "Zopiclone 3.75mg ON");
  r = run("Amoxicillin 500mg TDS x 5 days", "amoxicillin once a day and paracetamol twice a day");
  assert.equal(r.note, "Amoxicillin 500mg OD x 5 days");
});

test("side chips and Y/N", () => {
  let r = run("c/o right/left/both ear tinnitus", "tinnitus in the left ear");
  assert.equal(r.note, "c/o left ear tinnitus");
  r = run("c/o right/left/both ear tinnitus", "both ears ringing");
  assert.equal(r.note, "c/o both ear tinnitus");
  r = run("Heat intolerance: Y/N", "got heat intolerance");
  assert.equal(r.note, "Heat intolerance: yes");
  r = run("Heat intolerance: Y/N", "no heat intolerance");
  assert.equal(r.note, "Heat intolerance: no");
});

test("plan / advice lines are never touched by symptom words", () => {
  const r = run(GASTRO, "no bloody diarrhoea, no high fever");
  has(r.note, "Advised to see doctor if high fever/bloody diarrhoea");
});
