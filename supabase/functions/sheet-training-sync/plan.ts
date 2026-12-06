// Pure Plan-tab logic for sheet-training-sync: no network, no secrets, so it
// can be tested under node (see plan.test.ts).
//
// The Plan tab is the source of truth for the training plan:
//   - a row that matches an exercise updates it (sets, reps, weight, equipment);
//   - a row that matches nothing adds a custom exercise;
//   - a row that matches an exercise hidden earlier brings it back;
//   - an exercise with no row in the tab is hidden from the plan.
//
// "Hidden" means deletedExercises["<template>-<exercise>"] = true, the same
// soft delete the app always used. Nothing is spliced out of templates or
// customExercises, so exercise indexes never shift and the dated tick keys
// (state.done "YYYY-MM-DD-<template>-<exercise>-<set>") and state.log
// entries for past sessions keep pointing at the right exercise. This module
// never touches done, log, actualWeight, actualReps or rpe.
//
// Removal is guarded so a bad read can never wipe the plan:
//   - no valid rows (empty tab, header only, failed parse): nothing is hidden;
//   - any row whose Focus matches no template, or more than one: nothing is
//     hidden this run (a renamed focus would otherwise hide a whole day);
//   - hiding would leave no visible exercise, or would hide more than half
//     of the visible exercises in one run: nothing is hidden, with a note.
// A failed sheet read throws before this runs, so it never gets here.

export type PlanRow = { focus: string; exercise: string; sets?: number; reps?: number; weight?: string; equipment?: string };
export type PlanResult = { status: "added" | "updated" | "restored" | "unchanged" | "skipped"; reason?: string; key?: string };
export type PlanSync = {
  added: number;
  updated: number;
  restored: number;
  removed: string[];
  skipped: number;
  removalBlocked: string;
  changed: boolean;
  notes: string[];
};

export const MAX_REMOVAL_SHARE = 0.5;

export function numOrUndefined(v: unknown): number | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

export function strOrUndefined(v: unknown): string | undefined {
  const s = typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim();
  return s === "" ? undefined : s;
}

// Raw values from Plan!A2:F into rows; rows missing Focus or Exercise are dropped.
export function parsePlanRows(rawRows: unknown[][]): PlanRow[] {
  const rows: PlanRow[] = [];
  for (const r of Array.isArray(rawRows) ? rawRows : []) {
    if (!Array.isArray(r)) continue;
    const focus = strOrUndefined(r[0]);
    const exercise = strOrUndefined(r[1]);
    if (!focus || !exercise) continue;
    rows.push({
      focus,
      exercise,
      sets: numOrUndefined(r[2]),
      reps: numOrUndefined(r[3]),
      weight: strOrUndefined(r[4]),
      equipment: strOrUndefined(r[5]),
    });
  }
  return rows;
}

// base+custom exercises for a template, in the same stable order/indexing
// as training-app's own exercisesFor(), but read from the synced
// state.templates rather than a hardcoded constant.
export function exercisesForState(state: any, templateIdx: number): any[] {
  return (state.templates[templateIdx]?.exercises ?? []).concat(state.customExercises[templateIdx] ?? []);
}

function effectiveExState(state: any, templateIdx: number, exIdx: number, baseEx: any): any {
  const override = state.exerciseOverrides[`${templateIdx}-${exIdx}`];
  return override ? { ...baseEx, ...override } : baseEx;
}

function isDeletedState(state: any, templateIdx: number, exIdx: number): boolean {
  return !!state.deletedExercises[`${templateIdx}-${exIdx}`];
}

function ensurePlanKeys(state: any): void {
  for (const k of ["exerciseOverrides", "customExercises", "deletedExercises"]) {
    if (!state[k] || typeof state[k] !== "object" || Array.isArray(state[k])) state[k] = {};
  }
}

function focusMatches(state: any, focus: string): number[] {
  return state.templates
    .map((t: any, idx: number) => ({ t, idx }))
    .filter(({ t }: any) => t && t.focus === focus)
    .map(({ idx }: any) => idx);
}

// Applies one Plan-tab row to `state` in place.
export function applyPlanRow(state: any, row: PlanRow): PlanResult {
  if (!Array.isArray(state.templates)) return { status: "skipped", reason: "no templates in synced state yet" };
  ensurePlanKeys(state);

  const matches = focusMatches(state, row.focus);
  if (matches.length !== 1) {
    return {
      status: "skipped",
      reason: matches.length === 0 ? `no template with focus "${row.focus}"` : `focus "${row.focus}" matches multiple templates`,
    };
  }
  const templateIdx = matches[0];

  // Match on the current effective name against ALL exercises, hidden ones
  // included, so a row for a hidden exercise brings that same exercise back
  // (same index, same history) instead of adding a duplicate.
  const all = exercisesForState(state, templateIdx);
  const wanted = row.exercise.trim().toLowerCase();
  let foundExIdx = -1;
  for (let exIdx = 0; exIdx < all.length; exIdx++) {
    const eff = effectiveExState(state, templateIdx, exIdx, all[exIdx]);
    if (String(eff.name ?? "").trim().toLowerCase() === wanted) {
      foundExIdx = exIdx;
      break;
    }
  }

  if (foundExIdx === -1) {
    const newEx: any = { name: row.exercise, sets: row.sets ?? 1, reps: row.reps ?? 1 };
    if (row.equipment) newEx.sub = row.equipment;
    if (row.weight) newEx.weight = row.weight;
    if (!state.customExercises[templateIdx]) state.customExercises[templateIdx] = [];
    state.customExercises[templateIdx].push(newEx);
    return { status: "added", key: `${templateIdx}-${all.length}` };
  }

  const key = `${templateIdx}-${foundExIdx}`;
  let restored = false;
  if (isDeletedState(state, templateIdx, foundExIdx)) {
    delete state.deletedExercises[key];
    restored = true;
  }

  const base = all[foundExIdx];
  const nextOverride: any = { ...(state.exerciseOverrides[key] || {}) };
  let changed = false;

  if (row.sets !== undefined && row.sets !== (nextOverride.sets ?? base.sets)) {
    nextOverride.sets = row.sets;
    changed = true;
  }
  if (row.reps !== undefined && row.reps !== (nextOverride.reps ?? base.reps)) {
    nextOverride.reps = row.reps;
    changed = true;
  }
  if (row.weight !== undefined && row.weight !== (nextOverride.weight ?? base.weight ?? "")) {
    nextOverride.weight = row.weight;
    changed = true;
  }
  if (row.equipment !== undefined && row.equipment !== (nextOverride.sub ?? base.sub ?? "")) {
    nextOverride.sub = row.equipment;
    changed = true;
  }

  if (changed) {
    // Keep the override minimal: drop any field that now matches the base.
    for (const k of ["sets", "reps", "weight", "sub"]) {
      if (nextOverride[k] === base[k]) delete nextOverride[k];
    }
    if (Object.keys(nextOverride).length === 0) delete state.exerciseOverrides[key];
    else state.exerciseOverrides[key] = nextOverride;
  }

  if (restored) return { status: "restored", key };
  return { status: changed ? "updated" : "unchanged", key };
}

// Applies every row, then hides plan exercises that have no row (guarded).
export function syncPlan(state: any, rows: PlanRow[]): PlanSync {
  const out: PlanSync = { added: 0, updated: 0, restored: 0, removed: [], skipped: 0, removalBlocked: "", changed: false, notes: [] };
  if (!state || !Array.isArray(state.templates)) {
    out.skipped = rows.length;
    out.removalBlocked = "no templates in synced state yet";
    return out;
  }
  ensurePlanKeys(state);

  const seen = new Set<string>();
  let focusProblem = "";
  for (const row of rows) {
    const result = applyPlanRow(state, row);
    if (result.key) seen.add(result.key);
    if (result.status === "added") out.added++;
    else if (result.status === "updated") out.updated++;
    else if (result.status === "restored") out.restored++;
    else if (result.status === "skipped") {
      out.skipped++;
      if (!focusProblem && result.reason) focusProblem = result.reason;
    }
  }

  // Templates the sheet can address: a non-empty focus no other template shares.
  const counts = new Map<string, number>();
  for (const t of state.templates) {
    const f = t && typeof t.focus === "string" ? t.focus : "";
    if (f) counts.set(f, (counts.get(f) ?? 0) + 1);
  }
  const visible: string[] = [];
  const missing: string[] = [];
  state.templates.forEach((t: any, templateIdx: number) => {
    if (!t || typeof t.focus !== "string" || counts.get(t.focus) !== 1) return;
    exercisesForState(state, templateIdx).forEach((_ex: any, exIdx: number) => {
      if (isDeletedState(state, templateIdx, exIdx)) return;
      const key = `${templateIdx}-${exIdx}`;
      visible.push(key);
      if (!seen.has(key)) missing.push(key);
    });
  });

  if (missing.length) {
    if (!rows.length) out.removalBlocked = "the Plan tab has no exercise rows";
    else if (focusProblem) out.removalBlocked = `a row was skipped (${focusProblem})`;
    else if (missing.length >= visible.length) out.removalBlocked = `that would hide every exercise (${missing.length})`;
    else if (missing.length > Math.floor(visible.length * MAX_REMOVAL_SHARE)) {
      out.removalBlocked = `that would hide ${missing.length} of ${visible.length} exercises in one run`;
    }
    if (!out.removalBlocked) {
      for (const key of missing) state.deletedExercises[key] = true;
      out.removed = missing;
    } else {
      out.notes.push(`not hiding ${missing.length} exercise(s) missing from the sheet: ${out.removalBlocked}`);
    }
  }

  out.changed = Boolean(out.added || out.updated || out.restored || out.removed.length);
  return out;
}

export function planSummary(result: PlanSync): string {
  return [
    `${result.added} added`,
    `${result.updated} updated`,
    ...(result.restored ? [`${result.restored} restored`] : []),
    ...(result.removed.length ? [`${result.removed.length} hidden (${result.removed.join(", ")})`] : []),
    ...(result.skipped ? [`${result.skipped} skipped`] : []),
  ].join(", ");
}
