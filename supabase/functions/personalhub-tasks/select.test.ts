// Run from the repo root:
//   node --experimental-strip-types --test supabase/functions/personalhub-tasks/select.test.ts
// All data here is fictional.
import test from "node:test";
import assert from "node:assert/strict";
import { canToggle, cleanTitle, dueDay, dueTimestamp, makeAddLimiter, parseNewTask, resolveToday, selectDue, singaporeDayOf, utcDay, validDay, validId } from "./select.ts";

const TODAY = "2026-11-30";

test("due dates are dates, not instants", () => {
  assert.equal(dueDay("2026-11-30T00:00:00.000Z"), "2026-11-30");
  assert.equal(dueDay(undefined), "");
  assert.equal(dueDay("soon"), "");
});

test("today and overdue only, open only, overdue first and flagged", () => {
  const lists = [
    {
      list: { id: "L1", title: "My Tasks" },
      tasks: [
        { id: "a", title: "Today thing", status: "needsAction", due: "2026-11-30T00:00:00.000Z" },
        { id: "b", title: "Late thing", status: "needsAction", due: "2026-11-27T00:00:00.000Z" },
        { id: "c", title: "Tomorrow", status: "needsAction", due: "2026-12-01T00:00:00.000Z" },
        { id: "d", title: "Done already", status: "completed", due: "2026-11-30T00:00:00.000Z" },
        { id: "e", title: "No date", status: "needsAction" },
        { id: "f", title: "Gone", status: "needsAction", due: "2026-11-30T00:00:00.000Z", deleted: true },
        { id: "bad id!", title: "Odd id", status: "needsAction", due: "2026-11-30T00:00:00.000Z" },
      ],
    },
    { list: { id: "L2", title: "Clinic" }, tasks: [{ id: "g", title: "  Call   lab  ", due: "2026-11-30T00:00:00.000Z" }] },
  ];
  const { items, truncated } = selectDue(lists, TODAY);
  assert.deepEqual(items.map((i) => i.id), ["b", "g", "a"]);
  assert.equal(items[0].overdueDays, 3);
  assert.equal(items[1].overdueDays, 0);
  assert.equal(items[1].title, "Call lab");
  assert.equal(items[1].listTitle, "Clinic");
  assert.equal(truncated, false);
});

test("a long list is capped and says so", () => {
  const tasks = Array.from({ length: 70 }, (_, i) => ({ id: `t${i}`, title: `T${i}`, due: "2026-11-30T00:00:00.000Z" }));
  const { items, truncated } = selectDue([{ list: { id: "L" }, tasks }], TODAY);
  assert.equal(items.length, 60);
  assert.equal(truncated, true);
  assert.equal(items[0].listTitle, "Tasks");
});

test("ticking is allowed only for tasks the card shows", () => {
  assert.equal(canToggle({ id: "a", due: "2026-11-30T00:00:00.000Z" }, TODAY), true);
  assert.equal(canToggle({ id: "a", due: "2026-11-01T00:00:00.000Z" }, TODAY), true);
  assert.equal(canToggle({ id: "a", due: "2026-12-01T00:00:00.000Z" }, TODAY), false, "future");
  assert.equal(canToggle({ id: "a" }, TODAY), false, "no due date");
  assert.equal(canToggle({ id: "a", due: "2026-11-30T00:00:00.000Z", deleted: true }, TODAY), false);
  assert.equal(canToggle(null, TODAY), false);
});

test("ids and titles are cleaned before use", () => {
  assert.equal(validId("abc_DEF-123"), true);
  assert.equal(validId("../x"), false);
  assert.equal(validId(""), false);
  assert.equal(validId(5), false);
  assert.equal(cleanTitle("  "), "(untitled task)");
  assert.equal(cleanTitle("x".repeat(300)).length, 200);
});

test("a new task needs a title of at most 200 characters and a real date", () => {
  assert.deepEqual(parseNewTask({ title: "  Call   lab " }, TODAY), { ok: true, title: "Call lab", due: TODAY }, "due defaults to today");
  assert.deepEqual(parseNewTask({ title: "x", due: "2026-12-05" }, TODAY), { ok: true, title: "x", due: "2026-12-05" });
  assert.deepEqual(parseNewTask({ title: "x", due: "" }, TODAY), { ok: true, title: "x", due: TODAY });
  assert.deepEqual(parseNewTask({ title: "   " }, TODAY), { ok: false, error: "title required" });
  assert.deepEqual(parseNewTask({}, TODAY), { ok: false, error: "title required" });
  assert.deepEqual(parseNewTask({ title: 42 }, TODAY), { ok: false, error: "title required" });
  assert.equal(parseNewTask({ title: "a".repeat(200) }, TODAY).ok, true);
  assert.deepEqual(parseNewTask({ title: "a".repeat(201) }, TODAY), { ok: false, error: "title too long" });
  assert.deepEqual(parseNewTask({ title: "x", due: "2026-02-31" }, TODAY), { ok: false, error: "bad due date" });
  assert.deepEqual(parseNewTask({ title: "x", due: "tomorrow" }, TODAY), { ok: false, error: "bad due date" });
  assert.deepEqual(parseNewTask({ title: "x", due: 20261201 }, TODAY), { ok: false, error: "bad due date" });
  assert.equal(validDay("2028-02-29"), true);
  assert.equal(validDay("2027-02-29"), false);
  assert.equal(dueTimestamp("2026-11-30"), "2026-11-30T00:00:00.000Z");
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

test("today is the user's own date: the sent date wins, Singapore is the fallback, never UTC", () => {
  // 6:55 am on 1 Dec in Japan (UTC+9) = 21:55 UTC on 30 Nov = 5:55 am on 1 Dec in Singapore.
  const now = Date.UTC(2026, 10, 30, 21, 55);
  assert.equal(utcDay(now), "2026-11-30", "the server's UTC date is still yesterday");
  assert.equal(singaporeDayOf(now), "2026-12-01");
  assert.equal(resolveToday("2026-12-01", now), "2026-12-01", "the app's local date is used");
  assert.equal(resolveToday(undefined, now), "2026-12-01", "no date sent: Singapore, not UTC");
  assert.equal(resolveToday("", now), "2026-12-01");
  // 00:30 JST on 2 Dec = 15:30 UTC on 1 Dec = 23:30 SGT on 1 Dec: Japan is a day ahead of Singapore.
  const late = Date.UTC(2026, 11, 1, 15, 30);
  assert.equal(resolveToday("2026-12-02", late), "2026-12-02");
  assert.equal(resolveToday(undefined, late), "2026-12-01");
  // within 2 days of UTC is accepted; further, or not a real date, falls back to Singapore
  assert.equal(resolveToday("2026-12-02", now), "2026-12-02");
  assert.equal(resolveToday("2026-12-03", now), "2026-12-01", "3 days from UTC is refused");
  assert.equal(resolveToday("2026-12-04", now), "2026-12-01");
  assert.equal(resolveToday("2026-11-27", now), "2026-12-01");
  assert.equal(resolveToday("2026-02-31", now), "2026-12-01");
  assert.equal(resolveToday("tomorrow", now), "2026-12-01");
  assert.equal(resolveToday(20261201, now), "2026-12-01");
});

test("due dates match by date part: 1 Dec tasks show on 1 Dec and not on 30 Nov", () => {
  const tasks = [
    { id: "a", title: "due 1 Dec", status: "needsAction", due: "2026-12-01T00:00:00.000Z" },
    { id: "b", title: "due 30 Nov", status: "needsAction", due: "2026-11-30T00:00:00.000Z" },
    { id: "c", title: "due 2 Dec", status: "needsAction", due: "2026-12-02T00:00:00.000Z" },
  ];
  const lists = [{ list: { id: "L1", title: "My Tasks" }, tasks }];
  assert.deepEqual(selectDue(lists, "2026-12-01").items.map((i) => [i.id, i.overdueDays]), [["b", 1], ["a", 0]]);
  assert.deepEqual(selectDue(lists, "2026-11-30").items.map((i) => i.id), ["b"]);
  assert.equal(canToggle(tasks[0], "2026-12-01"), true);
  assert.equal(canToggle(tasks[0], "2026-11-30"), false);
});
