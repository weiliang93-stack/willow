// Pure helpers for Wei Liang's Personal Hub. No network, no DOM.
// Every "today" is the Asia/Singapore calendar day. Nothing here invents
// a figure: views only reshape what the caller passes in.
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.PersonalHubLogic = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  const TZ = "Asia/Singapore";
  const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const MAIN_LIFTS = ["Squat", "Deadlift", "Overhead Press", "Bent Over Row", "Lat Pulldown", "Incline Bench Press"];
  const BUSINESSES = [
    { id: "inspire", label: "Inspire Medical", words: ["inspire", "clinic", "healthier sg", "hsg", "plato"] },
    { id: "medilist", label: "GP MediList", words: ["medilist", "medi list", "gp list"] },
    { id: "admindoctor", label: "The Admin Doctor", words: ["admin doctor", "admindoctor", "tad "] },
  ];

  function sgToday(now) {
    return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" })
      .format(now instanceof Date ? now : new Date());
  }

  function parseISO(iso) {
    const [y, m, d] = String(iso).split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  }

  function isoOf(date) {
    return date.toISOString().slice(0, 10);
  }

  function isISODate(value) {
    return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
  }

  function addDays(iso, n) {
    const dt = parseISO(iso);
    dt.setUTCDate(dt.getUTCDate() + n);
    return isoOf(dt);
  }

  function diffDays(fromIso, toIso) {
    return Math.round((parseISO(toIso).getTime() - parseISO(fromIso).getTime()) / 86400000);
  }

  function weekStart(iso) {
    return addDays(iso, -((parseISO(iso).getUTCDay() + 6) % 7));
  }

  function formatDayMonth(iso) {
    const dt = parseISO(iso);
    return `${dt.getUTCDate()} ${MONTHS_SHORT[dt.getUTCMonth()]}`;
  }

  function formatDayMonthYear(iso) {
    const dt = parseISO(iso);
    return `${dt.getUTCDate()} ${MONTHS_SHORT[dt.getUTCMonth()]} ${dt.getUTCFullYear()}`;
  }

  function formatWeekday(iso) {
    return WEEKDAYS[parseISO(iso).getUTCDay()];
  }

  function formatWeekSpan(start) {
    const end = addDays(start, 6);
    const a = parseISO(start);
    const b = parseISO(end);
    if (a.getUTCMonth() === b.getUTCMonth()) return `${a.getUTCDate()}–${b.getUTCDate()} ${MONTHS_SHORT[b.getUTCMonth()]}`;
    return `${formatDayMonth(start)} – ${formatDayMonth(end)}`;
  }

  function relativeDays(days) {
    if (days === 0) return "today";
    if (days === 1) return "tomorrow";
    if (days === -1) return "yesterday";
    if (days < 0) return `${Math.abs(days)} days ago`;
    if (days < 60) return `in ${days} days`;
    const months = Math.round(days / 30.4);
    if (months < 24) return `in ${months} months`;
    return `in ${Math.round(days / 365.25)} years`;
  }

  function safeUrl(value) {
    try {
      const url = new URL(String(value || ""));
      return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
    } catch (err) {
      return "";
    }
  }

  // ---- Work week -------------------------------------------------------
  // Mirrors supabase/functions/personal-calendar/classify.ts so a stored
  // snapshot and the live function agree. Unknown titles return null and
  // are never shown, so private appointments do not reach the page.
  function classifyEvent(title, allDay) {
    const t = String(title || "").trim();
    const low = t.toLowerCase();
    if (!t) return null;
    if (/no work/.test(low)) return { kind: "off", label: "No work" };
    if (/badminton/.test(low) || /^game at\b/.test(low)) return { kind: "badminton", label: t };
    if (allDay && /\btrip\b/.test(low)) return { kind: "away", label: t.replace(/\s+/g, " ") };
    const tele = /\btm\b|tele/.test(low);
    if (tele && (/\bwc\b/.test(low) || /white\s*coat/.test(low))) return { kind: "tm-wc", label: "WhiteCoat TM" };
    if (tele && /\bfhg\b/.test(low)) return { kind: "tm-fhg", label: "FHG TM" };
    if (/emedicus|locum/.test(low) || /\bfhg\b/.test(low)) return { kind: "locum", label: "FHG locum" };
    if (/inspire/.test(low)) {
      if (/cover/.test(low)) return { kind: "cover", label: "Inspire cover" };
      if (allDay || /^inspire\b/.test(low)) return { kind: "clinic", label: "Inspire Medical Clinic" };
      return { kind: "meeting", label: "Inspire meeting" };
    }
    if (/clinic meeting/.test(low)) return { kind: "meeting", label: "Clinic meeting" };
    return null;
  }

  const WORK_KINDS = new Set(["clinic", "locum", "tm-wc", "tm-fhg", "cover", "meeting"]);
  const SHIFT_KINDS = new Set(["clinic", "locum", "tm-wc", "tm-fhg"]);

  function toMinutes(hhmm) {
    if (!/^\d{2}:\d{2}$/.test(String(hhmm || ""))) return null;
    const [h, m] = hhmm.split(":").map(Number);
    return h * 60 + m;
  }

  // WhiteCoat TM and FHG TM running side by side is his normal setup, not
  // a clash. Any other two timed shifts that overlap on the same day are.
  function isClash(a, b) {
    if (a.date !== b.date) return false;
    if (!SHIFT_KINDS.has(a.kind) || !SHIFT_KINDS.has(b.kind)) return false;
    const pair = new Set([a.kind, b.kind]);
    if (pair.has("tm-wc") && pair.has("tm-fhg") && pair.size === 2) return false;
    const as = toMinutes(a.start);
    const ae = toMinutes(a.end);
    const bs = toMinutes(b.start);
    const be = toMinutes(b.end);
    if (as == null || ae == null || bs == null || be == null) return false;
    return as < be && bs < ae;
  }

  function normalizeEvents(events) {
    const out = [];
    for (const raw of Array.isArray(events) ? events : []) {
      if (!raw || !isISODate(raw.date)) continue;
      const cls = raw.kind ? { kind: raw.kind, label: raw.label || raw.title || "" } : classifyEvent(raw.title, raw.allDay);
      if (!cls) continue;
      out.push({
        id: String(raw.id || `${raw.date}-${cls.kind}-${raw.start || ""}`),
        date: raw.date,
        start: raw.allDay ? null : raw.start || null,
        end: raw.allDay ? null : raw.end || null,
        allDay: Boolean(raw.allDay),
        kind: cls.kind,
        label: cls.label,
      });
    }
    out.sort((a, b) => (a.date + (a.start || "00:00")).localeCompare(b.date + (b.start || "00:00")));
    return out;
  }

  function workWeeks(events, today) {
    const list = normalizeEvents(events);
    const start = weekStart(today);
    const weeks = [0, 1].map((w) => {
      const from = addDays(start, w * 7);
      const days = [];
      for (let i = 0; i < 7; i += 1) {
        const date = addDays(from, i);
        const items = list.filter((e) => e.date === date && (WORK_KINDS.has(e.kind) || e.kind === "away" || e.kind === "off"));
        for (const item of items) item.clash = items.some((other) => other !== item && isClash(item, other));
        days.push({ date, items, isToday: date === today, isPast: date < today });
      }
      const shifts = days.reduce((n, d) => n + d.items.filter((e) => SHIFT_KINDS.has(e.kind)).length, 0);
      const clashes = days.reduce((n, d) => n + d.items.filter((e) => e.clash).length, 0);
      return { start: from, label: w === 0 ? "This week" : "Next week", span: formatWeekSpan(from), days, shifts, clashes };
    });
    return weeks;
  }

  function nextShift(events, today) {
    return normalizeEvents(events).find((e) => SHIFT_KINDS.has(e.kind) && e.date >= today) || null;
  }

  // ---- Health ----------------------------------------------------------
  // Only rows with weight, body fat and lean mass are real scale scans.
  function realScans(scans) {
    return (Array.isArray(scans) ? scans : [])
      .filter((s) => s && isISODate(s.date) && [s.weightKg, s.bodyFatPct, s.leanKg].every((v) => typeof v === "number" && isFinite(v)))
      .map((s) => ({ ...s, fatKg: Math.round((s.weightKg - s.leanKg) * 10) / 10 }))
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  function scanSummary(scans, today) {
    const list = realScans(scans);
    if (!list.length) return null;
    const latest = list[list.length - 1];
    const prev = list.length > 1 ? list[list.length - 2] : null;
    const delta = (key) => (prev ? Math.round((latest[key] - prev[key]) * 10) / 10 : null);
    return {
      latest,
      prev,
      count: list.length,
      daysSince: diffDays(latest.date, today),
      deltas: { weightKg: delta("weightKg"), bodyFatPct: delta("bodyFatPct"), leanKg: delta("leanKg"), fatKg: delta("fatKg") },
      series: list.slice(-8),
    };
  }

  // Reads the training app's own log (one row per set) without changing it.
  function strengthView(log, today, lifts) {
    const names = Array.isArray(lifts) && lifts.length ? lifts : MAIN_LIFTS;
    const byLift = new Map(names.map((n) => [n.toLowerCase(), new Map()]));
    for (const row of Array.isArray(log) ? log : []) {
      if (!row || !isISODate(row.date)) continue;
      const days = byLift.get(String(row.exercise || "").trim().toLowerCase());
      if (!days) continue;
      const kg = Number(row.weight);
      if (!isFinite(kg) || kg <= 0) continue;
      days.set(row.date, Math.max(days.get(row.date) || 0, kg));
    }
    return names.map((name) => {
      const days = [...byLift.get(name.toLowerCase()).entries()].sort((a, b) => a[0].localeCompare(b[0]));
      if (!days.length) return { name, latest: null, sessions: 0, history: [] };
      const [latestDate, latestKg] = days[days.length - 1];
      const cutoff = addDays(latestDate, -28);
      const older = days.filter(([d]) => d <= cutoff);
      const base = older.length ? older[older.length - 1] : days[0];
      return {
        name,
        latest: { date: latestDate, kg: latestKg, daysAgo: diffDays(latestDate, today) },
        base: { date: base[0], kg: base[1] },
        change: Math.round((latestKg - base[1]) * 10) / 10,
        sessions: days.length,
        history: days.slice(-8).map(([date, kg]) => ({ date, kg })),
      };
    });
  }

  function trainingDays(log, today, days) {
    const from = addDays(today, -(days - 1));
    const set = new Set();
    for (const row of Array.isArray(log) ? log : []) {
      if (row && isISODate(row.date) && row.date >= from && row.date <= today) set.add(row.date);
    }
    return set.size;
  }

  // ---- Tasks -----------------------------------------------------------
  function taskGroup(task, overrides, habitTitles) {
    const title = String((task && task.title) || "").trim();
    const key = title.toLowerCase();
    const map = overrides && typeof overrides === "object" ? overrides : {};
    if (map[title]) return map[title];
    if ((habitTitles || []).some((h) => String(h).trim().toLowerCase() === key)) return "habit";
    const hay = ` ${key} ${String(task.notesTag || "").toLowerCase()} `;
    for (const biz of BUSINESSES) if (biz.words.some((w) => hay.includes(w))) return biz.id;
    return "personal";
  }

  function groupTasks(snapshot, today) {
    const tasks = (snapshot && Array.isArray(snapshot.items) ? snapshot.items : []).filter((t) => t && t.title && !t.done);
    const overrides = (snapshot && snapshot.overrides) || {};
    const habits = (snapshot && snapshot.habitTitles) || [];
    const groups = {};
    for (const id of ["inspire", "medilist", "admindoctor", "personal", "habit"]) groups[id] = [];
    for (const task of tasks) {
      const id = taskGroup(task, overrides, habits);
      (groups[id] || groups.personal).push({
        ...task,
        overdue: isISODate(task.due) && task.due < today,
        dueToday: task.due === today,
      });
    }
    for (const id of Object.keys(groups)) {
      groups[id].sort((a, b) => String(a.due || "9999").localeCompare(String(b.due || "9999")) || a.title.localeCompare(b.title));
    }
    return groups;
  }

  // ---- Renewals --------------------------------------------------------
  // Dates only. Amounts, policy numbers and document numbers are never read.
  function renewalsView(personal, family, today) {
    const items = [];
    const add = (id, title, date, source, sub) => {
      if (!isISODate(date)) return;
      items.push({ id, title, date, source, sub: sub || "", days: diffDays(today, date) });
    };
    const car = family && family.car;
    if (car) {
      add("car-coe", "COE expiry", car.coeExpiry, "car", car.model || "Car");
      if (car.roadTax) add("car-roadtax", "Road tax", car.roadTax.end, "car", "Renew before this date");
      if (car.insurance) add("car-insurance", "Car insurance", car.insurance.end, "car", car.insurance.insurer || "");
    }
    const policies = family && family.insurance && Array.isArray(family.insurance.policies) ? family.insurance.policies : [];
    for (const [i, p] of policies.entries()) {
      if (!p || p.person !== "Wei Liang" || String(p.status || "active").toLowerCase() !== "active") continue;
      add(`ins-${i}`, p.name, p.nextDue, "insurance", [p.category, p.frequency].filter(Boolean).join(" · "));
    }
    const mine = personal && Array.isArray(personal.renewals) ? personal.renewals : [];
    for (const r of mine) if (r) add(r.id, r.title, r.date, "personal", r.notes || "");
    items.sort((a, b) => a.date.localeCompare(b.date));
    const undated = [];
    for (const r of mine) if (r && !isISODate(r.date)) undated.push({ ...r, source: "personal" });
    for (const p of policies) {
      if (p && p.person === "Wei Liang" && String(p.status || "active").toLowerCase() === "active" && !isISODate(p.nextDue)) {
        undated.push({ id: `ins-${p.name}`, title: p.name, source: "insurance" });
      }
    }
    return {
      past: items.filter((x) => x.days < 0),
      soon: items.filter((x) => x.days >= 0 && x.days <= 60),
      later: items.filter((x) => x.days > 60),
      undated,
    };
  }

  // ---- Badminton -------------------------------------------------------
  function badmintonView(state, events, today) {
    const b = (state && state.badminton) || {};
    const needed = Number.isInteger(b.needed) ? b.needed : 3;
    const confirmed = Array.isArray(b.confirmed) ? b.confirmed.filter(Boolean) : [];
    const pending = Array.isArray(b.pending) ? b.pending.filter(Boolean) : [];
    const games = normalizeEvents(events).filter((e) => e.kind === "badminton");
    const nextCal = games.find((g) => g.date >= today) || null;
    const game = b.next && isISODate(b.next.date) && b.next.date >= today ? b.next : null;
    const last = b.last && isISODate(b.last.date) ? b.last : null;
    let status = "none";
    if (game) status = confirmed.length >= needed ? "full" : "chasing";
    return {
      status,
      game,
      calendarGame: nextCal,
      last,
      needed,
      confirmed,
      pending,
      missing: Math.max(0, needed - confirmed.length),
    };
  }

  function habitsView(snapshot, today) {
    const groups = groupTasks(snapshot, today);
    return groups.habit;
  }

  return {
    TZ,
    MAIN_LIFTS,
    BUSINESSES,
    sgToday,
    parseISO,
    isoOf,
    isISODate,
    addDays,
    diffDays,
    weekStart,
    formatDayMonth,
    formatDayMonthYear,
    formatWeekday,
    formatWeekSpan,
    relativeDays,
    safeUrl,
    classifyEvent,
    isClash,
    normalizeEvents,
    workWeeks,
    nextShift,
    realScans,
    scanSummary,
    strengthView,
    trainingDays,
    taskGroup,
    groupTasks,
    renewalsView,
    badmintonView,
    habitsView,
  };
});
