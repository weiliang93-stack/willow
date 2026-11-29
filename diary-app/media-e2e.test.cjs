// Browser check for the diary media backup, in a real (headless) Chrome.
// Run from the repo root: node --test diary-app/media-e2e.test.cjs
// Needs google-chrome / chromium on PATH; skips otherwise.
// The real diary-app page and scripts run against a stub SupaSync and an
// in-page fake Storage bucket. All content is fictional.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const os = require("node:os");

const ROOT = path.join(__dirname, "..");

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


const STUB = `<script>
(function () {
  const today = (() => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); })();
  const mk = (id, n) => ({ id: "entry" + n, date: today, title: "", text: "fictional entry " + n, createdAt: "2026-01-0" + n + "T00:00:00Z", updatedAt: "2026-01-0" + n + "T00:00:00Z",
    attachments: id ? [{ id, name: id + ".jpg", mimeType: "image/jpeg", kind: "image" }] : [] });
  localStorage.setItem("diaryApp.entries", JSON.stringify([mk("photoaaa01", 1), mk("photobbb02", 2), mk("photoccc03", 3), mk("photogone04", 4)]));
  window.DIARY_R2_WORKER_URL = "";
  window.__bucket = new Map();
  window.__uploads = [];
  window.__downloads = [];
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: "user-1" } } } }) },
    storage: { from: () => ({
      upload: async (p, blob, opts) => { window.__uploads.push({ p, upsert: opts.upsert, type: opts.contentType, raw: blob instanceof ArrayBuffer }); if (window.__bucket.has(p)) return { error: { status: 409, message: "The resource already exists" } }; window.__bucket.set(p, blob instanceof Blob ? blob : new Blob([blob], { type: opts.contentType })); return { data: { path: p } }; },
      download: async (p) => { window.__downloads.push(p); const b = window.__bucket.get(p); return b ? { data: b } : { error: { status: 404, message: "Object not found" } }; },
      list: async (prefix) => ({ data: [...window.__bucket.entries()].filter(([p]) => p.startsWith(prefix + "/")).map(([p, b]) => ({ name: p.slice(prefix.length + 1), metadata: { size: b.size } })) }),
    }) },
  };
  window.SupaSync = { configured: true, pullState: async () => null, pushState() {}, pushStateNow: async () => true, mountAuthGate: (el, cb) => { el.style.display = "none"; cb({ id: "user-1" }); }, signOut() {}, invokeFunction: async () => ({ ok: false }), getClient: () => client };
})();
</script>`;

function fixtureHtml() {
  let html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  html = html.replace(/<script src="\.\.\/shared\/supabase-config\.js"><\/script>\s*/, "");
  html = html.replace(/<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase[^>]*><\/script>\s*/, "");
  html = html.replace(/<script src="\.\.\/shared\/supabase-sync\.js[^>]*><\/script>\s*/, STUB + "\n  ");
  html = html.replace(/<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/jszip[^>]*><\/script>\s*/, "");
  return html;
}

async function evalIn(session, expression) {
  const r = await session.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`page error: ${r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text}`);
  return r.result.value;
}

async function waitFor(session, expression, what, ms = 15000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const v = await evalIn(session, expression);
    if (v) return v;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`timed out waiting for ${what}`);
}

test("diary media backup in a real browser: upload, restore on a device without the files, upload on save", async (t) => {
  const chrome = findChrome();
  if (!chrome) {
    t.skip("no Chrome/Chromium on PATH");
    return;
  }
  const fixtureName = "diary-app/_e2e-fixture.html";
  const fixturePath = path.join(ROOT, fixtureName);
  fs.writeFileSync(fixturePath, fixtureHtml());
  const server = await startServer(ROOT);
  const port = server.address().port;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "diary-chrome-"));
  const proc = spawn(chrome, ["--headless=new", "--disable-gpu", "--no-sandbox", "--disable-dev-shm-usage", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  try {
    const dt = await waitForDevtoolsPort(proc);
    const targets = await fetch(`http://127.0.0.1:${dt}/json/list`).then((r) => r.json());
    const page = targets.find((x) => x.type === "page") || targets[0];
    const s = await openPage(page.webSocketDebuggerUrl);
    await s.send("Page.enable");
    await s.send("Runtime.enable");
    await s.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true, screenWidth: 390, screenHeight: 844 });
    await s.send("Page.navigate", { url: `http://127.0.0.1:${port}/${fixtureName}` });
    await waitFor(s, `typeof MediaSync !== "undefined" && typeof render === "function" && !!document.getElementById("media-upload-btn")`, "the diary page to load");

    // This "device" has three real photos; the fourth entry's photo is not here.
    await evalIn(s, `(async () => {
      for (const id of ["photoaaa01", "photobbb02", "photoccc03"]) {
        const c = document.createElement("canvas"); c.width = 640; c.height = 480;
        const g = c.getContext("2d"); g.fillStyle = "#" + (id.charCodeAt(5) * 9973 % 0xffffff).toString(16).padStart(6, "0"); g.fillRect(0, 0, 640, 480);
        const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.9));
        await MediaStore.putBlob(id, blob);
      }
      return true;
    })()`);

    assert.equal(await evalIn(s, `document.getElementById("media-upload-btn").textContent`), "Upload photos & videos from this device");
    await evalIn(s, `window.confirm = (q) => { window.__asked = q; return true; }; document.getElementById("media-upload-btn").click(); true`);
    await waitFor(s, `/^Done\\./.test(document.getElementById("media-upload-status").textContent)`, "the upload to finish");
    const afterUpload = JSON.parse(await evalIn(s, `JSON.stringify({ bucket: [...window.__bucket.keys()].sort(), uploads: window.__uploads, asked: window.__asked, status: document.getElementById("media-upload-status").textContent })`));
    assert.deepEqual(afterUpload.bucket, ["user-1/photoaaa01", "user-1/photobbb02", "user-1/photoccc03"]);
    assert.ok(afterUpload.uploads.every((u) => u.upsert === false && u.type === "image/jpeg" && u.raw === true), "raw bytes with a Content-Type, not a Blob");
    assert.match(afterUpload.asked, /Upload 3 photos\/videos/);
    assert.match(afterUpload.status, /^Done\. 3 uploaded/);

    // Tap again: nothing left, nothing re-sent.
    await evalIn(s, `document.getElementById("media-upload-btn").click(); true`);
    await waitFor(s, `/Nothing left to upload/.test(document.getElementById("media-upload-status").textContent)`, "the second tap to report nothing left");
    assert.equal(await evalIn(s, `window.__uploads.length`), 3);

    // A different device: no local files. The hub/diary should fetch them from the bucket.
    await evalIn(s, `(async () => {
      for (const id of ["photoaaa01", "photobbb02", "photoccc03"]) { await MediaStore.deleteBlob(id); await MediaStore.deleteBlob(id + "::thumb:v2"); }
      window.__downloads.length = 0;
      render();
      return true;
    })()`);
    await waitFor(s, `document.querySelectorAll("#selected-day-entries [data-media-id] img").length === 3`, "photos to appear from the bucket");
    const restored = JSON.parse(await evalIn(s, `JSON.stringify({ missing: [...document.querySelectorAll("#selected-day-entries .thumb-missing")].map((n) => n.dataset.mediaId), downloads: window.__downloads.slice().sort() })`));
    assert.deepEqual(restored.missing, ["photogone04"], "only the photo that was never uploaded still says not on this device");
    assert.ok(restored.downloads.includes("user-1/photoaaa01"));
    assert.ok(await evalIn(s, `MediaStore.getLocalBlob("photoaaa01").then((b) => !!b)`), "downloaded file is cached on this device");

    // New attachment: uploads right after Save.
    await evalIn(s, `(async () => {
      const c = document.createElement("canvas"); c.width = 320; c.height = 240; c.getContext("2d").fillRect(0, 0, 320, 240);
      const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.9));
      await handleFilesSelected([new File([blob], "new.jpg", { type: "image/jpeg" })]);
      entryTextInput.value = "fictional new entry";
      entryForm.requestSubmit();
      return true;
    })()`);
    await waitFor(s, `window.__bucket.size === 4`, "the new photo to upload on save");
    const entriesAfter = await evalIn(s, `JSON.parse(localStorage.getItem("diaryApp.entries")).length`);
    assert.equal(entriesAfter, 5, "saving added one entry; nothing was removed or rewritten by the backup");

    const shot = await s.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(path.join(os.tmpdir(), "diary-media-backup-390.png"), Buffer.from(shot.data, "base64"));
    s.ws.close();
  } finally {
    proc.kill("SIGKILL");
    server.close();
    fs.rmSync(fixturePath, { force: true });
  }
});
