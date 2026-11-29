// Run from the repo root: node --test diary-app/media-sync.test.cjs
// All data here is fictional: no diary text, no real ids, no secrets.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// Minimal in-memory IndexedDB, just enough for media-store.js.
function installFakeIndexedDB() {
  const stores = new Map();
  globalThis.indexedDB = {
    open() {
      const req = {};
      setTimeout(() => {
        if (!stores.has("attachments")) stores.set("attachments", new Map());
        const m = stores.get("attachments");
        const db = {
          createObjectStore() {},
          transaction() {
            const tx = {};
            tx.objectStore = () => ({
              get(k) {
                const r = {};
                queueMicrotask(() => {
                  r.result = m.get(k);
                  r.onsuccess && r.onsuccess();
                });
                return r;
              },
              put(v, k) {
                m.set(k, v);
                queueMicrotask(() => tx.oncomplete && tx.oncomplete());
                return {};
              },
              add(v, k) {
                const r = {};
                queueMicrotask(() => {
                  if (m.has(k)) {
                    r.onerror && r.onerror({ preventDefault() {} });
                    queueMicrotask(() => tx.onabort && tx.onabort());
                  } else {
                    m.set(k, v);
                    queueMicrotask(() => tx.oncomplete && tx.oncomplete());
                  }
                });
                return r;
              },
              delete(k) {
                m.delete(k);
                queueMicrotask(() => tx.oncomplete && tx.oncomplete());
                return {};
              },
            });
            return tx;
          },
        };
        req.result = db;
        req.onupgradeneeded && req.onupgradeneeded();
        req.onsuccess && req.onsuccess();
      }, 0);
      return req;
    },
  };
  return stores;
}

const idbStores = installFakeIndexedDB();
const MediaStore = require("./media-store.js");
const MediaSync = require("./media-sync.js");

const noSleep = async () => {};
const MB = 1024 * 1024;
const blobOf = (n, type = "image/jpeg") => new Blob([new Uint8Array(n)], { type });

// A spy store over a Map: records every write/delete so tests can prove
// uploads never touch local data.
function spyStore(initial = {}) {
  const data = new Map(Object.entries(initial));
  const log = { put: 0, add: 0, del: 0 };
  return {
    data,
    log,
    async getLocalBlob(id) {
      return data.get(id) || null;
    },
    async putBlobIfAbsent(id, blob) {
      log.add += 1;
      if (data.has(id)) return false;
      data.set(id, blob);
      return true;
    },
    async putBlob() {
      log.put += 1;
      throw new Error("putBlob must not be called");
    },
    async deleteBlob() {
      log.del += 1;
      throw new Error("deleteBlob must not be called");
    },
  };
}

// Fake supabase-js client with no remove(): any attempt to delete throws.
function fakeClient({ uid = "user-1", remote = new Map(), hooks = {} } = {}) {
  const calls = { upload: [], download: [], list: [] };
  return {
    calls,
    remote,
    auth: { async getSession() { return { data: { session: uid ? { user: { id: uid }, access_token: "tok" } : null } }; } },
    storage: {
      from(bucket) {
        assert.equal(bucket, "diary-media");
        return {
          async upload(p, blob, opts) {
            // supabase-js sends a Blob as multipart (type ignored) but an ArrayBuffer as a raw body with Content-Type.
            const raw = blob instanceof ArrayBuffer;
            calls.upload.push({ path: p, opts, size: raw ? blob.byteLength : blob.size, raw });
            const err = hooks.upload && hooks.upload(p, calls.upload.length);
            if (err) return { error: err };
            if (remote.has(p)) return { error: { status: 409, message: "The resource already exists" } };
            remote.set(p, raw ? new Blob([blob], { type: opts.contentType }) : blob);
            return { data: { path: p } };
          },
          async download(p) {
            calls.download.push(p);
            const err = hooks.download && hooks.download(p, calls.download.length);
            if (err) return { error: err };
            const b = remote.get(p);
            return b ? { data: b } : { error: { status: 404, message: "Object not found" } };
          },
          async list(prefix, opts) {
            calls.list.push(prefix);
            if (hooks.list) { const err = hooks.list(); if (err) return { error: err }; }
            const rows = [...remote.entries()]
              .filter(([p]) => p.startsWith(`${prefix}/`))
              .map(([p, b]) => ({ name: p.slice(prefix.length + 1), metadata: { size: b.size } }));
            return { data: rows.slice(opts.offset, opts.offset + opts.limit) };
          },
        };
      },
    },
  };
}

const att = (id, kind = "image", mimeType = "image/jpeg") => ({ id, kind, mimeType, name: `${id}.bin` });

test("error classification covers the cases the UI explains", () => {
  const k = (e) => MediaSync.classifyError(e).kind;
  assert.equal(k({ status: 409, message: "The resource already exists" }), "exists");
  assert.equal(k({ statusCode: "409", message: "x" }), "exists");
  assert.equal(k({ status: 413, message: "The object exceeded the maximum allowed size" }), "too-large");
  assert.equal(k({ status: 402, message: "Payment required" }), "quota");
  assert.equal(k({ message: "Storage quota exceeded for this project" }), "quota");
  assert.equal(k({ status: 403, message: "new row violates row-level security policy" }), "auth");
  assert.equal(k({ status: 400, message: "jwt expired" }), "auth");
  assert.equal(k({ status: 404, message: "Object not found" }), "not-found");
  assert.equal(k(new TypeError("Failed to fetch")), "network");
  assert.equal(k({ status: 500, message: "Internal" }), "error");
});

test("ids and paths: only attachment ids go to the bucket, thumbnails never", () => {
  assert.equal(MediaSync.isSyncableId("lx3k9f2abcd12"), true);
  assert.equal(MediaSync.isSyncableId("lx3k9f2abcd12::thumb:v2"), false);
  assert.equal(MediaSync.isSyncableId("../etc"), false);
  assert.equal(MediaSync.remotePath("u1", "abc123"), "u1/abc123");
});

test("plan: skips what is already uploaded, counts what is not on this device, photos before videos", async () => {
  const store = spyStore({ pic1: blobOf(2 * MB), pic2: blobOf(1 * MB), vid1: blobOf(3 * MB, "video/quicktime"), done1: blobOf(1 * MB) });
  const client = fakeClient({ remote: new Map([["user-1/done1", blobOf(1 * MB)]]) });
  const sync = MediaSync.create({ client, store, sleep: noSleep });
  const plan = await sync.plan([att("vid1", "video", "video/quicktime"), att("pic1"), att("pic2"), att("done1"), att("gone1"), att("pic1")]);
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.pending.map((p) => p.id), ["pic2", "pic1", "vid1"]);
  assert.equal(plan.alreadyRemote, 1);
  assert.equal(plan.notLocal, 1);
  assert.equal(plan.pendingBytes, 6 * MB);
  assert.equal(plan.remoteBytes, 1 * MB);
  assert.equal(plan.overFreeTier, false);
  assert.equal(store.log.del + store.log.put, 0);
});

test("plan flags a projected total over the 9.5 GB pause cap", async () => {
  const store = spyStore({ pic1: blobOf(5 * MB) });
  const client = fakeClient({ remote: new Map([["user-1/big", { size: MediaSync.CAP_BYTES - MB }]]) });
  const sync = MediaSync.create({ client, store, sleep: noSleep });
  const plan = await sync.plan([att("pic1")]);
  assert.equal(plan.overFreeTier, true);
  assert.ok(plan.projectedBytes > MediaSync.CAP_BYTES);
});

test("plan needs a signed-in user and never throws when the listing fails", async () => {
  const store = spyStore({ pic1: blobOf(MB) });
  const anon = MediaSync.create({ client: fakeClient({ uid: null }), store, sleep: noSleep });
  assert.deepEqual(await anon.plan([att("pic1")]), { ok: false, reason: "not-signed-in" });
  const noList = MediaSync.create({ client: fakeClient({ hooks: { list: () => ({ status: 500, message: "boom" }) } }), store, sleep: noSleep });
  const plan = await noList.plan([att("pic1")]);
  assert.equal(plan.ok, true);
  assert.equal(plan.remoteKnown, false);
  assert.equal(plan.pending.length, 1);
});

test("run uploads to <user>/<id> with upsert off, never touching local data", async () => {
  const store = spyStore({ pic1: blobOf(MB), vid1: blobOf(2 * MB, "video/quicktime") });
  const client = fakeClient();
  const sync = MediaSync.create({ client, store, sleep: noSleep });
  const plan = await sync.plan([att("vid1", "video", "video/quicktime"), att("pic1")]);
  const progress = [];
  const summary = await sync.run(plan, { onProgress: (p) => progress.push(p.done) });
  assert.equal(summary.uploaded, 2);
  assert.equal(summary.stoppedReason, null);
  assert.deepEqual(client.calls.upload.map((c) => c.path), ["user-1/pic1", "user-1/vid1"]);
  assert.ok(client.calls.upload.every((c) => c.opts.upsert === false));
  assert.equal(client.calls.upload[0].opts.contentType, "image/jpeg");
  assert.equal(client.calls.upload[1].opts.contentType, "video/quicktime");
  assert.deepEqual(progress, [1, 2]);
  assert.deepEqual(store.log, { put: 0, add: 0, del: 0 });
  assert.equal(store.data.size, 2);
  assert.match(MediaSync.describeSummary(summary, plan), /^Done\. 2 uploaded/);
});

test("uploads send raw bytes with an explicit Content-Type, never a Blob (iOS Safari sent an empty multipart body for IndexedDB blobs)", async () => {
  const store = spyStore({ pic001: blobOf(MB), vid001: blobOf(2 * MB, "video/quicktime") });
  const client = fakeClient();
  const sync = MediaSync.create({ client, store, sleep: noSleep });
  const plan = await sync.plan([att("pic001"), att("vid001", "video", "video/quicktime")]);
  const summary = await sync.run(plan);
  assert.equal(summary.uploaded, 2);
  assert.ok(client.calls.upload.every((c) => c.raw === true), "body is an ArrayBuffer");
  assert.deepEqual(client.calls.upload.map((c) => c.size), [MB, 2 * MB]);
  assert.deepEqual(client.calls.upload.map((c) => c.opts.contentType), ["image/jpeg", "video/quicktime"]);
  assert.equal(client.remote.get("user-1/pic001").type, "image/jpeg");
});

test("a file this device cannot read is reported with the reason and skipped; the run carries on and local data is untouched", async () => {
  const unreadable = blobOf(MB);
  unreadable.arrayBuffer = async () => { throw Object.assign(new Error("The object can not be found here."), { name: "NotFoundError" }); };
  const emptyRead = blobOf(MB);
  emptyRead.arrayBuffer = async () => new ArrayBuffer(0);
  const store = spyStore({ bad001: unreadable, bad002: emptyRead, bad003: unreadable, bad004: unreadable, good01: blobOf(2 * MB) });
  const client = fakeClient();
  const sync = MediaSync.create({ client, store, sleep: noSleep });
  const plan = await sync.plan(["bad001", "bad002", "bad003", "bad004", "good01"].map((id) => att(id)));
  const summary = await sync.run(plan);
  assert.equal(summary.uploaded, 1, "more than 3 unreadable files in a row do not stop the run");
  assert.equal(summary.failed, 4);
  assert.equal(summary.stoppedReason, null);
  assert.match(summary.lastError.message, /Could not read this file on the device/);
  const text = MediaSync.describeSummary(summary, plan);
  assert.match(text, /Last error: .*Could not read this file on the device \((NotFoundError|0 bytes)/);
  assert.deepEqual(store.log, { put: 0, add: 0, del: 0 });
  assert.equal(store.data.size, 5);
});

test("the real HTTP status and message from the server are shown when uploads keep failing", async () => {
  const ids = ["pic001", "pic002", "pic003", "pic004"];
  const store = spyStore(Object.fromEntries(ids.map((id) => [id, blobOf(MB)])));
  const client = fakeClient({ hooks: { upload: () => ({ status: 400, message: "Invalid multipart body" }) } });
  const sync = MediaSync.create({ client, store, sleep: noSleep });
  const plan = await sync.plan(ids.map((id) => att(id)));
  const summary = await sync.run(plan);
  assert.equal(summary.stoppedReason, "errors");
  assert.equal(summary.failed, 3);
  assert.deepEqual({ status: summary.lastError.status, message: summary.lastError.message }, { status: 400, message: "Invalid multipart body" });
  const text = MediaSync.describeSummary(summary, plan);
  assert.match(text, /Last error: HTTP 400 Invalid multipart body \(file pic00/);
  assert.match(text, /^0 of 4 uploaded this run \(0 KB\)/);
  assert.doesNotMatch(text, /check the connection/);
  assert.equal(store.data.size, 4);
});

test("files over the 100 MB upload limit are skipped before they are read into memory", async () => {
  const huge = blobOf(MB);
  Object.defineProperty(huge, "size", { value: 101 * MB });
  huge.arrayBuffer = async () => { throw new Error("must not be read"); };
  const store = spyStore({ big001: huge, pic001: blobOf(MB) });
  const client = fakeClient();
  const sync = MediaSync.create({ client, store, sleep: noSleep });
  const plan = await sync.plan([att("big001", "video", "video/quicktime"), att("pic001")]);
  const summary = await sync.run(plan);
  assert.equal(summary.uploaded, 1);
  assert.deepEqual(summary.tooLarge, ["big001"]);
  assert.equal(client.calls.upload.length, 1);
});

test("a repeat run skips files that are already uploaded (409 counts as done, not failure)", async () => {
  const store = spyStore({ aaa001: blobOf(MB), bbb002: blobOf(MB) });
  const client = fakeClient({ remote: new Map([["user-1/aaa001", blobOf(MB)]]) });
  const sync = MediaSync.create({ client, store, sleep: noSleep });
  // Simulate a listing that missed a1 (e.g. lagging): upload gets a 409 and moves on.
  const summary = await sync.run({ uid: "user-1", pendingBytes: 2 * MB, pending: [{ id: "aaa001", kind: "image", mimeType: "image/jpeg", size: MB }, { id: "bbb002", kind: "image", mimeType: "image/jpeg", size: MB }] });
  assert.equal(summary.exists, 1);
  assert.equal(summary.uploaded, 1);
  assert.equal(summary.failed, 0);
  assert.equal(client.remote.size, 2);
});

test("resume after a connection failure: stops cleanly, a second run uploads only the rest", async () => {
  const ids = ["pic001", "pic002", "pic003", "pic004", "pic005"];
  const store = spyStore(Object.fromEntries(ids.map((id) => [id, blobOf(MB)])));
  let offline = true;
  const client = fakeClient({ hooks: { upload: (p, n) => (n > 2 && offline ? new TypeError("Failed to fetch") : null) } });
  const sync = MediaSync.create({ client, store, sleep: noSleep });
  const plan1 = await sync.plan(ids.map((id) => att(id)));
  const first = await sync.run(plan1);
  assert.equal(first.uploaded, 2);
  assert.equal(first.stoppedReason, "errors");
  assert.match(MediaSync.describeSummary(first, plan1), /Nothing on this device was changed\. Tap again to resume/);
  assert.deepEqual([...client.remote.keys()].sort(), ["user-1/pic001", "user-1/pic002"]);
  assert.equal(store.data.size, 5, "local files untouched");

  offline = false;
  const plan2 = await sync.plan(ids.map((id) => att(id)));
  assert.equal(plan2.alreadyRemote, 2);
  assert.deepEqual(plan2.pending.map((p) => p.id).sort(), ["pic003", "pic004", "pic005"]);
  const second = await sync.run(plan2);
  assert.equal(second.uploaded, 3);
  assert.equal(client.remote.size, 5);
});

test("quota hit: stops, keeps what is uploaded, explains it, local data untouched", async () => {
  const store = spyStore({ pic001: blobOf(MB), pic002: blobOf(MB), pic003: blobOf(MB), vid001: blobOf(MB, "video/quicktime") });
  const client = fakeClient({ hooks: { upload: (p, n) => (n === 3 ? { status: 402, message: "Storage quota exceeded" } : null) } });
  const sync = MediaSync.create({ client, store, sleep: noSleep });
  const plan = await sync.plan([att("vid001", "video", "video/quicktime"), att("pic001"), att("pic002"), att("pic003")]);
  const summary = await sync.run(plan);
  assert.equal(summary.stoppedReason, "quota");
  assert.equal(summary.uploaded, 2);
  assert.equal(summary.remaining, 2);
  assert.equal(client.remote.size, 2, "videos are last, so photos were saved first");
  const text = MediaSync.describeSummary(summary, plan);
  assert.match(text, /9\.5 GB of the free 10 GB/);
  assert.match(text, /uploads paused so you're never charged/);
  assert.match(text, /nothing on this device was changed/);
  assert.deepEqual(store.log, { put: 0, add: 0, del: 0 });
});

test("a file over the per-file limit is skipped and the run carries on", async () => {
  const store = spyStore({ pic001: blobOf(MB), pic002: blobOf(2 * MB) });
  const client = fakeClient({ hooks: { upload: (p) => (p.endsWith("/pic002") ? { status: 413, message: "The object exceeded the maximum allowed size" } : null) } });
  const sync = MediaSync.create({ client, store, sleep: noSleep });
  const plan = await sync.plan([att("pic001"), att("pic002")]);
  const summary = await sync.run(plan);
  assert.equal(summary.uploaded, 1);
  assert.deepEqual(summary.tooLarge, ["pic002"]);
  assert.equal(summary.stoppedReason, null);
  assert.match(MediaSync.describeSummary(summary, plan), /over the per-file size limit/);
});

test("signed out mid-run stops without retry; Stop button stops between files", async () => {
  const store = spyStore({ pic001: blobOf(MB), pic002: blobOf(MB), pic003: blobOf(MB) });
  const authClient = fakeClient({ hooks: { upload: () => ({ status: 403, message: "new row violates row-level security policy" }) } });
  const sync = MediaSync.create({ client: authClient, store, sleep: noSleep });
  const plan = await sync.plan([att("pic001"), att("pic002"), att("pic003")]);
  const summary = await sync.run(plan);
  assert.equal(summary.stoppedReason, "auth");
  assert.equal(authClient.calls.upload.length, 1);

  const client = fakeClient();
  const sync2 = MediaSync.create({ client, store, sleep: noSleep });
  let stop = false;
  const plan2 = await sync2.plan([att("pic001"), att("pic002"), att("pic003")]);
  const cancelled = await sync2.run(plan2, { onProgress: () => { stop = true; }, shouldStop: () => stop });
  assert.equal(cancelled.uploaded, 1);
  assert.equal(cancelled.stoppedReason, "cancelled");
  assert.equal(cancelled.remaining, 2);
});

test("uploadPending (after save) uploads just the new files, tolerates duplicates, needs sign-in", async () => {
  const store = spyStore({ new001: blobOf(MB), new002: blobOf(MB) });
  const client = fakeClient({ remote: new Map([["user-1/new002", blobOf(MB)]]) });
  const sync = MediaSync.create({ client, store, sleep: noSleep });
  const res = await sync.uploadPending([att("new001"), att("new002"), att("new001")]);
  assert.equal(res.ok, true);
  assert.equal(res.uploaded, 1);
  assert.equal(res.exists, 1);
  assert.equal(client.calls.list.length, 0, "no listing needed");
  const anon = MediaSync.create({ client: fakeClient({ uid: null }), store, sleep: noSleep });
  assert.equal((await anon.uploadPending([att("new001")])).ok, false);
  assert.equal((await MediaSync.create({ client: null, store }).uploadPending([att("new001")])).ok, false);
});

test("MediaStore.getBlob: local first; a miss fetches from the bucket and caches it", async () => {
  const mine = blobOf(MB);
  await MediaStore.putBlob("local1", mine);
  const remote = new Map([["user-1/cloud1", blobOf(3 * MB)]]);
  const client = fakeClient({ remote });
  const sync = MediaSync.create({ client, store: MediaStore, sleep: noSleep });
  MediaStore.setRemoteFallback((id) => sync.fetchRemote(id));

  assert.equal((await MediaStore.getBlob("local1")).size, MB);
  assert.equal(client.calls.download.length, 0, "a local hit never asks the bucket");

  const got = await MediaStore.getBlob("cloud1");
  assert.equal(got.size, 3 * MB);
  assert.equal(client.calls.download.length, 1);
  assert.equal((await MediaStore.getLocalBlob("cloud1")).size, 3 * MB, "cached in IndexedDB");
  await MediaStore.getBlob("cloud1");
  assert.equal(client.calls.download.length, 1, "second view is local");
  assert.ok(remote.has("user-1/cloud1"), "bucket copy is still there");
});

test("MediaStore.getBlob: thumbnails never go remote, not-found is remembered, concurrent asks share one download", async () => {
  const client = fakeClient({ remote: new Map([["user-1/slow1", blobOf(MB)]]) });
  const sync = MediaSync.create({ client, store: MediaStore, sleep: noSleep });
  MediaStore.setRemoteFallback((id) => sync.fetchRemote(id));

  assert.equal(await MediaStore.getBlob("nothumb1::thumb:v2"), null);
  assert.equal(client.calls.download.length, 0);

  assert.equal(await MediaStore.getBlob("absent01"), null);
  assert.equal(await MediaStore.getBlob("absent01"), null);
  assert.equal(client.calls.download.length, 1, "a confirmed miss is not asked again this session");

  const [a, b] = await Promise.all([MediaStore.getBlob("slow1"), MediaStore.getBlob("slow1")]);
  assert.equal(a.size, MB);
  assert.equal(b.size, MB);
  assert.equal(client.calls.download.filter((p) => p.endsWith("/slow1")).length, 1);
});

test("a remembered miss is forgotten once that file is uploaded from this device", async () => {
  const remote = new Map();
  const client = fakeClient({ remote });
  const sync = MediaSync.create({ client, store: MediaStore, sleep: noSleep });
  MediaStore.setRemoteFallback((id) => sync.fetchRemote(id));
  assert.equal(await MediaStore.getBlob("later001"), null, "not anywhere yet");
  await MediaStore.putBlob("later001", blobOf(MB));
  assert.equal((await sync.uploadOne("user-1", { id: "later001", mimeType: "image/jpeg", size: MB })).status, "uploaded");
  await MediaStore.deleteBlob("later001");
  assert.equal((await MediaStore.getBlob("later001")).size, MB, "now found in the bucket");
});

test("remote trouble never breaks local viewing: offline gives null, backs off, and a late download cannot replace a local file", async () => {
  let t = 1000;
  const failing = fakeClient({ hooks: { download: () => new TypeError("Failed to fetch") } });
  const sync = MediaSync.create({ client: failing, store: MediaStore, sleep: noSleep, now: () => t });
  MediaStore.setRemoteFallback((id) => sync.fetchRemote(id));
  assert.equal(await MediaStore.getBlob("offline1"), null);
  assert.equal(await MediaStore.getBlob("offline2"), null);
  assert.equal(failing.calls.download.length, 1, "backs off after a network failure instead of hammering");
  t += 20000;
  assert.equal(await MediaStore.getBlob("offline3"), null);
  assert.equal(failing.calls.download.length, 2, "tries again after the pause");

  // putBlobIfAbsent refuses to overwrite an existing local blob.
  await MediaStore.putBlob("keep1", blobOf(MB));
  assert.equal(await MediaStore.putBlobIfAbsent("keep1", blobOf(5 * MB)), false);
  assert.equal((await MediaStore.getLocalBlob("keep1")).size, MB);
  assert.equal(await MediaStore.putBlobIfAbsent("fresh01", blobOf(2 * MB)), true);
  MediaStore.setRemoteFallback(null);
});

test("a downloaded file with no type (first-release uploads) gets its real type back for display", async () => {
  const remote = new Map([["user-1/old0001", new Blob([new Uint8Array(10)], { type: "application/octet-stream" })]]);
  const client = fakeClient({ remote });
  const sync = MediaSync.create({ client, store: MediaStore, sleep: noSleep, mimeFor: (id) => (id === "old0001" ? "video/quicktime" : "") });
  MediaStore.setRemoteFallback((id) => sync.fetchRemote(id));
  const got = await MediaStore.getBlob("old0001");
  assert.equal(got.type, "video/quicktime");
  assert.equal((await MediaStore.getLocalBlob("old0001")).type, "video/quicktime");
});

test("signed-out or unconfigured: fetchRemote is a quiet no-op", async () => {
  const none = MediaSync.create({ client: null, store: spyStore() });
  assert.equal(await none.fetchRemote("abcd1234"), null);
  const anon = MediaSync.create({ client: fakeClient({ uid: null }), store: spyStore() });
  assert.equal(await anon.fetchRemote("abcd1234"), null);
});

test("additive by construction: the sync code cannot delete, rewrite entries, or touch app_state", () => {
  const src = fs.readFileSync(path.join(__dirname, "media-sync.js"), "utf8");
  const code = src.replace(/\/\/.*$/gm, "");
  for (const banned of [/\.remove\(/, /deleteBlob/, /\.putBlob\(/, /pushState/, /app_state/, /localStorage/, /\bentries\b/, /upsert:\s*true/]) {
    assert.doesNotMatch(code, banned, `media-sync.js must not match ${banned}`);
  }
  const script = fs.readFileSync(path.join(__dirname, "script.js"), "utf8");
  const block = script
    .slice(script.indexOf("// --- photos & videos backup"), script.indexOf("function entryTimestamp"))
    .replace(/^\s*\/\/.*$/gm, "");
  assert.ok(block.length > 500);
  assert.doesNotMatch(block, /\bsave\(/);
  assert.doesNotMatch(block, /entries\s*=[^=]/);
  assert.doesNotMatch(block, /pushState|deleteBlob|\.putBlob\(/);
  assert.match(script, /render\(\);\s*backupInBackground\(justAdded\);/, "new attachments upload on save");
});

test("page wiring: the button, script order, and cache-busting", () => {
  const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  assert.match(html, /id="media-upload-btn">Upload photos &amp; videos from this device</);
  const order = ["media-store.js", "media-sync.js", "thumbnail.js", "dayone-import.js", "script.js"].map((f) => html.indexOf(`src="${f}?v=`));
  assert.ok(order.every((i) => i > 0));
  assert.deepEqual([...order].sort((a, b) => a - b), order, "scripts load in dependency order");
  assert.match(html, /shared\/supabase-sync\.js\?v=20261129r2/);
  assert.match(html, /id="media-usage-status"/);
  const sync = fs.readFileSync(path.join(__dirname, "..", "shared", "supabase-sync.js"), "utf8");
  assert.match(sync, /getClient/);
});

test("storage SQL: private bucket, owner-only select and insert, no update or delete", () => {
  const sql = fs.readFileSync(path.join(__dirname, "..", "shared", "diary-media-storage.sql"), "utf8");
  const code = sql.replace(/--.*$/gm, "");
  assert.match(code, /values \('diary-media', 'diary-media', false\)/);
  assert.match(code, /set public = false/);
  assert.match(code, /for select to authenticated/);
  assert.match(code, /for insert to authenticated/);
  assert.doesNotMatch(code, /for (update|delete|all)/i);
  assert.doesNotMatch(code, /to (anon|public)/i);
  assert.equal((code.match(/auth\.uid\(\)/g) || []).length, 2);
  assert.doesNotMatch(code, /app_state/);
});

function jsonRes(status, body, headers = {}) {
  const h = { "Content-Type": "application/json", ...headers };
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: "X",
    headers: { get(name) { return h[name] || h[name.toLowerCase()] || null; } },
    async json() { return body; },
    async arrayBuffer() { return new TextEncoder().encode(JSON.stringify(body)).buffer; },
  };
}

function bytesRes(status, bytes, type = "image/jpeg") {
  const buf = bytes instanceof ArrayBuffer ? bytes : new Uint8Array(bytes).buffer;
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: "X",
    headers: { get(name) { return name.toLowerCase() === "content-type" ? type : null; } },
    async json() { return {}; },
    async arrayBuffer() { return buf; },
  };
}

// In-memory R2 Worker: same routes and cap rules as workers/diary-media/worker.js.
function fakeR2({ remote = new Map(), usedBytes = 0, capBytes = MediaSync.CAP_BYTES, token = "tok", hooks = {} } = {}) {
  const calls = { get: [], put: [], list: 0, usage: 0 };
  async function fetchImpl(url, opts = {}) {
    const u = new URL(url, "https://diary-media.test");
    const headers = opts.headers || {};
    const auth = headers.Authorization || headers.authorization || "";
    if (auth !== `Bearer ${token}`) return jsonRes(401, { error: "auth", message: "Sign in required" });
    if (u.pathname === "/usage") {
      calls.usage += 1;
      if (hooks.usage) { const err = hooks.usage(); if (err) return jsonRes(err.status || 500, err); }
      return jsonRes(200, { usedBytes, capBytes, freeTierBytes: MediaSync.FREE_TIER_BYTES, objectCount: remote.size });
    }
    if (u.pathname === "/list") {
      calls.list += 1;
      if (hooks.list) { const err = hooks.list(); if (err) return jsonRes(err.status || 500, err); }
      const objects = [...remote.entries()].map(([id, b]) => ({ id, size: b.size || b.byteLength || 0 }));
      return jsonRes(200, { objects, usedBytes, capBytes, freeTierBytes: MediaSync.FREE_TIER_BYTES, objectCount: remote.size });
    }
    const m = u.pathname.match(/^\/object\/([A-Za-z0-9_-]{4,64})$/);
    if (!m) return jsonRes(404, { error: "not-found", message: "Not found" });
    const id = m[1];
    if ((opts.method || "GET") === "GET") {
      calls.get.push(id);
      if (hooks.get) { const err = hooks.get(id); if (err) return jsonRes(err.status || 500, err); }
      const b = remote.get(id);
      if (!b) return jsonRes(404, { error: "not-found", message: "Not found" });
      const buf = b instanceof Blob ? await b.arrayBuffer() : b;
      return bytesRes(200, buf, (b.type || "image/jpeg"));
    }
    if (opts.method === "PUT") {
      const size = opts.body && opts.body.byteLength != null ? opts.body.byteLength : Number(headers["Content-Length"] || 0);
      calls.put.push({ id, size, type: headers["Content-Type"], raw: opts.body instanceof ArrayBuffer });
      if (hooks.put) { const err = hooks.put(id, calls.put.length); if (err) return jsonRes(err.status || 500, err); }
      if (remote.has(id)) return jsonRes(409, { error: "exists", message: "Already uploaded" });
      if (usedBytes + size > capBytes) {
        return jsonRes(402, { error: "cap", message: MediaSync.CAP_MESSAGE, usedBytes, capBytes });
      }
      remote.set(id, new Blob([opts.body], { type: headers["Content-Type"] || "application/octet-stream" }));
      usedBytes += size;
      return jsonRes(200, { ok: true, id, size, usedBytes, capBytes });
    }
    return jsonRes(404, { error: "not-found", message: "Not found" });
  }
  return { fetchImpl, calls, remote, get usedBytes() { return usedBytes; } };
}

function r2Sync({ store, remote, usedBytes, capBytes, hooks, clientHooks } = {}) {
  const r2 = fakeR2({ remote, usedBytes, capBytes, hooks });
  const client = fakeClient({ hooks: clientHooks });
  const sync = MediaSync.create({ client, store, sleep: noSleep, r2Url: "https://diary-media.test", fetchImpl: r2.fetchImpl });
  return { r2, client, sync };
}

test("R2: plan lists the Worker, not Supabase, and flags the 9.5 GB cap", async () => {
  const store = spyStore({ pic1: blobOf(2 * MB), done1: blobOf(1 * MB) });
  const { sync, client } = r2Sync({ store, remote: new Map([["done1", blobOf(1 * MB)]]), usedBytes: MediaSync.CAP_BYTES - MB });
  const plan = await sync.plan([att("pic1"), att("done1"), att("gone1")]);
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.pending.map((p) => p.id), ["pic1"]);
  assert.equal(plan.alreadyRemote, 1);
  assert.equal(plan.notLocal, 1);
  assert.equal(plan.overFreeTier, true);
  assert.equal(plan.usedBytes, MediaSync.CAP_BYTES - MB);
  assert.equal(client.calls.list.length, 0, "Supabase is not listed when R2 is configured");
});

test("R2: uploads go to the Worker as raw bytes; Supabase is not written", async () => {
  const store = spyStore({ pic001: blobOf(MB), vid001: blobOf(2 * MB, "video/quicktime") });
  const { sync, r2, client } = r2Sync({ store });
  const plan = await sync.plan([att("pic001"), att("vid001", "video", "video/quicktime")]);
  const summary = await sync.run(plan);
  assert.equal(summary.uploaded, 2);
  assert.ok(r2.calls.put.every((c) => c.raw === true));
  assert.deepEqual(r2.calls.put.map((c) => c.type), ["image/jpeg", "video/quicktime"]);
  assert.equal(client.calls.upload.length, 0);
  assert.equal(store.log.del + store.log.put, 0);
});

test("R2: reads from R2 first, then falls back to Supabase, and caches the result", async () => {
  const store = spyStore();
  const sb = new Map([["user-1/onlysb", blobOf(12, "image/jpeg")]]);
  const r2 = fakeR2({ remote: new Map([["onlyr2", blobOf(10, "image/jpeg")]]) });
  const client = fakeClient({ remote: sb });
  const sync = MediaSync.create({ client, store, sleep: noSleep, r2Url: "https://diary-media.test", fetchImpl: r2.fetchImpl, mimeFor: () => "image/jpeg" });
  const fromR2 = await sync.fetchRemote("onlyr2");
  assert.equal(fromR2.size, 10);
  assert.equal(r2.calls.get[0], "onlyr2");
  assert.equal(client.calls.download.length, 0);
  const fromSb = await sync.fetchRemote("onlysb");
  assert.equal(fromSb.size, 12);
  assert.ok(r2.calls.get.includes("onlysb"));
  assert.deepEqual(client.calls.download, ["user-1/onlysb"]);
  assert.equal(store.data.size, 2);
  assert.equal(store.log.add, 2);
});

test("R2: a cap refusal stops the run, keeps local data, and uses the never-charged message", async () => {
  const store = spyStore({ pic001: blobOf(MB), pic002: blobOf(MB), pic003: blobOf(MB) });
  const { sync, r2 } = r2Sync({ store, usedBytes: MediaSync.CAP_BYTES - MB, capBytes: MediaSync.CAP_BYTES });
  const plan = await sync.plan([att("pic001"), att("pic002"), att("pic003")]);
  const summary = await sync.run(plan);
  assert.equal(summary.uploaded, 1);
  assert.equal(summary.stoppedReason, "quota");
  assert.equal(r2.remote.size, 1);
  const text = MediaSync.describeSummary(summary, plan);
  assert.equal(text.includes(MediaSync.CAP_MESSAGE), true);
  assert.match(text, /nothing on this device was changed/);
  assert.deepEqual(store.log, { put: 0, add: 0, del: 0 });
  const usage = await sync.getUsage();
  assert.equal(usage.atCap, true);
  assert.equal(MediaSync.describeUsage(usage), MediaSync.CAP_MESSAGE);
});

test("R2: a 60 MB file is accepted (the old 50 MB Supabase limit no longer applies)", async () => {
  const store = spyStore({ vid001: blobOf(60 * MB, "video/quicktime") });
  const { sync, r2 } = r2Sync({ store });
  const plan = await sync.plan([att("vid001", "video", "video/quicktime")]);
  const summary = await sync.run(plan);
  assert.equal(summary.uploaded, 1);
  assert.equal(r2.calls.put[0].size, 60 * MB);
  assert.deepEqual(summary.tooLarge, []);
});

test("describeUsage shows current use and the pause point", () => {
  const text = MediaSync.describeUsage({ ok: true, usedBytes: 763357765, capBytes: MediaSync.CAP_BYTES, atCap: false });
  assert.match(text, /Cloud storage: 728 MB of the free 10 GB/);
  assert.match(text, /pause at 9\.5 GB/);
});
