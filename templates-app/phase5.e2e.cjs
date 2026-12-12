// Headless check for the Phase 5 palette, dengue/derm cards, pins, and Float clearance.
// node templates-app/phase5.e2e.cjs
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

function runChrome(url, width, height, screenshot) {
  return new Promise((resolve, reject) => {
    const args = [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--hide-scrollbars",
      `--user-data-dir=/tmp/willow-chrome-p5-${process.pid}-${width}-${screenshot ? "shot" : "dom"}`,
      `--window-size=${width},${height}`,
      "--virtual-time-budget=15000",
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
    }, 40000);
    child.on("close", (code) => {
      if (!screenshot && out.includes("e2e-results")) finish();
      else if (screenshot && fs.existsSync(screenshot)) finish();
      else finish(new Error("chrome exited " + code + " " + err.slice(-500)));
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

before(async () => { ctx = await startServer(); });
after(() => new Promise((r) => ctx.server.close(r)));

async function run(width, height) {
  const url = `http://127.0.0.1:${ctx.port}/clinic/phase5.e2e.html`;
  const dom = await runChrome(url, width, height);
  return extractResult(dom);
}

function assertFlow(result) {
  assert.equal(result.error, undefined, JSON.stringify(result));
  assert.equal(result.inClinic, true);
  assert.equal(result.jump, true);
  assert.equal(result.palette, true);
  assert.equal(result.paletteFocus, "commandInput");
  assert.equal(result.arrowMoved, true, JSON.stringify(result));
  assert.equal(result.paletteClosed, true);
  assert.equal(result.slashFocus, true);
  assert.equal(result.ctrlKNotSearch, true);
  assert.equal(result.g6Standalone, true, result.g6Title);
  assert.equal(result.g6NoTemplate, true);
  assert.equal(result.eddTitle, "EDD");
  assert.equal(result.eddNoTemplate, true);
  assert.equal(result.centor, true);
  assert.equal(result.dengueOpen, true);
  assert.equal(result.dengueSign, true);
  assert.equal(result.dengueNeedsNote, true);
  assert.equal(result.fillOpen, true);
  assert.equal(result.toolsBtn, true);
  assert.equal(result.pinCount, 4);
  assert.equal(result.oldToolsHidden, true);
  assert.equal(result.copyVisible, true);
  assert.equal(result.dengueInserted, true);
  assert.equal(result.dengueUndone, true);
  assert.equal(result.adrenaline, true, JSON.stringify(result));
  assert.equal(result.prednisolone, true);
  assert.equal(result.ftu, true);
  assert.equal(result.steroid, true);
  assert.equal(result.dermInserted, true);
  assert.equal(result.eyeWarning, true);
  assert.equal(result.earSafe, true);
  assert.equal(result.hub, true);
  assert.equal(result.unpinned, true, JSON.stringify(result));
  assert.equal(result.pinnedEdd, true);
  assert.equal(result.pinCap, true, JSON.stringify(result));
  assert.equal(result.printed, true);
  assert.equal(result.printedA5, true);
  assert.equal(result.printRootClean, true);
  assert.equal(result.urtiFirst, true);
  assert.equal(result.overlapCount, 0, JSON.stringify(result.overlaps));
  assert.equal(result.overlapsTabBar, false);
  assert.equal(result.iframeBottom <= result.tabTop, true);
  assert.equal(result.floatZ, "1000");
  assert.equal(result.drawerInIframe, true);
  assert.equal(result.drawerInParent, false);
  assert.equal(result.paletteInParent, false);
  assert.deepEqual(result.network, []);
  assert.deepEqual(result.jsErrors, []);
}

test("375px phone: palette, dengue, derm, and pins stay clear of Float", async () => {
  const result = await run(375, 812);
  assertFlow(result);
});

test("desktop palette and clinical cards stay inside the clinic iframe", async () => {
  const result = await run(1280, 800);
  assertFlow(result);
});

test("screenshots of the phone and desktop phase 5 tools", async () => {
  fs.mkdirSync(ARTIFACTS, { recursive: true });
  const shots = [
    ["clinic-phase5-mobile-tools.png", 375, 812, "tools"],
    ["clinic-phase5-mobile-palette.png", 375, 812, "palette"],
    ["clinic-phase5-mobile-dengue.png", 375, 812, "dengue"],
    ["clinic-phase5-mobile-hub.png", 375, 812, "hub"],
    ["clinic-phase5-desktop-derm.png", 1280, 800, "derm"],
    ["clinic-phase5-desktop-print.png", 1280, 800, "print"],
  ];
  for (const shot of shots) {
    const file = path.join(ARTIFACTS, shot[0]);
    const url = `http://127.0.0.1:${ctx.port}/clinic/phase5.e2e.html?shot=${shot[3]}`;
    await runChrome(url, shot[1], shot[2], file);
    const stat = fs.statSync(file);
    assert.ok(stat.size > 8000, shot[0] + " was " + stat.size);
  }
});
