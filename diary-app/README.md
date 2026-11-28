# diary-app

Journal entries (title, text, date, photos and videos), Day One import, and
per-entry sync to Supabase. Also embedded, same origin, as the Diary tab of
`personal-hub/` and `money/`.

## Where things live

| What | Where |
| --- | --- |
| Entry text and attachment metadata (`id`, `name`, `mimeType`, `kind`) | `localStorage` plus the `app_state` row `app='diary'` (per-entry `mergeEntries`) |
| Photo/video bytes | IndexedDB `diaryAppMedia` / `attachments` (key = attachment id; thumbnails under `<id>::thumb:v2`), **per device and per browser** |
| Backup of photo/video bytes | private Supabase Storage bucket `diary-media`, object `<auth user id>/<attachment id>` |

Before the bucket existed, bytes never left the device that imported them, so
other devices (and the hub on another browser) showed "not on this device".

## Media backup

Files: `media-sync.js` (upload/download logic, no DOM), `media-store.js`
(IndexedDB plus a remote fallback), `script.js` (the "Photos & videos backup"
panel), `shared/diary-media-storage.sql` (bucket and policies).

- **One-time button.** "Upload photos & videos from this device" sits in the
  "Photos & videos backup" panel near the bottom of the page (after Export),
  standalone and inside the hub iframe. Run it in the browser that actually
  shows the photos. It lists what is already in the bucket, skips those, asks
  for confirmation with the size, then uploads with a progress bar. Tap it
  again to resume after a failure or a Stop.
- **Local miss.** `MediaStore.getBlob(id)` reads IndexedDB first. On a miss it
  downloads from the bucket and caches with `putBlobIfAbsent` (never overwrites
  a local file). Thumbnail keys (`::`) are never fetched remotely. Confirmed
  not-found is remembered for the session; network trouble backs off 15 s.
- **New attachments.** After Save, just the new files upload in the background.
  Failures are quiet and never block saving; the button finishes the rest.
  Day One imports do not auto-upload (hint shown), use the button.
- **Order and limits.** Photos before videos, smaller first, so a full bucket
  costs videos before photos. JPEGs are uploaded at full size. Free tier is 1 GB
  per project and 50 MB per file: files over 50 MB are skipped and listed,
  and a quota error stops the run with a clear message. Local data is
  untouched either way.

### Safety rules (kept by tests)

- No deletes anywhere: no `.remove(`, no `deleteBlob` or `putBlob` in
  `media-sync.js`, and the bucket has no update or delete policy.
- Uploads use `upsert: false`; HTTP 409 means "already there".
- The backup never calls `save()`, `pushState` or touches `entries` or the
  `app_state` row.
- Orphans: deleting an entry leaves its bucket object behind (by design).
- RLS: authenticated users can select/insert only under their own
  `<auth.uid()>/` folder.

## Tests

```
node --test diary-app/media-sync.test.cjs   # unit tests, no browser
node --test diary-app/media-e2e.test.cjs    # real headless Chrome; skips if none
```

The e2e test serves the repo, swaps in a stub `SupaSync` plus an in-page fake
bucket, and checks upload, resume, restore on a device with no local files,
and upload on save.
