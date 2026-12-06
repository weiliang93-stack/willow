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
        const items = list.filter((e) => e.date === date && (WORK_KINDS.has(e.kind) || e.kind === "away" || e.kind === "off" || e.kind === "badminton"));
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

  // If today falls inside a multi-day "away" block, return the full span
  // so the week hero can show the trip instead of jumping to the next shift.
  function currentAway(events, today) {
    const list = normalizeEvents(events).filter((e) => e.kind === "away").sort((a, b) => a.date.localeCompare(b.date));
    const todayEvent = list.find((e) => e.date === today);
    if (!todayEvent) return null;
    const dates = new Set(list.filter((e) => e.label === todayEvent.label).map((e) => e.date));
    let start = today;
    let end = today;
    while (dates.has(addDays(start, -1))) start = addDays(start, -1);
    while (dates.has(addDays(end, 1))) end = addDays(end, 1);
    return { label: todayEvent.label, start, end };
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

  // Recovery card: reshapes the snapshot stored at health.recovery. The
  // snapshot holds daily points per metric: sleep [{date, hours, score}],
  // rhr [{date, bpm}], hrv [{date, ms}]. Nothing is estimated: a metric with
  // no points is "not available", and a window with no points has no average.
  const RECOVERY_METRICS = [
    { key: "sleepHours", label: "Sleep", unit: "h", list: "sleep", field: "hours", digits: 1 },
    { key: "sleepScore", label: "Sleep score", unit: "", list: "sleep", field: "score", digits: 0 },
    { key: "rhr", label: "Resting HR", unit: " bpm", list: "rhr", field: "bpm", digits: 0 },
    { key: "hrv", label: "HRV", unit: " ms", list: "hrv", field: "ms", digits: 0 },
  ];

  function roundTo(n, digits) {
    const f = Math.pow(10, digits);
    return Math.round(n * f) / f;
  }

  function recoveryPoints(recovery, metric) {
    const list = recovery && Array.isArray(recovery[metric.list]) ? recovery[metric.list] : [];
    const byDate = new Map();
    for (const p of list) {
      if (!p || !isISODate(p.date)) continue;
      const v = p[metric.field];
      if (typeof v !== "number" || !isFinite(v) || (metric.field === "hours" && v <= 0)) continue;
      byDate.set(p.date, v);
    }
    return [...byDate.entries()].map(([date, value]) => ({ date, value })).sort((a, b) => a.date.localeCompare(b.date));
  }

  function windowAverage(points, today, days, digits) {
    const from = addDays(today, -(days - 1));
    const inside = points.filter((p) => p.date >= from && p.date <= today);
    if (!inside.length) return { avg: null, n: 0, from, to: today };
    const sum = inside.reduce((a, p) => a + p.value, 0);
    return { avg: roundTo(sum / inside.length, digits), n: inside.length, from, to: today };
  }

  function recoveryView(recovery, today) {
    if (!recovery || typeof recovery !== "object" || Array.isArray(recovery)) return null;
    const metrics = RECOVERY_METRICS.map((m) => {
      const points = recoveryPoints(recovery, m);
      const last = points.length ? points[points.length - 1] : null;
      const w7 = windowAverage(points, today, 7, m.digits);
      const w30 = windowAverage(points, today, 30, m.digits);
      const trend = w7.avg != null && w30.avg != null && w7.n > 0 && w30.n > 0 ? roundTo(w7.avg - w30.avg, m.digits) : null;
      return {
        key: m.key,
        label: m.label,
        unit: m.unit,
        available: !!last,
        latest: last ? { date: last.date, value: last.value, daysAgo: diffDays(last.date, today) } : null,
        w7,
        w30,
        trend,
        series: points.slice(-30),
      };
    });
    const dates = metrics.filter((m) => m.latest).map((m) => m.latest.date);
    return {
      source: typeof recovery.source === "string" ? recovery.source : "",
      syncedAt: typeof recovery.syncedAt === "string" ? recovery.syncedAt : "",
      newest: dates.length ? dates.sort()[dates.length - 1] : null,
      metrics,
      anyData: metrics.some((m) => m.available),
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

  // ---- Renewals --------------------------------------------------------
  // Dates only. Amounts, policy numbers and document numbers are never read.
  function renewalsView(personal, family, today) {
    const items = [];
    const add = (id, title, date, source, sub) => {
      if (!isISODate(date)) return;
      items.push({ id, title, date, source, sub: sub || "", days: diffDays(today, date) });
    };
    const policies = family && family.insurance && Array.isArray(family.insurance.policies) ? family.insurance.policies : [];
    for (const [i, p] of policies.entries()) {
      if (!p || p.person !== "Wei Liang" || String(p.status || "active").toLowerCase() !== "active") continue;
      add(`ins-${i}`, p.name, p.nextDue, "insurance", [p.category, p.frequency].filter(Boolean).join(" · "));
    }
    const mine = personal && Array.isArray(personal.renewals) ? personal.renewals : [];
    for (const r of mine) {
      if (!r) continue;
      add(r.id, r.title, r.date, "personal", r.notes || "");
      const item = items[items.length - 1];
      if (item && item.id === r.id && isISODate(r.date)) {
        item.action = typeof r.action === "string" ? r.action.trim() : "";
        item.auto = r.auto === true;
      }
    }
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

  // ---- Week briefing ---------------------------------------------------
  // Mirrors the 07:00 brief: what needs him first, then today in time order.
  // Built only from what the hub already has: the calendar events, Today's
  // tasks and the renewals in this row. Nothing here is a separate list.
  const NEEDS_RENEWAL_DAYS = 30;
  function briefingView(input) {
    const { events, tasks, renewals, today } = input || {};
    const needs = [];
    const view = renewalsView({ renewals: Array.isArray(renewals) ? renewals : [] }, null, today);
    for (const r of view.past.concat(view.soon)) {
      if (r.auto && r.days >= 0) continue;
      if (r.days > NEEDS_RENEWAL_DAYS) continue;
      needs.push({ kind: "renewal", id: r.id, title: r.title, action: r.action || "", date: r.date, days: r.days });
    }
    const weeks = workWeeks(events, today);
    const days = weeks.reduce((all, w) => all.concat(w.days), []);
    const todayDay = days.find((d) => d.date === today);
    const tomorrowDay = days.find((d) => d.date === addDays(today, 1));
    for (const d of [todayDay, tomorrowDay]) {
      if (!d) continue;
      const clashes = d.items.filter((e) => e.clash);
      if (clashes.length) needs.push({ kind: "clash", date: d.date, labels: clashes.map((e) => e.label) });
    }
    let taskLine = null;
    if (tasks && tasks.status === "ready") {
      const open = (tasks.items || []).filter((t) => !t.done);
      const overdue = open.filter((t) => t.overdueDays > 0).length;
      if (open.length) taskLine = { kind: "tasks", open: open.length, overdue };
    }
    if (taskLine) needs.push(taskLine);
    const todayItems = todayDay
      ? todayDay.items.slice().sort((a, b) => {
          if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
          return String(a.start || "").localeCompare(String(b.start || ""));
        })
      : [];
    const upcoming = view.soon.concat(view.later).filter((r) => !needs.some((n) => n.kind === "renewal" && n.id === r.id));
    return { needs, today: todayItems, renewals: view, upcoming };
  }

  // ---- Labs ------------------------------------------------------------
  // health.labs = { recheck: { date, note }, markers: [{ name, unit, results: [{ date, value }] }] }
  function labsView(labs, today) {
    const src = labs && typeof labs === "object" ? labs : {};
    const recheck = src.recheck && isISODate(src.recheck.date)
      ? { date: src.recheck.date, note: String(src.recheck.note || ""), days: diffDays(today, src.recheck.date) }
      : null;
    const markers = (Array.isArray(src.markers) ? src.markers : [])
      .filter((m) => m && typeof m.name === "string" && m.name.trim())
      .map((m) => {
        const series = (Array.isArray(m.results) ? m.results : [])
          .filter((r) => r && isISODate(r.date) && Number.isFinite(Number(r.value)) && r.value !== "" && r.value !== null)
          .map((r) => ({ date: r.date, value: Number(r.value) }))
          .sort((a, b) => a.date.localeCompare(b.date));
        const latest = series[series.length - 1] || null;
        const prev = series.length > 1 ? series[series.length - 2] : null;
        const change = latest && prev ? roundTo(latest.value - prev.value, 2) : null;
        return { name: m.name.trim(), unit: typeof m.unit === "string" ? m.unit : "", series, latest, prev, change };
      })
      .filter((m) => m.series.length);
    return { recheck, markers };
  }

  // Meal tally entry point on Health: only inside the diary's tally window.
  const MEAL_TALLY_WINDOW = { start: "2026-12-14", end: "2027-01-04" };
  function mealTallyOn(today) {
    return isISODate(today) && today >= MEAL_TALLY_WINDOW.start && today <= MEAL_TALLY_WINDOW.end;
  }

  // Which tab to open from the value saved on the phone. Tabs that were
  // removed land on a valid one ("renewals" was removed; "budget" is the
  // expense tracker tab again). Anything unknown falls back to the first tab.
  const RETIRED_TABS = { renewals: "week" };
  function resolveTab(saved, tabs) {
    const mapped = typeof saved === "string" && Object.prototype.hasOwnProperty.call(RETIRED_TABS, saved) ? RETIRED_TABS[saved] : saved;
    return tabs.includes(mapped) ? mapped : tabs[0];
  }

  return {
    TZ,
    MAIN_LIFTS,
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
    currentAway,
    realScans,
    scanSummary,
    recoveryView,
    strengthView,
    trainingDays,
    renewalsView,
    briefingView,
    labsView,
    MEAL_TALLY_WINDOW,
    mealTallyOn,
    resolveTab,
  };
});
