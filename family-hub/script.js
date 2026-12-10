// Loh Family Hub. Hub edits are saved only to app_state "familyhub",
// and only after a fresh pull. Expense rows are read to render Money
// and are never written from this file.

const L = window.FamilyHubLogic;
const SEED = window.FAMILY_HUB_SEED;
const LOCAL_KEY = "familyhub.cache";
const TAB_KEY = "familyhub.activeTab";
const CHILD_KEY = "familyhub.activeChild";
const TABS = ["home", "calendar", "trips", "money", "anya", "docs"];
const MONEY_URL = "https://weiliang93-stack.github.io/willow/money/";
const HOUSEHOLD_SHEET_URL = "https://docs.google.com/spreadsheets/d/13JBXgENPoin92lAHq7BAHTcvV2YMqEY9a-_wtywoLY0/edit";
const TEOLOH_SHEET_URL = "https://docs.google.com/spreadsheets/d/1JboHp21d8kCjBpLLxrCV0Q1Ok5hgbrSLYlxK3yb4tkY/edit";
const CALENDAR_URL = "https://calendar.google.com";
// WL navy / ZL rose match the calendar palette (--cal-* in style.css).
const MEMBER_COLOR = { wl: "#2c3b4d", zl: "#b94f60", anya: "#d2652e", anna: "#b9837a" };
// Must move together with the ?v= cache-bust in index.html: the
// code-freshness check compares this against the deployed index.
const APP_VERSION = "20261210h";
const BAR_COLORS = ["#6e8f78", "#d07a56", "#6d88a8", "#d2a24e", "#7f9a72", "#b9837a", "#8b7eaa"];
const DOC_ORDER = ["d-car", "d-insurance", "d-home", "d-archive", "d-archive-sheet"];

const ui = { tab: "home", child: "anya", homeDay: null, calWeek: null, calDay: null, calMode: "month", calMonth: null, showCancelled: false, moneyMonth: "last", restockMore: false };
let state = null;
let currentUser = null;
let editsPaused = false;
let saveChain = Promise.resolve();
let savePending = 0;
let lastRefreshMs = 0;
let refreshInFlight = false;
let moneyStatus = "loading";
let expensesState = null;
let autoState = null;
let moneyLoadedAt = null;
let familyEvents = [];
let familyStatus = "loading";
// Google Tasks segments (Family tasks + Shopping), loaded from the
// familyhub-tasks Edge Function. Google Tasks is the store; nothing
// about these lists is kept in the familyhub row.
let tasksStatus = "loading"; // loading | ready | disconnected | unavailable | signed-out
let tasksView = { family: { open: [], completed: [] }, shopping: { open: [], completed: [] } };
let tasksLoaded = false;
let tasksLoading = false;
let tasksBusy = false;
const tasksShowCompleted = { family: false, shopping: false };
const tasksDraft = {
  family: { title: "", due: "", assignee: "Both" },
  shopping: { title: "", due: "", assignee: "Both" },
};
let familyFrom = "";
let familyLoadingFrom = "";
let toastTimer = 0;

const editor = { mode: "", id: "", listId: "", request: null };

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function uid() {
  return `h${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

function clone(value) {
  if (typeof structuredClone === "function") return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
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
    /* private mode can refuse storage; the cloud copy still matters */
  }
}

function normalize(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  if (!s.version) s.version = 1;
  if (!s.family || typeof s.family !== "object") s.family = clone(SEED.family);
  if (!Array.isArray(s.family.members)) s.family.members = clone(SEED.family.members);
  for (const key of ["trips", "keyDates", "recurring", "lists", "docs", "editRequests"]) {
    if (!Array.isArray(s[key])) s[key] = [];
  }
  if (!s.anya || typeof s.anya !== "object") s.anya = {};
  if (!s.anya.born) s.anya.born = SEED.anya.born;
  if (!s.anya.sleep || typeof s.anya.sleep !== "object") s.anya.sleep = clone(SEED.anya.sleep);
  if (!Array.isArray(s.anya.milestones)) s.anya.milestones = [];
  if (!Array.isArray(s.anya.vaccines)) s.anya.vaccines = [];
  if (typeof s.anya.notes !== "string") s.anya.notes = "";
  if (!s.baby2 || typeof s.baby2 !== "object") s.baby2 = { due: SEED.baby2.due, prep: [] };
  if (!s.baby2.due) s.baby2.due = SEED.baby2.due;
  if (!Array.isArray(s.baby2.prep)) s.baby2.prep = [];
  if (!s.tripPrep || typeof s.tripPrep !== "object" || Array.isArray(s.tripPrep)) s.tripPrep = {};
  if (!s.moneyChecklist || typeof s.moneyChecklist !== "object" || Array.isArray(s.moneyChecklist)) s.moneyChecklist = {};
  if (!s.moneyChecklist.months || typeof s.moneyChecklist.months !== "object" || Array.isArray(s.moneyChecklist.months)) s.moneyChecklist.months = {};
  if (!Array.isArray(s.moneyChecklist.settledIds)) s.moneyChecklist.settledIds = [];
  L.normalizeKids(s);
  return s;
}

function activeChildId() {
  const kids = (state && state.kids) || [];
  if (kids.some((kid) => kid.id === ui.child)) return ui.child;
  return kids[0] ? kids[0].id : "anya";
}

function kidOf(draft, id) {
  const kids = (draft && draft.kids) || [];
  return kids.find((kid) => kid && kid.id === (id || activeChildId())) || null;
}

function writeKid(draft, fn) {
  const kid = kidOf(draft);
  if (!kid) return null;
  fn(kid);
  if (kid.id === "anya" && draft.anya) {
    if (kid.bornDate) draft.anya.born = kid.bornDate;
    draft.anya.sleep = kid.sleep;
    draft.anya.milestones = kid.milestones;
    draft.anya.vaccines = kid.vaccines;
    draft.anya.notes = kid.notes || "";
  }
  return kid;
}

function today() {
  return L.sgToday(new Date());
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

// Signed in, but no familyhub row is visible to this account. That
// is either a read failure or a second family member who has not
// been added yet (RLS only shows her own rows until the allow-list
// in shared/familyhub-members.sql is applied). Never seed a blank
// hub for her — that was the sign-up trap. Show the ask-to-be-added
// state instead; the owner's row already exists, so first-time
// seeding is a one-off SQL insert in HANDOVER, not app behaviour.
function showNotAddedGate() {
  const app = document.getElementById("app-content");
  app.hidden = true;
  app.style.display = "none";
  const main = document.getElementById("main");
  if (main) main.replaceChildren();
  const brand = document.getElementById("gateBrand");
  if (brand) brand.hidden = false;
  const gate = document.getElementById("authGate");
  if (gate) {
    gate.hidden = false;
    gate.innerHTML =
      '<div class="auth-box"><h2>Not added yet</h2>' +
      '<p class="auth-hint">This account can\'t see the family hub yet. Ask Wei Liang to add you, then sign in again. ' +
      "Please don't sign up for a new account — that creates an empty hub, not this one.</p>" +
      '<button type="button" id="not-added-reload">Try again</button>' +
      '<button type="button" id="not-added-signout" class="secondary">Sign out</button></div>';
    const btn = gate.querySelector("#not-added-reload");
    if (btn) btn.addEventListener("click", () => location.reload());
    const out = gate.querySelector("#not-added-signout");
    if (out) {
      out.addEventListener("click", async () => {
        clearLocalHub();
        if (window.SupaSync) await SupaSync.signOut();
        location.reload();
      });
    }
  }
}

function showSignedOutGate() {
  const app = document.getElementById("app-content");
  app.hidden = true;
  app.style.display = "none";
  const main = document.getElementById("main");
  if (main) main.replaceChildren();
  const brand = document.getElementById("gateBrand");
  if (brand) brand.hidden = false;
  const gate = document.getElementById("authGate");
  if (gate && !gate.firstElementChild) {
    gate.hidden = false;
    gate.innerHTML = '<div class="auth-box"><h2>Sign in required</h2><p class="auth-hint">The sign-in service did not load. Check your connection and reload.</p></div>';
  }
}

function clearLocalHub() {
  try {
    localStorage.removeItem(LOCAL_KEY);
    localStorage.removeItem(TAB_KEY);
    localStorage.removeItem(CHILD_KEY);
  } catch (err) {
    /* nothing to clear */
  }
}

function revealApp() {
  const brand = document.getElementById("gateBrand");
  if (brand) brand.hidden = true;
  const app = document.getElementById("app-content");
  app.hidden = false;
  app.style.display = "";
}

async function boot(user) {
  currentUser = user || null;
  lastRefreshMs = Date.now();
  // Privacy: a signed-out visitor never gets the hub. The seed and the
  // phone's cached copy are only shown on a device that has signed in
  // before (offline use), and then read-only.
  if (!user && !(readAccessToken() && loadLocal())) {
    showSignedOutGate();
    return;
  }
  revealApp();
  const saved = localStorage.getItem(TAB_KEY);
  if (TABS.includes(saved)) ui.tab = saved;
  const savedChild = localStorage.getItem(CHILD_KEY);
  if (savedChild) ui.child = savedChild === "yuna" ? "anna" : savedChild;
  ui.calWeek = L.weekStart(today());

  if (!window.SupaSync || !SupaSync.configured || !user) {
    state = normalize(loadLocal());
    editsPaused = true;
    moneyStatus = "signed-out";
    familyStatus = "signed-out";
    tasksStatus = "signed-out";
    familyFrom = today();
    persistLocal();
    render();
    return;
  }

  const remote = await SupaSync.pullState("familyhub");
  if (remote && remote.state) {
    state = normalize(remote.state);
    editsPaused = false;
    lastRefreshMs = Date.now();
    persistLocal();
  } else if (loadLocal()) {
    state = normalize(loadLocal());
    editsPaused = true;
    flash("Couldn't refresh the hub. Showing the last copy on this phone. Edits are paused until a reload succeeds.");
  } else {
    // No row visible and no cached copy: not added yet, or the read
    // failed. Either way, never seed a blank hub (see
    // showNotAddedGate). Nothing is written.
    showNotAddedGate();
    return;
  }
  render();
  loadMoney();
  loadFamily(today());
  loadFamilyTasks();
}

async function loadMoney(options) {
  const quiet = Boolean(options && options.quiet);
  if (!window.SupaSync || !SupaSync.configured || !currentUser) {
    moneyStatus = "signed-out";
    expensesState = null;
    autoState = null;
    render();
    return;
  }
  if (!quiet) {
    moneyStatus = "loading";
    render();
  }
  const [expensesRemote, autoRemote] = await Promise.all([
    SupaSync.pullState("expenses"),
    SupaSync.pullState("expenses_automation"),
  ]);
  if (!expensesRemote && !autoRemote) {
    // A quiet refresh that cannot read keeps the figures already on
    // screen rather than blanking them; a first/manual load says so.
    if (quiet && (expensesState || autoState)) return;
    moneyStatus = "unavailable";
    expensesState = null;
    autoState = null;
  } else {
    expensesState = expensesRemote && expensesRemote.state ? expensesRemote.state : null;
    autoState = autoRemote && autoRemote.state ? autoRemote.state : null;
    moneyStatus = "ready";
    moneyLoadedAt = new Date();
  }
  render();
}

function commit(mutator) {
  savePending += 1;
  saveChain = saveChain
    .then(() => commitNow(mutator))
    .catch((err) => {
      console.error(err);
      flash("Couldn't save that change.");
    })
    .finally(() => {
      savePending = Math.max(0, savePending - 1);
    });
  return saveChain;
}

// Conditional write: update the familyhub row only if its
// updated_at is still the one just pulled, so a concurrent edit
// (other phone, a sync RPC landing mid-save) is detected instead
// of silently clobbered. Returns "ok", "conflict" (row moved), or
// "error". Updating by app (not upserting by user) also means a
// second family member on the allow-list writes the shared row,
// not a private copy of her own.
async function pushFamilyHub(next, expectedUpdatedAt) {
  const client = window.SupaSync && SupaSync.getClient ? SupaSync.getClient() : null;
  if (!client || !expectedUpdatedAt) {
    return (await SupaSync.pushStateNow("familyhub", next)) ? "ok" : "error";
  }
  try {
    const { data, error } = await client
      .from("app_state")
      .update({ state: next, updated_at: new Date().toISOString() })
      .eq("app", "familyhub")
      .eq("updated_at", expectedUpdatedAt)
      .select("updated_at");
    if (error) {
      console.error("Family Hub save failed:", error.message);
      return "error";
    }
    return Array.isArray(data) && data.length ? "ok" : "conflict";
  } catch (err) {
    console.error("Family Hub save failed:", err);
    return "error";
  }
}

async function commitNow(mutator) {
  if (!state) return;
  if (editsPaused) {
    flash("Edits are paused until the hub can be read from the cloud.");
    render();
    return;
  }
  if (!window.SupaSync || !SupaSync.configured || !currentUser) {
    mutator(state);
    state = normalize(state);
    persistLocal();
    render();
    return;
  }
  // Pull, apply the one change, conditional-push. On conflict,
  // re-pull and re-apply once — mutators are single small edits,
  // so re-applying on the fresh copy is safe. A second conflict
  // stops with a toast and shows the fresh copy; nothing is
  // silently overwritten either way.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const remote = await SupaSync.pullState("familyhub");
    if (!remote || !remote.state) {
      flash("Couldn't read the latest copy, so this change was not saved.");
      render();
      return;
    }
    const next = normalize(clone(remote.state));
    mutator(next);
    const result = await pushFamilyHub(next, remote.updatedAt);
    if (result === "ok") {
      state = normalize(next);
      persistLocal();
      render();
      return;
    }
    if (result === "error") {
      flash("Couldn't save. Check your connection and try again.");
      render();
      return;
    }
    if (attempt === 1) {
      state = normalize(remote.state);
      persistLocal();
      flash("The hub changed on another device just now, so this edit wasn't saved. Please try again.");
      render();
      return;
    }
  }
}

// New code after a deploy used to need a manual reload. On return,
// fetch the deployed index.html (no-store) and compare its script.js
// cache-bust version with APP_VERSION; reload only when the deployed
// version is strictly newer and nothing is being edited, typed or
// saved. Any failure (offline, parse miss) is silent. APP_VERSION
// and the ?v= in index.html must move together on every deploy.
async function checkForNewCode() {
  try {
    const response = await fetch("index.html", { cache: "no-store", credentials: "same-origin" });
    if (!response.ok) return false;
    const deployed = L.parseScriptVersion(await response.text());
    if (!deployed || L.compareVersions(deployed, APP_VERSION) <= 0) return false;
    if (savePending > 0 || hasUnsavedInput()) return false;
    location.reload();
    return true;
  } catch (err) {
    return false;
  }
}

// Quiet data refresh when the phone comes back to the hub. Skipped
// while editing, typing, or saving, so a re-render never clobbers
// unsaved text; throttled to once per 30 seconds because
// visibilitychange and focus usually fire together on return.
function hasUnsavedInput() {
  const dialog = document.getElementById("editor");
  if (dialog && dialog.open) return true;
  const main = document.getElementById("main");
  if (!main) return false;
  const active = document.activeElement;
  if (
    active &&
    main.contains(active) &&
    /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName) &&
    String(active.value || "").trim()
  ) {
    return true;
  }
  return Array.from(
    main.querySelectorAll(".inline-add input, .family-task-add input[name='title']")
  ).some((input) => String(input.value || "").trim());
}

async function refreshOnReturn() {
  if (document.visibilityState !== "visible") return;
  if (!state || !currentUser || !window.SupaSync || !SupaSync.configured) return;
  if (refreshInFlight || savePending > 0 || hasUnsavedInput()) return;
  if (!L.shouldRefresh(lastRefreshMs, Date.now(), 30000)) return;
  refreshInFlight = true;
  lastRefreshMs = Date.now();
  try {
    if (await checkForNewCode()) return;
    const remote = await SupaSync.pullState("familyhub");
    if (!remote || !remote.state) return; // keep showing current copy, silently
    if (savePending > 0 || hasUnsavedInput()) return;
    state = normalize(remote.state);
    editsPaused = false;
    lastRefreshMs = Date.now();
    persistLocal();
    render();
    loadMoney({ quiet: true });
    loadFamily(today(), { force: true, quiet: true });
    loadFamilyTasks({ force: true, quiet: true });
  } catch (err) {
    // Silent: the copy already on screen stays until the next return.
    console.error(err);
  } finally {
    refreshInFlight = false;
  }
}

function sectionHead(title, aside, extra) {
  return `<div class="section-head"><h2>${esc(title)}</h2><div class="section-actions">${aside || ""}${extra || ""}</div></div>`;
}

function plusButton(action, extra) {
  return `<button type="button" class="plus" data-add="${esc(action)}" ${extra || ""} aria-label="Add">+</button>`;
}

function pencilButton(mode, id, extra) {
  return `<button type="button" class="icon-hit" data-edit="${esc(mode)}" data-id="${esc(id)}" ${extra || ""} aria-label="Edit">${pencilSvg()}</button>`;
}

function pencilSvg() {
  return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4l11-11-4-4L4 16v4Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>';
}

function dotColor(kind) {
  const colors = {
    routine: "#e0a15a",
    clinic: "#2c3b4d",
    cover: "#2c3b4d",
    telemed: "#2c3b4d",
    work: "#2c3b4d",
    out: "#9dbb8f",
    other: "#9dbb8f",
    birthday: "#8a7a5c",
    trip: "#6e9a78",
    home: "#d2a24e",
    bill: "#d07a56",
    renewal: "#6e9a78",
    subscription: "#6d88a8",
    family: "#e0a15a",
    task: "#8a8178",
    professional: "#2c3b4d",
    document: "#8a8178",
    car: "#d07a56",
  };
  return colors[kind] || "#c4b8a8";
}

function weekStrip(start, selected, today) {
  const days = [];
  for (let i = 0; i < 7; i += 1) {
    const iso = L.addDays(start, i);
    const dt = L.parseISO(iso);
    const label = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][i];
    // Same markers as the month grid, so week dots match month
    // dots and agenda pills exactly (cover = hollow ring).
    const markers = L.monthMarkersOn(state, iso, familyEvents, today);
    const dots = markers
      .filter((kind) => kind !== "trip" && kind !== "keydate")
      .slice(0, 4)
      .map((kind) => kind === "wl-cover"
        ? `<i class="marker-ring" style="border-color:${MONTH_MARKERS[kind][0]}"></i>`
        : `<i style="background:${MONTH_MARKERS[kind][0]}"></i>`);
    if (markers.includes("keydate")) dots.push('<b class="marker-star" aria-hidden="true">★</b>');
    days.push(`
      <button type="button" class="day${iso === selected ? " is-selected" : ""}" data-day="${iso}" aria-pressed="${iso === selected}">
        <span class="day-wd">${label}</span>
        <span class="day-num">${dt.getUTCDate()}</span>
        <span class="dots">${dots.join("")}</span>
      </button>`);
  }
  return `<div class="week" role="group" aria-label="Week">${days.join("")}</div>`;
}


// Month view markers (simplified 10 Dec 2026): four dot colours
// max — WL working navy (cover-only hollow ring), WL off/out light
// green, ZL rose, together/Family amber. Trip is the green wash,
// key date a star, childcare no marker. Labels feed the legend
// and each cell's aria-label, so markers are never colour-only.
const MONTH_MARKERS = {
  "wl-work": ["#2c3b4d", "WL working"],
  "wl-cover": ["#2c3b4d", "WL cover standby"],
  "wl-free": ["#9dbb8f", "WL off / out"],
  zl: ["#b94f60", "Zhen Ling"],
  together: ["#e0a15a", "Together / Family"],
  trip: ["#e7f1e4", "Trip"],
  keydate: ["#8a7a5c", "Key date"],
};

function monthGridHtml(view) {
  const head = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    .map((label) => `<span class="month-wd" aria-hidden="true">${label}</span>`)
    .join("");
  const cells = view.weeks
    .flat()
    .map((cell) => {
      if (!cell) return '<span class="month-blank" aria-hidden="true"></span>';
      const markers = cell.markers.filter((kind) => kind !== "trip" && kind !== "keydate").slice(0, 4);
      const labels = cell.markers.map((kind) => MONTH_MARKERS[kind][1]);
      const aria = `${L.formatWeekdayDayMonth(cell.date)}${cell.isToday ? ", today" : ""}${labels.length ? `: ${labels.join(", ")}` : ""}`;
      const dots = markers
        .map((kind) => kind === "wl-cover"
          ? `<i class="marker-ring" style="border-color:${MONTH_MARKERS[kind][0]}"></i>`
          : `<i style="background:${MONTH_MARKERS[kind][0]}"></i>`)
        .join("") + (cell.markers.includes("keydate") ? '<b class="marker-star" aria-hidden="true">★</b>' : "");
      const classes = [
        "month-day",
        cell.isSelected ? "is-selected" : "",
        cell.isToday ? "is-today" : "",
        cell.markers.includes("trip") ? "has-trip" : "",
      ].filter(Boolean).join(" ");
      return `<button type="button" class="${classes}" data-month-day="${cell.date}" aria-pressed="${cell.isSelected}" aria-label="${esc(aria)}">
        <span class="month-num">${cell.day}</span>
        <span class="dots">${dots}</span>
      </button>`;
    })
    .join("");
  const legend = Object.entries(MONTH_MARKERS)
    .map(([kind, [color, label]]) => kind === "wl-cover"
      ? `<span><i class="marker-ring" style="border-color:${color}"></i>${esc(label)}</span>`
      : kind === "keydate"
        ? `<span><b class="marker-star" aria-hidden="true">★</b>${esc(label)}</span>`
        : kind === "trip"
          ? `<span><i class="marker-wash" style="background:${color}"></i>${esc(label)}</span>`
          : `<span><i style="background:${color}"></i>${esc(label)}</span>`)
    .join("");
  // Honest coverage: synced calendar blocks run about 60 days, so
  // days outside that window show roster/recurring/trips/key dates
  // only — a blank cell there is "not synced", not "free".
  const coverage = !view.scheduleTo
    ? '<p class="month-coverage">Calendar blocks are not synced yet — roster, recurring, trips and key dates only.</p>'
    : view.beyondSchedule || view.beforeSchedule
      ? `<p class="month-coverage">Calendar blocks synced ${esc(L.formatDayMonthYear(view.scheduleFrom))} – ${esc(L.formatDayMonthYear(view.scheduleTo))} — days outside that show roster, recurring, trips and key dates only.</p>`
      : "";
  return `<div class="month-grid" role="group" aria-label="${esc(view.title)}">${head}${cells}</div>
    <div class="month-legend" aria-hidden="true">${legend}</div>
    ${coverage}`;
}

function whenBlock(iso, day) {
  const dt = L.parseISO(iso);
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][dt.getUTCDay()];
  if (iso === day) return `<span class="when"><b>Today</b><small>${wd}</small></span>`;
  return `<span class="when"><b>${wd}</b><small>${dt.getUTCDate()}</small></span>`;
}

function pillFor(event, day) {
  // One colour system: the pill class comes from the same marker
  // kind as the month/week dots (logic.markerKindForEvent), so a
  // navy dot always opens to a navy pill, rose to rose, amber to
  // amber. Only the label stays detailed.
  const marker = L.markerKindForEvent(event);
  const ownerLabel = event.owner || "WL";
  if (marker === "wl-work") return ["owner-wl", event.source === "schedule" ? ownerLabel : event.kind === "clinic" ? "Clinic" : "WL"];
  if (marker === "wl-cover") return ["owner-cover", event.source === "schedule" ? ownerLabel : "Cover"];
  if (marker === "wl-free") return ["owner-free", ownerLabel];
  if (marker === "zl") return ["owner-zl", "ZL"];
  if (marker === "together") return ["family", event.owner === "WL+ZL" ? "WL+ZL" : "Family"];
  if (marker === "trip") return ["trip", "Trip"];
  if (marker === "keydate") {
    if (event.kind === "birthday") return ["keydate", "Birthday"];
    if (event.kind === "bill" || event.kind === "renewal" || event.kind === "subscription") return ["keydate", "Due"];
    return ["keydate", "Key date"];
  }
  if (event.kind === "routine") return ["today", event.date === day ? "Today" : "Drop-off"];
  if (event.kind === "home") return ["home", "Home"];
  if (event.kind === "bill" || event.kind === "renewal" || event.kind === "subscription") return ["bill", "Due"];
  return ["note", "Note"];
}

function agendaCard(events, day) {
  if (!events.length) return '<div class="card empty-card">Nothing scheduled.</div>';
  return `<div class="card list-card">${events
    .map((event) => {
      const [pillClass, pillLabel] = pillFor(event, day);
      const inner = `
        ${whenBlock(event.date, day)}
        <span class="agenda-copy"><b>${esc(event.title)}</b>${event.subtitle ? `<small>${esc(event.subtitle)}</small>` : ""}</span>
        <span class="pill ${pillClass}">${esc(pillLabel)}</span>`;
      // Synced calendar events are tappable: the tap queues a change
      // request for Willow (see editRequestsHtml), it never edits
      // Google Calendar from the app.
      const owner = L.editRequestOwner(event);
      if (!owner) return `<div class="agenda-row">${inner}</div>`;
      return `<button type="button" class="agenda-row is-tappable" data-action="request-change"
        data-title="${esc(event.title)}" data-date="${esc(event.date)}" data-owner="${esc(owner)}"
        data-start="${esc(event.start || "")}" data-end="${esc(event.end || "")}" aria-label="Request a change to ${esc(event.title)}">${inner}</button>`;
    })
    .join("")}</div>`;
}

const EDIT_REQUEST_NOTE =
  "Tap a calendar event to request a change. Willow applies requests to Google Calendar — Wei Liang's, Zhen Ling's or the Family calendar — usually at the next morning sync.";

function editRequestsHtml() {
  const view = L.editRequestsView(state);
  const row = (request, aside) => `<div class="agenda-row">
      <span class="agenda-copy"><b>${esc(L.editRequestLabel(request))}</b>${request.note ? `<small>${esc(request.note)}</small>` : ""}${request.reason ? `<small>${esc(request.reason)}</small>` : ""}</span>
      ${aside}
    </div>`;
  const pending = view.pending
    .map((request) =>
      row(request, `<button type="button" class="text-btn" data-action="withdraw-request" data-id="${esc(request.id)}">Withdraw</button>`)
    )
    .join("");
  const recent = view.recent
    .map((request) =>
      row(request, `<span class="pill ${request.status === "applied" ? "family" : "bill"}">${request.status === "applied" ? "Applied" : "Couldn't apply"}</span>`)
    )
    .join("");
  const body = pending || recent
    ? `<div class="card list-card">${pending}${recent}</div>`
    : '<div class="card empty-card">No change requests yet.</div>';
  return `
    ${sectionHead("Calendar changes", view.pendingCount ? `<span class="aside">${view.pendingCount} pending</span>` : "", '<button type="button" class="text-btn" data-action="request-add">+ Add event</button>')}
    <p class="family-note">${esc(EDIT_REQUEST_NOTE)}</p>
    ${body}`;
}

function checkRows(items, kind, listId) {
  if (!items.length) return `<p class="empty-line">${kind === "kidprep" ? "No prep items yet." : "Nothing here yet."}</p>`;
  return items
    .map((item) => {
      const extra = listId ? `data-list="${esc(listId)}"` : "";
      return `<div class="check-row${item.done ? " is-done" : ""}">
        <input type="checkbox" data-check="${esc(kind)}" data-id="${esc(item.id)}" ${extra} ${item.done ? "checked" : ""} aria-label="${esc(item.text)}">
        <span>${esc(item.text)}${item.sub ? `<small class="check-sub">${esc(item.sub)}</small>` : ""}</span>
        ${item.catalogueId && item.id === item.catalogueId ? "" : pencilButton(kind === "prep" || kind === "kidprep" || kind === "milestone" ? kind : "list", item.id, extra)}
      </div>`;
    })
    .join("");
}

function inlineAdd(kind, listId, placeholder) {
  const extra = listId ? `data-list="${esc(listId)}"` : "";
  return `<form class="inline-add" data-inline="${esc(kind)}" ${extra}>
    <input name="text" type="text" maxlength="140" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}">
    <button type="submit">Add</button>
  </form>`;
}

function membersHtml() {
  return `<div class="pills">${L.familyMembers(state)
    .map((member) => {
      const color = MEMBER_COLOR[member.id] || "#6f675f";
      const title = member.dueDate && !member.bornDate
        ? `${member.name} · due ${L.formatDayMonthYear(member.dueDate)}`
        : member.name;
      return `<span class="person" style="background:${color}" title="${esc(title)}">${esc(member.short || member.name.slice(0, 1))}</span>`;
    })
    .join("")}</div>`;
}

// "synced today / yesterday / Nd ago" badge for the hourly sheet
// syncs; stale (over two days) is highlighted. Needs you already
// flags staleness, so this is the at-a-glance version only.
function syncBadgeHtml(sync) {
  if (!sync) return "";
  return ` <span class="sync-badge${sync.stale ? " is-stale" : ""}">${esc(sync.label)}</span>`;
}

function moneyLine(label, amount) {
  if (amount === null || amount === undefined) return "";
  return `<p class="aside-line"><span>${esc(label)}</span><b>${esc(L.formatMoney(amount))}</b></p>`;
}

function condoHtml(day) {
  const view = L.homeCondoView(state.home, day);
  if (!view) {
    return `<section class="card budget-card"><h2>Condo (MCST)</h2><p class="empty-copy">Condo details not loaded yet.</p><p class="empty-copy">No warranties loaded yet.</p><p class="empty-copy">No home facts loaded yet.</p></section>`;
  }
  const period = view.currentPeriod && view.currentPeriod.start ? `${L.formatDayMonth(view.currentPeriod.start)} – ${view.currentPeriod.end ? L.formatDayMonth(view.currentPeriod.end) : ""}` : "";
  const warranties = !view.warrantiesLoaded
    ? `<p class="empty-copy">No warranties loaded yet.</p>`
    : view.warranties.length
      ? view.warranties.map((item) => `<div class="check-row"><span><b>${esc(item.item)}</b><small class="aside">${item.until ? `Until ${esc(L.formatDayMonthYear(item.until))}` : esc(item.note)}</small></span></div>`).join("")
      : `<p class="empty-copy">No active warranties.</p>`;
  const facts = !view.factsLoaded
    ? `<p class="empty-copy">No home facts loaded yet.</p>`
    : view.facts.length
      ? view.facts.map((fact) => `<p class="aside-line"><span>${esc(fact.label)}</span><b>${esc(fact.value)}</b></p>`).join("")
      : `<p class="empty-copy">No home facts loaded yet.</p>`;
  return `<section class="card budget-card">
    <h2>Condo (MCST)</h2>
    ${view.hasMcst ? "" : `<p class="empty-copy">Condo details not loaded yet.</p>`}
    ${view.agent ? `<p class="lede">${esc(view.agent)}</p>` : ""}
    ${view.mcstNo ? `<p class="aside-line"><span>MCST</span><b>${esc(view.mcstNo)}</b></p>` : ""}
    ${moneyLine("Quarterly total", view.quarterlyTotal)}
    ${moneyLine("Management", view.breakdown.management)}
    ${moneyLine("Sinking fund", view.breakdown.sinking)}
    ${moneyLine("GST", view.breakdown.gst)}
    ${period ? `<p class="lede">This period ${esc(period)}</p>` : ""}
    ${view.nextDue ? `<p class="lede">Next due ${esc(L.formatDayMonthYear(view.nextDue))}</p>` : ""}
    ${view.folderUrl ? sheetLink(view.folderUrl, "Open folder") : ""}
    <h3 class="subhead">Warranties</h3>
    ${warranties}
    <h3 class="subhead">Facts</h3>
    ${facts}
  </section>`;
}

function carHtml(day) {
  const view = L.carView(state.car, day);
  if (!view) return `<section class="card budget-card"><h2>Car</h2><p class="empty-copy">Car details not loaded yet.</p></section>`;
  const flag = view.roadTaxCheck || view.insuranceCheck ? `<p class="flag">Renewal not on file — check</p>` : "";
  return `<section class="card budget-card">
    <h2>Car</h2>
    <p class="lede">${esc(view.model)}</p>
    ${view.registered ? `<p class="aside-line"><span>Registered</span><b>${esc(view.registered)}</b></p>` : ""}
    ${view.owner ? `<p class="aside-line"><span>Owner</span><b>${esc(view.owner)}</b></p>` : ""}
    ${view.coeExpiry ? `<p class="aside-line"><span>COE expires</span><b>${esc(L.formatDayMonthYear(view.coeExpiry))}</b></p>` : ""}
    ${view.loan ? `<p class="aside-line"><span>${esc(view.loan.lender || "Loan")}</span><b>${view.loan.monthly === null ? "" : esc(L.formatMoney(view.loan.monthly))}</b></p>${view.loan.method ? `<p class="lede">${esc(view.loan.method)}</p>` : ""}` : ""}
    ${view.roadTax ? `<p class="aside-line"><span>Road tax</span><b>${view.roadTax.amount === null ? "" : esc(L.formatMoney(view.roadTax.amount))}</b></p><p class="lede">${view.roadTax.start ? esc(L.formatDayMonth(view.roadTax.start)) : ""} – ${view.roadTax.end ? esc(L.formatDayMonthYear(view.roadTax.end)) : ""}</p>` : ""}
    ${view.insurance ? `<p class="aside-line"><span>${esc(view.insurance.insurer || "Insurance")}</span><b>${view.insurance.premium === null ? "" : esc(L.formatMoney(view.insurance.premium))}</b></p><p class="lede">${view.insurance.ncd ? `NCD ${esc(view.insurance.ncd)} · ` : ""}${view.insurance.end ? `until ${esc(L.formatDayMonthYear(view.insurance.end))}` : ""}</p>` : ""}
    ${flag}
    ${view.folderUrl ? `<p>${sheetLink(view.folderUrl, "Open folder")}</p>` : ""}
  </section>`;
}

function childcareHtml(day, kid) {
  const source = (kid && kid.childcare) || (kid && kid.id === "anya" ? state.childcare : null);
  const view = L.childcareView(source, day);
  if (!view) return `<section class="card budget-card"><h2>Childcare</h2><p class="empty-copy">Childcare details not loaded yet.</p></section>`;
  return `<section class="card budget-card">
    <h2>Childcare</h2>
    <p class="lede">${esc(view.centre)}${view.className ? ` · ${esc(view.className)}` : ""}</p>
    ${moneyLine("Monthly fee", view.monthlyFee)}
    <h3 class="subhead">Upcoming closures</h3>
    ${view.closures.length ? view.closures.map((item) => `<p class="aside-line"><span>${esc(L.formatDayMonthYear(item.date))}</span><b>${esc(item.reason)}</b></p>`).join("") : `<p class="empty-copy">No upcoming closures.</p>`}
    ${view.folderUrl ? `<p>${sheetLink(view.folderUrl, "Open folder")}</p>` : ""}
  </section>`;
}

function netWorthHtml(day) {
  const view = L.netWorthView(state.netWorth, day);
  if (!view) return `<section class="card budget-card"><h2>Household net worth</h2><p class="empty-copy">Net worth not loaded yet.</p></section>`;
  return `<section class="card budget-card">
    <div class="section-head"><h2>Household net worth</h2>${view.sourceUrl ? sheetLink(view.sourceUrl, "Open Balances sheet") : ""}</div>
    ${view.asOf ? `<p class="lede">As of ${esc(L.formatDayMonthYear(view.asOf))}${syncBadgeHtml(view.sync)}</p>` : ""}
    ${view.total === null ? "" : `<div class="figure">${esc(L.formatMoney(view.total))}</div>`}
    ${view.movement ? `<p class="track-meta movement ${view.movement.down ? "is-down" : view.movement.up ? "is-up" : ""}">${view.movement.down ? "−" : view.movement.up ? "+" : ""}${esc(L.formatMoney(Math.abs(view.movement.amount)))}${view.movement.vsMonth ? ` vs ${esc(L.monthTitle(view.movement.vsMonth))}` : " vs last month"}</p>` : ""}
    ${view.byPerson.map((person) => moneyLine(person.name, person.amount)).join("")}
    ${view.earmarked.length ? `<h3 class="subhead">Earmarked</h3>${view.earmarked.map((row) => moneyLine(row.label, row.amount)).join("")}` : ""}
  </section>`;
}

function bookingRefButton(tripId, kind, itemId, ref) {
  const label = ref ? `Booking ref <b>${esc(ref)}</b>` : "Add booking ref";
  return `<button type="button" class="text-btn ref-btn" data-edit="tripref" data-id="${esc(`${tripId}|${kind}|${itemId}`)}">${label}</button>`;
}

function tripStayHtml(view, stay) {
  const inLine = stay.checkIn ? `In ${esc(L.formatWeekdayDayMonth(stay.checkIn))}${stay.checkInTime ? ` from ${esc(stay.checkInTime)}` : ""}` : "";
  const outLine = stay.checkOut ? `Out ${esc(L.formatWeekdayDayMonth(stay.checkOut))}${stay.checkOutTime ? ` by ${esc(stay.checkOutTime)}` : ""}` : "";
  const when = stay.role === "next" && stay.when ? ` · ${esc(stay.when)}` : stay.nightNote ? ` · ${esc(stay.nightNote)}` : "";
  const maps = stay.mapsUrl ? `<a class="text-btn" href="${esc(stay.mapsUrl)}" target="_blank" rel="noopener noreferrer">Open in Maps</a>` : "";
  const tel = stay.telHref ? `<a class="text-btn" href="${esc(stay.telHref)}">Call ${esc(stay.phone)}</a>` : "";
  return `<div class="trip-item">
    <p class="trip-role">${esc(stay.label)}${when}</p>
    <h3>${esc(stay.name)}</h3>
    ${stay.address ? `<p class="lede">${esc(stay.address)}</p>` : ""}
    <p class="lede">${inLine}${inLine && outLine ? " · " : ""}${outLine}</p>
    ${stay.notes ? `<p class="lede">${esc(stay.notes)}</p>` : ""}
    <div class="trip-actions">${maps}${tel}${bookingRefButton(view.tripId, "stay", stay.id, stay.bookingRef)}</div>
  </div>`;
}

function tripFlightHtml(view, flight) {
  const route = [flight.from, flight.to].filter(Boolean).join(" → ");
  const departs = `${esc(L.formatWeekdayDayMonth(flight.departDate))}${flight.departTime ? ` · ${esc(flight.departTime)}` : ""}${flight.departNote ? ` (${esc(flight.departNote)})` : ""}`;
  const arrives = flight.arriveTime
    ? `Lands ${flight.arriveDate !== flight.departDate ? `${esc(L.formatWeekdayDayMonth(flight.arriveDate))} ` : ""}${esc(flight.arriveTime)}${flight.arriveNote ? ` (${esc(flight.arriveNote)})` : ""}`
    : "";
  return `<div class="trip-item">
    <p class="trip-role">${esc([flight.label, flight.when].filter(Boolean).join(" · "))}</p>
    <h3>${esc(route || flight.label)}</h3>
    <p class="lede">Departs ${departs}</p>
    ${arrives ? `<p class="lede">${arrives}</p>` : ""}
    ${flight.notes ? `<p class="lede">${esc(flight.notes)}</p>` : ""}
    <div class="trip-actions">${bookingRefButton(view.tripId, "flight", flight.id, flight.bookingRef)}</div>
  </div>`;
}

function tripCarHtml(view, car) {
  const pick = car.pickupDate
    ? `Pick up ${esc(L.formatWeekdayDayMonth(car.pickupDate))}${car.pickupTime ? ` · ${esc(car.pickupTime)}` : ""}${car.pickupPlace ? ` · ${esc(car.pickupPlace)}` : ""}${car.pickupWhen ? ` (${esc(car.pickupWhen)})` : ""}`
    : "";
  const back = car.returnDate
    ? `Return ${esc(L.formatWeekdayDayMonth(car.returnDate))}${car.returnTime ? ` · ${esc(car.returnTime)}` : ""}${car.returnPlace ? ` · ${esc(car.returnPlace)}` : ""}${car.returnWhen ? ` (${esc(car.returnWhen)})` : ""}`
    : "";
  const tel = car.pickupTel ? `<a class="text-btn" href="${esc(car.pickupTel)}">Call ${esc(car.pickupPhone)}</a>` : "";
  return `<div class="trip-item">
    <p class="trip-role">${esc(car.company || "Car rental")}</p>
    ${car.label ? `<h3>${esc(car.label)}</h3>` : ""}
    ${pick ? `<p class="lede">${pick}</p>` : ""}
    ${back ? `<p class="lede">${back}</p>` : ""}
    ${car.notes ? `<p class="lede">${esc(car.notes)}</p>` : ""}
    <div class="trip-actions">${tel}${bookingRefButton(view.tripId, "car", car.id, car.bookingRef)}</div>
  </div>`;
}

function itineraryItemHtml(tripId, item, showDate) {
  const when = [showDate ? L.formatWeekdayDayMonth(item.date) : "", item.time].filter(Boolean).join(" · ");
  const maps = item.mapsUrl ? `<a class="text-btn" href="${esc(item.mapsUrl)}" target="_blank" rel="noopener noreferrer">Open in Maps</a>` : "";
  return `<div class="itinerary-item${item.past ? " is-past" : ""}${item.isToday ? " is-today" : ""}">
    <button type="button" class="itinerary-main" data-edit="tripplan" data-id="${esc(tripId)}|${esc(item.id)}">
      ${when ? `<span class="itinerary-when">${esc(when)}</span>` : ""}
      <span class="itinerary-title">${esc(item.title)}</span>
      ${item.notes ? `<small>${esc(item.notes)}</small>` : ""}
    </button>
    ${maps}
  </div>`;
}

function tripCardHtml(day) {
  const view = L.tripCardView(state, day);
  if (!view) return "";
  const stays = view.stays.length ? `<h3 class="subhead">Stay</h3>${view.stays.map((stay) => tripStayHtml(view, stay)).join("")}` : "";
  const flights = view.flights.length ? `<h3 class="subhead">Flights</h3>${view.flights.map((flight) => tripFlightHtml(view, flight)).join("")}` : "";
  const cars = view.cars.length ? `<h3 class="subhead">Car</h3>${view.cars.map((car) => tripCarHtml(view, car)).join("")}` : "";
  const plan = view.itinerary.length
    ? `<h3 class="subhead">Plan</h3>${view.itinerary.map((item) => itineraryItemHtml(view.tripId, item, true)).join("")}`
    : "";
  const gap =
    view.hotelStatus === "gap"
      ? `<p class="lede"><b>Hotel gap ${esc(view.gapLabel)}</b> · ${view.coverage.coveredNights} of ${view.coverage.nights} nights covered</p>`
      : "";
  return `<section class="card trip-card">
    <div class="section-head"><h2>${esc(view.title)}</h2><span class="aside">${esc(view.range)}</span></div>
    ${gap}${plan}${stays}${flights}${cars}
    <div class="trip-actions">
      <button type="button" class="text-btn" data-edit="trip" data-id="${esc(view.tripId)}">Edit trip</button>
      <button type="button" class="text-btn" data-add="tripstay" data-list="${esc(view.tripId)}">+ Stay</button>
      <button type="button" class="text-btn" data-add="tripflight" data-list="${esc(view.tripId)}">+ Flight</button>
      <button type="button" class="text-btn" data-add="tripplan" data-list="${esc(view.tripId)}">+ Plan</button>
    </div>
  </section>`;
}

function renderHome(day) {
  const week = L.weekStart(day);
  const selected = ui.homeDay || day;
  const events = ui.homeDay ? L.eventsOn(state, ui.homeDay, familyEvents, day) : L.homeAgenda(state, day, familyEvents);
  const hero = L.tripHero(L.featuredTrip(state, day), day);
  const dates = L.upcomingKeyDates(state, day, 6);
  const overdue = L.needsAttention(state, day, 8, moneyStatus === "ready" && autoState
    ? { autoState, expensesState, cards: expensesState ? expensesState.cards || [] : null }
    : null);
  const list = L.shoppingList(state);
  const heroHtml = hero
    ? `<button type="button" class="hero hero-trip" data-action="goto-trips" aria-label="Open Trips">
        <div class="hero-top"><p class="hero-kicker">${esc(hero.kicker)}</p>
          <div class="count-badge"><b>${esc(hero.badge)}</b><span>${esc(hero.badgeLabel)}</span></div>
        </div>
        <h2>${esc(hero.headline)}</h2>
        <p>${esc(hero.range)}</p>
      </button>`
    : "";
  const datesHtml = dates.length
    ? `<div class="card list-card">${dates
        .map(
          (item) => dateButton(item, false)
        )
        .join("")}</div>`
    : '<div class="card empty-card">No other dates in the next few months.</div>';
  const overdueHtml = overdue.length
    ? `${sectionHead("Needs you", '<span class="aside">Overdue &amp; gaps</span>')}
    <div class="card list-card needs-card">${overdue
      .map((item) =>
        dateButton(
          { ...item, subtitle: item.subtitle || `${item.daysOverdue} day${item.daysOverdue === 1 ? "" : "s"} overdue` },
          false
        )
      )
      .join("")}</div>`
    : "";
  const visibleItems = list ? L.visibleListItems(list.items || [], day) : [];
  const clearedCount = list ? (list.items || []).length - visibleItems.length : 0;
  const listHtml = list
    ? `<div class="card list-card">${checkRows(visibleItems, "list", list.id)}${clearedCount ? `<p class="empty-line">${clearedCount} bought item${clearedCount === 1 ? "" : "s"} cleared</p>` : ""}${inlineAdd("list", list.id, "Add to the list")}</div>`
    : '<div class="card empty-card">No list yet.</div>';
  const restockShown = ui.restockMore ? L.RESTOCK_ITEMS : L.RESTOCK_ITEMS.slice(0, 3);
  const restockHtml = list
    ? `<div class="restock-chips" aria-label="Household restock quick add">${restockShown
        .map(
          (text) =>
            `<button type="button" class="restock-chip" data-action="restock" data-list="${esc(list.id)}" data-text="${esc(text)}">+ ${esc(text)}</button>`
        )
        .join("")}<button type="button" class="restock-chip restock-more" data-action="restock-more" aria-expanded="${ui.restockMore}">${ui.restockMore ? "Fewer" : "More restock"}</button></div>`
    : "";
  const filterNote = ui.homeDay
    ? `<button type="button" class="text-btn" data-action="clear-home">Full week</button>`
    : `<span class="aside">${esc(L.formatWeekSpan(week))}</span>`;
  return `
    <header class="top">
      <p class="kicker">Loh Family Hub</p>
      <div class="title-row"><h1>This week</h1>${membersHtml()}</div>
    </header>
    ${heroHtml}
    ${tripCardHtml(day)}
    ${overdueHtml}
    ${familyTasksCard("family", "Family tasks", { withAssignee: true })}
    ${weekStrip(week, selected)}
    ${familyNote()}
    ${rosterNote(day)}
    ${scheduleNote(day)}
    ${sectionHead(ui.homeDay ? L.formatWeekdayDayMonth(ui.homeDay) : "Today & coming up", `${offDayBadge(ui.homeDay || day, day)}${filterNote}`)}
    ${agendaCard(events, day)}
    ${L.pendingEditRequests(state).length ? editRequestsHtml() : ""}
    ${sectionHead("Key dates", '<span class="aside">Upcoming</span>', plusButton("keyDate"))}
    ${datesHtml}
    ${familyTasksCard("shopping", "Shopping")}
    ${sectionHead("Shopping list", list && list.shared ? '<span class="aside">Shared</span>' : "")}
    ${listHtml}
    ${restockHtml}
    ${condoHtml(day)}`;
}

function tripsHtml(day, trips) {
  if (!trips.length) return '<div class="card empty-card">No upcoming trips. Tap + to add one.</div>';
  return `<div class="card list-card">${trips
    .map(
      (trip) => `<div class="trip-row">
        <button type="button" class="date-row" data-edit="trip" data-id="${esc(trip.id)}">
          <i class="dot" style="background:${dotColor("trip")}"></i>
          <span class="date-title">${esc(trip.title)}<small>${esc(trip.range)} · ${esc(trip.subtitle)} · ${trip.stayCount} stay${trip.stayCount === 1 ? "" : "s"} · ${trip.flightCount} flight${trip.flightCount === 1 ? "" : "s"}${trip.itineraryCount ? ` · ${trip.itineraryCount} plan item${trip.itineraryCount === 1 ? "" : "s"}` : ""}</small></span>
        </button>
        ${trip.itinerary.length ? `<div class="itinerary">${trip.itinerary.map((group) => `<p class="itinerary-day${group.past ? " is-past" : ""}${group.isToday ? " is-today" : ""}">${esc(group.label)}${group.isToday ? " · today" : ""}</p>${group.items.map((item) => itineraryItemHtml(trip.id, item, false)).join("")}`).join("")}</div>` : ""}
        <div class="trip-actions">
          <button type="button" class="text-btn" data-add="tripstay" data-list="${esc(trip.id)}">+ Stay</button>
          <button type="button" class="text-btn" data-add="tripflight" data-list="${esc(trip.id)}">+ Flight</button>
          <button type="button" class="text-btn" data-add="tripplan" data-list="${esc(trip.id)}">+ Plan</button>
        </div>
      </div>`
    )
    .join("")}</div>`;
}

function renderTrips(day) {
  const view = L.tripsPageView(state, day);
  const prep = L.tripPrepView(state, day);
  const prepHtml = prep.length
    ? `${sectionHead("Trip checklist", '<span class="aside">Prep &amp; packing</span>')}${prep.map(tripPrepCardHtml).join("")}`
    : "";
  const pastHtml = view.past.length
    ? `${sectionHead("Past trips", "")}${tripsHtml(day, view.past)}`
    : "";
  return `
    <header class="top">
      <p class="kicker">Loh Family Hub</p>
      <div class="title-row"><h1>Trips</h1></div>
    </header>
    ${tripCardHtml(day)}
    ${sectionHead("Upcoming", '<span class="aside">Plan, stays &amp; flights</span>', plusButton("trip"))}
    ${tripsHtml(day, view.upcoming)}
    ${prepHtml}
    ${pastHtml}`;
}

function renderCalendar(day) {
  const start = ui.calWeek || L.weekStart(day);
  const weekEndForFetch = L.addDays(start, 6);
  if (!familyWindowCovers(familyFrom, start, weekEndForFetch)) loadFamily(start);
  const weekEnd = L.addDays(start, 6);
  const later = L.remindersAfter(state, weekEnd);
  const soon = later.filter((item) => L.diffDays(day, item.date) <= 400).slice(0, 8);
  const far = later.filter((item) => !soon.includes(item));
  const dateCard = (items) =>
    items.length
      ? `<div class="card list-card">${items
          .map(
            (item) => dateButton(item, true)
          )
          .join("")}</div>`
      : "";
  // Month on top of the weekly view (Zhen Ling, 9 Dec 2026): a
  // Week/Month toggle, Month first. Both read the same merged
  // display data; the selected day is shared, so tapping a month
  // day then switching to Week lands on that week.
  const mode = ui.calMode === "week" ? "week" : "month";
  const toggle = `<div class="kid-switch" role="tablist" aria-label="Calendar view">
      <button type="button" data-action="cal-mode" data-value="month" role="tab" aria-selected="${mode === "month"}" class="${mode === "month" ? "is-on" : ""}">Month</button>
      <button type="button" data-action="cal-mode" data-value="week" role="tab" aria-selected="${mode === "week"}" class="${mode === "week" ? "is-on" : ""}">Week</button>
    </div>`;
  let body;
  if (mode === "month") {
    const month = ui.calMonth || L.monthKey(day);
    // Detail defaults to today in the current month; paging to
    // another month shows no detail until a day is tapped.
    const selected =
      ui.calDay && L.monthKey(ui.calDay) === month
        ? ui.calDay
        : L.monthKey(day) === month
          ? day
          : null;
    const view = L.monthView(state, month, familyEvents, day, selected);
    body = `
    <div class="week-nav">
      <button type="button" class="nav-arrow" data-month="-1" aria-label="Previous month">‹</button>
      <button type="button" class="text-btn" data-month="0" aria-label="Back to this month">${esc(view.title)}</button>
      <button type="button" class="nav-arrow" data-month="1" aria-label="Next month">›</button>
    </div>
    ${monthGridHtml(view)}
    <a class="calendar-link" href="${CALENDAR_URL}" target="_blank" rel="noopener noreferrer">Open Google Calendar</a>
    ${familyNote()}
    ${scheduleNote(day)}
    ${sectionHead(selected ? L.formatWeekdayDayMonth(selected) : "Tap a day", selected ? offDayBadge(selected, day) : "")}
    ${view.detail ? agendaCard(view.detail.events, day) : '<div class="card empty-card">Tap a day in the month to see what is on.</div>'}`;
  } else {
    const selected = ui.calDay;
    const events = [];
    for (let i = 0; i < 7; i += 1) {
      const iso = L.addDays(start, i);
      if (selected && iso !== selected) continue;
      events.push(...L.eventsOn(state, iso, familyEvents, day));
    }
    body = `
    <div class="week-nav">
      <button type="button" class="nav-arrow" data-week="-1" aria-label="Previous week">‹</button>
      <button type="button" class="text-btn" data-week="0">${esc(L.formatWeekSpan(start))}</button>
      <button type="button" class="nav-arrow" data-week="1" aria-label="Next week">›</button>
    </div>
    ${weekStrip(start, selected || (day >= start && day <= weekEnd ? day : ""), day)}
    <a class="calendar-link" href="${CALENDAR_URL}" target="_blank" rel="noopener noreferrer">Open Google Calendar</a>
    ${familyNote()}
    ${scheduleNote(day)}
    ${sectionHead(selected ? L.formatWeekdayDayMonth(selected) : "This week", selected ? `${offDayBadge(selected, day)}<button type="button" class="text-btn" data-action="clear-cal">Whole week</button>` : "")}
    ${agendaCard(events, day)}`;
  }
  return `
    <header class="top">
      <p class="kicker">Loh Family Hub</p>
      <div class="title-row"><h1>Calendar</h1></div>
    </header>
    ${toggle}
    ${body}
    ${editRequestsHtml()}
    ${sectionHead("Trips", '<span class="aside">Plan, stays &amp; flights</span>')}
    <button type="button" class="card trips-link" data-action="goto-trips"><span class="date-title">Open the Trips tab<small>Itineraries, stays, flights and the trip checklist</small></span></button>
    ${sectionHead("Key dates", "", plusButton("keyDate"))}
    ${dateCard(soon) || '<div class="card empty-card">Nothing further in the next year.</div>'}
    ${far.length ? `${sectionHead("Further ahead", "")}${dateCard(far)}` : ""}`;
}

function familyWindowCovers(from, start, end) {
  if (!from) return false;
  return start >= from && end <= L.addDays(from, 13);
}

function rosterNote(day) {
  const view = L.rosterView(state, day);
  if (!view || !view.sync) return "";
  const label = view.fresh
    ? `Clinic roster ${view.sync.label}`
    : `Clinic roster stale — ${view.sync.label}`;
  return `<p class="family-note"><span class="sync-badge${view.sync.stale ? " is-stale" : ""}">${esc(label)}</span></p>`;
}

function scheduleNote(day) {
  const view = L.scheduleView(state, day);
  if (!view || !view.sync) return "";
  const who = view.owners.includes("ZL") ? "Wei Liang & Zhen Ling calendars" : "Wei Liang's calendar";
  const label = view.fresh ? `${who} ${view.sync.label}` : `${who} stale — ${view.sync.label}`;
  return `<p class="family-note"><span class="sync-badge${view.sync.stale ? " is-stale" : ""}">${esc(label)}</span></p>`;
}

function offDayBadge(iso, day) {
  return L.isOffDay(state, iso, day) ? ' <span class="pill off-day">Off day</span>' : "";
}

function familyNote() {
  if (familyStatus === "ready") return '<p class="family-note"><span class="sync-badge">Family calendar connected</span></p>';
  const text =
    familyStatus === "loading"
      ? "Checking the Family calendar…"
      : familyStatus === "unavailable"
        ? "Couldn't reach the Family calendar."
        : "Family calendar not connected yet.";
  return `<p class="family-note">${esc(text)}</p>`;
}

async function loadFamily(from, options) {
  const force = Boolean(options && options.force);
  const quiet = Boolean(options && options.quiet);
  if (!from) return;
  if (familyLoadingFrom === from) return;
  if (!force && familyFrom === from && (familyStatus === "ready" || familyStatus === "disconnected" || familyStatus === "signed-out")) return;
  familyLoadingFrom = from;
  if (!window.SupaSync || !SupaSync.configured || !currentUser) {
    familyStatus = "signed-out";
    familyEvents = [];
    familyFrom = from;
    familyLoadingFrom = "";
    render();
    return;
  }
  if (!quiet) familyStatus = "loading";
  const result = await SupaSync.invokeFunction("family-calendar", { from });
  if (familyLoadingFrom !== from && familyFrom && familyFrom !== from) return;
  const data = result && result.ok ? result.data : null;
  if (!result || !result.ok) {
    // Quiet refresh keeps the events already on screen on failure.
    if (!(quiet && familyStatus === "ready")) {
      familyStatus = "unavailable";
      familyEvents = [];
    }
  } else if (!data || data.connected === false) {
    familyStatus = "disconnected";
    familyEvents = [];
  } else {
    familyStatus = "ready";
    familyEvents = Array.isArray(data.events) ? data.events : [];
  }
  familyFrom = from;
  familyLoadingFrom = "";
  render();
}

// --- Family tasks + Shopping (Google Tasks) ---
// Both segments read and write the same Google Tasks lists ("Family" and
// "Shopping") through the familyhub-tasks Edge Function, so a tick in the
// hub and a tick in the Google Tasks app are the same tick. The hub's own
// Shopping list card below (state.lists, restock chips) is unchanged and
// separate — this augments it, it does not replace it.

async function loadFamilyTasks(options) {
  const force = Boolean(options && options.force);
  const quiet = Boolean(options && options.quiet);
  if (!window.SupaSync || !SupaSync.configured || !currentUser) {
    tasksStatus = "signed-out";
    render();
    return;
  }
  if (tasksLoading) return;
  if (tasksLoaded && !force) return;
  tasksLoading = true;
  if (!quiet && !tasksLoaded) {
    tasksStatus = "loading";
    render();
  }
  try {
    const result = await SupaSync.invokeFunction("familyhub-tasks", { action: "list", today: today() });
    const data = result && result.ok ? result.data : null;
    if (!result || !result.ok || !data) {
      if (!(quiet && tasksStatus === "ready")) tasksStatus = "unavailable";
    } else if (data.connected === false) {
      tasksStatus = "disconnected";
    } else {
      tasksView = L.familyTasksView(data, today());
      tasksStatus = "ready";
      tasksLoaded = true;
    }
  } catch (err) {
    console.error(err);
    if (!(quiet && tasksStatus === "ready")) tasksStatus = "unavailable";
  } finally {
    tasksLoading = false;
  }
  render();
}

async function familyTaskAction(payload, failureMessage) {
  if (tasksBusy) return false;
  tasksBusy = true;
  render();
  let ok = false;
  try {
    const result = await SupaSync.invokeFunction("familyhub-tasks", { ...payload, today: today() });
    ok = Boolean(result && result.ok && result.data && result.data.ok);
    if (!ok) flash(failureMessage);
  } catch (err) {
    console.error(err);
    flash(failureMessage);
  } finally {
    tasksBusy = false;
  }
  // Google Tasks is the truth: reload both lists after every change.
  await loadFamilyTasks({ force: true, quiet: true });
  return ok;
}

function familyTaskRow(listKey, task) {
  const pill = task.assignee
    ? `<span class="pill ${task.assignee === "WL" ? "owner-wl" : task.assignee === "ZL" ? "owner-zl" : "owner-both"}">${esc(task.assignee)}</span>`
    : "";
  const due = task.due
    ? `<small class="check-sub${task.overdueDays ? " is-overdue" : ""}">${
        task.overdueDays
          ? `Overdue · due ${esc(L.formatDayMonth(task.due))} (${task.overdueDays}d)`
          : `Due ${esc(L.formatDayMonth(task.due))}`
      }</small>`
    : "";
  return `<div class="check-row family-task-row${task.done ? " is-done" : ""}${task.overdueDays ? " is-overdue" : ""}">
    <input type="checkbox" data-check="familytask" data-list="${esc(listKey)}" data-id="${esc(task.id)}" ${task.done ? "checked" : ""} ${tasksBusy ? "disabled" : ""} aria-label="${esc(task.title)}">
    <span>${esc(task.title)}${due}</span>
    ${pill}
    <button type="button" class="icon-hit family-task-delete" data-action="family-task-delete" data-list="${esc(listKey)}" data-id="${esc(task.id)}" data-title="${esc(task.title)}" ${tasksBusy ? "disabled" : ""} aria-label="Delete ${esc(task.title)}">×</button>
  </div>`;
}

function familyTasksCard(listKey, heading, options) {
  const withAssignee = Boolean(options && options.withAssignee);
  const view = tasksView[listKey] || { open: [], completed: [] };
  const draft = tasksDraft[listKey];
  const refresh = `<button type="button" class="text-btn" data-action="family-tasks-refresh" ${tasksBusy ? "disabled" : ""}>Refresh</button>`;
  const aside =
    tasksStatus === "ready"
      ? `<span class="aside">${view.open.length} open · Google Tasks</span>`
      : '<span class="aside">Google Tasks</span>';
  let body;
  if (tasksStatus === "loading") {
    body = `<p class="empty-line">Loading ${esc(heading.toLowerCase())}…</p>`;
  } else if (tasksStatus === "disconnected") {
    body = `<p class="empty-line">${esc(heading)} isn't connected yet.</p>`;
  } else if (tasksStatus === "signed-out") {
    body = `<p class="empty-line">Sign in to load ${esc(heading.toLowerCase())}.</p>`;
  } else if (tasksStatus !== "ready") {
    body = `<p class="empty-line">Couldn't reach ${esc(heading.toLowerCase())} just now.</p>`;
  } else {
    const open = view.open.length
      ? view.open.map((task) => familyTaskRow(listKey, task)).join("")
      : `<p class="empty-line">${listKey === "shopping" ? "Nothing to buy right now." : "No open family tasks."}</p>`;
    const completed = view.completed.length
      ? `<button type="button" class="text-btn family-task-completed-toggle" data-action="family-task-completed" data-list="${esc(listKey)}" aria-expanded="${tasksShowCompleted[listKey]}">${tasksShowCompleted[listKey] ? "Hide" : "Show"} completed (${view.completed.length})</button>${
          tasksShowCompleted[listKey] ? view.completed.map((task) => familyTaskRow(listKey, task)).join("") : ""
        }`
      : "";
    const assigneeField = withAssignee
      ? `<select name="assignee" aria-label="Who is it for">
          ${["Both", "WL", "ZL"].map((name) => `<option value="${name}" ${draft.assignee === name ? "selected" : ""}>${name === "Both" ? "Both" : name}</option>`).join("")}
        </select>`
      : "";
    const dueField = withAssignee
      ? `<input name="due" type="date" value="${esc(draft.due)}" aria-label="Due date (optional)">`
      : "";
    body = `${open}${completed}
    <form class="family-task-add" data-inline="familytask" data-list="${esc(listKey)}">
      <input name="title" type="text" maxlength="200" placeholder="${listKey === "shopping" ? "Add to Shopping" : "Add a family task"}" aria-label="${listKey === "shopping" ? "Add to Shopping" : "Add a family task"}" value="${esc(draft.title)}">
      ${dueField}${assigneeField}
      <button type="submit" ${tasksBusy ? "disabled" : ""}>Add</button>
    </form>`;
  }
  return `${sectionHead(heading, aside, refresh)}<div class="card list-card family-tasks-card">${body}</div>`;
}

function sheetLink(href, label) {
  return `<a class="text-btn" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;
}

function dateButton(item, long) {
  const when = long ? L.formatDayMonthYear(item.date) : L.formatDayMonth(item.date);
  const inner = `<i class="dot" style="background:${dotColor(item.kind)}"></i>
    <span class="date-title">${esc(item.title)}${item.subtitle ? `<small>${esc(item.subtitle)}</small>` : ""}</span>
    <span class="date-when">${esc(when)}</span>`;
  if (item.source === "moneyChecklist") return `<button type="button" class="date-row" data-action="goto-money-checklist">${inner}</button>`;
  if (item.source === "milestone") return `<button type="button" class="date-row" data-action="goto-kids" data-child="${esc(item.childId || "")}">${inner}</button>`;
  if (item.source === "trip" && item.tripId) return `<button type="button" class="date-row" data-action="goto-trips">${inner}</button>`;
  if (item.source === "snapshot" || item.source === "insurance" || item.source === "sync" || item.source === "trip") return `<div class="date-row">${inner}</div>`;
  return `<button type="button" class="date-row" data-edit="keyDate" data-id="${esc(item.id)}">${inner}</button>`;
}

function moneyMessage() {
  if (moneyStatus === "loading") return "Loading the household expense log…";
  if (moneyStatus === "signed-out") return "Sign in to load the household expense log. Nothing here is estimated.";
  return "Couldn't read the household expense log just now. Nothing here is estimated.";
}

function fixedCostsHtml(day) {
  const view = L.fixedCostView(state.fixedCosts, day);
  const link = sheetLink(TEOLOH_SHEET_URL, "Open TeoLoh Financial Planning");
  if (!view) {
    return `<section class="card budget-card">
      <div class="section-head"><h2>Fixed monthly costs</h2>${link}</div>
      <p class="empty-copy">Fixed costs not loaded yet.</p>
    </section>`;
  }
  const lines = [
    view.monthlyContribution === null ? "" : `<p class="aside-line"><span>Monthly contribution</span><b>${esc(L.formatMoney(view.monthlyContribution))}</b></p>`,
    view.householdFixedCosts === null ? "" : `<p class="aside-line"><span>Household fixed costs</span><b>${esc(L.formatMoney(view.householdFixedCosts))}</b></p>`,
    ...view.allocations.map((row) => `<p class="aside-line"><span>${esc(row.name)}</span><b>${esc(L.formatMoney(row.amount))}</b></p>`),
  ].join("");
  const synced = view.asOf ? `Synced from sheet ${L.formatDayMonthYear(view.asOf)}` : "Synced from sheet";
  return `<section class="card budget-card">
    <div class="section-head"><h2>Fixed monthly costs</h2>${link}</div>
    <p class="lede">${esc(synced)}${syncBadgeHtml(view.sync)}</p>
    <div class="list-card">${view.items
      .map(
        (item) => `<div class="check-row">
          <span><b>${esc(item.name)}</b>${item.note ? `<small class="aside">${esc(item.note)}</small>` : ""}</span>
          <b>${item.amount === null ? "" : esc(L.formatMoney(item.amount))}</b>
        </div>`
      )
      .join("")}</div>
    <p class="track-meta">Total ${esc(L.formatMoney(view.total))}</p>
    ${lines}
  </section>`;
}

function premiumText(policy) {
  const premium = policy.premium;
  if (premium && typeof premium === "object") {
    const parts = [];
    if (premium.monthly != null) parts.push(`${L.formatMoney(premium.monthly)} / mo`);
    if (premium.yearly != null) parts.push(`${L.formatMoney(premium.yearly)} / yr`);
    return parts.join(" · ");
  }
  return premium == null ? "" : L.formatMoney(premium);
}

function insuranceHtml(day) {
  const view = L.insuranceView(state.insurance, day, ui.showCancelled);
  const link = sheetLink(TEOLOH_SHEET_URL, "Open TeoLoh Financial Planning");
  if (!view) {
    return `<section class="card budget-card">
      <div class="section-head"><h2>Insurance</h2>${link}</div>
      <p class="empty-copy">Insurance not loaded yet.</p>
    </section>`;
  }
  const renewals = view.renewals.length
    ? `<h3 class="subhead">Renewals in next 60 days</h3><div class="list-card">${view.renewals
        .map(
          (item) => `<div class="date-row">
            <i class="dot" style="background:${dotColor("renewal")}"></i>
            <span class="date-title">${esc(item.title)}<small>${esc(item.subtitle)}</small></span>
            <span class="date-when">${esc(L.formatDayMonth(item.date))}</span>
          </div>`
        )
        .join("")}</div>`
    : `<p class="empty-copy">No renewals in the next 60 days.</p>`;
  const groups = view.groups
    .map(
      (group) => `<h3 class="subhead">${esc(group.person)}</h3><div class="list-card">${group.policies
        .map((policy) => {
          const frequency = policy.frequency === "both" ? "" : policy.frequency;
          const meta = [policy.category, frequency, policy.autoPayment ? `${policy.payment || "GIRO"} · auto` : policy.payment].filter(Boolean).join(" · ");
          const premium = premiumText(policy);
          const dual = policy.premium && typeof policy.premium === "object";
          return `<div class="check-row${policy.status === "cancelled" ? " is-done" : ""}">
            <span><b>${esc(policy.name)}</b><small class="aside">${esc(meta)}${policy.cover ? ` · ${esc(policy.cover)}` : ""}</small>${dual ? `<small class="aside">${esc(premium)}</small>` : ""}</span>
            ${dual ? "" : `<b>${esc(premium)}</b>`}
          </div>`;
        })
        .join("")}</div>`
    )
    .join("");
  return `<section class="card budget-card">
    <div class="section-head"><h2>Insurance</h2>${link}</div>
    <p class="lede">${view.asOf ? `Synced from sheet ${esc(L.formatDayMonthYear(view.asOf))}` : "Synced from sheet"}${syncBadgeHtml(view.sync)}</p>
    ${view.cancelledCount ? `<button type="button" class="text-btn" data-action="toggle-cancelled">${ui.showCancelled ? "Hide cancelled" : "Show cancelled"}</button>` : ""}
    ${renewals}
    ${groups}
  </section>`;
}

function moneyChecklistHtml(day) {
  const view = L.moneyChecklistView(
    moneyStatus === "ready" ? autoState : null,
    state,
    day,
    ui.moneyMonth,
    expensesState ? expensesState.cards || [] : null,
    expensesState
  );
  const switcher = `<div class="kid-switch" role="tablist" aria-label="Month">
      <button type="button" data-action="money-month" data-value="last" role="tab" aria-selected="${view.which === "last"}" class="${view.which === "last" ? "is-on" : ""}">Last month</button>
      <button type="button" data-action="money-month" data-value="current" role="tab" aria-selected="${view.which === "current"}" class="${view.which === "current" ? "is-on" : ""}">This month</button>
    </div>`;
  if (!view.found) {
    return `${sectionHead("Month-end checklist", "")}
    <section class="card budget-card">${switcher}<p class="empty-copy">${esc(moneyMessage())}</p></section>`;
  }
  const steps = view.steps
    .map((step) => {
      const amount = step.amount === null ? "" : `<b>${esc(L.formatMoney(step.amount))}</b>`;
      return `<div class="check-row${step.done ? " is-done" : ""}${step.autoDone ? " is-derived" : ""}">
        <input type="checkbox" data-check="moneystep" data-id="${esc(`${view.month}|${step.id}`)}" ${step.done ? "checked" : ""} ${step.autoDone ? "disabled" : ""} aria-label="${esc(step.label)}">
        <span>${esc(step.label)}<small class="aside">${esc(step.detail)}</small></span>
        ${amount}
      </div>`;
    })
    .join("");
  const owedLine = !view.owed
    ? `<p class="aside-line"><span>Money owed by Zhen Ling</span></p>
       <p class="lede">The card list could not be read, so this is not shown rather than guessed.</p>`
    : view.owed.count
      ? `<p class="aside-line"><span>Money owed by Zhen Ling</span><b>${esc(L.formatMoney(view.owed.total))}</b></p>
       <p class="lede">${view.owed.count} personal charge${view.owed.count === 1 ? "" : "s"} on cards you pay, after repayments already in the log. Tick any the log has not caught up with.</p>`
      : `<p class="aside-line"><span>Money owed by Zhen Ling</span><b>${esc(L.formatMoney(0))}</b></p>
       <p class="lede">${view.receivables.length ? "All settled — repayments in the log cover these, or they are ticked as paid back." : "No personal charges on cards you pay are waiting for repayment."}</p>`;
  const receivables = view.receivables
    .map((row) => {
      const partial = row.remaining > 0 && row.remaining < row.amount;
      const detail = [
        row.date ? L.formatDayMonth(row.date) : "",
        row.autoSettled ? "paid back, from the log" : "",
        partial ? `${L.formatMoney(row.remaining)} of ${L.formatMoney(row.amount)} left` : "",
      ]
        .filter(Boolean)
        .join(" · ");
      return `<div class="check-row${row.settled ? " is-done" : ""}">
        <input type="checkbox" data-check="owed" data-id="${esc(row.id)}" ${row.settled ? "checked" : ""} ${row.autoSettled ? "disabled" : ""} aria-label="Paid back: ${esc(row.category)} ${esc(L.formatDayMonth(row.date))}">
        <span>${esc(row.category)}<small class="aside">${esc(detail)}</small></span>
        <b>${esc(L.formatMoney(partial ? row.remaining : row.amount))}</b>
      </div>`;
    })
    .join("");
  return `${sectionHead("Month-end checklist", `<span class="aside">${esc(view.title)}</span>`)}
    <section class="card budget-card" id="month-end-checklist">
      ${switcher}
      <div class="list-card">${steps}</div>
      ${owedLine}
      ${receivables ? `<div class="list-card">${receivables}</div>` : ""}
      <p class="fine-print">${moneyLoadedAt ? `Updated from expense log · ${esc(moneyLoadedAt.toLocaleTimeString("en-SG", { timeZone: "Asia/Singapore", hour: "2-digit", minute: "2-digit", hour12: false }))} · ` : ""}Ticks are kept in the hub only; nothing is written back to the log.</p>
    </section>`;
}

function renderMoney(day) {
  const summary = moneyStatus === "ready" ? L.summarizeMoney(expensesState, autoState, day, state) : null;
  const bills = (summary || L.summarizeMoney({ monthlyBudget: null, expenses: [] }, { excludedExpenses: [] }, day, state)).bills;
  let budgetHtml;
  if (!summary || !summary.foundAutomation) {
    budgetHtml = `<section class="card budget-card"><div class="section-head"><h2>Variable household spend</h2>${sheetLink(HOUSEHOLD_SHEET_URL, "Open Household Expenses sheet")}</div><p class="lede">${esc(L.monthTitle(day))} · trip spend kept separate</p><p class="empty-copy">${esc(moneyMessage())}</p></section>`;
  } else if (summary.budget === null) {
    budgetHtml = `<section class="card budget-card">
      <div class="section-head"><h2>Variable household spend</h2>${sheetLink(HOUSEHOLD_SHEET_URL, "Open Household Expenses sheet")}</div>
      <p class="lede">${esc(summary.monthTitle)} · trip spend kept separate</p>
      <div class="figure">${esc(L.formatMoney(summary.spent))}</div>
      <p class="empty-copy">No combined budget is set. Spent ${esc(L.formatMoney(summary.spent))} of combined expenses so far this month.</p>
    </section>`;
  } else {
    const pct = summary.budget > 0 ? Math.min(100, (summary.spent / summary.budget) * 100) : 0;
    const tone = summary.spent >= summary.budget ? "over" : summary.spent >= summary.budget * 0.7 ? "warn" : "";
    const left = summary.remaining >= 0 ? `${L.formatMoney(summary.remaining)} left` : `${L.formatMoney(Math.abs(summary.remaining))} over`;
    budgetHtml = `<section class="card budget-card">
      <div class="section-head"><h2>Variable household spend</h2>${sheetLink(HOUSEHOLD_SHEET_URL, "Open Household Expenses sheet")}</div>
      <p class="lede">${esc(summary.monthTitle)} · trip spend kept separate</p>
      <div class="figure">${esc(L.formatMoney(summary.spent))}</div>
      <p class="figure-sub">spent of ${esc(L.formatMoney(summary.budget))}</p>
      <div class="track"><span class="${tone}" style="width:${pct}%"></span></div>
      <p class="track-meta">${esc(left)}</p>
    </section>`;
  }

  let bars = "";
  if (summary && summary.foundAutomation) {
    const planned = summary.planned;
    const plannedNote = (row) => {
      if (!planned || !planned.available) return "";
      if (row.unplanned) return `<small class="bar-note">unplanned</small>`;
      const diff = row.diff > 0 ? `${L.formatMoney(row.diff)} over` : row.diff < 0 ? `${L.formatMoney(Math.abs(row.diff))} under` : "on plan";
      return `<small class="bar-note${row.over ? " is-over" : ""}">planned ${esc(L.formatMoney(row.planned))} · ${esc(diff)}</small>`;
    };
    const unplannedLine = planned && planned.available && planned.unplanned && planned.buffer !== null
      ? `<p class="track-meta">Unplanned ${esc(L.formatMoney(planned.unplanned.total))} of ${esc(L.formatMoney(planned.buffer))} buffer${planned.unplanned.over ? ` · <span class="is-over">${esc(L.formatMoney(planned.unplanned.diff))} over</span>` : ""}</p>`
      : "";
    bars = summary.categories.length
      ? `<div class="card bars">${summary.categories
          .map((row, index) => {
            const color = BAR_COLORS[index % BAR_COLORS.length];
            return `<div class="bar-row">
              <div class="bar-top"><span>${esc(row.name)}${plannedNote(row)}</span><b>${esc(L.formatMoney(row.amount))}</b></div>
              <div class="track slim"><span style="width:${Math.max(4, row.width * 100)}%;background:${color}"></span></div>
            </div>`;
          })
          .join("")}${unplannedLine}</div>`
      : '<div class="card empty-card">No combined expenses logged this month yet.</div>';
  }

  let tripHtml = "";
  if (!summary || (!summary.foundAutomation && summary.trip.count === 0)) {
    tripHtml = `<section class="hero hero-trip"><p class="hero-kicker">Trip spend</p><p class="hero-note">Trip-type rows show here once the household expense log loads. Nothing is estimated.</p></section>`;
  } else if (summary.trip.emptyMessage && !summary.foundAutomation) {
    tripHtml = `<section class="hero hero-trip"><p class="hero-kicker">${esc(summary.trip.title)}</p><p class="hero-note">Couldn't read trip rows, so nothing is shown for them.</p></section>`;
  } else if (summary.trip.emptyMessage) {
    tripHtml = `<section class="hero hero-trip"><p class="hero-kicker">${esc(summary.trip.title)}</p><h2>${esc(summary.trip.emptyMessage)}</h2><p>${esc(summary.trip.note)}</p></section>`;
  } else {
    const overlap = summary.trip.lines.filter((line) => line.inPersonalBudget).length;
    tripHtml = `<section class="hero hero-trip">
      <p class="hero-kicker">${esc(summary.trip.title)}</p>
      <h2>${esc(L.formatMoney(summary.trip.total))}</h2>
      <p>${esc(summary.trip.note)}</p>
      <ul class="trip-lines">${summary.trip.lines
        .map(
          (line) => `<li><span>${esc(L.formatDayMonth(line.date))} · ${esc(line.category)}</span><b>${esc(L.formatMoney(line.amount))}</b></li>`
        )
        .join("")}</ul>
      ${overlap ? `<p class="hero-note">${overlap} of these are still on the personal expenses list. They are not part of the household budget above.</p>` : ""}
    </section>`;
  }

  const others =
    summary && summary.otherTrips.length
      ? `<div class="card quiet-card"><h3>Other trip tags</h3><p>Also kept out of the monthly budget, and not included in the card above.</p><ul class="plain">${summary.otherTrips
          .map((row) => `<li><span>${esc(row.label)}</span><b>${esc(L.formatMoney(row.total))}</b></li>`)
          .join("")}</ul></div>`
      : "";

  const billHtml = `<div class="card list-card">${
    bills.length
      ? bills
          .map((bill) => {
            const amount = bill.charge ? `<b>${esc(L.formatMoney(bill.charge.amount))}</b>` : "";
            const when = bill.date ? L.formatDayMonth(bill.date) : bill.note || "Monthly";
            const seenParts = [
              bill.subtitle || "",
              bill.charge && bill.charge.date ? `Last charged ${L.formatDayMonth(bill.charge.date)}` : "",
            ].filter(Boolean);
            const seen = seenParts.length ? `<small>${esc(seenParts.join(" · "))}</small>` : "";
            const editable = (state.keyDates || []).some((row) => row.id === bill.id);
            const tag = editable ? "button" : "div";
            const attrs = editable ? `type="button" data-edit="keyDate" data-id="${esc(bill.id)}"` : "";
            return `<${tag} class="date-row bill-row" ${attrs}>
              <i class="dot" style="background:${dotColor(bill.kind)}"></i>
              <span class="date-title">${esc(bill.title)}${seen}</span>
              <span class="date-when">${amount}<small>${esc(when)}</small></span>
            </${tag}>`;
          })
          .join("")
      : '<p class="empty-line">No bills or renewals in the next ten weeks.</p>'
  }</div>`;

  return `
    <header class="top">
      <p class="kicker">Loh Family Hub</p>
      <div class="title-row"><h1>Money</h1>
        <button type="button" class="text-btn" data-action="refresh-money">Refresh</button>
      </div>
    </header>
    ${netWorthHtml(day)}
    ${budgetHtml}
    ${bars}
    ${moneyChecklistHtml(day)}
    ${fixedCostsHtml(day)}
    ${insuranceHtml(day)}
    ${tripHtml}
    ${others}
    ${sectionHead("Upcoming bills & renewals", "", plusButton("keyDate"))}
    ${billHtml}
    <p class="footnote">Figures synced from the household expense log. <a href="${MONEY_URL}">Edit variable spend in Money</a></p>`;
}

function kidSwitch() {
  const current = activeChildId();
  const kids = state.kids || [];
  return `<div class="kid-switch" role="tablist" aria-label="Child">${kids
    .map((kid) => {
      const on = kid.id === current;
      return `<button type="button" data-child="${esc(kid.id)}" role="tab" aria-selected="${on}" class="${on ? "is-on" : ""}">${esc(kid.name || kid.id)}</button>`;
    })
    .join("")}</div>`;
}


// Age-advance milestones: current band unticked, next band as
// upcoming preview, ticked items under collapsed Achieved with
// their ticked date (only when one was recorded).
function milestonesHtml(day, kid) {
  const view = L.milestoneView(kid, day);
  const current = view.current.length
    ? checkRows(view.current, "milestone")
    : '<p class="empty-line">All caught up for her age.</p>';
  const upcoming = view.upcoming.length
    ? `<p class="milestone-upcoming-head">Coming up · ${view.upcoming[0].months} months</p>${checkRows(view.upcoming, "milestone")}`
    : "";
  const achieved = view.achieved.length
    ? `<details class="milestone-achieved"><summary>Achieved · ${view.achieved.length}</summary>${checkRows(
        view.achieved.map((item) => ({ ...item, sub: item.doneOn ? L.formatDayMonthYear(item.doneOn) : "" })),
        "milestone"
      )}</details>`
    : "";
  return `<div class="card list-card">${current}${upcoming}${inlineAdd("milestone", "", "Add a milestone")}${achieved}<p class="milestone-source">Based on HPB Child Health Booklet developmental checklists (90% of Singapore children by this age) — not a clinical record.</p></div>`;
}

function bornChildHtml(day, kid) {
  const born = kid.bornDate;
  const age = L.ageParts(born, day);
  const birthday = L.nextBirthday(born, day);
  const showBanner = birthday.days <= 21;
  const weekday = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][L.parseISO(birthday.date).getUTCDay()];
  const kicker = birthday.days === 0 ? "Today" : birthday.days <= 7 ? `Coming up ${weekday}` : "Coming up";
  const headline = birthday.days === 0 ? `${birthday.label} today` : `${birthday.label} in ${birthday.days} day${birthday.days === 1 ? "" : "s"}`;
  const banner = showBanner
    ? `<section class="hero hero-birthday">
        <p class="hero-kicker">${esc(kicker)}</p>
        <h2>${esc(headline)}</h2>
        <p>${esc(L.formatLong(birthday.date))}</p>
      </section>`
    : "";
  const sleep = kid.sleep || {};
  const vaccines = kid.vaccines || [];
  const letter = (kid.name || "?").slice(0, 1);
  return `
    ${kidSwitch()}
    <header class="top anya-top">
      <span class="avatar">${esc(letter)}</span>
      <div>
        <p class="kicker">Daughter</p>
        <h1>${esc(kid.name)}</h1>
        <p class="lede">Born ${esc(L.formatDayMonthYear(born))} · ${esc(age.label)}</p>
      </div>
    </header>
    ${banner}
    ${childcareHtml(day, kid)}
    ${sectionHead("Milestones", "", plusButton("milestone"))}
    ${milestonesHtml(day, kid)}
    <button type="button" class="note-card" data-edit="notes">${esc(kid.notes || "Add a note")}</button>
    ${sectionHead("Next vaccinations", '<span class="aside">Per NCIS schedule</span>', plusButton("vaccine"))}
    <div class="card list-card">${
      vaccines.length
        ? vaccines
            .map((item) => {
              const done = item.status === "done";
              return `<div class="vax-row${done ? " is-done" : ""}">
                <button type="button" class="vax-toggle" data-vax="${esc(item.id)}" aria-pressed="${done}" aria-label="${done ? "Mark due" : "Mark done"}">${done ? "✓" : syringeSvg()}</button>
                <span class="agenda-copy"><b>${esc(item.name)}</b>${item.notes ? `<small>${esc(item.notes)}</small>` : ""}</span>
                ${pencilButton("vaccine", item.id)}
              </div>`;
            })
            .join("")
        : '<p class="empty-line">No vaccinations listed.</p>'
    }</div>
    ${sectionHead("Sleep", '<span class="aside">Usual rhythm</span>', `<button type="button" class="text-btn" data-edit="sleep">Edit</button>`)}
    <div class="sleep-grid">
      <div class="sleep-tile naps"><span>Naps</span><b>${esc(sleep.napsPerDay ?? "—")} a day</b><small>${esc(sleep.napNote || "")}</small></div>
      <div class="sleep-tile bed"><span>Bedtime</span><b>${esc(L.formatBedtime(sleep.bedtime))}</b><small>${esc(sleep.bedtimeNote || "")}</small></div>
    </div>
    ${renewalsHtml(day, kid)}`;
}

function pregnancyCardHtml(day, kid) {
  const t = L.pregnancyTimeline(kid.dueDate, day);
  if (!t || !t.checkpoints.length) return "";
  const pct = Math.round(t.progress * 100);
  const rows = t.checkpoints
    .map((item) => {
      const when = `${L.formatDayMonthYear(item.from)} to ${L.formatDayMonthYear(item.to)}`;
      const tag = item.status === "now" ? "Now" : item.status === "past" ? "Window passed" : `Weeks ${item.fromWeek}-${item.toWeek}`;
      return `<div class="date-row preg-row ${esc(item.status)}"><span class="date-title">${esc(item.label)}<small>${esc(when)}</small></span><span class="date-when">${esc(tag)}</span></div>`;
    })
    .join("");
  return `
    <section class="card preg-card">
      <p class="hero-kicker">${esc(t.trimester)} trimester</p>
      <h2>${esc(t.label)}</h2>
      <div class="preg-bar" role="img" aria-label="${pct} percent of the way to the due date"><span style="width:${pct}%"></span></div>
      <p class="preg-sub">${t.weeksToGo} weeks${t.extraDays ? ` ${t.extraDays} days` : ""} to go${t.next ? ` · Next: ${esc(t.next.label)}` : ""}</p>
    </section>
    ${sectionHead("Typical checkpoints", "")}
    <div class="card list-card">${rows}</div>
    <p class="fine-print">Typical Singapore timing, for orientation only. Her doctor sets the real schedule. Not medical advice.</p>`;
}

function unbornChildHtml(day, kid) {
  const countdown = L.dueCountdown(kid.dueDate, day) || "Due date not set";
  const appointments = L.antenatalFor(state, kid, familyEvents, day);
  const letter = (kid.name || "?").slice(0, 1);
  const appointmentHtml = appointments.length
    ? appointments
        .map((item) => {
          const when = item.date ? L.formatDayMonthYear(item.date) : "";
          const where = item.where ? `<small>${esc(item.where)}</small>` : "";
          return `<div class="date-row"><span class="date-title">${esc(item.title)}${where}</span><span class="date-when">${esc(when)}</span></div>`;
        })
        .join("")
    : '<p class="empty-line">No antenatal appointments tagged to her yet.</p>';
  return `
    ${kidSwitch()}
    <header class="top anya-top">
      <span class="avatar">${esc(letter)}</span>
      <div>
        <p class="kicker">On the way</p>
        <h1>${esc(kid.name)}</h1>
        <p class="lede">${kid.dueDate ? `Due ${esc(L.formatDayMonthYear(kid.dueDate))}` : "Due date not set"}</p>
      </div>
    </header>
    <section class="hero hero-baby">
      <p class="hero-kicker">Due date</p>
      <h2>${esc(countdown)}</h2>
      <p>${kid.dueDate ? esc(L.formatLong(kid.dueDate)) : ""}</p>
    </section>
    ${pregnancyCardHtml(day, kid)}
    ${sectionHead("Antenatal appointments", "")}
    <div class="card list-card">${appointmentHtml}</div>
    ${sectionHead("Baby prep", "", plusButton("kidprep"))}
    <div class="card list-card">${checkRows(kid.prep || [], "kidprep")}${inlineAdd("kidprep", "", "Add a prep item")}</div>
    ${renewalsHtml(day, kid)}
    <button type="button" class="text-btn" data-edit="born">Set birth date</button>`;
}

function travelLinksHtml() {
  // Packing list lives in Docs (Kids & travel) since Folder links retired.
  return (Array.isArray(state.docs) ? state.docs : [])
    .filter((doc) => doc && /packing/i.test(doc.title || "") && L.safeUrl(doc.url))
    .map((doc) => `<a class="text-btn" href="${esc(L.safeUrl(doc.url))}" target="_blank" rel="noopener noreferrer">${esc(doc.title)}</a>`)
    .join("");
}

function tripPrepCardHtml(trip) {
  const when = `${L.formatDayMonth(trip.start)} – ${L.formatDayMonthYear(trip.end)}`;
  const togo = trip.daysToGo === 1 ? "1 day to go" : `${trip.daysToGo} days to go`;
  const rows = trip.items.length
    ? trip.items
        .map((item) =>
          item.derived
            ? `<div class="check-row is-derived${item.done ? " is-done" : ""}">
            <input type="checkbox" disabled ${item.done ? "checked" : ""} aria-label="${esc(item.text)}">
            <span>${esc(item.text)}<small class="aside">From trip details</small></span>
          </div>`
            : `<div class="check-row${item.done ? " is-done" : ""}">
            <input type="checkbox" data-check="tripitem" data-id="${esc(`${trip.id}|${item.id}`)}" ${item.done ? "checked" : ""} aria-label="${esc(item.text)}">
            <span>${esc(item.text)}</span>
            ${pencilButton("tripitem", `${trip.id}|${item.id}`)}
          </div>`
        )
        .join("")
    : '<p class="empty-line">Nothing here yet.</p>';
  const stayRows = (trip.stays || [])
    .map(
      (stay) => `<div class="check-row"><span><b>${esc(stay.name)}</b>${stay.checkIn ? `<small class="aside">${esc(L.formatDayMonth(stay.checkIn))} – ${esc(L.formatDayMonth(stay.checkOut))}</small>` : ""}</span>${pencilButton("tripstay", `${trip.id}|${stay.id}`)}</div>`
    )
    .join("");
  const flightRows = (trip.flights || [])
    .map((flight) => {
      const route = [flight.from, flight.to].filter(Boolean).join(" → ");
      const label = [flight.label, route].filter(Boolean).join(" · ") || "Flight";
      return `<div class="check-row"><span><b>${esc(label)}</b><small class="aside">${esc(L.formatDayMonthYear(flight.departDate))}</small></span>${pencilButton("tripflight", `${trip.id}|${flight.id}`)}</div>`;
    })
    .join("");
  const note = (kind, label, text) =>
    `<button type="button" class="note-card" data-edit="tripnote" data-id="${esc(`${trip.id}|${kind}`)}"><b>${esc(label)}</b><br>${esc(text || `Add ${label.toLowerCase()}`)}</button>`;
  const links = travelLinksHtml();
  return `<section class="card trip-prep">
    <p class="hero-kicker">${esc(trip.title)} · ${esc(togo)}</p>
    <h3>${esc(when)} · ${trip.nights} night${trip.nights === 1 ? "" : "s"}</h3>
    <p class="lede"><b>${esc(trip.hotelBooked ? "Stay" : "Hotel")}:</b> ${esc(trip.hotel)}</p>
    ${trip.notes ? `<p class="lede">${esc(trip.notes)}</p>` : ""}
    ${stayRows || flightRows ? `<div class="list-card">${stayRows}${flightRows}</div>` : ""}
    <div class="trip-actions">
      <button type="button" class="text-btn" data-edit="trip" data-id="${esc(trip.id)}">Edit trip</button>
      <button type="button" class="text-btn" data-add="tripstay" data-list="${esc(trip.id)}">+ Stay</button>
      <button type="button" class="text-btn" data-add="tripflight" data-list="${esc(trip.id)}">+ Flight</button>
      <button type="button" class="text-btn" data-add="tripplan" data-list="${esc(trip.id)}">+ Plan</button>
    </div>
    <div class="list-card">${rows}${inlineAdd("tripitem", trip.id, "Add a trip item")}</div>
    <p class="track-meta">${trip.doneCount} of ${trip.items.length} done</p>
    ${note("packing", "Packing notes", trip.packing)}
    ${note("carSeat", "Car-seat notes", trip.carSeat)}
    ${links ? `<div class="trip-actions">${links}</div>` : ""}
  </section>`;
}

function kidLinksHtml(kid) {
  const links = (Array.isArray(kid.docLinks) ? kid.docLinks : [])
    .map((link) => ({ label: link && link.label ? String(link.label) : "", url: L.safeUrl(link && link.url) }))
    .filter((link) => link.label && link.url);
  if (!links.length) return "";
  return `${sectionHead("Links", "")}<div class="card list-card">${links
    .map((link) => `<a class="date-row" href="${esc(link.url)}" target="_blank" rel="noopener noreferrer"><span class="date-title">${esc(link.label)}</span></a>`)
    .join("")}</div>`;
}

function renewalsHtml(day, kid) {
  const renewals = L.kidRenewals(state, kid, day);
  const renewalHtml = renewals.length
    ? renewals
        .map(
          (item) => `<div class="date-row">
            <i class="dot" style="background:${dotColor("renewal")}"></i>
            <span class="date-title">${esc(item.title)}${item.subtitle ? `<small>${esc(item.subtitle)}</small>` : ""}</span>
            <span class="date-when">${esc(L.formatDayMonthYear(item.date))}</span>
          </div>`
        )
        .join("")
    : '<p class="empty-line">No renewals in the next 13 months.</p>';
  // Trip prep lives on the Trips tab (9 Dec 2026), not under each
  // child; Kids keeps renewals and links only.
  return `${sectionHead("Renewals", '<span class="aside">Next 13 months</span>')}
    <div class="card list-card">${renewalHtml}</div>
    ${kidLinksHtml(kid)}`;
}

function renderKids(day) {
  const kid = kidOf(state);
  if (!kid) return `<header class="top"><h1>Kids</h1></header><p class="empty-copy">No children on file.</p>`;
  if (kid.bornDate) return bornChildHtml(day, kid);
  return unbornChildHtml(day, kid);
}

function syringeSvg() {
  return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 5l5 5M7 12l5 5M9 10l5 5M5 15l4 4M16 4l4 4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';
}

function docIcon(id) {
  if (id === "d-car") {
    return '<span class="doc-icon car"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 14h16l-1.2-4.2a2 2 0 0 0-1.9-1.4H7.1a2 2 0 0 0-1.9 1.4L4 14Z" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="7.5" cy="16.5" r="1.3" fill="currentColor"/><circle cx="16.5" cy="16.5" r="1.3" fill="currentColor"/></svg></span>';
  }
  if (id === "d-insurance") {
    return '<span class="doc-icon insurance"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5 19 6.5v5.2c0 4.2-2.8 7.2-7 8.8-4.2-1.6-7-4.6-7-8.8V6.5L12 3.5Z" fill="none" stroke="currentColor" stroke-width="1.6"/></svg></span>';
  }
  if (id === "d-home") {
    return '<span class="doc-icon home"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11.2 12 4l8 7.2V20H4v-8.8Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg></span>';
  }
  return '<span class="doc-icon archive"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16v4H4zM6 11v8h12v-8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg></span>';
}

function renderDocs(day) {
  // Docs is document links only (10 Dec 2026): the Anna pregnancy card,
  // Car card and baby2 Prep checklist were removed from this tab.
  // Underlying state (baby2/prep/car) is untouched; Anna prep lives on
  // Kids, car data remains in state for other readers.
  const docs = (state.docs || []).slice().sort((a, b) => {
    const ai = DOC_ORDER.indexOf(a.id);
    const bi = DOC_ORDER.indexOf(b.id);
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });
  return `
    <header class="top">
      <p class="kicker">Loh Family Hub</p>
      <div class="title-row"><h1>Documents</h1></div>
    </header>
    ${sectionHead("Documents", '<span class="aside">Quick links</span>', plusButton("doc"))}
    ${L.groupDocs(docs).map(({ group, docs: groupDocs }) => `
    ${sectionHead(group)}
    <div class="doc-grid">${groupDocs
      .map((doc) => {
        const href = L.safeUrl(doc.url);
        const inner = `${docIcon(doc.id)}<strong>${esc(doc.title)}</strong><span>${esc(doc.subtitle || (href ? "Open" : "Add a link"))}</span>`;
        const edit = pencilButton("doc", doc.id);
        if (!href) {
          return `<div class="doc-card">${inner}<button type="button" class="text-btn" data-edit="doc" data-id="${esc(doc.id)}">Add link</button></div>`;
        }
        return `<div class="doc-card"><a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${inner}</a>${edit}</div>`;
      })
      .join("")}</div>`).join("")}
`;
}

function captureTaskDrafts() {
  document.querySelectorAll(".family-task-add").forEach((form) => {
    const draft = tasksDraft[form.dataset.list];
    if (!draft) return;
    const title = form.querySelector("input[name='title']");
    const due = form.querySelector("input[name='due']");
    const assignee = form.querySelector("select[name='assignee']");
    if (title) draft.title = title.value;
    if (due) draft.due = due.value;
    if (assignee) draft.assignee = assignee.value;
  });
}

function render() {
  if (!state) return;
  captureTaskDrafts();
  if (state.kids && state.kids.length) ui.child = activeChildId();
  const day = today();
  const main = document.getElementById("main");
  const pages = { home: renderHome, calendar: renderCalendar, trips: renderTrips, money: renderMoney, anya: renderKids, docs: renderDocs };
  const banner = editsPaused ? '<p class="banner">Edits are paused until the hub can be read. <button type="button" data-action="reload">Reload</button></p>' : "";
  main.innerHTML = banner + pages[ui.tab](day);
  document.querySelectorAll(".tabbar button").forEach((button) => {
    const on = button.dataset.tab === ui.tab;
    button.classList.toggle("is-on", on);
    if (on) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  try {
    localStorage.setItem(TAB_KEY, ui.tab);
    localStorage.setItem(CHILD_KEY, activeChildId());
  } catch (err) {
    /* ignore */
  }
}

function onClick(event) {
  const tab = event.target.closest(".tabbar button");
  if (tab && tab.dataset.tab) {
    ui.tab = tab.dataset.tab;
    render();
    if (ui.tab === "home") loadFamilyTasks();
    return;
  }
  const root = event.target.closest("#main");
  if (!root) return;
  const childBtn = event.target.closest("[data-child]");
  if (childBtn && childBtn.dataset.child) {
    ui.child = childBtn.dataset.child;
    render();
    return;
  }
  const actionEl = event.target.closest("[data-action], [data-day], [data-week], [data-month], [data-month-day], [data-add], [data-edit], [data-vax]");
  if (!actionEl) return;
  if (actionEl.dataset.action === "reload") {
    location.reload();
    return;
  }
  if (actionEl.dataset.action === "refresh-money") {
    loadMoney();
    return;
  }
  if (actionEl.dataset.action === "family-tasks-refresh") {
    loadFamilyTasks({ force: true });
    return;
  }
  if (actionEl.dataset.action === "family-task-completed") {
    const listKey = actionEl.dataset.list === "shopping" ? "shopping" : "family";
    tasksShowCompleted[listKey] = !tasksShowCompleted[listKey];
    render();
    return;
  }
  if (actionEl.dataset.action === "family-task-delete") {
    const listKey = actionEl.dataset.list === "shopping" ? "shopping" : "family";
    const taskId = actionEl.dataset.id || "";
    const title = actionEl.dataset.title || "this task";
    if (!taskId || tasksBusy) return;
    if (!window.confirm(`Delete “${title}”?`)) return;
    familyTaskAction({ action: "delete", list: listKey, taskId }, "Couldn't delete that task.");
    return;
  }
  if (actionEl.dataset.action === "cal-mode") {
    ui.calMode = actionEl.dataset.value === "week" ? "week" : "month";
    if (ui.calMode === "week" && ui.calDay) ui.calWeek = L.weekStart(ui.calDay);
    render();
    return;
  }
  if (actionEl.dataset.monthDay) {
    ui.calDay = actionEl.dataset.monthDay;
    ui.calMonth = L.monthKey(ui.calDay);
    ui.calWeek = L.weekStart(ui.calDay);
    render();
    return;
  }
  if (actionEl.dataset.month != null && actionEl.dataset.month !== "") {
    const step = Number(actionEl.dataset.month);
    if (step === 0) {
      ui.calMonth = L.monthKey(today());
      ui.calDay = today();
      ui.calWeek = L.weekStart(today());
    } else {
      ui.calMonth = L.shiftMonth(ui.calMonth || L.monthKey(today()), step);
    }
    render();
    return;
  }
  if (actionEl.dataset.action === "money-month") {
    ui.moneyMonth = actionEl.dataset.value === "current" ? "current" : "last";
    render();
    return;
  }
  if (actionEl.dataset.action === "toggle-cancelled") {
    ui.showCancelled = !ui.showCancelled;
    render();
    return;
  }
  if (actionEl.dataset.action === "restock-more") {
    ui.restockMore = !ui.restockMore;
    render();
    return;
  }
  if (actionEl.dataset.action === "restock") {
    const text = actionEl.dataset.text || "";
    const listId = actionEl.dataset.list || "";
    const list = (state.lists || []).find((row) => row.id === listId) || L.shoppingList(state);
    if (list && L.hasOpenListItem(list.items || [], text)) {
      flash(`${text} is already on the list.`);
      return;
    }
    commit((draft) => {
      const target = (draft.lists || []).find((row) => row.id === listId) || L.shoppingList(draft);
      if (!target) return;
      target.items = target.items || [];
      if (L.hasOpenListItem(target.items, text)) return;
      target.items.push({ id: uid(), text, done: false });
    });
    return;
  }
  if (actionEl.dataset.action === "goto-kids") {
    ui.tab = "kids";
    if (actionEl.dataset.child) ui.child = actionEl.dataset.child;
    render();
    return;
  }
  if (actionEl.dataset.action === "goto-trips") {
    ui.tab = "trips";
    render();
    window.scrollTo({ top: 0 });
    return;
  }
  if (actionEl.dataset.action === "goto-money-checklist") {
    ui.tab = "money";
    ui.moneyMonth = "last";
    render();
    document.getElementById("month-end-checklist")?.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }
  if (actionEl.dataset.action === "request-change") {
    openRequestEditor({
      eventTitle: actionEl.dataset.title || "",
      eventDate: actionEl.dataset.date || today(),
      owner: actionEl.dataset.owner || "WL",
      eventStart: actionEl.dataset.start || "",
      eventEnd: actionEl.dataset.end || "",
    });
    return;
  }
  if (actionEl.dataset.action === "request-add") {
    openRequestEditor(null);
    return;
  }
  if (actionEl.dataset.action === "withdraw-request") {
    const requestId = actionEl.dataset.id || "";
    commit((draft) => {
      L.withdrawEditRequest(draft, requestId);
    });
    return;
  }
  if (actionEl.dataset.action === "clear-home") {
    ui.homeDay = null;
    render();
    return;
  }
  if (actionEl.dataset.action === "clear-cal") {
    ui.calDay = null;
    render();
    return;
  }
  if (actionEl.dataset.day) {
    if (ui.tab === "calendar") ui.calDay = ui.calDay === actionEl.dataset.day ? null : actionEl.dataset.day;
    else ui.homeDay = ui.homeDay === actionEl.dataset.day ? null : actionEl.dataset.day;
    render();
    return;
  }
  if (actionEl.dataset.week != null && actionEl.dataset.week !== "") {
    const step = Number(actionEl.dataset.week);
    const base = ui.calWeek || L.weekStart(today());
    ui.calWeek = step === 0 ? L.weekStart(today()) : L.addDays(base, step * 7);
    ui.calDay = null;
    render();
    return;
  }
  if (actionEl.dataset.vax) {
    const id = actionEl.dataset.vax;
    commit((draft) => {
      writeKid(draft, (kid) => {
        const item = (kid.vaccines || []).find((row) => row.id === id);
        if (item) item.status = item.status === "done" ? "due" : "done";
      });
    });
    return;
  }
  if (actionEl.dataset.add) {
    const mode = actionEl.dataset.add === "milestone" ? "milestone" : actionEl.dataset.add;
    if (mode === "fixedItem" || mode === "insurance") return;
    if (mode === "milestone" || mode === "kidprep") {
      document.querySelector(`.inline-add[data-inline="${mode}"] input`)?.focus();
      return;
    }
    openEditor(mode, "", actionEl.dataset.list || "");
    return;
  }
  if (actionEl.dataset.edit) {
    openEditor(actionEl.dataset.edit, actionEl.dataset.id || "", actionEl.dataset.list || "");
  }
}

// Copies the default checklist into the hub on the first edit, so a tick
// or a new item never leaves the other defaults behind.
function tripPrepOf(draft, tripId) {
  if (!draft.tripPrep[tripId] || typeof draft.tripPrep[tripId] !== "object") draft.tripPrep[tripId] = {};
  const prep = draft.tripPrep[tripId];
  if (!Array.isArray(prep.items)) prep.items = L.defaultTripItems();
  return prep;
}

function onChange(event) {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || !input.dataset.check) return;
  if (input.dataset.check === "familytask") {
    const listKey = input.dataset.list === "shopping" ? "shopping" : "family";
    familyTaskAction(
      { action: input.checked ? "complete" : "reopen", list: listKey, taskId: input.dataset.id || "" },
      "Couldn't update that task."
    );
    return;
  }
  const id = input.dataset.id;
  const listId = input.dataset.list;
  const done = input.checked;
  const kind = input.dataset.check;
  commit((draft) => {
    if (kind === "list") {
      const list = draft.lists.find((row) => row.id === listId);
      const item = list && (list.items || []).find((row) => row.id === id);
      if (item) {
        item.done = done;
        // Stamp for the bought-items auto-clear (visibleListItems);
        // unticking removes it so the item stays on display.
        if (done) item.doneAt = today();
        else delete item.doneAt;
      }
    } else if (kind === "milestone") {
      writeKid(draft, (kid) => {
        kid.milestones = kid.milestones || [];
        let item = kid.milestones.find((row) => row.id === id || row.catalogueId === id);
        if (!item) {
          // First tick of a catalogue item materialises its row.
          const cat = L.milestoneView(kid, today());
          const found = [...cat.current, ...cat.upcoming, ...cat.achieved].find((row) => row.id === id || row.catalogueId === id);
          if (!found) return;
          item = { id: found.catalogueId || found.id, catalogueId: found.catalogueId, text: found.text, done: false };
          kid.milestones.push(item);
        }
        item.done = done;
        if (done) item.doneOn = today();
        else delete item.doneOn;
      });
    } else if (kind === "prep") {
      const item = draft.baby2.prep.find((row) => row.id === id);
      if (item) item.done = done;
    } else if (kind === "kidprep") {
      writeKid(draft, (kid) => {
        const item = (kid.prep || []).find((row) => row.id === id);
        if (item) item.done = done;
      });
    } else if (kind === "tripitem") {
      const [tripId, itemId] = String(id).split("|");
      const item = tripPrepOf(draft, tripId).items.find((row) => row.id === itemId);
      if (item) item.done = done;
    } else if (kind === "moneystep") {
      const [month, step] = String(id).split("|");
      if (step !== "pay" && step !== "reclaim") return;
      draft.moneyChecklist.months[month] = { ...(draft.moneyChecklist.months[month] || {}), [step]: done };
    } else if (kind === "owed") {
      const ids = new Set(draft.moneyChecklist.settledIds.map(String));
      if (done) ids.add(String(id));
      else ids.delete(String(id));
      draft.moneyChecklist.settledIds = [...ids];
    }
  });
}

function onSubmit(event) {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || !form.dataset.inline) return;
  event.preventDefault();
  if (form.dataset.inline === "familytask") {
    const listKey = form.dataset.list === "shopping" ? "shopping" : "family";
    const titleInput = form.querySelector("input[name='title']");
    const dueInput = form.querySelector("input[name='due']");
    const assigneeSelect = form.querySelector("select[name='assignee']");
    const title = titleInput ? titleInput.value.trim() : "";
    if (!title || tasksBusy) return;
    const payload = { action: "add", list: listKey, title };
    if (listKey === "family") {
      payload.assignee = assigneeSelect ? assigneeSelect.value : "Both";
      payload.due = dueInput && dueInput.value ? dueInput.value : null;
    }
    familyTaskAction(payload, "Couldn't add that task.").then((ok) => {
      if (!ok) return; // keep the typed text in the box
      tasksDraft[listKey] = { title: "", due: "", assignee: "Both" };
      if (titleInput) titleInput.value = "";
      if (dueInput) dueInput.value = "";
      render();
    });
    return;
  }
  const input = form.querySelector("input");
  const text = input.value.trim();
  if (!text) return;
  const kind = form.dataset.inline;
  const listId = form.dataset.list;
  input.value = "";
  commit((draft) => {
    if (kind === "list") {
      const list = draft.lists.find((row) => row.id === listId);
      if (!list) return;
      list.items = list.items || [];
      list.items.push({ id: uid(), text, done: false });
    } else if (kind === "milestone") {
      writeKid(draft, (kid) => {
        kid.milestones = kid.milestones || [];
        kid.milestones.push({ id: uid(), text, done: false });
      });
    } else if (kind === "prep") {
      draft.baby2.prep.push({ id: uid(), text, done: false });
    } else if (kind === "kidprep") {
      writeKid(draft, (kid) => {
        kid.prep = kid.prep || [];
        kid.prep.push({ id: uid(), text, done: false });
      });
    } else if (kind === "tripitem") {
      tripPrepOf(draft, listId).items.push({ id: uid(), text, done: false });
    }
  });
}

function field(name, type, label, value) {
  const wrap = document.createElement("label");
  wrap.className = "field";
  const span = document.createElement("span");
  span.textContent = label;
  const input = document.createElement("input");
  input.name = name;
  input.type = type;
  input.value = value == null ? "" : String(value);
  if (type === "number") {
    input.min = "0";
    input.step = name === "napsPerDay" ? "1" : "0.01";
    if (name === "napsPerDay") input.max = "8";
  }
  wrap.append(span, input);
  return wrap;
}

function area(name, label, value) {
  const wrap = document.createElement("label");
  wrap.className = "field";
  const span = document.createElement("span");
  span.textContent = label;
  const input = document.createElement("textarea");
  input.name = name;
  input.rows = 4;
  input.value = value || "";
  wrap.append(span, input);
  return wrap;
}

function selectField(name, label, value, options) {
  const wrap = document.createElement("label");
  wrap.className = "field";
  const span = document.createElement("span");
  span.textContent = label;
  const input = document.createElement("select");
  input.name = name;
  for (const [optionValue, optionLabel] of options) {
    const option = document.createElement("option");
    option.value = optionValue;
    option.textContent = optionLabel;
    if (optionValue === value) option.selected = true;
    input.append(option);
  }
  wrap.append(span, input);
  return wrap;
}

function findItem(mode, id, listId) {
  if (!id) return null;
  if (mode === "list") {
    const list = state.lists.find((row) => row.id === listId) || L.shoppingList(state);
    return list && (list.items || []).find((row) => row.id === id);
  }
  if (mode === "milestone") {
    const kid = kidOf(state);
    return kid && (kid.milestones || []).find((row) => row.id === id);
  }
  if (mode === "prep") return state.baby2.prep.find((row) => row.id === id);
  if (mode === "kidprep") {
    const kid = kidOf(state);
    return kid && (kid.prep || []).find((row) => row.id === id);
  }
  if (mode === "vaccine") {
    const kid = kidOf(state);
    return kid && (kid.vaccines || []).find((row) => row.id === id);
  }
  if (mode === "keyDate") return state.keyDates.find((row) => row.id === id);
  if (mode === "doc") return state.docs.find((row) => row.id === id);
  if (mode === "tripref") return findTripPart(state, id);
  if (mode === "trip") return (state.trips || []).find((row) => row.id === id) || null;
  if (mode === "tripstay" || mode === "tripflight" || mode === "tripplan") {
    const [tripId, partId] = String(id).split("|");
    if (mode === "tripplan") {
      const trip = (state.trips || []).find((row) => row.id === tripId);
      return trip && Array.isArray(trip.itinerary) ? trip.itinerary.find((row) => row.id === partId) || null : null;
    }
    return findTripPart(state, `${tripId}|${mode === "tripstay" ? "stay" : "flight"}|${partId}`);
  }
  if (mode === "tripitem") {
    const [tripId, itemId] = String(id).split("|");
    const view = L.tripPrepView(state, "0000-01-01", 100000).find((row) => row.id === tripId);
    return view ? view.items.find((row) => row.id === itemId) || null : null;
  }
  if (mode === "tripnote") {
    const [tripId, kind] = String(id).split("|");
    const prep = state.tripPrep && state.tripPrep[tripId];
    return { text: prep && typeof prep[kind] === "string" ? prep[kind] : "" };
  }
  return null;
}

// id is "tripId|kind|itemId", kind is stay, flight or car.
function findTripPart(source, id) {
  const [tripId, kind, itemId] = String(id || "").split("|");
  const trip = (source.trips || []).find((row) => row.id === tripId);
  const list = trip && trip[`${kind}s`];
  return Array.isArray(list) ? list.find((row) => row.id === itemId) || null : null;
}

// Request-change / add-event sheet. Reuses the editor dialog; the
// save queues state.editRequests via commit (the normal save path).
function openRequestEditor(event) {
  editor.mode = event ? "requestChange" : "requestAdd";
  editor.id = "";
  editor.listId = "";
  editor.request = event || null;
  const dialog = document.getElementById("editor");
  const fields = document.getElementById("editor-fields");
  const title = document.getElementById("editor-title");
  const del = document.getElementById("editor-delete");
  fields.replaceChildren();
  del.hidden = true;
  const note = document.createElement("p");
  note.className = "family-note";
  note.textContent = EDIT_REQUEST_NOTE;
  fields.append(note);
  if (event) {
    title.textContent = "Request a change";
    const what = document.createElement("p");
    what.className = "family-note";
    what.textContent = `${event.eventTitle} · ${L.formatWeekdayDayMonth(event.eventDate)}${event.eventStart ? ` · ${event.eventStart}${event.eventEnd ? `–${event.eventEnd}` : ""}` : ""} · ${event.owner === "ZL" ? "Zhen Ling" : event.owner === "Family" ? "Family" : "Wei Liang"}`;
    fields.append(what);
    fields.append(selectField("reqType", "What", "edit", [["edit", "Change it"], ["cancel", "Cancel it"]]));
    fields.append(field("newTitle", "text", "New title", event.eventTitle));
    fields.append(field("newDate", "date", "New date", event.eventDate));
    fields.append(field("newTime", "time", "New start time", event.eventStart || ""));
    fields.append(field("newEndTime", "time", "New end time", event.eventEnd || ""));
    const endHint = document.createElement("p");
    endHint.className = "family-note";
    endHint.textContent = "Moving only the start keeps the same duration — the end shifts with it.";
    fields.append(endHint);
    fields.append(area("note", "Note for Willow (optional)", ""));
  } else {
    title.textContent = "Add an event";
    fields.append(field("title", "text", "Title", ""));
    fields.append(field("date", "date", "Date", ui.calDay || today()));
    fields.append(field("time", "time", "Start time (optional)", ""));
    fields.append(field("endTime", "time", "End time (optional)", ""));
    fields.append(selectField("who", "Whose calendar", "Family", [["Family", "Family"], ["WL", "Wei Liang"], ["ZL", "Zhen Ling"]]));
    fields.append(area("note", "Note for Willow (optional)", ""));
  }
  if (typeof dialog.showModal === "function") dialog.showModal();
  const first = fields.querySelector("input, textarea, select");
  if (first) first.focus();
}

function openEditor(mode, id, listId) {
  if (mode === "fixedItem" || mode === "insurance") return;
  editor.mode = mode;
  editor.id = id || "";
  editor.listId = listId || "";
  const dialog = document.getElementById("editor");
  const fields = document.getElementById("editor-fields");
  const title = document.getElementById("editor-title");
  const del = document.getElementById("editor-delete");
  fields.replaceChildren();
  del.hidden = !id || mode === "notes" || mode === "sleep" || mode === "born" || mode === "tripref" || mode === "tripnote";
  del.textContent = "Delete";
  del.dataset.armed = "";
  const item = findItem(mode, id, listId);
  if (mode === "list" || mode === "milestone" || mode === "prep" || mode === "kidprep") {
    title.textContent = id ? "Edit item" : "Add item";
    fields.append(field("text", "text", "Item", item ? item.text : ""));
  } else if (mode === "vaccine") {
    title.textContent = id ? "Edit vaccination" : "Add vaccination";
    fields.append(field("name", "text", "Name", item ? item.name : ""));
    fields.append(field("notes", "text", "Note", item ? item.notes || "" : "Per NCIS schedule"));
    fields.append(selectField("status", "Status", item ? item.status || "due" : "due", [["due", "Due"], ["done", "Done"]]));
  } else if (mode === "keyDate") {
    title.textContent = id ? "Edit date" : "Add a date";
    fields.append(field("title", "text", "Title", item ? item.title : ""));
    fields.append(field("date", "date", "Date", item ? item.date : today()));
    fields.append(
      selectField("kind", "Kind", item ? item.kind || "task" : "task", [
        ["bill", "Bill"],
        ["renewal", "Renewal"],
        ["subscription", "Subscription"],
        ["birthday", "Birthday"],
        ["home", "Home"],
        ["family", "Family"],
        ["task", "Task"],
        ["professional", "Professional"],
        ["document", "Document"],
        ["car", "Car"],
        ["trip", "Trip"],
      ])
    );
    fields.append(field("notes", "text", "Note (optional)", item ? item.notes || "" : ""));
    fields.append(
      selectField("recur", "Repeats", item && item.recur ? item.recur : "", [
        ["", "Does not repeat"],
        ["monthly", "Monthly"],
        ["quarterly", "Quarterly"],
        ["annual", "Every year"],
      ])
    );
    fields.append(field("endsOn", "date", "Stops after (optional)", item ? item.endsOn || "" : ""));
    fields.append(selectField("child", "Child (optional)", item && item.child ? item.child : "", [["", "None"], ["anya", "Anya"], ["anna", "Anna"]]));
  } else if (mode === "tripitem") {
    title.textContent = "Edit trip item";
    fields.append(field("text", "text", "Item", item ? item.text : ""));
  } else if (mode === "tripnote") {
    const kind = String(id).split("|")[1];
    title.textContent = kind === "carSeat" ? "Car-seat notes" : "Packing notes";
    fields.append(area("note", "Note", item ? item.text : ""));
  } else if (mode === "tripref") {
    title.textContent = "Booking ref";
    fields.append(field("bookingRef", "text", "Booking ref", item ? item.bookingRef || "" : ""));
  } else if (mode === "trip") {
    title.textContent = id ? "Edit trip" : "Add a trip";
    fields.append(field("title", "text", "Title", item ? item.title : ""));
    fields.append(field("start", "date", "First day", item ? item.start : today()));
    fields.append(field("end", "date", "Last day", item ? item.end : today()));
    fields.append(area("notes", "Notes (optional)", item ? item.notes || "" : ""));
  } else if (mode === "tripstay" || mode === "tripflight" || mode === "tripplan") {
    // No booking-ref field here by design: refs stay live-row-only
    // via the trip card's ref button / Muse helper, never typed
    // into a form that could end up in a screenshot or the seed.
    const tripId = id ? String(id).split("|")[0] : listId;
    const trip = (state.trips || []).find((row) => row.id === tripId) || {};
    if (mode === "tripplan") {
      title.textContent = id ? "Edit plan item" : "Add a plan item";
      fields.append(field("date", "date", "Date", item ? item.date : trip.start || today()));
      fields.append(field("time", "time", "Time (optional)", item ? item.time || "" : ""));
      fields.append(field("title", "text", "Plan", item ? item.title : ""));
      fields.append(area("notes", "Notes (optional)", item ? item.notes || "" : ""));
      fields.append(field("mapsUrl", "url", "Maps link (optional)", item ? item.mapsUrl || "" : ""));
    } else if (mode === "tripstay") {
      title.textContent = id ? "Edit stay" : "Add a stay";
      fields.append(field("name", "text", "Hotel name", item ? item.name : ""));
      fields.append(field("address", "text", "Address (optional)", item ? item.address || "" : ""));
      fields.append(field("checkIn", "date", "Check-in", item ? item.checkIn : trip.start || today()));
      fields.append(field("checkInTime", "time", "Check-in from (optional)", item ? item.checkInTime || "" : ""));
      fields.append(field("checkOut", "date", "Check-out", item ? item.checkOut : trip.end || today()));
      fields.append(field("checkOutTime", "time", "Check-out by (optional)", item ? item.checkOutTime || "" : ""));
      fields.append(field("phone", "tel", "Phone (optional)", item ? item.phone || "" : ""));
      fields.append(area("notes", "Notes (optional)", item ? item.notes || "" : ""));
    } else {
      title.textContent = id ? "Edit flight" : "Add a flight";
      fields.append(field("label", "text", "Flight number", item ? item.label || "" : ""));
      fields.append(field("from", "text", "From", item ? item.from || "" : ""));
      fields.append(field("to", "text", "To", item ? item.to || "" : ""));
      fields.append(field("departDate", "date", "Departs", item ? item.departDate : trip.start || today()));
      fields.append(field("departTime", "time", "Departure time (optional)", item ? item.departTime || "" : ""));
      fields.append(field("departNote", "text", "Departure note (optional)", item ? item.departNote || "" : ""));
      fields.append(field("arriveDate", "date", "Arrives (optional)", item ? item.arriveDate || "" : ""));
      fields.append(field("arriveTime", "time", "Arrival time (optional)", item ? item.arriveTime || "" : ""));
      fields.append(field("arriveNote", "text", "Arrival note (optional)", item ? item.arriveNote || "" : ""));
      fields.append(area("notes", "Notes (optional)", item ? item.notes || "" : ""));
    }
  } else if (mode === "doc") {
    title.textContent = id ? "Edit document" : "Add a document";
    fields.append(field("title", "text", "Title", item ? item.title : ""));
    fields.append(field("subtitle", "text", "Subtitle", item ? item.subtitle || "" : ""));
    fields.append(field("url", "url", "Link", item ? item.url || "" : ""));
  } else if (mode === "notes") {
    const kid = kidOf(state);
    title.textContent = kid ? `${kid.name}'s note` : "Note";
    fields.append(area("notes", "Note", kid ? kid.notes || "" : ""));
  } else if (mode === "born") {
    const kid = kidOf(state);
    title.textContent = "Birth date";
    del.hidden = true;
    fields.append(field("bornDate", "date", "Born", kid && kid.bornDate ? kid.bornDate : today()));
  } else if (mode === "sleep") {
    title.textContent = "Sleep";
    const kid = kidOf(state);
    const sleep = (kid && kid.sleep) || {};
    fields.append(field("napsPerDay", "number", "Naps a day", sleep.napsPerDay ?? 2));
    fields.append(field("napNote", "text", "Nap note", sleep.napNote || ""));
    fields.append(field("bedtime", "time", "Bedtime", sleep.bedtime || "19:00"));
    fields.append(field("bedtimeNote", "text", "Bedtime note", sleep.bedtimeNote || ""));
  }
  if (typeof dialog.showModal === "function") dialog.showModal();
  const first = fields.querySelector("input, textarea, select");
  if (first) first.focus();
}

// Applies a trip/stay/flight editor save to a draft and returns the
// affected trip (or null when it no longer exists). Existing fields
// the form does not show — bookingRef, mapsUrl, cars — are preserved
// because only the form's own fields are assigned.
function applyTripEdit(draft, mode, id, listId, values) {
  draft.trips = Array.isArray(draft.trips) ? draft.trips : [];
  if (mode === "trip") {
    if (id) {
      const trip = draft.trips.find((row) => row.id === id);
      if (trip) Object.assign(trip, values);
      return trip || null;
    }
    const trip = { id: uid(), ...values, stays: [], flights: [], cars: [], itinerary: [] };
    draft.trips.push(trip);
    return trip;
  }
  const tripId = id ? String(id).split("|")[0] : listId;
  const partId = id ? String(id).split("|")[1] : "";
  const trip = draft.trips.find((row) => row.id === tripId);
  if (!trip) return null;
  const key = mode === "tripstay" ? "stays" : mode === "tripflight" ? "flights" : "itinerary";
  trip[key] = Array.isArray(trip[key]) ? trip[key] : [];
  if (partId) {
    const part = trip[key].find((row) => row.id === partId);
    if (part) Object.assign(part, values);
  } else {
    trip[key].push({ id: uid(), ...values });
  }
  return trip;
}

function onEditorSubmit(event) {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  const text = (name) => String(data.get(name) || "").trim();
  const mode = editor.mode;
  const id = editor.id;
  const listId = editor.listId;
  if (mode === "fixedItem" || mode === "insurance") {
    document.getElementById("editor").close();
    return;
  }
  if (mode === "requestChange" || mode === "requestAdd") {
    const base = editor.request || {};
    const input =
      mode === "requestAdd"
        ? { type: "add", owner: text("who"), eventTitle: text("title"), eventDate: text("date"), newTime: text("time"), newEndTime: text("endTime"), note: text("note") }
        : {
            type: text("reqType") === "cancel" ? "cancel" : "edit",
            owner: base.owner,
            eventTitle: base.eventTitle,
            eventDate: base.eventDate,
            eventStart: base.eventStart,
            eventEnd: base.eventEnd,
            newTitle: text("newTitle"),
            newDate: text("newDate"),
            newTime: text("newTime"),
            newEndTime: text("newEndTime"),
            note: text("note"),
          };
    const built = L.buildEditRequest(input, uid(), new Date().toISOString());
    if (built.error) {
      flash(built.error);
      return; // keep the sheet open so the fix is one field away
    }
    commit((draft) => {
      L.addEditRequest(draft, built.request);
    });
    document.getElementById("editor").close();
    flash("Saved — Willow will apply it, usually at the next morning sync.");
    return;
  }
  if (mode === "trip" || mode === "tripstay" || mode === "tripflight" || mode === "tripplan") {
    const values =
      mode === "trip"
        ? { title: text("title"), start: text("start"), end: text("end"), notes: text("notes") }
        : mode === "tripplan"
          ? { date: text("date"), time: text("time"), title: text("title"), notes: text("notes"), mapsUrl: text("mapsUrl") }
          : mode === "tripstay"
          ? {
              name: text("name"),
              address: text("address"),
              checkIn: text("checkIn"),
              checkInTime: text("checkInTime"),
              checkOut: text("checkOut"),
              checkOutTime: text("checkOutTime"),
              phone: text("phone"),
              notes: text("notes"),
            }
          : {
              label: text("label"),
              from: text("from"),
              to: text("to"),
              departDate: text("departDate"),
              departTime: text("departTime"),
              departNote: text("departNote"),
              arriveDate: text("arriveDate"),
              arriveTime: text("arriveTime"),
              arriveNote: text("arriveNote"),
              notes: text("notes"),
            };
    const candidate = applyTripEdit(clone(state), mode, id, listId, values);
    const check = candidate ? L.validateTrip(candidate) : { ok: false, errors: ["That trip no longer exists."] };
    if (!check.ok) {
      flash(check.errors[0]);
      return; // keep the editor open so the fix is one field away
    }
    commit((draft) => {
      applyTripEdit(draft, mode, id, listId, values);
    });
    document.getElementById("editor").close();
    return;
  }
  commit((draft) => {
    if (mode === "list" || mode === "milestone" || mode === "prep" || mode === "kidprep") {
      if (!text("text")) return;
      const apply = (list) => {
        if (id) {
          const item = list.find((row) => row.id === id);
          if (item) item.text = text("text");
        } else list.push({ id: uid(), text: text("text"), done: false });
      };
      if (mode === "list") {
        const list = draft.lists.find((row) => row.id === listId) || draft.lists[0];
        if (!list) return;
        list.items = list.items || [];
        apply(list.items);
      } else if (mode === "milestone") {
        writeKid(draft, (kid) => {
          kid.milestones = kid.milestones || [];
          apply(kid.milestones);
        });
      } else if (mode === "kidprep") {
        writeKid(draft, (kid) => {
          kid.prep = kid.prep || [];
          apply(kid.prep);
        });
      } else apply(draft.baby2.prep);
    } else if (mode === "vaccine") {
      if (!text("name")) return;
      writeKid(draft, (kid) => {
        kid.vaccines = kid.vaccines || [];
        if (id) {
          const item = kid.vaccines.find((row) => row.id === id);
          if (!item) return;
          item.name = text("name");
          item.notes = text("notes");
          item.status = text("status") === "done" ? "done" : "due";
        } else {
          kid.vaccines.push({ id: uid(), name: text("name"), notes: text("notes"), status: text("status") === "done" ? "done" : "due" });
        }
      });
    } else if (mode === "keyDate") {
      if (!text("title") || !text("date")) return;
      const next = { title: text("title"), date: text("date"), kind: text("kind") || "task", notes: text("notes"), child: text("child") };
      if (["monthly", "quarterly", "annual"].includes(text("recur"))) next.recur = text("recur");
      if (text("endsOn")) next.endsOn = text("endsOn");
      if (id) {
        const item = draft.keyDates.find((row) => row.id === id);
        if (item) {
          Object.assign(item, next);
          if (!next.recur) delete item.recur;
          if (!next.endsOn) delete item.endsOn;
        }
      } else draft.keyDates.push({ id: uid(), ...next });
    } else if (mode === "tripitem") {
      if (!text("text")) return;
      const [tripId, itemId] = String(id).split("|");
      const item = tripPrepOf(draft, tripId).items.find((row) => row.id === itemId);
      if (item) item.text = text("text");
    } else if (mode === "tripnote") {
      const [tripId, kind] = String(id).split("|");
      if (kind !== "packing" && kind !== "carSeat") return;
      tripPrepOf(draft, tripId)[kind] = text("note");
    } else if (mode === "tripref") {
      const part = findTripPart(draft, id);
      if (part) part.bookingRef = text("bookingRef");
    } else if (mode === "doc") {
      if (!text("title")) return;
      const next = { title: text("title"), subtitle: text("subtitle"), url: text("url") };
      if (id) {
        const item = draft.docs.find((row) => row.id === id);
        if (item) Object.assign(item, next);
      } else draft.docs.push({ id: uid(), ...next });
    } else if (mode === "notes") {
      writeKid(draft, (kid) => {
        kid.notes = text("notes");
      });
    } else if (mode === "born") {
      const born = text("bornDate");
      if (!born) return;
      writeKid(draft, (kid) => {
        kid.bornDate = born;
      });
    } else if (mode === "sleep") {
      const naps = Number(text("napsPerDay"));
      writeKid(draft, (kid) => {
        kid.sleep = kid.sleep || {};
        if (Number.isFinite(naps)) kid.sleep.napsPerDay = naps;
        kid.sleep.napNote = text("napNote");
        kid.sleep.bedtime = text("bedtime") || kid.sleep.bedtime;
        kid.sleep.bedtimeNote = text("bedtimeNote");
      });
    }
  });
  document.getElementById("editor").close();
}

function onEditorDelete() {
  const del = document.getElementById("editor-delete");
  if (del.dataset.armed !== "1") {
    del.dataset.armed = "1";
    del.textContent = "Tap again to delete";
    return;
  }
  const mode = editor.mode;
  const id = editor.id;
  if (mode === "fixedItem" || mode === "insurance") {
    document.getElementById("editor").close();
    return;
  }
  commit((draft) => {
    if (mode === "list") {
      const list = draft.lists.find((row) => row.id === editor.listId) || draft.lists[0];
      if (list) list.items = (list.items || []).filter((row) => row.id !== id);
    } else if (mode === "milestone") {
      writeKid(draft, (kid) => {
        kid.milestones = (kid.milestones || []).filter((row) => row.id !== id);
      });
    } else if (mode === "prep") draft.baby2.prep = draft.baby2.prep.filter((row) => row.id !== id);
    else if (mode === "kidprep") {
      writeKid(draft, (kid) => {
        kid.prep = (kid.prep || []).filter((row) => row.id !== id);
      });
    } else if (mode === "vaccine") {
      writeKid(draft, (kid) => {
        kid.vaccines = (kid.vaccines || []).filter((row) => row.id !== id);
      });
    }     else if (mode === "keyDate") draft.keyDates = draft.keyDates.filter((row) => row.id !== id);
    else if (mode === "doc") draft.docs = draft.docs.filter((row) => row.id !== id);
    else if (mode === "tripitem") {
      const [tripId, itemId] = String(id).split("|");
      const prep = tripPrepOf(draft, tripId);
      prep.items = prep.items.filter((row) => row.id !== itemId);
    } else if (mode === "trip") {
      draft.trips = (draft.trips || []).filter((row) => row.id !== id);
      if (draft.tripPrep) delete draft.tripPrep[id];
    } else if (mode === "tripstay" || mode === "tripflight" || mode === "tripplan") {
      const [tripId, partId] = String(id).split("|");
      const trip = (draft.trips || []).find((row) => row.id === tripId);
      const key = mode === "tripstay" ? "stays" : mode === "tripflight" ? "flights" : "itinerary";
      if (trip && Array.isArray(trip[key])) trip[key] = trip[key].filter((row) => row.id !== partId);
    }
  });
  document.getElementById("editor").close();
}

document.getElementById("main").addEventListener("click", onClick);
document.getElementById("tabbar").addEventListener("click", onClick);
document.getElementById("main").addEventListener("change", onChange);
document.getElementById("main").addEventListener("submit", onSubmit);
document.getElementById("editor-form").addEventListener("submit", onEditorSubmit);
document.getElementById("editor-delete").addEventListener("click", onEditorDelete);
document.getElementById("editor-cancel").addEventListener("click", () => document.getElementById("editor").close());
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") refreshOnReturn();
});
window.addEventListener("focus", refreshOnReturn);

if (window.SupaSync) {
  const authClient = SupaSync.getClient ? SupaSync.getClient() : null;
  if (authClient) {
    // Signing out must not leave the hub on screen or a cached copy behind.
    authClient.auth.onAuthStateChange((event) => {
      if (event !== "SIGNED_OUT") return;
      clearLocalHub();
      state = null;
      expensesState = null;
      autoState = null;
      location.reload();
    });
  }
  SupaSync.mountAuthGate(document.getElementById("authGate"), (user) => {
    boot(user);
  });
} else {
  const gate = document.getElementById("authGate");
  if (gate) gate.hidden = true;
  boot(null);
}

window.FamilyHubApp = { boot, render };
