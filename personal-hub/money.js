// Money tab summary for Wei Liang's Personal Hub. All money code lives in
// this file; script.js and logic.js stay free of it. No network, no DOM.
// It only reshapes the snapshots stored in the live row under money.savings,
// money.bucketList, money.investments and money.miles (written by SQL, see
// shared/personal-hub.sql) plus the trip rows of the expenses_automation
// row, which the page reads and never writes. Nothing here estimates a
// figure: a missing value renders as "Not available".
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.PersonalHubMoney = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  const NA = "Not available";
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function esc(value) {
    return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function isNum(v) {
    return typeof v === "number" && isFinite(v);
  }

  function isISODate(v) {
    return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
  }

  function dayNumber(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return Math.round(Date.UTC(y, m - 1, d) / 86400000);
  }

  function formatDate(iso) {
    if (!isISODate(iso)) return "";
    const [y, m, d] = iso.split("-").map(Number);
    return `${d} ${MONTHS[m - 1]} ${y}`;
  }

  function formatMonth(ym) {
    const m = /^(\d{4})-(\d{2})$/.exec(String(ym || ""));
    return m ? `${MONTHS[Number(m[2]) - 1]} ${m[1]}` : "";
  }

  function formatMoney(n, digits) {
    if (!isNum(n)) return NA;
    const d = digits || 0;
    const body = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
    return `${n < 0 ? "-" : ""}$${body}`;
  }

  function formatCount(n) {
    return isNum(n) ? Math.round(n).toLocaleString("en-US") : NA;
  }

  function formatPct(frac, signed) {
    if (!isNum(frac)) return NA;
    const v = (frac * 100).toFixed(1);
    return `${signed && frac > 0 ? "+" : ""}${v}%`;
  }

  function section(money, key) {
    const v = money && typeof money === "object" ? money[key] : null;
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  }

  function syncedDay(sec) {
    return sec && typeof sec.syncedAt === "string" && isISODate(sec.syncedAt.slice(0, 10)) ? sec.syncedAt.slice(0, 10) : "";
  }

  function stale(sec, today) {
    const day = syncedDay(sec);
    if (!day || !isISODate(today)) return 0;
    const age = dayNumber(today) - dayNumber(day);
    return age > 35 ? age : 0;
  }

  function savingsView(money, today) {
    const s = section(money, "savings");
    if (!s) return null;
    const rows = [
      ["Savings", s.savings],
      ["Investments", s.investments],
      ["CPF OA", s.cpfOa],
      ["CPF SA", s.cpfSa],
      ["CPF MA", s.cpfMa],
    ].map(([label, value]) => ({ label, value: isNum(value) ? value : null }));
    return {
      asOf: isISODate(s.asOf) ? s.asOf : "",
      syncedDay: syncedDay(s),
      staleDays: stale(s, today),
      rows,
      total: isNum(s.total) ? s.total : null,
    };
  }

  function bucketView(money, today) {
    const b = section(money, "bucketList");
    if (!b) return null;
    const items = (Array.isArray(b.items) ? b.items : []).map((x) => String(x || "").trim()).filter(Boolean);
    const fund = b.fund && typeof b.fund === "object" ? b.fund : {};
    const contrib = b.monthlyContribution && typeof b.monthlyContribution === "object" ? b.monthlyContribution : {};
    return {
      items,
      fund: isNum(fund.amount) ? fund.amount : null,
      fundMonth: typeof fund.month === "string" ? fund.month : "",
      contribution: isNum(contrib.amount) ? contrib.amount : null,
      contributionMonth: typeof contrib.month === "string" ? contrib.month : "",
      syncedDay: syncedDay(b),
      staleDays: stale(b, today),
    };
  }

  function investmentsView(money, today) {
    const i = section(money, "investments");
    if (!i) return null;
    const positions = (Array.isArray(i.positions) ? i.positions : [])
      .filter((p) => p && typeof p.ticker === "string" && p.ticker.trim())
      .map((p) => ({
        ticker: p.ticker.trim(),
        qty: isNum(p.qty) ? p.qty : null,
        price: isNum(p.price) ? p.price : null,
        currency: typeof p.currency === "string" ? p.currency.trim() : "",
        valueSgd: isNum(p.valueSgd) ? p.valueSgd : null,
        portfolioPct: isNum(p.portfolioPct) ? p.portfolioPct : null,
        gainLossPct: isNum(p.gainLossPct) ? p.gainLossPct : null,
        gainLossSgd: isNum(p.gainLossSgd) ? p.gainLossSgd : null,
      }));
    const t = i.totals && typeof i.totals === "object" ? i.totals : {};
    return {
      asOf: isISODate(i.asOf) ? i.asOf : "",
      syncedDay: syncedDay(i),
      staleDays: stale(i, today),
      positions,
      totals: {
        valueSgd: isNum(t.valueSgd) ? t.valueSgd : null,
        costSgd: isNum(t.costSgd) ? t.costSgd : null,
        gainLossSgd: isNum(t.gainLossSgd) ? t.gainLossSgd : null,
        gainLossPct: isNum(t.gainLossPct) ? t.gainLossPct : null,
        xirr: isNum(t.xirr) ? t.xirr : null,
      },
    };
  }

  function milesView(money, today) {
    const m = section(money, "miles");
    if (!m) return null;
    const rows = (Array.isArray(m.rows) ? m.rows : [])
      .filter((r) => r && typeof r.name === "string" && r.name.trim())
      .map((r) => {
        const expiryIso = isISODate(r.expiry) ? r.expiry : "";
        const days = expiryIso && isISODate(today) ? dayNumber(expiryIso) - dayNumber(today) : null;
        return {
          name: r.name.trim(),
          points: isNum(r.points) ? r.points : null,
          miles: isNum(r.miles) ? r.miles : null,
          expiryIso,
          expiryText: !expiryIso && typeof r.expiry === "string" && r.expiry.trim() ? r.expiry.trim() : "",
          expiresInDays: days,
          expired: days != null && days < 0,
          expiring: isNum(r.expiring) ? r.expiring : null,
          expiringText: typeof r.expiring === "string" && r.expiring.trim() ? r.expiring.trim() : "",
        };
      });
    return { syncedDay: syncedDay(m), staleDays: stale(m, today), rows, totalMiles: isNum(m.totalMiles) ? m.totalMiles : null };
  }

  // Trip spend per trip from the expenses_automation row. Rows of type
  // "trip" only; other exclusions (fixed, combined, wife_personal) are left out.
  function tripSpend(excluded) {
    if (!Array.isArray(excluded)) return null;
    const byTrip = new Map();
    for (const e of excluded) {
      if (!e || e.type !== "trip") continue;
      const name = typeof e.trip === "string" && e.trip.trim() ? e.trip.trim() : "Unnamed trip";
      if (!byTrip.has(name)) byTrip.set(name, { name, count: 0, total: 0, counted: 0, first: "", last: "" });
      const t = byTrip.get(name);
      t.count += 1;
      if (isNum(e.amount)) {
        t.total += e.amount;
        t.counted += 1;
      }
      if (isISODate(e.date)) {
        if (!t.first || e.date < t.first) t.first = e.date;
        if (!t.last || e.date > t.last) t.last = e.date;
      }
    }
    return [...byTrip.values()]
      .map((t) => ({ ...t, total: t.counted ? Math.round(t.total * 100) / 100 : null }))
      .sort((a, b) => (a.first || "9999").localeCompare(b.first || "9999") || a.name.localeCompare(b.name));
  }

  function tripSpendFromRow(automationState) {
    return automationState && typeof automationState === "object" ? tripSpend(automationState.excludedExpenses) : null;
  }

  // ---- Sync now -----------------------------------------------------------
  // The button calls the personalhub-money-sync Edge Function. These helpers
  // only turn its reply (statuses and dates, never figures) into words.
  const SYNC_MIN_SECONDS = 60;
  const SYNC_SECTIONS = [
    ["savings", "Savings"],
    ["bucketList", "Bucket list"],
    ["investments", "Investments"],
    ["miles", "Miles"],
  ];

  function lastSynced(money) {
    let best = "";
    for (const [key] of SYNC_SECTIONS) {
      const sec = section(money, key);
      if (sec && typeof sec.syncedAt === "string" && sec.syncedAt > best) best = sec.syncedAt;
    }
    return best;
  }

  // "2026-11-30T08:17:54+08:00" -> "30 Nov 2026, 08:17 SGT". The function always
  // stamps Singapore time; any other offset shows the date only.
  function formatSyncTime(iso) {
    const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})[^+-]*([+-]\d{2}:\d{2})?$/.exec(String(iso || ""));
    if (!m || !isISODate(m[1])) return "";
    return m[3] === "+08:00" ? `${formatDate(m[1])}, ${m[2]} SGT` : formatDate(m[1]);
  }

  // Seconds left before another sync is allowed (0 = go ahead).
  function syncWait(lastMs, nowMs) {
    if (!isNum(lastMs) || !isNum(nowMs)) return 0;
    const left = Math.ceil((lastMs + SYNC_MIN_SECONDS * 1000 - nowMs) / 1000);
    return left > 0 ? Math.min(left, SYNC_MIN_SECONDS) : 0;
  }

  function syncResult(data) {
    const secs = data && typeof data === "object" && data.sections && typeof data.sections === "object" ? data.sections : {};
    const written = SYNC_SECTIONS.filter(([key]) => secs[key] && secs[key].status === "ok").map(([, name]) => name);
    const skipped = SYNC_SECTIONS.filter(([key]) => !secs[key] || secs[key].status !== "ok").map(([, name]) => name);
    const when = formatSyncTime(data && data.syncedAt);
    if (!written.length) return { kind: "error", text: "Nothing was updated. The sheets could not be read." };
    const head = skipped.length ? `Updated ${written.length} of ${SYNC_SECTIONS.length} cards` : "All four cards updated";
    return {
      kind: skipped.length ? "warn" : "ok",
      text: `${head}${when ? ` at ${when}` : ""}.${skipped.length ? ` Not updated, still showing the earlier copy: ${skipped.join(", ")}.` : ""}`,
    };
  }

  function syncError(message) {
    const text = String(message || "").trim();
    if (/not signed in|missing authorization/i.test(text)) return "Sign in again to sync.";
    if (/not authorized/i.test(text)) return "This account can't run the sync.";
    return text ? `Sync failed: ${text}` : "Sync failed. Try again in a moment.";
  }

  // sync = { busy, kind: "ok" | "warn" | "error" | "", text }
  function syncBarHtml(sync, money) {
    const st = sync || {};
    const last = formatSyncTime(lastSynced(money));
    const note = st.busy ? "Reading the sheets…" : st.text || (last ? `Last synced ${last}. Refreshes itself on the 2nd of each month.` : "Refreshes itself on the 2nd of each month.");
    return `<div class="money-sync">
      <button type="button" class="money-sync-btn" data-action="money-sync"${st.busy ? ' disabled aria-busy="true"' : ""}>${st.busy ? '<span class="money-spin" aria-hidden="true"></span>Syncing…' : "Sync now"}</button>
      <p class="money-sync-note${st.kind && !st.busy ? ` is-${esc(st.kind)}` : ""}" role="status" aria-live="polite">${esc(note)}</p>
    </div>`;
  }

  // ---- HTML ---------------------------------------------------------------
  function head(title, aside) {
    return `<div class="section-head"><h2>${esc(title)}</h2><div class="section-actions">${aside ? `<span class="aside">${esc(aside)}</span>` : ""}</div></div>`;
  }

  function row(label, value, sub) {
    const na = value === NA;
    return `<div class="money-row"><span class="money-label">${esc(label)}${sub ? `<small>${esc(sub)}</small>` : ""}</span><b class="money-value${na ? " is-na" : ""}">${esc(value)}</b></div>`;
  }

  function empty(title, why) {
    return `${head(title)}<div class="card empty-card">${NA}. ${esc(why)}</div>`;
  }

  function foot(parts) {
    return `<p class="footnote">${parts.filter(Boolean).map(esc).join(" ")}</p>`;
  }

  function staleNote(days) {
    return days ? `Snapshot is ${days} days old; refresh it.` : "";
  }

  function savingsHtml(v) {
    if (!v) return empty("Savings and investments", "No snapshot has been synced yet.");
    return `${head("Savings and investments", v.asOf ? `As at ${formatDate(v.asOf)}` : "")}
      <div class="card list-card money-card">${v.rows.map((r) => row(r.label, r.value == null ? NA : formatMoney(r.value))).join("")}${row("Total with CPF", v.total == null ? NA : formatMoney(v.total))}</div>
      ${foot(["TeoLoh Financial Planning, Balances, Wei Liang rows only, latest month column.", v.syncedDay ? `Synced ${formatDate(v.syncedDay)}.` : "", staleNote(v.staleDays)])}`;
  }

  function bucketHtml(v) {
    if (!v) return empty("Bucket list", "No snapshot has been synced yet.");
    const list = v.items.length
      ? `<div class="card list-card money-card">${v.items.map((x, i) => `<div class="money-row"><span class="money-label">${esc(x)}</span><span class="money-index">${i + 1}</span></div>`).join("")}</div>`
      : `<div class="card empty-card">${NA}. No items in the snapshot.</div>`;
    return `${head("Bucket list", v.items.length ? `${v.items.length} items` : "")}
      <div class="card list-card money-card">${row("Bucket List fund", v.fund == null ? NA : formatMoney(v.fund), v.fundMonth ? `${formatMonth(v.fundMonth)} tab, Annual Funds` : "")}${row("Put aside that month", v.contribution == null ? NA : formatMoney(v.contribution), v.contributionMonth ? `${formatMonth(v.contributionMonth)} tab, Savings Breakdown` : "")}</div>
      ${list}
      ${foot(["Items from Rich Life, Wei Liang's column. Fund from the latest monthly tab of LWL Income & Expenses & Savings.", v.syncedDay ? `Synced ${formatDate(v.syncedDay)}.` : "", staleNote(v.staleDays)])}`;
  }

  function investmentsHtml(v) {
    if (!v) return empty("IBKR holdings", "No snapshot has been synced yet.");
    const rows = v.positions.length
      ? v.positions
          .map((p) => {
            const qty = p.qty == null ? NA : `${formatCount(p.qty)} @ ${p.price == null ? NA : formatMoney(p.price, 2)}${p.currency ? ` ${p.currency}` : ""}`;
            const gl = p.gainLossPct == null && p.gainLossSgd == null ? "" : `${p.gainLossPct == null ? NA : formatPct(p.gainLossPct, true)} · ${p.gainLossSgd == null ? NA : formatMoney(p.gainLossSgd, 0)}`;
            const sub = [qty, p.portfolioPct == null ? "" : `${formatPct(p.portfolioPct)} of portfolio`, gl ? `gain ${gl}` : ""].filter(Boolean).join(" · ");
            return row(p.ticker, p.valueSgd == null ? NA : formatMoney(p.valueSgd), sub);
          })
          .join("")
      : `<p class="empty-line">${NA}. No holdings in the snapshot.</p>`;
    const t = v.totals;
    const totals = [
      row("Total value", t.valueSgd == null ? NA : formatMoney(t.valueSgd)),
      row("Total cost", t.costSgd == null ? NA : formatMoney(t.costSgd)),
      row("Gain", t.gainLossSgd == null && t.gainLossPct == null ? NA : `${t.gainLossSgd == null ? NA : formatMoney(t.gainLossSgd)} (${t.gainLossPct == null ? NA : formatPct(t.gainLossPct, true)})`),
      row("Annual return (XIRR)", t.xirr == null ? NA : formatPct(t.xirr)),
    ].join("");
    return `${head("IBKR holdings", v.asOf ? `Synced ${formatDate(v.asOf)}` : "")}
      <div class="card list-card money-card">${rows}${totals}</div>
      ${foot(["Values in SGD from the Summary tab of LWL Portfolio Tracking Spreadsheet, as the sheet showed them at sync time.", staleNote(v.staleDays)])}`;
  }

  function milesHtml(v) {
    if (!v) return empty("Miles", "No snapshot has been synced yet.");
    const rows = v.rows.length
      ? v.rows
          .map((r) => {
            const pts = r.points == null ? "" : `${formatCount(r.points)} points`;
            const exp = r.expiryIso
              ? `${r.expired ? "Expired" : "Expires"} ${formatDate(r.expiryIso)}`
              : r.expiryText
                ? `Expiry: ${r.expiryText}`
                : "Expiry: Not available";
            const expiring = r.expiring != null ? `${formatCount(r.expiring)} expiring` : r.expiringText ? `Expiring: ${r.expiringText}` : "Expiring: Not available";
            return row(r.name, r.miles == null ? NA : `${formatCount(r.miles)} miles`, [pts, exp, expiring].filter(Boolean).join(" · "));
          })
          .join("")
      : `<p class="empty-line">${NA}. No rows in the snapshot.</p>`;
    return `${head("Miles", v.totalMiles == null ? "" : `${formatCount(v.totalMiles)} miles total`)}
      <div class="card list-card money-card">${rows}</div>
      ${foot(["TeoLoh Financial Planning, Miles tab, Wei Liang's rows (A1:E9) only.", v.syncedDay ? `Synced ${formatDate(v.syncedDay)}.` : "", staleNote(v.staleDays)])}`;
  }

  function tripsHtml(trips, status) {
    const title = "Trip spend";
    if (status === "loading") return `${head(title)}<div class="card empty-card">Loading trip spend…</div>`;
    if (status === "signed-out") return `${head(title)}<div class="card empty-card">Sign in to see trip spend.</div>`;
    if (!trips) return empty(title, "The expense automation row could not be read.");
    if (!trips.length) return `${head(title)}<div class="card empty-card">No trip spend recorded.</div>`;
    const rows = trips
      .map((t) => {
        const span = t.first ? (t.last && t.last !== t.first ? `${formatDate(t.first)} to ${formatDate(t.last)}` : formatDate(t.first)) : "";
        return row(t.name, t.total == null ? NA : formatMoney(t.total, 2), [`${t.count} ${t.count === 1 ? "expense" : "expenses"}`, span].filter(Boolean).join(" · "));
      })
      .join("");
    return `${head(title, "Excluded from the monthly budget")}<div class="card list-card money-card">${rows}</div>
      ${foot(["Read live from the expense automation rows marked as trips. This page never changes them."])}`;
  }

  function summaryHtml(money, trips, tripStatus, today, sync) {
    return [
      syncBarHtml(sync, money),
      savingsHtml(savingsView(money, today)),
      investmentsHtml(investmentsView(money, today)),
      bucketHtml(bucketView(money, today)),
      milesHtml(milesView(money, today)),
      tripsHtml(trips, tripStatus),
    ].join("");
  }

  return {
    NA,
    formatMoney,
    formatCount,
    formatPct,
    formatDate,
    savingsView,
    bucketView,
    investmentsView,
    milesView,
    tripSpend,
    tripSpendFromRow,
    summaryHtml,
    SYNC_MIN_SECONDS,
    lastSynced,
    formatSyncTime,
    syncWait,
    syncResult,
    syncError,
    syncBarHtml,
  };
});
