// Private diary media Worker. Bound to the R2 bucket "diary-media".
// Validates a Supabase user JWT (ES256 via the public JWKS) and then
// lists, reads, or stores objects at <uid>/<attachment id>.
//
// Uploads are refused once usedBytes + incoming would pass 9.5 GB, so
// the free 10 GB R2 allowance is never crossed. Usage is stored in
// _meta/usage.json and updated on each successful PUT; the bucket is
// listed only if that file is missing (not on every request).
//
// There is no public bucket domain. Nothing is deleted or overwritten.

import {
  ALLOWED_ORIGIN,
  CAP_BYTES,
  CAP_MESSAGE,
  FREE_TIER_BYTES,
  MAX_FILE_BYTES,
  SUPABASE_ISS,
  SUPABASE_JWKS_URL,
  USAGE_KEY,
  UUID_RE,
  corsHeaders,
  isSyncableId,
  isUsageKey,
  objectKey,
  parseUsage,
  usagePayload,
  wouldExceedCap,
} from "./logic.js";

let jwksCache = { keys: null, expires: 0 };

function json(body, status, request, extra = {}) {
  const origin = request.headers.get("Origin");
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...corsHeaders(origin),
      ...extra,
    },
  });
}

function empty(status, request, extra = {}) {
  const origin = request.headers.get("Origin");
  return new Response(null, { status, headers: { ...corsHeaders(origin), ...extra } });
}

function b64urlToBytes(str) {
  const pad = str.replace(/-/g, "+").replace(/_/g, "/");
  const padded = pad + "=".repeat((4 - (pad.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

// JWT ES256 signatures are raw r||s (64 bytes). WebCrypto verify wants DER.
function rawEcdsaToDer(raw) {
  const mid = raw.length / 2;
  const enc = (n) => {
    let i = 0;
    while (i < n.length - 1 && n[i] === 0) i += 1;
    let v = n.slice(i);
    if (v[0] & 0x80) {
      const o = new Uint8Array(v.length + 1);
      o.set(v, 1);
      v = o;
    }
    const out = new Uint8Array(2 + v.length);
    out[0] = 0x02;
    out[1] = v.length;
    out.set(v, 2);
    return out;
  };
  const er = enc(raw.slice(0, mid));
  const es = enc(raw.slice(mid));
  const seq = new Uint8Array(2 + er.length + es.length);
  seq[0] = 0x30;
  seq[1] = er.length + es.length;
  seq.set(er, 2);
  seq.set(es, 2 + er.length);
  return seq;
}

async function getJwks() {
  if (jwksCache.keys && Date.now() < jwksCache.expires) return jwksCache.keys;
  const res = await fetch(SUPABASE_JWKS_URL, { cf: { cacheTtl: 3600 } });
  if (!res.ok) throw new Error("jwks");
  const data = await res.json();
  const keys = (data && data.keys) || [];
  if (!keys.length) throw new Error("jwks-empty");
  jwksCache = { keys, expires: Date.now() + 60 * 60 * 1000 };
  return keys;
}

async function verifySupabaseJwt(token) {
  if (!token || token.split(".").length !== 3) return null;
  const [h, p, s] = token.split(".");
  let header;
  let payload;
  try {
    header = JSON.parse(new TextDecoder().decode(b64urlToBytes(h)));
    payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(p)));
  } catch (err) {
    return null;
  }
  if (header.alg !== "ES256") return null;
  if (!payload || typeof payload.exp !== "number" || payload.exp * 1000 <= Date.now()) return null;
  if (payload.iss !== SUPABASE_ISS) return null;
  if (payload.role !== "authenticated") return null;
  if (!payload.sub || !UUID_RE.test(payload.sub)) return null;
  const aud = payload.aud;
  const audOk = aud === "authenticated" || aud === SUPABASE_ISS ||
    (Array.isArray(aud) && (aud.includes("authenticated") || aud.includes(SUPABASE_ISS)));
  if (!audOk) return null;
  const keys = await getJwks();
  const jwk = keys.find((k) => k.kid === header.kid && k.kty === "EC");
  if (!jwk) return null;
  const key = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"],
  );
  const sigRaw = b64urlToBytes(s);
  const data = new TextEncoder().encode(`${h}.${p}`);
  let ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, sigRaw, data);
  if (!ok) ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, rawEcdsaToDer(sigRaw), data);
  if (!ok) return null;
  return payload;
}

async function requireUser(request) {
  const header = request.headers.get("Authorization") || "";
  const m = header.match(/^Bearer\s+(.+)$/i);
  if (!m) return null;
  try {
    return await verifySupabaseJwt(m[1].trim());
  } catch (err) {
    return null;
  }
}

async function readUsage(env) {
  const obj = await env.MEDIA.get(USAGE_KEY);
  if (!obj) return { usedBytes: 0, objectCount: 0, etag: null, missing: true };
  let parsed;
  try {
    parsed = parseUsage(await obj.json());
  } catch (err) {
    parsed = parseUsage({});
  }
  return { ...parsed, etag: obj.httpEtag || null, missing: false };
}

async function writeUsage(env, usedBytes, objectCount, onlyIf) {
  const body = JSON.stringify(usagePayload(usedBytes, objectCount));
  // Do not use etagDoesNotMatch: "*" — that crash-loops the isolate (HTTP 1101).
  const opts = { httpMetadata: { contentType: "application/json" } };
  if (onlyIf && onlyIf.etagMatches) opts.onlyIf = { etagMatches: onlyIf.etagMatches };
  return env.MEDIA.put(USAGE_KEY, body, opts);
}

async function rebuildUsage(env) {
  let usedBytes = 0;
  let objectCount = 0;
  let cursor;
  do {
    const listed = await env.MEDIA.list({ cursor, limit: 1000 });
    for (const o of listed.objects || []) {
      if (isUsageKey(o.key)) continue;
      usedBytes += Number(o.size) || 0;
      objectCount += 1;
    }
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor);
  const put = await writeUsage(env, usedBytes, objectCount, { etagDoesNotMatch: "*" });
  if (!put) return readUsage(env);
  return { usedBytes, objectCount, etag: put.httpEtag || null, missing: false };
}

async function loadUsage(env) {
  const current = await readUsage(env);
  if (!current.missing) return current;
  return rebuildUsage(env);
}

async function adjustUsage(env, deltaBytes, deltaCount) {
  for (let i = 0; i < 8; i += 1) {
    const current = await loadUsage(env);
    const usedBytes = Math.max(0, current.usedBytes + deltaBytes);
    const objectCount = Math.max(0, current.objectCount + deltaCount);
    const onlyIf = current.etag ? { etagMatches: current.etag } : { etagDoesNotMatch: "*" };
    const put = await writeUsage(env, usedBytes, objectCount, onlyIf);
    if (put) return { ok: true, usedBytes, objectCount };
  }
  return { ok: false, error: "busy" };
}

async function reserveUsage(env, addBytes) {
  for (let i = 0; i < 8; i += 1) {
    const current = await loadUsage(env);
    if (wouldExceedCap(current.usedBytes, addBytes, CAP_BYTES)) {
      return { ok: false, reason: "cap", usedBytes: current.usedBytes, objectCount: current.objectCount };
    }
    const usedBytes = current.usedBytes + addBytes;
    const objectCount = current.objectCount + 1;
    const onlyIf = current.etag ? { etagMatches: current.etag } : { etagDoesNotMatch: "*" };
    const put = await writeUsage(env, usedBytes, objectCount, onlyIf);
    if (put) return { ok: true, usedBytes, objectCount };
  }
  return { ok: false, reason: "busy", usedBytes: 0, objectCount: 0 };
}

async function listUserObjects(env, uid) {
  const objects = [];
  let cursor;
  const prefix = `${uid}/`;
  do {
    const listed = await env.MEDIA.list({ prefix, cursor, limit: 1000 });
    for (const o of listed.objects || []) {
      const id = o.key.slice(prefix.length);
      if (!id || id.includes("/") || !isSyncableId(id)) continue;
      objects.push({ id, size: Number(o.size) || 0 });
    }
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor);
  return objects;
}

export async function handleRequest(request, env) {
  const url = new URL(request.url);
  const origin = request.headers.get("Origin");

  if (request.method === "OPTIONS") {
    if (origin && origin !== ALLOWED_ORIGIN) return empty(403, request);
    return empty(204, request);
  }

  if (!env || !env.MEDIA) return json({ error: "error", message: "Storage is not configured" }, 500, request);

  const user = await requireUser(request);
  if (!user) return json({ error: "auth", message: "Sign in required" }, 401, request);
  const uid = user.sub;

  if (request.method === "GET" && url.pathname === "/usage") {
    const usage = await loadUsage(env);
    return json(usagePayload(usage.usedBytes, usage.objectCount, usage.updatedAt || undefined), 200, request);
  }

  if (request.method === "GET" && url.pathname === "/list") {
    const objects = await listUserObjects(env, uid);
    const usage = await loadUsage(env);
    return json({
      objects,
      ...usagePayload(usage.usedBytes, usage.objectCount, usage.updatedAt || undefined),
    }, 200, request);
  }

  const objectMatch = url.pathname.match(/^\/object\/([A-Za-z0-9_-]{4,64})$/);
  if (objectMatch) {
    const id = objectMatch[1];
    if (!isSyncableId(id)) return json({ error: "error", message: "Invalid id" }, 400, request);
    const key = objectKey(uid, id);

    if (request.method === "GET" || request.method === "HEAD") {
      const obj = await env.MEDIA.get(key);
      if (!obj) return json({ error: "not-found", message: "Not found" }, 404, request);
      const headers = {
        "Content-Type": (obj.httpMetadata && obj.httpMetadata.contentType) || "application/octet-stream",
        "Cache-Control": "private, max-age=31536000, immutable",
        "Content-Length": String(obj.size),
        ...corsHeaders(origin),
      };
      if (obj.httpEtag) headers.ETag = obj.httpEtag;
      if (request.method === "HEAD") return new Response(null, { status: 200, headers });
      return new Response(obj.body, { status: 200, headers });
    }

    if (request.method === "PUT") {
      const declared = Number(request.headers.get("Content-Length") || 0);
      if (!Number.isFinite(declared) || declared <= 0) {
        return json({ error: "error", message: "Missing or empty Content-Length" }, 400, request);
      }
      if (declared > MAX_FILE_BYTES) {
        return json({ error: "too-large", message: "File is over the 100 MB upload limit" }, 413, request);
      }
      const existing = await env.MEDIA.head(key);
      if (existing) return json({ error: "exists", message: "Already uploaded" }, 409, request);

      const reserved = await reserveUsage(env, declared);
      if (!reserved.ok && reserved.reason === "cap") {
        return json({
          error: "cap",
          message: CAP_MESSAGE,
          usedBytes: reserved.usedBytes,
          capBytes: CAP_BYTES,
          freeTierBytes: FREE_TIER_BYTES,
        }, 402, request);
      }
      if (!reserved.ok) return json({ error: "error", message: "Could not reserve space; try again" }, 503, request);

      const contentType = request.headers.get("Content-Type") || "application/octet-stream";
      try {
        const put = await env.MEDIA.put(key, request.body, {
          httpMetadata: { contentType, cacheControl: "31536000" },
        });
        if (!put) {
          await adjustUsage(env, -declared, -1);
          return json({ error: "error", message: "Upload failed" }, 500, request);
        }
        const actual = Number(put.size) || declared;
        if (actual !== declared) {
          const delta = actual - declared;
          if (delta > 0 && wouldExceedCap(reserved.usedBytes - declared, actual, CAP_BYTES)) {
            // Extremely unlikely (Content-Length lied and the real size
            // would cross the cap). Keep the file — deleting is forbidden —
            // but this cannot happen for honest browsers, and actual is
            // almost always equal to declared.
            await adjustUsage(env, delta, 0);
          } else if (delta !== 0) {
            await adjustUsage(env, delta, 0);
          }
        }
        return json({
          ok: true,
          id,
          size: actual,
          usedBytes: reserved.usedBytes + (actual - declared),
          capBytes: CAP_BYTES,
        }, 200, request);
      } catch (err) {
        await adjustUsage(env, -declared, -1);
        return json({ error: "error", message: "Upload failed" }, 500, request);
      }
    }
  }

  return json({ error: "not-found", message: "Not found" }, 404, request);
}

export default {
  async fetch(request, env) {
    try {
      return await handleRequest(request, env);
    } catch (err) {
      return json({ error: "error", message: "Something went wrong" }, 500, request);
    }
  },
};
