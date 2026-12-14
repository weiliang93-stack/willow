// Snippets, referral letters, tally messages, and the template audit.
// node --test templates-app/consult-tools.test.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Tools = require("./consult-tools.js");
const Fill = require("./template-fill.js");
const Speed = require("./consult-speed.js");

test("custom snippets validate, edit, delete, and ignore junk", () => {
  assert.deepEqual(Tools.readSnippets(""), []);
  assert.deepEqual(Tools.readSnippets("{"), []);
  assert.deepEqual(Tools.readSnippets("{\"label\":\"x\"}"), []);
  const added = Tools.addSnippet([], { label: "  Viral  ", text: " Likely viral illness. " }, "s1");
  assert.equal(added.ok, true);
  assert.equal(added.snippets[0].label, "Viral");
  assert.equal(added.snippets[0].text, "Likely viral illness.");
  assert.equal(Tools.addSnippet(added.snippets, { label: "", text: "x" }).ok, false);
  const edited = Tools.updateSnippet(added.snippets, "s1", { label: "Viral URTI", text: "Likely viral URTI. Symptomatic care." });
  assert.equal(edited.snippets[0].text, "Likely viral URTI. Symptomatic care.");
  assert.deepEqual(Tools.deleteSnippet(edited.snippets, "s1"), []);
  const noisy = Tools.readSnippets(JSON.stringify([
    { id: "ok_1", label: "Fit note", text: "Fit for light duties." },
    { id: "bad id", label: "No", text: "Dropped because the id is unsafe." },
    { id: "ok_1", label: "Dupe", text: "Second copy dropped." },
    { label: "Missing id", text: "no" },
  ]));
  assert.equal(noisy.length, 1);
  assert.equal(noisy[0].id, "ok_1");
  const many = [];
  for (let i = 0; i < 24; i++) many.push({ id: "n" + i, label: "L" + i, text: "Text " + i });
  assert.equal(Tools.addSnippet(many, { label: "Extra", text: "Nope" }).ok, false);
  const stored = Tools.writeSnippets([{ id: "a", label: "  Hi ", text: " There " }, { id: "", label: "x", text: "y" }]);
  assert.deepEqual(JSON.parse(stored), [{ id: "a", label: "Hi", text: "There" }]);
  assert.equal(Tools.SNIPPET_KEY, "willow_templates_custom_snippets_v1");
});

test("referral and memo letters use only the clinical fields", () => {
  const letter = Tools.buildLetter({
    type: "specialist",
    destination: "SGH",
    specialty: "General Medicine",
    urgency: "Routine",
    date: "12 Dec 2026",
    summary: "Sore throat for 2 days. Centor/McIsaac 1.",
    name: "Should Not Appear",
    nric: "S1234567A",
    phone: "91234567",
  });
  assert.equal(letter.type, "specialist");
  assert.match(letter.text, /^12 Dec 2026/);
  assert.match(letter.text, /Specialist Referral/);
  assert.match(letter.text, /To: SGH — General Medicine/);
  assert.match(letter.text, /Urgency: Routine/);
  assert.match(letter.text, /Sore throat for 2 days/);
  assert.equal(letter.text.includes("S1234567A"), false);
  assert.equal(letter.text.includes("Should Not Appear"), false);
  assert.equal(letter.text.includes("91234567"), false);
  const ae = Tools.buildLetter({ type: "ae", destination: "CGH", summary: "Chest pain at rest." });
  assert.match(ae.text, /A&E Referral/);
  assert.match(ae.text, /Urgency: A&E Today/);
  assert.match(ae.text, /emergency department/);
  const poly = Tools.buildLetter({ type: "polyclinic", destination: "Polyclinic", urgency: "Urgent", date: "1 Jan 2027", summary: "BP follow-up." });
  assert.match(poly.text, /Polyclinic Referral/);
  assert.match(poly.text, /Urgency: Urgent/);
  const memo = Tools.buildLetter({ type: "memo", date: "12 Dec 2026", summary: "Reviewed today. Fit for school." });
  assert.match(memo.text, /Medical Memo/);
  assert.match(memo.text, /Fit for school/);
  assert.equal(memo.text.includes("Dear Colleague"), false);
  assert.equal(Tools.DESTINATIONS.join(","), "SGH,CGH,KKH,TTSH,NUH,SKH,Polyclinic");
});

test("Singapore date rolls over at UTC+8", () => {
  assert.equal(Tools.formatSgtDate(new Date("2026-12-12T15:30:00.000Z")), "12 Dec 2026");
  assert.equal(Tools.formatSgtDate(new Date("2026-12-12T16:30:00.000Z")), "13 Dec 2026");
});

test("shift tally text and Copy + WC / FHG messages", () => {
  assert.equal(Tools.jobCopyVisible("tele", "/willow/clinic/"), true);
  assert.equal(Tools.jobCopyVisible("tele", "/willow/clinic/index.html"), true);
  assert.equal(Tools.jobCopyVisible("clinic", "/willow/clinic/"), false);
  assert.equal(Tools.jobCopyVisible("tele", "/willow/templates-app/"), false);
  assert.equal(Tools.jobCopyVisible("tele", ""), false);
  const req = Tools.tallyRequest("wc", "tok1");
  assert.equal(Tools.isTallyRequest(req), true);
  assert.equal(Tools.isTallyRequest({ source: "willow-templates", type: "shift-tally", company: "psh", token: "x" }), false);
  assert.equal(Tools.tallyRequest("psh", "tok"), null);
  let state = { wcMeds: 1, wcNomeds: 2, fhgPatients: 4, tokens: [] };
  const added = Tools.applyShiftTally(state, req);
  assert.equal(added.ok, true);
  assert.equal(added.state.wcMeds, 2);
  assert.equal(added.state.wcNomeds, 2);
  assert.equal(added.reply.count, 4);
  assert.equal(added.reply.meds, 2);
  assert.equal(state.wcMeds, 1, "apply does not mutate the previous state");
  const fhg = Tools.applyShiftTally(added.state, Tools.tallyRequest("fhg", "tok2"));
  assert.equal(fhg.state.fhgPatients, 5);
  assert.equal(fhg.reply.count, 5);
  const undone = Tools.applyShiftTally(fhg.state, Tools.tallyUndo("tok1"));
  assert.equal(undone.ok, true);
  assert.equal(undone.state.wcMeds, 1);
  const nomeds = Tools.applyShiftTally(undone.state, Tools.tallyRequest("wc", "tok3", false));
  assert.equal(nomeds.state.wcNomeds, 3);
  assert.equal(nomeds.state.wcMeds, 1);
  const nomedsUndone = Tools.applyShiftTally(nomeds.state, Tools.tallyUndo("tok3"));
  assert.equal(nomedsUndone.state.wcNomeds, 2);
  assert.equal(undone.reply.undone, true);
  assert.equal(undone.reply.count, 3);
  assert.equal(Tools.applyShiftTally(undone.state, Tools.tallyUndo("tok1")).ok, false);
  const text = Tools.shiftTallyText({ dateLabel: "12 Dec 2026", wcMeds: 2, wcNomeds: 1, fhgPatients: 4 });
  assert.equal(text, "12 Dec 2026\nWhitecoat 3 (meds 2, no meds 1)\nFullerton 4");
  assert.match(Tools.shiftTallyText({ date: new Date("2026-12-12T02:00:00.000Z"), wcMeds: 0, wcNomeds: 0, fhgPatients: 0 }), /^12 Dec 2026/);
});

test("template audit finds blanks, slashes, long symptom lines, and duplicate titles", () => {
  const templates = [
    {
      id: "clean",
      title: "Fictional cough",
      body: "a/w cough x ___/7\nno fever\n[eg, tea]\nPlan\nParacetamol 500mg TDS",
    },
    {
      id: "messy",
      title: "Fictional cough",
      body: [
        "cough/fever/___",
        "topical fusidic/clindamycin/erythromycin applied twice daily",
        "a/w fever, cough, sore throat, runny nose",
        "O/E",
        "mild / moderate / severe",
      ].join("\n"),
    },
    { id: "other", title: "Fictional sprain", body: "a/w pain" },
  ];
  const report = Tools.auditTemplates(templates, Fill, Speed);
  const kinds = (id) => report.findings.filter((f) => f.templateId === id).map((f) => f.kind);
  assert.equal(kinds("clean").includes("unparsed-blank"), false);
  assert.equal(kinds("clean").includes("unparsed-bracket"), false);
  assert.equal(kinds("clean").includes("duplicate-title"), true);
  assert.ok(kinds("messy").includes("duplicate-title"));
  assert.ok(kinds("messy").includes("unparsed-blank"));
  assert.ok(kinds("messy").includes("ambiguous-slash"));
  assert.ok(kinds("messy").includes("long-symptom-line"));
  assert.equal(kinds("messy").includes("unparsed-bracket"), false);
  const slash = report.findings.find((f) => f.kind === "ambiguous-slash");
  assert.match(slash.detail, /fusidic\/clindamycin\/erythromycin/);
  assert.equal(report.findings.some((f) => /mild/.test(f.detail) && f.kind === "ambiguous-slash"), false);
  assert.equal(kinds("other").length, 0);
  report.findings.forEach((f) => {
    assert.equal(JSON.stringify(f).includes("S1234567"), false);
  });
});

test("shell request classification keeps API calls off the static cache", () => {
  assert.equal(Tools.isApiRequest("https://fozipnpmmjmmlthkdplf.supabase.co/rest/v1/app_state"), true);
  assert.equal(Tools.isApiRequest("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js"), true);
  assert.equal(Tools.isApiRequest("https://weiliang93-stack.github.io/willow/templates-app/script.js"), false);
  assert.equal(Tools.isShellRequest("https://weiliang93-stack.github.io/willow/clinic/index.html"), true);
  assert.equal(Tools.isShellRequest("https://weiliang93-stack.github.io/willow/templates-app/style.css"), true);
  assert.equal(Tools.isShellRequest("https://weiliang93-stack.github.io/willow/personal-hub/index.html"), false);
  assert.equal(Tools.isShellRequest("https://weiliang93-stack.github.io/willow/family-hub/index.html"), false);
  const root = path.resolve(__dirname, "..");
  const sw = fs.readFileSync(path.join(root, "shared/clinic-shell-sw.js"), "utf8");
  assert.match(sw, /willow-clinic-shell-/);
  assert.match(sw, /caches\.delete/);
  assert.match(sw, /supabase\.co/);
  assert.match(sw, /templates-app/);
  assert.match(sw, /personal-hub/);
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "clinic/manifest.webmanifest"), "utf8"));
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.start_url, "./index.html");
  assert.ok(manifest.icons.length >= 2);
});
