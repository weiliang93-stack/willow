// Run from the repo root:
//   node --experimental-strip-types --test supabase/functions/sheet-budget-sync/spend.test.ts
// All data here is fictional.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { isOneOff, monthlySpend } from "./spend.ts";

const rows = [
  { id: "a", date: "2026-12-01", amount: 10 },
  { id: "b", date: "2026-12-02", amount: 1200, scope: "one-off" },
  { id: "c", date: "2026-12-03", amount: 5.5, scope: "One-Off" },
  { id: "d", date: "2026-12-04", amount: 7, scope: "monthly" },
  { id: "e", date: "2026-11-30", amount: 99 },
];

test("R16 spend leaves out one-offs, any case", () => {
  assert.equal(monthlySpend(rows, "2026-12"), 17);
  assert.equal(monthlySpend(rows, "2026-11"), 99);
  assert.equal(monthlySpend([], "2026-12"), 0);
  assert.equal(isOneOff({ scope: "ONE-OFF" }), true);
  assert.equal(isOneOff({ amount: 5000 }), false, "a big amount alone is not a one-off");
});

test("the function uses this sum for R16", () => {
  const src = fs.readFileSync(path.join(import.meta.dirname, "index.ts"), "utf8");
  assert.match(src, /import \{ monthlySpend \} from "\.\/spend\.ts";/);
  assert.match(src, /const spent = monthlySpend\(state\.expenses, currentMonthSGT\(\)\);/);
});
