// Optional cloud backup for diary photos and videos (Supabase Storage).
//
// Strictly additive. The diary keeps working exactly as before from the
// browser's IndexedDB (media-store.js); this file only
//   1. copies local blobs UP to a private bucket (one tap, or in the
//      background right after an entry with new attachments is saved), and
//   2. lets MediaStore ask the bucket for a file that is missing on this
//      device, caching a successful download in IndexedDB.
//
// Safety rules, enforced by the shape of the code and checked in
// media-sync.test.cjs:
//   - It never reads or writes diary entries or the app_state row.
//   - It never deletes anything, remote or local. The bucket has no
//     update/delete policy and uploads use upsert:false, so a re-run can
//     only add files that are not there yet.
//   - On any failure the local IndexedDB is left exactly as it was. The
//     only local write is caching a successful download into an empty slot.
//   - Progress lives in the bucket itself (what is already uploaded is
//     listed each run), so "resume after a failure" is just tapping again.
//
// Layout: bucket "diary-media", object path "<user id>/<attachment id>".
// SQL and policies: shared/diary-media-storage.sql.
(function (root) {
  const BUCKET = "diary-media";
  // Supabase free plan: 1 GB of storage in total, 50 MB per file.
  const FREE_TIER_BYTES = 1024 * 1024 * 1024;
  const ID_RE = /^[A-Za-z0-9_-]{4,64}$/;
  const MAX_CONSECUTIVE_FAILURES = 3;
  const MAX_FILE_BYTES = 50 * 1024 * 1024; // Supabase free plan per-file limit

  function isSyncableId(id) {
    return typeof id === "string" && ID_RE.test(id);
  }

  function remotePath(userId, id) {
    return `${userId}/${id}`;
  }

  function formatBytes(n) {
    if (!isFinite(n) || n < 0) return "?";
    if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
    if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(n < 100 * 1024 * 1024 ? 1 : 0)} MB`;
    return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  // Turns whatever supabase-js / fetch threw or returned into one of:
  // exists, quota, too-large, auth, not-found, network, error.
  function classifyError(err) {
    if (!err) return { kind: "error", message: "Unknown error", status: 0 };
    const message = String(err.message || err.error || err);
    const status = Number(err.status || err.statusCode || (err.originalError && err.originalError.status) || 0);
    if (status === 409 || /already exists|duplicate/i.test(message)) return { kind: "exists", message, status };
    if (status === 402 || /quota|storage limit|payment required|project is restricted|no space/i.test(message)) return { kind: "quota", message, status };
    if (status === 413 || /maximum allowed size|too large|payload/i.test(message)) return { kind: "too-large", message, status };
    if (status === 404 || /not found|no such object/i.test(message)) return { kind: "not-found", message, status };
    if (status === 401 || status === 403 || /jwt|row-level security|unauthori[sz]ed|not authenticated|invalid claim/i.test(message)) return { kind: "auth", message, status };
    if (!status || /failed to fetch|network|load failed|timeout|offline|abort/i.test(message)) return { kind: "network", message, status };
    return { kind: "error", message, status };
  }

  // Reads a Blob's bytes. iOS Safari can hand back a Blob from IndexedDB that
  // displays fine but sends an EMPTY body when it is posted inside FormData
  // (what supabase-js does for a Blob). Reading the bytes ourselves first gives
  // either the real data or a clear error, and the bytes are then sent raw.
  async function readBytes(blob) {
    let buf = null;
    let firstError = null;
    try {
      if (typeof blob.arrayBuffer === "function") buf = await blob.arrayBuffer();
    } catch (err) {
      firstError = err;
    }
    if ((!buf || buf.byteLength === 0) && typeof FileReader !== "undefined") {
      try {
        buf = await new Promise((resolve, reject) => {
          const fr = new FileReader();
          fr.onload = () => resolve(fr.result);
          fr.onerror = () => reject(fr.error || new Error("FileReader error"));
          fr.readAsArrayBuffer(blob);
        });
      } catch (err) {
        firstError = firstError || err;
      }
    }
    if (!buf || buf.byteLength === 0) {
      const why = firstError ? `${firstError.name || "Error"}: ${firstError.message || "read failed"}` : "0 bytes read";
      const e = new Error(`Could not read this file on the device (${why})`);
      e.readError = true;
      throw e;
    }
    return buf;
  }

  const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // client: a supabase-js client (or null when not configured / offline lib)
  // store:  MediaStore (getLocalBlob / putBlobIfAbsent)
  function create({ client, store, bucket = BUCKET, sleep = defaultSleep, now = () => Date.now(), mimeFor = null }) {
    const notFound = new Set(); // ids the bucket confirmed it does not have (this page load)
    const inflight = new Map(); // id -> Promise<Blob|null>
    let backoffUntil = 0; // after a network/auth failure, stop asking for a bit

    function available() {
      return !!(client && client.storage && client.auth);
    }

    async function userId() {
      if (!available()) return null;
      try {
        const { data } = await client.auth.getSession();
        return (data && data.session && data.session.user && data.session.user.id) || null;
      } catch (err) {
        return null;
      }
    }

    // ---- download on a local miss (used through MediaStore.getBlob) ----
    async function fetchRemoteUncached(id) {
      const uid = await userId();
      if (!uid) return null;
      let result;
      try {
        result = await client.storage.from(bucket).download(remotePath(uid, id));
      } catch (err) {
        result = { data: null, error: err };
      }
      if (result.error || !result.data) {
        const { kind } = classifyError(result.error);
        if (kind === "not-found") notFound.add(id);
        else backoffUntil = now() + 15000;
        return null;
      }
      let data = result.data;
      // Files uploaded by the first release were stored without a type
      // (application/octet-stream); give them back their real one for display.
      if ((!data.type || data.type === "application/octet-stream") && mimeFor) {
        const type = mimeFor(id);
        if (type) data = new Blob([data], { type });
      }
      try {
        await store.putBlobIfAbsent(id, data); // cache; failure to cache still returns the file
      } catch (err) {
        /* device storage full or blocked: show it anyway */
      }
      return data;
    }

    function fetchRemote(id) {
      if (!available() || !isSyncableId(id) || notFound.has(id) || now() < backoffUntil) return Promise.resolve(null);
      if (inflight.has(id)) return inflight.get(id);
      const p = fetchRemoteUncached(id).finally(() => inflight.delete(id));
      inflight.set(id, p);
      return p;
    }

    // ---- what is already in the bucket ----
    // Resolves { ok: true, ids: Map(id -> bytes), bytes } or { ok: false, error }.
    async function listRemote(uid) {
      const ids = new Map();
      let bytes = 0;
      const page = 1000;
      for (let offset = 0; ; offset += page) {
        let res;
        try {
          res = await client.storage.from(bucket).list(uid, { limit: page, offset, sortBy: { column: "name", order: "asc" } });
        } catch (err) {
          return { ok: false, error: classifyError(err) };
        }
        if (res.error) return { ok: false, error: classifyError(res.error) };
        const rows = res.data || [];
        for (const row of rows) {
          if (!row || !row.name) continue;
          const size = Number(row.metadata && row.metadata.size) || 0;
          ids.set(row.name, size);
          bytes += size;
        }
        if (rows.length < page) break;
      }
      return { ok: true, ids, bytes };
    }

    // ---- planning ----
    // attachments: [{ id, kind, mimeType, name }] from the diary entries.
    // Reads local blobs only to learn their size; nothing is changed.
    async function plan(attachments) {
      const uid = await userId();
      if (!available() || !uid) return { ok: false, reason: "not-signed-in" };
      const remote = await listRemote(uid);
      const seen = new Set();
      const pending = [];
      let alreadyRemote = 0;
      let notLocal = 0;
      let pendingBytes = 0;
      for (const att of attachments || []) {
        if (!att || !isSyncableId(att.id) || seen.has(att.id)) continue;
        seen.add(att.id);
        const blob = await store.getLocalBlob(att.id);
        if (!blob) {
          notLocal += 1;
          continue;
        }
        if (remote.ok && remote.ids.has(att.id)) {
          alreadyRemote += 1;
          continue;
        }
        pending.push({ id: att.id, kind: att.kind === "video" ? "video" : "image", mimeType: att.mimeType || blob.type || "", size: blob.size || 0 });
        pendingBytes += blob.size || 0;
      }
      // Photos first, videos last, smaller first inside each group: if the
      // free-tier limit is hit, the many photos are already safe.
      pending.sort((a, b) => (a.kind === b.kind ? a.size - b.size : a.kind === "image" ? -1 : 1));
      const remoteBytes = remote.ok ? remote.bytes : null;
      const projectedBytes = remoteBytes === null ? null : remoteBytes + pendingBytes;
      return {
        ok: true,
        uid,
        pending,
        pendingBytes,
        alreadyRemote,
        notLocal,
        remoteKnown: remote.ok,
        remoteBytes,
        projectedBytes,
        overFreeTier: projectedBytes !== null && projectedBytes > FREE_TIER_BYTES,
      };
    }

    // ---- upload ----
    // One local blob -> bucket. Never modifies local data.
    // Resolves { status: uploaded | exists | missing | too-large | quota | auth | failed, message? }
    async function uploadOne(uid, item) {
      let blob;
      try {
        blob = await store.getLocalBlob(item.id);
      } catch (err) {
        return { status: "failed", message: "Could not read this file on the device (IndexedDB error)" };
      }
      if (!blob) return { status: "missing" };
      if (blob.size > MAX_FILE_BYTES) return { status: "too-large", message: `File is ${formatBytes(blob.size)}, over the 50 MB per-file limit` };
      if (blob.size === 0) return { status: "failed", message: "This file is empty (0 bytes) on this device" };
      let body;
      try {
        body = await readBytes(blob);
      } catch (err) {
        return { status: "failed", message: err.message, readError: true };
      }
      // Raw bytes plus an explicit Content-Type (a Blob would be wrapped in
      // multipart form data and its type ignored).
      const options = { upsert: false, contentType: item.mimeType || blob.type || "application/octet-stream", cacheControl: "31536000" };
      let last = null;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        let res;
        try {
          res = await client.storage.from(bucket).upload(remotePath(uid, item.id), body, options);
        } catch (err) {
          res = { error: err };
        }
        if (!res.error) { notFound.delete(item.id); return { status: "uploaded" }; }
        last = classifyError(res.error);
        if (last.kind === "exists") { notFound.delete(item.id); return { status: "exists" }; }
        if (last.kind === "quota" || last.kind === "too-large" || last.kind === "auth") return { status: last.kind, message: last.message, httpStatus: last.status };
        if (last.kind !== "network") break;
        await sleep(1000 * (attempt + 1));
      }
      return { status: "failed", message: last && last.message, httpStatus: last && last.status };
    }

    // Uploads plan.pending in order. onProgress({done, total, bytesDone, bytesTotal, item}).
    // shouldStop(): return true to stop cleanly between files.
    async function run(thePlan, { onProgress, shouldStop } = {}) {
      const summary = { uploaded: 0, exists: 0, missing: 0, tooLarge: [], failed: 0, stoppedReason: null, remaining: 0, uploadedBytes: 0, lastError: null };
      const items = thePlan.pending;
      let consecutiveFailures = 0;
      let bytesDone = 0;
      for (let i = 0; i < items.length; i += 1) {
        if (shouldStop && shouldStop()) {
          summary.stoppedReason = "cancelled";
          summary.remaining = items.length - i;
          return summary;
        }
        const item = items[i];
        const res = await uploadOne(thePlan.uid, item);
        if (res.message && res.status !== "uploaded" && res.status !== "exists") {
          summary.lastError = { id: item.id, kind: res.status, status: res.httpStatus || 0, message: String(res.message).slice(0, 200) };
        }
        if (res.status === "uploaded") {
          summary.uploaded += 1;
          summary.uploadedBytes += item.size;
          consecutiveFailures = 0;
        } else if (res.status === "exists") {
          summary.exists += 1;
          consecutiveFailures = 0;
        } else if (res.status === "missing") {
          summary.missing += 1;
        } else if (res.status === "too-large") {
          summary.tooLarge.push(item.id);
        } else if (res.status === "quota" || res.status === "auth") {
          summary.stoppedReason = res.status;
          summary.remaining = items.length - i;
          return summary;
        } else {
          summary.failed += 1;
          // A file this device cannot read is that file's problem, not the connection's: carry on with the rest.
          if (!res.readError) consecutiveFailures += 1;
          if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
            summary.stoppedReason = "errors";
            summary.remaining = items.length - i - 1;
            return summary;
          }
        }
        bytesDone += item.size;
        if (onProgress) onProgress({ done: i + 1, total: items.length, bytesDone, bytesTotal: thePlan.pendingBytes, item });
      }
      return summary;
    }

    // Background upload of just-saved attachments (no listing, no prompt).
    // A 409 from the bucket means it is already there. Stops at the first
    // quota/auth problem and reports it; local data is never touched.
    async function uploadPending(attachments) {
      const uid = await userId();
      if (!available() || !uid) return { ok: false, reason: "not-signed-in", uploaded: 0, failed: 0, stoppedReason: null };
      const pending = [];
      const seen = new Set();
      for (const att of attachments || []) {
        if (!att || !isSyncableId(att.id) || seen.has(att.id)) continue;
        seen.add(att.id);
        pending.push({ id: att.id, kind: att.kind === "video" ? "video" : "image", mimeType: att.mimeType || "", size: 0 });
      }
      const summary = await run({ uid, pending, pendingBytes: 0 });
      return { ok: true, ...summary };
    }

    return { available, userId, fetchRemote, listRemote, plan, uploadOne, run, uploadPending };
  }

  // Plain-English result for the status line under the button.
  function describeSummary(summary, thePlan) {
    const parts = [];
    const total = thePlan ? thePlan.pending.length : summary.uploaded + summary.exists + summary.failed;
    const why = summary.lastError ? ` Last error: ${summary.lastError.status ? `HTTP ${summary.lastError.status} ` : ""}${summary.lastError.message} (file ${String(summary.lastError.id).slice(0, 6)}…).` : "";
    if (!summary.stoppedReason && !summary.failed && !summary.tooLarge.length) {
      parts.push(`Done. ${summary.uploaded} uploaded${summary.exists ? `, ${summary.exists} were already there` : ""}.`);
      return parts.join(" ");
    }
    parts.push(`${summary.uploaded} of ${total} uploaded this run (${summary.uploadedBytes ? formatBytes(summary.uploadedBytes) : "0 KB"}).`);
    if (summary.stoppedReason === "quota") {
      parts.push("Stopped: the cloud storage limit was reached (the free plan holds 1 GB). Everything uploaded so far is kept and nothing on this device was changed. Free up space or upgrade the Supabase plan, then tap again to carry on.");
    } else if (summary.stoppedReason === "auth") {
      parts.push("Stopped: you were signed out or storage refused access. Sign in again, then tap the button to carry on." + why);
    } else if (summary.stoppedReason === "errors") {
      parts.push("Stopped after repeated errors. Nothing on this device was changed. Tap again to resume where it left off." + why);
    } else if (summary.stoppedReason === "cancelled") {
      parts.push("Stopped. Tap again to resume where it left off.");
    }
    if (summary.tooLarge.length) {
      parts.push(`${summary.tooLarge.length} file(s) are over the per-file size limit (50 MB on the free plan) and were skipped; they stay on this device.`);
    }
    if (summary.failed && !summary.stoppedReason) parts.push(`${summary.failed} file(s) failed; tap again to retry them.${why}`);
    return parts.join(" ");
  }

  const api = { BUCKET, FREE_TIER_BYTES, MAX_FILE_BYTES, readBytes, isSyncableId, remotePath, formatBytes, classifyError, create, describeSummary };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.MediaSync = api;
})(typeof window !== "undefined" ? window : globalThis);
