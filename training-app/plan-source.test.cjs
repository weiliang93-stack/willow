// The plan comes from the Workouts sheet's Plan tab (via sheet-training-sync);
// the app shows it and logs sets but offers no second, editable plan.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const script = fs.readFileSync(path.join(__dirname, "script.js"), "utf8");
const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");

test("in-app plan editing is off and the note points at the sheet", () => {
  assert.match(script, /const PLAN_FROM_SHEET = true;/);
  assert.match(script, /Plan tab of your Workouts sheet/);
  assert.match(script, /PLAN_FROM_SHEET\s*\?\s*""\s*:\s*`<button class="exercise-edit-btn"/, "no pencil or bin on exercise cards");
  assert.match(script, /if \(PLAN_FROM_SHEET\) \{[\s\S]*?plan-source-note[\s\S]*?return;\s*\}/, "no Add exercise or restore link");
  assert.match(script, /if \(!PLAN_FROM_SHEET\) \{\s*header\.querySelector\('\[data-role="exercise-edit-btn"\]'\)/);
});

test("set logging is untouched", () => {
  assert.match(script, /ChecklistLogic|checklistKey|migrateChecklistState/);
  assert.match(html, /checklist-logic\.js\?v=20261206a/);
  assert.match(html, /script\.js\?v=20261206a/);
});
