// Headless check for Phase 7 tools, density, shortcuts, and Float clearance.
// node templates-app/phase7.e2e.cjs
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
      `--user-data-dir=/tmp/willow-chrome-p7-${process.pid}-${tag || width}-${screenshot ? "shot" : "dom"}`,
      `--window-size=${width},${height}`,
      "--virtual-time-budget=25000",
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
    }, 20000);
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
  const url = `http://127.0.0.1:${ctx.port}/clinic/phase7.e2e.html`;
  const dom = await runChrome(url, width, height, null, "tools-" + width);
  return extractResult(dom);
}

function assertFlow(result) {
  assert.equal(result.error, undefined, JSON.stringify(result));
  assert.equal(result.inClinic, true);
  assert.equal(result.cvTitle, "CV / BP");
  assert.equal(result.cvNoTemplate, true);
  assert.equal(result.respStandalone, true);
  assert.equal(result.whStandalone, true);
  assert.equal(result.macrosStandalone, true);
  assert.equal(result.densityStandalone, true);
  assert.equal(result.shortcutStandalone, true);
  assert.equal(result.shortcutClosed, true);
  assert.equal(result.fillOpen, true);
  assert.equal(result.hubCv, true);
  assert.equal(result.hubResp, true);
  assert.equal(result.hubWh, true);
  assert.equal(result.hubMacros, true);
  assert.equal(result.hubDensity, true);
  assert.equal(result.hubShortcuts, true);
  assert.equal(result.pinnedCv, true);
  assert.match(result.bpResult, /142\/88/);
  assert.match(result.bpResult, /Stage 1/);
  assert.equal(result.bpInserted, true);
  assert.equal(result.bpCleared, true);
  assert.equal(result.bpStored, false);
  assert.match(result.actResult, /ACT 15\/25/);
  assert.match(result.actResult, /Very poorly controlled/);
  assert.equal(result.actInserted, true);
  assert.match(result.pefrResult, /74%/);
  assert.match(result.pefrResult, /489/);
  assert.match(result.pefrResult, /Yellow/);
  assert.equal(result.pefrInserted, true);
  assert.match(result.planText, /GREEN/);
  assert.match(result.planText, /RED/);
  assert.match(result.planText, /995/);
  assert.equal(result.planPrint, true);
  assert.equal(result.printBg, "rgb(255, 255, 255)");
  assert.equal(result.printColor, "rgb(17, 17, 17)");
  assert.equal(result.printShown, true);
  assert.equal(result.printHasPlan, true);
  assert.equal(result.themeWhilePrinting, "dark");
  assert.match(result.cocp, /emergency contraception/i);
  assert.match(result.cocp, /7 days/);
  assert.equal(result.macroStored, true);
  assert.equal(result.macroInserted, true);
  assert.equal(result.macroChip, "Heart and lungs");
  assert.equal(result.macroMoved, true);
  assert.equal(result.macroReset, true);
  assert.equal(result.density, "compact");
  assert.equal(result.densityStored, "compact");
  assert.match(result.densityText, /Compact/);
  assert.equal(result.densityOff, null);
  assert.equal(result.shortcutWhileTyping, false);
  assert.equal(result.shortcutOpen, true);
  assert.match(result.shortcutKeys, /Ctrl or Cmd \+ K/);
  assert.match(result.shortcutKeys, /Focus search/);
  assert.equal(result.shortcutEsc, true);
  assert.equal(result.overlapCount, undefined);
  assert.equal(result.overlaps.length, 0, JSON.stringify(result.overlaps));
  assert.equal(result.iframeBottom <= result.tabTop, true);
  assert.equal(result.floatZ, "1000");
  assert.equal(result.drawerInIframe, true);
  assert.equal(result.drawerInParent, false);
  assert.deepEqual(result.network, []);
  assert.deepEqual(result.jsErrors, []);
}

test("375px phone: phase 7 tools stay clear of Float", async () => {
  const result = await run(375, 812);
  assertFlow(result);
});

test("desktop phase 7 tools stay inside the clinic iframe", async () => {
  const result = await run(1280, 800);
  assertFlow(result);
});

test("screenshots of the phase 7 tools", async () => {
  fs.mkdirSync(ARTIFACTS, { recursive: true });
  const shots = [
    ["clinic-phase7-mobile-cv-bp.png", 375, 812, "cv"],
    ["clinic-phase7-mobile-resp-pefr.png", 375, 812, "pefr"],
    ["clinic-phase7-mobile-wh-sti.png", 375, 812, "sti"],
    ["clinic-phase7-desktop-macros-compact.png", 1280, 800, "macros"],
    ["clinic-phase7-desktop-shortcuts.png", 1280, 800, "shortcuts"],
  ];
  for (const shot of shots) {
    const file = path.join(ARTIFACTS, shot[0]);
    const url = `http://127.0.0.1:${ctx.port}/clinic/phase7.e2e.html?shot=${shot[3]}`;
    await runChrome(url, shot[1], shot[2], file, shot[3]);
    const stat = fs.statSync(file);
    assert.ok(stat.size > 8000, shot[0] + " was " + stat.size);
  }
});
