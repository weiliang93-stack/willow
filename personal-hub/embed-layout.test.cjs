// Phone-width layout check for the Personal Hub embeds.
// Run from the repo root: node --test personal-hub/embed-layout.test.cjs
// Needs google-chrome (or google-chrome-stable / chromium) on PATH.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const os = require("node:os");

const ROOT = path.join(__dirname, "..");
const SHOT_DIR = path.join(__dirname, "screenshots");

function findChrome() {
  for (const name of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"]) {
    const found = spawnSync("which", [name], { encoding: "utf8" });
    if (found.status === 0) return found.stdout.trim();
  }
  return "";
}

function startServer(root) {
  const types = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".cjs": "text/javascript; charset=utf-8",
    ".svg": "image/svg+xml",
    ".json": "application/json",
  };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith("/")) rel += "index.html";
    const file = path.normalize(path.join(root, rel));
    if (!file.startsWith(root)) {
      res.writeHead(403);
      res.end();
      return;
    }
    fs.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404);
        res.end("not found");
        return;
      }
      res.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream" });
      res.end(data);
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function waitForDevtoolsPort(proc, timeoutMs = 12000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Chrome did not expose DevTools")), timeoutMs);
    let buf = "";
    const onData = (chunk) => {
      buf += chunk;
      const match = buf.match(/DevTools listening on ws:\/\/[^\s]+:(\d+)/);
      if (match) {
        clearTimeout(timer);
        proc.stderr.off("data", onData);
        resolve(Number(match[1]));
      }
    };
    proc.stderr.on("data", onData);
    proc.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    proc.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited ${code} before DevTools was ready: ${buf.slice(-500)}`));
    });
  });
}

async function openPage(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  let nextId = 0;
  const pending = new Map();
  const events = [];
  ws.addEventListener("message", (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id != null && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(`${msg.error.message || JSON.stringify(msg.error)}`));
      else resolve(msg.result);
      return;
    }
    if (msg.method) events.push(msg);
  });
  const send = (method, params = {}) => {
    const id = ++nextId;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  };
  return { ws, send };
}

async function measurePhonePage(chrome, url, shotPath) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "ph-chrome-"));
  const proc = spawn(chrome, [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--hide-scrollbars",
    `--user-data-dir=${profile}`,
    "--remote-debugging-port=0",
    "about:blank",
  ], { stdio: ["ignore", "ignore", "pipe"] });
  try {
    const port = await waitForDevtoolsPort(proc);
    const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json());
    const page = targets.find((t) => t.type === "page") || targets[0];
    const session = await openPage(page.webSocketDebuggerUrl);
    await session.send("Page.enable");
    await session.send("Runtime.enable");
    await session.send("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
      screenWidth: 390,
      screenHeight: 844,
    });
    await session.send("Page.navigate", { url });
    await session.send("Page.setLifecycleEventsEnabled", { enabled: true });
    const deadline = Date.now() + 12000;
    let metrics = null;
    while (Date.now() < deadline) {
      const result = await session.send("Runtime.evaluate", {
        expression: `(() => {
          const el = document.getElementById("layout-metrics");
          return el && el.textContent ? el.textContent : null;
        })()`,
        returnByValue: true,
      });
      if (result.result && result.result.value) {
        metrics = JSON.parse(result.result.value);
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    if (!metrics) throw new Error("layout metrics never appeared in the page");
    const shot = await session.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(shotPath, Buffer.from(shot.data, "base64"));
    session.ws.close();
    return metrics;
  } finally {
    proc.kill("SIGKILL");
  }
}

test("phone-width: six tabs stay on screen and the embed leaves the tab bar reachable", async (t) => {
  const chrome = findChrome();
  if (!chrome) {
    t.skip("no Chrome/Chromium on PATH");
    return;
  }
  if (typeof WebSocket !== "function") {
    t.skip("this Node build has no WebSocket client for Chrome DevTools");
    return;
  }

  const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  const tabbarMatch = html.match(/<nav class="tabbar"[\s\S]*?<\/nav>/);
  const embedsMatch = html.match(/<section id="embed-diary"[\s\S]*?<\/section>\s*<section id="embed-workout"[\s\S]*?<\/section>\s*<section id="embed-money"[\s\S]*?<\/section>/);
  assert.ok(tabbarMatch && embedsMatch, "index.html has the tab bar and three embed panels (the third is Money: summary above the tracker)");

  const fixture = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>Personal Hub layout fixture</title>
  <link rel="stylesheet" href="/family-hub/style.css?v=20261201">
  <link rel="stylesheet" href="/personal-hub/style.css?v=20261129c">
</head>
<body>
  <div class="stage is-embed">
    <div id="app-content" class="app is-embed">
      <main id="main" hidden></main>
      ${embedsMatch[0]}
      ${tabbarMatch[0]}
    </div>
  </div>
  <script>
    const stub = "data:text/html;charset=utf-8," + encodeURIComponent(
      "<!DOCTYPE html><title>stub</title><body style=\\"margin:0;min-height:100%;background:#efe4d6;display:flex;align-items:center;justify-content:center;font:600 18px Outfit,sans-serif;color:#2a2622\\">Expense tracker app</body>"
    );
    const panel = document.getElementById("embed-money");
    panel.hidden = false;
    panel.classList.add("is-on");
    document.getElementById("money-summary").innerHTML = '<div class="section-head"><h2>Savings</h2></div><div class="card list-card money-card"><div class="money-row"><span class="money-label">Fixture row</span><b class="money-value">Not available</b></div></div>'.repeat(6);
    const frame = document.getElementById("embed-money-frame");
    frame.src = stub;
    document.querySelectorAll(".tabbar button").forEach((button) => {
      const on = button.dataset.tab === "money";
      button.classList.toggle("is-on", on);
    });
    function measure() {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const tabbar = document.querySelector(".tabbar").getBoundingClientRect();
      const iframe = frame.getBoundingClientRect();
      const pr = panel.getBoundingClientRect();
      const summary = document.getElementById("money-summary").getBoundingClientRect();
      const tabs = [...document.querySelectorAll(".tabbar button")].map((button) => {
        const r = button.getBoundingClientRect();
        return { tab: button.dataset.tab, x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
      });
      const metrics = {
        vw, vh,
        tabCount: tabs.length,
        tabs,
        tabbar: { x: tabbar.x, y: tabbar.y, w: tabbar.width, h: tabbar.height, top: tabbar.top, bottom: tabbar.bottom },
        panel: { top: pr.top, bottom: pr.bottom, h: pr.height, scrollH: panel.scrollHeight, clientH: panel.clientHeight },
        summary: { top: summary.top, bottom: summary.bottom, h: summary.height },
        iframe: { x: iframe.x, y: iframe.y, w: iframe.width, h: iframe.height, top: iframe.top, bottom: iframe.bottom },
      };
      let hold = document.getElementById("layout-metrics");
      if (!hold) {
        hold = document.createElement("script");
        hold.id = "layout-metrics";
        hold.type = "application/json";
        document.body.appendChild(hold);
      }
      hold.textContent = JSON.stringify(metrics);
    }
    frame.addEventListener("load", measure);
    requestAnimationFrame(() => requestAnimationFrame(measure));
    setTimeout(measure, 200);
  </script>
</body>
</html>`;

  const fixtureName = "personal-hub/_layout-fixture.html";
  const fixturePath = path.join(ROOT, fixtureName);
  fs.writeFileSync(fixturePath, fixture);
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const shotPath = path.join(SHOT_DIR, "phone-390x844-money.png");

  const server = await startServer(ROOT);
  const port = server.address().port;
  try {
    const url = `http://127.0.0.1:${port}/personal-hub/_layout-fixture.html`;
    const m = await measurePhonePage(chrome, url, shotPath);
    assert.ok(m.vw >= 360 && m.vw <= 430, `viewport width should be phone-like, got ${m.vw}`);
    assert.equal(m.tabCount, 6);
    const names = m.tabs.map((tab) => tab.tab);
    assert.deepEqual(names, ["week", "health", "renewals", "diary", "workout", "money"]);
    for (const tab of m.tabs) {
      assert.ok(tab.w >= 20, `${tab.tab} should be wide enough to tap, got ${tab.w}`);
      assert.ok(tab.x >= -1, `${tab.tab} overflows left (${tab.x})`);
      assert.ok(tab.right <= m.vw + 1, `${tab.tab} overflows right (${tab.right} > ${m.vw})`);
      assert.ok(tab.y >= 0 && tab.bottom <= m.vh + 1, `${tab.tab} is not fully in the viewport`);
    }
    assert.ok(m.tabbar.bottom <= m.vh + 1 && m.tabbar.top < m.vh, "tab bar is on screen");
    assert.ok(m.iframe.h >= 500, `tracker frame should stay usable, got ${m.iframe.h}`);
    assert.ok(m.summary.h > 100 && m.summary.top <= m.iframe.top, "summary cards sit above the tracker");
    assert.ok(m.panel.scrollH > m.panel.clientH, "panel scrolls so the tracker is reachable below the cards");
    assert.ok(m.panel.bottom <= m.tabbar.top + 2, `panel (${m.panel.bottom}) must not cover the tab bar (${m.tabbar.top})`);
    assert.ok(fs.statSync(shotPath).size > 1000, "screenshot was written");
  } finally {
    server.close();
    try {
      fs.unlinkSync(fixturePath);
    } catch (err) {
      /* ignore */
    }
  }
});
