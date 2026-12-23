// Pure budget helpers for the expense tracker, shared with the node tests.
//
// Card caps here are bonus-earn caps (e.g. Citi Rewards' S$1,000/statement
// month at 4 mpd), not credit limits. Banks exclude insurance premiums
// (MCC 6300/5960) from that bonus earn, so an insurance charge does not
// consume the cap either: cap bars/alerts count cap-eligible spend only.
// The charge itself stays in the expense list, budgets and history.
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

  // Insurance premiums: explicit markers first (MCC 6300/5960, an
  // "Insurance" category, an insurance tag), then known insurer names in
  // the note/category. Bare "NTUC"/"Income" are deliberately not matched —
  // NTUC FairPrice is groceries, not Income Insurance.
  const INSURANCE_MERCHANT =
    /\b(singlife|great eastern|prudential|manulife|tokio marine|ntuc income|income insurance|aia|fwd|etiqa|aviva|allianz|axa|zurich|chubb|msig|sompo|liberty insurance|raffles health insurance|hsbc life|insurance)\b/i;

  function isInsuranceCharge(expense) {
    if (!expense) return false;
    const mcc = String(expense.mcc == null ? "" : expense.mcc).trim();
    if (mcc === "6300" || mcc === "5960") return true;
    if (String(expense.category || "").trim().toLowerCase() === "insurance") return true;
    const tags = [].concat(expense.tag || [], expense.tags || []);
    if (tags.some((t) => String(t).trim().toLowerCase() === "insurance")) return true;
    return INSURANCE_MERCHANT.test(`${expense.note || ""} ${expense.category || ""}`);
  }

  // What counts against a card's bonus cap: every charge in the list
  // (one-offs and other-scope charges included) except insurance premiums.
  function capSpent(list) {
    return sum((list || []).filter((e) => !isInsuranceCharge(e)));
  }

  // Zhen Ling's UOB Lady bonus categories are Family + Transport (S$750
  // each per calendar month). Combined entries on her principal card
  // (ending 6819, alerts forwarded) and Loh's supplementary card under it
  // (ending 8959, alerts direct) share those two caps, so the combined
  // tab splits both cards' spend by merchant: ride-hailing/petrol/
  // SimplyGo to Transport, supermarkets/groceries/kids' wear to Family,
  // and the rest to a neither bucket that earns only the 0.4 mpd base
  // rate. Classification is derived from the note at display time; the
  // stored rows are never rewritten. GrabFood is dining, not transport.
  const LADY_CARD_IDS = ["uob_lady_supp_8959", "wife_uob_6819"];
  const LADY_TRANSPORT =
    /\b(grab|gojek|flashpay|simplygo|taxi|comfortdelgro|zig|ryde|tada|petrol|esso|shell|spc|caltex|sinopec)\b/i;
  const LADY_FAMILY =
    /\b(fairprice|cold storage|sheng siong|giant|supermarket|grocer\w*|isetan|mothercare|kids?\b|children)/i;

  function ladyCategory(expense) {
    if (!expense) return null;
    const note = String(expense.note || "");
    if (/grab\s*food/i.test(note)) return null;
    if (LADY_FAMILY.test(note)) return "family";
    if (LADY_TRANSPORT.test(note)) return "transport";
    if (String(expense.category || "").trim().toLowerCase() === "transport") return "transport";
    return null;
  }

  // This month's Zhen Lady cap usage across the 6819 + 8959 cards.
  function combinedLadyCaps(entries, monthKey) {
    const totals = { transport: 0, family: 0, neither: 0 };
    for (const e of entries || []) {
      if (!LADY_CARD_IDS.includes(e.cardId) || !inMonth(e, monthKey)) continue;
      totals[ladyCategory(e) || "neither"] += Number(e.amount) || 0;
    }
    for (const key of Object.keys(totals)) totals[key] = Math.round(totals[key] * 100) / 100;
    return totals;
  }

  return {
    isOneOff,
    monthLogged,
    monthBudgetSpent,
    monthOneOffs,
    fundedFrom,
    withOneOff,
    isInsuranceCharge,
    capSpent,
    ladyCategory,
    combinedLadyCaps,
  };
});
