// Pure spend sum for sheet-budget-sync, tested under node (spend.test.ts).
// Same one-off rule as expense-tracker/budget-logic.js and budget-alert:
// an entry whose own `scope` is "one-off" (any case) is left out of the
// monthly budget spend, so the R16 figure pushed to the Accounts sheet
// matches the budget the app and budget-alert actually use. One-offs still
// count toward their card's cap elsewhere; this sum is budget-only.

export function isOneOff(expense: any): boolean {
  return Boolean(expense) && String(expense.scope ?? "").toLowerCase() === "one-off";
}

function amountOf(expense: any): number {
  const n = Number(expense?.amount);
  return Number.isFinite(n) ? n : 0;
}

// This month's spend against the monthly budget, one-offs left out.
export function monthlySpend(expenses: any[], monthKey: string): number {
  return (Array.isArray(expenses) ? expenses : [])
    .filter((e) => e && typeof e.date === "string" && e.date.slice(0, 7) === monthKey && !isOneOff(e))
    .reduce((sum, e) => sum + amountOf(e), 0);
}
