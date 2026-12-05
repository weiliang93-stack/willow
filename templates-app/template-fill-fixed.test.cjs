// Round 8: teleconsult opening, red-flag advice, and limits-of-
// teleconsult lines are always included. Fictional mock lines only.
// Run: node --test templates-app/template-fill-fixed.test.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const TF = require("./template-fill.js");

function parse(text) {
  const parsed = TF.parseTemplate(text);
  return { parsed, state: TF.defaultState(parsed), lines: parsed.lines.filter((l) => l.type === "item") };
}
function render(p) {
  return TF.renderTemplate(p.parsed, p.state);
}

const OPENING = [
  "Photo Identity Verified",
  "Patient's current location confirmed",
  "Teleconsult started",
  "no fever",
  "Red flags and return advice given - see doctor if fever persistent, develop shortness of breath, develop new/worsening/persistent symptoms, feeling unwell",
  "Limits of Teleconsult explained. Patient advised to monitor progress, and to consult a doctor face to face should symptoms worsen or new symptoms develop. Patient understands.",
].join("\n");

test("isFixedLine matches the locked prefixes, case and punctuation insensitive", () => {
  const yes = [
    "Photo Identity Verified",
    "photo identity verified.",
    "PHOTO IDENTITY VERIFIED   ",
    "Patient's current location confirmed",
    "Patients current location confirmed (address, contact no. verified as per records)",
    "patient’s current location confirmed", // curly apostrophe
    "Current Location at home",
    "Current Location at home - address, contact no. verified as per records",
    "Current Location confirmed",
    "current location at home",
    "Teleconsult started",
    "teleconsult started.",
    "Red flags and return advice given - see doctor if fever persistent, develop shortness of breath",
    "RED FLAGS AND RETURN ADVICE GIVEN — return if unwell",
    "Limits of Teleconsult explained. Patient advised to monitor progress, and to consult a doctor face to face should symptoms worsen or new symptoms develop. Patient understands.",
    "limits of teleconsult explained",
    "Limits of Teleconsult explained with regards to physical examination of the eye. Patient advised to monitor progress.",
    "Limits of Teleconsult explained. Patient's mom advised to monitor progress, and to consult a doctor face to face should symptoms worsen or new symptoms develop. Patient's mom understands.",
  ];
  for (const t of yes) assert.equal(TF.isFixedLine(t), true, t);
  const no = [
    "",
    "no fever",
    "Photo taken",
    "Identity verified",
    "No red flags or significant injuries",
    "Migraine/Primary headache - no red flags",
    "Given red flag advice on anaphylaxis symptoms",
    "Advised to see doctor/ED if new/worsening/persistent symptoms, given red flag advice",
    "Given thorough return advice if symptoms persist/worsen",
    "Teleconsult ended",
    "To see doctor if symptoms persist/worsen/new symptoms for UFEME/Urine cultureLimits of Teleconsult explained. Patient advised to monitor progress.",
  ];
  for (const t of no) assert.equal(TF.isFixedLine(t), false, t);
});

test("Current Location at home / confirmed is the same locked opening line", () => {
  for (const line of [
    "Current Location at home",
    "Current Location at home - address, contact no. verified as per records",
    "Current Location confirmed",
  ]) {
    const p = parse("Photo Identity Verified\n" + line + "\nTeleconsult started\nno fever");
    const loc = p.lines.find((l) => /location/i.test(l.body));
    assert.equal(loc.fixed, true, line);
    p.state.included[loc.id] = false;
    const note = render(p);
    assert.ok(note.split("\n").includes(line), "stays in the note after a forced untick: " + line);
    const out = TF.applyDictation(p.parsed, TF.defaultState(p.parsed), "location not confirmed, not at home, teleconsult not started");
    const after = TF.renderTemplate(p.parsed, out.state);
    assert.ok(after.split("\n").includes(line), "survives dictation: " + line);
    assert.ok(after.split("\n").includes("Teleconsult started"));
    assert.equal(out.changes.some((c) => {
      const l = p.parsed.lines.find((x) => x.id === c.lineId);
      return l && l.fixed;
    }), false);
  }
});

test("parse marks only the locked lines as fixed; describeLine says always included", () => {
  const p = parse(OPENING);
  const kinds = p.lines.map((l) => [l.body.trim(), !!l.fixed, l.includable]);
  assert.deepEqual(kinds, [
    ["Photo Identity Verified", true, true],
    ["Patient's current location confirmed", true, true],
    ["Teleconsult started", true, true],
    ["no fever", false, true],
    ["Red flags and return advice given - see doctor if fever persistent, develop shortness of breath, develop new/worsening/persistent symptoms, feeling unwell", true, true],
    ["Limits of Teleconsult explained. Patient advised to monitor progress, and to consult a doctor face to face should symptoms worsen or new symptoms develop. Patient understands.", true, true],
  ]);
  for (const line of p.lines) {
    if (!line.fixed) continue;
    const d = TF.describeLine(line, p.state);
    assert.equal(d.kind, "fixed");
    assert.equal(d.hint, "always included");
    assert.equal(p.state.included[line.id], true);
  }
  const fever = p.lines.find((l) => /no fever/i.test(l.body));
  assert.equal(TF.describeLine(fever, p.state).kind, "negative");
});

test("an untouched note copies back identically, including trailing spaces", () => {
  const body = "Photo Identity Verified    \nPatient's current location confirmed   \nTeleconsult started  \nLimits of Teleconsult explained. Patient advised to monitor progress, and to consult a doctor face to face should symptoms worsen or new symptoms develop. Patient understands.\n";
  assert.equal(TF.roundTrips(body.replace(/\n$/, "")), true);
  const p = parse(body.replace(/\n$/, ""));
  assert.equal(render(p), body.replace(/\n$/, ""));
});

test("forcing an untick still writes the locked line, never the flipped or omitted form", () => {
  const p = parse(OPENING);
  for (const line of p.lines) {
    if (line.fixed) p.state.included[line.id] = false;
  }
  const note = render(p);
  const rows = note.split("\n");
  assert.ok(rows.includes("Photo Identity Verified"));
  assert.ok(rows.includes("Patient's current location confirmed"));
  assert.ok(rows.includes("Teleconsult started"));
  assert.ok(rows.some((l) => /^Red flags and return advice given/.test(l)));
  assert.ok(rows.some((l) => /^Limits of Teleconsult explained/.test(l)));
  // included flags are forced back on
  for (const line of p.lines) {
    if (line.fixed) assert.equal(p.state.included[line.id], true);
  }
  // the non-fixed fever line can still be omitted / flipped
  const fever = p.lines.find((l) => /no fever/i.test(l.body));
  p.state.included[fever.id] = false;
  assert.equal(render(p).split("\n").includes("fever"), true);
  assert.equal(render(p).split("\n").includes("no fever"), false);
});

test("dictation cannot untick or rewrite locked lines, even with matching symptom words", () => {
  const p = parse(OPENING);
  const before = render(p);
  const out = TF.applyDictation(p.parsed, p.state, "no photo identity verified, location not confirmed, teleconsult not started. no fever, no shortness of breath, feeling unwell, symptoms worsen, new symptoms develop. patient does not understand. no red flags, no return advice.");
  const note = TF.renderTemplate(p.parsed, out.state);
  assert.ok(note.includes("Photo Identity Verified"));
  assert.ok(note.includes("Patient's current location confirmed"));
  assert.ok(note.includes("Teleconsult started"));
  assert.ok(/Red flags and return advice given - see doctor if fever persistent/.test(note));
  assert.ok(/Limits of Teleconsult explained\. Patient advised to monitor progress/.test(note));
  // the ordinary denial can still flip
  assert.ok(note.split("\n").includes("fever") || note.split("\n").includes("no fever"));
  assert.equal(out.changes.some((c) => {
    const line = p.parsed.lines.find((l) => l.id === c.lineId);
    return line && line.fixed;
  }), false, "no change records on fixed lines");
  // a second fill from the same input state is identical, and input was not mutated
  assert.equal(render(p), before);
});

test("blanks inside a locked line stay editable and the line stays in the note", () => {
  const body = "Limits of Teleconsult explained. Review in ___ days. Patient understands.";
  const p = parse(body);
  assert.equal(p.lines[0].fixed, true);
  const field = p.lines[0].segments.find((s) => s.type === "field");
  assert.ok(field, "the blank is still a field");
  assert.equal(render(p), body);
  p.state.values[field.id] = "3";
  assert.match(render(p), /Review in 3 days/);
  p.state.included[p.lines[0].id] = false;
  assert.match(render(p), /Review in 3 days/);
});
