// Meal tally mode: a short-lived quick-log panel in the diary. It is on from
// WINDOW.start to WINDOW.end (inclusive, the device's local date) and hides
// itself after that. Each tap adds one line to that day's "Meal tally" diary
// entry (one entry per day, id meal-tally-YYYY-MM-DD), so the tallies stay
// ordinary diary entries: synced, searchable and editable like any other.
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MealTally = api;
})(typeof self !== "undefined" ? self : this, function () {
  const WINDOW = { start: "2026-12-14", end: "2027-01-04" };
  const MEALS = ["Breakfast", "Lunch", "Dinner", "Snack"];
  const TITLE = "Meal tally";
  const KIND = "meal-tally";

  function isActive(day, window) {
    const w = window || WINDOW;
    return typeof day === "string" && day >= w.start && day <= w.end;
  }

  function entryId(day) {
    return `meal-tally-${day}`;
  }

  function isTallyEntry(entry) {
    return Boolean(entry) && (entry.kind === KIND || (typeof entry.id === "string" && entry.id.startsWith("meal-tally-")));
  }

  function tallyLines(entry) {
    if (!isTallyEntry(entry)) return [];
    return String(entry.text || "")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => MEALS.some((meal) => line === meal || line.startsWith(`${meal} ·`)));
  }

  function cleanNote(note) {
    return String(note || "").replace(/\s+/g, " ").trim().slice(0, 80);
  }

  // Returns a new entries array with one meal added to `day`'s tally entry.
  function addMeal(entries, day, meal, note, time, nowIso) {
    if (!MEALS.includes(meal)) throw new Error(`unknown meal: ${meal}`);
    const line = [meal, time, cleanNote(note)].filter(Boolean).join(" · ");
    const id = entryId(day);
    const list = Array.isArray(entries) ? entries.slice() : [];
    const i = list.findIndex((e) => e && e.id === id);
    if (i >= 0) {
      const existing = list[i];
      const text = String(existing.text || "").replace(/\s+$/, "");
      list[i] = { ...existing, kind: KIND, text: text ? `${text}\n${line}` : line, updatedAt: nowIso };
    } else {
      list.unshift({ id, kind: KIND, date: day, title: TITLE, text: line, attachments: [], createdAt: nowIso, updatedAt: nowIso });
    }
    return list;
  }

  function summary(entries, day, window) {
    const w = window || WINDOW;
    const byMeal = {};
    for (const meal of MEALS) byMeal[meal] = 0;
    let total = 0;
    const days = new Set();
    let todayCount = 0;
    for (const entry of Array.isArray(entries) ? entries : []) {
      if (!isTallyEntry(entry) || !entry.date || entry.date < w.start || entry.date > w.end) continue;
      const lines = tallyLines(entry);
      if (!lines.length) continue;
      total += lines.length;
      days.add(entry.date);
      if (entry.date === day) {
        todayCount = lines.length;
        for (const line of lines) byMeal[line.split(" · ")[0]] += 1;
      }
    }
    return { today: { count: todayCount, byMeal }, total, days: days.size };
  }

  return { WINDOW, MEALS, TITLE, isActive, entryId, isTallyEntry, tallyLines, addMeal, summary };
});
