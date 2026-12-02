// Number boxes (round 3): quantities inside a line get an inline box that
// works ticked or unticked. Run: node --test templates-app/template-fill-numbers.test.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const TF = require("./template-fill.js");

const GASTRO = [
  "Photo Identity Verified   ",
  "DA: NIL  ",
  "PMHx: NIL  ",
  "Not pregnant/breastfeeding  ",
  "Diarrhea x 1/7   ",
  "-total times 4   ",
  "-brown loose stools or watery stools, nil PR bleed   ",
  "-no nausea/vomiting   ",
  "-still able to tolerate well orally   ",
  "-No fever   ",
  "O/E:   ",
  "Alert, comfortable, Non-toxic   ",
  "Temperature afebrile (According to patient)   ",
  "Imp:   ",
  "Gastroenteritis   ",
].join("\n");

function find(parsed, re) {
  return parsed.lines.find((l) => l.type === "item" && re.test(l.body));
}
function numbersOf(line) {
  return line.segments.filter((s) => s.kind === "number");
}
function tokens(text) {
  return TF._test.findNumberTokens(text).map((t) => text.slice(t.start, t.end));
}

test("gastroenteritis: untouched template still copies back exactly", () => {
  assert.equal(TF.roundTrips(GASTRO), true);
  const parsed = TF.parseTemplate(GASTRO);
  const state = TF.defaultState(parsed);
  assert.equal(TF.renderTemplate(parsed, state), GASTRO.replace(/\n+$/, ""));
});

test("gastroenteritis: 'total times 4' has a number box, ticked default 4", () => {
  const parsed = TF.parseTemplate(GASTRO);
  const line = find(parsed, /total times 4/);
  const nums = numbersOf(line);
  assert.equal(nums.length, 1);
  assert.equal(nums[0].prefill, "4");
  const state = TF.defaultState(parsed);
  const desc = TF.describeLine(line, state);
  assert.equal(desc.numbers.length, 1);
  assert.equal(desc.numbers[0].value, "4");
});

test("gastroenteritis: ticked, editing the number writes it in place", () => {
  const parsed = TF.parseTemplate(GASTRO);
  const line = find(parsed, /total times 4/);
  const state = TF.defaultState(parsed);
  TF.setFieldValue(parsed, state, numbersOf(line)[0].id, "6");
  const out = TF.renderTemplate(parsed, state).split("\n");
  assert.ok(out.includes("-total times 6   "), out.join("|"));
  assert.equal(TF.describeLine(line, state).label, "total times 6");
});

test("gastroenteritis: unticked drops the line, and typing a number ticks it back with that number", () => {
  const parsed = TF.parseTemplate(GASTRO);
  const line = find(parsed, /total times 4/);
  const state = TF.defaultState(parsed);
  state.included[line.id] = false;
  assert.equal(TF.renderTemplate(parsed, state).includes("total times"), false);
  const desc = TF.describeLine(line, state);
  assert.equal(desc.numbers.length, 1, "the box is still offered while unticked");
  const res = TF.setFieldValue(parsed, state, desc.numbers[0].id, "6");
  assert.deepEqual(res, { ticked: true, lineId: line.id });
  assert.equal(state.included[line.id], true);
  assert.ok(TF.renderTemplate(parsed, state).includes("-total times 6"));
});

test("clearing a number box falls back to the template's own number", () => {
  const parsed = TF.parseTemplate(GASTRO);
  const line = find(parsed, /total times 4/);
  const state = TF.defaultState(parsed);
  TF.setFieldValue(parsed, state, numbersOf(line)[0].id, "6");
  TF.setFieldValue(parsed, state, numbersOf(line)[0].id, "  ");
  assert.equal(TF.renderTemplate(parsed, state), GASTRO.replace(/\n+$/, ""));
});

test("setFieldValue on a ticked line, or with an empty value, never changes the tick", () => {
  const parsed = TF.parseTemplate(GASTRO);
  const line = find(parsed, /total times 4/);
  const state = TF.defaultState(parsed);
  assert.deepEqual(TF.setFieldValue(parsed, state, numbersOf(line)[0].id, "5"), { ticked: false });
  state.included[line.id] = false;
  assert.deepEqual(TF.setFieldValue(parsed, state, numbersOf(line)[0].id, ""), { ticked: false });
  assert.equal(state.included[line.id], false);
});

test("typing the same number as the template into an unticked line still includes it", () => {
  const parsed = TF.parseTemplate("-total times 4");
  const line = find(parsed, /total times/);
  const state = TF.defaultState(parsed);
  state.included[line.id] = false;
  TF.setFieldValue(parsed, state, numbersOf(line)[0].id, "4");
  assert.equal(TF.renderTemplate(parsed, state), "-total times 4");
});

test("quantity patterns that become boxes", () => {
  assert.deepEqual(tokens("total times 4"), ["4"]);
  assert.deepEqual(tokens("BO 4 times"), ["4"]);
  assert.deepEqual(tokens("x3 episodes"), ["3"]);
  assert.deepEqual(tokens("nausea/vomiting X 3 wat"), ["3"]);
  assert.deepEqual(tokens("c/o nausea and vomiting x 2"), ["2"]);
  assert.deepEqual(tokens("a/w fever Tmax 38"), ["38"]);
  assert.deepEqual(tokens("Temperature 37.5"), ["37.5"]);
  assert.deepEqual(tokens("T36.2"), ["36.2"]);
  assert.deepEqual(tokens("RR 16"), ["16"]);
  assert.deepEqual(tokens("BP 130/80"), ["130/80"]);
  assert.deepEqual(tokens("Weight 84kg Height 155cm BMI 35"), ["84", "155", "35"]);
  assert.deepEqual(tokens("left ankle inversion injury 2 days ago"), ["2"]);
  assert.deepEqual(tokens("cough for the past 3 days"), ["3"]);
  assert.deepEqual(tokens("sputum for 3 days"), ["3"]);
  assert.deepEqual(tokens("MC for 10 days"), ["10"]);
  assert.deepEqual(tokens("Naproxen 275mg 2 BD-PRN x 20"), ["20"]);
  assert.deepEqual(tokens("Acyclovir 400mg 3 times a day x 5 days"), ["5"]);
});

test("numbers that are not the doctor's to type are left alone", () => {
  assert.deepEqual(tokens("advised to avoid dairy for the next 2-3 days"), []);
  assert.deepEqual(tokens("5th metatarsal tenderness"), []);
  assert.deepEqual(tokens("GCS 15"), []);
  assert.deepEqual(tokens("Moving all 4 limbs"), []);
  assert.deepEqual(tokens("COVID-19 swab"), []);
  assert.deepEqual(tokens("T2DM, HS1S2 regular"), []);
  assert.deepEqual(tokens("temperature of > 37.5oC"), []);
  assert.deepEqual(tokens("less than 2 episodes in past 6 months"), []);
  assert.deepEqual(tokens("up to 4 times daily"), []);
  assert.deepEqual(tokens("1-2 drops 3 times a day"), []);
  assert.deepEqual(tokens("Target BMI 18.5-23"), []);
  assert.deepEqual(tokens("Diarrhea x 1/7"), [], "durations stay duration fields");
});

test("duration fields are unchanged and a number box can sit beside one", () => {
  const parsed = TF.parseTemplate("Fever x ___/7, Tmax 38");
  const line = parsed.lines[0];
  assert.equal(line.segments.filter((s) => s.kind === "duration").length, 1);
  assert.equal(numbersOf(line).length, 1);
  const state = TF.defaultState(parsed);
  const dur = line.segments.find((s) => s.kind === "duration");
  state.values[dur.id] = "2";
  state.values[numbersOf(line)[0].id] = "39";
  assert.equal(TF.renderTemplate(parsed, state), "Fever x 2/7, Tmax 39");
});

test("a positive line with a quantity unticks to a clean negative", () => {
  const cases = [
    ["a/w fever Tmax 38", "no fever"],
    ["c/o nausea and vomiting x 2", "no nausea and vomiting"],
    ["Left breast pain x 1 year", "no left breast pain"],
    ["c/o epistaxis 1 episode last night", "no epistaxis"],
    ["c/o low mood for past 6 months", "no low mood"],
  ];
  for (const [raw, want] of cases) {
    const pol = TF.classifyPolarity(raw);
    assert.equal(pol.kind, "positive", raw);
    assert.equal(pol.flipped, want, raw);
  }
});

test("unticked positive with a quantity: negative written, typing the number brings the positive back", () => {
  const parsed = TF.parseTemplate("a/w fever Tmax 38\nPlan:");
  const line = parsed.lines[0];
  const state = TF.defaultState(parsed);
  state.included[line.id] = false;
  assert.equal(TF.renderTemplate(parsed, state), "no fever\nPlan:");
  TF.setFieldValue(parsed, state, numbersOf(line)[0].id, "39");
  assert.equal(TF.renderTemplate(parsed, state), "a/w fever Tmax 39\nPlan:");
});

test("allergy and PMHx lines get no number boxes; denials do (round 4)", () => {
  const parsed = TF.parseTemplate("No fever for the past 3 days\nNo PMHx\nNKDA\nno cough x 2");
  assert.equal(numbersOf(parsed.lines[0]).length, 1, "denial with a quantity gets a box");
  assert.equal(numbersOf(parsed.lines[1]).length, 0);
  assert.equal(numbersOf(parsed.lines[2]).length, 0);
});

test("choice option lists never get number boxes", () => {
  const parsed = TF.parseTemplate("Fever x 2/Cough x 3/Rash");
  const choice = parsed.lines[0];
  assert.equal(choice.type, "choice");
  for (const o of choice.options) assert.equal(o.segments.some((s) => s.kind === "number"), false);
});

test("at most three boxes per line", () => {
  const parsed = TF.parseTemplate("RR 16 HR 80 SpO2 96 BMI 30");
  assert.equal(numbersOf(parsed.lines[0]).length, 3);
});

test("summarize counts number boxes separately from text fields", () => {
  const sum = TF.summarize(TF.parseTemplate("-total times 4\nT 36.5\nName: ___"));
  assert.equal(sum.numberFields, 2);
  assert.equal(sum.textFields, 1);
});

test("polarity hygiene: findings and already-negative phrases are omitted, not given a 'no'", () => {
  const omitted = [
    "neck ROM full, pain free",
    "cornea clear, no gross corneal lesion",
    "Imp: functional constipation",
    "constipation improved",
    "some pain and swelling",
    "Diarrhoea: Y/N",
    "abdomen soft, non-tender",
    "a/w heartburn worse at night",
  ];
  for (const raw of omitted) assert.equal(TF.classifyPolarity(raw).kind, "omit", raw);
  // Real symptom lines still flip, including comma lists.
  assert.equal(TF.classifyPolarity("a/w sore throat").flipped, "no sore throat");
  assert.equal(TF.classifyPolarity("c/o frequency, urgency and nocturia").flipped, "no frequency, urgency and nocturia");
  assert.equal(TF.classifyPolarity("mild swelling of elbow").flipped, "no mild swelling of elbow");
});

test("every number box is invisible in an untouched note (idempotent copy-back)", () => {
  const body = [
    "Currently p/w:",
    "Cough X/7",
    "a/w fever Tmax 38",
    "-total times 4",
    "O/E:",
    "T 36.5",
    "BP 130/80",
    "RR 16",
    "Plan:",
    "MC for 10 days",
    "Omeprazole 20mg BD x 20",
    "",
    "",
    "Advised regular hydration.",
  ].join("\n");
  assert.equal(TF.roundTrips(body), true);
  const parsed = TF.parseTemplate(body);
  const state = TF.defaultState(parsed);
  const qty = numbersOf(find(parsed, /Omeprazole/)).find((f) => f.label === "x");
  TF.setFieldValue(parsed, state, qty.id, "30");
  assert.ok(TF.renderTemplate(parsed, state).includes("Omeprazole 20mg BD x 30"));
});

test("BP, vitals and dose-per-unit slashes are not option lists", () => {
  for (const body of [
    "BP 110/72 HR 93 SpO2 98% RA",
    "BP 130/79",
    "Loperamide syrup (1mg/5ml) 10ml TDS X 90",
    "Paracetamol 10mg/kg to 15mg/kg per dose Q4-6hrly",
  ]) {
    const parsed = TF.parseTemplate(body);
    assert.equal(parsed.lines[0].type, "item", body);
    assert.equal(TF.roundTrips(body), true, body);
  }
  const vit = TF.parseTemplate("BP 110/72 HR 93 SpO2 98% RA");
  assert.deepEqual(numbersOf(vit.lines[0]).map((f) => f.prefill), ["110/72", "93", "98"]);
  const state = TF.defaultState(vit);
  TF.setFieldValue(vit, state, numbersOf(vit.lines[0])[0].id, "125/80");
  assert.equal(TF.renderTemplate(vit, state), "BP 125/80 HR 93 SpO2 98% RA");
});

test("real option lists still split", () => {
  const parsed = TF.parseTemplate("Caffeine/Smoking/Alcohol\nMissed meals/Irregular meals");
  assert.equal(parsed.lines[0].type, "choice");
  assert.equal(parsed.lines[1].type, "choice");
});
