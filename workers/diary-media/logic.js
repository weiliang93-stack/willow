// Shared constants and helpers for the diary-media Worker.
// Used by worker.js and by Node tests. No secrets.

export const BUCKET_NAME = "diary-media";
export const USAGE_KEY = "_meta/usage.json";
// 9.5 GB (SI). Cloudflare's free R2 allowance is 10 GB; using SI keeps the
// cap under 10 GB whether that allowance is counted in GB or GiB.
export const CAP_BYTES = 9_500_000_000;
export const FREE_TIER_BYTES = 10_000_000_000;
export const MAX_FILE_BYTES = 100 * 1024 * 1024; // workers.dev request body limit
export const ID_RE = /^[A-Za-z0-9_-]{4,64}$/;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const ALLOWED_ORIGIN = "https://weiliang93-stack.github.io";
export const SUPABASE_ISS = "https://fozipnpmmjmmlthkdplf.supabase.co/auth/v1";
export const SUPABASE_JWKS_URL = "https://fozipnpmmjmmlthkdplf.supabase.co/auth/v1/.well-known/jwks.json";
export const CAP_MESSAGE = "Cloud storage nearly full (9.5 GB of the free 10 GB) — uploads paused so you're never charged";

export function isSyncableId(id) {
  return typeof id === "string" && ID_RE.test(id);
}

export function objectKey(userId, id) {
  return `${userId}/${id}`;
}

export function isUsageKey(key) {
  return key === USAGE_KEY || (typeof key === "string" && key.startsWith("_meta/"));
}

export function wouldExceedCap(usedBytes, incomingBytes, capBytes = CAP_BYTES) {
  const used = Number(usedBytes) || 0;
  const incoming = Number(incomingBytes) || 0;
  if (incoming < 0) return true;
  return used + incoming > capBytes;
}

export function corsHeaders(origin) {
  const allow = origin === ALLOWED_ORIGIN ? origin : null;
  const headers = {
    "Access-Control-Allow-Methods": "GET, PUT, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, Content-Length",
    "Access-Control-Expose-Headers": "Content-Type, Content-Length, ETag, X-Used-Bytes, X-Cap-Bytes",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
  if (allow) headers["Access-Control-Allow-Origin"] = allow;
  return headers;
}

export function parseUsage(data) {
  const usedBytes = Math.max(0, Number(data && data.usedBytes) || 0);
  const objectCount = Math.max(0, Number(data && data.objectCount) || 0);
  return { usedBytes, objectCount, updatedAt: (data && data.updatedAt) || null };
}

export function usagePayload(usedBytes, objectCount, updatedAt = new Date().toISOString()) {
  return {
    usedBytes: Math.max(0, usedBytes),
    objectCount: Math.max(0, objectCount),
    capBytes: CAP_BYTES,
    freeTierBytes: FREE_TIER_BYTES,
    updatedAt,
  };
}
