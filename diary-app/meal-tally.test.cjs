const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const T = require("./meal-tally.js");

test("the mode is on from 14 Dec 2026 to 4 Jan 2027 and hides itself after", () => {
  assert.equal(T.isActive("2026-12-13"), false);
  assert.equal(T.isActive("2026-12-14"), true);
  assert.equal(T.isActive("2026-12-31"), true);
  assert.equal(T.isActive("2027-01-04"), true);
  assert.equal(T.isActive("2027-01-05"), false);
});

test("each tap adds a line to that day's single Meal tally entry", () => {
  let entries = [{ id: "x", date: "2026-12-14", title: "", text: "A normal day", attachments: [], createdAt: "a", updatedAt: "a" }];
  entries = T.addMeal(entries, "2026-12-14", "Lunch", "  chicken   rice ", "12:40", "2026-12-14T04:40:00.000Z");
  entries = T.addMeal(entries, "2026-12-14", "Dinner", "", "19:05", "2026-12-14T11:05:00.000Z");
  assert.equal(entries.length, 2, "one tally entry per day, the normal entry is untouched");
  const tally = entries.find((e) => e.id === "meal-tally-2026-12-14");
  assert.equal(tally.title, "Meal tally");
  assert.equal(tally.text, "Lunch · 12:40 · chicken rice\nDinner · 19:05");
  assert.equal(tally.updatedAt, "2026-12-14T11:05:00.000Z", "newer timestamp so mergeEntries keeps it");
  assert.deepEqual(tally.attachments, []);
  assert.equal(entries[1].text, "A normal day");
  assert.throws(() => T.addMeal(entries, "2026-12-14", "Brunch", "", "", ""));
});

test("summary counts today's meals and the running tally inside the window", () => {
  let entries = [];
  entries = T.addMeal(entries, "2026-12-14", "Breakfast", "", "08:00", "t1");
  entries = T.addMeal(entries, "2026-12-15", "Lunch", "", "12:00", "t2");
  entries = T.addMeal(entries, "2026-12-15", "Snack", "", "16:00", "t3");
  entries.push({ id: "meal-tally-2026-12-01", kind: "meal-tally", date: "2026-12-01", text: "Lunch", attachments: [] });
  const s = T.summary(entries, "2026-12-15");
  assert.equal(s.today.count, 2);
  assert.equal(s.today.byMeal.Lunch, 1);
  assert.equal(s.today.byMeal.Snack, 1);
  assert.equal(s.total, 3, "entries outside the window are not counted");
  assert.equal(s.days, 2);
  // A hand edit that adds free text keeps only meal lines in the count.
  entries[0] = { ...entries[0], text: "Breakfast · 08:00\nfelt full" };
  assert.equal(T.summary(entries, "2026-12-14").today.count, 1);
});

test("the diary page loads the module and keeps the panel hidden by default", () => {
  const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  const script = fs.readFileSync(path.join(__dirname, "script.js"), "utf8");
  assert.match(html, /<section class="meal-tally-panel hidden" id="meal-tally-panel"/);
  assert.match(html, /<script src="meal-tally\.js\?v=[^"]+"><\/script>\s*<script src="script\.js/);
  assert.match(script, /MealTally\.isActive\(todayStr\(\)\)/);
  assert.match(script, /MealTally\.addMeal\(/);
});
