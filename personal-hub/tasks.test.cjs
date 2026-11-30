// Run from the repo root: node --test personal-hub/tasks.test.cjs
// All data here is fictional.
const test = require("node:test");
const assert = require("node:assert/strict");
const T = require("./tasks.js");

const ok = (tasks, extra = {}) => ({ ok: true, data: { connected: true, today: "2026-11-30", tasks, truncated: false, ...extra } });
const task = (over = {}) => ({ id: "t1", listId: "L1", listTitle: "My Tasks", title: "Call lab", overdueDays: 0, ...over });

test("reply becomes card state: ready, off, error", () => {
  const ready = T.fromResponse(ok([task(), task({ id: "t2", overdueDays: 2.9, title: "Late" }), { id: 5 }]));
  assert.equal(ready.status, "ready");
  assert.equal(ready.items.length, 2, "malformed rows are dropped");
  assert.equal(ready.items[1].overdueDays, 2);
  assert.equal(ready.items[0].done, false);
  assert.equal(T.fromResponse({ ok: true, data: { connected: false, reason: "not_configured", tasks: [] } }).status, "off");
  assert.equal(T.fromResponse({ ok: true, data: { connected: false, reason: "auth_failed" } }).reason, "auth_failed");
  const err = T.fromResponse({ ok: false, error: "not signed in" });
  assert.equal(err.status, "error");
  assert.equal(err.text, "Sign in again to see tasks.");
  assert.equal(T.fromResponse(null).status, "error");
});

test("card lists tasks with a checkbox each, flags overdue, counts open ones", () => {
  const items = [task({ overdueDays: 3, title: "Renew <b>thing</b>" }), task({ id: "t2", title: "Today one" }), task({ id: "t3", title: "Done one", done: true })];
  const html = T.cardHtml({ status: "ready", items, busy: {}, msg: "" });
  assert.match(html, /<h2>Today's tasks<\/h2>/);
  assert.match(html, /2 open/);
  assert.equal((html.match(/type="checkbox"/g) || []).length, 3);
  assert.match(html, /data-task="t1" data-list="L1"/);
  assert.match(html, /Overdue by 3 days · My Tasks/);
  assert.match(html, /Due today · My Tasks/);
  assert.equal((html.match(/task-flag/g) || []).length, 1, "only the open overdue task carries the flag");
  assert.match(html, /is-done[^>]*>[\s\S]*?checked/);
  assert.match(html, /Renew &lt;b&gt;thing&lt;\/b&gt;/, "titles are escaped");
  assert.match(html, /data-action="tasks-refresh"/);
  assert.match(T.dueText(1), /Overdue by 1 day$/);
});

test("busy tasks are disabled; messages show in a status region", () => {
  const html = T.cardHtml({ status: "ready", items: [task()], busy: { t1: true }, msg: "Couldn't update that task." });
  assert.match(html, /type="checkbox"[^>]*disabled/);
  assert.match(html, /role="status"[^>]*>Couldn't update that task\./);
});

test("empty, loading, signed out, not connected and error states", () => {
  assert.match(T.cardHtml({ status: "ready", items: [] }), /Nothing due today\./);
  assert.match(T.cardHtml({ status: "loading", items: [] }), /Loading tasks/);
  assert.match(T.cardHtml({ status: "signed-out", items: [] }), /Sign in to see tasks/);
  const off = T.cardHtml({ status: "off", reason: "not_configured", items: [] });
  assert.match(off, /Google Tasks isn't connected yet/);
  assert.doesNotMatch(off, /type="checkbox"/);
  assert.match(T.cardHtml({ status: "off", reason: "auth_failed", items: [] }), /needs to be renewed/);
  assert.match(T.cardHtml({ status: "error", items: [], text: "Couldn't load tasks." }), /Couldn't load tasks\./);
  assert.match(T.cardHtml({ status: "ready", items: [task()], truncated: true }), /first 60/);
  assert.match(T.cardHtml(undefined), /Loading tasks/);
});

test("tick errors say what to do, never raw codes", () => {
  assert.match(T.toggleError("needs_write_scope"), /read-only/);
  assert.match(T.toggleError("only tasks due today or overdue can be changed here"), /isn't due today/);
  assert.match(T.toggleError("task not found"), /gone/);
  assert.match(T.toggleError("not signed in"), /Sign in again/);
  assert.match(T.toggleError("boom"), /put back/);
});

test("the card has an add form once loaded, due date defaults to the function's today", () => {
  const ready = T.fromResponse(ok([task()]));
  assert.equal(ready.today, "2026-11-30");
  const html = T.cardHtml({ ...ready, busy: {} });
  assert.match(html, /<form class="card task-add" data-task-add/);
  assert.match(html, /name="title" maxlength="200" placeholder="Add a task"/);
  assert.match(html, /type="date" name="due" value="2026-11-30"/);
  assert.match(html, /type="submit"[^>]*>Add</);
  assert.match(T.cardHtml({ status: "ready", items: [] }), /task-add/, "also when nothing is due");
  for (const status of ["loading", "off", "error", "signed-out"]) assert.doesNotMatch(T.cardHtml({ status, items: [] }), /task-add/, `no form while ${status}`);
});

test("add form keeps the draft (escaped), and locks while adding", () => {
  const html = T.cardHtml({ status: "ready", items: [], today: "2026-11-30", draft: { title: 'Buy "milk" <now>', due: "2026-12-02" } });
  assert.match(html, /value="Buy &quot;milk&quot; &lt;now&gt;"/);
  assert.match(html, /value="2026-12-02"/);
  const busy = T.cardHtml({ status: "ready", items: [], today: "2026-11-30", adding: true });
  assert.equal((busy.match(/task-add[\s\S]*$/)[0].match(/disabled/g) || []).length, 3, "title, date and button are all disabled");
  assert.match(busy, /Adding…/);
  assert.match(T.cardHtml({ status: "ready", items: [], today: "2026-11-30", draft: { title: "x", due: "" } }), /type="date" name="due" value=""/, "a cleared date stays cleared (function defaults it to today)");
});

test("new task input is checked before the call", () => {
  assert.deepEqual(T.checkNew("  Call   lab ", "2026-12-01"), { ok: true, title: "Call lab", due: "2026-12-01" });
  assert.deepEqual(T.checkNew("x", ""), { ok: true, title: "x", due: "" });
  assert.equal(T.checkNew("   ", "").ok, false);
  assert.equal(T.checkNew("a".repeat(200), "").ok, true);
  assert.equal(T.checkNew("a".repeat(201), "").ok, false);
  assert.equal(T.checkNew("x", "01/12/2026").ok, false);
});

test("add replies and errors are in plain words", () => {
  assert.match(T.addError("needs_write_scope"), /read-only/);
  assert.match(T.addError("too many adds, wait a moment"), /Wait a moment/);
  assert.match(T.addError("not authorized"), /Sign in again/);
  assert.match(T.addError("boom"), /still here/);
  assert.equal(T.addedText({ ok: true, data: { shown: true } }, "2026-11-30", "2026-11-30"), "Task added.");
  assert.match(T.addedText({ ok: true, data: { shown: false } }, "2026-12-09", "2026-11-30"), /Task added for 2026-12-09/);
  assert.equal(T.addedText({ ok: true, data: {} }, "2026-11-30", "2026-11-30"), "Task added.");
});

test("localDay is the device's calendar date, not UTC", () => {
  // Built from local parts, so it is right in any time zone the tests run in.
  assert.equal(T.localDay(new Date(2026, 11, 1, 6, 55)), "2026-12-01");
  assert.equal(T.localDay(new Date(2026, 10, 30, 23, 59)), "2026-11-30");
  assert.equal(T.localDay(new Date(2026, 0, 5, 0, 0)), "2026-01-05");
  assert.match(T.localDay(), /^\d{4}-\d{2}-\d{2}$/);
});
