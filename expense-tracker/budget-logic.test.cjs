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
  // Card bars count every charge on the card, one-offs included, via the
  // shared cap sum (which leaves out insurance premiums only).
  assert.match(script, /BudgetLogic\.capSpent\(\[/);
  assert.match(script, /BudgetLogic\.capSpent\(entries\.filter/);
});

test("the One-off tick sets or clears scope and leaves other scopes alone", () => {
  const base = { id: "x", date: "2026-12-05", amount: 20, category: "Food", cardId: "cash" };
  const ticked = B.withOneOff(base, true);
  assert.equal(ticked.scope, "one-off");
  assert.equal(B.isOneOff(ticked), true);
  assert.equal("scope" in base, false, "the input is not changed");
  const unticked = B.withOneOff(ticked, false);
  assert.equal("scope" in unticked, false, "unticked means no scope (monthly)");
  assert.deepEqual(B.withOneOff(base, false), base);
  assert.equal(B.withOneOff({ ...base, scope: "monthly" }, false).scope, "monthly");
  assert.equal(B.withOneOff({ ...base, scope: "ONE-OFF" }, false).scope, undefined);
  assert.equal(B.monthBudgetSpent([base, ticked], "2026-12"), 20);
});

test("add and edit forms carry the One-off tick", () => {
  const script = fs.readFileSync(path.join(__dirname, "script.js"), "utf8");
  const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  assert.match(html, /<input id="expense-one-off" type="checkbox">/);
  assert.match(html, /budget-logic\.js\?v=20261215b/);
  assert.match(html, /script\.js\?v=20261215b/);
  assert.match(script, /BudgetLogic\.withOneOff\([\s\S]*?expenseOneOffInput\.checked\s*\)/, "add form");
  assert.match(script, /oneOffInput\.checked = BudgetLogic\.isOneOff\(expense\);/, "edit form shows the current value");
  assert.match(script, /if \(oneOff\) expense\.scope = "one-off";\s*else if \(BudgetLogic\.isOneOff\(expense\)\) delete expense\.scope;/, "edit save");
  assert.match(script, /form\.append\(amountInput, categorySelect, paymentSelect, dateInput, noteInput, oneOffLabel, actions\)/);
});

test("insurance premiums do not consume a card's bonus cap", () => {
  const cycle = [
    { id: "g", date: "2026-12-11", amount: 100, category: "Shopping", note: "Groceries" },
    { id: "h", date: "2026-12-12", amount: 82.78, category: "Bills", note: "LINK* SINGLIFE, auto-logged from email" },
    { id: "i", date: "2026-12-12", amount: 113.21, category: "Bills", note: "LINK* SINGLIFE, auto-logged from email" },
    { id: "j", date: "2026-12-13", amount: 50, category: "Food", note: "NTUC FairPrice App Pay" },
    { id: "k", date: "2026-12-14", amount: 200, category: "Travel", scope: "one-off" },
  ];
  assert.equal(B.capSpent(cycle), 350, "one-offs count, insurance does not, NTUC groceries count");
  assert.equal(B.isInsuranceCharge({ mcc: "6300", note: "Premium" }), true);
  assert.equal(B.isInsuranceCharge({ mcc: 5960 }), true);
  assert.equal(B.isInsuranceCharge({ category: "Insurance", note: "Premium" }), true);
  assert.equal(B.isInsuranceCharge({ tags: ["insurance"], note: "Premium" }), true);
  assert.equal(B.isInsuranceCharge({ note: "Great Eastern premium" }), true);
  assert.equal(B.isInsuranceCharge({ note: "NTUC FairPrice App Pay" }), false);
  assert.equal(B.isInsuranceCharge({ note: "Income tax payment" }), false);
  assert.equal(B.isInsuranceCharge(null), false);
  // The premium still counts in the month's history/budget sums.
  assert.equal(B.monthLogged(cycle, "2026-12"), 545.99);
});
