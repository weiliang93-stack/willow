// RAM-only recent copies: five notes, two-hour expiry, no storage.
// node --test templates-app/recent-copies.test.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const Recent = require("./recent-copies.js");

test("Singapore time is HH:MM", () => {
  assert.equal(Recent.formatSgtTime(new Date("2026-12-12T04:00:00.000Z")), "12:00");
  assert.equal(Recent.formatSgtTime(new Date("2026-12-12T16:05:00.000Z")), "00:05");
});

test("keeps the newest five and drops anything older than 2 hours", () => {
  let clock = Date.parse("2026-12-12T00:00:00.000Z");
  const store = Recent.createStore({ now: () => clock });
  assert.equal(store.MAX, 5);
  assert.equal(store.TTL, 2 * 60 * 60 * 1000);
  for (let i = 1; i <= 6; i++) {
    clock = Date.parse("2026-12-12T00:00:00.000Z") + i * 1000;
    store.add({ title: "Note " + i, text: "Plan line " + i });
  }
  const rows = store.list();
  assert.equal(rows.length, 5);
  assert.equal(rows[0].title, "Note 6");
  assert.equal(rows[4].title, "Note 2");
  assert.equal(rows[0].time, Recent.formatSgtTime(new Date(rows[0].at)));
  const kept = rows[4];
  clock = kept.at + store.TTL;
  assert.equal(store.list().some((row) => row.id === kept.id), true);
  clock = kept.at + store.TTL + 1;
  assert.equal(store.list().some((row) => row.id === kept.id), false);
  assert.equal(store.list()[0].title, "Note 6");
});

test("blank notes are ignored, clear wipes the list, and edits do not leak back", () => {
  const store = Recent.createStore({ now: () => 1_700_000_000_000 });
  assert.equal(store.add({ title: "Empty", text: "   " }).length, 0);
  store.add({ title: "  URTI  ", text: "Rest\n" });
  const row = store.list()[0];
  assert.equal(row.title, "URTI");
  assert.equal(row.text, "Rest");
  row.text = "changed";
  row.title = "changed";
  assert.equal(store.list()[0].text, "Rest");
  assert.deepEqual(store.clear(), []);
  assert.equal(store.list().length, 0);
});

test("adding and listing writes nothing to storage", () => {
  const writes = [];
  const trap = {
    setItem: function () { writes.push("set"); },
    getItem: function () { writes.push("get"); return null; },
    removeItem: function () { writes.push("remove"); },
    clear: function () { writes.push("clear"); },
    key: function () { return null; },
    get length() { writes.push("length"); return 0; },
  };
  global.localStorage = trap;
  global.sessionStorage = trap;
  global.indexedDB = { open: function () { writes.push("idb"); } };
  const store = Recent.createStore({ now: () => Date.now() });
  store.add({ title: "URTI", text: "Plan: rest" });
  store.list();
  store.clear();
  assert.deepEqual(writes, []);
  const src = fs.readFileSync(path.join(__dirname, "recent-copies.js"), "utf8");
  assert.equal(/localStorage|sessionStorage|indexedDB|supabase|fetch\(|XMLHttpRequest/i.test(src), false);
  const ui = fs.readFileSync(path.join(__dirname, "phase3-ui.js"), "utf8");
  assert.equal(/localStorage|sessionStorage|indexedDB|supabase|fetch\(|XMLHttpRequest/i.test(ui), false);
});
