// Headless check for Phase 4 clinic tools and Float clearance.
// node templates-app/phase4.e2e.cjs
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
      `--user-data-dir=/tmp/willow-chrome-p4-${process.pid}-${width}-${screenshot ? "shot" : "dom"}`,
      `--window-size=${width},${height}`,
      "--virtual-time-budget=8000",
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
    }, 25000);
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
  const url = `http://127.0.0.1:${ctx.port}/clinic/phase4.e2e.html`;
  const dom = await runChrome(url, width, height);
  return extractResult(dom);
}

function assertTools(result) {
  assert.equal(result.error, undefined, JSON.stringify(result));
  assert.equal(result.fillOpen, true);
  assert.equal(result.inClinic, true);
  assert.equal(result.tools, true);
  assert.equal(result.vaxFlu, true, JSON.stringify(result));
  assert.equal(result.vaxPneumo, true);
  assert.equal(result.vaxShingles, true);
  assert.equal(result.vaxFit, true);
  assert.equal(result.vaxMammo, true);
  assert.equal(result.vaxHpvDna, true);
  assert.equal(result.vaxNoPap, true);
  assert.equal(result.vaxNoPhi, true);
  assert.equal(result.vaxUndone, true);
  assert.equal(result.certPreview, true, result.certPreview);
  assert.equal(result.certCopied, true);
  assert.equal(result.certInserted, true);
  assert.equal(result.eddMatch, true, result.eddSentence);
  assert.equal(result.eddInserted, true);
  assert.equal(result.calcium, true);
  assert.equal(result.calciumInserted, true);
  assert.deepEqual(result.clinicalWrites, []);
  assert.equal(result.drawerInIframe, true);
  assert.equal(result.drawerInParent, false);
  assert.equal(result.drawerPastIframe, false);
  assert.equal(result.starter, true);
  assert.equal(result.bundleOverlap, false, JSON.stringify(result.bundleBox));
  assert.equal(result.bundleNote, true, result.bundleTitle);
  assert.match(result.bundleTitle, /Respiratory/i);
  assert.equal(result.bundleSaved, true);
  assert.equal(result.exportName, true);
  assert.equal(result.exportClean, true);
  assert.equal(result.importRejected, true);
  assert.equal(result.stillSaved, true);
  assert.equal(result.overlapsTabBar, false);
  assert.equal(result.iframeBottom <= result.tabTop, true);
  assert.equal(result.floatZ, "1000");
  assert.deepEqual(result.network, []);
  assert.deepEqual(result.jsErrors, []);
  ["vaxBox", "certBox", "eddBox", "convBox"].forEach((key) => {
    assert.equal(result[key].overlap, false, key + " " + JSON.stringify(result[key]));
    assert.equal(result[key].visible, true, key);
    assert.ok(result[key].height >= 40, key);
    assert.ok(result[key].gutter >= 8, key + " gutter " + result[key].gutter);
  });
}

test("375px phone: vaccine, certificate, EDD, and convert controls clear Float", async () => {
  const result = await run(375, 812);
  assertTools(result);
  assert.equal(result.copyOverlap, false);
});

test("desktop fill tools stay inside the clinic iframe", async () => {
  const result = await run(1280, 800);
  assertTools(result);
});

test("screenshots of the phone and desktop phase 4 tools", async () => {
  fs.mkdirSync(ARTIFACTS, { recursive: true });
  const shots = [
    ["clinic-phase4-mobile-vaccines.png", 375, 812, "vaccines"],
    ["clinic-phase4-mobile-certs.png", 375, 812, "certs"],
    ["clinic-phase4-mobile-bundles.png", 375, 812, "bundles"],
    ["clinic-phase4-desktop-edd.png", 1280, 800, "edd"],
  ];
  for (const shot of shots) {
    const file = path.join(ARTIFACTS, shot[0]);
    const url = `http://127.0.0.1:${ctx.port}/clinic/phase4.e2e.html?shot=${shot[3]}`;
    await runChrome(url, shot[1], shot[2], file);
    const stat = fs.statSync(file);
    assert.ok(stat.size > 8000, shot[0] + " was " + stat.size);
  }
});
