// Dictation additions: MC days, spaced BP, nocte, gout / eczema / heartburn,
// and a few more Singlish phrasings. Fictional templates only.
// Run: node --test templates-app/template-fill-speed.test.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const TF = require("./template-fill.js");

function fill(body, text) {
  const parsed = TF.parseTemplate(body);
  const state = TF.defaultState(parsed);
  return TF.applyDictation(parsed, state, text);
}

function note(body, text) {
  const parsed = TF.parseTemplate(body);
  const result = fill(body, text);
  return TF.renderTemplate(parsed, result.state);
}

test("spoken vitals, MC days, and nocte land in the matching boxes", () => {
  const body = [
    "Cough x 1/7",
    "a/w heartburn",
    "no gout",
    "BP 120/80",
    "HR 70",
    "SpO2 99",
    "MC for 1 day",
    "Plan:",
    "Zopiclone 7.5mg ON x 7",
  ].join("\n");
  const result = fill(body, "cough 3 days. got heartburn. gout. bp 128 76. heart rate 90. oxygen sat 97. MC for 2 days. zopiclone nocte for 5 days");
  const rendered = TF.renderTemplate(TF.parseTemplate(body), result.state);
  assert.match(rendered, /Cough x 3\/7/);
  assert.match(rendered, /a\/w heartburn/);
  assert.match(rendered, /^gout$/m);
  assert.match(rendered, /BP 128\/76/);
  assert.match(rendered, /HR 90/);
  assert.match(rendered, /SpO2 97/);
  assert.match(rendered, /MC for 2 day/);
  assert.match(rendered, /Zopiclone 7\.5mg nocte x 5/);
  assert.ok(result.changes.some((c) => c.why === "MC days"));
  assert.ok(result.changes.length >= 4);
});

test("UTI, eczema, nose block, and pee pain match template lines", () => {
  const body = [
    "a/w dysuria",
    "urinary frequency",
    "nose block",
    "eczema flare",
  ].join("\n");
  const rendered = note(body, "got uti. peeing a lot. nose block. eczema");
  assert.match(rendered, /dysuria/);
  assert.match(rendered, /urinary frequency/);
  assert.match(rendered, /nose block/);
  assert.match(rendered, /eczema flare/);
});

test("a question and a short answer still decide the line", () => {
  const body = "no heartburn\nno gout";
  const rendered = note(body, "any heartburn? yes. any gout? no");
  assert.match(rendered, /^heartburn$/m);
  assert.match(rendered, /no gout/);
});

test("MC wording without a certificate does not invent days", () => {
  const body = "Cough x 1/7\nMC for 1 day";
  const rendered = note(body, "cough for 4 days");
  assert.match(rendered, /Cough x 4\/7/);
  assert.match(rendered, /MC for 1 day/);
});
