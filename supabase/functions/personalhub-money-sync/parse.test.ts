// Run from the repo root:
//   node --experimental-strip-types --test supabase/functions/personalhub-money-sync/parse.test.ts
// All data here is fictional.
import test from "node:test";
import assert from "node:assert/strict";
import { latestMonthTab, parseBucketBreakdown, parseBucketFund, parseInvestments, parseMiles, parseSavings, serialToISO } from "./parse.ts";

test("serial dates", () => {
  assert.equal(serialToISO(46296), "2026-10-01");
  assert.equal(serialToISO(46357), "2026-12-01");
});

const balances = [
  [],
  ["OVERALL BALANCES"],
  [],
  ["", "Updated On", 46296, 46327, 46357],
  ["WEI LIANG", "Savings", 100, 110, 120],
  ["", "Investments", 1000, 1100, 1200],
  ["", "CPF OA", 1, 2, 3],
  ["", "CPF SA", 4, 5, 6],
  ["", "CPF MA", 7, 8, 9],
  ["", "Total", 1112, 1225, 1338],
  [],
  ["", "Updated On", 46296, 46327, 46357],
  ["ZHEN LING", "Savings", 555, 555, 555],
  ["", "Total", 999, 999, 999],
  ["JOINT ACCOUNT", "Total", 777, 777, 777],
];

test("savings: latest date column, own block only", () => {
  const s = parseSavings(balances);
  assert.equal(s.asOf, "2026-12-01");
  assert.equal(s.savings, 120);
  assert.equal(s.total, 1338);
});

test("savings: a newer column with a gap is skipped", () => {
  const g = balances.map((r) => r.slice());
  g[3].push(46388);
  g[4].push(130); // only Savings filled in the newest column
  const s = parseSavings(g);
  assert.equal(s.asOf, "2026-12-01");
  assert.equal(s.savings, 120);
});

test("savings: missing block or rows throws instead of guessing", () => {
  assert.throws(() => parseSavings([["", "Updated On", 1]]), /WEI LIANG/);
  const g = balances.map((r) => r.slice());
  g[6] = ["", "Something else", 1, 2, 3];
  assert.throws(() => parseSavings(g), /missing rows: cpfOa/);
});

test("latest monthly tab by title", () => {
  const t = latestMonthTab(["Fixed Expense", "Saving Goals", "October 2026", "Sep 2026", "Oct 2020 ", "July 2025"]);
  assert.deepEqual(t, { title: "October 2026", ym: "2026-10" });
  assert.equal(latestMonthTab(["Fixed Expense"]), null);
});

const month = [
  [46296],
  [],
  ["Budget Analysis", "", "", "", "Savings Breakdown"],
  ["Income Breakdown", "Amount", "%income", "", "Total savings", 50],
  ["Fixed Expense", 1, 0.1, "", "Fixed Annual", 2, 0.1],
  ["", "", "", "", "Bucket List", 0, 0],
  [],
  ["Net worth", "", "", "", "", "", "Annual Funds:", 7],
  ["Current Assets", "", "", "", "", "", "Emergency Funds", 10],
  ["", "", "", "", "", "", "Bucket List", 95],
];

test("bucket fund: both labelled rows, month from A1", () => {
  const b = parseBucketFund(month, "October 2026");
  assert.deepEqual(b, { fund: 95, monthlyContribution: 0, month: "2026-10" });
  assert.throws(() => parseBucketFund([[1]], "October 2026"), /Annual Funds/);
});

const goals = [
  ["Some earlier block", 1],
  [],
  ["Bucket List Fund"],
  ["Fund balance (Example close)", 1000],
  ["Top-up (planned)", 250.5],
  ["Fund after top-up", 1250.5],
  ["Next year allocations"],
  ["Example stay (1-2 Jan)", 300.25, "Payable at hotel"],
  ["Remaining after allocations", 950.25],
  [],
  ["Another block", 999],
];

test("bucket breakdown: label-driven block, subheading kept, blank row ends it", () => {
  const rows = parseBucketBreakdown(goals);
  assert.deepEqual(rows.map((r) => r.label), [
    "Fund balance (Example close)", "Top-up (planned)", "Fund after top-up",
    "Next year allocations", "Example stay (1-2 Jan)", "Remaining after allocations",
  ]);
  assert.equal(rows[1].amount, 250.5);
  assert.equal(rows[3].amount, null, "subheading has no amount");
  assert.equal(rows[4].note, "Payable at hotel");
  // Block moved down / indented: still found by heading.
  const shifted = [[], [], ["", "Bucket List Fund"], ["", "Fund balance", 5], ["", "Remaining", 5]];
  assert.deepEqual(parseBucketBreakdown(shifted).map((r) => r.amount), [5, 5]);
  assert.throws(() => parseBucketBreakdown([["Nope", 1]]), /Bucket List Fund/);
  assert.throws(() => parseBucketBreakdown([["Bucket List Fund"], ["Only a heading"]]), /no amount rows/);
});

const summary = [
  ["Ticker", "QTY", "Current Price", "Currency", "Exchange Rate", "SGD Equivalent", "Portfolio %", "DCA OCY", "DCA SGD", "OCY Cost", "SGD Cost", "G/L OCY", "G/L SGD %", "G/L SGD"],
  ["Cash", 0.3, 1, "SGD", 1, 0.3, 0.0001, "", 1],
  ["AAA", 10, 12.5, "USD", 1.3, 160, 0.9, 10, 13, 100, 130, 0.25, 0.23, 30],
  [],
  ["", "", "", " ", "Total Value", 161, "", "XIRR", "Fee Loss %", "Rate Loss %"],
  ["", "", "", "", "Total Cost", -131, "", 0.12, 0.001, 0.01],
  ["", "", "", "", "Gain/Loss", 30, "", "3% per Year", "Monthly Forever"],
  ["", "", "", "", "Gain/Loss %", 0.23],
  ["Equity Summary (as of 1 Jan)"],
];

test("investments: holdings until the blank row, totals by label", () => {
  const i = parseInvestments(summary);
  assert.deepEqual(i.positions.map((p) => p.ticker), ["Cash", "AAA"]);
  assert.equal(i.positions[0].costSgd, null);
  assert.equal(i.positions[1].gainLossSgd, 30);
  assert.deepEqual(i.totals, { valueSgd: 161, costSgd: 131, gainLossSgd: 30, gainLossPct: 0.23, xirr: 0.12 });
  assert.throws(() => parseInvestments([["x"]]), /Ticker/);
});

const miles = [
  ["LWL", "Points", "Miles", "Expiry date", "Expiring Points/Miles"],
  ["Bank A", 1000, 2000.4, 46752, 300],
  ["Bank B", 5, 10, "NA", "NA"],
  ["Bank C", 0, 0],
  ["Air D", "", 700],
  ["Total", "", 2710.4],
  [],
  ["TZL", "Points", "Miles"],
  ["Her bank", 9, 9, 46752, 9],
];

test("miles: LWL block only, serial expiry to ISO, text kept, gaps null", () => {
  const m = parseMiles(miles);
  assert.deepEqual(m.rows.map((r) => r.name), ["Bank A", "Bank B", "Bank C", "Air D"]);
  assert.equal(m.rows[0].expiry, "2027-12-31");
  assert.equal(m.rows[0].miles, 2000);
  assert.equal(m.rows[1].expiry, "NA");
  assert.equal(m.rows[1].expiring, "NA");
  assert.equal(m.rows[2].expiry, null);
  assert.equal(m.rows[3].points, null);
  assert.equal(m.totalMiles, 2710);
  assert.throws(() => parseMiles([["TZL"]]), /LWL/);
});
