// Round 4 widgets: medication mini-editor, live boxes on unticked lines,
// bare-label blanks, pick-one, Y/N, denial numbers, clock times, sides,
// and a/w details. Fictional mock lines only.
// Run: node --test templates-app/template-fill-round4.test.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const TF = require("./template-fill.js");

function parse1(text) {
  const parsed = TF.parseTemplate(text);
  return { parsed, line: parsed.lines[0], state: TF.defaultState(parsed) };
}
function fields(line, kind) {
  return line.segments.filter((s) => s.type === "field" && (!kind || s.kind === kind));
}
function render(p) {
  return TF.renderTemplate(p.parsed, p.state);
}
function set(p, field, v) {
  return TF.setFieldValue(p.parsed, p.state, field.id, v);
}

// (1) medication mini-editor
test("med line: dose, count, frequency and quantity are editable", () => {
  const p = parse1("Paracetamol 500mg 2 QDS-PRN x 30");
  const nums = fields(p.line, "number");
  assert.deepEqual(nums.map((f) => [f.label, f.prefill]), [["mg", "500"], ["each", "2"], ["x", "30"]]);
  const freq = fields(p.line, "freq")[0];
  assert.equal(freq.blankRaw, "QDS");
  assert.deepEqual(freq.options, TF.FREQ_OPTIONS);
  assert.equal(render(p), "Paracetamol 500mg 2 QDS-PRN x 30");
  set(p, nums[0], "1000");
  set(p, freq, "TDS");
  set(p, nums[2], "20");
  assert.equal(render(p), "Paracetamol 1000mg 2 TDS-PRN x 20");
});

test("med line: lower-case frequency keeps lower case; '3 times a day' is a number box", () => {
  const p = parse1("domperidone 1 tds x 20");
  set(p, fields(p.line, "freq")[0], "BD");
  assert.equal(render(p), "domperidone 1 bd x 20");
  const q = parse1("Acyclovir 400mg 3 times a day x 5 days");
  assert.deepEqual(fields(q.line, "number").map((f) => [f.label, f.prefill]), [["mg", "400"], ["times/day", "3"], ["x days", "5"]]);
  assert.equal(fields(q.line, "freq").length, 0);
});

test("med line: formulation in brackets, ranges and 'on' as a word are not boxes", () => {
  const p = parse1("Dimenate syrup (15mg/5ml) 4ml every 8 hours X 60");
  assert.deepEqual(fields(p.line, "number").map((f) => f.prefill), ["4", "60"]);
  assert.equal(TF._test.isMedLine("Not on NSAIDs/TCMs/new medications"), false);
  assert.equal(TF._test.isMedLine("Advised to take Panadol 500mg BD"), false);
  const r = parse1("oral bisacodyl (dulcolax) 1-2 ON x5");
  assert.equal(fields(r.line, "number").some((f) => f.prefill === "1" || f.prefill === "2"), false);
});

// (2) live boxes on unticked positive lines
test("duration box on an unticked positive re-ticks the line when typed", () => {
  const p = parse1("Diarrhea x 1/7");
  assert.equal(TF.fieldsLiveWhenUnticked(p.line), true);
  p.state.included[p.line.id] = false;
  assert.equal(render(p), "no diarrhea");
  assert.deepEqual(set(p, fields(p.line, "duration")[0], "3"), { ticked: true, lineId: p.line.id });
  assert.equal(render(p), "Diarrhea x 3/7");
});

test("denial lines never auto-tick and keep their own boxes hidden", () => {
  const p = parse1("no cough x ___/7");
  assert.equal(TF.fieldsLiveWhenUnticked(p.line), false);
  p.state.included[p.line.id] = false;
  assert.deepEqual(set(p, fields(p.line, "duration")[0], "3"), { ticked: false });
});

// (3) bare labels
test("bare Tmax / T / Temperature / RR / total times lines get a blank", () => {
  for (const [line, typed, want] of [
    ["Tmax", "38.5", "Tmax 38.5"],
    ["T", "37", "T 37"],
    ["Temperature", "36.8", "Temperature 36.8"],
    ["RR", "18", "RR 18"],
    ["-total times", "5", "-total times 5"],
    ["BP HR", null, "BP HR"],
  ]) {
    const p = parse1(line);
    assert.equal(render(p), line, "untouched " + line);
    const f = fields(p.line, "text");
    assert.ok(f.length >= 1, line);
    if (typed) set(p, f[0], typed);
    assert.equal(render(p), want, line);
  }
});

// (4) pick-one for A or B
test("'A or B' becomes a pick-one; untouched keeps both", () => {
  const p = parse1("-brown loose stools or watery stools, nil PR bleed");
  const pick = fields(p.line, "pick")[0];
  assert.deepEqual(pick.options, ["brown loose stools", "watery stools"]);
  assert.equal(render(p), "-brown loose stools or watery stools, nil PR bleed");
  set(p, pick, "watery stools");
  assert.equal(render(p), "-watery stools, nil PR bleed");
  set(p, pick, "");
  assert.equal(render(p), "-brown loose stools or watery stools, nil PR bleed");
});

test("'or' is left alone in denials, advice, lists of three and cut phrases", () => {
  for (const line of [
    "No fever or chills",
    "Advised to see doctor if new persistent or worsening symptoms",
    "Change in senses of hearing, smell or taste",
    "Breathlessness or difficulty in breathing",
    "Last serum creatinine or urine albumin:creatinine ratio :",
    "erythematous patch. no scales or central clearing",
    "Imp: MSK chest pain, either contusion or rib fracture extra words here and more",
  ]) {
    assert.equal(fields(parse1(line).line, "pick").length, 0, line);
  }
  assert.deepEqual(fields(parse1("Imp: MSK chest pain, either contusion or rib fracture").line, "pick")[0].options,
    ["contusion", "rib fracture"]);
});

// (5) Y/N
test("'X: Y/N' toggles to 'X: yes' / 'X: no'", () => {
  const p = parse1("Heat intolerance: Y/N");
  const yn = fields(p.line, "yn")[0];
  assert.equal(yn.label, "Heat intolerance");
  assert.equal(render(p), "Heat intolerance: Y/N");
  set(p, yn, "yes");
  assert.equal(render(p), "Heat intolerance: yes");
  set(p, yn, "no");
  assert.equal(render(p), "Heat intolerance: no");
  p.state.included[p.line.id] = false;
  set(p, yn, "yes");
  assert.equal(p.state.included[p.line.id], true, "answering an unticked Y/N ticks it");
});

// (6) denials with a number
test("negative line with a number: box edits the number, flip carries it", () => {
  const p = parse1("No positive COVID-19 PCR Swab test in the last 90days");
  assert.equal(p.line.polarity.kind, "negative");
  const n = fields(p.line, "number")[0];
  assert.equal(n.prefill, "90");
  set(p, n, "30");
  assert.equal(render(p), "No positive COVID-19 PCR Swab test in the last 30days");
  p.state.included[p.line.id] = false;
  assert.equal(render(p), "positive COVID-19 PCR Swab test in the last 30days");
});

test("history denial: untick + details writes 'Stem: details'; empty still omits", () => {
  const p = parse1("No travel history in the past 7 days");
  assert.equal(p.line.polarity.kind, "omit");
  p.state.included[p.line.id] = false;
  assert.equal(render(p), "");
  const d = TF.describeLine(p.line, p.state);
  assert.equal(d.showDetails, true);
  p.state.details[p.line.id] = "Bali, returned 3 days ago";
  assert.equal(render(p), "Travel history in the past 7 days: Bali, returned 3 days ago");
});

// (7) clock times
test("clock times become boxes, even after 'around'", () => {
  for (const [line, raw, typed, want] of [
    ["CTSP LOC at 1600hr", "1600", "1645", "CTSP LOC at 1645hr"],
    ["Given around 1555hr", "1555", "1610", "Given around 1610hr"],
    ["heads up around 8.15pm", "8.15pm", "9pm", "heads up around 9pm"],
  ]) {
    const p = parse1(line);
    const f = fields(p.line, "number").find((x) => x.clock);
    assert.ok(f, line);
    assert.equal(f.prefill, raw);
    set(p, f, typed);
    assert.equal(render(p), want);
  }
  assert.equal(fields(parse1("within 72 hours").line, "number").length, 0);
});

// (8) laterality
test("right/left/both becomes a side picker; the flip uses the picked side", () => {
  const p = parse1("c/o right/left/both ear tinnitus X /52");
  const side = fields(p.line, "pick")[0];
  assert.deepEqual(side.options, ["right", "left", "both"]);
  set(p, side, "left");
  assert.equal(render(p), "c/o left ear tinnitus X /52");
  p.state.included[p.line.id] = false;
  assert.equal(render(p), "no left ear tinnitus");
  assert.equal(TF.describeLine(p.line, p.state).label, "no left ear tinnitus");
});

// (9) a/w lines that used to be omit-only
test("a/w with a trailing descriptor flips to the clean symptom", () => {
  assert.equal(TF.classifyPolarity("a/w swelling, gradually worsening").flipped, "no swelling");
  assert.equal(TF.classifyPolarity("a/w itch , no pain").flipped, "no itch");
});

test("a/w lines that still cannot flip offer a details box that replaces the line", () => {
  const p = parse1("-a/w heartburn worse at night");
  assert.equal(p.line.polarity.kind, "omit");
  assert.equal(p.line.polarity.detailsMode, "replace");
  p.state.included[p.line.id] = false;
  assert.equal(render(p), "");
  p.state.details[p.line.id] = "heartburn after meals only";
  assert.equal(render(p), "-heartburn after meals only");
});

test("existing omit lines without a/w or history wording get no details box", () => {
  const p = parse1("symptomatic meds");
  p.state.included[p.line.id] = false;
  assert.equal(TF.describeLine(p.line, p.state).showDetails, false);
});

test("summarize counts pickers / freq / Y/N as widget fields", () => {
  const sum = TF.summarize(TF.parseTemplate("Tremor: Y/N\nOmeprazole 20mg BD x 20\nc/o right/left ear pain"));
  assert.equal(sum.widgetFields, 3);
});

test("untouched mixed round-4 template copies back exactly", () => {
  const body = [
    "Currently p/w:",
    "Cough x ___/7",
    "Tmax",
    "-total times",
    "-brown loose stools or watery stools, nil PR bleed",
    "Tremor: Y/N",
    "No travel history in the past 7 days",
    "Given around 1555hr",
    "c/o right/left/both ear tinnitus X /52",
    "a/w heartburn worse at night",
    "",
    "",
    "Plan:",
    "Omeprazole 20mg BD x 20",
    "Paracetamol 500mg 2 QDS-PRN x 30",
  ].join("\n");
  assert.equal(TF.roundTrips(body), true);
});
