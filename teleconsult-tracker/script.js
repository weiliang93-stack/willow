if (typeof location !== "undefined" && /\be2e=1\b/.test(location.search || "")) {
  window.__jsErrors = [];
  window.addEventListener("error", function (e) { window.__jsErrors.push(String(e.message || "error")); });
  window.addEventListener("unhandledrejection", function (e) { window.__jsErrors.push(String(e.reason && e.reason.message || e.reason || "rejection")); });
  window.SupaSync = {
    configured: false,
    mountAuthGate: function (el, cb) { if (typeof cb === "function") cb(null); },
    pullState: function () { return Promise.resolve(null); },
    pushState: function () { return Promise.resolve(false); },
    invokeFunction: function () { return Promise.resolve(null); }
  };
}

function bootApp() {
  "use strict";

  /* ---------------- persistence ---------------- */
  var STORAGE_KEY = "teleconsult-tracker-state-v1";

  function pad2(n) { return n < 10 ? "0" + n : String(n); }
  function todayStr() {
    var d = new Date();
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }
  function loadStored() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  function saveStored(data) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch (e) { /* no-op */ }
  }

  var stored = loadStored();
  var sameDay = !!(stored && stored.date === todayStr());

  /* ---------------- live-count cross-device sync ---------------- */
  // Today's live counts sync via their own app_state row
  // ("teleconsult-live"), separate from the "teleconsult" history row
  // (whose {shifts} shape the monthly FHG claim skill reads — untouched).
  // Whole-state last-write-wins by updatedAt, with guards: a stale-date
  // remote never replaces today, and an all-zero remote never zeroes
  // non-zero local counts (the 22 Dec 2026 incident: a fresh device
  // showed 0 and End Shift logged zeros). Pushes are gated until the
  // first pull settles, so a fresh device can't clobber the real counts
  // (e.g. via the fresh-day calendar auto-check) before adopting them.
  var LIVE_APP = "teleconsult-live";
  var liveUpdatedAt = sameDay && typeof stored.updatedAt === "number" ? stored.updatedAt : 0;
  var liveSyncReady = false;
  var livePushQueued = false;

  function liveState() {
    return {
      date: todayStr(),
      sheetDate: dateInput.value,
      updatedAt: liveUpdatedAt,
      wc: { rostered: wc.rostered, target: wc.target, meds: wc.meds, nomeds: wc.nomeds },
      fhg: { rostered: fhg.rostered, hours: fhg.hours, patients: fhg.patients },
      psh: { rostered: psh.rostered, patients: psh.patients },
      paceStartedAt: typeof paceStartedAt === "number" ? paceStartedAt : 0
    };
  }
  function liveCaseTotal(st) {
    if (!st) return 0;
    return ((st.wc && st.wc.meds) || 0) + ((st.wc && st.wc.nomeds) || 0) +
      ((st.fhg && st.fhg.patients) || 0) + ((st.psh && st.psh.patients) || 0);
  }
  function pushLive() {
    if (!window.SupaSync || !SupaSync.configured) return;
    if (!liveSyncReady) { livePushQueued = true; return; }
    SupaSync.pushState(LIVE_APP, liveState());
  }
  // Pure decision, kept separate so it can be unit-tested:
  // "adopt" remote, "push" local, or "none".
  function liveSyncDecision(local, remote, today) {
    var remoteToday = !!(remote && remote.date === today);
    var localToday = !!(local && local.date === today);
    if (remoteToday && (!localToday || (remote.updatedAt || 0) > (local.updatedAt || 0))) {
      if (liveCaseTotal(remote) === 0 && liveCaseTotal(local) > 0) return "push";
      return "adopt";
    }
    if (localToday && (!remoteToday || (local.updatedAt || 0) > (remote.updatedAt || 0))) return "push";
    return "none";
  }
  if (typeof window !== "undefined") window.__liveSyncDecision = liveSyncDecision;

  function persist() {
    liveUpdatedAt = Date.now();
    saveStored(liveState());
    pushLive();
  }

  var tallyTokens = [];
  function dropTally(company) {
    for (var i = tallyTokens.length - 1; i >= 0; i--) {
      if (tallyTokens[i].company === company) {
        tallyTokens.splice(i, 1);
        return;
      }
    }
  }

  function fmtMoney(n) {
    var sign = n < 0 ? "-" : "";
    return sign + "$" + Math.round(Math.abs(n)).toLocaleString("en-US");
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function fmtClock(sec) {
    var m = Math.floor(sec / 60), s = sec % 60;
    return (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s;
  }

  /* ---------------- shared date / copy-to-sheet ---------------- */
  var WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  var dateInput = document.getElementById("sheetDate");
  var weekdayEl = document.getElementById("sheetWeekday");

  (function initDate() {
    if (sameDay && stored.sheetDate) {
      dateInput.value = stored.sheetDate;
      updateWeekdayFromInput();
      return;
    }
    var now = new Date();
    dateInput.value = now.getDate() + "/" + (now.getMonth() + 1) + "/" + now.getFullYear();
    weekdayEl.textContent = WEEKDAYS[now.getDay()];
  })();

  // Parses the "Logging for" field (d/m/yyyy) into numeric components for
  // the End Shift payload — a single source of truth shared with the
  // weekday display, so both agree on what date was actually typed.
  function parsedDateComponents() {
    var parts = dateInput.value.split("/");
    if (parts.length !== 3) return null;
    var day = Number(parts[0]), month = Number(parts[1]), year = Number(parts[2]);
    var d = new Date(year, month - 1, day);
    if (isNaN(d.getTime())) return null;
    return { year: year, month: month, day: day };
  }

  function updateWeekdayFromInput() {
    var parts = parsedDateComponents();
    if (parts) {
      var d = new Date(parts.year, parts.month - 1, parts.day);
      weekdayEl.textContent = WEEKDAYS[d.getDay()];
      return;
    }
    weekdayEl.textContent = "?";
  }
  dateInput.addEventListener("input", function () {
    updateWeekdayFromInput();
    wcRenderStats();
    fhgRenderStats();
    pshRenderStats();
    persist();
    renderMonth();
  });

  // Colors, alignment and the comment-column border read directly off the real
  // Accounts sheet (Aug 2026 tab): Whitecoat rows fill E:I with #f4cccc, Fullerton
  // rows with #9900ff; A-D and J stay white. A/B center, C/D/E/F left, G/H/I right,
  // J left with a black box border (the only column with an explicit border).
  var WHITE = "#ffffff";
  var WC_BG = "#f4cccc";
  var FHG_BG = "#9900ff";
  var PSH_BG = "#cfe2f3";
  var COLS = [
    { align: "center" }, { align: "center" }, { align: "left" }, { align: "left" },
    { align: "left" }, { align: "left" }, { align: "right" }, { align: "right" },
    { align: "right" }, { align: "left", border: true }
  ];

  // cells: [Date, Day, Start, End, Company, Venue, Pay/h, Hours, Pay, Comment] -> sheet cols A-J
  function buildRowCells(company, venue, hours, pay, comment, jobBg) {
    var text = [dateInput.value, weekdayEl.textContent, "", "", company, venue, "", String(hours), String(pay), comment];
    var bg = [WHITE, WHITE, WHITE, WHITE, jobBg, jobBg, jobBg, jobBg, jobBg, WHITE];
    return text.map(function (t, i) {
      return { text: t, bg: bg[i], align: COLS[i].align, border: !!COLS[i].border };
    });
  }
  function cellsToTabText(cells) { return cells.map(function (c) { return c.text; }).join("\t"); }

  // Same 10-cell array "Copy for sheet" builds, reduced to what the
  // End Shift Edge Function needs: it only writes what it's given, so
  // Date/Day are sent once at the payload's top level (see endShiftBtn
  // below) rather than repeated per row.
  function cellsToEndShiftRow(cells) {
    return {
      company: cells[4].text,
      venue: cells[5].text,
      hours: Number(cells[7].text),
      pay: Number(cells[8].text),
      comment: cells[9].text,
      bg: cells[4].bg
    };
  }

  function escapeHtml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function rowsToHtmlTable(rowsOfCells) {
    var html = '<table style="border-collapse:collapse;font-family:Calibri,Arial,sans-serif;font-size:12pt;color:#000000;">';
    rowsOfCells.forEach(function (cells) {
      html += "<tr>";
      cells.forEach(function (c) {
        var style = "background-color:" + c.bg + ";text-align:" + c.align + ";padding:1px 4px;";
        style += c.border ? "border:1px solid #000000;" : "border:none;";
        html += '<td style="' + style + '">' + escapeHtml(c.text) + "</td>";
      });
      html += "</tr>";
    });
    html += "</table>";
    return html;
  }

  function copyRows(rowsOfCells, btn, labelEl, defaultLabel) {
    var plainText = rowsOfCells.map(cellsToTabText).join("\n");
    var html = rowsToHtmlTable(rowsOfCells);

    function showCopied() {
      btn.classList.add("copied");
      if (labelEl) labelEl.textContent = "Copied ✓";
      setTimeout(function () {
        btn.classList.remove("copied");
        if (labelEl) labelEl.textContent = defaultLabel;
      }, 1500);
    }

    if (navigator.clipboard && window.ClipboardItem) {
      try {
        var item = new ClipboardItem({
          "text/plain": new Blob([plainText], { type: "text/plain" }),
          "text/html": new Blob([html], { type: "text/html" })
        });
        navigator.clipboard.write([item]).then(showCopied, function () { fallbackRichCopy(html); showCopied(); });
        return;
      } catch (e) { /* fall through to fallback below */ }
    }
    fallbackRichCopy(html);
    showCopied();
  }

  // Selects a hidden styled node and uses execCommand('copy') so the background
  // colors/alignment/border still travel with the copy even where the async
  // Clipboard API is unavailable or blocked.
  function fallbackRichCopy(html) {
    var container = document.createElement("div");
    container.setAttribute("contenteditable", "true");
    container.style.position = "fixed";
    container.style.opacity = "0";
    container.style.pointerEvents = "none";
    container.style.top = "0";
    container.style.left = "0";
    container.innerHTML = html;
    document.body.appendChild(container);
    var range = document.createRange();
    range.selectNodeContents(container);
    var sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    try { document.execCommand("copy"); } catch (e) { /* no-op */ }
    sel.removeAllRanges();
    document.body.removeChild(container);
  }

  /* ---------------- WC TM ---------------- */
  var wc = {
    rostered: sameDay && stored.wc && typeof stored.wc.rostered === "boolean" ? stored.wc.rostered : true,
    target: stored && stored.wc && typeof stored.wc.target === "number" ? stored.wc.target : 650,
    meds: sameDay && stored.wc ? (stored.wc.meds || 0) : 0,
    nomeds: sameDay && stored.wc ? (stored.wc.nomeds || 0) : 0,
    history: []
  };
  var wcEls = {
    rosteredInput: document.getElementById("wcRostered"),
    rosteredLabel: document.getElementById("wcRosteredLabel"),
    sub: document.getElementById("wcSub"),
    rosteredOnlyEls: document.querySelectorAll("#wcCard .rostered-only"),
    target: document.getElementById("wcTarget"),
    medsBtn: document.getElementById("wcMedsBtn"),
    nomedsBtn: document.getElementById("wcNomedsBtn"),
    medsCount: document.getElementById("wcMedsCount"),
    nomedsCount: document.getElementById("wcNomedsCount"),
    patients: document.getElementById("wcPatients"),
    avg: document.getElementById("wcAvg"),
    total: document.getElementById("wcTotal"),
    bar: document.getElementById("wcBar"),
    pct: document.getElementById("wcProgressPct"),
    undo: document.getElementById("wcUndo"),
    reset: document.getElementById("wcReset"),
    copyBtn: document.getElementById("wcCopyBtn"),
    copyBtnText: document.getElementById("wcCopyBtnText"),
    copyPreview: document.getElementById("wcCopyPreview")
  };
  wcEls.target.value = wc.target;
  wcEls.rosteredInput.checked = wc.rostered;
  wcEls.rosteredOnlyEls.forEach(function (el) { el.style.display = wc.rostered ? "" : "none"; });
  wcEls.rosteredLabel.textContent = wc.rostered ? "Rostered" : "Not rostered";
  wcEls.sub.textContent = wc.rostered ? "Rostered — target $" + wc.target : "Not rostered — ad-hoc, no target";

  // Pay rate is the same $13/meds + $10/no-meds whether or not WC TM is
  // formally rostered -- the owner sometimes gets ad-hoc permission to log
  // on and see patients on an otherwise not-rostered day, at the same
  // per-patient rate, just without a target to tally against.
  function wcRowCells() {
    var total = wc.meds * 13 + wc.nomeds * 10;
    return buildRowCells("Whitecoat", "TM", 0, Math.round(total), wc.nomeds + "/" + wc.meds, WC_BG);
  }

  // The Accounts sheet's real rows carry a "Fullerton" reservation row just
  // above the day's Whitecoat row, valued at minus that day's WC TM shift rate
  // (-$650 for a normal 5hr shift, -$250 for a 4hr Inspire-day shift, etc — in
  // practice just -target, since the target IS that day's expected WC TM value)
  // -- only when WC TM is actually rostered with a real shift target. An
  // ad-hoc not-rostered session that still sees patients has no such
  // reservation, since there was never a formal target to reserve against.
  function wcReservationRowCells() {
    return buildRowCells("Fullerton", "TM", 0, -wc.target, "", FHG_BG);
  }
  function wcRowsForCopy() {
    return wc.rostered ? [wcReservationRowCells(), wcRowCells()] : [wcRowCells()];
  }

  function wcRenderStats() {
    markShiftDirty();
    var total = wc.meds * 13 + wc.nomeds * 10;
    var patients = wc.meds + wc.nomeds;
    wcEls.medsCount.textContent = wc.meds;
    wcEls.nomedsCount.textContent = wc.nomeds;
    wcEls.patients.textContent = patients;
    wcEls.avg.textContent = patients ? "$" + (total / patients).toFixed(2) : "—";
    wcEls.total.textContent = fmtMoney(total);
    var pct = wc.target > 0 ? clamp(total / wc.target, 0, 1) : 0;
    wcEls.bar.style.width = (pct * 100) + "%";
    wcEls.bar.classList.toggle("met", total >= wc.target && wc.target > 0);
    wcEls.pct.textContent = Math.round(pct * 100) + "%" + (total >= wc.target && wc.target > 0 ? " — hit!" : "");
    wcEls.copyPreview.textContent = wcRowsForCopy().map(cellsToTabText).join("\n");

    wcEls.sub.textContent = wc.rostered ? "Rostered — target $" + wc.target : "Not rostered — ad-hoc, no target";

    floatEls.wcTotal.textContent = fmtMoney(total);
    floatEls.wcSub.textContent = wc.rostered
      ? patients + " patients · " + Math.round(pct * 100) + "% of target"
      : patients + " patients (ad-hoc)";
    floatEls.wcMeds.textContent = "Meds (" + wc.meds + ") +$13";
    floatEls.wcNomeds.textContent = "No meds (" + wc.nomeds + ") +$10";
    updateCombined();
  }

  function wcSetActive(active) {
    wc.rostered = active;
    wcEls.rosteredOnlyEls.forEach(function (el) { el.style.display = active ? "" : "none"; });
    wcEls.rosteredLabel.textContent = active ? "Rostered" : "Not rostered";
    wcRenderStats();
    persist();
  }

  wcEls.rosteredInput.addEventListener("change", function (e) { wcSetActive(e.target.checked); });
  wcEls.target.addEventListener("input", function (e) {
    wc.target = Math.max(0, Number(e.target.value) || 0);
    wcRenderStats();
    persist();
  });
  function wcAddMeds() {
    var before = caseTotal();
    wc.meds++;
    wc.history.push("meds");
    syncPaceAnchor(before);
    wcRenderStats();
    persist();
  }
  function wcAddNomeds() {
    var before = caseTotal();
    wc.nomeds++;
    wc.history.push("nomeds");
    syncPaceAnchor(before);
    wcRenderStats();
    persist();
  }
  wcEls.medsBtn.addEventListener("click", wcAddMeds);
  wcEls.nomedsBtn.addEventListener("click", wcAddNomeds);
  wcEls.undo.addEventListener("click", function () {
    var before = caseTotal();
    var last = wc.history.pop();
    if (last === "meds") wc.meds = Math.max(0, wc.meds - 1);
    if (last === "nomeds") wc.nomeds = Math.max(0, wc.nomeds - 1);
    if (last === "meds") dropTally("wc");
    syncPaceAnchor(before);
    wcRenderStats();
    persist();
  });
  armReset(wcEls.reset, function () {
    var before = caseTotal();
    wc.meds = 0;
    wc.nomeds = 0;
    wc.history = [];
    syncPaceAnchor(before);
    wcRenderStats();
    persist();
  });
  wcEls.copyBtn.addEventListener("click", function () {
    copyRows(wcRowsForCopy(), wcEls.copyBtn, wcEls.copyBtnText, "Copy rows for sheet");
  });

  /* ---------------- FHG TM ---------------- */
  var fhg = {
    rostered: sameDay && stored.fhg && typeof stored.fhg.rostered === "boolean" ? stored.fhg.rostered : true,
    hours: stored && stored.fhg && typeof stored.fhg.hours === "number" ? stored.fhg.hours : 5,
    patients: sameDay && stored.fhg ? (stored.fhg.patients || 0) : 0,
    history: [],
    timerRunning: false, elapsedSec: 0, timerHandle: null
  };
  var fhgEls = {
    rosteredInput: document.getElementById("fhgRostered"),
    rosteredLabel: document.getElementById("fhgRosteredLabel"),
    sub: document.getElementById("fhgSub"),
    card: document.getElementById("fhgCard"),
    hours: document.getElementById("fhgHours"),
    derived: document.getElementById("fhgDerived"),
    rosteredOnlyEls: document.querySelectorAll("#fhgCard .rostered-only"),
    patientBtn: document.getElementById("fhgPatientBtn"),
    patientCount: document.getElementById("fhgPatientCount"),
    rateHint: document.getElementById("fhgRateHint"),
    patients: document.getElementById("fhgPatients"),
    baseStat: document.getElementById("fhgBaseStat"),
    base: document.getElementById("fhgBase"),
    total: document.getElementById("fhgTotal"),
    bar: document.getElementById("fhgBar"),
    pct: document.getElementById("fhgProgressPct"),
    progressLabel: document.getElementById("fhgProgressLabel"),
    bonusNote: document.getElementById("fhgBonusNote"),
    pacePill: document.getElementById("fhgPacePill"),
    elapsed: document.getElementById("fhgElapsed"),
    timerBtn: document.getElementById("fhgTimerBtn"),
    undo: document.getElementById("fhgUndo"),
    reset: document.getElementById("fhgReset"),
    copyBtn: document.getElementById("fhgCopyBtn"),
    copyBtnText: document.getElementById("fhgCopyBtnText"),
    copyPreview: document.getElementById("fhgCopyPreview")
  };
  fhgEls.hours.value = fhg.hours;
  fhgEls.rosteredInput.checked = fhg.rostered;
  fhgEls.rosteredOnlyEls.forEach(function (el) { el.style.display = fhg.rostered ? "" : "none"; });
  fhgEls.rosteredLabel.textContent = fhg.rostered ? "Rostered" : "Ad-hoc";
  fhgEls.sub.textContent = fhg.rostered ? "Rostered — hourly + bonus" : "Not rostered — $10/patient, no base";

  function fhgRowCells() {
    if (fhg.rostered) {
      var threshold = fhg.hours * 5;
      var bonusPatients = Math.max(0, fhg.patients - threshold);
      return buildRowCells("Fullerton", "TM", 0, bonusPatients * 10, bonusPatients + " over", FHG_BG);
    }
    return buildRowCells("Fullerton", "TM", 0, fhg.patients * 10, fhg.patients + " adhoc", FHG_BG);
  }

  function fhgRenderStats() {
    markShiftDirty();
    var threshold = fhg.hours * 5;
    var base = fhg.hours * 70;
    var bonusPatients = Math.max(0, fhg.patients - threshold);
    var bonus = bonusPatients * 10;
    var total = fhg.rostered ? (base + bonus) : (fhg.patients * 10);

    fhgEls.patientCount.textContent = fhg.patients;
    fhgEls.patients.textContent = fhg.patients;
    fhgEls.total.textContent = fmtMoney(total);

    if (fhg.rostered) {
      fhgEls.baseStat.style.display = "";
      fhgEls.base.textContent = fmtMoney(base);
      fhgEls.derived.innerHTML = "Base pay <b>" + fhg.hours + " × $70 = " + fmtMoney(base) + "</b>. Bonus of <b>$10/patient</b> starts after <b>" + threshold + "</b> patients.";
      fhgEls.rateHint.textContent = "counts toward hourly shift";
      fhgEls.progressLabel.textContent = "Toward " + threshold + " patients";
      var pct = threshold > 0 ? clamp(fhg.patients / threshold, 0, 1) : 0;
      fhgEls.bar.style.width = (pct * 100) + "%";
      fhgEls.bar.classList.toggle("met", fhg.patients >= threshold);
      fhgEls.pct.textContent = Math.round(pct * 100) + "%";
      if (bonusPatients > 0) {
        fhgEls.bonusNote.textContent = "+" + bonusPatients + " beyond threshold → +" + fmtMoney(bonus) + " bonus";
        fhgEls.bonusNote.classList.add("show");
      } else {
        fhgEls.bonusNote.classList.remove("show");
      }
    } else {
      fhgEls.baseStat.style.display = "none";
      fhgEls.rateHint.textContent = "$10 flat, ad-hoc";
      fhgEls.progressLabel.textContent = "Patients seen";
      fhgEls.bar.style.width = clamp(fhg.patients / 10, 0, 1) * 100 + "%";
      fhgEls.bar.classList.remove("met");
      fhgEls.pct.textContent = fhg.patients + " seen";
      fhgEls.bonusNote.classList.remove("show");
    }
    fhgEls.copyPreview.textContent = cellsToTabText(fhgRowCells());

    floatEls.fhgTotal.textContent = fmtMoney(total);
    floatEls.fhgSub.textContent = fhg.rostered
      ? fhg.patients + " / " + threshold + " patients"
      : fhg.patients + " patients (ad-hoc)";
    floatEls.fhgBtn.textContent = "Patient seen (" + fhg.patients + ")";
    updatePace();
    updateCombined();
  }

  function fhgSetActive(rostered) {
    fhg.rostered = rostered;
    fhgEls.rosteredLabel.textContent = rostered ? "Rostered" : "Ad-hoc";
    fhgEls.sub.textContent = rostered ? "Rostered — hourly + bonus" : "Not rostered — $10/patient, no base";
    fhgEls.rosteredOnlyEls.forEach(function (el) { el.style.display = rostered ? "" : "none"; });
    if (!rostered) stopTimer();
    fhgRenderStats();
    persist();
  }

  function updatePace() {
    if (!fhg.rostered) { fhgEls.pacePill.textContent = "—"; fhgEls.pacePill.className = "pill idle"; return; }
    if (!fhg.timerRunning && fhg.elapsedSec === 0) {
      fhgEls.pacePill.textContent = "Timer idle";
      fhgEls.pacePill.className = "pill idle";
      return;
    }
    var elapsedHours = fhg.elapsedSec / 3600;
    var expected = Math.floor(elapsedHours * 5);
    if (fhg.patients >= expected) {
      fhgEls.pacePill.textContent = fhg.patients > expected ? "Ahead of pace" : "On pace";
      fhgEls.pacePill.className = "pill good";
    } else {
      fhgEls.pacePill.textContent = "Behind pace";
      fhgEls.pacePill.className = "pill warn";
    }
  }

  function stopTimer() {
    fhg.timerRunning = false;
    if (fhg.timerHandle) { clearInterval(fhg.timerHandle); fhg.timerHandle = null; }
    fhgEls.timerBtn.textContent = "Start shift timer";
  }

  fhgEls.timerBtn.addEventListener("click", function () {
    if (fhg.timerRunning) {
      stopTimer();
      updatePace();
    } else {
      fhg.timerRunning = true;
      fhgEls.timerBtn.textContent = "Pause timer";
      fhg.timerHandle = setInterval(function () {
        fhg.elapsedSec++;
        fhgEls.elapsed.textContent = fmtClock(fhg.elapsedSec);
        updatePace();
      }, 1000);
    }
  });

  fhgEls.rosteredInput.addEventListener("change", function (e) { fhgSetActive(e.target.checked); });
  fhgEls.hours.addEventListener("input", function (e) {
    fhg.hours = Math.max(1, Number(e.target.value) || 0);
    fhgRenderStats();
    persist();
  });
  function fhgAddPatient() {
    var before = caseTotal();
    fhg.patients++;
    fhg.history.push(1);
    syncPaceAnchor(before);
    fhgRenderStats();
    persist();
  }
  fhgEls.patientBtn.addEventListener("click", fhgAddPatient);
  fhgEls.undo.addEventListener("click", function () {
    var before = caseTotal();
    if (fhg.history.length) { fhg.history.pop(); fhg.patients = Math.max(0, fhg.patients - 1); dropTally("fhg"); }
    syncPaceAnchor(before);
    fhgRenderStats();
    persist();
  });
  armReset(fhgEls.reset, function () {
    var before = caseTotal();
    fhg.patients = 0; fhg.history = []; fhg.elapsedSec = 0;
    stopTimer();
    fhgEls.elapsed.textContent = "00:00";
    syncPaceAnchor(before);
    fhgRenderStats();
    persist();
  });
  fhgEls.copyBtn.addEventListener("click", function () {
    copyRows([fhgRowCells()], fhgEls.copyBtn, fhgEls.copyBtnText, "Copy row for sheet");
  });

  /* ---------------- PSH TM ---------------- */
  // Parkway Shenton TM: fixed Mon & Fri 12:00-14:00 shift, from Mon 4 Jan
  // 2027 through the first half of 2027. When rostered: base pay is a flat
  // 2 x $50 = $100 plus $10/patient from the first patient -- no bonus
  // threshold like Fullerton's, no meds/no-meds split like Whitecoat's,
  // no shift timer (the shift length never varies). When not rostered:
  // flat $10/patient, no base -- the same ad-hoc rule as Fullerton.
  var PSH_HOURS = 2;
  var PSH_RATE = 50;
  var PSH_BASE = PSH_HOURS * PSH_RATE; // $100
  var PSH_PER_PATIENT = 10;

  // Parkway roster is purely date-derived (Mon & Fri, 4 Jan–30 Jun 2027), so
  // a fresh day's default comes from the date itself. The old default of
  // `true` left the toggle on for every new day until the calendar check ran
  // — and that check only runs when signed in, so an unsigned-in load stayed
  // wrongly rostered (e.g. Wed 25 Nov 2026 showed ROSTERED with a $100 base).
  var pshDefaultRostered = (function () {
    var p = parsedDateComponents();
    return p ? pshRosteredFor(p) : false;
  })();

  var psh = {
    rostered: sameDay && stored.psh && typeof stored.psh.rostered === "boolean" ? stored.psh.rostered : pshDefaultRostered,
    patients: sameDay && stored.psh ? (stored.psh.patients || 0) : 0,
    history: []
  };
  var pshEls = {
    rosteredInput: document.getElementById("pshRostered"),
    rosteredLabel: document.getElementById("pshRosteredLabel"),
    sub: document.getElementById("pshSub"),
    card: document.getElementById("pshCard"),
    derived: document.getElementById("pshDerived"),
    rosteredOnlyEls: document.querySelectorAll("#pshCard .rostered-only"),
    patientBtn: document.getElementById("pshPatientBtn"),
    patientCount: document.getElementById("pshPatientCount"),
    rateHint: document.getElementById("pshRateHint"),
    patients: document.getElementById("pshPatients"),
    baseStat: document.getElementById("pshBaseStat"),
    base: document.getElementById("pshBase"),
    total: document.getElementById("pshTotal"),
    undo: document.getElementById("pshUndo"),
    reset: document.getElementById("pshReset"),
    copyBtn: document.getElementById("pshCopyBtn"),
    copyBtnText: document.getElementById("pshCopyBtnText"),
    copyPreview: document.getElementById("pshCopyPreview")
  };
  pshEls.rosteredInput.checked = psh.rostered;
  pshEls.rosteredOnlyEls.forEach(function (el) { el.style.display = psh.rostered ? "" : "none"; });
  pshEls.rosteredLabel.textContent = psh.rostered ? "Rostered" : "Ad-hoc";
  pshEls.sub.textContent = psh.rostered ? "Rostered — $50/hr + $10/patient" : "Not rostered — $10/patient, no base";

  function pshPay() {
    return psh.rostered ? (PSH_BASE + psh.patients * PSH_PER_PATIENT) : (psh.patients * PSH_PER_PATIENT);
  }

  function pshRowCells() {
    if (psh.rostered) {
      return buildRowCells("Parkway Shenton", "TM", 0, pshPay(), psh.patients + " pts", PSH_BG);
    }
    return buildRowCells("Parkway Shenton", "TM", 0, psh.patients * PSH_PER_PATIENT, psh.patients + " adhoc", PSH_BG);
  }

  function pshRenderStats() {
    markShiftDirty();
    var total = pshPay();
    pshEls.patientCount.textContent = psh.patients;
    pshEls.patients.textContent = psh.patients;
    pshEls.total.textContent = fmtMoney(total);
    if (psh.rostered) {
      pshEls.baseStat.style.display = "";
      pshEls.base.textContent = fmtMoney(PSH_BASE);
      pshEls.rateHint.textContent = "+$10 each";
    } else {
      pshEls.baseStat.style.display = "none";
      pshEls.rateHint.textContent = "$10 flat, ad-hoc";
    }
    pshEls.copyPreview.textContent = cellsToTabText(pshRowCells());

    floatEls.pshTotal.textContent = fmtMoney(total);
    floatEls.pshSub.textContent = psh.rostered
      ? psh.patients + " patients · base $100"
      : psh.patients + " patients (ad-hoc)";
    floatEls.pshBtn.textContent = "Patient seen (" + psh.patients + ")";
    updateCombined();
  }

  function pshSetActive(rostered) {
    psh.rostered = rostered;
    pshEls.rosteredLabel.textContent = rostered ? "Rostered" : "Ad-hoc";
    pshEls.sub.textContent = rostered ? "Rostered — $50/hr + $10/patient" : "Not rostered — $10/patient, no base";
    pshEls.rosteredOnlyEls.forEach(function (el) { el.style.display = rostered ? "" : "none"; });
    pshRenderStats();
    persist();
  }

  pshEls.rosteredInput.addEventListener("change", function (e) { pshSetActive(e.target.checked); });
  function pshAddPatient() {
    var before = caseTotal();
    psh.patients++;
    psh.history.push(1);
    syncPaceAnchor(before);
    pshRenderStats();
    persist();
  }
  pshEls.patientBtn.addEventListener("click", pshAddPatient);
  pshEls.undo.addEventListener("click", function () {
    var before = caseTotal();
    if (psh.history.length) { psh.history.pop(); psh.patients = Math.max(0, psh.patients - 1); }
    syncPaceAnchor(before);
    pshRenderStats();
    persist();
  });
  armReset(pshEls.reset, function () {
    var before = caseTotal();
    psh.patients = 0;
    psh.history = [];
    syncPaceAnchor(before);
    pshRenderStats();
    persist();
  });
  pshEls.copyBtn.addEventListener("click", function () {
    copyRows([pshRowCells()], pshEls.copyBtn, pshEls.copyBtnText, "Copy row for sheet");
  });

  /* ---------------- shared ---------------- */
  function armReset(btn, doReset) {
    var armed = false;
    var timeout = null;
    var original = btn.textContent;
    btn.addEventListener("click", function () {
      if (!armed) {
        armed = true;
        btn.textContent = "Tap again to confirm";
        btn.classList.add("danger-arm");
        timeout = setTimeout(function () {
          armed = false;
          btn.textContent = original;
          btn.classList.remove("danger-arm");
        }, 3000);
      } else {
        clearTimeout(timeout);
        armed = false;
        btn.textContent = original;
        btn.classList.remove("danger-arm");
        doReset();
      }
    });
  }

  function updateCombined() {
    var wcTotal = wc.meds * 13 + wc.nomeds * 10;
    var threshold = fhg.hours * 5;
    var fhgTotal = fhg.rostered
      ? (fhg.hours * 70 + Math.max(0, fhg.patients - threshold) * 10)
      : fhg.patients * 10;
    var pshTotal = pshPay();
    var total = wcTotal + fhgTotal + pshTotal;
    document.getElementById("combinedTotal").textContent = fmtMoney(total);
    floatEls.combinedTotal.textContent = fmtMoney(total);
    renderShiftPace();
  }

  var copyBothBtn = document.getElementById("copyBothBtn");
  var copyBothLabel = copyBothBtn.textContent;
  copyBothBtn.addEventListener("click", function () {
    var rows = wcRowsForCopy().concat([fhgRowCells(), pshRowCells()]);
    copyRows(rows, copyBothBtn, copyBothBtn, copyBothLabel);
  });

  /* ---------------- check calendar: auto-detect rostering ---------------- */
  var checkCalendarBtn = document.getElementById("checkCalendarBtn");
  var calendarMsg = document.getElementById("calendarMsg");
  var calendarCheckLabel = checkCalendarBtn.textContent;

  // Applies a teleconsult-check-roster result to both cards, reusing the
  // same setters a manual toggle tap already goes through (so UI state,
  // rendering, and persistence all stay in the one place).
  // Parkway Shenton is a fixed Mon & Fri 12:00-14:00 shift from Mon 4 Jan
  // 2027 through the first half of 2027 -- no calendar lookup needed (and
  // the check-roster Edge Function doesn't know about it); the logging
  // date's own weekday decides, so the roster toggle follows the date,
  // not the calendar.
  // ON HOLD since 8 Dec 2026: Parkway paused the HBF telemed sessions
  // before they ever started, so no day auto-rosters -- the card stays
  // for ad-hoc use only. When Parkway resumes, restore the date rule:
  //   return dateKey(p) >= "2027-01-04" && dateKey(p) <= "2027-06-30"
  //     && (d.getDay() === 1 || d.getDay() === 5);
  function pshRosteredFor(p) {
    return false;
  }

  function applyRosterResult(data) {
    if (typeof data.wcTarget === "number") {
      wc.target = data.wcTarget;
      wcEls.target.value = data.wcTarget;
    }
    wcEls.rosteredInput.checked = !!data.wcRostered;
    wcSetActive(!!data.wcRostered);

    fhgEls.rosteredInput.checked = !!data.fhgRostered;
    fhgSetActive(!!data.fhgRostered);
  }

  function checkCalendar(auto) {
    var dateParts = parsedDateComponents();
    if (!dateParts) {
      if (!auto) {
        calendarMsg.textContent = "Fix the date field before checking the calendar.";
        calendarMsg.className = "calendar-msg error";
      }
      return;
    }
    if (!window.SupaSync || !SupaSync.configured) {
      if (!auto) {
        calendarMsg.textContent = "Not signed in — sign in above to check your calendar.";
        calendarMsg.className = "calendar-msg error";
      }
      return;
    }

    checkCalendarBtn.disabled = true;
    checkCalendarBtn.textContent = "Checking…";
    calendarMsg.textContent = "";
    calendarMsg.className = "calendar-msg";

    SupaSync.invokeFunction("teleconsult-check-roster", {
      year: dateParts.year,
      month: dateParts.month,
      day: dateParts.day
    }).then(function (result) {
      checkCalendarBtn.disabled = false;
      checkCalendarBtn.textContent = calendarCheckLabel;
      if (!result.ok) {
        calendarMsg.textContent = result.error || "Something went wrong checking the calendar.";
        calendarMsg.className = "calendar-msg error";
        return;
      }
      applyRosterResult(result.data);
      var pshOn = pshRosteredFor(dateParts);
      pshEls.rosteredInput.checked = pshOn;
      pshSetActive(pshOn);
      var wcPart = result.data.wcRostered
        ? "Whitecoat rostered (" + (result.data.isInspireDay ? "Inspire, $250" : "$650") + ")"
        : "Whitecoat not rostered";
      var fhgPart = result.data.fhgRostered ? "Fullerton rostered" : "Fullerton not rostered";
      var pshPart = pshOn ? "Parkway rostered" : "Parkway not rostered";
      calendarMsg.textContent = wcPart + " · " + fhgPart + " · " + pshPart;
      calendarMsg.className = "calendar-msg success";
    });
  }

  checkCalendarBtn.addEventListener("click", function () { checkCalendar(false); });

  /* ---------------- end shift: write straight into the Accounts sheet ---------------- */
  var endShiftBtn = document.getElementById("endShiftBtn");
  var endShiftMsg = document.getElementById("endShiftMsg");
  var endShiftLabel = endShiftBtn.textContent;
  var shiftEnded = false;

  // Any action that changes what would be written invalidates a prior
  // "Shift added" state, so a second real change can be logged again —
  // this is what stops an accidental second click from double-logging
  // the same numbers, without permanently locking the button.
  function markShiftDirty() {
    if (!shiftEnded) return;
    shiftEnded = false;
    endShiftBtn.disabled = false;
    endShiftBtn.classList.remove("done");
    endShiftBtn.textContent = endShiftLabel;
    endShiftMsg.textContent = "";
    endShiftMsg.className = "end-shift-msg";
  }

  endShiftBtn.addEventListener("click", function () {
    if (shiftEnded) return;
    var dateParts = parsedDateComponents();
    if (!dateParts) {
      endShiftMsg.textContent = "Fix the date field before ending shift.";
      endShiftMsg.className = "end-shift-msg error";
      return;
    }
    if (!window.SupaSync || !SupaSync.configured) {
      endShiftMsg.textContent = "Not signed in — sign in above to write to the sheet.";
      endShiftMsg.className = "end-shift-msg error";
      return;
    }

    var rows = wcRowsForCopy().concat([fhgRowCells(), pshRowCells()]).map(cellsToEndShiftRow);

    endShiftBtn.disabled = true;
    endShiftBtn.textContent = "Adding to sheet…";
    endShiftMsg.textContent = "";
    endShiftMsg.className = "end-shift-msg";

    SupaSync.invokeFunction("teleconsult-end-shift", {
      year: dateParts.year,
      month: dateParts.month,
      day: dateParts.day,
      weekday: weekdayEl.textContent,
      rows: rows
    }).then(function (result) {
      if (!result.ok) {
        endShiftBtn.disabled = false;
        endShiftBtn.textContent = endShiftLabel;
        endShiftMsg.textContent = result.error || "Something went wrong writing to the sheet.";
        endShiftMsg.className = "end-shift-msg error";
        return;
      }
      // Also records this day's counts into app_state "teleconsult" (see
      // recordShift) -- which also feeds the telemed-locum-claims skill's
      // monthly Supabase query.
      recordShift(dateParts);
      shiftEnded = true;
      endShiftBtn.classList.add("done");
      endShiftBtn.textContent = "Shift added ✓";
      endShiftMsg.textContent = result.data && result.data.warning
        ? result.data.warning
        : "Added " + rows.length + " row(s) to \"" + (result.data && result.data.tab) + "\".";
      endShiftMsg.className = result.data && result.data.warning ? "end-shift-msg error" : "end-shift-msg success";

      var sheetUrl = result.data && result.data.sheetUrl;
      if (sheetUrl) {
        // Opened straight from the click handler's own promise chain (no
        // other navigation in between), which Chrome still treats as
        // user-gesture-triggered -- but popup blockers vary, so a fallback
        // link goes in endShiftMsg too in case this gets blocked.
        window.open(sheetUrl, "_blank", "noopener");
        var openLink = document.createElement("a");
        openLink.href = sheetUrl;
        openLink.target = "_blank";
        openLink.rel = "noopener";
        openLink.className = "end-shift-sheet-link";
        openLink.textContent = "Open sheet ⧉";
        endShiftMsg.appendChild(document.createTextNode(" "));
        endShiftMsg.appendChild(openLink);
      }

    });
  });

  /* ---------------- shift history + month-to-date ---------------- */
  // Every successful "End shift" also records that day's raw counts into
  // app_state app "teleconsult" as { shifts: { "YYYY-MM-DD": record } }, so
  // the month view (and the monthly locum-claim skill) can total a whole
  // month without anyone re-counting from the calendar. Keyed by date, so
  // re-ending the same day replaces that day's record rather than adding a
  // second one. Merged per-record by loggedAt (like diary-app's per-entry
  // merge) instead of whole-state last-write-wins, so two devices can't
  // clobber each other's days; removals are kept as { deleted: true }
  // tombstones so a merge can't resurrect them.
  var HISTORY_KEY = "teleconsult-tracker-history-v1";
  var HISTORY_APP = "teleconsult";
  var MONTHS = ["January", "February", "March", "April", "May", "June", "July",
    "August", "September", "October", "November", "December"];

  var shiftHistory = (function () {
    try {
      var raw = localStorage.getItem(HISTORY_KEY);
      var parsed = raw ? JSON.parse(raw) : null;
      return parsed && parsed.shifts ? parsed.shifts : {};
    } catch (e) { return {}; }
  })();

  function saveHistoryLocal() {
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify({ shifts: shiftHistory })); } catch (e) { /* no-op */ }
  }

  function dateKey(p) { return p.year + "-" + pad2(p.month) + "-" + pad2(p.day); }

  // Returns true if anything in `remote` was newer than (or missing from) local.
  function mergeShifts(remote) {
    var changed = false;
    Object.keys(remote || {}).forEach(function (k) {
      var r = remote[k], l = shiftHistory[k];
      if (!l || (r.loggedAt || "") > (l.loggedAt || "")) { shiftHistory[k] = r; changed = true; }
    });
    return changed;
  }

  function sameShifts(a, b) {
    var ka = Object.keys(a || {}), kb = Object.keys(b || {});
    if (ka.length !== kb.length) return false;
    return ka.every(function (k) { return b[k] && b[k].loggedAt === a[k].loggedAt; });
  }

  // Pull, merge, and push back only if the merged set differs from what's
  // stored remotely (i.e. this device has something the server doesn't).
  function syncHistory() {
    if (!window.SupaSync || !SupaSync.configured) return Promise.resolve();
    return SupaSync.pullState(HISTORY_APP).then(function (remote) {
      var remoteShifts = remote && remote.state && remote.state.shifts ? remote.state.shifts : {};
      mergeShifts(remoteShifts);
      saveHistoryLocal();
      renderMonth();
      if (!sameShifts(shiftHistory, remoteShifts)) SupaSync.pushState(HISTORY_APP, { shifts: shiftHistory });
    });
  }

  function recordShift(dateParts) {
    // Same $13/$10 rate whether or not WC TM is rostered (ad-hoc days pay too).
    var wcPay = wc.meds * 13 + wc.nomeds * 10;
    var fhgBase = fhg.rostered ? fhg.hours * 70 : 0;
    var fhgBonus = fhg.rostered ? Math.max(0, fhg.patients - fhg.hours * 5) * 10 : fhg.patients * 10;
    var pshBase = psh.rostered ? PSH_BASE : 0;
    var pshPayVal = pshBase + psh.patients * PSH_PER_PATIENT;
    shiftHistory[dateKey(dateParts)] = {
      date: dateKey(dateParts),
      weekday: weekdayEl.textContent,
      wc: { rostered: wc.rostered, target: wc.target, meds: wc.meds, nomeds: wc.nomeds, pay: wcPay },
      fhg: {
        rostered: fhg.rostered,
        hours: fhg.rostered ? fhg.hours : 0,
        patients: fhg.patients,
        // Per-session estimate only — the monthly claim nets hours and
        // patients across the whole month (see renderMonth).
        sessionPay: fhgBase + fhgBonus
      },
      psh: {
        rostered: psh.rostered,
        hours: psh.rostered ? PSH_HOURS : 0,
        patients: psh.patients,
        sessionPay: pshPayVal
      },
      loggedAt: new Date().toISOString()
    };
    saveHistoryLocal();
    renderMonth();
    syncHistory();
  }

  function removeShift(key) {
    shiftHistory[key] = { date: key, deleted: true, loggedAt: new Date().toISOString() };
    saveHistoryLocal();
    renderMonth();
    syncHistory();
  }

  var monthEls = {
    title: document.getElementById("monthTitle"),
    sub: document.getElementById("monthSub"),
    fhgHours: document.getElementById("mFhgHours"),
    fhgPatients: document.getElementById("mFhgPatients"),
    fhgPay: document.getElementById("mFhgPay"),
    fhgNote: document.getElementById("mFhgNote"),
    wcShifts: document.getElementById("mWcShifts"),
    wcPatients: document.getElementById("mWcPatients"),
    wcPay: document.getElementById("mWcPay"),
    wcNote: document.getElementById("mWcNote"),
    pshShifts: document.getElementById("mPshShifts"),
    pshPatients: document.getElementById("mPshPatients"),
    pshPay: document.getElementById("mPshPay"),
    pshNote: document.getElementById("mPshNote"),
    fhgPeriod: document.getElementById("mFhgPeriod"),
    wcPeriod: document.getElementById("mWcPeriod"),
    pshPeriod: document.getElementById("mPshPeriod"),
    count: document.getElementById("mCount"),
    list: document.getElementById("mList")
  };

  // Whitecoat totals follow the calendar month of the "Logging for" date;
  // Fullerton follows its own claim period, the 26th to the 25th of the
  // next month (so 26 Sep - 25 Oct is one claim). Both follow the
  // "Logging for" date, so back-dating a session shows the period it lands in.
  var MON_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function fhgPeriodFor(p) {
    // Day 26+ opens a new period this month; days 1-25 belong to the one
    // that opened on the 26th of the previous month.
    var sy = p.year, sm = p.month;
    if (p.day < 26) { sm--; if (sm === 0) { sm = 12; sy--; } }
    var ey = sy, em = sm + 1;
    if (em === 13) { em = 1; ey++; }
    return {
      start: sy + "-" + pad2(sm) + "-26",
      end: ey + "-" + pad2(em) + "-25",
      label: "26 " + MON_SHORT[sm - 1] + " – 25 " + MON_SHORT[em - 1] + (ey !== p.year ? " " + ey : "")
    };
  }

  // Normalizes a stored record for the month view. Records written before
  // the month view existed (End shift's earlier push, which the
  // telemed-locum-claims skill reads) carry only weekday/wc/fhg counts, no
  // date/pay fields -- so the date comes from the key and pay is always
  // recomputed from the counts rather than trusted from storage.
  function shiftRecord(k) {
    var r = shiftHistory[k];
    var wcR = r.wc || {}, fhgR = r.fhg || {}, pshR = r.psh || {};
    var meds = wcR.meds || 0, nomeds = wcR.nomeds || 0;
    var hours = fhgR.rostered ? (fhgR.hours || 0) : 0, pts = fhgR.patients || 0;
    var pshPts = pshR.patients || 0;
    return {
      date: k,
      weekday: r.weekday,
      wc: { rostered: !!wcR.rostered, meds: meds, nomeds: nomeds, pay: meds * 13 + nomeds * 10 },
      fhg: {
        rostered: !!fhgR.rostered, hours: hours, patients: pts,
        sessionPay: fhgR.rostered ? hours * 70 + Math.max(0, pts - hours * 5) * 10 : pts * 10
      },
      psh: {
        rostered: !!pshR.rostered, hours: pshR.rostered ? PSH_HOURS : 0, patients: pshPts,
        sessionPay: pshR.rostered ? PSH_BASE + pshPts * PSH_PER_PATIENT : pshPts * PSH_PER_PATIENT
      }
    };
  }

  function renderMonth() {
    var p = parsedDateComponents();
    if (!p) { var now = new Date(); p = { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() }; }
    var prefix = p.year + "-" + pad2(p.month) + "-";
    var period = fhgPeriodFor(p);
    var live = Object.keys(shiftHistory).filter(function (k) { return !shiftHistory[k].deleted; }).sort();
    var wcDays = live.filter(function (k) { return k.indexOf(prefix) === 0; })
      .map(shiftRecord);
    var fhgDays = live.filter(function (k) { return k >= period.start && k <= period.end; })
      .map(shiftRecord);
    // The log lists every day in either window.
    var days = live.filter(function (k) { return k.indexOf(prefix) === 0 || (k >= period.start && k <= period.end); })
      .map(shiftRecord);

    // Fullerton nets across the claim period, mirroring the real locum
    // claim (hours × $70, plus $10 for every rostered patient beyond
    // hours × 5 for the period as a whole). Ad-hoc patients are flat $10.
    var fhgHours = 0, fhgRosteredPts = 0, fhgAdhocPts = 0, fhgSessionSum = 0;
    var wcShifts = 0, wcMeds = 0, wcNomeds = 0, wcPay = 0;
    var pshShifts = 0, pshPatients = 0, pshPayTotal = 0;
    fhgDays.forEach(function (d) {
      if (d.fhg.rostered) { fhgHours += d.fhg.hours; fhgRosteredPts += d.fhg.patients; }
      else fhgAdhocPts += d.fhg.patients;
      fhgSessionSum += d.fhg.sessionPay || 0;
    });
    wcDays.forEach(function (d) {
      // Ad-hoc (not rostered) days with patients pay the same rate, so count them too.
      if (d.wc.rostered || d.wc.meds + d.wc.nomeds > 0) { wcShifts++; wcMeds += d.wc.meds; wcNomeds += d.wc.nomeds; wcPay += d.wc.pay; }
      // Parkway: a rostered shift pays its $100 base even with no patients;
      // ad-hoc days count only if they saw patients.
      if (d.psh.rostered || d.psh.patients > 0) { pshShifts++; pshPatients += d.psh.patients; pshPayTotal += d.psh.sessionPay; }
    });
    var threshold = fhgHours * 5;
    var over = Math.max(0, fhgRosteredPts - threshold);
    var fhgPay = fhgHours * 70 + over * 10 + fhgAdhocPts * 10;
    var fhgCases = fhgRosteredPts + fhgAdhocPts;

    monthEls.title.textContent = MONTHS[p.month - 1] + " " + p.year;
    monthEls.fhgPeriod.textContent = period.label;
    monthEls.wcPeriod.textContent = MON_SHORT[p.month - 1] + " " + p.year;
    monthEls.pshPeriod.textContent = MON_SHORT[p.month - 1] + " " + p.year;
    monthEls.sub.textContent = days.length
      ? days.length + " day" + (days.length === 1 ? "" : "s") + " logged via End shift"
      : "No shifts logged yet — End shift records each day here";
    monthEls.fhgHours.textContent = fhgHours;
    monthEls.fhgPatients.textContent = fhgCases;
    monthEls.fhgPay.textContent = fmtMoney(fhgPay);
    monthEls.fhgNote.innerHTML = fhgDays.length
      ? "Claim cases: <b>" + fhgCases + "</b>" +
        (fhgAdhocPts ? " (" + fhgRosteredPts + " rostered + " + fhgAdhocPts + " ad-hoc)" : "") +
        ". Need <b>" + threshold + "</b> for " + fhgHours + " hrs → <b>" + over + " over</b>" +
        (over ? " (+" + fmtMoney(over * 10) + ")" : "") + "." +
        (fhgSessionSum !== fhgPay ? " Per-session estimates summed to " + fmtMoney(fhgSessionSum) + "." : "")
      : "";
    monthEls.wcShifts.textContent = wcShifts;
    monthEls.wcPatients.textContent = wcMeds + wcNomeds;
    monthEls.wcPay.textContent = fmtMoney(wcPay);
    monthEls.wcNote.innerHTML = wcShifts
      ? "<b>" + wcNomeds + "</b> no meds / <b>" + wcMeds + "</b> with meds" +
        " · avg " + fmtMoney(wcPay / wcShifts) + " per shift"
      : "";
    monthEls.pshShifts.textContent = pshShifts;
    monthEls.pshPatients.textContent = pshPatients;
    monthEls.pshPay.textContent = fmtMoney(pshPayTotal);
    monthEls.pshNote.innerHTML = pshShifts
      ? "<b>" + pshPatients + "</b> patients · avg " + fmtMoney(pshPayTotal / pshShifts) + " per shift"
      : "";
    monthEls.count.textContent = days.length;

    monthEls.list.innerHTML = "";
    if (!days.length) {
      var empty = document.createElement("li");
      empty.className = "empty";
      empty.textContent = "Nothing logged for this month yet.";
      monthEls.list.appendChild(empty);
    }
    days.forEach(function (d) {
      var li = document.createElement("li");
      var parts = d.date.split("-");
      var dSpan = document.createElement("span");
      dSpan.className = "d num";
      dSpan.textContent = (d.weekday ? d.weekday + " " : "") + Number(parts[2]) + "/" + Number(parts[1]);
      var x = document.createElement("span");
      x.className = "x num";
      var bits = [];
      if (d.fhg.rostered) bits.push("FHG " + d.fhg.hours + "h · " + d.fhg.patients + " pts");
      else if (d.fhg.patients) bits.push("FHG " + d.fhg.patients + " ad-hoc");
      if (d.wc.rostered || d.wc.meds + d.wc.nomeds > 0) bits.push("WC " + d.wc.nomeds + "/" + d.wc.meds + " · " + fmtMoney(d.wc.pay));
      if (d.psh.rostered) bits.push("PSH " + d.psh.hours + "h · " + d.psh.patients + " pts · " + fmtMoney(d.psh.sessionPay));
      else if (d.psh.patients) bits.push("PSH " + d.psh.patients + " ad-hoc");
      x.textContent = bits.join("  ·  ") || "no patients";
      var rm = document.createElement("button");
      rm.type = "button";
      rm.className = "text-btn";
      rm.textContent = "Remove";
      rm.title = "Removes this day from the month history only — the Accounts sheet is not changed";
      armReset(rm, function () { removeShift(d.date); });
      li.appendChild(dSpan);
      li.appendChild(x);
      li.appendChild(rm);
      monthEls.list.appendChild(li);
    });
  }

  /* ---------------- combined floating tracker ---------------- */
  // One combined panel (not one per job): Chrome only allows a single Document
  // Picture-in-Picture window per page at a time, so both jobs live in it together.
  var floatEls = {
    panel: document.getElementById("floatPanel"),
    head: document.getElementById("floatHead"),
    close: document.getElementById("floatClose"),
    clock: document.getElementById("floatClock"),
    wcJob: document.getElementById("floatWcJob"),
    wcTotal: document.getElementById("floatWcTotal"),
    wcSub: document.getElementById("floatWcSub"),
    wcMeds: document.getElementById("floatWcMeds"),
    wcNomeds: document.getElementById("floatWcNomeds"),
    fhgTotal: document.getElementById("floatFhgTotal"),
    fhgSub: document.getElementById("floatFhgSub"),
    fhgBtn: document.getElementById("floatFhgBtn"),
    pshJob: document.getElementById("floatPshJob"),
    pshTotal: document.getElementById("floatPshTotal"),
    pshSub: document.getElementById("floatPshSub"),
    pshBtn: document.getElementById("floatPshBtn"),
    combinedTotal: document.getElementById("floatCombinedTotal"),
    pace: document.getElementById("floatPace")
  };

  // Live shift pace is computed from today's case count and the time of the
  // first case. The anchor lives in its own localStorage key so a refresh
  // keeps the clock. It is never copied into the teleconsult app_state row.
  var PACE_KEY = "teleconsult-tracker-pace-v1";
  var paceStartedAt = 0;
  function caseTotal() {
    return (wc.meds || 0) + (wc.nomeds || 0) + (fhg.patients || 0) + (psh.patients || 0);
  }
  function loadPace() {
    try {
      var raw = localStorage.getItem(PACE_KEY);
      if (!raw) return 0;
      var data = JSON.parse(raw);
      if (!data || data.date !== todayStr() || typeof data.startedAt !== "number" || data.startedAt <= 0) return 0;
      return data.startedAt;
    } catch (e) { return 0; }
  }
  function savePace() {
    try {
      if (!paceStartedAt) localStorage.removeItem(PACE_KEY);
      else localStorage.setItem(PACE_KEY, JSON.stringify({ date: todayStr(), startedAt: paceStartedAt }));
    } catch (e) { /* no-op */ }
  }
  function syncPaceAnchor(before) {
    var after = caseTotal();
    if (after <= 0) {
      if (paceStartedAt) { paceStartedAt = 0; savePace(); }
      return;
    }
    if ((before || 0) <= 0 && !paceStartedAt) {
      paceStartedAt = Date.now();
      savePace();
    }
  }
  function renderShiftPace() {
    var node = floatEls.pace;
    if (!node) return;
    var paceApi = window.Phase6Tools;
    if (!paceApi || typeof paceApi.shiftPace !== "function") {
      node.textContent = caseTotal() ? "Cases logged" : "No cases yet";
      return;
    }
    var pace = paceApi.shiftPace({ cases: caseTotal(), startedAt: paceStartedAt, now: Date.now() });
    node.textContent = pace && pace.label ? pace.label : "No cases yet";
  }
  paceStartedAt = loadPace();
  if (caseTotal() === 0) { paceStartedAt = 0; savePace(); }
  floatEls.wcMeds.addEventListener("click", wcAddMeds);
  floatEls.wcNomeds.addEventListener("click", wcAddNomeds);
  floatEls.fhgBtn.addEventListener("click", fhgAddPatient);
  floatEls.pshBtn.addEventListener("click", pshAddPatient);

  // Wall clock in the float panel body (not fp-head, which is hidden while
  // docked in a real PiP window — that window supplies its own native
  // title bar instead, see .float-panel.in-pip .fp-head in style.css).
  // Runs continuously regardless of whether the panel is open/visible;
  // updating a couple characters of hidden text once a second is cheap.
  function updateFloatClock() {
    var now = new Date();
    floatEls.clock.textContent = pad2(now.getHours()) + ":" + pad2(now.getMinutes()) + ":" + pad2(now.getSeconds());
    renderShiftPace();
  }
  updateFloatClock();
  setInterval(updateFloatClock, 1000);

  var floatBtn = document.getElementById("floatBtn");
  var pipWindow = null;

  var supportsPip = "documentPictureInPicture" in window;

  function copyStylesInto(targetDoc) {
    Array.prototype.forEach.call(document.styleSheets, function (ss) {
      try {
        if (ss.href) {
          var link = document.createElement("link");
          link.rel = "stylesheet";
          link.href = ss.href;
          targetDoc.head.appendChild(link);
        } else if (ss.cssRules) {
          var style = document.createElement("style");
          style.textContent = Array.prototype.map.call(ss.cssRules, function (r) { return r.cssText; }).join("");
          targetDoc.head.appendChild(style);
        }
      } catch (e) { /* cross-origin stylesheet, skip */ }
    });
  }

  function openFloat() {
    if (supportsPip) {
      if (pipWindow) { pipWindow.focus(); return; }
      documentPictureInPicture.requestWindow({ width: 240, height: 430 }).then(function (win) {
        pipWindow = win;
        copyStylesInto(pipWindow.document);
        // .float-panel.in-pip relies on height:100% to bound fp-body so it can
        // scroll internally (see the sticky #floatClock fix) -- a percentage
        // height only resolves against an ancestor with its own defined
        // height, so html/body need it set explicitly here; without this the
        // panel just grows to fit all its content and the popup's own
        // document scrolls instead, taking the "pinned" clock with it.
        pipWindow.document.documentElement.style.height = "100%";
        pipWindow.document.body.style.height = "100%";
        pipWindow.document.body.style.margin = "0";
        pipWindow.document.body.style.background = "var(--paper)";
        floatEls.panel.classList.add("open", "in-pip");
        pipWindow.document.body.appendChild(floatEls.panel);
        floatBtn.classList.add("active");
        floatBtn.textContent = "Tracker floating ⧉";
        pipWindow.addEventListener("pagehide", function () {
          document.body.appendChild(floatEls.panel);
          floatEls.panel.classList.remove("open", "in-pip");
          floatBtn.classList.remove("active");
          floatBtn.textContent = "Float tracker ⧉";
          pipWindow = null;
        });
      }).catch(function () {
        floatEls.panel.classList.add("open");
        floatBtn.classList.add("active");
      });
    } else {
      floatEls.panel.classList.toggle("open");
      floatBtn.classList.toggle("active");
    }
  }
  function closeFloat() {
    if (pipWindow) { pipWindow.close(); return; }
    floatEls.panel.classList.remove("open");
    floatBtn.classList.remove("active");
  }
  floatBtn.addEventListener("click", function () {
    if (floatEls.panel.classList.contains("open") || pipWindow) { closeFloat(); } else { openFloat(); }
  });
  floatEls.close.addEventListener("click", closeFloat);

  // In-page fallback dragging (only meaningful when not inside a real PiP window,
  // where the browser supplies its own draggable frame).
  (function makeDraggable() {
    var panel = floatEls.panel, handle = floatEls.head;
    var dragging = false, offX = 0, offY = 0;
    handle.addEventListener("pointerdown", function (e) {
      if (panel.classList.contains("in-pip") || e.target.closest(".fp-close")) return;
      dragging = true;
      var rect = panel.getBoundingClientRect();
      offX = e.clientX - rect.left;
      offY = e.clientY - rect.top;
      handle.setPointerCapture(e.pointerId);
    });
    handle.addEventListener("pointermove", function (e) {
      if (!dragging) return;
      var x = clamp(e.clientX - offX, 0, window.innerWidth - panel.offsetWidth);
      var y = clamp(e.clientY - offY, 0, window.innerHeight - panel.offsetHeight);
      panel.style.left = x + "px";
      panel.style.top = y + "px";
      panel.style.right = "auto";
    });
    handle.addEventListener("pointerup", function () { dragging = false; });
  })();

  document.getElementById("pipNote").innerHTML = supportsPip
    ? "<b>&ldquo;Float tracker&rdquo;</b> opens an always-on-top window (Chrome&rsquo;s Document Picture-in-Picture) with all three jobs&rsquo; totals and tap buttons &mdash; it stays visible over the Whitecoat/Fullerton/Parkway tabs and any other app until you close it."
    : "<b>&ldquo;Float tracker&rdquo;</b> needs Chrome&rsquo;s Document Picture-in-Picture support, which this browser doesn&rsquo;t have &mdash; it&rsquo;ll open as a panel pinned to this page instead (drag it by the header), not a true always-on-top window.";

  function adoptLive(remote) {
    if (remote.sheetDate) { dateInput.value = remote.sheetDate; updateWeekdayFromInput(); }
    if (remote.wc) {
      wc.rostered = !!remote.wc.rostered;
      if (typeof remote.wc.target === "number") wc.target = remote.wc.target;
      wc.meds = remote.wc.meds || 0;
      wc.nomeds = remote.wc.nomeds || 0;
      wc.history = [];
      wcEls.target.value = wc.target;
      wcEls.rosteredInput.checked = wc.rostered;
      wcEls.rosteredOnlyEls.forEach(function (el) { el.style.display = wc.rostered ? "" : "none"; });
      wcEls.rosteredLabel.textContent = wc.rostered ? "Rostered" : "Not rostered";
    }
    if (remote.fhg) {
      fhg.rostered = !!remote.fhg.rostered;
      if (typeof remote.fhg.hours === "number") fhg.hours = remote.fhg.hours;
      fhg.patients = remote.fhg.patients || 0;
      fhg.history = [];
      fhgEls.hours.value = fhg.hours;
      fhgEls.rosteredInput.checked = fhg.rostered;
      fhgEls.rosteredLabel.textContent = fhg.rostered ? "Rostered" : "Ad-hoc";
      fhgEls.sub.textContent = fhg.rostered ? "Rostered — hourly + bonus" : "Not rostered — $10/patient, no base";
      fhgEls.rosteredOnlyEls.forEach(function (el) { el.style.display = fhg.rostered ? "" : "none"; });
    }
    if (remote.psh) {
      psh.rostered = !!remote.psh.rostered;
      psh.patients = remote.psh.patients || 0;
      psh.history = [];
      pshEls.rosteredInput.checked = psh.rostered;
      pshEls.rosteredLabel.textContent = psh.rostered ? "Rostered" : "Ad-hoc";
      pshEls.sub.textContent = psh.rostered ? "Rostered — $50/hr + $10/patient" : "Not rostered — $10/patient, no base";
      pshEls.rosteredOnlyEls.forEach(function (el) { el.style.display = psh.rostered ? "" : "none"; });
    }
    if (typeof remote.paceStartedAt === "number") {
      paceStartedAt = liveCaseTotal(remote) > 0 ? remote.paceStartedAt : 0;
      savePace();
    }
    liveUpdatedAt = remote.updatedAt || Date.now();
    sameDay = true;
    saveStored(liveState());
    wcRenderStats();
    fhgRenderStats();
    pshRenderStats();
    renderMonth();
  }

  function syncLive() {
    if (!window.SupaSync || !SupaSync.configured) { liveSyncReady = true; return Promise.resolve(); }
    return SupaSync.pullState(LIVE_APP).then(function (remoteRow) {
      var remote = remoteRow && remoteRow.state ? remoteRow.state : null;
      var decision = liveSyncDecision(liveState(), remote, todayStr());
      liveSyncReady = true;
      if (decision === "adopt") adoptLive(remote);
      else if (decision === "push" || livePushQueued) { livePushQueued = false; pushLive(); }
    }).catch(function () { liveSyncReady = true; });
  }

  wcRenderStats();
  fhgRenderStats();
  pshRenderStats();
  renderMonth();
  syncHistory();
  syncLive();
  // Keep an already-open second device current without a reload.
  setInterval(syncLive, 30000);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) syncLive();
  });

  if (typeof location !== "undefined" && /\bshot=pace\b/.test(location.search || "")) {
    wc.meds = 6;
    wc.nomeds = 2;
    fhg.patients = 4;
    paceStartedAt = Date.now() - 90 * 60 * 1000;
    wcRenderStats();
    fhgRenderStats();
    pshRenderStats();
    floatEls.panel.classList.add("open");
    document.body.dataset.shot = "ready";
    document.title = "e2e-ready";
  }

  // Auto-check the calendar once, only on a genuinely fresh day — never on
  // a reload of a day already in progress, so a manual toggle change never
  // gets silently overridden by a stale or re-run check. Re-checking later
  // the same day (e.g. a roster added after this session started) is what
  // the "Check calendar" button itself is for.
  if (!sameDay) checkCalendar(true);

  function publishShift(result) {
    if (!result || !result.ok) return { ok: false, reason: result && result.reason, token: result && result.reply && result.reply.token };
    var beforeCases = caseTotal();
    var prevMeds = wc.meds;
    var prevNomeds = wc.nomeds;
    var prevFhg = fhg.patients;
    wc.meds = result.state.wcMeds;
    wc.nomeds = result.state.wcNomeds;
    fhg.patients = result.state.fhgPatients;
    tallyTokens = result.state.tokens;
    if (wc.meds > prevMeds) wc.history.push("meds");
    if (wc.meds < prevMeds) {
      var at = wc.history.lastIndexOf("meds");
      if (at >= 0) wc.history.splice(at, 1);
    }
    if (wc.nomeds > prevNomeds) wc.history.push("nomeds");
    if (wc.nomeds < prevNomeds) {
      var atNo = wc.history.lastIndexOf("nomeds");
      if (atNo >= 0) wc.history.splice(atNo, 1);
    }
    if (fhg.patients > prevFhg) fhg.history.push(1);
    if (fhg.patients < prevFhg && fhg.history.length) fhg.history.pop();
    syncPaceAnchor(beforeCases);
    wcRenderStats();
    fhgRenderStats();
    persist();
    var wcPay = wc.meds * 13 + wc.nomeds * 10;
    var fhgPay = fhg.rostered
      ? fhg.hours * 70 + Math.max(0, fhg.patients - fhg.hours * 5) * 10
      : fhg.patients * 10;
    result.reply.wcPay = wcPay;
    result.reply.fhgPay = fhgPay;
    result.reply.totalPay = wcPay + fhgPay;
    return result.reply;
  }

  window.WillowShift = {
    apply: function (message) {
      if (!window.ConsultTools) return { ok: false, reason: "no-tools" };
      return publishShift(window.ConsultTools.applyShiftTally({
        wcMeds: wc.meds,
        wcNomeds: wc.nomeds,
        fhgPatients: fhg.patients,
        tokens: tallyTokens
      }, message));
    },
    tallyText: function () {
      if (!window.ConsultTools) return "";
      return window.ConsultTools.shiftTallyText({
        date: new Date(),
        wcMeds: wc.meds,
        wcNomeds: wc.nomeds,
        fhgPatients: fhg.patients
      });
    },
    setPaceStart: function (ms) {
      var next = Number(ms);
      paceStartedAt = Number.isFinite(next) && next > 0 ? next : 0;
      savePace();
      renderShiftPace();
    },
    paceLabel: function () { return floatEls.pace ? floatEls.pace.textContent : ""; }
  };

  var tallyBtn = document.getElementById("copyShiftTallyBtn");
  if (tallyBtn) {
    tallyBtn.addEventListener("click", function () {
      var text = window.WillowShift.tallyText();
      if (!text) return;
      var done = function () {
        var previous = tallyBtn.textContent;
        tallyBtn.textContent = "Copied";
        setTimeout(function () { tallyBtn.textContent = previous; }, 1400);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, function () {
          var area = document.createElement("textarea");
          area.value = text;
          area.style.position = "fixed";
          area.style.left = "-9999px";
          document.body.appendChild(area);
          area.select();
          try { document.execCommand("copy"); } catch (err) { /* ignore */ }
          document.body.removeChild(area);
          done();
        });
        return;
      }
      done();
    });
  }
  window.dispatchEvent(new Event("willow-shift-ready"));
}

SupaSync.mountAuthGate(document.getElementById("authGate"), function () {
  document.getElementById("app").style.display = "";
  bootApp();
});
