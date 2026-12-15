// Pure budget sums for budget-alert, tested under node (budget.test.ts).
// Same rules as expense-tracker/budget-logic.js: an entry whose own
// `scope` is "one-off" (any case) is left out of the monthly budget but
// still counts toward its card's cap; insurance premiums (MCC 6300/5960,
// excluded from the bonus earn the caps track) do not count toward a cap.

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

const INSURANCE_MERCHANT =
  /\b(singlife|great eastern|prudential|manulife|tokio marine|ntuc income|income insurance|aia|fwd|etiqa|aviva|allianz|axa|zurich|chubb|msig|sompo|liberty insurance|raffles health insurance|hsbc life|insurance)\b/i;

export function isInsuranceCharge(expense: any): boolean {
  if (!expense) return false;
  const mcc = String(expense.mcc ?? "").trim();
  if (mcc === "6300" || mcc === "5960") return true;
  if (String(expense.category ?? "").trim().toLowerCase() === "insurance") return true;
  const tags = ([] as any[]).concat(expense.tag ?? [], expense.tags ?? []);
  if (tags.some((t) => String(t).trim().toLowerCase() === "insurance")) return true;
  return INSURANCE_MERCHANT.test(`${expense.note ?? ""} ${expense.category ?? ""}`);
}

// A card's cap-eligible spend in its cycle window: one-offs included,
// insurance premiums excluded.
export function cardCycleSpent(expenses: any[], cardId: string, start: string, end: string): number {
  return (Array.isArray(expenses) ? expenses : [])
    .filter((e) => e && e.cardId === cardId && typeof e.date === "string" && e.date >= start && e.date <= end && !isInsuranceCharge(e))
    .reduce((s, e) => s + amountOf(e), 0);
}
