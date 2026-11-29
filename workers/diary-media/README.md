# diary-media Worker

Private Cloudflare Worker in front of the R2 bucket `diary-media`. The
diary app uploads and downloads photos and videos here, after signing in
with the same Supabase account the rest of willow uses.

The worker URL is `https://diary-media.willow-lwl.workers.dev`. The
bucket itself has no public domain.

## Access

- The browser sends `Authorization: Bearer <Supabase access token>`.
- The Worker checks the token against the project's public JWKS (ES256).
  No JWT secret is stored in the Worker or in this repo.
- Objects live at `<auth user id>/<attachment id>`. A token can only
  read or write its own folder.
- There are no delete or overwrite paths. A second upload of the same id
  returns HTTP 409.

## 9.5 GB cap

Uploads are refused once `usedBytes + incoming` would pass 9.5 GB (SI),
so the free 10 GB R2 allowance is never crossed. The running total is
kept in `_meta/usage.json` and updated on each successful PUT. The
bucket is listed only if that file is missing, not on every request.

The diary app shows current usage in the backup panel, and the pause
message: "Cloud storage nearly full (9.5 GB of the free 10 GB) — uploads
paused so you're never charged".

Per-file limit is 100 MB (the workers.dev request body cap). Existing
files are all well under that.

## CORS

The bucket and the Worker allow `https://weiliang93-stack.github.io`.

## Tests

```
node --test workers/diary-media/logic.test.mjs
```
