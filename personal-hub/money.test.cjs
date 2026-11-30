// Run from the repo root: node --test personal-hub/money.test.cjs
// All data here is fictional.
const test = require("node:test");
const assert = require("node:assert/strict");
const M = require("./money.js");

const TODAY = "2026-11-30";
const money = {
  savings: { syncedAt: "2026-11-30T08:00:00+08:00", asOf: "2026-11-01", savings: 1000, investments: 5000, cpfOa: 100, cpfSa: 200, cpfMa: 300, total: 6600 },
  bucketList: {
    syncedAt: "2026-11-30T08:00:00+08:00",
    items: ["Fiji", " ", "Aurora <b>trip</b>"],
    fund: { amount: 2500, month: "2026-10" },
    monthlyContribution: { amount: null, month: "2026-10" },
  },
  investments: {
    syncedAt: "2026-11-30T08:00:00+08:00",
    asOf: "2026-11-30",
    positions: [
      { ticker: "AAA", qty: 10, price: 12.5, currency: "USD", valueSgd: 160, portfolioPct: 0.8, costSgd: 100, gainLossPct: 0.6, gainLossSgd: 60 },
      { ticker: "Cash", qty: 1, price: 1, currency: "SGD", valueSgd: 1, portfolioPct: null, gainLossPct: null, gainLossSgd: null },
      { ticker: "  " },
    ],
    totals: { valueSgd: 161, costSgd: 101, gainLossSgd: 60, gainLossPct: 0.59, xirr: null },
  },
  miles: {
    syncedAt: "2026-11-30T08:00:00+08:00",
    rows: [
      { name: "Bank A", points: 1000, miles: 2000, expiry: "2027-03-01", expiring: 300 },
      { name: "Bank B", points: 500, miles: 600, expiry: "2026-11-01", expiring: null },
      { name: "Bank C", points: 10, miles: 20, expiry: "NIL", expiring: "NA" },
      { name: "Air D", points: null, miles: 700, expiry: null, expiring: null },
    ],
    totalMiles: 3320,
  },
};

test("savings view keeps what the snapshot has and nulls the rest", () => {
  const v = M.savingsView({ savings: { ...money.savings, cpfSa: undefined } }, TODAY);
  assert.equal(v.asOf, "2026-11-01");
  assert.equal(v.rows.find((r) => r.label === "Savings").value, 1000);
  assert.equal(v.rows.find((r) => r.label === "CPF SA").value, null);
  assert.equal(v.total, 6600);
  assert.equal(v.staleDays, 0);
});

test("missing sections are not available, never zero", () => {
  assert.equal(M.savingsView(undefined, TODAY), null);
  assert.equal(M.milesView({ miles: [] }, TODAY), null);
  const html = M.summaryHtml(undefined, null, "unavailable", TODAY);
  assert.equal((html.match(/Not available\. No snapshot has been synced yet\./g) || []).length, 4);
  assert.match(html, /Not available\. The expense automation row could not be read\./);
  assert.doesNotMatch(html, /\$0\b/);
});

test("bucket list: items, fund, and a missing monthly amount", () => {
  const v = M.bucketView(money, TODAY);
  assert.deepEqual(v.items, ["Fiji", "Aurora <b>trip</b>"]);
  assert.equal(v.fund, 2500);
  assert.equal(v.contribution, null);
  const html = M.summaryHtml(money, [], "ready", TODAY);
  assert.match(html, /Aurora &lt;b&gt;trip&lt;\/b&gt;/, "items are escaped");
  assert.match(html, /Put aside that month[\s\S]*?Not available/);
});

test("investments: holdings, gaps and totals", () => {
  const v = M.investmentsView(money, TODAY);
  assert.equal(v.positions.length, 2, "blank tickers are dropped");
  assert.equal(v.positions[1].gainLossPct, null);
  assert.equal(v.totals.xirr, null);
  const html = M.summaryHtml(money, [], "ready", TODAY);
  assert.match(html, /Annual return \(XIRR\)<\/span><b class="money-value is-na">Not available/);
  assert.match(html, /\+60\.0%/);
});

test("miles: expiry dates, expired rows, text expiries, gaps", () => {
  const v = M.milesView(money, TODAY);
  const by = Object.fromEntries(v.rows.map((r) => [r.name, r]));
  assert.equal(by["Bank A"].expiresInDays, 91);
  assert.equal(by["Bank A"].expired, false);
  assert.equal(by["Bank B"].expired, true);
  assert.equal(by["Bank C"].expiryText, "NIL");
  assert.equal(by["Bank C"].expiringText, "NA");
  assert.equal(by["Air D"].points, null);
  assert.equal(by["Air D"].expiryIso, "");
  const html = M.summaryHtml(money, [], "ready", TODAY);
  assert.match(html, /Expired 1 Nov 2026/);
  assert.match(html, /Expires 1 Mar 2027/);
  assert.match(html, /Expiry: NIL/);
  assert.match(html, /Expiry: Not available/);
});

test("old snapshots say so", () => {
  const old = { savings: { ...money.savings, syncedAt: "2026-09-01T08:00:00+08:00" } };
  assert.equal(M.savingsView(old, TODAY).staleDays, 90);
  assert.match(M.summaryHtml(old, [], "ready", TODAY), /Snapshot is 90 days old; refresh it\./);
});

test("trip spend groups only trip rows, per trip", () => {
  const rows = [
    { type: "trip", trip: "Beach", amount: 10.5, date: "2026-11-02" },
    { type: "trip", trip: "Beach", amount: 4.25, date: "2026-11-05" },
    { type: "trip", trip: "Alps", amount: 7, date: "2026-10-01" },
    { type: "trip", trip: "Alps", amount: "x", date: "bad" },
    { type: "fixed", trip: "Beach", amount: 999 },
    null,
  ];
  const t = M.tripSpend(rows);
  assert.deepEqual(t.map((x) => x.name), ["Alps", "Beach"], "ordered by first date");
  assert.equal(t[1].total, 14.75);
  assert.equal(t[1].count, 2);
  assert.equal(t[0].total, 7, "non-numeric amounts are skipped");
  assert.equal(t[0].count, 2);
  assert.equal(M.tripSpend("nope"), null);
  assert.equal(M.tripSpendFromRow({}), null);
  assert.deepEqual(M.tripSpendFromRow({ excludedExpenses: [] }), []);
  assert.match(M.summaryHtml({}, [], "ready", TODAY), /No trip spend recorded/);
  assert.match(M.summaryHtml({}, t, "ready", TODAY), /Excluded from the monthly budget/);
});

test("formatting helpers", () => {
  assert.equal(M.formatMoney(1234.5), "$1,235");
  assert.equal(M.formatMoney(-98.64, 2), "-$98.64");
  assert.equal(M.formatMoney(null), "Not available");
  assert.equal(M.formatPct(0.1234), "12.3%");
  assert.equal(M.formatPct(-0.06, true), "-6.0%");
  assert.equal(M.formatCount(undefined), "Not available");
  assert.equal(M.formatDate("2026-12-01"), "1 Dec 2026");
});

test("sync now: result text carries statuses and dates, never figures", () => {
  const all = M.syncResult({ ok: true, syncedAt: "2026-11-30T09:00:03+08:00", sections: { savings: { status: "ok" }, bucketList: { status: "ok" }, investments: { status: "ok" }, miles: { status: "ok" } } });
  assert.equal(all.kind, "ok");
  assert.equal(all.text, "All four cards updated at 30 Nov 2026, 09:00 SGT.");
  const part = M.syncResult({ ok: true, syncedAt: "2026-11-30T09:00:03+08:00", sections: { savings: { status: "ok" }, bucketList: { status: "skipped", note: "sheets.get failed (403)" }, investments: { status: "skipped" }, miles: { status: "ok" } } });
  assert.equal(part.kind, "warn");
  assert.match(part.text, /Updated 2 of 4 cards at 30 Nov 2026, 09:00 SGT\./);
  assert.match(part.text, /Not updated, still showing the earlier copy: Bucket list, Investments\./);
  assert.doesNotMatch(part.text, /403/);
  assert.equal(M.syncResult({ ok: true, sections: {} }).kind, "error");
  assert.equal(M.syncResult(null).kind, "error");
});

test("sync now: errors, throttle and time formatting", () => {
  assert.equal(M.syncError("not signed in"), "Sign in again to sync.");
  assert.equal(M.syncError("not authorized"), "This account can't run the sync.");
  assert.equal(M.syncError("Synced a moment ago. Try again in about 60 seconds."), "Sync failed: Synced a moment ago. Try again in about 60 seconds.");
  assert.equal(M.syncError(""), "Sync failed. Try again in a moment.");
  assert.equal(M.syncWait(0, 1e12), 0);
  assert.equal(M.syncWait(1e12, 1e12 + 20000), 40);
  assert.equal(M.syncWait(1e12, 1e12 + 61000), 0);
  assert.equal(M.syncWait(1e12 + 5000, 1e12), 60, "a clock that went backwards never locks longer than a minute");
  assert.equal(M.formatSyncTime("2026-11-30T08:17:54+08:00"), "30 Nov 2026, 08:17 SGT");
  assert.equal(M.formatSyncTime("2026-11-30T00:17:54Z"), "30 Nov 2026");
  assert.equal(M.formatSyncTime("nonsense"), "");
});

test("sync now: bar shows spinner while busy, last sync when idle, and a status region", () => {
  const idle = M.syncBarHtml({}, { savings: { syncedAt: "2026-11-02T09:00:00+08:00" }, miles: { syncedAt: "2026-11-30T08:17:54+08:00" } });
  assert.match(idle, /data-action="money-sync"/);
  assert.match(idle, />Sync now</);
  assert.match(idle, /role="status"/);
  assert.match(idle, /Last synced 30 Nov 2026, 08:17 SGT/);
  assert.doesNotMatch(idle, /disabled/);
  const busy = M.syncBarHtml({ busy: true }, null);
  assert.match(busy, /disabled aria-busy="true"/);
  assert.match(busy, /money-spin/);
  assert.match(busy, /Reading the sheets/);
  const err = M.syncBarHtml({ kind: "error", text: "Sync failed: <x>" }, null);
  assert.match(err, /is-error/);
  assert.match(err, /&lt;x&gt;/);
  assert.match(M.summaryHtml(null, null, "signed-out", "2026-11-30", {}), /money-sync-btn/);
});
