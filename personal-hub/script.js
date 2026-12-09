// Wei Liang's Personal Hub. Same sign-in, sync and save rules as the
// family hub: read fresh before every write, write only "personalhub",
// pause edits if the row could not be read. Training and calendar data are
// read-only here. Diary, Workout and Budget tabs iframe the existing apps;
// this file never reads or writes their app_state rows (Health still reads
// "training" only). The Work tab hosts clinic-tools.js, which owns the
// "clinicshift" and "airdoctor" rows; this file never touches those either. The Money tab is the read-only summary cards plus Sync
// now and reads only this app's own row. The Renewals tab and the Week tab's
// Needs-you card are gone; `state.renewals` is still kept in the row so a
// whole-state save never drops the key. invokeFunction returns
// { ok, data }; unwrap data the same way the family hub does.
const L = window.PersonalHubLogic;
const M = window.PersonalHubMoney;
const TK = window.PersonalHubTasks;
const SEED = window.PERSONAL_HUB_SEED;
const APP = "personalhub";
const LOCAL_KEY = "personalhub.cache";
const TAB_KEY = "personalhub.activeTab";
const TABS = ["week", "work", "health", "diary", "workout", "money", "budget", "docs"];
const EMBED_TABS = {
  diary: { src: "../diary-app/", title: "Diary" },
  workout: { src: "../training-app/", title: "Workout log" },
  budget: { src: "../expense-tracker/", title: "Budget tracker" },
};
const FAMILY_HUB_URL = "../family-hub/";
const TRAINING_URL = "../training-app/";
const CALENDAR_URL = "https://calendar.google.com";

const ui = { tab: "week" };
let state = null;
let currentUser = null;
let editsPaused = false;
let seededThisSession = false;
let saveChain = Promise.resolve();
let trainingLog = null;
let readStatus = { training: "loading" };
// Today's tasks (Week tab): Google Tasks due today or overdue, via the
// personalhub-tasks Edge Function. UI state lives here so repaints keep ticks.
let tasks = { status: "loading", items: [], busy: {}, msg: "", at: 0 };
let calEvents = [];
let calStatus = "loading";
let toastTimer = 0;
const editor = { mode: "", id: "" };

function esc(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function uid() {
  return `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

function clone(value) {
  return typeof structuredClone === "function" ? structuredClone(value) : JSON.parse(JSON.stringify(value));
}

function today() {
  return L.sgToday(new Date());
}

function flash(message) {
  const el = document.getElementById("toast");
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 4600);
}

function loadLocal() {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    return null;
  }
}

function persistLocal() {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(state));
  } catch (err) {
    /* storage can be refused; the cloud copy is the one that matters */
  }
}

function normalize(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  if (!s.version) s.version = 1;
  if (!s.owner || typeof s.owner !== "object") s.owner = clone(SEED.owner);
  if (!s.workSnapshot || typeof s.workSnapshot !== "object") s.workSnapshot = clone(SEED.workSnapshot);
  if (!Array.isArray(s.workSnapshot.events)) s.workSnapshot.events = [];
  if (!s.health || typeof s.health !== "object") s.health = clone(SEED.health);
  if (!Array.isArray(s.health.scans)) s.health.scans = [];
  if (s.money != null && (typeof s.money !== "object" || Array.isArray(s.money))) delete s.money;
  if (s.health.recovery != null && (typeof s.health.recovery !== "object" || Array.isArray(s.health.recovery))) delete s.health.recovery;
  if (s.health.bp != null && !Array.isArray(s.health.bp)) delete s.health.bp;
  if (s.health.ankle != null && (typeof s.health.ankle !== "object" || Array.isArray(s.health.ankle))) delete s.health.ankle;
  if (!Array.isArray(s.renewals)) s.renewals = clone(SEED.renewals);
  if (!Array.isArray(s.docs)) s.docs = [];
  s.docs = s.docs.filter((d) => d && d.id !== "d-car" && !/\bcar\b/i.test(`${d.title || ""} ${d.subtitle || ""}`));
  // Habits and the badminton lineup were removed; drop leftover keys so a
  // later save does not write them back.
  delete s.tasks;
  delete s.badminton;
  return s;
}

function readAccessToken() {
  try {
    const key = Object.keys(localStorage).find((name) => name.startsWith("sb-") && name.endsWith("-auth-token"));
    if (!key) return "";
    const parsed = JSON.parse(localStorage.getItem(key) || "null");
    return (parsed && (parsed.access_token || (parsed.currentSession && parsed.currentSession.access_token))) || "";
  } catch (err) {
    return "";
  }
}

// A failed pullState looks like "no row". Confirm before seeding.
async function confirmNoRow() {
  const token = readAccessToken();
  if (!token || typeof SUPABASE_URL !== "string" || typeof SUPABASE_ANON_KEY !== "string") return false;
  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/app_state?app=eq.${APP}&select=app`, {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, Accept: "application/json" },
    });
    if (!response.ok) return false;
    const rows = await response.json();
    return Array.isArray(rows) && rows.length === 0;
  } catch (err) {
    return false;
  }
}

function revealApp() {
  const brand = document.getElementById("gateBrand");
  if (brand) brand.hidden = true;
  const app = document.getElementById("app-content");
  app.hidden = false;
  app.style.display = "";
}

function signedIn() {
  return Boolean(window.SupaSync && SupaSync.configured && currentUser);
}

async function boot(user) {
  currentUser = user || null;
  revealApp();
  ui.tab = L.resolveTab(localStorage.getItem(TAB_KEY), TABS);

  if (!signedIn()) {
    state = normalize(loadLocal() || clone(SEED));
    editsPaused = false;
    calStatus = "signed-out";
    readStatus = { training: "signed-out" };
    tasks = { status: "signed-out", items: [], busy: {}, msg: "", at: 0 };
    render();
    return;
  }

  const remote = await SupaSync.pullState(APP);
  if (remote && remote.state) {
    state = normalize(remote.state);
    editsPaused = false;
    persistLocal();
  } else if (loadLocal()) {
    state = normalize(loadLocal());
    editsPaused = true;
    flash("Couldn't refresh. Showing the last copy on this phone. Edits are paused until a reload works.");
  } else if (await confirmNoRow()) {
    state = normalize(clone(SEED));
    const ok = await SupaSync.pushStateNow(APP, state);
    seededThisSession = Boolean(ok);
    editsPaused = !ok;
    if (ok) persistLocal();
    else flash("Couldn't save the starting hub yet. Edits are paused.");
  } else {
    state = normalize(clone(SEED));
    editsPaused = true;
    flash("Couldn't read the hub, so nothing was saved. Reload to try again.");
  }
  render();
  loadReadOnly();
  loadCalendar();
  loadTasks();
}

async function loadReadOnly() {
  const training = await SupaSync.pullState("training");
  trainingLog = training && training.state && Array.isArray(training.state.log) ? training.state.log : null;
  readStatus = { training: trainingLog ? "ready" : "unavailable" };
  render();
}

async function loadTasks() {
  if (!signedIn()) {
    tasks = { status: "signed-out", items: [], busy: {}, msg: "", at: 0 };
    return;
  }
  const res = await SupaSync.invokeFunction("personalhub-tasks", { action: "list", today: TK.localDay(new Date()) });
  tasks = { ...TK.fromResponse(res), busy: {}, msg: "", at: Date.now() };
  render();
}

async function toggleTask(input) {
  const id = input.dataset.task;
  const listId = input.dataset.list;
  const item = tasks.items.find((t) => t.id === id && t.listId === listId);
  if (!item || tasks.busy[id]) return;
  const done = input.checked;
  item.done = done;
  tasks.busy[id] = true;
  tasks.msg = "";
  render();
  const res = await SupaSync.invokeFunction("personalhub-tasks", { action: done ? "complete" : "reopen", listId, taskId: id, today: TK.localDay(new Date()) });
  delete tasks.busy[id];
  if (!res.ok) {
    item.done = !done;
    tasks.msg = TK.toggleError(res.error);
  }
  render();
}

// Add a task from the card's form. The new task is created in his default
// Google Tasks list by the function, then the list is reloaded so it shows.
async function addTask(form) {
  if (tasks.adding) return;
  const checked = TK.checkNew(form.elements.title.value, form.elements.due.value);
  const draft = { title: form.elements.title.value, due: form.elements.due.value };
  if (!checked.ok) {
    tasks = { ...tasks, draft, msg: checked.error };
    render();
    return;
  }
  tasks = { ...tasks, adding: true, draft, msg: "" };
  render();
  const res = await SupaSync.invokeFunction("personalhub-tasks", { action: "add", title: checked.title, today: TK.localDay(new Date()), ...(checked.due ? { due: checked.due } : {}) });
  if (!res.ok) {
    tasks = { ...tasks, adding: false, draft, msg: TK.addError(res.error) };
    render();
    return;
  }
  const msg = TK.addedText(res, checked.due, tasks.today);
  const list = await SupaSync.invokeFunction("personalhub-tasks", { action: "list", today: TK.localDay(new Date()) });
  const fresh = TK.fromResponse(list);
  tasks = fresh.status === "ready" ? { ...fresh, busy: {}, msg, at: Date.now() } : { ...tasks, adding: false, draft: undefined, msg: `${msg} Refresh to see the list.` };
  render();
}

async function loadCalendar() {
  calStatus = "loading";
  const from = L.weekStart(today());
  const result = await SupaSync.invokeFunction("personal-calendar", { from });
  // invokeFunction returns { ok, data }, matching family-hub/script.js.
  const data = result && result.ok ? result.data : null;
  if (data && data.connected && Array.isArray(data.events)) {
    calEvents = data.events;
    calStatus = "live";
  } else {
    calEvents = [];
    calStatus = data && data.connected === false && data.reason === "not_configured" ? "not-configured" : "unreachable";
  }
  render();
}

function workEvents() {
  if (calStatus === "live") return calEvents;
  return (state && state.workSnapshot && state.workSnapshot.events) || [];
}

function commit(mutator) {
  saveChain = saveChain
    .then(() => commitNow(mutator))
    .catch((err) => {
      console.error(err);
      flash("Couldn't save that change.");
    });
  return saveChain;
}

async function commitNow(mutator) {
  if (!state) return;
  if (editsPaused) {
    flash("Edits are paused until the hub can be read from the cloud.");
    return;
  }
  if (!signedIn()) {
    mutator(state);
    state = normalize(state);
    persistLocal();
    render();
    return;
  }
  const remote = await SupaSync.pullState(APP);
  if ((!remote || !remote.state) && !seededThisSession) {
    flash("Couldn't read the latest copy, so this change was not saved.");
    return;
  }
  const next = normalize(remote && remote.state ? clone(remote.state) : clone(state));
  mutator(next);
  const ok = await SupaSync.pushStateNow(APP, next);
  if (!ok) {
    flash("Couldn't save. Check your connection and try again.");
    return;
  }
  state = normalize(next);
  persistLocal();
  render();
}

// ---- small pieces ------------------------------------------------------
function sectionHead(title, aside, extra) {
  return `<div class="section-head"><h2>${esc(title)}</h2><div class="section-actions">${aside || ""}${extra || ""}</div></div>`;
}

function plusButton(action) {
  return `<button type="button" class="plus" data-add="${esc(action)}" aria-label="Add">+</button>`;
}

function link(href, label) {
  const safe = L.safeUrl(href) || (String(href).startsWith("../") ? href : "");
  if (!safe) return "";
  return `<a class="text-btn" href="${esc(safe)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;
}

function header(title) {
  return `<header class="top">
      <p class="kicker">Personal Hub · <a class="hub-switch" href="${FAMILY_HUB_URL}">Family Hub →</a></p>
      <div class="title-row"><h1>${esc(title)}</h1></div>
    </header>`;
}

function whenBlock(iso, day) {
  const dt = L.parseISO(iso);
  if (iso === day) return `<span class="when"><b>Today</b><small>${L.formatWeekday(iso)}</small></span>`;
  return `<span class="when"><b>${L.formatWeekday(iso)}</b><small>${dt.getUTCDate()}</small></span>`;
}

const KIND_PILL = {
  clinic: ["clinic", "Inspire"],
  cover: ["cover", "Cover"],
  locum: ["locum", "Locum"],
  "tm-wc": ["tm", "WC TM"],
  "tm-fhg": ["tm", "FHG TM"],
  meeting: ["note", "Meeting"],
  away: ["trip", "Away"],
  off: ["note", "Off"],
  badminton: ["trip", "Game"],
};

function timeText(e) {
  if (e.allDay || !e.start) return "All day";
  return e.end ? `${e.start}–${e.end}` : e.start;
}

function calNote() {
  if (calStatus === "live") return `<p class="family-note">Live from your Google Calendar. ${link(CALENDAR_URL, "Open calendar")}</p>`;
  const snap = state.workSnapshot || {};
  const when = snap.syncedAt ? ` Snapshot from ${esc(L.formatDayMonth(String(snap.syncedAt).slice(0, 10)))}.` : "";
  if (calStatus === "loading") return `<p class="family-note">Checking the calendar…${when}</p>`;
  if (calStatus === "signed-out") return `<p class="family-note">Sign in to see shifts.</p>`;
  const why = calStatus === "not-configured" ? "Live calendar not connected yet." : "Couldn't reach the calendar.";
  return `<p class="family-note">${why}${when} ${link(CALENDAR_URL, "Open calendar")}</p>`;
}

// ---- tabs ----------------------------------------------------------------
function shiftLine(next) {
  if (!next) return "No upcoming clinic, locum or TM shift in view.";
  return `${esc(L.formatWeekday(next.date))} ${esc(L.formatDayMonth(next.date))} · ${esc(timeText(next))}`;
}

function todayHtml(items, day) {
  const todayRows = items
    .map((e) => {
      const [cls, label] = KIND_PILL[e.kind] || ["note", "Note"];
      return `<div class="agenda-row">
        <span class="when"><b>${esc(e.allDay || !e.start ? "All day" : e.start)}</b><small>${esc(e.end || "")}</small></span>
        <span class="agenda-copy"><b>${esc(e.label)}</b><small>${esc(timeText(e))}${e.clash ? " · overlaps another shift" : ""}</small></span>
        <span class="pill ${e.clash ? "bill" : cls}">${esc(e.clash ? "Clash" : label)}</span>
      </div>`;
    })
    .join("");
  const body = todayRows ? `<div class="card list-card">${todayRows}</div>` : '<div class="card empty-card">Nothing on the work calendar today.</div>';
  return `${sectionHead("Today", `<span class="aside">${esc(L.formatWeekday(day))} ${esc(L.formatDayMonth(day))} · in time order</span>`)}${body}`;
}

function renderWeek(day) {
  const events = workEvents();
  const todayItems = L.todayAgenda(events, day);
  const weeks = L.workWeeks(events, day);
  const next = L.nextShift(events, day);
  const away = L.currentAway(events, day);
  let hero;
  if (away) {
    const span = away.start === away.end ? esc(L.formatDayMonth(away.start)) : `${esc(L.formatDayMonth(away.start))} – ${esc(L.formatDayMonth(away.end))}`;
    const follow = next ? `Next shift ${shiftLine(next)}` : "No upcoming shift in view after this.";
    hero = `<section class="hero hero-trip">
      <p class="hero-kicker">Away</p>
      <h2>${esc(away.label)}</h2>
      <p>${span}. ${follow}</p>
    </section>`;
  } else {
    hero = `<section class="hero hero-trip">
      <p class="hero-kicker">Next shift</p>
      <h2>${next ? esc(next.label) : "No shifts in view"}</h2>
      <p>${next ? shiftLine(next) : "Nothing on the calendar for these two weeks."}</p>
    </section>`;
  }
  const weekHtml = weeks
    .map((w) => {
      const rows = w.days
        .filter((d) => d.items.length)
        .map((d) =>
          d.items
            .map((e) => {
              const [cls, label] = KIND_PILL[e.kind] || ["note", "Note"];
              return `<div class="agenda-row${d.isPast ? " is-past" : ""}">
                ${whenBlock(d.date, day)}
                <span class="agenda-copy"><b>${esc(e.label)}</b><small>${esc(timeText(e))}${e.clash ? " · overlaps another shift" : ""}</small></span>
                <span class="pill ${e.clash ? "bill" : cls}">${esc(e.clash ? "Clash" : label)}</span>
              </div>`;
            })
            .join("")
        )
        .join("");
      const aside = `<span class="aside">${esc(w.span)} · ${w.shifts} shift${w.shifts === 1 ? "" : "s"}</span>`;
      return `${sectionHead(w.label, aside)}${rows ? `<div class="card list-card">${rows}</div>` : '<div class="card empty-card">No work on the calendar.</div>'}`;
    })
    .join("");
  return `${header("Work week")}${todayHtml(todayItems, day)}${hero}${TK.cardHtml(tasks)}${calNote()}${weekHtml}
    <p class="footnote">WhiteCoat TM and FHG TM side by side is normal and never counts as a clash.</p>`;
}

function spark(points, key, options = {}) {
  const vals = points.map((p) => p[key]);
  if (!vals.length || (vals.length < 2 && !options.labels)) return "";
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const step = vals.length > 1 ? 100 / (vals.length - 1) : 0;
  const d = vals.length > 1
    ? vals.map((v, i) => `${i ? "L" : "M"}${(i * step).toFixed(1)},${(28 - ((v - min) / span) * 24).toFixed(1)}`).join(" ")
    : "";
  const svg = `<svg class="spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">${d ? `<path d="${d}" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke"/>` : ""}</svg>`;
  if (!options.labels) return svg;

  const format = typeof options.format === "function" ? options.format : String;
  const labels = L.sparkLabelPoints(vals, options.labels);
  if (!labels.length) return vals.length > 1 ? svg : "";
  // The labelled chart reserves room above and below the 34px line. Labels
  // are HTML rather than SVG text so preserveAspectRatio="none" cannot
  // stretch the type; first and last labels anchor inward at the edges.
  const pointTop = (y) => 14 + ((28 - y * 24) / 30) * 34;
  const marks = labels.map((p) => {
    const edge = vals.length === 1 ? "" : p.index === 0 ? " is-first" : p.index === vals.length - 1 ? " is-last" : "";
    const top = pointTop(p.y);
    const labelTop = top + (p.side === "below" ? 11 : -11);
    return `<span class="spark-dot" style="left:${p.x.toFixed(1)}%;top:${top.toFixed(1)}px"></span><span class="spark-label${edge}" style="left:${p.x.toFixed(1)}%;top:${labelTop.toFixed(1)}px">${esc(format(p.value))}</span>`;
  }).join("");
  const aria = labels.map((p) => format(p.value)).join(", ");
  return `<div class="spark-wrap" role="img" aria-label="Values: ${esc(aria)}">${svg}${marks}</div>`;
}

function signed(n, unit) {
  if (n == null) return "";
  const s = n > 0 ? `+${n}` : String(n);
  return `${s}${unit}`;
}

function renderRecovery(day) {
  const view = L.recoveryView(state.health.recovery, day);
  if (!view) return '<div class="card empty-card">No recovery snapshot saved yet. Run the refresh in README.md (Recovery).</div>';
  const tiles = view.metrics
    .map((m) => {
      if (!m.available) return `<div class="tile tile-na"><span>${esc(m.label)}</span><b>Not available</b><small>No readings in the snapshot</small></div>`;
      const age = m.latest.daysAgo <= 0 ? "today" : L.relativeDays(-m.latest.daysAgo);
      const stale = m.latest.daysAgo > 3 ? " is-stale" : "";
      const win = (w, label) => (w.n ? `${label} avg ${w.avg}${m.unit} (${w.n})` : `${label}: no readings`);
      const delta = m.trend == null ? "" : ` · 7d vs 30d ${signed(m.trend, m.unit)}`;
      return `<div class="tile${stale}"><span>${esc(m.label)}</span><b>${esc(m.latest.value)}${esc(m.unit)}</b>
        <small>${esc(L.formatDayMonth(m.latest.date))} (${esc(age)})</small>
        <small>${esc(win(m.w7, "7d"))}</small><small>${esc(win(m.w30, "30d") + delta)}</small></div>`;
    })
    .join("");
  const sparks = view.metrics
    .filter((m) => m.series.length > 1)
    .map((m) => `<div class="card spark-card"><span>${esc(m.label)}, last ${m.series.length} readings</span>${spark(m.series, "value", { labels: "extrema", format: (v) => v.toFixed(m.digits) })}</div>`)
    .join("");
  const foot = view.anyData
    ? `Newest reading ${esc(L.formatDayMonthYear(view.newest))}${view.syncedAt ? `, snapshot refreshed ${esc(L.formatDayMonthYear(view.syncedAt.slice(0, 10)))}` : ""}${view.source ? ` from ${esc(view.source)}` : ""}. Averages cover the 7 and 30 days up to today, with the number of readings in brackets; "no readings" means nothing was recorded in that window.`
    : "The snapshot has no readings yet.";
  return `<div class="tile-grid">${tiles}</div>${sparks}<p class="footnote">${foot}</p>`;
}

function renderLabs(day) {
  const view = L.labsView(state.health.labs, day);
  const recheck = view.recheck
    ? `<div class="card list-card"><div class="date-row${view.recheck.days < 0 ? " is-overdue" : ""}">
        <span class="date-title"><b>Lab recheck</b>${view.recheck.note ? `<small>${esc(view.recheck.note)}</small>` : ""}</span>
        <span class="date-when"><b>${esc(L.formatDayMonthYear(view.recheck.date))}</b><small>${esc(view.recheck.days < 0 ? "overdue" : L.relativeDays(view.recheck.days))}</small></span>
      </div></div>`
    : "";
  const markers = view.markers.length
    ? `<div class="card list-card">${view.markers
        .map((m) => {
          const unit = m.unit ? ` ${m.unit}` : "";
          const change = m.prev ? `${signed(m.change, unit)} since ${L.formatDayMonth(m.prev.date)} · ${m.series.length} results` : "One result so far";
          return `<div class="date-row lift-row chart-row">
            <span class="date-title">${esc(m.name)}<small>${esc(change)}</small></span>
            ${spark(m.series, "value", { labels: "all" })}
            <span class="date-when"><b>${esc(m.latest.value)}${esc(unit)}</b><small>${esc(L.formatDayMonthYear(m.latest.date))}</small></span>
          </div>`;
        })
        .join("")}</div>`
    : '<div class="card empty-card">No lab results saved yet. Trends show here once results are added to the hub row (health.labs).</div>';
  return `${recheck}${markers}`;
}

function mealTallyCard(day) {
  if (!L.mealTallyOn(day)) return "";
  return `<div class="card list-card"><div class="date-row">
      <span class="date-title"><b>Meal tally is on</b><small>Until ${esc(L.formatDayMonth(L.MEAL_TALLY_WINDOW.end))}. Log each meal in the Diary.</small></span>
      <button type="button" class="text-btn" data-meal-tally>Open tally</button>
    </div></div>`;
}

function renderBp(day) {
  const view = L.bpView(state.health.bp, day);
  if (!view.latest) return '<div class="card empty-card">No blood pressure readings yet. Tap + to add one.</div>';
  const age = view.latest.daysAgo <= 0 ? "today" : L.relativeDays(-view.latest.daysAgo);
  const tiles = `<div class="tile-grid">
      <div class="tile"><span>Latest</span><b>${view.latest.systolic}/${view.latest.diastolic}</b><small>${esc(L.formatDayMonthYear(view.latest.date))} (${esc(age)})</small></div>
      <div class="tile"><span>Average</span><b>${view.average.systolic}/${view.average.diastolic}</b><small>${view.count} reading${view.count === 1 ? "" : "s"}</small></div>
    </div>`;
  const chart = view.series.length > 1
    ? `<div class="card spark-card"><span>Systolic, last ${view.series.length} readings</span>${spark(view.series, "systolic", { labels: view.series.length <= 6 ? "all" : "extrema", format: (v) => String(Math.round(v)) })}</div>`
    : "";
  return `${tiles}${chart}<p class="footnote">Synced from Apple Health each morning. One reading per date; the + button adds one by hand.</p>`;
}

function renderAnkle(day) {
  const view = L.ankleView(state.health.ankle, day);
  const streak = view.current === 1 ? "1 day" : `${view.current} days`;
  const note = view.doneToday
    ? "Done today. Tap again to undo."
    : view.current > 0
      ? "Not yet today — the streak is still alive."
      : "Tap when today's routine is done.";
  return `<div class="card list-card"><div class="date-row">
      <span class="date-title"><b>${esc(streak)} streak</b><small>${esc(note)} Longest ${view.longest} day${view.longest === 1 ? "" : "s"} · ${view.total} day${view.total === 1 ? "" : "s"} in all.</small></span>
      <button type="button" class="text-btn" data-ankle-toggle aria-pressed="${view.doneToday}">${view.doneToday ? "Done ✓" : "Mark done"}</button>
    </div></div>`;
}

function renderHealth(day) {
  const scan = L.scanSummary(state.health.scans, day);
  const tiles = scan
    ? `<div class="tile-grid">
        <div class="tile"><span>Weight</span><b>${scan.latest.weightKg} kg</b><small>${esc(signed(scan.deltas.weightKg, " kg"))}</small></div>
        <div class="tile"><span>Body fat</span><b>${scan.latest.bodyFatPct}%</b><small>${esc(signed(scan.deltas.bodyFatPct, " pts"))}</small></div>
        <div class="tile"><span>Lean mass</span><b>${scan.latest.leanKg} kg</b><small>${esc(signed(scan.deltas.leanKg, " kg"))}</small></div>
        <div class="tile"><span>Fat mass</span><b>${scan.latest.fatKg} kg</b><small>${esc(signed(scan.deltas.fatKg, " kg"))}</small></div>
      </div>
      <p class="footnote">Latest full scan ${esc(L.formatDayMonthYear(scan.latest.date))} (${esc(L.relativeDays(-scan.daysSince))})${scan.prev ? `, change vs ${esc(L.formatDayMonth(scan.prev.date))}` : ""}. Weight-only entries are left out.</p>`
    : '<div class="card empty-card">No full scale scan saved yet.</div>';
  let strength;
  if (readStatus.training === "ready") {
    const lifts = L.strengthView(trainingLog, day);
    const days28 = L.trainingDays(trainingLog, day, 28);
    strength = `<div class="card list-card">${lifts
      .map((lift) => {
        if (!lift.latest) return `<div class="date-row"><span class="date-title">${esc(lift.name)}<small>No sets logged</small></span></div>`;
        const change = lift.change ? `${signed(lift.change, " kg")} since ${L.formatDayMonth(lift.base.date)}` : `held since ${L.formatDayMonth(lift.base.date)}`;
        return `<div class="date-row lift-row chart-row">
          <span class="date-title">${esc(lift.name)}<small>${esc(change)}</small></span>
          ${spark(lift.history, "kg", { labels: lift.history.length <= 6 ? "all" : "extrema" })}
          <span class="date-when"><b>${lift.latest.kg} kg</b><small>${esc(L.formatDayMonth(lift.latest.date))}</small></span>
        </div>`;
      })
      .join("")}</div>
      <p class="footnote">Top set per day from the training app. ${days28} training days in the last 4 weeks.</p>`;
  } else {
    const msg = { loading: "Loading the training log…", "signed-out": "Sign in to see strength numbers." }[readStatus.training] || "Couldn't read the training log.";
    strength = `<div class="card empty-card">${msg}</div>`;
  }
  const links = [
    link(TRAINING_URL, "Training app"),
    link(state.health.sheetUrl, "Workouts sheet"),
    link(state.health.labSheetUrl, "Lab Results sheet"),
  ].filter(Boolean).join("");
  return `${header("Health")}
    ${mealTallyCard(day)}
    ${sectionHead("Body composition", "", plusButton("scan"))}${tiles}
    ${scan && scan.series.length > 1 ? `<div class="card spark-card"><span>Weight (kg), last ${scan.series.length} scans</span>${spark(scan.series, "weightKg", { labels: "all", format: (v) => v.toFixed(1) })}</div>
    <div class="card spark-card"><span>Body fat %, last ${scan.series.length} scans</span>${spark(scan.series, "bodyFatPct", { labels: "all", format: (v) => v.toFixed(1) })}</div>
    <div class="card spark-card"><span>Lean mass (kg), last ${scan.series.length} scans</span>${spark(scan.series, "leanKg", { labels: "all", format: (v) => v.toFixed(1) })}</div>` : ""}
    ${sectionHead("Blood pressure", '<span class="aside">mmHg</span>', plusButton("bp"))}${renderBp(day)}
    ${sectionHead("Recovery", '<span class="aside">Sleep, resting HR, HRV</span>')}${renderRecovery(day)}
    ${sectionHead("Ankle routine", '<span class="aside">Daily streak</span>')}${renderAnkle(day)}
    ${sectionHead("Strength", '<span class="aside">Main lifts</span>')}${strength}
    ${sectionHead("Labs", '<span class="aside">Trends over time</span>')}${renderLabs(day)}
    ${links ? `<div class="link-row">${links}</div>` : ""}`;
}

// Health's meal tally button: open the Diary tab scrolled to the tally panel.
function openMealTally() {
  const frame = document.getElementById("embed-diary-frame");
  const src = `${EMBED_TABS.diary.src}#meal-tally`;
  if (frame) {
    if (!frame.getAttribute("src")) frame.src = src;
    else {
      try {
        frame.contentWindow.location.hash = "meal-tally";
      } catch (err) {
        frame.src = src;
      }
    }
  }
  ui.tab = "diary";
  render();
  window.scrollTo(0, 0);
}

// Work tab: the Shift check and Air Doctor cards (clinic-tools.js). They keep
// their own state, rows ("clinicshift", "airdoctor") and saves, so this file
// only shows the panel and mounts the cards the first time the tab is opened.
let workMounted = false;

function ensureWork() {
  if (workMounted || !window.ClinicTools) return;
  workMounted = true;
  ClinicTools.mount(document.getElementById("clinicTools"));
}

function isEmbedTab(tab) {
  return Object.prototype.hasOwnProperty.call(EMBED_TABS, tab);
}

function ensureEmbed(tab) {
  const frame = document.getElementById(`embed-${tab}-frame`);
  if (!frame) return;
  if (!frame.getAttribute("src")) frame.src = frame.dataset.src || EMBED_TABS[tab].src;
}

// Sync now (Money tab): UI state lives here so a re-render keeps the spinner
// and the last message. The throttle is also enforced server side.
const SYNC_AT_KEY = "personalhub.moneySyncAt";
let moneySync = { busy: false, kind: "", text: "" };

async function runMoneySync() {
  if (moneySync.busy) return;
  if (!signedIn()) {
    moneySync = { busy: false, kind: "error", text: "Sign in to sync." };
    renderMoneySummary();
    return;
  }
  let last = 0;
  try {
    last = Number(localStorage.getItem(SYNC_AT_KEY)) || 0;
  } catch (err) {
    last = 0;
  }
  const wait = M.syncWait(last, Date.now());
  if (wait) {
    moneySync = { busy: false, kind: "warn", text: `Synced a moment ago. Try again in ${wait} seconds.` };
    renderMoneySummary();
    return;
  }
  try {
    localStorage.setItem(SYNC_AT_KEY, String(Date.now()));
  } catch (err) {
    /* the server enforces the limit anyway */
  }
  moneySync = { busy: true, kind: "", text: "" };
  renderMoneySummary();
  const res = await SupaSync.invokeFunction("personalhub-money-sync", {});
  if (!res.ok) {
    moneySync = { busy: false, kind: "error", text: M.syncError(res.error) };
    renderMoneySummary();
    return;
  }
  const result = M.syncResult(res.data);
  // Adopt only the money key from the fresh row; the rest of the hub is untouched.
  const remote = await SupaSync.pullState(APP);
  if (remote && remote.state && remote.state.money && typeof remote.state.money === "object" && state) {
    state.money = remote.state.money;
    persistLocal();
  } else if (result.kind !== "error") {
    result.kind = "warn";
    result.text += " Reload to see the new numbers.";
  }
  moneySync = { busy: false, kind: result.kind, text: result.text };
  renderMoneySummary();
}

function renderMoney(day) {
  return `${header("Money")}${M.summaryHtml(state.money, day, moneySync)}`;
}

// The Sync now button repaints the page it sits on.
function renderMoneySummary() {
  if (ui.tab === "money") render();
}

function renderDocs() {
  const docs = (state.docs || []).filter((d) => d && d.title && L.safeUrl(d.url));
  const groups = [];
  for (const d of docs) {
    const name = d.group || "Documents";
    let g = groups.find((x) => x.name === name);
    if (!g) { g = { name, items: [] }; groups.push(g); }
    g.items.push(d);
  }
  const body = groups.length ? groups.map((g) => `${sectionHead(g.name)}<div class="card list-card">${g.items.map((d) => `<div class="date-row"><a class="date-title" href="${esc(d.url)}" target="_blank" rel="noopener">${esc(d.title)}${d.subtitle ? `<small>${esc(d.subtitle)}</small>` : ""}</a><button type="button" class="text-btn" data-edit="doc" data-id="${esc(d.id)}" aria-label="Edit ${esc(d.title)}">Edit</button></div>`).join("")}</div>`).join("")
    : '<div class="card empty-card">No documents linked yet.</div>';
  return `${header("Docs")}${sectionHead("Important documents", '<span class="aside">Drive links</span>', plusButton("doc"))}${body}<p class="footnote">Links only — documents stay in Drive.</p>`;
}

function render() {
  const embed = isEmbedTab(ui.tab);
  const work = ui.tab === "work";
  if (!state && !embed && !work) return;
  const stage = document.querySelector(".stage");
  const app = document.getElementById("app-content");
  if (stage) stage.classList.toggle("is-embed", embed);
  if (app) app.classList.toggle("is-embed", embed);
  const main = document.getElementById("main");
  if (main) main.hidden = embed || work;
  const workPanel = document.getElementById("work-panel");
  if (workPanel) workPanel.hidden = !work;
  document.querySelectorAll(".embed-panel").forEach((panel) => {
    const on = embed && panel.dataset.embed === ui.tab;
    panel.hidden = !on;
    panel.classList.toggle("is-on", on);
  });
  if (embed) {
    ensureEmbed(ui.tab);
  } else if (work) {
    ensureWork();
  } else if (state) {
    const day = today();
    const pages = { week: renderWeek, health: renderHealth, money: renderMoney, docs: renderDocs };
    const banner = editsPaused ? '<p class="banner">Edits are paused until the hub can be read. <button type="button" data-action="reload">Reload</button></p>' : "";
    main.innerHTML = banner + pages[ui.tab](day);
  }
  document.querySelectorAll(".tabbar button").forEach((button) => {
    const on = button.dataset.tab === ui.tab;
    button.classList.toggle("is-on", on);
    if (on) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  try {
    localStorage.setItem(TAB_KEY, ui.tab);
  } catch (err) {
    /* ignore */
  }
}

// ---- editing -------------------------------------------------------------
function field(name, type, label, value) {
  const wrap = document.createElement("label");
  wrap.className = "field";
  const span = document.createElement("span");
  span.textContent = label;
  const input = document.createElement("input");
  input.name = name;
  input.type = type;
  input.value = value == null ? "" : String(value);
  if (type === "number") input.step = "0.1";
  wrap.append(span, input);
  return wrap;
}

function openEditor(mode, id) {
  editor.mode = mode;
  editor.id = id || "";
  const fields = document.getElementById("editor-fields");
  fields.innerHTML = "";
  const del = document.getElementById("editor-delete");
  del.hidden = true;
  const title = document.getElementById("editor-title");
  if (mode === "doc") {
    const item = state.docs.find((d) => d.id === id) || { title: "", subtitle: "", url: "", group: "" };
    title.textContent = id ? "Edit link" : "Add a Drive link";
    fields.append(field("title", "text", "Name", item.title), field("group", "text", "Group", item.group || ""), field("subtitle", "text", "Short note", item.subtitle), field("url", "url", "Link", item.url));
    del.hidden = !id;
  } else if (mode === "scan") {
    title.textContent = "Add a full scale scan";
    fields.append(field("date", "date", "Date", today()), field("weightKg", "number", "Weight (kg)", ""), field("bodyFatPct", "number", "Body fat (%)", ""), field("leanKg", "number", "Lean mass (kg)", ""));
  } else if (mode === "bp") {
    title.textContent = "Add a blood pressure reading";
    fields.append(field("date", "date", "Date", today()), field("systolic", "number", "Systolic (top, mmHg)", ""), field("diastolic", "number", "Diastolic (bottom, mmHg)", ""));
  } else {
    return;
  }
  document.getElementById("editor").showModal();
}

function readForm() {
  const data = {};
  for (const el of document.getElementById("editor-fields").querySelectorAll("input, textarea, select")) data[el.name] = el.value.trim();
  return data;
}

function onEditorSubmit(event) {
  event.preventDefault();
  const data = readForm();
  const { mode, id } = editor;
  if (mode === "scan") {
    const scan = { date: data.date, weightKg: Number(data.weightKg), bodyFatPct: Number(data.bodyFatPct), leanKg: Number(data.leanKg) };
    if (!L.realScans([scan]).length || !data.weightKg || !data.bodyFatPct || !data.leanKg) {
      flash("A full scan needs weight, body fat and lean mass.");
      return;
    }
  }
  if (mode === "bp") {
    const checked = L.validateBp(data.date, data.systolic, data.diastolic);
    if (!checked.ok || !data.systolic || !data.diastolic) {
      flash(checked.ok ? "A reading needs both numbers." : checked.error);
      return;
    }
  }
  if (mode === "doc" && data.url && !L.safeUrl(data.url)) {
    flash("That link doesn't look right.");
    return;
  }
  document.getElementById("editor").close();
  commit((draft) => {
    if (mode === "doc") {
      const item = { id: id || uid(), title: data.title || "Link", group: data.group || "Documents", subtitle: data.subtitle, url: data.url };
      const i = draft.docs.findIndex((d) => d.id === id);
      if (i >= 0) draft.docs[i] = item;
      else draft.docs.push(item);
    } else if (mode === "scan") {
      draft.health.scans = draft.health.scans.filter((s) => s.date !== data.date);
      draft.health.scans.push({ date: data.date, weightKg: Number(data.weightKg), bodyFatPct: Number(data.bodyFatPct), leanKg: Number(data.leanKg), source: "hub" });
    } else if (mode === "bp") {
      const entry = L.validateBp(data.date, data.systolic, data.diastolic).entry;
      draft.health.bp = (Array.isArray(draft.health.bp) ? draft.health.bp : []).filter((r) => r.date !== entry.date);
      draft.health.bp.push(entry);
      draft.health.bp.sort((a, b) => a.date.localeCompare(b.date));
    }
  });
}

function onEditorDelete() {
  const { mode, id } = editor;
  document.getElementById("editor").close();
  commit((draft) => {
    if (mode === "doc") draft.docs = draft.docs.filter((d) => d.id !== id);
  });
}

function onClick(event) {
  const tab = event.target.closest(".tabbar button, [data-tab-jump]");
  if (tab) {
    ui.tab = tab.dataset.tab || tab.dataset.tabJump;
    if (ui.tab === "week" && signedIn() && Date.now() - tasks.at > 120000 && tasks.status !== "loading") loadTasks();
    render();
    window.scrollTo(0, 0);
    return;
  }
  if (event.target.closest("[data-meal-tally]")) {
    openMealTally();
    return;
  }
  if (event.target.closest("[data-ankle-toggle]")) {
    const day = today();
    commit((draft) => {
      draft.health.ankle = L.toggleAnkleDay(draft.health.ankle, day);
    });
    return;
  }
  if (event.target.closest('[data-action="tasks-refresh"]')) {
    tasks = { ...tasks, status: "loading" };
    render();
    loadTasks();
    return;
  }
  if (event.target.closest('[data-action="money-sync"]')) {
    runMoneySync();
    return;
  }
  if (event.target.closest('[data-action="reload"]')) {
    window.location.reload();
    return;
  }
  const add = event.target.closest("[data-add]");
  if (add) {
    openEditor(add.dataset.add, "");
    return;
  }
  const edit = event.target.closest("[data-edit]");
  if (edit) openEditor(edit.dataset.edit, edit.dataset.id);
}

document.getElementById("main").addEventListener("click", onClick);
document.getElementById("main").addEventListener("change", (event) => {
  const box = event.target.closest("input[data-task]");
  if (box) toggleTask(box);
});
document.getElementById("main").addEventListener("submit", (event) => {
  const form = event.target.closest("form[data-task-add]");
  if (!form) return;
  event.preventDefault();
  addTask(form);
});
// Coming back to the page (phone unlocked, app resumed) on the Week tab: if the
// card is from an earlier day or more than 2 minutes old, load it again so it
// never shows yesterday's list.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || ui.tab !== "week" || !signedIn() || tasks.status === "loading" || tasks.adding) return;
  if (tasks.today !== TK.localDay(new Date()) || Date.now() - tasks.at > 120000) loadTasks();
});
document.getElementById("tabbar").addEventListener("click", onClick);
document.getElementById("editor-form").addEventListener("submit", onEditorSubmit);
document.getElementById("editor-delete").addEventListener("click", onEditorDelete);
document.getElementById("editor-cancel").addEventListener("click", () => document.getElementById("editor").close());

if (window.SupaSync) {
  SupaSync.mountAuthGate(document.getElementById("authGate"), (user) => boot(user));
} else {
  const gate = document.getElementById("authGate");
  if (gate) gate.hidden = true;
  boot(null);
}

window.PersonalHubApp = { boot, render };
