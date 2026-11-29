# diary-app

Journal entries (title, text, date, photos and videos), Day One import, and
per-entry sync to Supabase. Also embedded, same origin, as the Diary tab of
`personal-hub/` and `money/`.

## Where things live

| What | Where |
| --- | --- |
| Entry text and attachment metadata (`id`, `name`, `mimeType`, `kind`) | `localStorage` plus the `app_state` row `app='diary'` (per-entry `mergeEntries`) |
| Photo/video bytes | IndexedDB `diaryAppMedia` / `attachments` (key = attachment id; thumbnails under `<id>::thumb:v2`), **per device and per browser** |
| Backup of photo/video bytes | private Cloudflare R2 bucket `diary-media` (via the JWT-gated Worker), object `<auth user id>/<attachment id>`. The original Supabase Storage bucket is kept as a read fallback |

Before the bucket existed, bytes never left the device that imported them, so
other devices (and the hub on another browser) showed "not on this device".

## Media backup

Files: `media-sync.js` (upload/download logic, no DOM), `media-store.js`
(IndexedDB plus a remote fallback), `script.js` (the "Photos & videos backup"
panel), `workers/diary-media/` (the JWT-gated Worker and 9.5 GB cap),
`shared/diary-media-storage.sql` (the original Supabase bucket, still used as
a read fallback).

- **One-time button.** "Upload photos & videos from this device" sits in the
  "Photos & videos backup" panel near the bottom of the page (after Export),
  standalone and inside the hub iframe. Run it in the browser that actually
  shows the photos. It lists what is already in the bucket, skips those, asks
  for confirmation with the size, then uploads with a progress bar. Tap it
  again to resume after a failure or a Stop.
- **Local miss.** `MediaStore.getBlob(id)` reads IndexedDB first. On a miss it
  downloads from R2 first, then from the Supabase bucket if R2 does not have
  the file, and caches with `putBlobIfAbsent` (never overwrites a local file).
  Thumbnail keys (`::`) are never fetched remotely. Confirmed not-found is
  remembered for the session; network trouble backs off 15 s.
- **New attachments.** After Save, just the new files upload in the background.
  Failures are quiet and never block saving; the button finishes the rest.
  Day One imports do not auto-upload (hint shown), use the button.
- **Order and limits.** Photos before videos, smaller first, so a full bucket
  costs videos before photos. JPEGs are uploaded at full size. R2's free
  allowance is 10 GB; the Worker refuses any upload that would take the bucket
  past 9.5 GB, and the backup panel shows current usage plus the message
  "Cloud storage nearly full (9.5 GB of the free 10 GB) — uploads paused so
  you're never charged" when that happens. Per-file limit is 100 MB (the
  workers.dev request body cap). Local data is untouched either way.

### iOS Safari and how uploads are sent

Uploads are a raw `PUT` of an `ArrayBuffer` with an explicit `Content-Type`
(and `Content-Length`) to the Worker, not a multipart form. That avoids the
iOS Safari bug where a Blob read back from IndexedDB can display fine yet go
out as an **empty** body. If the device cannot read a file, the status line
says so ("Could not read this file on the device (...)") and the run carries
on with the next one. Failures show the real `HTTP <status> <message>` of the
last error. Files uploaded by the first release have no stored type; they are
given their type again when downloaded.

### Safety rules (kept by tests)

- No deletes anywhere: no `.remove(`, no `deleteBlob` or `putBlob` in
  `media-sync.js`, and the bucket has no update or delete policy.
- Uploads never overwrite; HTTP 409 means "already there".
- The backup never calls `save()`, `pushState` or touches `entries` or the
  `app_state` row.
- Orphans: deleting an entry leaves its bucket object behind (by design).
- Access: the Worker checks the Supabase JWT and only allows the signed-in
  user's `<uid>/` folder. The original Supabase bucket still has owner-only
  select/insert RLS and no update or delete policy.

## Tests

```
node --test diary-app/media-sync.test.cjs          # unit tests, no browser
node --test diary-app/media-e2e.test.cjs           # real headless Chrome; skips if none
node --test workers/diary-media/logic.test.mjs     # 9.5 GB cap and CORS helpers
```

The e2e test serves the repo, swaps in a stub `SupaSync` plus an in-page fake
bucket (R2 is disabled in the stub so the Supabase fallback path is exercised),
and checks upload, resume, restore on a device with no local files, and upload
on save.
