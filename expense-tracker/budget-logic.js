// Pure budget helpers for the expense tracker, shared with the node tests.
// An entry is a one-off when its own `scope` field says "one-off" (set per
// entry in the expenses row). One-offs stay in the expense list, card bars,
// the category chart, search and CSV (the spending history), but are left
// out of the monthly budget bar and its "left this month" figure.
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.BudgetLogic = api;
})(typeof self !== "undefined" ? self : this, function () {
  function isOneOff(expense) {
    return Boolean(expense) && String(expense.scope || "").toLowerCase() === "one-off";
  }

  function inMonth(expense, monthKey) {
    return Boolean(expense) && typeof expense.date === "string" && expense.date.slice(0, 7) === monthKey;
  }

  function sum(list) {
    return list.reduce((total, e) => total + (Number(e.amount) || 0), 0);
  }

  // Every logged expense this month, one-offs included (the history total).
  function monthLogged(expenses, monthKey) {
    return sum((expenses || []).filter((e) => inMonth(e, monthKey)));
  }

  // What counts against the monthly budget: this month, minus one-offs.
  function monthBudgetSpent(expenses, monthKey) {
    return sum((expenses || []).filter((e) => inMonth(e, monthKey) && !isOneOff(e)));
  }

  function monthOneOffs(expenses, monthKey) {
    const list = (expenses || []).filter((e) => inMonth(e, monthKey) && isOneOff(e));
    return { count: list.length, total: sum(list) };
  }

  // "Funded from" only when the entry itself carries it; nothing is guessed.
  function fundedFrom(expense) {
    if (!expense) return "";
    const value = expense.fundedFrom != null ? expense.fundedFrom : expense.funded_from;
    return typeof value === "string" ? value.trim() : "";
  }

  // The add/edit form's One-off tick. Ticked sets scope "one-off"; unticked
  // removes a one-off scope (no scope = monthly). Any other scope value an
  // entry already has is left as it is.
  function withOneOff(expense, on) {
    const next = { ...expense };
    if (on) next.scope = "one-off";
    else if (isOneOff(next)) delete next.scope;
    return next;
  }

  return { isOneOff, monthLogged, monthBudgetSpent, monthOneOffs, fundedFrom, withOneOff };
});
