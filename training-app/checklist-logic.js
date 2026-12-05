// Date-scoped workout checklist helpers. Used by training-app/script.js
// (browser) and training-app/checklist-logic.test.cjs (Node).
//
// Checklist keys used to be `${templateIdx}-${exIdx}-${setIdx}` for the
// whole Mon–Sun week. Logging Saturday's or Sunday's template on Monday
// (a makeup, or opening that tab) therefore left those sets ticked for
// the actual Saturday and Sunday later in the same week.
// Keys are now `${YYYY-MM-DD}-${templateIdx}-${exIdx}-${setIdx}` for the
// calendar date the ticks belong to. A future day tab (e.g. Saturday
// opened on Monday) stores ticks under today, so they do not appear when
// that future date arrives.
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.TrainingChecklist = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function dateStrFor(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  // Identifies a week by the date of its Monday. Weeks run Mon–Sun,
  // matching the day tabs.
  function weekKeyFor(d) {
    const day = d.getDay(); // 0 = Sun
    const diffToMonday = day === 0 ? -6 : 1 - day;
    const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() + diffToMonday);
    return dateStrFor(monday);
  }

  function dateForSlot(weekKey, slotIdx) {
    const [y, m, d] = String(weekKey)
      .split("-")
      .map(Number);
    const monday = new Date(y, m - 1, d);
    return dateStrFor(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + slotIdx));
  }

  function checklistKey(dateStr, templateIdx, exIdx, setIdx) {
    return `${dateStr}-${templateIdx}-${exIdx}-${setIdx}`;
  }

  function isDatedChecklistKey(k) {
    return /^\d{4}-\d{2}-\d{2}-\d+-\d+-\d+$/.test(k);
  }

  function isLegacyChecklistKey(k) {
    return /^\d+-\d+-\d+$/.test(k);
  }

  // Date used to read/write ticks while viewing a day tab.
  // Future tabs (doing Saturday's session on Monday) store under today
  // so the real Saturday later in the week starts empty. Past and today
  // tabs use the tab's own calendar date.
  function checklistDateForSlot(weekKey, slotIdx, today) {
    const tabDate = dateForSlot(weekKey, slotIdx);
    return tabDate > today ? today : tabDate;
  }

  function logEntryMatchesSet(entry, templateIdx, exIdx, setIdx, dates) {
    if (!entry) return false;
    if (entry.templateIdx !== templateIdx) return false;
    if (entry.exIdx !== exIdx) return false;
    if (Number(entry.setNumber) !== setIdx + 1) return false;
    const allowed = Array.isArray(dates) ? dates : [dates];
    return allowed.includes(entry.date);
  }

  // Rebuild this week's ticks from log dates and drop undated (legacy)
  // keys so a Monday makeup no longer lights up Saturday/Sunday.
  // Dated keys already on the state are kept (in-progress prefills).
  // Log values win for any set that has a current-week log entry.
  // Returns true if done/weight/reps/RPE changed.
  function migrateChecklistState(state, weekKey) {
    if (!state || !weekKey) return false;
    const sunday = dateForSlot(weekKey, 6);
    const fields = ["done", "actualWeight", "actualReps", "rpe"];
    const next = { done: {}, actualWeight: {}, actualReps: {}, rpe: {} };

    for (const field of fields) {
      const obj = state[field] || {};
      for (const [k, v] of Object.entries(obj)) {
        if (isDatedChecklistKey(k)) next[field][k] = v;
      }
    }

    const log = Array.isArray(state.log) ? state.log : [];
    for (const entry of log) {
      if (!entry || entry.date < weekKey || entry.date > sunday) continue;
      const templateIdx = Number(entry.templateIdx);
      const exIdx = Number(entry.exIdx);
      const setIdx = Number(entry.setNumber) - 1;
      if (!Number.isFinite(templateIdx) || templateIdx < 0) continue;
      if (!Number.isFinite(exIdx) || exIdx < 0) continue;
      if (!Number.isFinite(setIdx) || setIdx < 0) continue;
      const k = checklistKey(entry.date, templateIdx, exIdx, setIdx);
      next.done[k] = true;
      if (entry.weight != null && entry.weight !== "") next.actualWeight[k] = String(entry.weight);
      if (entry.reps != null && entry.reps !== "") next.actualReps[k] = String(entry.reps);
      if (entry.rpe != null && entry.rpe !== "") next.rpe[k] = String(entry.rpe);
    }

    let changed = false;
    for (const field of fields) {
      const before = state[field] || {};
      const after = next[field];
      const beforeKeys = Object.keys(before);
      const afterKeys = Object.keys(after);
      if (beforeKeys.length !== afterKeys.length) {
        changed = true;
        break;
      }
      for (const k of afterKeys) {
        if (before[k] !== after[k]) {
          changed = true;
          break;
        }
      }
      if (changed) break;
      for (const k of beforeKeys) {
        if (!(k in after)) {
          changed = true;
          break;
        }
      }
      if (changed) break;
    }

    if (!changed) return false;
    state.done = next.done;
    state.actualWeight = next.actualWeight;
    state.actualReps = next.actualReps;
    state.rpe = next.rpe;
    return true;
  }

  return {
    dateStrFor,
    weekKeyFor,
    dateForSlot,
    checklistKey,
    isDatedChecklistKey,
    isLegacyChecklistKey,
    checklistDateForSlot,
    logEntryMatchesSet,
    migrateChecklistState,
  };
});
