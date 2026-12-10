// Run from the repo root:
//   node --experimental-strip-types --test supabase/functions/familyhub-tasks/transform.test.ts
// All data here is fictional.
import test from "node:test";
import assert from "node:assert/strict";
import {
  findFamilyList,
  findTaskList,
  formatFamilyTaskTitle,
  makeAddLimiter,
  normalizeAssignee,
  normalizeListKey,
  parseFamilyTaskTitle,
  parseNewFamilyTask,
  parseNewTaskForList,
  resolveToday,
  selectFamilyTasks,
  TASK_LISTS,
  validDay,
  validId,
} from "./transform.ts";

const TODAY = "2026-12-10";

test("assignee prefix round-trips; no prefix reads as Both", () => {
  assert.equal(formatFamilyTaskTitle("Book dentist", "ZL"), "[ZL] Book dentist");
  assert.equal(formatFamilyTaskTitle("  Book   dentist ", "WL"), "[WL] Book dentist");
  assert.deepEqual(parseFamilyTaskTitle("[ZL] Book dentist"), { assignee: "ZL", title: "Book dentist" });
  assert.deepEqual(parseFamilyTaskTitle("[both]  Water plants"), { assignee: "Both", title: "Water plants" });
  assert.deepEqual(parseFamilyTaskTitle("Water plants"), { assignee: "Both", title: "Water plants" });
  assert.deepEqual(parseFamilyTaskTitle("[XX] Water plants"), { assignee: "Both", title: "[XX] Water plants" });
  assert.deepEqual(parseFamilyTaskTitle(""), { assignee: "Both", title: "(untitled task)" });
  assert.equal(normalizeAssignee("zl"), "ZL");
  assert.equal(normalizeAssignee(undefined), "Both");
  assert.equal(normalizeAssignee("nobody"), null);
});

test("only the Family and Shopping lists can be named", () => {
  assert.deepEqual(TASK_LISTS, { family: "Family", shopping: "Shopping" });
  assert.equal(normalizeListKey(undefined), "family");
  assert.equal(normalizeListKey("shopping"), "shopping");
  assert.equal(normalizeListKey("Shopping"), "shopping");
  assert.equal(normalizeListKey("My Tasks"), null);
  assert.equal(normalizeListKey(42), null);
  const lists = [
    { id: "a", title: "My Tasks" },
    { id: "b", title: " family " },
    { id: "c", title: "Family" },
    { id: "bad id!", title: "Shopping" },
  ];
  assert.equal(findFamilyList(lists)?.id, "c", "exact-case match wins");
  assert.equal(findTaskList(lists, "Shopping"), null, "an unusable id is never picked");
  assert.equal(findTaskList([{ id: "s", title: "shopping" }], "Shopping")?.id, "s");
});

test("open tasks sort overdue first, then due, then created; undated last", () => {
  const tasks = [
    { id: "future", title: "[WL] Later", status: "needsAction", due: "2026-12-20T00:00:00.000Z", created: "2026-12-01T00:00:00Z" },
    { id: "undated-new", title: "Someday new", status: "needsAction", created: "2026-12-09T00:00:00Z" },
    { id: "today", title: "[ZL] Today thing", status: "needsAction", due: "2026-12-10T00:00:00.000Z", created: "2026-12-02T00:00:00Z" },
    { id: "overdue", title: "Late thing", status: "needsAction", due: "2026-12-07T00:00:00.000Z", created: "2026-12-05T00:00:00Z" },
    { id: "undated-old", title: "[Both] Someday old", status: "needsAction", created: "2026-12-01T00:00:00Z" },
    { id: "gone", title: "Deleted", status: "needsAction", deleted: true },
    { id: "hidden", title: "Hidden", status: "needsAction", hidden: true },
    { id: "bad id!", title: "Odd id", status: "needsAction" },
  ];
  const { open, completed } = selectFamilyTasks(tasks, TODAY);
  assert.deepEqual(open.map((t) => t.id), ["overdue", "today", "future", "undated-old", "undated-new"]);
  assert.equal(open[0].overdueDays, 3);
  assert.equal(open[0].assignee, "Both", "no prefix in Google Tasks reads as Both");
  assert.equal(open[1].assignee, "ZL");
  assert.equal(open[1].title, "Today thing");
  assert.equal(open[3].due, null);
  assert.deepEqual(completed, []);
});

test("completed tasks are most-recent first and capped at 20", () => {
  const tasks = Array.from({ length: 25 }, (_, i) => ({
    id: `c${i}`,
    title: `[WL] Done ${i}`,
    status: "completed",
    created: "2026-11-01T00:00:00Z",
    completed: `2026-12-${String(i + 1).padStart(2, "0")}T00:00:00Z`,
  }));
  const { open, completed } = selectFamilyTasks(tasks, TODAY);
  assert.deepEqual(open, []);
  assert.equal(completed.length, 20);
  assert.equal(completed[0].id, "c24");
  assert.equal(completed[19].id, "c5");
});

test("shopping items keep plain titles and no assignee", () => {
  const tasks = [
    { id: "s1", title: "[WL] Tissue carton", status: "needsAction", created: "2026-12-09T00:00:00Z" },
    { id: "s2", title: "  Baby   wipes ", status: "needsAction", created: "2026-12-08T00:00:00Z" },
  ];
  const { open } = selectFamilyTasks(tasks, TODAY, undefined, "shopping");
  assert.deepEqual(open.map((t) => t.id), ["s2", "s1"], "undated shopping items sort by created");
  assert.equal(open[1].title, "[WL] Tissue carton", "a bracketed shopping title is left as typed");
  assert.equal(open[1].assignee, null);
  assert.deepEqual(parseNewTaskForList("shopping", { title: " Diapers ", assignee: "ZL", due: "2026-12-12" }), {
    ok: true,
    title: "Diapers",
    storedTitle: "Diapers",
    assignee: null,
    due: null,
  });
});

test("a new family task needs a title, a known assignee and a real optional date", () => {
  assert.deepEqual(parseNewFamilyTask({ title: "  Call   lab ", assignee: "ZL" }), {
    ok: true,
    title: "Call lab",
    storedTitle: "[ZL] Call lab",
    assignee: "ZL",
    due: null,
  });
  assert.equal(parseNewFamilyTask({ title: "x", due: "2026-12-12" }).ok, true);
  assert.deepEqual(parseNewFamilyTask({ title: "[WL] Call lab", assignee: "Both" }), {
    ok: true,
    title: "Call lab",
    storedTitle: "[Both] Call lab",
    assignee: "Both",
    due: null,
  }, "exactly one prefix is stored");
  assert.deepEqual(parseNewFamilyTask({ title: "   " }), { ok: false, error: "title required" });
  assert.deepEqual(parseNewFamilyTask({ title: "a".repeat(201) }), { ok: false, error: "title too long" });
  assert.equal(parseNewFamilyTask({ title: "a".repeat(200) }).ok, true);
  assert.deepEqual(parseNewFamilyTask({ title: "x", assignee: "Anya" }), { ok: false, error: "bad assignee" });
  assert.deepEqual(parseNewFamilyTask({ title: "x", due: "2026-02-31" }), { ok: false, error: "bad due date" });
  assert.equal(validDay("2028-02-29"), true);
  assert.equal(validDay("2027-02-29"), false);
  assert.equal(validId("abc_DEF-123"), true);
  assert.equal(validId("../x"), false);
});

test("adds are throttled: a gap between them and a cap per window", () => {
  const allow = makeAddLimiter(3, 10_000, 1000);
  assert.equal(allow(0), true);
  assert.equal(allow(500), false, "too soon");
  assert.equal(allow(1500), true);
  assert.equal(allow(3000), true);
  assert.equal(allow(5000), false, "cap of 3 per window");
  assert.equal(allow(10_001), true, "oldest add has left the window");
});

test("today is the user's own date: the sent date wins, Singapore is the fallback", () => {
  const now = Date.UTC(2026, 11, 9, 21, 55); // 10 Dec in Singapore and Japan
  assert.equal(resolveToday("2026-12-10", now), "2026-12-10");
  assert.equal(resolveToday(undefined, now), "2026-12-10");
  assert.equal(resolveToday("2026-12-20", now), "2026-12-10", "a wildly wrong clock falls back");
  assert.equal(resolveToday("tomorrow", now), "2026-12-10");
});
