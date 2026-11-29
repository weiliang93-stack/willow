// IndexedDB-backed storage for diary attachment blobs (photos/videos).
//
// Entry metadata (title, text, date, and each attachment's id/name/type)
// lives in localStorage and syncs via SupaSync like the other willow apps.
// The actual media bytes do not — a video can easily be tens of MB, far
// past what's sane for localStorage or a synced JSON blob — so they're
// kept here, in this browser's IndexedDB only. An entry opened on a
// different device will show its text but a "not available on this
// device" placeholder for attachments made elsewhere.
//
// Cloud backup (media-sync.js) is strictly additive on top of this:
// getBlob() still answers from IndexedDB first. Only on a local miss does
// it ask the optional remote fallback (R2 first, then the private Supabase Storage bucket)
// and, if that has the file, caches it here for next time. Nothing here is
// ever deleted or overwritten because of a remote failure. Thumbnail cache
// keys ("<id>::thumb:v2") never go to the remote.
(function () {
  const DB_NAME = "diaryAppMedia";
  const STORE_NAME = "attachments";
  const DB_VERSION = 1;

  let dbPromise = null;

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(STORE_NAME);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  async function putBlob(id, blob) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(blob, id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  // Local IndexedDB only; never touches the network.
  async function getLocalBlob(id) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  // Writes only when nothing is stored under this key yet (IndexedDB `add`
  // refuses an existing key), so a late download can never replace a blob
  // that was saved on this device in the meantime. Resolves true if written.
  async function putBlobIfAbsent(id, blob) {
    const db = await openDb();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const req = tx.objectStore(STORE_NAME).add(blob, id);
      req.onerror = (e) => {
        e.preventDefault(); // already present (or device full): not an error for callers
        resolve(false);
      };
      tx.oncomplete = () => resolve(true);
      tx.onabort = () => resolve(false);
    });
  }

  let remoteFallback = null;
  function setRemoteFallback(fn) {
    remoteFallback = typeof fn === "function" ? fn : null;
  }

  // Local first. On a miss, ask the remote fallback (if one is set and the id
  // is an attachment id rather than a thumbnail key). Any remote problem
  // just means "not available", exactly as before.
  async function getBlob(id) {
    const local = await getLocalBlob(id);
    if (local || !remoteFallback || String(id).includes("::")) return local;
    try {
      return (await remoteFallback(id)) || null;
    } catch (err) {
      return null;
    }
  }

  async function deleteBlob(id) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  const api = { putBlob, putBlobIfAbsent, getBlob, getLocalBlob, deleteBlob, setRemoteFallback };
  if (typeof window !== "undefined") window.MediaStore = api;
  if (typeof module !== "undefined") module.exports = api;
})();
