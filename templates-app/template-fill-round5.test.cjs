// Round 5: normal-vital lines ("Temperature afebrile") take a value
// box when unticked. Fictional mock lines only.
// Run: node --test templates-app/template-fill-round5.test.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const TF = require("./template-fill.js");

function parse1(text) {
  const parsed = TF.parseTemplate(text);
  return { parsed, line: parsed.lines[0], state: TF.defaultState(parsed) };
}
function render(p) {
  return TF.renderTemplate(p.parsed, p.state);
}
function untick(p) {
  p.state.included[p.line.id] = false;
}

test("Temperature afebrile: untouched copies back; empty untick omits; typed value writes Temperature 38.2", () => {
  const p = parse1("Temperature afebrile");
  assert.equal(p.line.polarity.kind, "omit");
  assert.equal(p.line.polarity.detailsMode, "vital");
  assert.equal(p.line.polarity.label, "Temperature");
  assert.equal(render(p), "Temperature afebrile");
  assert.equal(TF.roundTrips("Temperature afebrile"), true);
  untick(p);
  assert.equal(render(p), "");
  const empty = TF.describeLine(p.line, p.state);
  assert.equal(empty.showDetails, true);
  assert.equal(empty.detailsKind, "vital");
  assert.equal(empty.detailsPlaceholder, "e.g. 38.2");
  assert.equal(empty.rendered, null);
  p.state.details[p.line.id] = "38.2";
  assert.equal(render(p), "Temperature 38.2");
  assert.equal(TF.describeLine(p.line, p.state).label, "Temperature 38.2");
  assert.equal(p.state.included[p.line.id], false, "typing must not re-tick");
});

test("label wording is kept: Temp / T / Temperature, and bare afebrile becomes Temperature", () => {
  const cases = [
    ["Temp: afebrile", "Temp 38.2"],
    ["T afebrile", "T 38.2"],
    ["Temperature normal", "Temperature 38.2"],
    ["Temperature Afebrile", "Temperature 38.2"],
    ["afebrile", "Temperature 38.2"],
    ["Afebrile", "Temperature 38.2"],
    ["apyrexial", "Temperature 38.2"],
    ["T afebrile according to patient", "T 38.2"],
    ["Temperature afebrile (According to patient)", "Temperature 38.2"],
    ["afebrile according to patient", "Temperature 38.2"],
    ["Temperature afebrile 36.8", "Temperature 38.2"],
    ["Temperature afebrile T36.2", "Temperature 38.2"],
  ];
  for (const [raw, want] of cases) {
    const p = parse1(raw);
    assert.equal(render(p), raw, "untouched " + raw);
    untick(p);
    assert.equal(render(p), "", "empty omits: " + raw);
    p.state.details[p.line.id] = "38.2";
    assert.equal(render(p), want, raw);
  }
});

test("typing the full phrase 'Temperature 38.2' still writes it once", () => {
  const p = parse1("Temperature afebrile");
  untick(p);
  p.state.details[p.line.id] = "Temperature 38.2";
  assert.equal(render(p), "Temperature 38.2");
});

test("compound exam lines that mention afebrile stay omit-only", () => {
  for (const raw of [
    "afebrile, non toxic",
    "alert well comfortable T afebrile",
    "non-toxic, afebrile",
    "alert, comfortable, non-toxic, afebrile",
  ]) {
    const v = TF._test.classifyNormalVital(raw);
    assert.equal(v, null, raw);
    const p = parse1(raw);
    assert.equal(p.line.polarity.detailsMode, undefined, raw);
    untick(p);
    p.state.details[p.line.id] = "38.2";
    assert.equal(render(p), "", raw);
  }
});

test("other short normal vitals take a value box on untick", () => {
  const cases = [
    ["HR regular", "HR 110"],
    ["Heart rate normal", "Heart rate 110"],
    ["Pulse regular", "Pulse 110"],
    ["normotensive", "BP 150/90"],
    ["BP normal", "BP 150/90"],
    ["Blood pressure stable", "Blood pressure 150/90"],
    ["RR normal", "RR 24"],
    ["SpO2 normal", "SpO2 94%"],
    ["Sats normal", "Sats 94%"],
    ["pain score 0", "pain score 6"],
    ["Pain score 0/10", "Pain score 6/10"],
    ["HGT normal", "HGT 12.0"],
    ["Weight normal", "Weight 72"],
  ];
  for (const [raw, want] of cases) {
    const p = parse1(raw);
    assert.equal(p.line.polarity.detailsMode, "vital", raw);
    assert.equal(render(p), raw, "untouched " + raw);
    untick(p);
    assert.equal(render(p), "");
    const typed = want.replace(/^(?:BP|HR|Heart rate|Pulse|RR|SpO2|Sats|pain score|Pain score|HGT|Weight|Blood pressure)\s+/i, "").replace(/%$/, "").replace(/\/10$/, "");
    p.state.details[p.line.id] = typed;
    assert.equal(render(p), want, raw);
  }
});

test("Pain score /10 is a blank, not a flipped symptom", () => {
  const p = parse1("Pain score /10");
  assert.equal(p.line.polarity.kind, "omit");
  assert.equal(render(p), "Pain score /10");
  const field = p.parsed.fields[0];
  assert.ok(field);
  p.state.values[field.id] = "4";
  assert.equal(render(p), "Pain score 4/10");
  untick(p);
  assert.equal(render(p), "");
});

test("existing number boxes on measured vitals are unchanged", () => {
  assert.equal(TF._test.classifyNormalVital("T 36.5"), null);
  assert.equal(TF._test.classifyNormalVital("Temperature 37.5"), null);
  assert.equal(TF._test.classifyNormalVital("BP 130/80"), null);
  assert.equal(TF._test.classifyNormalVital("SpO2 96% on room air. HR"), null);
  const p = parse1("T 36.5");
  const n = p.line.segments.find((s) => s.kind === "number");
  assert.equal(n.prefill, "36.5");
  TF.setFieldValue(p.parsed, p.state, n.id, "38.2");
  assert.equal(render(p), "T 38.2");
});

test("Temperature afebrile T36.2: ticked number box still edits in place; untick uses the vital box, not afebrile + number", () => {
  const p = parse1("Temperature afebrile T36.2");
  const n = p.line.segments.find((s) => s.kind === "number");
  assert.ok(n);
  TF.setFieldValue(p.parsed, p.state, n.id, "36.4");
  assert.equal(render(p), "Temperature afebrile T36.4");
  untick(p);
  // Editing the in-line number must not tick the line back to "afebrile".
  const res = TF.setFieldValue(p.parsed, p.state, n.id, "38.2");
  assert.equal(res.ticked, false);
  assert.equal(p.state.included[p.line.id], false);
  p.state.details[p.line.id] = "38.2";
  assert.equal(render(p), "Temperature 38.2");
});

test("describeLine advertises the box while the line is still ticked", () => {
  const p = parse1("Temperature afebrile");
  const d = TF.describeLine(p.line, p.state);
  assert.match(d.hint, /untick to type the temperature/);
  assert.equal(d.showDetails, false);
});

test("a gastroenteritis-like body with Temperature afebrile still round-trips, and typing a temp keeps neighbouring lines", () => {
  const body = [
    "Diarrhea x 1/7",
    "-total times 4",
    "O/E:",
    "Alert, comfortable, Non-toxic",
    "Temperature afebrile (According to patient)",
    "Imp:",
    "Gastroenteritis",
  ].join("\n");
  assert.equal(TF.roundTrips(body), true);
  const parsed = TF.parseTemplate(body);
  const state = TF.defaultState(parsed);
  const line = parsed.lines.find((l) => /Temperature afebrile/.test(l.body));
  state.included[line.id] = false;
  state.details[line.id] = "38.2";
  assert.equal(
    TF.renderTemplate(parsed, state),
    [
      "Diarrhea x 1/7",
      "-total times 4",
      "O/E:",
      "Alert, comfortable, Non-toxic",
      "Temperature 38.2",
      "Imp:",
      "Gastroenteritis",
    ].join("\n"),
  );
});
