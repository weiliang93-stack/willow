// Run from the repo root: node --test workers/diary-media/logic.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {
  ALLOWED_ORIGIN,
  CAP_BYTES,
  CAP_MESSAGE,
  FREE_TIER_BYTES,
  MAX_FILE_BYTES,
  corsHeaders,
  isSyncableId,
  isUsageKey,
  objectKey,
  parseUsage,
  usagePayload,
  wouldExceedCap,
} from "./logic.js";

test("the cap is 9.5 GB, under the free 10 GB", () => {
  assert.equal(CAP_BYTES, 9_500_000_000);
  assert.equal(FREE_TIER_BYTES, 10_000_000_000);
  assert.ok(CAP_BYTES < FREE_TIER_BYTES);
  assert.match(CAP_MESSAGE, /9\.5 GB of the free 10 GB/);
  assert.match(CAP_MESSAGE, /uploads paused so you're never charged/);
});

test("wouldExceedCap is inclusive of the incoming file and rejects a crossing", () => {
  assert.equal(wouldExceedCap(0, CAP_BYTES), false);
  assert.equal(wouldExceedCap(0, CAP_BYTES + 1), true);
  assert.equal(wouldExceedCap(CAP_BYTES, 1), true);
  assert.equal(wouldExceedCap(CAP_BYTES - 1, 1), false);
  assert.equal(wouldExceedCap(7_000_000_000, 2_500_000_000), false);
  assert.equal(wouldExceedCap(7_000_000_000, 2_500_000_001), true);
  assert.equal(wouldExceedCap(CAP_BYTES, 0), false);
});

test("ids and object keys stay under the owner's folder", () => {
  assert.equal(isSyncableId("lx3k9f2abcd12"), true);
  assert.equal(isSyncableId("lx3k9f2abcd12::thumb:v2"), false);
  assert.equal(isSyncableId("../etc"), false);
  assert.equal(isSyncableId("a/b"), false);
  assert.equal(objectKey("user-1", "abc123"), "user-1/abc123");
  assert.equal(isUsageKey("_meta/usage.json"), true);
  assert.equal(isUsageKey("user-1/abc123"), false);
});

test("CORS allows only the GitHub Pages origin", () => {
  assert.equal(corsHeaders(ALLOWED_ORIGIN)["Access-Control-Allow-Origin"], ALLOWED_ORIGIN);
  assert.equal(corsHeaders("https://example.com")["Access-Control-Allow-Origin"], undefined);
  assert.ok(corsHeaders(ALLOWED_ORIGIN)["Access-Control-Allow-Headers"].includes("Authorization"));
});

test("usage payload is numeric and includes the cap", () => {
  const u = usagePayload(763357765, 384, "2026-11-29T00:00:00Z");
  assert.equal(u.usedBytes, 763357765);
  assert.equal(u.objectCount, 384);
  assert.equal(u.capBytes, CAP_BYTES);
  assert.equal(u.freeTierBytes, FREE_TIER_BYTES);
  assert.deepEqual(parseUsage({ usedBytes: "12", objectCount: "3" }), { usedBytes: 12, objectCount: 3, updatedAt: null });
  assert.deepEqual(parseUsage(null), { usedBytes: 0, objectCount: 0, updatedAt: null });
});

test("per-file limit matches the workers.dev body cap", () => {
  assert.equal(MAX_FILE_BYTES, 100 * 1024 * 1024);
});
