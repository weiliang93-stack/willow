// Search, MC dates, snippets, picks, complaint append, diffs, dictation undo.
// Fictional template titles only. Run: node --test templates-app/consult-speed.test.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const Speed = require("./consult-speed.js");
const TF = require("./template-fill.js");

const LIBRARY = [
  { id: "1", title: "Upper Respiratory Tract Infection", category: "ENT" },
  { id: "2", title: "Acute Gastroenteritis", category: "Abdomen" },
  { id: "3", title: "Urinary Tract Infection", category: "Uro/Gynae" },
  { id: "4", title: "Hyperlipidemia", category: "Chronic Conditions Follow-up" },
  { id: "5", title: "Diabetes Mellitus", category: "Chronic Conditions Follow-up" },
  { id: "6", title: "Hypertension", category: "Chronic Conditions Follow-up" },
  { id: "7", title: "Gastro-oesophageal Reflux", category: "Abdomen" },
  { id: "8", title: "Atopic Eczema", category: "Dermatology" },
  { id: "9", title: "Gout", category: "MSK/Ortho" },
  { id: "10", title: "Medical Certificate", category: "General" },
  { id: "11", title: "Memo", category: "General" },
  { id: "12", title: "Specialist Referral", category: "General" },
  { id: "13", title: "Tension Headache", category: "Neuro" },
];

function titles(q) {
  return Speed.searchTemplates(LIBRARY, q).map((h) => h.template.title);
}

test("shorthand search finds the consult a GP would mean", () => {
  assert.equal(titles("URTI")[0], "Upper Respiratory Tract Infection");
  assert.equal(titles("AGE")[0], "Acute Gastroenteritis");
  assert.equal(titles("UTI")[0], "Urinary Tract Infection");
  assert.equal(titles("HLD")[0], "Hyperlipidemia");
  assert.equal(titles("DM")[0], "Diabetes Mellitus");
  assert.equal(titles("HTN")[0], "Hypertension");
  assert.equal(titles("GORD")[0], "Gastro-oesophageal Reflux");
  assert.equal(titles("eczema")[0], "Atopic Eczema");
  assert.equal(titles("gout")[0], "Gout");
  assert.equal(titles("MC")[0], "Medical Certificate");
  assert.equal(titles("memo")[0], "Memo");
  assert.equal(titles("referral")[0], "Specialist Referral");
});

test("acronym and fuzzy match rank the exact title first", () => {
  assert.equal(Speed.acronym("Upper Respiratory Tract Infection"), "urti");
  assert.equal(titles("urti")[0], "Upper Respiratory Tract Infection");
  const fuzzy = titles("gastroentritis");
  assert.equal(fuzzy[0], "Acute Gastroenteritis");
  const exact = Speed.searchTemplates(
    [{ id: "a", title: "Gout", category: "MSK" }, { id: "b", title: "Gouty arthritis flare", category: "MSK" }],
    "gout",
  );
  assert.equal(exact[0].template.title, "Gout");
  assert.ok(exact[0].score > exact[1].score);
});

test("a short fragment does not pull in unrelated templates via alias substrings", () => {
  const re = titles("re");
  assert.equal(re.includes("Gout"), false);
  assert.equal(re.includes("Tension Headache"), false);
  assert.equal(re.includes("Upper Respiratory Tract Infection"), true);
  assert.equal(titles("cold")[0], "Upper Respiratory Tract Infection");
  assert.equal(titles("headache")[0], "Tension Headache");
  assert.equal(titles("").length, LIBRARY.length);
});

test("highlight marks the typed shortcut or the phrase it expanded to", () => {
  const typed = Speed.highlightHtml("Medical Certificate", "MC");
  assert.match(typed, /<mark>Medical Certificate<\/mark>/);
  const phrase = Speed.highlightHtml("Upper Respiratory Tract Infection", "URTI");
  assert.match(phrase, /<mark>Upper Respiratory<\/mark>/);
  assert.equal(Speed.highlightHtml("A & B", ""), "A &amp; B");
});

test("MC dates are inclusive Singapore civil days", () => {
  assert.equal(Speed.mcPhrase(2, "2026-12-12"), "2 days MC from 12 Dec 2026 to 13 Dec 2026");
  assert.equal(Speed.mcPhrase(1, "2026-12-12"), "1 day MC on 12 Dec 2026");
  assert.equal(Speed.mcPhrase(3, "2026-01-31"), "3 days MC from 31 Jan 2026 to 2 Feb 2026");
  // 12 Dec 2026 16:30 UTC is 13 Dec 00:30 in Singapore (UTC+8).
  assert.equal(
    Speed.mcPhrase(2, new Date("2026-12-12T16:30:00.000Z")),
    "2 days MC from 13 Dec 2026 to 14 Dec 2026",
  );
  assert.equal(
    Speed.mcPhrase(2, new Date("2026-12-12T15:30:00.000Z")),
    "2 days MC from 12 Dec 2026 to 13 Dec 2026",
  );
  assert.equal(Speed.mcPhrase(0, "2026-12-12"), "");
  assert.equal(Speed.mcPhrase(2, "not-a-date"), "");
});

test("duration chips map days onto /7 and a week onto /52", () => {
  assert.equal(Speed.durationChipValue("1d", "7"), "1");
  assert.equal(Speed.durationChipValue("2d", "7"), "2");
  assert.equal(Speed.durationChipValue("3d", "7"), "3");
  assert.equal(Speed.durationChipValue("1w", "7"), "7");
  assert.equal(Speed.durationChipValue("1w", "52"), "1");
  assert.equal(Speed.durationChipValue("2d", "52"), null);
  assert.equal(Speed.durationChipValue("1d", "12"), null);
});

test("snippets insert once and leave the rest of the note", () => {
  const note = "Cough x 2/7\nno fever";
  const once = Speed.insertSnippet(note, "NKDA");
  assert.equal(once, "Cough x 2/7\nno fever\nNKDA");
  assert.equal(Speed.insertSnippet(once, "NKDA"), once);
  assert.equal(Speed.insertSnippet("Fit to return to work.", "Fit to return to work."), "Fit to return to work.");
  assert.equal(Speed.SNIPPETS.map((s) => s.id).join(","), "safetynet,fitwork,fitschool,nkda,nopmhx");
});

test("inline slash picks replace one group and leave doses alone", () => {
  const text = "mucus clear / turbid\nseverity mild / moderate / severe\nBP 120/80\nc/o cough";
  const picks = Speed.scanQuickPicks(text);
  assert.deepEqual(picks.map((p) => p.raw), ["clear / turbid", "mild / moderate / severe"]);
  const next = Speed.applyQuickPicks(text, [
    { raw: "clear / turbid", nth: 0, choice: "turbid" },
    { raw: "mild / moderate / severe", nth: 0, choice: "moderate" },
  ]);
  assert.equal(next, "mucus turbid\nseverity moderate\nBP 120/80\nc/o cough");
  assert.equal(Speed.applyQuickPicks(text, []), text);
  assert.equal(Speed.isExclusiveChoice(["Caffeine", "Smoking", "Alcohol"]), false);
  assert.equal(Speed.isExclusiveChoice(["mild", "moderate", "severe"]), true);
  assert.equal(Speed.isExclusiveChoice(["L", "R", "bilateral"]), true);
});

test("a second complaint appends history and plan without dropping filled lines", () => {
  const base = [
    "Cough x 2/7",
    "no fever",
    "O/E:",
    "Alert, comfortable",
    "Imp:",
    "URTI",
    "Plan:",
    "symptomatic meds",
  ].join("\n");
  const extra = [
    "Photo Identity Verified",
    "Chronic meds review",
    "O/E:",
    "Alert, comfortable",
    "chest clear",
    "Imp:",
    "stable",
    "Plan:",
    "Continue current medicines",
    "Advice:",
    "Return if worse",
  ].join("\n");
  const block = Speed.relevantSections(extra, "Chronic refill", TF);
  assert.match(block, /^Chronic refill\nChronic meds review\nPlan\nContinue current medicines$/);
  assert.equal(block.includes("Photo Identity"), false);
  assert.equal(block.includes("chest clear"), false);
  assert.equal(block.includes("Return if worse"), false);
  const merged = Speed.appendComplaint(base, block);
  assert.equal(merged.added, true);
  assert.match(merged.note, /Cough x 2\/7/);
  assert.match(merged.note, /no fever/);
  assert.match(merged.note, /symptomatic meds\n\nChronic refill/);
  assert.match(merged.note, /Continue current medicines/);
  assert.equal(merged.note.includes("Alert, comfortable\n"), true);
  const lines = merged.note.split("\n").filter((l) => l.trim() === "Alert, comfortable");
  assert.equal(lines.length, 1, "a line already in the note is not copied again");
  const again = Speed.appendComplaint(merged.note, block);
  assert.equal(again.added, false);
  assert.equal(again.note, merged.note);
});

test("edit diff and the live note summary name what changed", () => {
  const diff = Speed.lineDiff("Cough x 1/7\nno fever", "Cough x 2/7\nno fever\nNKDA");
  assert.deepEqual(diff.lines.map((l) => l.op + ":" + l.text), [
    "del:Cough x 1/7",
    "add:Cough x 2/7",
    "same:no fever",
    "add:NKDA",
  ]);
  const sum = Speed.noteChangeSummary("Cough x 1/7\nno fever", "Cough x 2/7\nno fever\nNKDA");
  assert.equal(sum.changed, true);
  assert.equal(sum.added, 2);
  assert.equal(sum.removed, 1);
  const same = Speed.noteChangeSummary("a\n", "a");
  assert.equal(same.changed, false);
});

test("one dictation change can be undone without touching the others", () => {
  const state = {
    included: { a: false, b: true },
    values: { temp: "38.2", days: "2" },
    details: { c: "penicillin" },
  };
  const undone = Speed.undoDictationChange(state, { type: "value", fieldId: "temp", from: "", to: "38.2" });
  assert.equal(undone.values.temp, "");
  assert.equal(undone.values.days, "2");
  assert.equal(state.values.temp, "38.2", "the panel state passed in is not mutated");
  const tick = Speed.undoDictationChange(undone, { type: "tick", lineId: "a", from: true, to: false });
  assert.equal(tick.included.a, true);
  const details = Speed.undoDictationChange(tick, { type: "details", lineId: "c", from: "", to: "penicillin" });
  assert.equal(details.details.c, "");
});
