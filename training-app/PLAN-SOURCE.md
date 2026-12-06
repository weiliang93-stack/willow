# Workout plan: one source

There is one plan and one log:

| What | Where it lives | Who writes it |
| --- | --- | --- |
| **Plan targets**: exercise, sets, reps, weight, equipment per focus | The **Plan** tab of the Workouts Google Sheet (columns `Focus, Exercise, Sets, Reps, Weight, Equipment`, data from row 2) | Wei Liang, in the sheet |
| **Ticks and logged sets** | Supabase `app_state` row `app = 'training'`: `state.done`, `state.log` | The training app |

`sheet-training-sync` (an Edge Function on a cron, about every 10 minutes) copies the
Plan tab into the training row's `exerciseOverrides` (changes to an existing exercise)
and `customExercises` (a new exercise), and hides exercises that have no row (`deletedExercises`). It is the only writer of those keys. The
training app shows that plan and logs sets, but has no in-app plan editing
(`PLAN_FROM_SHEET` in `script.js`). To change the plan, edit the sheet.

What the sync does with the Plan tab (rules in `supabase/functions/sheet-training-sync/plan.ts`):

- A row's `Focus` must match exactly one template's focus text (e.g. `Legs`, `Upper Back`).
- **Deleting a row hides that exercise from the plan.** It is a soft delete
  (`deletedExercises`); nothing is spliced out, so past ticks (`state.done`, dated keys) and
  `state.log` keep pointing at the right exercise. Putting the row back un-hides the same
  exercise with its history instead of adding a duplicate.
- Guards so a bad read never wipes the plan: nothing is hidden when the tab has no exercise
  rows, when any row's Focus matches no template (or more than one), or when a run would hide
  every exercise or more than half of them. The function's response notes why. A failed sheet
  read stops before any change.

## Mirroring into another space (e.g. Muse's Space)

Read the two sources separately. Never write to either one.

1. **Plan targets**: read the Plan tab directly (Google Sheets API or a connector with
   view access to the sheet). That is the authoritative plan. Don't read it back out of
   `exerciseOverrides`.
2. **Ticks**: read `state.log` from the training row. Each entry has
   `date` (YYYY-MM-DD, Asia/Singapore), `focus`, `exercise`, `setNumber`, `weight`, `reps`, `rpe`.
   `state.done` keys are `YYYY-MM-DD-<template>-<exercise>-<set>`; a key counts only
   for the date it starts with.
3. Match plan rows to log entries on `focus` plus a case-insensitive `exercise` name.

The row is readable only with his Supabase sign-in or the service role. There is no
public read-only JSON endpoint, because one would need a new secret (a feed token for
the reader). If you want one, it would be a small `GET` Edge Function that checks that
token and returns `{ plan: [...Plan tab rows], ticks: [...log entries for a date range] }`
with no other fields.
