// Starting Personal Hub document. Written once, only when app_state has
// no "personalhub" row. The repo is public: keep this generic. Real
// scans, renewals and names go into the live row by SQL only.
// Never put NRICs, passport numbers, policy numbers, card numbers or
// money amounts in here or in the live row.
const PERSONAL_HUB_SEED = {
  version: 1,
  owner: { name: "Wei Liang" },
  workSnapshot: { syncedAt: null, source: "", events: [] },
  health: { scans: [], dashboardUrl: "", sheetUrl: "", labSheetUrl: "" },
  renewals: [
    { id: "r-passport", title: "Passport expiry", date: "", notes: "Expiry date only. Never the passport number." },
  ],
  docs: [],
};

if (typeof window !== "undefined") window.PERSONAL_HUB_SEED = PERSONAL_HUB_SEED;
if (typeof module !== "undefined") module.exports = PERSONAL_HUB_SEED;
