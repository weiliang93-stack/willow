// Shift check and Air Doctor tracker: the two cards on the Personal Hub's
// Work tab (personal-hub/index.html mounts this file into #clinicTools the
// first time the tab is opened). They used to sit under "This month" in the
// Clinic app and moved here with the same rows and keys. Logic lives in
// shift-check.js and airdoctor.js; this file only reads, renders and saves.
//
// Reads:  personal-calendar Edge Function (work events, trips, no-work days,
//         plus away days it derives: S4K closed, leave, Singapore stays).
// Writes: app_state "clinicshift" (hand-added away days and overrides, "told
//         Parkway" ticks) and app_state "airdoctor" (reference-number
//         checklists). Both are rows this file owns; it never touches any
//         other row. The clinic-auto Edge Function adds bookings from Air
//         Doctor's booking notices and Parkway ticks from Sent mail; this file
//         only shows those.
// Privacy: no patient name or identifier is read, typed or stored. See
//         airdoctor.js. The draft email is built on click and kept only in a
//         variable until the panel is closed.
(function () {
  "use strict";

  var SC = window.ShiftCheck;
  var AD = window.AirDoctor;
  if (!SC || !AD) return;

  var SHIFT_APP = "clinicshift";
  var AD_APP = "airdoctor";
  var SHIFT_KEY = "clinic-shift-v1";
  var AD_KEY = "airdoctor-v1";
  var MONTHS_SHOWN = 3;

  var root = null;
  var shiftState = SC.normalizeState(loadLocal(SHIFT_KEY));
  var adState = AD.normalizeState(loadLocal(AD_KEY));
  var cal = { status: "idle", events: [], autoAway: [], roster: [], rosterStatus: "" };
  var draft = null; // { to, subject, body } while the draft panel is open. Never stored.
  var msg = { shift: "", ad: "" };
  var sync = { shift: "", ad: "" };
  var queues = { shift: Promise.resolve(), ad: Promise.resolve() };
  var open = { ctShift: true, ctAd: true };

  function loadLocal(key) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  function saveLocal(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* no-op */ }
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function today() { return SC.todayISO(new Date()); }

  /* ---------------- sync ---------------- */

  // Distinguishes "no row yet" (ok, null) from a failed read, so a failed read
  // can never lead to overwriting the stored row with this device's copy.
  function pullRemote(app) {
    var client = window.SupaSync && SupaSync.getClient && SupaSync.getClient();
    if (!client) return Promise.resolve({ ok: false });
    return client.from("app_state").select("state").eq("app", app).maybeSingle().then(function (r) {
      if (r.error) return { ok: false };
      return { ok: true, state: r.data ? r.data.state : null };
    }, function () { return { ok: false }; });
  }

  function persist(which, mutate) {
    var isAd = which === "ad";
    queues[which] = queues[which].then(function () {
      var mod = isAd ? AD : SC;
      var app = isAd ? AD_APP : SHIFT_APP;
      var key = isAd ? AD_KEY : SHIFT_KEY;
      var next = mutate(isAd ? adState : shiftState);
      if (isAd) adState = next; else shiftState = next;
      saveLocal(key, next);
      render();
      if (!window.SupaSync || !SupaSync.configured) { sync[which] = "Saved on this device only."; render(); return; }
      return pullRemote(app).then(function (remote) {
        if (!remote.ok) { sync[which] = "Saved on this device. Cloud not reachable, will merge next time."; render(); return; }
        var merged = mod.mergeStates(isAd ? adState : shiftState, remote.state || {});
        if (isAd) adState = merged; else shiftState = merged;
        saveLocal(key, merged);
        var same = JSON.stringify(merged) === JSON.stringify(mod.normalizeState(remote.state || {}));
        return (same ? Promise.resolve(true) : SupaSync.pushStateNow(app, merged)).then(function (ok) {
          sync[which] = ok ? "" : "Saved on this device. Not signed in, so not in the cloud.";
          render();
        });
      });
    }).catch(function (err) { console.error(err); });
    return queues[which];
  }

  function loadRemoteOnce(which) {
    return persist(which, function (s) { return s; });
  }

  /* ---------------- calendar ---------------- */

  function loadCalendar() {
    cal = { status: "loading", events: [], autoAway: [], roster: [], rosterStatus: "" };
    render();
    if (!window.SupaSync || !SupaSync.configured) {
      cal = { status: "local", events: [], autoAway: [], roster: [], rosterStatus: "" };
      render();
      return Promise.resolve();
    }
    var months = SC.monthsFrom(today(), MONTHS_SHOWN);
    var froms = SC.calendarWindows(months[0].first, months[months.length - 1].last);
    var events = [];
    var roster = [];
    var autoAway = [];
    var rosterStatus = "";
    var chain = Promise.resolve(true);
    froms.forEach(function (from) {
      chain = chain.then(function (ok) {
        if (!ok) return false;
        return SupaSync.invokeFunction("personal-calendar", { from: from, roster: true, away: true }).then(function (res) {
          var data = res && res.ok ? res.data : null;
          if (data && data.connected && Array.isArray(data.events)) {
            events = events.concat(data.events);
            // Duty roster: only present once the function has the roster
            // secret. Anything else leaves the old "On duty" text in place.
            if (Array.isArray(data.roster)) roster = roster.concat(data.roster);
            // Away days the function derives itself; absent on an older deploy.
            if (Array.isArray(data.autoAway)) autoAway = autoAway.concat(data.autoAway);
            if (data.rosterStatus && rosterStatus !== "ok") rosterStatus = data.rosterStatus;
            return true;
          }
          cal = { status: data && data.connected === false && data.reason === "not_configured" ? "not-configured" : "unreachable", events: [], autoAway: [], roster: [], rosterStatus: "" };
          return false;
        });
      });
    });
    return chain.then(function (ok) {
      if (ok) cal = { status: "live", events: events, autoAway: autoAway, roster: roster, rosterStatus: rosterStatus };
      render();
    });
  }

  function currentCheck() {
    if (cal.status !== "live") return null;
    return SC.shiftCheck({ today: today(), events: cal.events, autoAway: cal.autoAway, roster: cal.roster, state: shiftState, months: MONTHS_SHOWN });
  }

  /* ---------------- shift check rendering ---------------- */

  var STATUS_TEXT = {
    unconfirmed: "Not confirmed yet",
    match: "Matches",
    differs: "Differs",
    mismatch: "Mismatch",
  };
  var STATUS_PILL = { unconfirmed: "idle", match: "good", differs: "warn", mismatch: "bad" };

  function tile(cls, title, proj, conf, detail) {
    return '<div class="ct-tile ' + cls + '"><p class="ct-tile-h">' + title + "</p>" +
      '<p class="ct-nums"><span><b class="num">' + proj + '</b> projected</span><span><b class="num">' + conf + "</b> confirmed</span></p>" +
      '<p class="ct-detail">' + esc(detail) + "</p></div>";
  }

  function monthHtml(m) {
    var wcDetail = "Projected " + m.projected.wcStd + " standard + " + m.projected.wcInspire + " Inspire. " +
      "Confirmed " + m.confirmed.wcStd + " + " + m.confirmed.wcInspire + (m.confirmed.wcOther ? " + " + m.confirmed.wcOther + " other" : "") + ".";
    var fhgDetail = "5h slots, never on Inspire days.";
    return '<div class="ct-month"><div class="ct-month-head"><h4>' + esc(m.label) + '</h4><span class="ct-pill ' + STATUS_PILL[m.status] + '">' + STATUS_TEXT[m.status] + "</span></div>" +
      '<div class="ct-pair">' + tile("wc", "WhiteCoat", m.projected.wc, m.confirmed.wc, wcDetail) + tile("fhg", "Fullerton", m.projected.fhg, m.confirmed.fhg, fhgDetail) + "</div>" +
      (m.flags.length ? "<ul class=\"ct-flags\">" + m.flags.map(function (f) { return '<li class="' + f.level + '">' + esc(f.text) + "</li>"; }).join("") + "</ul>" : "") +
      "</div>";
  }

  var AWAY_PILL = {
    later: ["idle", function (b) { return "Warn from " + SC.fmtDate(b.warnFrom); }],
    due: ["warn", function () { return "Tell people now"; }],
    late: ["bad", function () { return "Under 3 weeks: tell people today"; }],
    now: ["bad", function () { return "Under way"; }],
  };

  // Inspire days inside an away block, with who the roster says covers each.
  function coverLine(b) {
    if (!b.inspireCover.some(function (c) { return c.duty; })) return "Inspire clinic on " + b.inspireDates.map(SC.fmtDate).join(", ") + ": arrange cover.";
    return "Inspire clinic cover: " + b.inspireCover.map(function (c) {
      var d = c.duty;
      var who = !d ? "not on the roster" : (d.kind === "doctor" || d.kind === "locum") && d.name ? d.name : d.kind === "needed" ? "not arranged" : d.kind === "closed" ? "clinic closed" : "unclear";
      return SC.fmtDate(c.date) + " " + who;
    }).join("; ") + ".";
  }

  function awayHtml(check) {
    var parkwayIn = function (b) {
      return check.parkway.filter(function (p) { return p.action === "tell" && p.date >= b.start && p.date <= b.end; });
    };
    var blocks = check.away.map(function (b) {
      var pill = AWAY_PILL[b.status];
      var pk = parkwayIn(b);
      var lines = ["Leave these dates out of the next WhiteCoat and Fullerton availability."];
      if (pk.length) lines.push("Parkway: " + pk.length + " shift" + (pk.length > 1 ? "s" : "") + " to tell (below).");
      if (b.inspireDates.length) lines.push(coverLine(b));
      if (b.status === "later") lines.push("Warn between " + SC.fmtDate(b.warnFrom) + " and " + SC.fmtDate(b.deadline) + ".");
      return '<li class="ct-block ' + b.status + '"><div class="ct-block-head"><b>' + esc(SC.fmtRange(b.start, b.end)) + "</b> " + esc(b.label) +
        ' <span class="ct-pill ' + pill[0] + '">' + esc(pill[1](b)) + "</span></div><ul>" +
        lines.map(function (l) { return "<li>" + esc(l) + "</li>"; }).join("") + "</ul></li>";
    });
    var parkway = check.parkway.map(function (p) {
      var label = p.action === "tell" ? "Tell Parkway" : "Confirm with Parkway";
      var when = p.status === "later" ? "warn from " + SC.fmtDate(p.openFrom) : "tell by " + SC.fmtDate(p.deadline);
      var btn = p.action === "tell"
        ? (p.told ? '<button class="text-btn" type="button" data-ct="untold" data-date="' + p.date + '">Undo told</button>'
          : '<button class="ghost-btn" type="button" data-ct="told" data-date="' + p.date + '">Mark told</button>')
        : "";
      var toldText = p.toldBy === "email" ? "Told (auto, " + (p.toldOn ? SC.fmtDate(p.toldOn) : "sent") + ")" : "Told";
      return '<li class="ct-pk ' + (p.told ? "done" : p.action) + '"><span><b>' + esc(SC.fmtDate(p.date)) + "</b> 12-2pm &middot; " + esc(p.reason) + "</span>" +
        '<span class="ct-pk-act">' + (p.told ? '<span class="ct-pill good">' + esc(toldText) + "</span>" : '<span class="ct-pill ' + (p.status === "late" || p.status === "now" ? "bad" : p.status === "due" ? "warn" : "idle") + '">' + label + " &middot; " + esc(when) + "</span>") + btn + "</span></li>";
    });
    var chips = shiftState.away.filter(function (a) { return !a.deleted; }).map(function (a) {
      var kind = SC.MANUAL_AWAY_KINDS.filter(function (k) { return k.id === a.kind; })[0];
      return '<span class="ct-chip">' + esc(kind ? kind.label : "Away") + " " + esc(SC.fmtRange(a.from, a.to)) +
        ' <button type="button" class="ct-x" data-ct="away-del" data-id="' + esc(a.id) + '" aria-label="Remove">&times;</button></span>';
    });
    var kinds = SC.MANUAL_AWAY_KINDS.map(function (k) { return '<option value="' + k.id + '">' + esc(k.label) + "</option>"; }).join("");
    return '<h3 class="ct-sub">Away dates ahead</h3>' +
      '<p class="ct-note">Read from the calendar: trips, no-work days, S4K closed, leave and Singapore hotel stays.</p>' +
      (blocks.length ? '<ul class="ct-blocks">' + blocks.join("") + "</ul>" : '<p class="ct-empty">No trips, no-work days or hand-added away days in the next three months.</p>') +
      '<h3 class="ct-sub">Parkway Shenton (Mon and Fri 12-2pm)</h3>' +
      '<p class="ct-note">Assumed available unless told. Parkway wants 3 to 4 weeks&rsquo; notice.</p>' +
      (parkway.length ? '<ul class="ct-pks">' + parkway.join("") + "</ul>" : '<p class="ct-empty">No Parkway shift falls on an away date.</p>') +
      '<h3 class="ct-sub">Correct the calendar</h3>' +
      '<p class="ct-note">Add a date the calendar does not show, or pick &ldquo;Not away&rdquo; to cancel a calendar date you are actually working. Public holidays are built in.</p>' +
      '<form class="ct-form" data-ct-form="away"><select name="kind" aria-label="Type">' + kinds + '</select>' +
      '<label class="ct-lab">From <input type="date" name="from" required></label><label class="ct-lab">To (optional) <input type="date" name="to"></label>' +
      '<button class="ghost-btn" type="submit">Add</button></form>' +
      (chips.length ? '<div class="ct-chips">' + chips.join("") + "</div>" : "");
  }

  function shiftBody() {
    var head;
    if (cal.status === "loading" || cal.status === "idle") head = '<p class="ct-empty">Reading the calendar&hellip;</p>';
    else if (cal.status === "local") head = '<p class="ct-empty">Sign in to read the calendar. Nothing is shown from this device alone.</p>';
    else if (cal.status === "not-configured") head = '<p class="ct-empty">The calendar link is not set up on the server yet.</p>';
    else if (cal.status === "unreachable") head = '<p class="ct-empty">Could not read the calendar. Try Refresh.</p>';
    if (head) return head;
    var check = currentCheck();
    return check.months.map(monthHtml).join("") + awayHtml(check);
  }

  /* ---------------- Air Doctor rendering ---------------- */

  function dayRecord(date) {
    var check = currentCheck();
    return check && check.days[date] ? check.days[date] : null;
  }

  function bookingHtml(b, showDate) {
    var duty = AD.onDuty(dayRecord(b.date));
    var steps = AD.STEPS.map(function (s) {
      var done = b.steps[s.key];
      return '<label class="ct-step' + (done ? " done" : "") + '"><input type="checkbox" data-ct="step" data-ref="' + b.ref + '" data-step="' + s.key + '"' + (done ? " checked" : "") + "> " +
        esc(s.label) + (done ? ' <span class="ct-when">' + esc(SC.fmtDate(done)) + "</span>" : "") + "</label>";
    }).join("");
    var next = AD.nextStep(b);
    return '<li class="ct-booking"><div class="ct-booking-head"><b class="num">#' + b.ref + "</b>" +
      '<span class="ct-when">' + (showDate ? esc(SC.fmtDate(b.date)) + " " : "") + (b.time ? esc(b.time) : "no time") + "</span>" +
      (duty.name ? '<span class="ct-when">Duty: ' + esc(duty.name) + "</span>" : "") +
      (b.src === "email" ? '<span class="ct-when">from email</span>' : "") +
      '<label class="ct-cover"><input type="checkbox" data-ct="covered" data-ref="' + b.ref + '"' + (b.covered ? " checked" : "") + "> Clinic covered</label></div>" +
      (duty.who === "cover" && !b.covered ? '<p class="ct-flag">You are away that day. Tick &ldquo;Clinic covered&rdquo; if the clinic took it.</p>' : "") +
      '<div class="ct-steps">' + steps + "</div>" +
      '<div class="ct-booking-foot"><span class="ct-next">' + (next ? "Next: " + esc(next) : "All done") + "</span>" +
      '<span><button class="ghost-btn" type="button" data-ct="draft" data-ref="' + b.ref + '">Draft email</button> ' +
      '<button class="text-btn" type="button" data-ct="remove" data-ref="' + b.ref + '">Remove</button></span></div></li>';
  }

  function draftHtml() {
    if (!draft) return "";
    var mail = AD.mailtoUrl(draft);
    return '<div class="ct-draft" id="ctDraft"><div class="ct-draft-head"><b>Draft email</b><span class="ct-note">Built just now, not saved. Attach the invoice yourself.</span>' +
      '<button class="text-btn" type="button" data-ct="draft-close">Close</button></div>' +
      '<label>To <input type="text" id="ctDraftTo" value="' + esc(draft.to) + '" placeholder="Set the Air Doctor finance address in Settings below" readonly></label>' +
      '<label>Subject <input type="text" id="ctDraftSubject" value="' + esc(draft.subject) + '" readonly></label>' +
      '<label>Body <textarea id="ctDraftBody" rows="6" readonly>' + esc(draft.body) + "</textarea></label>" +
      '<div class="ct-draft-actions"><button class="ghost-btn" type="button" data-ct="draft-copy">Copy text</button> ' +
      '<a class="ghost-btn" id="ctDraftMail" href="' + esc(mail) + '">Open in mail app</a></div></div>';
  }

  // Cancelled by Air Doctor (from its own notice): kept visible for two weeks,
  // never counted or invoiced. "Remove" clears one; adding the ref again by
  // hand brings it back.
  function cancelledHtml(items) {
    if (!items.length) return "";
    return '<h3 class="ct-sub">Cancelled by Air Doctor</h3><ul class="ct-chips">' + items.map(function (b) {
      return '<li class="ct-chip"><span class="num">#' + b.ref + "</span> " + esc(SC.fmtDate(b.date)) + (b.time ? " " + esc(b.time) : "") +
        ' <button type="button" class="ct-x" data-ct="remove" data-ref="' + b.ref + '" aria-label="Remove">&times;</button></li>';
    }).join("") + "</ul>";
  }

  function adBody() {
    var t = today();
    var v = AD.views(adState, t);
    var duty = AD.onDuty(dayRecord(t));
    var summary = v.today.length
      ? "<b>" + v.today.length + "</b> booking" + (v.today.length > 1 ? "s" : "") + " today" +
        (v.times.length ? " at " + v.times.map(esc).join(", ") : "") + (v.untimed ? " (" + v.untimed + " with no time)" : "")
      : "No bookings entered for today";
    var allLive = Object.keys(adState.bookings).map(function (r) { return adState.bookings[r]; }).filter(function (b) { return !b.deleted && !AD.isCancelled(b); });
    var toInvoice = allLive.filter(function (b) { return b.steps.visit && !b.steps.send; }).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var list = function (title, items, showDate) {
      return items.length ? '<h3 class="ct-sub">' + title + '</h3><ul class="ct-bookings">' + items.map(function (b) { return bookingHtml(b, showDate); }).join("") + "</ul>" : "";
    };
    return '<p class="ct-summary">' + summary + '</p><p class="ct-note ct-duty ' + duty.who + '">' + esc(duty.text) + "</p>" +
      '<form class="ct-form" data-ct-form="booking"><input type="text" name="ref" inputmode="numeric" autocomplete="off" placeholder="Air Doctor ref no." aria-label="Air Doctor reference number" maxlength="9" required>' +
      '<label class="ct-lab">Date <input type="date" name="date" value="' + t + '" required></label><label class="ct-lab">Time <input type="time" name="time"></label>' +
      '<button class="ghost-btn" type="submit">Add booking</button></form>' +
      list("Today", v.today, false) +
      list("Still open from earlier", v.outstanding, true) +
      list("Coming up", v.upcoming, true) +
      cancelledHtml(v.cancelled) +
      (toInvoice.length ? '<p class="ct-batch"><button class="ghost-btn" type="button" data-ct="draft-batch">Draft one email for ' + toInvoice.length + " visit" + (toInvoice.length > 1 ? "s" : "") + " done but not sent</button></p>" : "") +
      draftHtml() +
      '<details class="ct-settings"><summary>Settings</summary><form class="ct-form" data-ct-form="settings">' +
      '<input type="text" name="to" value="' + esc(adState.settings.financeTo) + '" placeholder="Air Doctor finance email" aria-label="Send invoices to" style="min-width:220px">' +
      '<input type="text" name="sign" value="' + esc(adState.settings.signOff) + '" placeholder="Sign-off name" aria-label="Sign-off name"><button class="ghost-btn" type="submit">Save</button></form></details>' +
      '<p class="ct-note">New, changed and cancelled bookings arrive on their own from Air Doctor&rsquo;s booking notices (reference number, date and time only), a few times a day. You can still type one in. No patient names or details are read or stored, and invoices and attachments are never opened.</p>';
  }

  /* ---------------- render ---------------- */

  function render() {
    if (!root) return;
    var active = document.activeElement;
    var keep = active && active.closest && active.closest("#clinicToolsRoot") && active.form ? active.form.getAttribute("data-ct-form") : null;
    var formValues = null;
    if (keep) {
      formValues = {};
      Array.prototype.forEach.call(active.form.elements, function (el) { if (el.name) formValues[el.name] = el.value; });
    }
    root.innerHTML =
      '<details class="ct-card" id="ctShift"' + (open.ctShift ? " open" : "") + '><summary><h2>Shift check</h2><span class="month-sub">WhiteCoat and Fullerton, projected against confirmed</span></summary>' +
      '<div class="ct-toolbar"><button class="ghost-btn" type="button" data-ct="refresh">Refresh</button>' + (msg.shift ? '<span class="ct-note">' + esc(msg.shift) + "</span>" : "") + (sync.shift ? '<span class="ct-note">' + esc(sync.shift) + "</span>" : "") + "</div>" +
      shiftBody() + "</details>" +
      '<details class="ct-card" id="ctAd"' + (open.ctAd ? " open" : "") + '><summary><h2>Air Doctor</h2><span class="month-sub">Checklist by reference number</span></summary>' +
      (msg.ad ? '<p class="ct-flag">' + esc(msg.ad) + "</p>" : "") + (sync.ad ? '<p class="ct-note">' + esc(sync.ad) + "</p>" : "") +
      adBody() + "</details>";
    if (formValues) {
      var form = root.querySelector('[data-ct-form="' + keep + '"]');
      if (form) Object.keys(formValues).forEach(function (n) { if (form.elements[n]) form.elements[n].value = formValues[n]; });
    }
  }

  /* ---------------- events ---------------- */

  function onClick(e) {
    var el = e.target.closest("[data-ct]");
    if (!el || !root.contains(el)) return;
    var act = el.getAttribute("data-ct");
    var ref = el.getAttribute("data-ref");
    var now = new Date();
    if (act === "refresh") { loadCalendar(); return; }
    if (act === "told" || act === "untold") {
      persist("shift", function (s) { return SC.markTold(s, [el.getAttribute("data-date")], today(), act === "told", now); });
    } else if (act === "away-del") {
      persist("shift", function (s) { return SC.removeAway(s, el.getAttribute("data-id"), now); });
    } else if (act === "remove") {
      draft = null;
      persist("ad", function (s) { return AD.removeBooking(s, ref, now); });
    } else if (act === "draft") {
      draft = AD.draftEmail([ref], { to: adState.settings.financeTo, signOff: adState.settings.signOff });
      render();
      var panel = document.getElementById("ctDraft");
      if (panel && panel.scrollIntoView) panel.scrollIntoView({ block: "nearest" });
    } else if (act === "draft-batch") {
      var refs = Object.keys(adState.bookings).map(function (r) { return adState.bookings[r]; })
        .filter(function (b) { return !b.deleted && !AD.isCancelled(b) && b.steps.visit && !b.steps.send; })
        .sort(function (a, b) { return a.date < b.date ? -1 : 1; }).map(function (b) { return b.ref; });
      draft = AD.draftEmail(refs, { to: adState.settings.financeTo, signOff: adState.settings.signOff });
      render();
    } else if (act === "draft-close") {
      draft = null;
      render();
    } else if (act === "draft-copy") {
      var body = draft ? draft.subject + "\n\n" + draft.body : "";
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(body).then(function () { el.textContent = "Copied"; });
    }
  }

  function onChange(e) {
    var el = e.target;
    if (!el.getAttribute || !root.contains(el)) return;
    var act = el.getAttribute("data-ct");
    var now = new Date();
    if (act === "step") {
      var ref = el.getAttribute("data-ref");
      var step = el.getAttribute("data-step");
      var checked = el.checked;
      persist("ad", function (s) { return AD.setStep(s, ref, step, checked, today(), now); });
    } else if (act === "covered") {
      var ref2 = el.getAttribute("data-ref");
      var on = el.checked;
      persist("ad", function (s) { return AD.setCovered(s, ref2, on, now); });
    }
  }

  function onSubmit(e) {
    var form = e.target.closest("[data-ct-form]");
    if (!form || !root.contains(form)) return;
    e.preventDefault();
    var kind = form.getAttribute("data-ct-form");
    var f = form.elements;
    var now = new Date();
    if (kind === "away") {
      var res = SC.addAway(shiftState, { kind: f.kind.value, from: f.from.value, to: f.to.value || f.from.value }, now);
      msg.shift = res.error || "";
      if (res.error) { render(); return; }
      var awayInput = { kind: f.kind.value, from: f.from.value, to: f.to.value || f.from.value };
      form.reset();
      persist("shift", function (s) { return SC.addAway(s, awayInput, now).state; });
    } else if (kind === "booking") {
      var input = { ref: f.ref.value, date: f.date.value, time: f.time.value };
      var duty = AD.onDuty(dayRecord(input.date));
      input.covered = duty.who === "cover";
      var check = AD.addBooking(adState, input, now);
      msg.ad = check.error || "";
      if (check.error) { render(); return; }
      form.reset();
      persist("ad", function (s) { return AD.addBooking(s, input, now).state; });
    } else if (kind === "settings") {
      var settingsInput = { financeTo: f.to.value, signOff: f.sign.value };
      var r = AD.setSettings(adState, settingsInput);
      msg.ad = r.error || "";
      if (r.error) { render(); return; }
      persist("ad", function (s) { return AD.setSettings(s, settingsInput).state; });
    }
  }

  function mount(el) {
    if (!el || root) return;
    el.innerHTML = '<div id="clinicToolsRoot" class="ct"></div>';
    root = el.firstChild;
    root.addEventListener("click", onClick);
    root.addEventListener("change", onChange);
    root.addEventListener("submit", onSubmit);
    root.addEventListener("toggle", function (e) {
      if (e.target && e.target.id && Object.prototype.hasOwnProperty.call(open, e.target.id)) open[e.target.id] = e.target.open;
    }, true);
    render();
    loadRemoteOnce("shift");
    loadRemoteOnce("ad");
    loadCalendar();
  }

  window.ClinicTools = { mount: mount };
})();
