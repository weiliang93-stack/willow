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
