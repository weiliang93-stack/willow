// Headless check for Phase 6 tools, shift pace, theme, and Float clearance.
// node templates-app/phase6.e2e.cjs
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

const ROOT = path.resolve(__dirname, "..");
const CHROME = process.env.CHROME_PATH || "google-chrome";
const ARTIFACTS = "/opt/cursor/artifacts";

function contentType(file) {
  if (file.endsWith(".html")) return "text/html; charset=utf-8";
  if (file.endsWith(".css")) return "text/css; charset=utf-8";
  if (file.endsWith(".js")) return "text/javascript; charset=utf-8";
  if (file.endsWith(".webmanifest")) return "application/manifest+json";
  if (file.endsWith(".png")) return "image/png";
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
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
    server.on("error", reject);
  });
}

function runChrome(url, width, height, screenshot, tag) {
  return new Promise((resolve, reject) => {
    const args = [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--hide-scrollbars",
      `--user-data-dir=/tmp/willow-chrome-p6-${process.pid}-${tag || width}-${screenshot ? "shot" : "dom"}`,
      `--window-size=${width},${height}`,
      "--virtual-time-budget=20000",
      "--host-resolver-rules=MAP fonts.googleapis.com 127.0.0.1, MAP fonts.gstatic.com 127.0.0.1",
    ];
    if (screenshot) args.push("--screenshot=" + screenshot);
    else args.push("--dump-dom");
    args.push(url);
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
      if (!screenshot && out.includes("e2e-results")) finish();
      else if (screenshot && fs.existsSync(screenshot)) finish();
      else finish(new Error("chrome timed out: " + err.slice(-500)));
    }, 45000);
    child.on("close", (code) => {
      if (!screenshot && out.includes("e2e-results")) finish();
      else if (screenshot && fs.existsSync(screenshot)) finish();
      else finish(new Error("chrome exited " + code + " " + err.slice(-800) + " " + out.slice(-400)));
    });
  });
}

function extractResult(dom) {
  const m = dom.match(/id="e2e-results"[^>]*>([^<]*)</);
  if (!m) throw new Error("no e2e-results in dump: " + dom.slice(-600));
  const raw = m[1]
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
  return JSON.parse(raw);
}

let ctx;

before(async () => { ctx = await startServer(); });
after(() => new Promise((r) => ctx.server.close(r)));

async function run(width, height) {
  const url = `http://127.0.0.1:${ctx.port}/clinic/phase6.e2e.html`;
  const dom = await runChrome(url, width, height, null, "tools-" + width);
  return extractResult(dom);
}

function assertFlow(result) {
  assert.equal(result.error, undefined, JSON.stringify(result));
  assert.equal(result.inClinic, true);
  assert.equal(result.themeBtn, true);
  assert.equal(result.renalTitle, "Renal / Rx Safety");
  assert.equal(result.renalNoTemplate, true);
  assert.equal(result.labsStandalone, true);
  assert.equal(result.woundStandalone, true);
  assert.equal(result.aeTitle, "Escalate / Red-flag");
  assert.equal(result.inPersonTitle, "Escalate / Red-flag");
  assert.equal(result.fillOpen, true);
  assert.equal(result.hubRenal, true);
  assert.equal(result.hubLabs, true);
  assert.equal(result.hubWound, true);
  assert.equal(result.hubEscalate, true);
  assert.equal(result.hubTheme, true);
  assert.equal(result.pinnedRenal, true);
  assert.match(result.metformin, /do not start/i);
  assert.match(result.nitro, /Avoid/);
  assert.match(result.nsaid, /Avoid/);
  assert.equal(result.renalInserted, true);
  assert.equal(result.simva, true);
  assert.equal(result.colchicine, true);
  assert.match(result.beers, /Chlorpheniramine/);
  assert.match(result.beers, /Loratadine/);
  assert.match(result.labSummary, /Mentzer 12\.4/);
  assert.match(result.labSummary, /thalassaemia trait/);
  assert.match(result.labPatient, /Singapore/);
  assert.equal(result.labInserted, true);
  assert.equal(result.labStored, false);
  assert.match(result.tetanus, /TIG/);
  assert.equal(result.tetanusInserted, true);
  assert.match(result.la, /210 mg/);
  assert.match(result.la, /300 mg/);
  assert.match(result.la, /490 mg/);
  assert.match(result.wells, /4\.5/);
  assert.match(result.wells, /PE likely/);
  assert.equal(result.wellsInserted, true);
  assert.match(result.perc, /no D-dimer/);
  assert.match(result.note, /physical examination/);
  assert.match(result.note, /995/);
  assert.match(result.note, /not to drive/);
  assert.equal(result.theme, "dark");
  assert.equal(result.parentTheme, "dark");
  assert.equal(result.themeStored, "dark");
  assert.equal(result.headerTheme, "Dark");
  assert.equal(result.printBg, "rgb(255, 255, 255)");
  assert.equal(result.printColor, "rgb(17, 17, 17)");
  assert.equal(result.printShown, true);
  assert.equal(result.overlapCount, undefined);
  assert.equal(result.overlaps.length, 0, JSON.stringify(result.overlaps));
  assert.equal(result.iframeBottom <= result.tabTop, true);
  assert.equal(result.floatZ, "1000");
  assert.equal(result.drawerInIframe, true);
  assert.equal(result.drawerInParent, false);
  assert.deepEqual(result.network, []);
  assert.deepEqual(result.jsErrors, []);
}

test("375px phone: phase 6 tools stay clear of Float", async () => {
  const result = await run(375, 812);
  assertFlow(result);
});

test("desktop phase 6 tools stay inside the clinic iframe", async () => {
  const result = await run(1280, 800);
  assertFlow(result);
});

test("floating tracker shows computed cases per hour without a new saved field", async () => {
  const url = `http://127.0.0.1:${ctx.port}/clinic/phase6.e2e.html?part=tracker`;
  const dom = await runChrome(url, 375, 812, null, "tracker");
  const result = extractResult(dom);
  assert.equal(result.error, undefined, JSON.stringify(result));
  assert.equal(result.idle, "No cases yet");
  assert.equal(result.floatLabel, "Float tracker ⧉");
  assert.equal(result.floatLabelAfter, "Float tracker ⧉");
  assert.equal(result.panelOpen, true);
  assert.match(result.afterOne, /<1 min/);
  assert.equal(result.afterClock, "1h 30m · 0.7 cases/hr");
  assert.equal(result.afterTwo, "1h 30m · 1.3 cases/hr");
  assert.deepEqual(result.storedKeys, ["date", "fhg", "psh", "sheetDate", "wc"]);
  assert.equal(result.storedHasPace, false);
  assert.equal(result.meds, 2);
  assert.equal(result.paceKeySeparate, true);
  assert.deepEqual(result.jsErrors, []);
});

test("screenshots of the phase 6 tools and tracker", async () => {
  fs.mkdirSync(ARTIFACTS, { recursive: true });
  const shots = [
    ["clinic-phase6-mobile-renal.png", 375, 812, "renal"],
    ["clinic-phase6-mobile-labs.png", 375, 812, "labs"],
    ["clinic-phase6-mobile-wound-msk.png", 375, 812, "wound"],
    ["clinic-phase6-desktop-dark.png", 1280, 800, "dark"],
    ["clinic-phase6-mobile-tracker-stats.png", 375, 812, "tracker"],
  ];
  for (const shot of shots) {
    const file = path.join(ARTIFACTS, shot[0]);
    const url = `http://127.0.0.1:${ctx.port}/clinic/phase6.e2e.html?shot=${shot[3]}`;
    await runChrome(url, shot[1], shot[2], file, shot[3]);
    const stat = fs.statSync(file);
    assert.ok(stat.size > 8000, shot[0] + " was " + stat.size);
  }
});
