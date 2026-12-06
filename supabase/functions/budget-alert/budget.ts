// Pure budget sums for budget-alert, tested under node (budget.test.ts).
// Same one-off rule as expense-tracker/budget-logic.js: an entry whose own
// `scope` is "one-off" (any case) is left out of the monthly budget. It still
// counts toward its card's cap, the same as the tracker's card bars.

export function isOneOff(expense: any): boolean {
  return Boolean(expense) && String(expense.scope ?? "").toLowerCase() === "one-off";
}

function amountOf(expense: any): number {
  const n = Number(expense?.amount);
  return Number.isFinite(n) ? n : 0;
}

// This month's spend against the overall monthly budget, one-offs left out.
export function monthBudgetSpent(expenses: any[], monthKey: string): number {
  return (Array.isArray(expenses) ? expenses : [])
    .filter((e) => e && typeof e.date === "string" && e.date.slice(0, 7) === monthKey && !isOneOff(e))
    .reduce((s, e) => s + amountOf(e), 0);
}

// A card's spend in its cycle window, one-offs included.
export function cardCycleSpent(expenses: any[], cardId: string, start: string, end: string): number {
  return (Array.isArray(expenses) ? expenses : [])
    .filter((e) => e && e.cardId === cardId && typeof e.date === "string" && e.date >= start && e.date <= end)
    .reduce((s, e) => s + amountOf(e), 0);
}
