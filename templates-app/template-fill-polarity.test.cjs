// Run from the repo root:
//   node --test templates-app/template-fill-polarity.test.cjs
// All templates here are fictional mock notes. No real patient data.
const test = require("node:test");
const assert = require("node:assert/strict");
const F = require("./template-fill.js");

function fill(body, tweak) {
  const parsed = F.parseTemplate(body);
  const state = F.defaultState(parsed);
  if (tweak) tweak(parsed, state);
  return { parsed, state, text: F.renderTemplate(parsed, state) };
}

function untick(body, match, details) {
  return fill(body, (p, state) => {
    const line = p.lines.find((l) => l.type === "item" && match.test(l.raw));
    assert.ok(line, "line not found: " + match);
    state.included[line.id] = false;
    if (details != null) state.details[line.id] = details;
  }).text;
}

function kindOf(body) {
  return F.classifyPolarity(body).kind;
}

function flipped(body) {
  return F.classifyPolarity(body).flipped;
}

test("untouched notes with mixed polarity lines still round-trip", () => {
  const body = [
    "c/o cough x ___/7",
    "a/w sore throat",
    "-No fever",
    "no pus discharge",
    "NKDA",
    "No PMHx",
    "alert, comfortable",
    "Plan:",
    "symptomatic meds",
  ].join("\n");
  assert.equal(F.roundTrips(body), true);
  assert.equal(fill(body).text, body);
});

test("positive a/w, c/o, with, w/ and associated-with negate when unticked", () => {
  assert.equal(flipped("a/w sore throat"), "no sore throat");
  assert.equal(untick("a/w sore throat", /a\/w sore/), "no sore throat");
  assert.equal(untick("A/w frequency, urgency and nocturia", /A\/w frequency/), "no frequency, urgency and nocturia");
  assert.equal(untick("c/o cough", /c\/o cough/), "no cough");
  assert.equal(untick("C/o rash over inner thighs x ___/52", /C\/o rash/), "no rash over inner thighs");
  assert.equal(untick("c/o Vaginal discharge X /7", /Vaginal discharge/), "no vaginal discharge");
  assert.equal(untick("with fever", /^with fever/), "no fever");
  assert.equal(untick("w/ fever", /^w\/ fever/), "no fever");
  assert.equal(untick("associated with itch and burning sensation", /associated with/), "no itch and burning sensation");
  assert.equal(untick("complains of headache", /complains/), "no headache");
  assert.equal(untick("-a/w suprapubic pain", /suprapubic/), "no suprapubic pain");
});

test("presenting symptom plus a duration becomes 'no <symptom>' and drops the duration", () => {
  assert.equal(untick("Fever x 2/7", /Fever/), "no fever");
  assert.equal(untick("Dysuria X/7", /Dysuria/), "no dysuria");
  assert.equal(untick("Cough x ___/7", /Cough x/), "no cough");
  assert.equal(untick("Epigastric discomfort x ___/7", /Epigastric/), "no epigastric discomfort");
  assert.equal(untick("bilateral itchy eye x ____/7", /bilateral itchy/), "no bilateral itchy eye");
  // Ticked, the duration field still works
  const { text } = fill("Cough x ___/7", (p, state) => {
    state.values[p.fields[0].id] = "3";
  });
  assert.equal(text, "Cough x 3/7");
});

test("short positive symptom phrases get a leading 'no'", () => {
  assert.equal(untick("itchy rash", /itchy rash/), "no itchy rash");
  assert.equal(untick("sore throat", /sore throat/), "no sore throat");
  assert.equal(untick("loose stools", /loose stools/), "no loose stools");
});

test("+ve / positive for flips to -ve / negative for, including mid-line", () => {
  assert.equal(untick("+ve for leukocytes and nitrites", /\+ve for/), "-ve for leukocytes and nitrites");
  assert.equal(
    untick("Urine dipstick +ve for leukocytes and nitrites and blood", /Urine dipstick/),
    "Urine dipstick -ve for leukocytes and nitrites and blood",
  );
  assert.equal(untick("positive for protein", /positive for/), "negative for protein");
});

test("negative symptom lines flip to the positive stem", () => {
  assert.equal(untick("no fever", /no fever/), "fever");
  assert.equal(untick("-No fever", /-No fever/), "fever");
  assert.equal(untick("no pus discharge", /no pus/), "pus discharge");
  assert.equal(untick("no nausea/vomiting", /no nausea/), "nausea/vomiting");
  assert.equal(untick("-No fever or chills", /fever or chills/), "fever or chills");
  assert.equal(untick("Nil radiation", /Nil radiation/), "radiation");
  assert.equal(untick("nil vagina itch/rashes", /nil vagina/), "vagina itch/rashes");
  assert.equal(untick("-ve for protein and glucose", /-ve for/), "+ve for protein and glucose");
  assert.equal(untick("no chest pain/SOB", /no chest/), "chest pain/SOB");
  assert.equal(untick("denies headache", /denies/), "headache");
});

test("unticked negative lines take a details box; details join the stem", () => {
  assert.equal(untick("no fever", /no fever/, "x 2 days, 38.5"), "fever x 2 days, 38.5");
  assert.equal(untick("-No fever", /-No fever/, "high grade, 39"), "fever high grade, 39");
  assert.equal(untick("no fever", /no fever/, "Fever x 2 days, 38.5"), "Fever x 2 days, 38.5");
  assert.equal(untick("no nausea/vomiting", /no nausea/, "twice this morning"), "nausea/vomiting twice this morning");
  assert.equal(untick("no pus discharge", /no pus/, "pus discharge, yellowish"), "pus discharge, yellowish");
});

test("allergy lines: ticked stay as written; unticked open a free-text box", () => {
  assert.equal(kindOf("NKDA"), "allergy");
  assert.equal(kindOf("No known drug allergies"), "allergy");
  assert.equal(kindOf("nil known drug allergies"), "allergy");
  assert.equal(kindOf("no known allergies"), "allergy");
  assert.equal(kindOf("Allergies:"), "allergy");
  assert.equal(kindOf("Drug allergies: ____"), "allergy");
  assert.equal(kindOf("NKDA / Allergies: ___"), "allergy");

  assert.equal(fill("NKDA").text, "NKDA");
  assert.equal(untick("NKDA", /^NKDA$/, "penicillin — rash"), "Drug allergies: penicillin — rash");
  assert.equal(untick("No known drug allergies", /No known drug/, "aspirin"), "Drug allergies: aspirin");
  assert.equal(untick("Allergies:", /Allergies:/, "ibuprofen"), "Allergies: ibuprofen");
  assert.equal(untick("NKDA / Allergies: ___", /NKDA \/ Allergies/, "amoxicillin"), "NKDA / Allergies: amoxicillin");
  assert.equal(untick("NKDA", /^NKDA$/), "Drug allergies:");
});

test("PMHx lines: ticked stay as written; unticked use the template's label", () => {
  assert.equal(kindOf("No PMHx"), "pmhx");
  assert.equal(kindOf("nil PMHx"), "pmhx");
  assert.equal(kindOf("no known PMHx"), "pmhx");
  assert.equal(kindOf("PMHx: ___"), "pmhx");
  assert.equal(kindOf("no past medical history"), "pmhx");

  assert.equal(fill("No PMHx").text, "No PMHx");
  assert.equal(untick("No PMHx", /No PMHx/, "asthma"), "PMHx: asthma");
  assert.equal(untick("nil PMHx", /nil PMHx/, "hypertension"), "PMHx: hypertension");
  assert.equal(untick("PMHx: ___", /PMHx:/, "T2DM"), "PMHx: T2DM");
  assert.equal(untick("no past medical history", /no past medical/, "IHD"), "Past medical history: IHD");
  assert.equal(untick("No PMHx", /No PMHx/), "PMHx:");
});

test("meds, social and family history keep omit behaviour, not a free-text flip", () => {
  const cases = [
    "Not on NSAIDs/TCMs/new medications",
    "no hx of heart dz",
    "not on nitrates",
    "Has not taken any medications thus far",
    "no new medications",
    "no new body products",
    "No family history of gastric or ovarian malignancy",
    "no family history of bleeding disorders",
    "No travel history",
    "No contact history",
    "no recent antibiotic use",
    "no recent urologic instrumentation",
    "no history of previous vaginitis",
    "no previous scopes",
    "sexually active",
  ];
  for (const line of cases) {
    assert.equal(kindOf(line), "omit", line);
    const body = "Plan:\n" + line + "\nMC";
    assert.equal(untick(body, new RegExp(line.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))), "Plan:\nMC");
  }
});

test("lines that cannot be safely negated fall back to omit", () => {
  const cases = [
    "alert, comfortable",
    "Temperature afebrile",
    "symptomatic meds",
    "MC",
    "advised on lifestyle changes - eat small regular meals",
    "Counselled that on average, patients will begin noting symptom relief",
    "Return if symptoms persist/worsen/new symptoms",
    "playing well",
    "eating and drinking well",
    "vaccinations up to date",
    "Photo Identity Verified",
    "Teleconsult started",
    "Limits of Teleconsult explained. Patient advised to monitor progress",
    "antifungal cream",
    "here for repeat meds viagra for erectile dysfunction",
    "Not much pain",
    "No relation to position",
    "no other sites of bleeding. no skin bruising. no epistaxis",
    "no symptoms of hyper/hypothyroidism: no hot/cold intolerance",
    "Not to take if BP <90/50 or >170/110",
    "went to beach over the weekend for 5 hours, minimal sunblock used",
  ];
  for (const line of cases) {
    assert.equal(kindOf(line), "omit", "should omit: " + line);
  }
  assert.equal(untick("alert, comfortable\nTemperature afebrile\nImp:", /Temperature/), "alert, comfortable\nImp:");
});

test("describeLine updates the visible label and hint", () => {
  const parsed = F.parseTemplate("a/w sore throat\nno fever\nNKDA\nalert, comfortable");
  const state = F.defaultState(parsed);
  const pos = parsed.lines.find((l) => /sore throat/.test(l.raw));
  const neg = parsed.lines.find((l) => /no fever/.test(l.raw));
  const allg = parsed.lines.find((l) => /NKDA/.test(l.raw));
  const exam = parsed.lines.find((l) => /alert/.test(l.raw));

  let d = F.describeLine(pos, state);
  assert.equal(d.kind, "positive");
  assert.match(d.hint, /no sore throat/);
  state.included[pos.id] = false;
  d = F.describeLine(pos, state);
  assert.equal(d.label, "no sore throat");
  assert.equal(d.rendered, "no sore throat");
  assert.equal(d.showDetails, false);

  d = F.describeLine(neg, state);
  assert.equal(d.kind, "negative");
  state.included[neg.id] = false;
  d = F.describeLine(neg, state);
  assert.equal(d.label, "fever");
  assert.equal(d.showDetails, true);
  state.details[neg.id] = "x 2 days, 38.5";
  d = F.describeLine(neg, state);
  assert.equal(d.label, "fever x 2 days, 38.5");

  state.included[allg.id] = false;
  d = F.describeLine(allg, state);
  assert.equal(d.kind, "allergy");
  assert.equal(d.showDetails, true);
  assert.equal(d.rendered, "Drug allergies:");

  state.included[exam.id] = false;
  d = F.describeLine(exam, state);
  assert.equal(d.kind, "omit");
  assert.equal(d.hint, "omit");
  assert.equal(d.rendered, null);
});

test("slash-option checkboxes are unchanged by polarity", () => {
  const body = "Caffeine/Smoking/Alcohol\nno fever";
  const { parsed, text } = fill(body, (p, state) => {
    const caf = p.lines.find((l) => l.type === "choice");
    for (const o of caf.options) {
      if (o.text === "Smoking") state.options[caf.id][o.id] = false;
    }
  });
  assert.equal(text, "Caffeine/Alcohol\nno fever");
  const caf = parsed.lines.find((l) => l.type === "choice");
  assert.equal(caf.polarity, undefined);
});

test("polarity flip of one line does not collapse neighbouring blank lines", () => {
  const body = "c/o cough\n\nno fever\n\nImp:";
  const text = untick(body, /no fever/);
  assert.equal(text, "c/o cough\n\nfever\n\nImp:");
});
