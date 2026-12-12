/* Static shell for clinic/ and templates-app/.
   Cache-first for those same-origin files, with old willow-clinic-shell-
   caches deleted on activate. API and CDN calls are network-first and
   fall through on failure so the page can use its existing localStorage
   copy. personal-hub and family-hub are not cached and not rewritten. */
const VERSION = "20261213";
const CACHE = "willow-clinic-shell-" + VERSION;

function isApi(url) {
  const host = url.hostname;
  return host.endsWith("supabase.co")
    || host.endsWith("workers.dev")
    || host.endsWith("googleapis.com")
    || host.endsWith("gstatic.com")
    || host === "cdn.jsdelivr.net";
}

function isShell(url) {
  return url.origin === self.location.origin
    && /\/(clinic|templates-app|shared|teleconsult-tracker)\//.test(url.pathname);
}

function precache() {
  if (self.location.pathname.indexOf("/templates-app/") !== -1) {
    return [
      "index.html",
      "style.css?v=20261212g",
      "script.js?v=20261212g",
      "template-fill.js?v=20261212b",
      "consult-speed.js?v=20261212b",
      "paeds-dose.js?v=20261212b",
      "clinical-scores.js?v=20261212b",
      "consult-tools.js?v=20261212b",
      "phase2-ui.js?v=20261212f",
      "chronic-review.js?v=20261212c",
      "patient-copy.js?v=20261212c",
      "sg-ref.js?v=20261212c",
      "recent-copies.js?v=20261212c",
      "phase3-ui.js?v=20261212e",
      "phase4-tools.js?v=20261212g",
      "phase4-ui.js?v=20261212g",
      "phase5-tools.js?v=20261212g",
      "phase5-ui.js?v=20261212g",
      "phase6-tools.js?v=20261212f",
      "phase6-ui.js?v=20261212f",
      "phase7-tools.js?v=20261212g",
      "phase7-ui.js?v=20261212g",
      "manifest.webmanifest",
      "../shared/supabase-config.js",
      "../shared/supabase-sync.js",
      "../shared/clinic-icon-180.png",
      "../shared/clinic-icon-192.png",
    ];
  }
  return [
    "index.html",
    "style.css?v=20261212f",
    "script.js?v=20261212f",
    "theme-sync.js?v=20261212f",
    "manifest.webmanifest",
    "../teleconsult-tracker/style.css?v=20261212f",
    "../teleconsult-tracker/script.js?v=20261212f",
    "../templates-app/phase6-tools.js?v=20261212f",
    "../templates-app/consult-tools.js?v=20261212b",
    "../shared/supabase-config.js",
    "../shared/supabase-sync.js",
    "../shared/clinic-icon-180.png",
    "../shared/clinic-icon-192.png",
  ];
}

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return cache.addAll(precache()).catch(function () { return null; });
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (key) {
        return key.indexOf("willow-clinic-shell-") === 0 && key !== CACHE;
      }).map(function (key) { return caches.delete(key); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  if (event.request.method !== "GET") return;
  var url;
  try { url = new URL(event.request.url); } catch (err) { return; }
  if (isApi(url)) {
    event.respondWith(fetch(event.request).catch(function () {
      return caches.match(event.request).then(function (hit) {
        return hit || Promise.reject(new Error("offline"));
      });
    }));
    return;
  }
  if (!isShell(url)) return;
  event.respondWith(
    caches.match(event.request).then(function (hit) {
      if (hit) return hit;
      return fetch(event.request).then(function (response) {
        if (response && response.ok) {
          var copy = response.clone();
          caches.open(CACHE).then(function (cache) { cache.put(event.request, copy); });
        }
        return response;
      });
    })
  );
});
