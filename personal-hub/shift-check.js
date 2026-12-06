// Telemed shift check: pure logic, no network, no DOM. Every "today" is the
// Asia/Singapore calendar day. Nothing here is real personal data: the only
// fixed dates are Singapore's public holidays (MOM's published list) and the
// Parkway contract window already described in CLAUDE.md. Trips, no-work days
// and the owner's own away entries all arrive as arguments.
//
// Rules mirror the locum-tm-income skill (PROJECT / CONFIRM modes):
//   - Inspire Medical day (any weekday, weekends included): WC TM 4h only.
//   - Other weekday, not away: WC TM and FHG TM, 5h each (08:00-13:00).
//   - Other weekday, away: nothing. Weekends otherwise: nothing.
//   - Away = overseas "<place> trip", "no work", Singapore public holiday, or
//     an away day the owner added by hand (S4K closed, staycation, ...).
//     A genuine Inspire Medical event on the same date wins.
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ShiftCheck = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  const TZ = "Asia/Singapore";
  const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const MONTHS_SHORT = MONTHS.map((m) => m.slice(0, 3));

  // Singapore public holidays, observed dates (MOM list; a holiday on a
  // Sunday moves to the Monday). Public information, not personal data.
  const HOLIDAYS = {
    "2026-01-01": "New Year's Day",
    "2026-02-17": "Chinese New Year",
    "2026-02-18": "Chinese New Year",
    "2026-03-21": "Hari Raya Puasa",
    "2026-04-03": "Good Friday",
    "2026-05-01": "Labour Day",
    "2026-05-27": "Hari Raya Haji",
    "2026-06-01": "Vesak Day (observed)",
    "2026-08-10": "National Day (observed)",
    "2026-11-09": "Deepavali (observed)",
    "2026-12-25": "Christmas Day",
    "2027-01-01": "New Year's Day",
    "2027-02-06": "Chinese New Year",
    "2027-02-07": "Chinese New Year",
    "2027-02-08": "Chinese New Year (observed)",
    "2027-03-10": "Hari Raya Puasa",
    "2027-03-26": "Good Friday",
    "2027-05-01": "Labour Day",
    "2027-05-17": "Hari Raya Haji",
    "2027-05-20": "Vesak Day",
    "2027-08-09": "National Day",
    "2027-10-28": "Deepavali",
    "2027-12-25": "Christmas Day",
  };

  // Parkway Shenton: fixed Mon and Fri 12:00-14:00, 4 Jan to 30 Jun 2027
  // (same rule as pshRosteredFor in script.js). Assumed available unless told.
  const PARKWAY = { from: "2027-01-04", to: "2027-06-30", days: [1, 5], label: "Parkway Shenton", hours: "12-2pm" };

  // Parkway asks for 3 to 4 weeks' notice. A warning opens 28 days ahead and
  // the deadline is 21 days ahead.
  const WARN = { openDays: 28, deadlineDays: 21 };

  // Away reasons the owner may add by hand. A fixed list, so nothing free-typed
  // is ever stored.
  const MANUAL_AWAY_KINDS = [
    { id: "s4k", label: "S4K closed" },
    { id: "staycation", label: "Staycation" },
    { id: "trip", label: "Trip" },
    { id: "nowork", label: "No work" },
    { id: "leave", label: "Leave" },
    { id: "other", label: "Other" },
    // An override, not an away reason: dates the calendar says are away but he
    // is not (a trip cancelled, a leave day he works). Cancels calendar-derived
    // away for those dates only; hand-added away days still count.
    { id: "here", label: "Not away (override)" },
  ];

  // Away days the personal-calendar function derives by itself (S4K closed,
  // leave, Singapore hotel stays, own "OVERSEAS" on the roster): the reason
  // each one counts as and the label it shows.
  const AUTO_AWAY = {
    overseas: { reason: "trip", label: "Overseas (roster)" },
    leave: { reason: "manual", label: "Leave" },
    s4k: { reason: "manual", label: "S4K closed" },
    staycation: { reason: "manual", label: "Staycation" },
  };

  const ISO = /^\d{4}-\d{2}-\d{2}$/;
  function isISO(s) {
    if (typeof s !== "string" || !ISO.test(s)) return false;
    const d = parse(s);
    return !Number.isNaN(d.getTime()) && iso(d) === s;
  }
  function parse(s) {
    const [y, m, d] = s.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  }
  function iso(d) {
    return d.toISOString().slice(0, 10);
  }
  function addDays(s, n) {
    const d = parse(s);
    d.setUTCDate(d.getUTCDate() + n);
    return iso(d);
  }
  function diffDays(a, b) {
    return Math.round((parse(b).getTime() - parse(a).getTime()) / 86400000);
  }
  function weekday(s) {
    return parse(s).getUTCDay();
  }
  function todayISO(now) {
    return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now || new Date());
  }
  function monthKey(s) {
    return s.slice(0, 7);
  }
  function monthEnd(key) {
    const [y, m] = key.split("-").map(Number);
    return iso(new Date(Date.UTC(y, m, 0)));
  }
  function monthLabel(key) {
    const [y, m] = key.split("-").map(Number);
    return `${MONTHS[m - 1]} ${y}`;
  }
  function fmtDate(s) {
    const [, m, d] = s.split("-").map(Number);
    return `${WEEKDAYS[weekday(s)]} ${d} ${MONTHS_SHORT[m - 1]}`;
  }
  function fmtRange(a, b) {
    return a === b ? fmtDate(a) : `${fmtDate(a)} to ${fmtDate(b)}`;
  }

  // The current month and the next (count - 1), as { key, first, last }.
  function monthsFrom(today, count) {
    const out = [];
    let [y, m] = today.split("-").map(Number);
    for (let i = 0; i < count; i += 1) {
      const key = `${y}-${String(m).padStart(2, "0")}`;
      out.push({ key, first: `${key}-01`, last: monthEnd(key) });
      m += 1;
      if (m > 12) { m = 1; y += 1; }
    }
    return out;
  }

  // personal-calendar reads 28 days per call; these are the `from` dates that
  // cover first..last.
  function calendarWindows(first, last) {
    const out = [];
    for (let from = first; from <= last; from = addDays(from, 28)) out.push(from);
    return out;
  }

  // ---- hand-added away days (the only stored part of the shift check) ----

  function emptyState() {
    // parkwayTold: told on this date by hand. parkwayAt: when that date was
    // last ticked or unticked by hand (so an undo survives a merge).
    // parkwayEmail: written by the clinic-auto function when a Sent email to
    // Parkway names the date; this file only reads it.
    return { version: 1, away: [], parkwayTold: {}, parkwayAt: {}, parkwayEmail: {} };
  }

  function cleanAway(raw) {
    if (!raw || typeof raw !== "object") return null;
    const kind = MANUAL_AWAY_KINDS.find((k) => k.id === raw.kind);
    if (!kind || !isISO(raw.from) || !isISO(raw.to) || raw.to < raw.from) return null;
    if (typeof raw.id !== "string" || !/^[a-z0-9-]{4,40}$/.test(raw.id)) return null;
    const out = { id: raw.id, kind: kind.id, from: raw.from, to: raw.to, updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : "" };
    if (raw.deleted === true) out.deleted = true;
    return out;
  }

  // Keeps only the known fields, so a corrupt or foreign row can never put
  // anything else on the page or back into storage.
  function normalizeState(raw) {
    const out = emptyState();
    if (!raw || typeof raw !== "object") return out;
    for (const a of Array.isArray(raw.away) ? raw.away : []) {
      const c = cleanAway(a);
      if (c) out.away.push(c);
    }
    const told = raw.parkwayTold && typeof raw.parkwayTold === "object" ? raw.parkwayTold : {};
    for (const date of Object.keys(told)) {
      if (isISO(date) && isISO(told[date])) out.parkwayTold[date] = told[date];
    }
    const at = raw.parkwayAt && typeof raw.parkwayAt === "object" ? raw.parkwayAt : {};
    for (const date of Object.keys(at)) {
      if (isISO(date) && typeof at[date] === "string" && at[date]) out.parkwayAt[date] = at[date].slice(0, 40);
    }
    const em = raw.parkwayEmail && typeof raw.parkwayEmail === "object" ? raw.parkwayEmail : {};
    for (const date of Object.keys(em)) {
      if (isISO(date) && isISO(em[date])) out.parkwayEmail[date] = em[date];
    }
    return out;
  }

  function newerOf(a, b) {
    return (b.updatedAt || "") > (a.updatedAt || "") ? b : a;
  }

  // Per-record merge by updatedAt (deletions are tombstones), so two devices
  // never overwrite each other's whole list.
  function mergeStates(local, remote) {
    const a = normalizeState(local);
    const b = normalizeState(remote);
    const byId = new Map();
    for (const rec of [...a.away, ...b.away]) {
      const prev = byId.get(rec.id);
      byId.set(rec.id, prev ? newerOf(prev, rec) : rec);
    }
    const out = emptyState();
    out.away = [...byId.values()].sort((x, y) => (x.from + x.id < y.from + y.id ? -1 : 1));
    // Per date, the side whose hand action is newer wins (an untick is a
    // newer action with no parkwayTold entry). Without stamps, union.
    for (const date of new Set([...Object.keys(a.parkwayTold), ...Object.keys(b.parkwayTold), ...Object.keys(a.parkwayAt), ...Object.keys(b.parkwayAt)])) {
      const x = a.parkwayTold[date];
      const y = b.parkwayTold[date];
      const ax = a.parkwayAt[date] || "";
      const ay = b.parkwayAt[date] || "";
      if (ax === ay) {
        const v = x && y ? (x > y ? x : y) : x || y;
        if (v) out.parkwayTold[date] = v;
        if (ax) out.parkwayAt[date] = ax;
      } else {
        const win = ay > ax ? { t: y, at: ay } : { t: x, at: ax };
        if (win.t) out.parkwayTold[date] = win.t;
        out.parkwayAt[date] = win.at;
      }
    }
    for (const date of new Set([...Object.keys(a.parkwayEmail), ...Object.keys(b.parkwayEmail)])) {
      const x = a.parkwayEmail[date];
      const y = b.parkwayEmail[date];
      out.parkwayEmail[date] = x && y ? (x > y ? x : y) : x || y;
    }
    return out;
  }

  function newId(now) {
    return "a" + now.getTime().toString(36) + Math.floor(Math.random() * 1296).toString(36).padStart(2, "0");
  }

  function addAway(state, input, now) {
    const s = normalizeState(state);
    const rec = cleanAway({ id: newId(now), kind: input.kind, from: input.from, to: input.to || input.from, updatedAt: now.toISOString() });
    if (!rec) return { state: s, error: "Pick a type and a valid date range." };
    s.away.push(rec);
    return { state: s, id: rec.id };
  }

  function removeAway(state, id, now) {
    const s = normalizeState(state);
    s.away = s.away.map((a) => (a.id === id ? { ...a, deleted: true, updatedAt: now.toISOString() } : a));
    return s;
  }

  function markTold(state, dates, today, told, now) {
    const s = normalizeState(state);
    for (const d of dates) {
      if (!isISO(d)) continue;
      s.parkwayAt[d] = now.toISOString();
      if (told) s.parkwayTold[d] = today;
      else delete s.parkwayTold[d];
    }
    return s;
  }

  // ---- day classification -------------------------------------------------

  function awayLabel(kindId) {
    const k = MANUAL_AWAY_KINDS.find((x) => x.id === kindId);
    return k ? k.label : "Away";
  }

  // events: personal-calendar work events ({ date, kind, allDay, start, end, label, id }).
  // Returns { "YYYY-MM-DD": info } for every date from first to last.
  function buildDays(first, last, input) {
    const events = (input && input.events) || [];
    const manualAll = ((input && input.manualAway) || []).filter((a) => !a.deleted);
    const manual = manualAll.filter((a) => a.kind !== "here");
    const here = manualAll.filter((a) => a.kind === "here");
    const auto = new Map();
    for (const a of (input && input.autoAway) || []) {
      if (a && isISO(a.date) && AUTO_AWAY[a.kind]) auto.set(a.date, a.kind);
    }
    const duty = new Map();
    for (const r of (input && input.roster) || []) {
      if (r && isISO(r.date) && ["doctor", "locum", "needed", "closed", "unclear"].includes(r.kind)) {
        duty.set(r.date, { kind: r.kind, name: typeof r.name === "string" ? r.name.slice(0, 60) : "" });
      }
    }
    const byDate = new Map();
    const seen = new Set();
    for (const e of events) {
      if (!e || !isISO(e.date)) continue;
      const key = `${e.id || ""}|${e.date}|${e.kind}|${e.start || ""}`;
      if (e.id && seen.has(key)) continue;
      seen.add(key);
      if (!byDate.has(e.date)) byDate.set(e.date, []);
      byDate.get(e.date).push(e);
    }
    const days = {};
    for (let date = first; date <= last; date = addDays(date, 1)) {
      const evs = byDate.get(date) || [];
      const reasons = [];
      const labels = [];
      const overridden = here.some((a) => date >= a.from && date <= a.to);
      if (!overridden) {
        for (const e of evs) {
          if (e.kind === "away") { reasons.push("trip"); labels.push(e.label || "Trip"); }
          if (e.kind === "off") { reasons.push("nowork"); labels.push("No work"); }
        }
        const ak = auto.get(date);
        if (ak) { reasons.push(AUTO_AWAY[ak].reason); labels.push(AUTO_AWAY[ak].label); }
      }
      for (const a of manual) {
        if (date >= a.from && date <= a.to) {
          reasons.push(a.kind === "trip" ? "trip" : a.kind === "nowork" ? "nowork" : "manual");
          labels.push(awayLabel(a.kind));
        }
      }
      const holiday = HOLIDAYS[date] || null;
      const inspire = evs.some((e) => e.kind === "clinic");
      const dow = weekday(date);
      const wcEvents = evs.filter((e) => e.kind === "tm-wc");
      const fhgEvents = evs.filter((e) => e.kind === "tm-fhg");
      // "Away" for the TM projection also counts a public holiday.
      const awayAny = reasons.length > 0 || !!holiday;
      days[date] = {
        date,
        dow,
        weekend: dow === 0 || dow === 6,
        inspire,
        reasons: [...new Set(reasons)],
        labels: [...new Set(labels)],
        holiday,
        away: awayAny && !inspire,
        // Away from the owner's own point of view (not a public holiday):
        // used for Parkway and Air Doctor cover.
        unavailable: reasons.includes("trip") || reasons.includes("manual") || (reasons.includes("nowork") && !inspire),
        conflicts: [
          ...(inspire && reasons.includes("nowork") ? ["inspire-and-no-work"] : []),
          ...(inspire && (reasons.includes("trip") || reasons.includes("manual")) ? ["inspire-in-away"] : []),
        ],
        wcEvents,
        fhgEvents,
        // Who the clinic roster says is on duty (null when the roster calendar
        // is not connected or has nothing for the date).
        duty: duty.get(date) || null,
      };
    }
    return days;
  }

  function projectDay(info) {
    if (info.inspire) return { wc: 1, wcKind: "inspire", fhg: 0 };
    if (info.weekend || info.away) return { wc: 0, wcKind: null, fhg: 0 };
    return { wc: 1, wcKind: "std", fhg: 1 };
  }

  function isStandardSlot(e) {
    if (!e.start && !e.end) return true;
    return e.start === "08:00" && e.end === "13:00";
  }

  // What the calendar already confirms for a day.
  function confirmedDay(info) {
    const out = { wcStd: 0, wcInspire: 0, wcOther: 0, fhg: 0, fhgOther: 0, fhgOnInspire: false };
    if (info.wcEvents.length) {
      if (info.inspire) out.wcInspire = 1;
      else if (info.wcEvents.some(isStandardSlot)) out.wcStd = 1;
      out.wcOther = info.wcEvents.filter((e) => !info.inspire && !isStandardSlot(e)).length;
    }
    if (info.fhgEvents.length) {
      if (info.inspire) out.fhgOnInspire = true;
      else if (info.fhgEvents.some(isStandardSlot)) out.fhg = 1;
      out.fhgOther = info.fhgEvents.filter((e) => !info.inspire && !isStandardSlot(e)).length;
    }
    return out;
  }

  function listDates(dates, max) {
    const shown = dates.slice(0, max || 6).map(fmtDate).join(", ");
    return dates.length > (max || 6) ? `${shown} +${dates.length - (max || 6)} more` : shown;
  }

  function monthCheck(month, days) {
    const proj = { wcStd: 0, wcInspire: 0, fhg: 0 };
    const conf = { wcStd: 0, wcInspire: 0, wcOther: 0, fhg: 0, fhgOther: 0 };
    const projWc = [];
    const projFhg = [];
    const confWc = [];
    const confFhg = [];
    const flags = [];
    let inspireDays = 0;
    for (let date = month.first; date <= month.last; date = addDays(date, 1)) {
      const info = days[date];
      if (!info) continue;
      const p = projectDay(info);
      if (info.inspire) inspireDays += 1;
      if (p.wcKind === "std") proj.wcStd += 1;
      if (p.wcKind === "inspire") proj.wcInspire += 1;
      proj.fhg += p.fhg;
      if (p.wc) projWc.push(date);
      if (p.fhg) projFhg.push(date);
      const c = confirmedDay(info);
      conf.wcStd += c.wcStd;
      conf.wcInspire += c.wcInspire;
      conf.wcOther += c.wcOther;
      conf.fhg += c.fhg;
      conf.fhgOther += c.fhgOther;
      if (c.wcStd || c.wcInspire || c.wcOther) confWc.push(date);
      if (c.fhg || c.fhgOther) confFhg.push(date);
      if (c.fhgOnInspire) flags.push({ level: "stop", text: `FHG TM event on an Inspire day (${fmtDate(date)}). Ask before counting it.` });
      if (info.conflicts.includes("inspire-and-no-work")) flags.push({ level: "warn", text: `Inspire Medical and NO WORK on the same day (${fmtDate(date)}). Inspire wins; check it.` });
      if ((c.wcStd || c.wcInspire || c.wcOther || c.fhg || c.fhgOther) && info.away) {
        flags.push({ level: "warn", text: `Shift confirmed on an away day (${fmtDate(date)}: ${info.labels.concat(info.holiday ? [info.holiday] : []).join(", ")}).` });
      }
    }
    const confirmedAny = confWc.length + confFhg.length > 0;
    if (inspireDays === 0) flags.push({ level: "warn", text: "No INSPIRE MEDICAL events this month, so the roster may not be entered yet." });
    if (confirmedAny) {
      // Mirrors CONFIRM mode: FHG standard count should equal WC standard count.
      if (conf.fhg !== conf.wcStd) {
        const wcSet = new Set(confWc);
        const fhgSet = new Set(confFhg);
        const onlyFhg = confFhg.filter((d) => !wcSet.has(d));
        const onlyWc = confWc.filter((d) => !fhgSet.has(d) && !(days[d] && days[d].inspire));
        const bits = [];
        if (onlyFhg.length) bits.push(`FHG only: ${listDates(onlyFhg)}`);
        if (onlyWc.length) bits.push(`WC only: ${listDates(onlyWc)}`);
        flags.push({ level: "warn", text: `FHG ${conf.fhg} and WC standard ${conf.wcStd} differ, so a job may have fallen through.${bits.length ? " " + bits.join("; ") : ""}` });
      }
      const missingWc = projWc.filter((d) => !confWc.includes(d));
      const extraWc = confWc.filter((d) => !projWc.includes(d));
      const missingFhg = projFhg.filter((d) => !confFhg.includes(d));
      const extraFhg = confFhg.filter((d) => !projFhg.includes(d));
      if (missingWc.length) flags.push({ level: "info", text: `WhiteCoat projected but not confirmed: ${listDates(missingWc)}.` });
      if (extraWc.length) flags.push({ level: "info", text: `WhiteCoat confirmed but not projected: ${listDates(extraWc)}.` });
      if (missingFhg.length) flags.push({ level: "info", text: `Fullerton projected but not confirmed: ${listDates(missingFhg)}.` });
      if (extraFhg.length) flags.push({ level: "info", text: `Fullerton confirmed but not projected: ${listDates(extraFhg)}.` });
      if (conf.wcOther) flags.push({ level: "info", text: `${conf.wcOther} WhiteCoat slot(s) outside 8am-1pm.` });
      if (conf.fhgOther) flags.push({ level: "info", text: `${conf.fhgOther} Fullerton slot(s) outside 8am-1pm.` });
    }
    const hasProblem = flags.some((f) => f.level !== "info");
    const hasDiff = flags.some((f) => f.level === "info" && /projected but not|confirmed but not/.test(f.text));
    let status;
    if (!confirmedAny) status = "unconfirmed";
    else if (hasProblem) status = "mismatch";
    else if (hasDiff) status = "differs";
    else status = "match";
    return {
      key: month.key,
      label: monthLabel(month.key),
      projected: { wc: proj.wcStd + proj.wcInspire, wcStd: proj.wcStd, wcInspire: proj.wcInspire, fhg: proj.fhg },
      confirmed: { wc: conf.wcStd + conf.wcInspire + conf.wcOther, wcStd: conf.wcStd, wcInspire: conf.wcInspire, wcOther: conf.wcOther, fhg: conf.fhg + conf.fhgOther },
      confirmedAny,
      status,
      flags,
    };
  }

  // ---- away blocks, warnings, Parkway --------------------------------------

  function leadStatus(startISO, endISO, today) {
    if (endISO < today) return "past";
    if (startISO <= today) return "now";
    const lead = diffDays(today, startISO);
    if (lead > WARN.openDays) return "later";
    if (lead >= WARN.deadlineDays) return "due";
    return "late";
  }

  // Runs of consecutive away days (trip, no work, hand-added) that are not
  // over yet. A public holiday alone is not a block. Inspire days inside a
  // block are listed because the clinic then needs cover.
  function awayBlocks(days, today) {
    const dates = Object.keys(days).sort();
    const blocks = [];
    let cur = null;
    for (const date of dates) {
      const info = days[date];
      const isAway = info.reasons.length > 0;
      if (isAway && date >= today) {
        if (cur && addDays(cur.end, 1) === date) {
          cur.end = date;
        } else {
          cur = { start: date, end: date, dates: [] };
          blocks.push(cur);
        }
        cur.dates.push(date);
      } else {
        cur = null;
      }
    }
    return blocks
      .map((b) => {
        const labels = [...new Set(b.dates.flatMap((d) => days[d].labels))];
        return {
          start: b.start,
          end: b.end,
          label: labels.join(" + "),
          nDays: b.dates.length,
          inspireDates: b.dates.filter((d) => days[d].inspire),
          // For those Inspire days: what the roster says about cover (or null).
          inspireCover: b.dates.filter((d) => days[d].inspire).map((d) => ({ date: d, duty: days[d].duty })),
          status: leadStatus(b.start, b.end, today),
          daysUntil: Math.max(0, diffDays(today, b.start)),
          warnFrom: addDays(b.start, -WARN.openDays),
          deadline: addDays(b.start, -WARN.deadlineDays),
        };
      })
      .filter((b) => b.status !== "past");
  }

  function isParkwayDate(date) {
    return date >= PARKWAY.from && date <= PARKWAY.to && PARKWAY.days.includes(weekday(date));
  }

  // Parkway assumes the owner is available. A Parkway shift on a day he is
  // away becomes a "tell Parkway" action; one on a public holiday becomes a
  // "confirm" item (he may be free, the clinic may be shut).
  function parkwayActions(days, today, told, email, stamps) {
    const toldMap = told || {};
    const emailMap = email || {};
    const atMap = stamps || {};
    const out = [];
    for (const date of Object.keys(days).sort()) {
      if (date < today || !isParkwayDate(date)) continue;
      const info = days[date];
      let action = null;
      if (info.unavailable) action = "tell";
      else if (info.holiday && !info.inspire) action = "confirm";
      if (!action) continue;
      out.push({
        date,
        action,
        reason: (info.labels.length ? info.labels : [info.holiday]).filter(Boolean).join(", "),
        // A hand tick or untick wins; otherwise an email to Parkway that named
        // the date counts as told.
        told: action === "tell" && (atMap[date] ? !!toldMap[date] : !!(toldMap[date] || emailMap[date])),
        toldBy: action !== "tell" ? "" : atMap[date] || toldMap[date] ? (toldMap[date] ? "you" : "") : emailMap[date] ? "email" : "",
        toldOn: toldMap[date] || emailMap[date] || "",
        status: leadStatus(date, date, today),
        openFrom: addDays(date, -WARN.openDays),
        deadline: addDays(date, -WARN.deadlineDays),
      });
    }
    return out;
  }

  // Everything the shift check card shows, from one calendar read.
  function shiftCheck(input) {
    const today = input.today;
    const months = monthsFrom(today, input.months || 3);
    const first = months[0].first;
    const last = months[months.length - 1].last;
    const days = buildDays(first, last, { events: input.events, roster: input.roster, autoAway: input.autoAway, manualAway: input.state ? normalizeState(input.state).away : [] });
    const state = normalizeState(input.state);
    return {
      today,
      days,
      months: months.map((m) => monthCheck(m, days)),
      away: awayBlocks(days, today),
      parkway: parkwayActions(days, today, state.parkwayTold, state.parkwayEmail, state.parkwayAt),
    };
  }

  return {
    TZ,
    HOLIDAYS,
    PARKWAY,
    WARN,
    MANUAL_AWAY_KINDS,
    AUTO_AWAY,
    isISO,
    addDays,
    diffDays,
    weekday,
    todayISO,
    monthKey,
    monthEnd,
    monthLabel,
    monthsFrom,
    calendarWindows,
    fmtDate,
    fmtRange,
    emptyState,
    normalizeState,
    mergeStates,
    addAway,
    removeAway,
    markTold,
    buildDays,
    projectDay,
    confirmedDay,
    monthCheck,
    awayBlocks,
    isParkwayDate,
    parkwayActions,
    shiftCheck,
  };
});
