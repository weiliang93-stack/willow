// Headless check for Phase 3 clinic tools and the Float / Copy + FHG gap.
// node templates-app/phase3.e2e.cjs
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
      `--user-data-dir=/tmp/willow-chrome-p3-${process.pid}-${width}-${screenshot ? "shot" : "dom"}`,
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

async function run(width, height, shot) {
  const query = shot ? "?shot=" + shot : "";
  const url = `http://127.0.0.1:${ctx.port}/clinic/phase3.e2e.html${query}`;
  const dom = await runChrome(url, width, height);
  return extractResult(dom);
}

function assertTools(result) {
  assert.equal(result.error, undefined, JSON.stringify(result));
  assert.equal(result.fillOpen, true);
  assert.equal(result.inClinic, true);
  assert.equal(result.jobsVisible, true);
  assert.equal(result.tappable, true, JSON.stringify(result.boxes));
  assert.equal(result.overlapsTabBar, false);
  assert.equal(result.iframeBottom <= result.tabTop, true);
  assert.equal(result.floatZ, "1000");
  assert.equal(result.chronicInserted, true, JSON.stringify(result));
  assert.equal(result.chronicOverdue, true);
  assert.equal(result.chronicUndone, true);
  assert.equal(result.patientHasMed, true, result.patientText);
  assert.equal(result.patientHasRest, true);
  assert.equal(result.patientHasFlag, true);
  assert.equal(result.patientPhi, false);
  assert.equal(result.g6pdHit, true);
  assert.equal(result.g6pdAvoid, false, "a tiger-balm filter must not leave nitrofurantoin on screen");
  assert.equal(result.g6pdInserted, true);
  assert.equal(result.g6pdUndone, true);
  assert.equal(result.drawerInIframe, true);
  assert.equal(result.drawerInParent, false);
  assert.equal(result.drawerPastIframe, false);
  assert.equal(result.recentVisible, true, result.recentLabel);
  assert.match(result.recentLabel, /Recent \(1\)/);
  assert.match(result.recentTime, /^\d{2}:\d{2}$/);
  assert.equal(result.recentTitle, "Mock tinea");
  assert.equal(result.recentCleared, true);
  assert.equal(result.copiedLen > 0, true);
  assert.deepEqual(result.storageWrites, []);
  assert.deepEqual(result.jsErrors, []);
}

test("375px phone: Copy note, Copy + WC and Copy + FHG do not overlap Float", async () => {
  const result = await run(375, 812);
  assertTools(result);
  assert.equal(result.anyOverlap, false, JSON.stringify({ overlaps: result.overlaps, gutters: result.gutters, boxes: result.boxes, beside: result.beside, inView: result.inView }));
  assert.equal(result.copyNearBottom, true, JSON.stringify(result.boxes));
  assert.equal(result.fhgBeside, true, JSON.stringify({ beside: result.beside, boxes: result.boxes }));
  ["note", "wc", "fhg"].forEach((key) => {
    assert.equal(result.overlaps[key], false, key);
    assert.equal(result.inView[key], true, key + " " + JSON.stringify(result.boxes[key]));
    assert.ok(result.gutters[key] >= 8, key + " gutter " + result.gutters[key]);
  });
});

test("desktop fill tools stay inside the clinic iframe", async () => {
  const result = await run(1280, 800);
  assertTools(result);
  assert.equal(result.drawerPastIframe, false);
});

test("screenshots of the phone and desktop fill tools", async () => {
  fs.mkdirSync(ARTIFACTS, { recursive: true });
  const shots = [
    ["clinic-phase3-mobile-copy.png", 375, 812, "copy"],
    ["clinic-phase3-mobile-chronic.png", 375, 812, "chronic"],
    ["clinic-phase3-mobile-g6pd.png", 375, 812, "g6pd"],
    ["clinic-phase3-mobile-patient.png", 375, 812, "patient"],
    ["clinic-phase3-desktop-tools.png", 1280, 800, "tools"],
  ];
  for (const shot of shots) {
    const file = path.join(ARTIFACTS, shot[0]);
    const url = `http://127.0.0.1:${ctx.port}/clinic/phase3.e2e.html?shot=${shot[3]}`;
    await runChrome(url, shot[1], shot[2], file);
    const stat = fs.statSync(file);
    assert.ok(stat.size > 8000, shot[0] + " was " + stat.size);
  }
});
