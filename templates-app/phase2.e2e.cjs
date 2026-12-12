// Headless check for Phase 2 clinic tools.
// node templates-app/phase2.e2e.cjs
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

function runChrome(url, width, height) {
  return new Promise((resolve, reject) => {
    const args = [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--disable-dev-shm-usage",
      `--user-data-dir=/tmp/willow-chrome-${process.pid}-${width}`,
      `--window-size=${width},${height}`,
      "--virtual-time-budget=8000",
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
      else finish(new Error("chrome timed out: " + err.slice(-500)));
    }, 25000);
    child.on("close", (code) => {
      if (out.includes("e2e-results")) finish();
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
  const url = `http://127.0.0.1:${ctx.port}/clinic/phase2.e2e.html`;
  const dom = await runChrome(url, width, height);
  const result = extractResult(dom);
  assert.equal(result.error, undefined, JSON.stringify(result));
  assert.equal(result.fillOpen, true, JSON.stringify(result));
  assert.equal(result.jobsInTele, true, "Copy + WC and Copy + FHG show in teleconsult inside clinic");
  assert.equal(result.copyNoteVisible, true);
  assert.equal(result.doseInserted, true, JSON.stringify(result));
  assert.equal(result.doseUndone, true);
  assert.equal(result.copiedNote, true);
  assert.match(result.toast, /Whitecoat 2/);
  assert.equal(result.wcMeds, 2);
  assert.equal(result.wcMedsAfterUndo, 1);
  assert.match(result.toastAfterUndo, /Whitecoat 1/);
  assert.equal(result.jobsHiddenInClinic, true);
  assert.equal(result.drawerInIframe, true);
  assert.equal(result.drawerInParent, false);
  assert.equal(result.overlapsTabBar, false);
  assert.equal(result.iframeBottom <= result.tabTop, true);
  assert.equal(result.floatDummyZ, "1000");
  assert.equal(result.drawerPastIframe, false);
  assert.deepEqual(result.jsErrors, []);
}

test("phase 2 tools on a phone stay inside the clinic iframe", async () => {
  await run(390, 844);
});

test("phase 2 tools on a wide screen stay inside the clinic iframe", async () => {
  await run(1280, 800);
});
