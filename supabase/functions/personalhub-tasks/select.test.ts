// Run from the repo root:
//   node --experimental-strip-types --test supabase/functions/personalhub-tasks/select.test.ts
// All data here is fictional.
import test from "node:test";
import assert from "node:assert/strict";
import { canToggle, cleanTitle, dueDay, selectDue, validId } from "./select.ts";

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
