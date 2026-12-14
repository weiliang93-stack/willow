// Headless layout check for the fill panel.
// Run from the repo root: node templates-app/fill-panel.e2e.cjs
// Serves the repo over localhost, opens the e2e shell at phone and
// desktop widths, and asserts the sheet / side-panel behaviour.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

const ROOT = path.resolve(__dirname, "..");
const CHROME = process.env.CHROME_PATH || "google-chrome";

function contentType(file) {
  if (file.endsWith(".html")) return "text/html; charset=utf-8";
  if (file.endsWith(".css")) return "text/css; charset=utf-8";
  if (file.endsWith(".js")) return "text/javascript; charset=utf-8";
  if (file.endsWith(".svg")) return "image/svg+xml";
  return "application/octet-stream";
}

function startServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      let rel = decodeURIComponent(url.pathname);
      if (rel === "/") rel = "/index.html";
      const file = path.join(ROOT, rel);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404);
        res.end("not found");
        return;
      }
      res.writeHead(200, { "Content-Type": contentType(file) });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, port: server.address().port });
    });
    server.on("error", reject);
  });
}

function runChrome(url, width, height) {
  return new Promise((resolve, reject) => {
    const args = [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--disable-dev-shm-usage",
      `--window-size=${width},${height}`,
      "--virtual-time-budget=6000",
      "--dump-dom",
      "--host-resolver-rules=MAP fonts.googleapis.com 127.0.0.1, MAP fonts.gstatic.com 127.0.0.1",
      url,
    ];
    const child = spawn(CHROME, args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    let settled = false;
    function finish(error) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(out);
    }
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      if (out.includes("e2e-results")) finish();
      else finish(new Error("chrome timed out: " + err.slice(-400)));
    }, 25000);
    child.on("close", (code) => {
      if (out.includes("e2e-results")) finish();
      else finish(new Error("chrome exited " + code + " " + err.slice(-400)));
    });
  });
}

function extractResult(dom) {
  const m = dom.match(/id="e2e-results"[^>]*>([^<]*)</);
  if (!m) throw new Error("no e2e-results in dump");
  const raw = m[1]
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
  return JSON.parse(raw);
}

let ctx;

before(async () => {
  ctx = await startServer();
});
after(() => new Promise((r) => ctx.server.close(r)));

test("fill panel: phone width uses a bottom sheet above the clinic tab bar", async () => {
  const url = `http://127.0.0.1:${ctx.port}/templates-app/fill-panel.e2e.html`;
  const dom = await runChrome(url, 390, 844);
  const result = extractResult(dom);
  assert.equal(result.error, undefined, JSON.stringify(result));
  assert.equal(result.fillOpen, true);
  assert.equal(result.layout, "sheet");
  assert.equal(result.wideMq, false);
  assert.equal(result.panelVisible, true);
  assert.equal(result.bodyVisible, true);
  assert.equal(result.handleVisible, true);
  assert.equal(result.overlapsTabBar, false, "sheet must stay inside the iframe, above the tab bar");
  assert.equal(result.iframeBottom <= result.tabTop, true);
  assert.ok(result.preview.includes("x 3/52"), result.preview);
  assert.equal(result.preview.includes("no pus discharge"), false, "unticked negative should flip, not stay negative");
  assert.ok(result.preview.includes("pus discharge"), result.preview);
  assert.ok(result.preview.includes("itchy rash"));
  assert.equal(result.floatDummyZ, "1000");
  assert.deepEqual(result.jsErrors, [], "no console or JS errors");
});

test("fill panel: wide width uses a side panel", async () => {
  const url = `http://127.0.0.1:${ctx.port}/templates-app/fill-panel.e2e.html`;
  const dom = await runChrome(url, 1100, 800);
  const result = extractResult(dom);
  assert.equal(result.error, undefined, JSON.stringify(result));
  assert.equal(result.fillOpen, true);
  assert.equal(result.layout, "side");
  assert.equal(result.wideMq, true);
  assert.equal(result.wideClass, true);
  assert.equal(result.panelVisible, true);
  assert.equal(result.bodyVisible, true);
  assert.equal(result.handleVisible, true, "resize handle is the side panel left-edge drag strip");
  assert.ok(result.preview.includes("x 3/52"), result.preview);
  assert.deepEqual(result.jsErrors, []);
});

test("fill panel: number boxes stay editable when a line is unticked and re-tick it", async () => {
  const url = `http://127.0.0.1:${ctx.port}/templates-app/fill-panel.e2e.html?scenario=numbers`;
  const dom = await runChrome(url, 390, 844);
  const result = extractResult(dom);
  assert.equal(result.error, undefined, JSON.stringify(result));
  const s = result.steps;
  assert.equal(s.tickedBox, "4", "ticked line shows the template's own number");
  assert.equal(s.tickedBoxVisible, true);
  assert.equal(s.untouchedHasTimes4, true, "untouched line copies back as the template says");
  assert.equal(s.untickedOmitted, true, "unticked 'total times 4' is left out of the note");
  assert.equal(s.untickedBoxVisible, true, "the number box is still offered while unticked");
  assert.equal(s.typedCheckboxTicked, true, "typing a number ticks the line");
  assert.equal(s.typedLine, "-total times 6");
  assert.equal(s.focusKept, true, "typing must not drop focus from the box");
  assert.equal(s.feverUnticked[0], "no fever", "quantity is dropped from the negative");
  assert.equal(s.feverTyped.length, 1);
  assert.equal(s.feverTyped[0], "a/w fever Tmax 39");
  assert.equal(s.mixedLine.length, 1);
  assert.match(s.mixedLine[0], /^Fever x ___\/7, Tmax 38\.2$/);
  assert.equal(s.mixedFocusKept, true, "rebuilding the panel keeps focus in the number box");
  assert.equal(s.vitalT, true, "vital 'T 36.5' gets a box");
});

test("fill panel round 4: meds, durations, blanks, picks, Y/N, denials, times, sides, a/w details", async () => {
  const url = `http://127.0.0.1:${ctx.port}/templates-app/fill-panel.e2e.html?scenario=round4`;
  const dom = await runChrome(url, 390, 844);
  const r = extractResult(dom);
  assert.equal(r.error, undefined, JSON.stringify(r));
  if (process.env.E2E_DEBUG) console.log(JSON.stringify(r, null, 1));
  const body = [
    "Cough x ___/7",
    "Tmax",
    "-total times",
    "-brown loose stools or watery stools, nil PR bleed",
    "Tremor: Y/N",
    "No travel history in the past 7 days",
    "No positive swab test in the last 90days",
    "Given around 1555hr",
    "c/o right/left/both ear tinnitus X /52",
    "a/w heartburn worse at night",
    "a/w swelling, gradually worsening",
    "Plan:",
    "Omeprazole 20mg BD x 20",
  ].join("\n");
  assert.equal(r.untouched, body, "untouched copy-back is identical");
  assert.equal(r.coughUnticked, "no cough");
  assert.equal(r.durationVisibleWhenUnticked, true, "duration box stays on an unticked positive");
  assert.equal(r.coughTyped, "Cough x 3/7");
  assert.equal(r.coughReticked, true);
  assert.equal(r.durationFocusKept, true);
  assert.equal(r.travelEmptyOmitted, true, "unticked history denial with no details is still omitted");
  assert.equal(r.travelDetailsVisible, true);
  assert.equal(r.sideTicked, "c/o left ear tinnitus X /52");
  assert.equal(r.sideUnticked, "no left ear tinnitus");
  assert.deepEqual(r.freqOptions, ["OD", "OM", "ON", "BD", "TDS", "QDS", "nocte", "PRN"]);
  assert.deepEqual(r.medBoxes, ["20", "20"]);
  assert.equal(r.medLabel, "Omeprazole 40mg TDS x 30");
  assert.ok(r.chipMinHeight >= 34, "chips are finger-sized");
  assert.deepEqual(r.widgetTextRows, [], "no duplicate text rows for widgets");
  assert.equal(r.final, [
    "Cough x 3/7",
    "Tmax 38.5",
    "-total times 5",
    "-watery stools, nil PR bleed",
    "Tremor: yes",
    "Travel history in the past 7 days: Bali",
    "No positive swab test in the last 30days",
    "Given around 1610hr",
    "no left ear tinnitus",
    "heartburn after meals only",
    "no swelling",
    "Plan:",
    "Omeprazole 40mg TDS x 30",
  ].join("\n"));
});

test("fill panel: Temperature afebrile unticked takes a temperature box", async () => {
  const url = `http://127.0.0.1:${ctx.port}/templates-app/fill-panel.e2e.html?scenario=vitals`;
  const dom = await runChrome(url, 390, 844);
  const r = extractResult(dom);
  assert.equal(r.error, undefined, JSON.stringify(r));
  assert.equal(r.untouched, "Temperature afebrile\nHR regular\nPain score /10\nO/E:\nalert, comfortable");
  assert.match(r.tickedHint, /untick to type the temperature/i);
  assert.equal(r.boxVisible, true, "unticked Temperature afebrile shows a box");
  assert.equal(r.boxPlaceholder, "e.g. 38.2");
  assert.equal(r.emptyOmits, true, "empty box still omits the line");
  assert.equal(r.stillUnticked, true);
  assert.deepEqual(r.typedLine, ["Temperature 38.2"]);
  assert.equal(r.typedLabel, "Temperature 38.2");
  assert.equal(r.typedStillUnticked, true, "typing a temperature must not tick the line back to afebrile");
  assert.equal(r.typedFocusKept, true);
  assert.equal(r.clearedOmits, true);
  assert.equal(r.painVisible, true);
  assert.equal(r.final, [
    "Temperature 38.2",
    "HR 110",
    "Pain score 4/10",
    "O/E:",
    "alert, comfortable",
  ].join("\n"));
});

test("fill panel round 6: Dictate box at phone width fills, highlights, undoes, and makes no network calls", async () => {
  const url = `http://127.0.0.1:${ctx.port}/templates-app/fill-panel.e2e.html?scenario=dictate`;
  const dom = await runChrome(url, 390, 844);
  const r = extractResult(dom);
  assert.equal(r.error, undefined, JSON.stringify(r));
  if (process.env.E2E_DEBUG) console.log(JSON.stringify(r, null, 1));
  const body = [
    "DA: NIL",
    "Diarrhea x 1/7",
    "-total times 4",
    "-brown loose stools or watery stools, nil PR bleed",
    "-no nausea/vomiting",
    "-No fever",
    "O/E:",
    "Temperature afebrile (According to patient)",
    "Imp:",
    "Gastroenteritis",
  ].join("\n");
  assert.equal(r.untouched, body, "untouched copy-back is identical");
  assert.equal(r.dictateVisible, true);
  assert.equal(r.inScroll, true);
  assert.equal(r.dictateAboveFields, true, "Dictate sits at the top of the panel");
  assert.equal(r.dictateWidthOk, true, "Dictate box fits the phone width");
  assert.ok(r.dictateFontPx >= 16, "16px+ so iOS does not zoom on focus");
  assert.equal(r.spellcheck, "false", "browser spellcheck off (enhanced spellcheck can send text away)");
  assert.match(r.hint, /Tap the mic on your keyboard and speak/);
  assert.equal(r.applyVisible, true);
  assert.equal(r.clearVisible, true);
  assert.equal(r.undoHiddenBefore, true);
  assert.equal(r.filled, [
    "DA: penicillin",
    "Diarrhea x 2/7",
    "-total times 5",
    "-watery stools, nil PR bleed",
    "-no nausea/vomiting",
    "-No fever",
    "O/E:",
    "Temperature 38.2",
    "Imp:",
    "Gastroenteritis",
  ].join("\n"));
  assert.match(r.summary, /^\d+ fields updated; 1 to check\. Check: no nausea\/vomiting$/);
  assert.ok(r.flashCount >= 5, "changed fields are highlighted");
  assert.equal(r.checkCount, 1, "the line needing a manual check is marked");
  assert.equal(r.undoVisible, true);
  assert.equal(r.flashGone, true, "highlight is brief");
  assert.equal(r.afterUndo, body, "Undo restores the pre-fill state");
  assert.equal(r.undoHiddenAfter, true);
  assert.equal(r.clearedBox, "");
  // Round 7: Q&A in the same box
  assert.equal(r.qaFilled, [
    "DA: NIL",
    "Diarrhea x 2/7",
    "-total times 5",
    "-brown loose stools or watery stools, nil PR bleed",
    "-no nausea/vomiting",
    "-No fever",
    "O/E:",
    "Temperature afebrile (According to patient)",
    "Imp:",
    "Gastroenteritis",
  ].join("\n"));
  assert.match(r.qaSummary, /^2 fields updated; Q&A: 4 applied, 1 flagged; 1 to check\. Check: No fever$/);
  assert.equal(r.qaChecks, 1, "the unanswered 'any fever' line is amber");
  assert.ok(r.qaFlash >= 2);
  assert.equal(r.qaUndoVisible, true);
  assert.equal(r.qaAfterUndo, body, "Undo restores the pre-fill state after a Q&A fill");
  assert.equal(r.qaQuestionOnly, body, "a question alone changes nothing");
  assert.match(r.qaQuestionOnlySummary, /Q&A: 0 applied, 1 flagged/);
  assert.equal(r.qaQuestionOnlyUndoHidden, true, "nothing changed, so nothing to undo");
  assert.deepEqual(r.networkCalls, [], "no network calls while matching");
  assert.equal(r.lsUnchanged, true, "nothing written to localStorage");
  assert.equal(r.lsHasDictation, false);
});

test("fill panel round 8: locked opening, red-flag and limits lines cannot be unticked and survive dictation", async () => {
  const url = `http://127.0.0.1:${ctx.port}/templates-app/fill-panel.e2e.html?scenario=fixed`;
  const dom = await runChrome(url, 390, 844);
  const r = extractResult(dom);
  assert.equal(r.error, undefined, JSON.stringify(r));
  if (process.env.E2E_DEBUG) console.log(JSON.stringify(r, null, 1));
  const body = [
    "Photo Identity Verified",
    "Patient's current location confirmed",
    "Teleconsult started",
    "no fever",
    "Red flags and return advice given - see doctor if fever persistent, develop shortness of breath, develop new/worsening/persistent symptoms, feeling unwell",
    "Limits of Teleconsult explained. Patient advised to monitor progress, and to consult a doctor face to face should symptoms worsen or new symptoms develop. Patient understands.",
  ].join("\n");
  assert.equal(r.untouched, body, "untouched copy-back is identical");
  assert.equal(r.locked.length, 5);
  for (const row of r.locked) {
    assert.equal(row.found, true, JSON.stringify(row));
    assert.equal(row.fixedClass, true);
    assert.equal(row.dataFixed, "1");
    assert.equal(row.ariaDisabled, "true");
    assert.equal(row.checkedBefore, true);
    assert.equal(row.checkedAfter, true, "the locked tick cannot be turned off");
    assert.equal(row.stillInNote, true, "the locked line stays in the note after a click");
  }
  assert.equal(r.feverFound, true);
  assert.equal(r.feverLocked, false, "ordinary lines stay toggleable");
  assert.equal(r.feverFlipped.includes("no fever"), false);
  assert.equal(r.feverFlipped.includes("fever"), true);
  const after = r.afterDictation.split("\n");
  assert.equal(after.includes("Photo Identity Verified"), true);
  assert.equal(after.includes("Patient's current location confirmed"), true);
  assert.equal(after.includes("Teleconsult started"), true);
  assert.ok(after.some((l) => l.startsWith("Red flags and return advice given")));
  assert.ok(after.some((l) => l.startsWith("Limits of Teleconsult explained")));
});

test("fill panel: search, chips, dictation undo, second complaint, edit diff, keyboard", async () => {
  const url = `http://127.0.0.1:${ctx.port}/templates-app/fill-panel.e2e.html?scenario=speed`;
  const dom = await runChrome(url, 1100, 800);
  const r = extractResult(dom);
  assert.equal(r.error, undefined, JSON.stringify(r));
  assert.equal(r.dock, true);
  assert.match(r.summary, /Same as the template/);
  assert.equal(r.durationChip, true);
  assert.match(r.afterDuration, /Cough x 2\/7/);
  assert.equal(r.severityChip, true);
  assert.match(r.afterSeverity, /^moderate$/m);
  assert.equal(r.afterSeverity.includes("mild / moderate / severe"), false);
  assert.equal(r.turbidChip, true);
  assert.match(r.afterPick, /turbid/);
  assert.equal(r.afterPick.includes("clear / turbid / cloudy"), false);
  assert.equal(r.mcChip, true);
  assert.equal(r.afterMc.includes(r.mcPhrase), true, r.afterMc);
  assert.match(r.mcPhrase, /^2 days MC from \d{1,2} [A-Z][a-z]{2} \d{4} to \d{1,2} [A-Z][a-z]{2} \d{4}$/);
  assert.match(r.afterSnippet, /Safety-netting given/);
  assert.match(r.afterDictate, /BP 128\/76/);
  assert.ok(r.undoCount >= 1, "dictation names each changed field");
  assert.notEqual(r.afterOneUndo, r.afterDictate);
  assert.equal(r.undoLeft, r.undoCount - 1);
  assert.equal(r.complaintHit, "Chronic refill");
  assert.match(r.afterComplaint, /Cough x 2\/7/);
  assert.match(r.afterComplaint, /Continue current medicines/);
  assert.equal(r.diffVisible, true);
  assert.match(r.diffText, /symptomatic treatment/);
  assert.match(r.diffText, /symptomatic meds/);
  assert.equal(r.undoneBody, true);
  assert.equal(r.searchFocused, true, JSON.stringify({ active: r.activeId, listHidden: r.listHidden, detailHidden: r.detailHidden, opened: r.openedByEnter }));
  assert.equal(r.urtiHit, true);
  assert.equal(r.openedByEnter, "Upper Respiratory Tract Infection");
  assert.deepEqual(r.networkCalls, []);
  assert.equal(r.lsHasDictation, false);
  assert.deepEqual(r.jsErrors, []);
});
