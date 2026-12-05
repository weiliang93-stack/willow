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

// ---------------------------------------------------------------------
// Round 7: Q&A reading. The transcript mixes the doctor's questions and
// the patient's answers, no speaker labels, often no "?".
// ---------------------------------------------------------------------
const QDEN = "no fever\nno vomiting\nno diarrhoea\nCough x 1/7";

test("Q&A: a symptom inside a question is not a finding (with and without '?')", () => {
  for (const [tpl, q, line] of [
    [URTI, "any fever?", "no fever"],
    [URTI, "any fever", "no fever"],
    [URTI, "do you have fever", "no fever"],
    [URTI, "have you been coughing", "Cough x 1/7"],
    [URTI, "is there any headache", "no headache"],
    [URTI, "fever ah?", "no fever"],
    [URTI, "got fever or not", "no fever"],
    [URTI, "fever got or not", "no fever"],
    [URTI, "got headache or not", "no headache"],
    [URTI, "still got fever?", "no fever"],
    [QDEN, "any vomiting", "no vomiting"],
    [QDEN, "did you vomit", "no vomiting"],
    [GASTRO, "any blood in the stool", "-brown loose stools or watery stools, nil PR bleed"],
  ]) {
    const r = run(tpl, q);
    assert.equal(r.note, r.base, q);
    assert.equal(r.out.changes.length, 0, q);
    assert.equal(r.out.qa.applied, 0, q);
    assert.equal(r.out.qa.flagged, 1, q + " is left for the doctor to check");
  }
  // the unanswered line is marked amber
  const r = run(URTI, "any fever?");
  assert.ok(r.out.flags.includes("no fever"));
});

test("Q&A English, punctuated: yes with a duration, no, bare yes", () => {
  const r = run(URTI, "Any fever? No. Any cough? Yes, three days. Any phlegm? No. Sore throat? Yes.");
  has(r.note, "Cough x 3/7");
  has(r.note, "no fever");
  has(r.note, "Dry");
  has(r.note, "a/w Sore throat");
  assert.equal(r.out.qa.applied, 4);
  assert.equal(r.out.qa.flagged, 0);
  assert.match(r.out.summary, /^1 field updated; Q&A: 4 applied$/);
});

test("Q&A English, no punctuation at all", () => {
  const r = run(URTI, "any fever yes since yesterday any cough yes any runny nose no any sore throat yes");
  has(r.note, "fever 1 day");
  lacks(r.note, "no fever");
  has(r.note, "Cough x 1/7");
  // runny nose denied but blocked nose never asked: the combined line is left alone and flagged
  has(r.note, "a/w rhinorrhoea and nasal congestion, clear mucus");
  assert.deepEqual(r.out.flags, ["a/w rhinorrhoea and nasal congestion, clear mucus"]);
  assert.equal(r.out.qa.applied, 4);
});

test("Q&A English: how many times / how many days / since when / how high", () => {
  let r = run(GASTRO, "any diarrhoea? yes. how many days? two days. how many times? five times. any vomiting? no. any fever? no.");
  has(r.note, "Diarrhea x 2/7");
  has(r.note, "-total times 5");
  has(r.note, "-No fever");
  has(r.note, "-no nausea/vomiting");
  assert.equal(r.out.flags.length, 0);
  assert.match(r.out.summary, /Q&A: 5 applied/);
  // a bare number after the question
  r = run(GASTRO, "any diarrhoea yes how many times 6");
  has(r.note, "-total times 6");
  // a bare yes, then a bare number or duration as its own sentence
  r = run(GASTRO, "any diarrhoea? yes. three days. how many times? five times");
  has(r.note, "Diarrhea x 3/7");
  has(r.note, "-total times 5");
  r = run(URTI, "any fever? yes. since when? since yesterday. how high? 38.5");
  has(r.note, "fever 1 day, Tmax 38.5");
  has(r.note, "Temperature 38.5");
  // the question can name the symptom itself
  r = run(QDEN, "any headache yes how many times did you vomit 4");
  assert.equal(r.out.qa.pairs.length, 2);
});

test("Q&A Singlish, no punctuation: got X or not, X got or not, particles, a bit", () => {
  let r = run(URTI, "doctor any fever no leh any cough yes lah three days already any phlegm got a bit");
  has(r.note, "Cough x 3/7");
  has(r.note, "no fever");
  lacks(r.note, "Dry");
  assert.equal(r.out.qa.applied, 3);
  r = run(URTI, "fever got or not yes how many days already two days");
  has(r.note, "fever 2 days");
  r = run(QDEN, "got vomit or not no got diarrhoea or not got lah how many days already two days");
  has(r.note, "no vomiting");
  lacks(r.note, "no diarrhoea");
  assert.ok(lines(r.note).some((l) => /^diarrhoea.*2 days$/.test(l)), r.note);
});

test("Q&A Singlish, punctuated: Don't have lah / Got got / A bit / not really / nope", () => {
  let r = run(URTI, "Fever got or not? Don't have lah. Cough got or not? Got got, two days. Sore throat? A bit.");
  has(r.note, "no fever");
  has(r.note, "Cough x 2/7");
  assert.equal(r.out.qa.applied, 3);
  r = run(GASTRO, "any blood in the stool? nope. any fever? not really. any abdominal pain? a little bit");
  assert.equal(r.out.changes.length, 0);
  assert.equal(r.out.qa.applied, 3);
  r = run(GASTRO, "vomit ah? no. loose stool ah? got got. how many times? 6 times");
  has(r.note, "-total times 6");
  has(r.note, "-no nausea/vomiting");
  assert.equal(r.out.qa.flagged, 0);
});

test("Q&A: a bare yes to a denial line flips it; a reply of a duration or number alone means yes", () => {
  let r = run(QDEN, "any vomiting? yes");
  has(r.note, "vomiting");
  lacks(r.note, "no vomiting");
  r = run(QDEN, "any vomiting? three times since yesterday");
  has(r.note, "vomiting x 3, 1 day");
  r = run(QDEN, "any vomiting? yes. 3 times. since yesterday.");
  has(r.note, "vomiting x 3, 1 day");
  r = run(QDEN, "any vomiting? no");
  assert.equal(r.note, r.base);
  assert.equal(r.out.qa.applied, 1);
});

test("Q&A multi-symptom: bare yes is flagged, bare no denies all asked, naming one resolves it", () => {
  let r = run(URTI, "any fever or cough? yes");
  assert.equal(r.note, r.base);
  assert.equal(r.out.qa.flagged, 1);
  assert.ok(r.out.flags.includes("no fever") && r.out.flags.includes("Cough x 1/7"));
  r = run(URTI, "any fever or cough no");
  has(r.note, "no fever");
  has(r.note, "no cough"); // both denied: the cough line flips
  lacks(r.note, "Cough x 1/7");
  r = run(URTI, "any fever or cough? cough");
  has(r.note, "no fever"); // fever was never answered
  assert.deepEqual(r.out.flags, ["no fever"]);
  // round-6 rule: a combined line only flips when everything on it is covered
  r = run(GASTRO, "any nausea or vomiting no");
  assert.equal(r.note, r.base);
  assert.equal(r.out.qa.applied, 1);
  r = run(GASTRO, "any nausea or vomiting yes");
  assert.equal(r.note, r.base);
  assert.ok(r.out.flags.includes("no nausea/vomiting"));
  r = run(QDEN, "any vomiting or diarrhoea? no");
  assert.equal(r.note, r.base);
});

test("Q&A: unclear, long, contradictory or missing answers change nothing and are flagged", () => {
  const bad = [
    "any vomiting? not sure leh",
    "any vomiting? yes maybe",
    "any vomiting? yes no",
    "any vomiting? no yes",
    "any vomiting? yes but not today",
    "any vomiting? yes then it stopped",
    "any vomiting? yes I think maybe two days ago but then it went away and now ok",
    "any vomiting? yes the thing is my wife also said that last week I was eating at the hawker centre and the food tasted funny but I was fine after that and nothing else happened",
    "any vomiting? let me think",
    "any vomiting? ok",
    "any vomiting",
    "any vomiting any diarrhoea",
    "any vomiting? how many days?",
  ];
  for (const t of bad) {
    const r = run(QDEN, t);
    assert.equal(r.note, r.base, t);
    assert.ok(r.out.qa.flagged >= 1, t);
    assert.ok(r.out.flags.length >= 1, t + " should be marked amber");
  }
});

test("Q&A: unanswered questions change nothing, later answers still land", () => {
  const r = run(QDEN, "any fever any vomiting yes three times how many days two days any diarrhoea");
  has(r.note, "vomiting x 3, 2 days");
  has(r.note, "no fever"); // fever question had no answer
  has(r.note, "no diarrhoea"); // trailing question, no answer
  assert.ok(r.out.flags.includes("no fever"));
  assert.ok(r.out.flags.includes("no diarrhoea"));
  assert.match(r.out.summary, /Q&A: 2 applied, 2 flagged/);
});

test("Q&A: statements that are not answers keep round-6 behaviour", () => {
  let r = run(QDEN, "I vomit 3 times since yesterday");
  has(r.note, "vomiting x 3, 1 day");
  r = run(QDEN, "any fever? no. I vomit 3 times since yesterday");
  has(r.note, "no fever");
  has(r.note, "vomiting x 3, 1 day");
  r = run(QDEN, "any vomiting? I vomit 3 times since yesterday");
  has(r.note, "vomiting x 3, 1 day");
  assert.equal(r.out.qa.applied, 1);
  r = run(QDEN, "got diarrhoea got vomit");
  assert.equal(r.out.qa.pairs.length, 0);
  lacks(r.note, "no vomiting");
  lacks(r.note, "no diarrhoea");
  // denials by the patient are not questions: "don't have any X"
  r = run(URTI, "I don't have any fever. never had any cough. no any headache");
  has(r.note, "no fever");
  has(r.note, "no cough");
  assert.equal(r.out.qa.pairs.length, 0);
  // "got ... ah" at the end is a particle, not a question
  r = run(URTI, "I got fever since yesterday ah");
  has(r.note, "fever 1 day");
  assert.equal(r.out.qa.pairs.length, 0);
});

test("Q&A: 'no any X' right after a reply is the next question, not a denial", () => {
  const r = run(URTI, "any fever no any cough no any phlegm no");
  assert.equal(r.out.qa.pairs.length, 3);
  has(r.note, "no fever");
  has(r.note, "no cough");
});

test("Q&A: allergies and past history", () => {
  let r = run(URTI, "any drug allergy yes penicillin any history of asthma yes");
  has(r.note, "DA: penicillin");
  has(r.note, "PMH: asthma");
  r = run(URTI, "any allergies? no. any medical problems? no.");
  assert.equal(r.note, r.base);
  assert.equal(r.out.qa.applied, 2);
  // asking about history is not history
  r = run(URTI, "any history of hypertension? no");
  has(r.note, "PMH: NIL");
  r = run(URTI, "do you have any allergies yes");
  has(r.note, "DA: NIL");
  assert.ok(r.out.flags.includes("DA: NIL"), "bare yes: which drug? left for the doctor");
  r = run(URTI, "any history of hypertension? yes");
  has(r.note, "PMH: hypertension");
});

test("Q&A: scope and state rules still hold", () => {
  const r = run(GASTRO, "any bloody diarrhoea yes any high fever yes");
  has(r.note, "Advised to see doctor if high fever/bloody diarrhoea");
  has(r.note, "Imp:");
  // input state is never touched (run() checks), and a second fill from the same state is the same
  const parsed = TF.parseTemplate(URTI);
  const state = TF.defaultState(parsed);
  const a = TF.applyDictation(parsed, state, "any fever yes since yesterday");
  const b = TF.applyDictation(parsed, state, "any fever yes since yesterday");
  assert.deepEqual(a.state, b.state);
  assert.deepEqual(a.changes.map((c) => c.to), b.changes.map((c) => c.to));
});

test("Q&A: summary names applied and flagged pairs only when questions were found", () => {
  let r = run(URTI, "no fever. got cough");
  assert.equal(r.out.summary.indexOf("Q&A"), -1);
  assert.equal(r.out.qa.pairs.length, 0);
  r = run(URTI, "any fever yes any cough? hmm");
  assert.match(r.out.summary, /Q&A: 1 applied, 1 flagged/);
});
