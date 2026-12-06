// All data here is fictional.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const B = require("./budget-logic.js");

const rows = [
  { id: "a", date: "2026-12-01", amount: 10, category: "Food" },
  { id: "b", date: "2026-12-02", amount: 1200, category: "Travel", scope: "one-off", fundedFrom: "Trip fund" },
  { id: "c", date: "2026-12-03", amount: 5.5, category: "Food", scope: "monthly" },
  { id: "d", date: "2026-11-30", amount: 99, category: "Food", scope: "one-off" },
];

test("one-offs are left out of the monthly budget but stay in the month's history total", () => {
  assert.equal(B.monthBudgetSpent(rows, "2026-12"), 15.5);
  assert.equal(B.monthLogged(rows, "2026-12"), 1215.5);
  assert.deepEqual(B.monthOneOffs(rows, "2026-12"), { count: 1, total: 1200 });
  assert.deepEqual(B.monthOneOffs(rows, "2026-10"), { count: 0, total: 0 });
});

test("only the entry's own scope field marks a one-off", () => {
  assert.equal(B.isOneOff({ scope: "One-off" }), true);
  assert.equal(B.isOneOff({ scope: "monthly" }), false);
  assert.equal(B.isOneOff({ category: "Travel", amount: 5000 }), false, "big amounts are not guessed to be one-offs");
  assert.equal(B.isOneOff(null), false);
});

test("funded-from shows only when the entry has it", () => {
  assert.equal(B.fundedFrom(rows[1]), "Trip fund");
  assert.equal(B.fundedFrom({ funded_from: " Bonus " }), "Bonus");
  assert.equal(B.fundedFrom(rows[0]), "");
});

test("the tracker uses the helpers for the budget bar and labels one-off rows", () => {
  const script = fs.readFileSync(path.join(__dirname, "script.js"), "utf8");
  const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  assert.match(html, /<script src="budget-logic\.js\?v=[^"]+"><\/script>\s*<script src="script\.js/);
  assert.match(script, /BudgetLogic\.monthBudgetSpent\(expenses, thisMonth\)/);
  assert.match(script, /BudgetLogic\.monthLogged\(expenses, thisMonth\)/);
  assert.match(script, /One-off/);
  assert.match(script, /Funded from/);
  // Card bars keep counting every charge on the card, one-offs included.
  assert.match(script, /expenses\.filter\(inCycle\)\.reduce/);
});
