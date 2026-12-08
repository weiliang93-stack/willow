// Run from the repo root:
//   node --experimental-strip-types --test supabase/functions/sync-fixed-costs/networth.test.ts
// Same shape as the live Balances tab; every figure here is fictional.
import assert from "node:assert/strict";
import test from "node:test";
import { parseNetWorth, serialToISO } from "./networth.ts";

const URL = "https://docs.google.com/spreadsheets/d/example/edit#gid=1";
const AT = "2026-01-02T05:00:00+08:00";
const OCT = 46296, NOV = 46327, DEC = 46357, JAN = 46388;

function grid(): unknown[][] {
  return [
    [],
    ["OVERALL BALANCES"],
    [],
    ["", "Updated On", OCT, NOV, DEC, JAN],
    ["WEI LIANG", "Savings", 10, 11, 12, ""],
    ["", "Investments", 100, 110, 120, ""],
    ["", "CPF OA", 1, 1, 1, ""],
    ["", "CPF SA", 2, 2, 2, ""],
    ["", "CPF MA", 3, 3, 3, ""],
    ["", "Total", 116, 127, 138, 0],
    [],
    ["", "Updated On", OCT, NOV, DEC, JAN],
    ["ZHEN LING", "Savings", 50, 50, 50, ""],
    ["", "Target \nsavings (DBS)", 5, 5, 5, ""],
    ["", "Investments", 200, 200, 210, ""],
    ["", "CPF OA", 7, 7, 7, ""],
    ["", "Total", 262, 262, 272.505, 0],
    [],
    ["", "Updated On", OCT, NOV, DEC, JAN],
    ["JOINT ACCOUNT", "Child Investment", 2, 2, 2, ""],
    ["", "Pregnancy Fund", 1, 1, 1, ""],
    ["", "Stupid Fund", 1, 1, 1, ""],
    ["", "Travel", 8, 8, 8, ""],
    ["", "Misc Fund", 8, 12, 13, ""],
    ["", "Total", 20, 24, 25, 0],
    [],
    ["Overall Total", "", 398, 413, 435.505, 0],
    ["Car Fund start Nov 2026"],
  ];
}

test("serial dates", () => {
  assert.equal(serialToISO(DEC), "2026-12-01");
});

test("picks the latest complete month and skips a pre-created zero column", () => {
  const snap = parseNetWorth(grid(), URL, AT);
  assert.equal(snap.asOf, "2026-12-01");
  assert.equal(snap.total, 435.51);
  assert.deepEqual(snap.byPerson, [
    { name: "Wei Liang", amount: 138 },
    { name: "Zhen Ling", amount: 272.51 },
    { name: "Joint", amount: 25 },
  ]);
  assert.equal(snap.sourceUrl, URL);
  assert.equal(snap.syncedAt, AT);
});

test("a month where Wei Liang's inputs are not all filled is skipped", () => {
  const g = grid();
  g[7][4] = "";
  assert.equal(parseNetWorth(g, URL, AT).asOf, "2026-11-01");
});

test("a month whose Overall Total disagrees with the blocks is skipped", () => {
  const g = grid();
  g[26][4] = 999;
  assert.equal(parseNetWorth(g, URL, AT).asOf, "2026-11-01");
});

test("formatted strings are read as numbers", () => {
  const g = grid();
  g[9][4] = "$138";
  g[26][4] = "$435.505";
  assert.equal(parseNetWorth(g, URL, AT).total, 435.51);
});

test("missing block or no usable column throws, so nothing is written", () => {
  const g = grid().filter((row) => (row as unknown[])[0] !== "JOINT ACCOUNT");
  assert.throws(() => parseNetWorth(g, URL, AT), /JOINT ACCOUNT/);
  const z = grid().map((row) => (row as unknown[]).map((v, i) => (i >= 2 && typeof v === "number" && v < 40000 ? 0 : v)));
  assert.throws(() => parseNetWorth(z, URL, AT), /no complete month/);
  const noOverall = grid().filter((row) => (row as unknown[])[0] !== "Overall Total");
  assert.throws(() => parseNetWorth(noOverall, URL, AT), /Overall Total/);
});

test("earmarked joint funds and month movement from the same column", () => {
  const snap = parseNetWorth(grid(), URL, AT);
  assert.deepEqual(snap.earmarked, {
    childInvestment: 2, pregnancyFund: 1, stupidFund: 1,
    travel: 8, miscFund: 13, jointTotal: 25,
  });
  assert.equal("bucketList" in snap.earmarked, false);
  // Dec overall 435.505 vs Nov 413.
  assert.equal(snap.movement.amount, 22.51);
  assert.equal(snap.movement.vsMonth, "2026-11-01");
});
