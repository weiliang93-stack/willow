// Run from the repo root:
//   node --experimental-strip-types --test supabase/functions/budget-alert/budget.test.ts
// All data here is fictional.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { cardCycleSpent, isInsuranceCharge, isOneOff, monthBudgetSpent } from "./budget.ts";

const require = createRequire(import.meta.url);
const tracker = require("../../../expense-tracker/budget-logic.js");

const rows = [
  { id: "a", date: "2026-12-01", amount: 10, cardId: "c1" },
  { id: "b", date: "2026-12-02", amount: 1200, cardId: "c1", scope: "one-off" },
  { id: "c", date: "2026-12-03", amount: 5.5, cardId: "c2", scope: "One-Off" },
  { id: "d", date: "2026-12-04", amount: 7, cardId: "c1", scope: "monthly" },
  { id: "e", date: "2026-11-30", amount: 99, cardId: "c1" },
];

test("the monthly budget leaves out one-offs, any case", () => {
  assert.equal(monthBudgetSpent(rows, "2026-12"), 17);
  assert.equal(monthBudgetSpent(rows, "2026-11"), 99);
  assert.equal(monthBudgetSpent([], "2026-12"), 0);
  assert.equal(isOneOff({ scope: "ONE-OFF" }), true);
  assert.equal(isOneOff({ amount: 5000 }), false, "a big amount alone is not a one-off");
});

test("card caps still count one-offs, like the tracker's card bars", () => {
  assert.equal(cardCycleSpent(rows, "c1", "2026-12-01", "2026-12-31"), 1217);
  assert.equal(cardCycleSpent(rows, "c2", "2026-12-01", "2026-12-31"), 5.5);
});

test("card caps leave out insurance premiums, like the tracker", () => {
  const withInsurance = [
    ...rows,
    { id: "f", date: "2026-12-12", amount: 195.99, cardId: "c1", category: "Bills", note: "LINK* SINGLIFE" },
    { id: "g", date: "2026-12-13", amount: 50, cardId: "c1", category: "Food", note: "NTUC FairPrice" },
  ];
  assert.equal(cardCycleSpent(withInsurance, "c1", "2026-12-01", "2026-12-31"), 1267);
  assert.equal(isInsuranceCharge({ mcc: "6300" }), true);
  assert.equal(isInsuranceCharge({ note: "NTUC FairPrice" }), false);
  for (const r of withInsurance) assert.equal(isInsuranceCharge(r), tracker.isInsuranceCharge(r));
});

test("same rule as the expense tracker", () => {
  for (const month of ["2026-11", "2026-12"]) assert.equal(monthBudgetSpent(rows, month), tracker.monthBudgetSpent(rows, month));
  for (const r of rows) assert.equal(isOneOff(r), tracker.isOneOff(r));
});

test("the function uses these sums", () => {
  const src = fs.readFileSync(path.join(import.meta.dirname, "index.ts"), "utf8");
  assert.match(src, /import \{ cardCycleSpent, monthBudgetSpent \} from "\.\/budget\.ts";/);
  assert.match(src, /const spent = monthBudgetSpent\(state\.expenses \|\| \[\], thisMonth\);/);
  assert.match(src, /const spent = cardCycleSpent\(state\.expenses \|\| \[\], card\.id, start, end\);/);
});
