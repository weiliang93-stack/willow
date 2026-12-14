// Search/browse/copy UI for consult-note templates, synced from two
// separate Google Docs by two Edge Functions: WILLOW (in-clinic
// templates, sheet-templates-sync -> app_state app "templates") and
// WILLOW TM (teleconsult templates, sheet-teletemplates-sync ->
// app_state app "teletemplates"). The mode toggle switches which of the
// two data sets is active; each has its own templates, categories, and
// starred list. Mostly read-only — the templates themselves only ever
// come from a pull, this app never edits or reorders them — except for
// one thing it does own per mode: which templates are starred. Starring
// pushes {templates, starred} back to Supabase under that mode's app key
// so starred templates follow the account across devices; each sync
// function preserves its own starred list (matched by template id)
// across its daily overwrite of `templates`, so a re-sync never wipes
// it. Caches everything locally so it still works offline in clinic.

const MODE_KEY = "willow_templates_mode";

const MODES = {
  clinic: {
    app: "templates",
    label: "In-Clinic",
    dataKey: "willow_templates_data",
    updatedAtKey: "willow_templates_updated_at",
    starredKey: "willow_templates_starred",
    categoryOrder: [
      "General", "Neuro", "PSY", "Eye", "ENT", "Chest", "Abdomen",
      "Uro/Gynae", "Dermatology", "MSK/Ortho", "Procedures", "Chronic Conditions Follow-up",
    ],
  },
  tele: {
    app: "teletemplates",
    label: "Teleconsult",
    dataKey: "willow_teletemplates_data",
    updatedAtKey: "willow_teletemplates_updated_at",
    starredKey: "willow_teletemplates_starred",
    categoryOrder: [
      "Standard Blocks", "General / Systemic", "Musculoskeletal", "Neurology",
      "Eye", "ENT / Oral", "Abdomen", "Urology / Gynaecology", "Dermatology",
    ],
  },
};

const CATEGORY_ICONS = {
  "General": `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><line x1="5" y1="7" x2="19" y2="7" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><line x1="5" y1="12" x2="19" y2="12" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><line x1="5" y1="17" x2="14" y2="17" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>`,
  "General / Systemic": `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><line x1="5" y1="7" x2="19" y2="7" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><line x1="5" y1="12" x2="19" y2="12" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><line x1="5" y1="17" x2="14" y2="17" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>`,
  "Neuro": `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M6 10a6 6 0 1112 0c0 3-1.4 4-1.4 6.2 0 1-.8 1.8-1.8 1.8h-5.6c-1 0-1.8-.8-1.8-1.8C7.4 14 6 13 6 10z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M10 20h4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`,
  "Neurology": `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M6 10a6 6 0 1112 0c0 3-1.4 4-1.4 6.2 0 1-.8 1.8-1.8 1.8h-5.6c-1 0-1.8-.8-1.8-1.8C7.4 14 6 13 6 10z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M10 20h4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`,
  "PSY": `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M6 18l3-3h9a2 2 0 002-2V8a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>`,
  "Eye": `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><circle cx="12" cy="12" r="2.4" stroke="currentColor" stroke-width="1.6"/></svg>`,
  "ENT": `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M8 5c-2.5 1-4 3.6-4 6.4C4 15.6 7 19 12 19c1.6 0 2.6-1 2.6-2.2 0-1-.7-1.4-.7-2.4 0-1.2 1.1-1.6 1.1-3 0-2.6-2.4-4-2.4-4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  "ENT / Oral": `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M8 5c-2.5 1-4 3.6-4 6.4C4 15.6 7 19 12 19c1.6 0 2.6-1 2.6-2.2 0-1-.7-1.4-.7-2.4 0-1.2 1.1-1.6 1.1-3 0-2.6-2.4-4-2.4-4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  "Chest": `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M3 13h3l2-5 3 9 2.5-6 1.5 2h6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  "Abdomen": `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M7 5c-2 2-3 4.6-3 7.4C4 16.8 7.4 20 12 20s8-3.2 8-7.6c0-2.8-1-5.4-3-7.4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><line x1="8.5" y1="12.5" x2="15.5" y2="12.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`,
  "Uro/Gynae": `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M12 4c-2.6 0-4.6 2.4-4.6 5.4 0 2.4 1.2 3.4 1.2 5.4 0 2.4 1.5 4.2 3.4 4.2s3.4-1.8 3.4-4.2c0-2 1.2-3 1.2-5.4C16.6 6.4 14.6 4 12 4z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>`,
  "Urology / Gynaecology": `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M12 4c-2.6 0-4.6 2.4-4.6 5.4 0 2.4 1.2 3.4 1.2 5.4 0 2.4 1.5 4.2 3.4 4.2s3.4-1.8 3.4-4.2c0-2 1.2-3 1.2-5.4C16.6 6.4 14.6 4 12 4z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>`,
  "Dermatology": `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><rect x="5" y="6" width="14" height="12" rx="3" stroke="currentColor" stroke-width="1.6"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/></svg>`,
  "MSK/Ortho": `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><rect x="4" y="10" width="4.4" height="4.4" rx="1.4" transform="rotate(-45 6.2 12.2)" stroke="currentColor" stroke-width="1.6"/><rect x="15.4" y="10" width="4.4" height="4.4" rx="1.4" transform="rotate(-45 17.6 12.2)" stroke="currentColor" stroke-width="1.6"/><line x1="9" y1="12.2" x2="15" y2="12.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`,
  "Musculoskeletal": `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><rect x="4" y="10" width="4.4" height="4.4" rx="1.4" transform="rotate(-45 6.2 12.2)" stroke="currentColor" stroke-width="1.6"/><rect x="15.4" y="10" width="4.4" height="4.4" rx="1.4" transform="rotate(-45 17.6 12.2)" stroke="currentColor" stroke-width="1.6"/><line x1="9" y1="12.2" x2="15" y2="12.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`,
  "Procedures": `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><circle cx="8.5" cy="8.5" r="3.2" stroke="currentColor" stroke-width="1.6"/><circle cx="15.5" cy="15.5" r="3.2" stroke="currentColor" stroke-width="1.6"/><line x1="10.8" y1="10.8" x2="13.2" y2="13.2" stroke="currentColor" stroke-width="1.6"/></svg>`,
  "Chronic Conditions Follow-up": `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M4 12a8 8 0 0113.7-5.7M20 12a8 8 0 01-13.7 5.7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M17.7 4.6v3.4h-3.4M6.3 19.4V16h3.4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  "Standard Blocks": `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><rect x="6" y="4" width="12" height="16" rx="2" stroke="currentColor" stroke-width="1.6"/><line x1="9" y1="9" x2="15" y2="9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><line x1="9" y1="13" x2="15" y2="13" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><line x1="9" y1="17" x2="12.5" y2="17" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`,
};

const CHEVRON_SVG = `<svg class="row-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M9 6l6 6-6 6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const STAR_ICON_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M12 3.5l2.55 5.6 6.15.65-4.6 4.2 1.25 6.05L12 16.9l-5.35 3.1 1.25-6.05-4.6-4.2 6.15-.65z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>`;

const COPY_ICON = `<rect x="8" y="8" width="11" height="12" rx="2" stroke="currentColor" stroke-width="1.8"/><path d="M15 8V6.5A1.5 1.5 0 0013.5 5h-8A1.5 1.5 0 004 6.5v9A1.5 1.5 0 005.5 17H8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`;
const COPIED_ICON = `<path d="M5 13l4 4L19 7" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`;

const savedMode = localStorage.getItem(MODE_KEY);
let mode = MODES[savedMode] ? savedMode : "clinic";
const data = {
  clinic: { templates: [], updatedAt: null, starredIds: new Set() },
  tele: { templates: [], updatedAt: null, starredIds: new Set() },
};

let query = "";
let activeCategory = null;
let view = "list"; // "list" | "detail"
let activeTemplate = null;
let copyResetTimer = null;
let listActiveIndex = 0;

const modeToggle = document.getElementById("modeToggle");
const searchBoxes = [
  { box: document.getElementById("searchBox"), input: document.getElementById("searchInput"), clearBtn: document.getElementById("clearSearchBtn") },
  { box: document.getElementById("searchBoxBottom"), input: document.getElementById("searchInputBottom"), clearBtn: document.getElementById("clearSearchBtnBottom") },
];
const listView = document.getElementById("listView");
const listMeta = document.getElementById("listMeta");
const listRows = document.getElementById("listRows");
const detailView = document.getElementById("detailView");
const backBtn = document.getElementById("backBtn");
const detailCategory = document.getElementById("detailCategory");
const detailTitle = document.getElementById("detailTitle");
const detailBody = document.getElementById("detailBody");
const copyBtn = document.getElementById("copyBtn");
const copyIcon = document.getElementById("copyIcon");
const copyLabel = document.getElementById("copyLabel");
const copyBtnTop = document.getElementById("copyBtnTop");
const copyIconTop = document.getElementById("copyIconTop");
const copyLabelTop = document.getElementById("copyLabelTop");
const copyBar = document.getElementById("copyBar");
const starBtn = document.getElementById("starBtn");
const editBtn = document.getElementById("editBtn");
const detailBodyEdit = document.getElementById("detailBodyEdit");
const editError = document.getElementById("editError");
const editBar = document.getElementById("editBar");
const cancelEditBtn = document.getElementById("cancelEditBtn");
const saveEditBtn = document.getElementById("saveEditBtn");
const undoEditBtn = document.getElementById("undoEditBtn");
const editDiff = document.getElementById("editDiff");
const editDiffBody = document.getElementById("editDiffBody");
const editDiffBack = document.getElementById("editDiffBack");
const editDiffConfirm = document.getElementById("editDiffConfirm");
const editUndoBanner = document.getElementById("editUndoBanner");
const undoSaveBtn = document.getElementById("undoSaveBtn");

const addTemplateBtn = document.getElementById("addTemplateBtn");
const addView = document.getElementById("addView");
const addBackBtn = document.getElementById("addBackBtn");
const addCategorySelect = document.getElementById("addCategorySelect");
const addTitleInput = document.getElementById("addTitleInput");
const addBodyInput = document.getElementById("addBodyInput");
const addError = document.getElementById("addError");
const cancelAddBtn = document.getElementById("cancelAddBtn");
const saveAddBtn = document.getElementById("saveAddBtn");

const fillBtn = document.getElementById("fillBtn");
const fillPanel = document.getElementById("fillPanel");
const fillHandle = document.getElementById("fillHandle");
const fillCollapseBtn = document.getElementById("fillCollapseBtn");
const fillCloseBtn = document.getElementById("fillCloseBtn");
const fillFields = document.getElementById("fillFields");
const fillPreview = document.getElementById("fillPreview");
const fillResetBtn = document.getElementById("fillResetBtn");
const fillCopyBtn = document.getElementById("fillCopyBtn");
const fillCopyIcon = document.getElementById("fillCopyIcon");
const fillCopyLabel = document.getElementById("fillCopyLabel");
const fillDictate = document.getElementById("fillDictate");
const fillDictateApply = document.getElementById("fillDictateApply");
const fillDictateClear = document.getElementById("fillDictateClear");
const fillDictateUndo = document.getElementById("fillDictateUndo");
const fillDictateSummary = document.getElementById("fillDictateSummary");
const fillWideQuery = window.matchMedia("(min-width: 900px)");

let editing = false;
let filling = false;
let fillCollapsed = false;
let fillDirty = false;
// Panel state from just before the last "Fill from dictation", for Undo.
// Kept in memory only; dictation text is never stored or sent.
let fillDictateSnapshot = null;
let fillDictChanges = [];
let fillFlashTimer = null;
let fillParsed = null;
let fillState = null;
let fillBaseline = "";
let fillQuickSel = [];
let fillAppendices = [];
let fillSnippets = [];
let fillMcPhrase = "";
let editBaseline = "";
let editReviewing = false;
let pendingUndoSave = null;
let fillSheetHeight = "48%";
const FILL_WIDTH_KEY = "willow_templates_fill_width";
const FILL_PREVIEW_HEIGHT_KEY = "willow_templates_fill_preview_height";
if (fillPreview) {
  const savedPreviewH = localStorage.getItem(FILL_PREVIEW_HEIGHT_KEY);
  if (savedPreviewH) fillPreview.style.height = savedPreviewH;
  fillPreview.addEventListener("pointerup", () => {
    if (fillPreview.style.height) localStorage.setItem(FILL_PREVIEW_HEIGHT_KEY, fillPreview.style.height);
  });
  fillPreview.addEventListener("dblclick", () => {
    fillPreview.style.height = "";
    localStorage.removeItem(FILL_PREVIEW_HEIGHT_KEY);
  });
}
let fillPanelWidth = localStorage.getItem(FILL_WIDTH_KEY) || "";
let saving = false;
let addingTemplate = false; // true while an add-template save request is in flight

// Categories the "Add template" flow can target for the current mode —
// excludes Teleconsult's "Standard Blocks", which uses a different
// bold-only-paragraph doc convention template-add doesn't support yet.
function addTemplateCategories() {
  return MODES[mode].categoryOrder.filter((c) => c !== "Standard Blocks");
}

function activeData() {
  return data[mode];
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

function speedApi() {
  return window.ConsultSpeed || null;
}

function highlightTitle(title, q) {
  const speed = speedApi();
  if (speed && speed.highlightHtml) return speed.highlightHtml(title, q);
  if (!q) return escapeHtml(title);
  const idx = title.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return escapeHtml(title);
  const before = title.slice(0, idx);
  const match = title.slice(idx, idx + q.length);
  const after = title.slice(idx + q.length);
  return `${escapeHtml(before)}<mark>${escapeHtml(match)}</mark>${escapeHtml(after)}`;
}

function filterTemplates(list, q) {
  const needle = q.trim();
  if (!needle) return list;
  const speed = speedApi();
  if (speed && speed.searchTemplates) return speed.searchTemplates(list, needle).map((hit) => hit.template);
  return list.filter((t) => t.title.toLowerCase().includes(needle.toLowerCase()));
}

function recentKey() {
  return mode === "tele" ? "willow_templates_recent_tele" : "willow_templates_recent_clinic";
}

function readRecentIds() {
  try {
    const ids = JSON.parse(localStorage.getItem(recentKey()) || "[]");
    return Array.isArray(ids) ? ids.filter((id) => typeof id === "string").slice(0, 8) : [];
  } catch (err) {
    return [];
  }
}

function rememberRecent(t) {
  if (!t || typeof t.id !== "string" || !t.id) return;
  const ids = [t.id].concat(readRecentIds().filter((id) => id !== t.id)).slice(0, 8);
  try {
    localStorage.setItem(recentKey(), JSON.stringify(ids));
  } catch (err) {
    /* private mode */
  }
}

function markActiveRow() {
  const rows = listRows.querySelectorAll("button.row");
  if (!rows.length) return;
  if (listActiveIndex >= rows.length) listActiveIndex = 0;
  if (listActiveIndex < 0) listActiveIndex = rows.length - 1;
  rows.forEach((row, i) => {
    const on = i === listActiveIndex;
    row.classList.toggle("is-active", on);
    if (on) row.setAttribute("aria-current", "true");
    else row.removeAttribute("aria-current");
  });
}

function groupByCategory(list) {
  const order = MODES[mode].categoryOrder;
  const counts = {};
  list.forEach((t) => {
    counts[t.category] = (counts[t.category] || 0) + 1;
  });
  const known = order.filter((c) => counts[c]).map((c) => ({ name: c, count: counts[c] }));
  const extra = Object.keys(counts)
    .filter((c) => !order.includes(c))
    .map((c) => ({ name: c, count: counts[c] }));
  return known.concat(extra);
}

function formatSyncedAt(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  return sameDay
    ? `Synced today at ${d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
    : `Synced ${d.toLocaleDateString([], { month: "short", day: "numeric" })}`;
}

function render() {
  if (view === "detail" && activeTemplate) {
    renderDetail();
  } else if (view === "add") {
    renderAddView();
  } else {
    renderList();
  }
  if (window.__phase4) window.__phase4.renderStrip();
}

function renderAddView() {
  hideAuditView();
  listView.classList.add("hidden");
  detailView.classList.add("hidden");
  addView.classList.remove("hidden");
}

function hideAuditView() {
  const audit = document.getElementById("auditView");
  if (!audit) return;
  audit.hidden = true;
  audit.classList.add("hidden");
  audit.setAttribute("hidden", "");
}

function renderList() {
  hideAuditView();
  detailView.classList.add("hidden");
  addView.classList.add("hidden");
  listView.classList.remove("hidden");
  listRows.innerHTML = "";

  const { templates } = activeData();
  const q = query.trim();

  if (!q && !activeCategory) {
    renderCategories();
    return;
  }

  let list = templates;
  if (activeCategory) list = list.filter((t) => t.category === activeCategory);
  if (q) list = filterTemplates(list, q);

  if (activeCategory && !q) {
    listMeta.innerHTML = `<button class="list-back-btn" id="toCategoriesBtn" type="button">‹ Categories</button><span>${escapeHtml(activeCategory)} &middot; ${list.length}</span>`;
    document.getElementById("toCategoriesBtn").addEventListener("click", () => {
      activeCategory = null;
      render();
    });
  } else {
    listMeta.textContent = `${list.length} result${list.length === 1 ? "" : "s"}`;
  }

  if (list.length === 0) {
    listRows.innerHTML = `<div class="empty-state">No matching templates.</div>`;
    return;
  }

  list.forEach((t, i) => {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "row";
    row.innerHTML = `
      <div class="row-body">
        <div class="row-title">${highlightTitle(t.title, q)}</div>
        <div class="row-sub">${escapeHtml(t.category)}</div>
      </div>
      ${CHEVRON_SVG}
    `;
    row.addEventListener("click", () => openTemplate(t));
    listRows.appendChild(row);
  });
  markActiveRow();
}

function renderCategories() {
  const { templates, starredIds, updatedAt } = activeData();
  const cats = groupByCategory(templates);
  const saved = activeData().fromCache && templates.length ? " · saved copy" : "";
  listMeta.textContent = `${cats.length} categories · ${templates.length} templates${saved}`;

  if (templates.length === 0) {
    listRows.innerHTML = `<div class="empty-state">No templates synced yet. Check back after the next daily sync.</div>`;
    return;
  }

  const starred = templates.filter((t) => starredIds.has(t.id));
  if (starred.length > 0) {
    const section = document.createElement("div");
    section.className = "starred-section";

    const label = document.createElement("div");
    label.className = "list-meta";
    label.textContent = "Starred";
    section.appendChild(label);

    const rows = document.createElement("div");
    rows.className = "list-rows";
    starred.forEach((t) => {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "row";
      row.innerHTML = `
        <div class="row-icon star">${STAR_ICON_SVG}</div>
        <div class="row-body">
          <div class="row-title">${escapeHtml(t.title)}</div>
          <div class="row-sub">${escapeHtml(t.category)}</div>
        </div>
        ${CHEVRON_SVG}
      `;
      row.addEventListener("click", () => openTemplate(t));
      rows.appendChild(row);
    });
    section.appendChild(rows);
    listRows.appendChild(section);
  }

  const recentIds = readRecentIds();
  const recent = recentIds.map((id) => templates.find((t) => t.id === id)).filter(Boolean);
  if (recent.length > 0) {
    const section = document.createElement("div");
    section.className = "starred-section";
    const label = document.createElement("div");
    label.className = "list-meta";
    label.textContent = "Recent";
    section.appendChild(label);
    const rows = document.createElement("div");
    rows.className = "list-rows";
    recent.forEach((t) => {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "row";
      row.innerHTML = `
        <div class="row-body">
          <div class="row-title">${escapeHtml(t.title)}</div>
          <div class="row-sub">${escapeHtml(t.category)}</div>
        </div>
        ${CHEVRON_SVG}
      `;
      row.addEventListener("click", () => openTemplate(t));
      rows.appendChild(row);
    });
    section.appendChild(rows);
    listRows.appendChild(section);
  }

  cats.forEach((cat) => {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "row";
    row.innerHTML = `
      <div class="row-icon">${CATEGORY_ICONS[cat.name] || CATEGORY_ICONS["General"]}</div>
      <div class="row-body"><div class="row-title">${escapeHtml(cat.name)}</div></div>
      <div class="row-count">${cat.count}</div>
      ${CHEVRON_SVG}
    `;
    row.addEventListener("click", () => {
      activeCategory = cat.name;
      render();
    });
    listRows.appendChild(row);
  });

  const synced = formatSyncedAt(updatedAt);
  if (synced) {
    const note = document.createElement("div");
    note.className = "stale-note";
    note.textContent = synced;
    listRows.appendChild(note);
  }
  markActiveRow();
}

function renderDetail() {
  hideAuditView();
  listView.classList.add("hidden");
  addView.classList.add("hidden");
  detailView.classList.remove("hidden");
  detailCategory.textContent = activeTemplate.category;
  detailTitle.textContent = activeTemplate.title;
  detailBody.textContent = activeTemplate.body;
  starBtn.classList.toggle("starred", activeData().starredIds.has(activeTemplate.id));
  setCopied(false);
  renderEditMode();
  renderFillChrome();
}

function renderEditMode() {
  detailBody.classList.toggle("hidden", editing);
  detailBodyEdit.classList.toggle("hidden", !editing);
  copyBar.classList.toggle("hidden", editing);
  editBar.classList.toggle("hidden", !editing);
  editBtn.classList.toggle("hidden", editing);
  fillBtn.classList.toggle("hidden", editing);
  if (editing && filling) closeFill({ silent: true });
  editError.classList.add("hidden");
  editError.textContent = "";
}

// Returns false (and leaves state untouched) if there's an unsaved edit
// or a part-filled "add template" form and the user chose not to
// discard it — callers should bail out without navigating away in that
// case.
function confirmDiscardIfEditing() {
  if (editing) {
    if (!confirm("Discard unsaved changes to this template?")) return false;
    editing = false;
    return true;
  }
  if (filling && fillDirty) {
    if (!confirm("Discard your hand-edits to this note?")) return false;
    fillDirty = false;
  }
  if (view === "add" && (addTitleInput.value.trim() || addBodyInput.value.trim())) {
    if (!confirm("Discard this new template?")) return false;
    return true;
  }
  return true;
}

function hideEditDiff() {
  editReviewing = false;
  if (!editDiff) return;
  editDiff.classList.add("hidden");
  editDiff.setAttribute("hidden", "");
  if (editDiffBody) editDiffBody.innerHTML = "";
}

function hideUndoSave() {
  pendingUndoSave = null;
  if (!editUndoBanner) return;
  editUndoBanner.classList.add("hidden");
  editUndoBanner.setAttribute("hidden", "");
}

function showUndoSave(record) {
  pendingUndoSave = record;
  if (!editUndoBanner) return;
  editUndoBanner.classList.remove("hidden");
  editUndoBanner.removeAttribute("hidden");
}

function enterEdit() {
  if (!activeTemplate) return;
  editing = true;
  editBaseline = activeTemplate.body;
  detailBodyEdit.value = activeTemplate.body;
  hideEditDiff();
  hideUndoSave();
  renderEditMode();
  detailBodyEdit.focus();
}

function cancelEdit() {
  editing = false;
  hideEditDiff();
  if (detailBodyEdit) detailBodyEdit.blur();
  renderEditMode();
}

function reviewEdit() {
  if (!activeTemplate || saving) return;
  const next = detailBodyEdit.value.trim();
  if (!next) {
    editError.textContent = "Template body can't be empty.";
    editError.classList.remove("hidden");
    return;
  }
  if (next === String(editBaseline || "").trim()) {
    editError.textContent = "No changes to save.";
    editError.classList.remove("hidden");
    return;
  }
  const speed = speedApi();
  const diff = speed ? speed.lineDiff(editBaseline, next) : null;
  if (!editDiffBody || !editDiff) {
    saveEdit();
    return;
  }
  editDiffBody.innerHTML = "";
  const lines = diff ? diff.lines : [{ op: "del", text: editBaseline }, { op: "add", text: next }];
  for (const line of lines) {
    const row = document.createElement("div");
    row.className = "edit-diff-line " + line.op;
    const mark = line.op === "add" ? "+ " : line.op === "del" ? "− " : "  ";
    row.textContent = mark + line.text;
    editDiffBody.appendChild(row);
  }
  editError.classList.add("hidden");
  editDiff.classList.remove("hidden");
  editDiff.removeAttribute("hidden");
  editReviewing = true;
}

function undoEditDraft() {
  if (!editing) return;
  detailBodyEdit.value = editBaseline;
  hideEditDiff();
  editError.classList.add("hidden");
  detailBodyEdit.focus();
}

async function undoSavedEdit() {
  if (!pendingUndoSave || saving) return;
  const record = pendingUndoSave;
  saving = true;
  if (undoSaveBtn) undoSaveBtn.disabled = true;
  const result = await SupaSync.invokeFunction("template-edit", {
    app: record.app,
    templateId: record.id,
    newBody: record.body,
  });
  saving = false;
  if (undoSaveBtn) undoSaveBtn.disabled = false;
  if (!result.ok) {
    editError.textContent = result.error || "Could not undo the save.";
    editError.classList.remove("hidden");
    return;
  }
  if (activeTemplate && activeTemplate.id === record.id) activeTemplate.body = record.body;
  const bucket = data[record.mode] || activeData();
  const idx = bucket.templates.findIndex((t) => t.id === record.id);
  if (idx !== -1) bucket.templates[idx] = { ...bucket.templates[idx], body: record.body };
  hideUndoSave();
  render();
}

async function saveEdit() {
  if (!activeTemplate || saving) return;
  const newBody = detailBodyEdit.value.trim();
  if (!newBody) {
    editError.textContent = "Template body can't be empty.";
    editError.classList.remove("hidden");
    return;
  }

  saving = true;
  if (editDiffConfirm) {
    editDiffConfirm.disabled = true;
    editDiffConfirm.textContent = "Saving…";
  }
  saveEditBtn.disabled = true;
  editError.classList.add("hidden");

  const previous = editBaseline;
  const result = await SupaSync.invokeFunction("template-edit", {
    app: MODES[mode].app,
    templateId: activeTemplate.id,
    newBody,
  });

  saving = false;
  saveEditBtn.disabled = false;
  if (editDiffConfirm) {
    editDiffConfirm.disabled = false;
    editDiffConfirm.textContent = "Save to doc";
  }

  if (!result.ok) {
    editError.textContent = result.error || "Something went wrong saving to the doc.";
    editError.classList.remove("hidden");
    return;
  }

  activeTemplate.body = newBody;
  const { templates } = activeData();
  const idx = templates.findIndex((t) => t.id === activeTemplate.id);
  if (idx !== -1) templates[idx] = { ...templates[idx], body: newBody };

  editing = false;
  editBaseline = newBody;
  hideEditDiff();
  showUndoSave({ app: MODES[mode].app, mode, id: activeTemplate.id, body: previous });
  render();
}

function populateAddCategorySelect() {
  addCategorySelect.innerHTML = addTemplateCategories().map(
    (c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`,
  ).join("");
}

function openAddTemplate() {
  if (!confirmDiscardIfEditing()) return;
  closeFill({ silent: true });
  view = "add";
  activeTemplate = null;
  populateAddCategorySelect();
  addTitleInput.value = "";
  addBodyInput.value = "";
  addError.classList.add("hidden");
  render();
}

function closeAddView() {
  if (!confirmDiscardIfEditing()) return;
  view = "list";
  render();
}

async function saveAddTemplate() {
  if (addingTemplate) return;
  const addMode = mode; // captured up front — mode could change while the request is in flight
  const category = addCategorySelect.value;
  const title = addTitleInput.value.trim();
  const body = addBodyInput.value.trim();
  if (!title || !body) {
    addError.textContent = "Title and body are required.";
    addError.classList.remove("hidden");
    return;
  }

  addingTemplate = true;
  saveAddBtn.disabled = true;
  saveAddBtn.textContent = "Adding…";
  addError.classList.add("hidden");

  const result = await SupaSync.invokeFunction("template-add", { app: MODES[addMode].app, category, title, body });

  addingTemplate = false;
  saveAddBtn.disabled = false;
  saveAddBtn.textContent = "Add to doc";

  if (!result.ok) {
    addError.textContent = result.error || "Something went wrong adding the template.";
    addError.classList.remove("hidden");
    return;
  }

  const id = (result.data && result.data.id) || `${category}-${title}`;
  data[addMode].templates.push({ id, category, title, body });

  if (addMode === mode) {
    view = "list";
    activeCategory = category;
    render();
  }
}

function toggleStar(t) {
  const { starredIds, templates } = activeData();
  if (starredIds.has(t.id)) {
    starredIds.delete(t.id);
  } else {
    starredIds.add(t.id);
  }
  localStorage.setItem(MODES[mode].starredKey, JSON.stringify(Array.from(starredIds)));
  SupaSync.pushState(MODES[mode].app, { templates, starred: Array.from(starredIds) });
  render();
}

function openTemplate(t) {
  rememberRecent(t);
  activeTemplate = t;
  view = "detail";
  editing = false;
  hideEditDiff();
  closeFill({ silent: true });
  render();
}

function closeDetail() {
  if (!confirmDiscardIfEditing()) return;
  view = "list";
  activeTemplate = null;
  hideUndoSave();
  closeFill({ silent: true });
  render();
}

function setCopied(copied) {
  copyBtn.classList.toggle("copied", copied);
  copyLabel.textContent = copied ? "Copied to clipboard" : "Copy template";
  copyIcon.innerHTML = copied ? COPIED_ICON : COPY_ICON;

  copyBtnTop.classList.toggle("copied", copied);
  copyLabelTop.textContent = copied ? "Copied" : "Copy";
  copyIconTop.innerHTML = copied ? COPIED_ICON : COPY_ICON;
}

async function handleCopy() {
  if (!activeTemplate) return;
  const text = activeTemplate.body;
  let copied = false;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch (err) {
      copied = false;
    }
  }
  if (!copied) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try {
      copied = document.execCommand("copy");
    } catch (err) {
      copied = false;
    }
    document.body.removeChild(ta);
  }
  if (!copied) return;
  setCopied(true);
  clearTimeout(copyResetTimer);
  copyResetTimer = setTimeout(() => setCopied(false), 1800);
}

// Keeps the top and bottom search boxes in sync with each other and
// with `query` — whichever one the user is typing in, both should
// reflect the same value.
function setQuery(next, { fromInput } = {}) {
  if (!confirmDiscardIfEditing()) return;
  query = next;
  listActiveIndex = 0;
  activeCategory = null;
  view = "list";
  activeTemplate = null;
  searchBoxes.forEach(({ box, input, clearBtn }) => {
    if (input !== fromInput) input.value = query;
    clearBtn.classList.toggle("hidden", !query);
    box.classList.toggle("active", !!query);
  });
  render();
}

function clearQuery() {
  setQuery("");
  searchBoxes[0].input.focus();
}

function switchMode(next) {
  if (next === mode) return;
  if (!confirmDiscardIfEditing()) return;
  mode = next;
  localStorage.setItem(MODE_KEY, mode);
  closeFill({ silent: true });
  setQuery("");
  renderModeToggle();
  if (window.__phase2) window.__phase2.sync();
}

function renderModeToggle() {
  modeToggle.querySelectorAll(".mode-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mode === mode);
  });
  addTemplateBtn.classList.remove("hidden");
}


function fillApi() {
  return window.TemplateFill;
}

function renderFillChrome() {
  const appEl = document.getElementById("app");
  const wide = fillWideQuery.matches;
  if (appEl) appEl.classList.toggle("fill-wide", filling && wide);
  detailView.classList.toggle("fill-open", filling);
  fillBtn.setAttribute("aria-pressed", filling ? "true" : "false");
  fillPanel.classList.toggle("hidden", !filling);
  if (filling) fillPanel.removeAttribute("hidden");
  else fillPanel.setAttribute("hidden", "");
  fillPanel.classList.toggle("fill-collapsed", fillCollapsed);
  fillPanel.style.height = filling && !wide && !fillCollapsed ? fillSheetHeight : "";
  detailView.style.setProperty("--fill-panel-col", filling && wide && !fillCollapsed && fillPanelWidth ? fillPanelWidth : "");
  fillCollapseBtn.setAttribute("aria-label", fillCollapsed ? "Expand the note panel" : "Collapse the note panel");
  if (copyBar) copyBar.classList.toggle("hidden", filling || editing);
  if (window.__phase2) window.__phase2.sync();
}

function toggleFill() {
  if (filling) closeFill();
  else openFill();
}

function clearFillExtras() {
  fillQuickSel = [];
  fillAppendices = [];
  fillSnippets = [];
  fillMcPhrase = "";
  fillDictChanges = [];
}

function openFill() {
  if (!activeTemplate || editing) return;
  const api = fillApi();
  if (!api) return;
  filling = true;
  fillCollapsed = false;
  fillDirty = false;
  clearFillExtras();
  if (window.__phase4) window.__phase4.clearClinical();
  fillParsed = api.parseTemplate(activeTemplate.body);
  fillState = api.defaultState(fillParsed);
  fillBaseline = api.renderTemplate(fillParsed, fillState);
  resetDictate();
  renderFillFields();
  renderFillTools();
  syncFillPreview();
  renderFillChrome();
}

function closeFill(opts) {
  const silent = opts && opts.silent;
  if (!silent && filling && fillDirty) {
    if (!confirm("Discard your hand-edits to this note?")) return;
  }
  filling = false;
  fillCollapsed = false;
  fillDirty = false;
  fillParsed = null;
  fillState = null;
  fillBaseline = "";
  clearFillExtras();
  resetDictate();
  if (window.__phase2) window.__phase2.closeTop();
  if (fillPreview) fillPreview.value = "";
  renderFillChrome();
}

function resetDictate() {
  fillDictateSnapshot = null;
  fillDictChanges = [];
  if (fillDictate) fillDictate.value = "";
  if (fillDictateSummary) fillDictateSummary.textContent = "";
  if (fillDictateUndo) fillDictateUndo.classList.add("hidden");
  renderDictationChanges();
}

function cloneFillState(state) {
  return JSON.parse(JSON.stringify(state));
}

// Match the dictation box against the panel, on this device only.
function applyFillDictation() {
  const api = fillApi();
  if (!api || !api.applyDictation || !fillParsed || !fillState || !fillDictate) return;
  const text = fillDictate.value;
  if (!text.trim()) {
    fillDictateSummary.textContent = "Nothing to fill yet: dictate or type first.";
    return;
  }
  const before = cloneFillState(fillState);
  const result = api.applyDictation(fillParsed, fillState, text);
  if (result.changes.length && fillDirty && !confirm("Filling from dictation replaces your hand-edits to the note preview. Continue?")) return;
  if (!result.changes.length) {
    fillDictateSummary.textContent = result.summary + (result.flags.length ? ". Check: " + result.flags.join("; ") : "");
    flashFillRows([], result.flagLineIds || []);
    return;
  }
  fillDictateSnapshot = before;
  fillState = result.state;
  fillDictChanges = result.changes.slice();
  renderFillFields();
  renderFillTools();
  // A dictation fill replaces hand-edits in the preview, like Reset.
  syncFillPreview();
  fillDictateSummary.textContent = result.summary + (result.flags.length ? ". Check: " + result.flags.join("; ") : "");
  fillDictateUndo.classList.remove("hidden");
  renderDictationChanges();
  flashFillRows(result.changes, result.flagLineIds || []);
}

function flashFillRows(changes, flagLineIds) {
  if (fillFlashTimer) clearTimeout(fillFlashTimer);
  fillFields.querySelectorAll(".fill-flash").forEach((el) => el.classList.remove("fill-flash"));
  fillFields.querySelectorAll(".fill-check").forEach((el) => el.classList.remove("fill-check"));
  const targets = new Set();
  for (const c of changes) {
    const field = c.fieldId ? (document.getElementById("fill-num-" + c.fieldId) || document.getElementById("fill-field-" + c.fieldId)) : null;
    const el = field ? (field.closest(".fill-num, .fill-pick, .fill-field") || field) : fillFields.querySelector('[data-line-id="' + c.lineId + '"]');
    if (el) targets.add(el);
    const row = fillFields.querySelector('[data-line-id="' + c.lineId + '"]');
    if (row && c.type !== "value") targets.add(row);
  }
  targets.forEach((el) => el.classList.add("fill-flash"));
  for (const id of flagLineIds) {
    const row = fillFields.querySelector('[data-line-id="' + id + '"]');
    if (row) row.classList.add("fill-check");
  }
  const first = targets.values().next().value;
  if (first && typeof first.scrollIntoView === "function") {
    try { first.scrollIntoView({ block: "nearest" }); } catch (err) { /* old browsers */ }
  }
  fillFlashTimer = setTimeout(() => {
    fillFields.querySelectorAll(".fill-flash").forEach((el) => el.classList.remove("fill-flash"));
  }, 1700);
}

function undoFillDictation() {
  if (!fillDictateSnapshot || !fillParsed) return;
  fillState = fillDictateSnapshot;
  fillDictateSnapshot = null;
  fillDictChanges = [];
  renderFillFields();
  renderFillTools();
  syncFillPreview();
  fillDictateUndo.classList.add("hidden");
  renderDictationChanges();
  fillDictateSummary.textContent = "Undone.";
}

function dictChangeLabel(change) {
  let raw = "field";
  if (change.type === "value") raw = ((change.label ? change.label + " " : "") + (change.to || "")).trim() || "field";
  else if (change.type === "tick") raw = (change.to ? "Keep " : "Drop ") + (change.label || "line");
  else if (change.type === "details") raw = "Details " + (change.to || "");
  else if (change.label) raw = change.label;
  return raw.replace(/\s+/g, " ").trim().slice(0, 48);
}

function renderDictationChanges() {
  const host = document.getElementById("fillDictateChanges");
  if (!host) return;
  host.innerHTML = "";
  if (!fillDictChanges.length) {
    host.classList.add("hidden");
    return;
  }
  host.classList.remove("hidden");
  fillDictChanges.forEach((change, i) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "dictate-undo";
    btn.textContent = "Undo " + dictChangeLabel(change);
    btn.addEventListener("click", () => undoOneDictation(i));
    host.appendChild(btn);
  });
}

function undoOneDictation(index) {
  const speed = speedApi();
  const change = fillDictChanges[index];
  if (!speed || !change || !fillParsed) return;
  fillState = speed.undoDictationChange(fillState, change);
  fillDictChanges.splice(index, 1);
  if (!fillDictChanges.length) {
    fillDictateSnapshot = null;
    if (fillDictateUndo) fillDictateUndo.classList.add("hidden");
    if (fillDictateSummary) fillDictateSummary.textContent = "Dictation undone.";
  }
  renderFillFields();
  renderFillTools();
  syncFillPreview();
  renderDictationChanges();
}

function clearFillDictation() {
  if (!fillDictate) return;
  fillDictate.value = "";
  fillDictateSummary.textContent = "";
  fillDictate.focus();
}

function toggleFillCollapsed() {
  fillCollapsed = !fillCollapsed;
  renderFillChrome();
}

function linePreviewText(line) {
  if (line.type === "choice") {
    return line.options.map((o) => o.text).join(" / ");
  }
  const body = line.body || (line.raw || "").replace(/^\s*-\s*/, "");
  return body.replace(/\s+/g, " ").trim();
}

function renderFillFields() {
  fillFields.innerHTML = "";
  if (!fillParsed) return;
  const api = fillApi();
  const fieldById = Object.fromEntries(fillParsed.fields.map((f) => [f.id, f]));
  for (const line of fillParsed.lines) {
    if (line.type === "heading" || line.type === "blank") continue;
    if (line.type === "choice") {
      const fs = document.createElement("fieldset");
      fs.className = "fill-choice";
      const legend = document.createElement("legend");
      legend.className = "fill-choice-legend";
      const speed = speedApi();
      const exclusive = speed && speed.isExclusiveChoice(line.options.map((o) => o.text));
      legend.textContent = exclusive ? "Pick one" : "Options";
      fs.appendChild(legend);
      if (exclusive) {
        const group = document.createElement("div");
        group.className = "fill-quick-row";
        group.setAttribute("role", "group");
        const flags = fillState.options[line.id] || {};
        const chosen = line.options.filter((o) => flags[o.id] !== false);
        line.options.forEach((opt) => {
          const b = document.createElement("button");
          b.type = "button";
          b.className = "fill-quick-chip";
          b.textContent = opt.text;
          const only = chosen.length === 1 && chosen[0].id === opt.id;
          b.setAttribute("aria-pressed", only ? "true" : "false");
          b.addEventListener("click", () => {
            if (only) line.options.forEach((o) => { fillState.options[line.id][o.id] = true; });
            else line.options.forEach((o) => { fillState.options[line.id][o.id] = o.id === opt.id; });
            renderFillFields();
            onFillControlChange();
          });
          group.appendChild(b);
        });
        fs.appendChild(group);
      } else {
        for (const opt of line.options) {
          fs.appendChild(makeCheckRow("fill-option", opt.text, fillState.options[line.id][opt.id] !== false, (on) => {
            fillState.options[line.id][opt.id] = on;
            onFillControlChange();
          }));
          for (const seg of opt.segments) {
            if (seg.type === "field") fs.appendChild(makeFieldInput(fieldById[seg.id] || seg));
          }
        }
      }
      fillFields.appendChild(fs);
      continue;
    }
    // Number fields live inside the tick row (see makePolarityRow), so
    // they stay editable whether the line is ticked or not.
    const inlineFields = (line.segments || []).filter((s) => s.type === "field" && !INLINE_FIELD_KINDS[s.kind]);
    const polarity = line.polarity || { kind: "omit" };
    const onlyFieldLine = inlineFields.length > 0 && linePreviewText(line).replace(/[:_\s\[\]]+/g, "") === "";
    const needsTick = !onlyFieldLine || polarity.kind === "allergy" || polarity.kind === "pmhx";
    if (needsTick) {
      fillFields.appendChild(makePolarityRow(line, api));
    }
    const included = fillState.included[line.id] !== false;
    // Denials / allergy / PMHx hide their own blanks while flipped. On
    // positive and omit lines the boxes stay, and typing re-ticks the
    // line (round 4: "Diarrhea x 1/7" unticked -> type 3 -> "x 3/7").
    const live = api.fieldsLiveWhenUnticked ? api.fieldsLiveWhenUnticked(line) : false;
    if (included || live) {
      for (const seg of inlineFields) {
        const src = fieldById[seg.id] || seg;
        const merged = seg.durationUnit ? Object.assign({}, src, { durationUnit: seg.durationUnit }) : src;
        fillFields.appendChild(makeFieldInput(merged, line));
      }
    }
  }
}

function makePolarityRow(line, api) {
  const row = document.createElement("div");
  const desc = api && api.describeLine ? api.describeLine(line, fillState) : {
    kind: (line.polarity && line.polarity.kind) || "omit",
    label: linePreviewText(line),
    hint: "",
    showDetails: false,
    detailsPlaceholder: "",
  };
  const fixed = !!line.fixed;
  if (fixed && fillState.included) fillState.included[line.id] = true;
  const included = fixed || fillState.included[line.id] !== false;
  row.className = "fill-line fill-polarity-" + desc.kind + (included ? " is-on" : " is-off") + (fixed ? " fill-fixed" : "");
  row.dataset.lineId = line.id;
  if (fixed) row.dataset.fixed = "1";
  const id = "fill-ctrl-" + line.id;
  const input = document.createElement("input");
  input.type = "checkbox";
  input.id = id;
  input.checked = included;
  if (fixed) {
    input.setAttribute("aria-disabled", "true");
    input.setAttribute("aria-label", (desc.label || linePreviewText(line)) + " (always included)");
    input.title = "Always included in the note";
  }
  const textWrap = document.createElement("div");
  textWrap.className = "fill-line-text";
  const label = document.createElement("label");
  label.className = "fill-line-label";
  if (!fixed) label.htmlFor = id;
  label.textContent = desc.label;
  const hint = document.createElement("span");
  hint.className = "fill-hint";
  hint.textContent = desc.hint || "";
  if (!desc.hint) hint.hidden = true;
  textWrap.appendChild(label);
  textWrap.appendChild(hint);
  row.appendChild(input);
  row.appendChild(textWrap);

  const widgets = desc.widgets || desc.numbers || [];
  if (widgets.length) {
    const nums = document.createElement("div");
    nums.className = "fill-numbers";
    for (const w of widgets) nums.appendChild(makeWidget(w));
    row.appendChild(nums);
  }

  // After a widget changes: re-tick if the engine says so, then refresh
  // the row in place so the focused control keeps focus.
  function afterWidgetChange(fieldId, value, focusId) {
    const result = api.setFieldValue(fillParsed, fillState, fieldId, value);
    if (result.ticked) {
      input.checked = true;
      const hasOtherFields = (line.segments || []).some((s) => s.type === "field" && !INLINE_FIELD_KINDS[s.kind]);
      if (hasOtherFields && !(api.fieldsLiveWhenUnticked && api.fieldsLiveWhenUnticked(line))) {
        renderFillFields();
        refocus(focusId);
      }
    }
    refreshRow();
    onFillControlChange();
  }

  function makeWidget(w) {
    if (w.kind === "freq") {
      const wrap = document.createElement("label");
      wrap.className = "fill-num";
      const cap = document.createElement("span");
      cap.className = "fill-num-cap";
      cap.textContent = w.label;
      const sel = document.createElement("select");
      sel.id = "fill-num-" + w.id;
      sel.className = "fill-num-select";
      sel.setAttribute("aria-label", "Frequency (template says " + w.original + ")");
      for (const opt of w.options) {
        const o = document.createElement("option");
        o.value = opt;
        o.textContent = opt;
        sel.appendChild(o);
      }
      const current = w.options.find((o) => o.toLowerCase() === String(w.value || w.original).toLowerCase()) || w.options[0];
      sel.value = current;
      sel.addEventListener("change", () => afterWidgetChange(w.id, sel.value, sel.id));
      wrap.appendChild(cap);
      wrap.appendChild(sel);
      return wrap;
    }
    if (w.kind === "pick" || w.kind === "yn") {
      const group = document.createElement("div");
      group.className = "fill-pick";
      group.setAttribute("role", "group");
      group.setAttribute("aria-label", w.kind === "yn" ? w.label : "Pick one: " + w.options.join(" or "));
      const cap = document.createElement("span");
      cap.className = "fill-num-cap";
      cap.textContent = w.kind === "yn" ? "Y/N" : w.label;
      group.appendChild(cap);
      w.options.forEach((opt, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "fill-chip";
        b.id = "fill-num-" + w.id + "-" + i;
        b.textContent = w.kind === "yn" ? (opt === "yes" ? "Yes" : "No") : opt;
        b.setAttribute("aria-pressed", w.value === opt ? "true" : "false");
        b.addEventListener("click", () => {
          // Tapping the chosen chip again goes back to the template text.
          const next = (fillState.values[w.id] || "") === opt ? "" : opt;
          group.querySelectorAll(".fill-chip").forEach((c, j) => {
            c.setAttribute("aria-pressed", next && w.options[j] === next ? "true" : "false");
          });
          afterWidgetChange(w.id, next, b.id);
        });
        group.appendChild(b);
      });
      return group;
    }
    const wrap = document.createElement("label");
    wrap.className = "fill-num";
    const cap = document.createElement("span");
    cap.className = "fill-num-cap";
    cap.textContent = w.label;
    const box = document.createElement("input");
    box.type = "text";
    box.id = "fill-num-" + w.id;
    box.className = "fill-num-input";
    box.autocomplete = "off";
    box.inputMode = /^\d+(?:\.\d+)?$/.test(w.original) ? "decimal" : "text";
    box.placeholder = w.original;
    box.setAttribute("aria-label", w.label + " (template says " + w.original + ")");
    box.value = w.value;
    box.addEventListener("input", () => afterWidgetChange(w.id, box.value, box.id));
    wrap.appendChild(cap);
    wrap.appendChild(box);
    return wrap;
  }

  function refreshRow() {
    const next = api.describeLine(line, fillState);
    if (line.fixed && fillState.included) fillState.included[line.id] = true;
    const on = !!line.fixed || fillState.included[line.id] !== false;
    row.className = "fill-line fill-polarity-" + next.kind + (on ? " is-on" : " is-off") + (line.fixed ? " fill-fixed" : "");
    label.textContent = next.label;
    hint.textContent = next.hint || "";
    hint.hidden = !next.hint;
    if (line.fixed) input.checked = true;
  }

  const details = document.createElement("input");
  details.type = "text";
  details.className = "fill-details" + (desc.detailsKind === "vital" ? " fill-details-vital" : "");
  details.autocomplete = "off";
  if (desc.detailsKind === "vital") details.inputMode = /\//.test(desc.detailsPlaceholder || "") ? "text" : "decimal";
  details.placeholder = desc.detailsPlaceholder || "";
  if (desc.detailsCap) details.setAttribute("aria-label", desc.detailsCap);
  details.value = (fillState.details && fillState.details[line.id]) || "";
  details.hidden = !desc.showDetails;
  details.addEventListener("input", () => {
    if (!fillState.details) fillState.details = {};
    fillState.details[line.id] = details.value;
    const next = api.describeLine(line, fillState);
    label.textContent = next.label;
    hint.textContent = next.hint || "";
    hint.hidden = !next.hint;
    onFillControlChange();
  });
  if (fixed) {
    const keepOn = (e) => { e.preventDefault(); input.checked = true; fillState.included[line.id] = true; };
    input.addEventListener("click", keepOn);
    input.addEventListener("change", keepOn);
  }
  input.addEventListener("change", () => {
    if (line.fixed) { input.checked = true; fillState.included[line.id] = true; return; }
    fillState.included[line.id] = input.checked;
    // Rebuild so details / field boxes appear or hide with the tick.
    renderFillFields();
    onFillControlChange();
  });
  row.appendChild(details);
  return row;
}

const INLINE_FIELD_KINDS = { number: true, freq: true, pick: true, yn: true };

function refocus(id) {
  const again = id ? document.getElementById(id) : null;
  if (!again) return;
  again.focus();
  if (typeof again.setSelectionRange === "function" && typeof again.value === "string") {
    try { again.setSelectionRange(again.value.length, again.value.length); } catch (err) { /* select / button */ }
  }
}

function makeCheckRow(className, text, checked, onChange) {
  const row = document.createElement("div");
  row.className = className;
  const id = "fill-ctrl-" + Math.random().toString(36).slice(2, 10);
  const input = document.createElement("input");
  input.type = "checkbox";
  input.id = id;
  input.checked = checked;
  input.addEventListener("change", () => onChange(input.checked));
  const label = document.createElement("label");
  label.htmlFor = id;
  label.textContent = text;
  row.appendChild(input);
  row.appendChild(label);
  return row;
}

function makeFieldInput(field, line) {
  const wrap = document.createElement("div");
  wrap.className = "fill-field";
  const lab = document.createElement("label");
  lab.className = "fill-field-label";
  const id = "fill-field-" + field.id;
  lab.htmlFor = id;
  lab.textContent = field.label || "Details";
  const input = document.createElement("input");
  input.type = "text";
  input.id = id;
  input.autocomplete = "off";
  if (field.kind === "duration") {
    input.inputMode = "numeric";
    input.placeholder = "e.g. 3";
  }
  input.value = fillState.values[field.id] || "";
  input.addEventListener("input", () => {
    const api = fillApi();
    const result = api.setFieldValue
      ? api.setFieldValue(fillParsed, fillState, field.id, input.value)
      : (fillState.values[field.id] = input.value, { ticked: false });
    if (result.ticked && line) {
      // The line was unticked: tick it and redraw its row, keeping focus here.
      renderFillFields();
      refocus(id);
    }
    onFillControlChange();
  });
  wrap.appendChild(lab);
  wrap.appendChild(input);
  const speed = speedApi();
  if (field.kind === "duration" && speed) {
    const row = document.createElement("div");
    row.className = "fill-quick-row";
    speed.DURATION_CHIPS.forEach((chip) => {
      const value = speed.durationChipValue(chip.id, field.durationUnit);
      if (!value) return;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "fill-quick-chip";
      b.textContent = chip.label;
      b.setAttribute("aria-pressed", input.value === value ? "true" : "false");
      b.addEventListener("click", () => {
        input.value = input.value === value ? "" : value;
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      row.appendChild(b);
    });
    if (row.childElementCount) wrap.appendChild(row);
  }
  return wrap;
}

function generatedFillText() {
  const api = fillApi();
  const speed = speedApi();
  if (!api || !fillParsed) return "";
  let text = api.renderTemplate(fillParsed, fillState);
  if (!speed) return text;
  text = speed.applyQuickPicks(text, fillQuickSel);
  fillSnippets.forEach((snippet) => {
    text = speed.insertSnippet(text, snippet);
  });
  if (fillMcPhrase) text = speed.insertSnippet(text, fillMcPhrase);
  fillAppendices.forEach((block) => {
    const merged = speed.appendComplaint(text, block);
    if (merged.added) text = merged.note;
  });
  return text;
}

function refreshChangeSummary() {
  const el = document.getElementById("fillChangeSummary");
  const speed = speedApi();
  if (!el || !speed || !fillPreview) return;
  const sum = speed.noteChangeSummary(fillBaseline, fillPreview.value);
  el.replaceChildren();
  if (!sum.changed) {
    el.textContent = "Same as the template";
    el.classList.remove("is-changed");
    return;
  }
  el.classList.add("is-changed");
  const n = sum.added + sum.removed;
  const head = document.createElement("div");
  head.className = "fill-change-head";
  head.textContent = n + (n === 1 ? " line differs from the template" : " lines differ from the template");
  el.appendChild(head);
  sum.lines.filter((line) => line.op !== "same" && line.text.trim()).slice(0, 4).forEach((line) => {
    const row = document.createElement("div");
    row.className = "fill-diff-" + line.op;
    row.textContent = (line.op === "add" ? "+ " : "− ") + line.text;
    el.appendChild(row);
  });
}

function syncFillPreview() {
  if (window.__phase2) window.__phase2.noteReset();
  if (!fillPreview) return;
  fillPreview.value = generatedFillText();
  fillDirty = false;
  fillResetBtn.classList.add("hidden");
  refreshChangeSummary();
}

function onFillControlChange() {
  if (fillDirty) return;
  fillPreview.value = generatedFillText();
  refreshChangeSummary();
  renderQuickPicks();
}

function onFillPreviewInput() {
  fillDirty = fillPreview.value !== generatedFillText();
  fillResetBtn.classList.toggle("hidden", !fillDirty);
  refreshChangeSummary();
}

function resetFillPreview() {
  syncFillPreview();
}

async function handleFillCopy() {
  const text = fillPreview.value;
  let copied = false;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch (err) {
      copied = false;
    }
  }
  if (!copied) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    try { copied = document.execCommand("copy"); } catch (err) { copied = false; }
    document.body.removeChild(ta);
  }
  if (!copied) return false;
  if (window.__phase3) window.__phase3.noteCopied(text, activeTemplate && activeTemplate.title);
  fillCopyBtn.classList.add("copied");
  fillCopyLabel.textContent = "Copied to clipboard";
  fillCopyIcon.innerHTML = COPIED_ICON;
  setTimeout(() => {
    fillCopyBtn.classList.remove("copied");
    fillCopyLabel.textContent = "Copy note";
    fillCopyIcon.innerHTML = COPY_ICON;
  }, 1600);
  return true;
}

function bindFillResize() {
  if (!fillHandle) return;
  let dragging = false;
  let startY = 0;
  let startH = 0;
  let startX = 0;
  let startW = 0;
  function onMove(ev) {
    if (!dragging) return;
    if (fillWideQuery.matches) {
      const x = ev.touches ? ev.touches[0].clientX : ev.clientX;
      const viewW = detailView.getBoundingClientRect().width || window.innerWidth;
      const max = Math.min(760, Math.round(viewW * 0.65));
      const clamped = Math.max(300, Math.min(max, Math.round(startW - (x - startX))));
      fillPanelWidth = clamped + "px";
      renderFillChrome();
      return;
    }
    const y = ev.touches ? ev.touches[0].clientY : ev.clientY;
    const viewH = detailView.getBoundingClientRect().height || window.innerHeight;
    const next = Math.round(startH - (y - startY));
    const min = 140;
    const max = Math.round(viewH * 0.85);
    if (next < 100) {
      fillCollapsed = true;
      renderFillChrome();
      return;
    }
    fillCollapsed = false;
    const clamped = Math.max(min, Math.min(max, next));
    fillSheetHeight = clamped + "px";
    renderFillChrome();
  }
  function onUp() {
    if (!dragging) return;
    dragging = false;
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("touchmove", onMove);
    window.removeEventListener("touchend", onUp);
    if (fillPanelWidth) localStorage.setItem(FILL_WIDTH_KEY, fillPanelWidth);
  }
  function onDown(ev) {
    ev.preventDefault();
    dragging = true;
    startY = ev.touches ? ev.touches[0].clientY : ev.clientY;
    startH = fillPanel.getBoundingClientRect().height;
    startX = ev.touches ? ev.touches[0].clientX : ev.clientX;
    startW = fillPanel.getBoundingClientRect().width;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("touchend", onUp);
  }
  fillHandle.addEventListener("dblclick", () => {
    fillPanelWidth = "";
    localStorage.removeItem(FILL_WIDTH_KEY);
    renderFillChrome();
  });
  fillHandle.addEventListener("pointerdown", onDown);
  fillHandle.addEventListener("touchstart", onDown, { passive: false });
}

function renderFillTools() {
  const speed = speedApi();
  const snip = document.getElementById("fillSnippetRow");
  const mc = document.getElementById("fillMcRow");
  if (snip && speed) {
    if (window.__phase2) window.__phase2.renderSnippets();
    else {
      snip.innerHTML = "";
      speed.SNIPPETS.forEach((snippet) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "fill-quick-chip";
        b.textContent = snippet.label;
        b.setAttribute("aria-pressed", fillSnippets.indexOf(snippet.text) !== -1 ? "true" : "false");
        b.addEventListener("click", () => toggleSnippet(snippet.text));
        snip.appendChild(b);
      });
    }
  }
  if (mc && speed) {
    mc.innerHTML = "";
    const label = document.createElement("span");
    label.className = "fill-quick-label";
    label.textContent = "MC";
    mc.appendChild(label);
    speed.DURATION_CHIPS.forEach((chip) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "fill-quick-chip";
      b.dataset.mc = chip.id;
      b.textContent = chip.label;
      const phrase = speed.mcPhrase(chip.days, new Date());
      b.setAttribute("aria-pressed", fillMcPhrase === phrase ? "true" : "false");
      b.addEventListener("click", () => applyMcChip(chip));
      mc.appendChild(b);
    });
  }
  renderQuickPicks();
}

function forgetSnippet(text) {
  const at = fillSnippets.indexOf(text);
  if (at === -1) return;
  fillSnippets.splice(at, 1);
  if (window.__phase2) window.__phase2.renderSnippets();
  if (!fillDirty) onFillControlChange();
}

function setFilledNote(text) {
  if (!fillPreview) return;
  fillPreview.value = text;
  onFillPreviewInput();
}

function templatesParentPath() {
  try {
    if (window.parent === window) return "";
    return window.parent.location.pathname || "";
  } catch (err) {
    return "";
  }
}

function toggleSnippet(text) {
  const at = fillSnippets.indexOf(text);
  if (at === -1) fillSnippets.push(text);
  else fillSnippets.splice(at, 1);
  renderFillTools();
  if (fillDirty && fillPreview) {
    const speed = speedApi();
    fillPreview.value = at === -1 && speed ? speed.insertSnippet(fillPreview.value, text) : generatedFillText();
    if (at !== -1) fillDirty = fillPreview.value !== generatedFillText();
    refreshChangeSummary();
    return;
  }
  onFillControlChange();
}

function applyMcChip(chip) {
  const speed = speedApi();
  const api = fillApi();
  if (!speed || !api || !fillParsed) return;
  const phrase = speed.mcPhrase(chip.days, new Date());
  fillMcPhrase = fillMcPhrase === phrase ? "" : phrase;
  if (fillMcPhrase) {
    fillParsed.lines.forEach((line) => {
      if (line.type !== "item") return;
      if (!/\b(?:MC|medical certificate|sick leave)\b/i.test(line.body || "")) return;
      const fields = (line.segments || []).filter((seg) => seg.type === "field");
      const df = fields.find((f) => f.kind === "duration") ||
        fields.find((f) => f.kind === "number" && /day/i.test(f.label || "")) ||
        fields.find((f) => f.kind === "number");
      if (!df) return;
      const value = df.kind === "duration" ? speed.durationChipValue(chip.id, df.durationUnit) : String(chip.days);
      if (value) api.setFieldValue(fillParsed, fillState, df.id, value);
    });
  }
  renderFillFields();
  renderFillTools();
  onFillControlChange();
}

function renderQuickPicks() {
  const host = document.getElementById("fillQuickPicks");
  const speed = speedApi();
  const api = fillApi();
  if (!host || !speed || !api || !fillParsed) return;
  const plain = api.renderTemplate(fillParsed, fillState);
  const choiceRaws = new Set(fillParsed.lines.filter((line) => line.type === "choice").map((line) => String(line.raw).trim()));
  const picks = speed.scanQuickPicks(plain).filter((pick) => {
    const line = plain.split("\n").find((row) => row.includes(pick.raw));
    return !(line && choiceRaws.has(line.trim()));
  });
  host.innerHTML = "";
  if (!picks.length) {
    host.classList.add("hidden");
    return;
  }
  host.classList.remove("hidden");
  const seen = {};
  picks.forEach((pick) => {
    const nth = seen[pick.raw] || 0;
    seen[pick.raw] = nth + 1;
    const group = document.createElement("div");
    group.className = "fill-quick-row";
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", pick.raw);
    pick.options.forEach((opt) => {
      const sel = fillQuickSel.find((s) => s.raw === pick.raw && (s.nth || 0) === nth);
      const b = document.createElement("button");
      b.type = "button";
      b.className = "fill-quick-chip";
      b.textContent = opt;
      b.setAttribute("aria-pressed", sel && String(sel.choice).toLowerCase() === opt.toLowerCase() ? "true" : "false");
      b.addEventListener("click", () => {
        const current = fillQuickSel.find((s) => s.raw === pick.raw && (s.nth || 0) === nth);
        fillQuickSel = fillQuickSel.filter((s) => !(s.raw === pick.raw && (s.nth || 0) === nth));
        if (!current || String(current.choice).toLowerCase() !== opt.toLowerCase()) {
          fillQuickSel.push({ raw: pick.raw, nth, choice: opt });
        }
        renderQuickPicks();
        onFillControlChange();
      });
      group.appendChild(b);
    });
    host.appendChild(group);
  });
}

function closeAddComplaint() {
  const pop = document.getElementById("addComplaintPop");
  if (!pop) return;
  pop.classList.add("hidden");
  pop.setAttribute("hidden", "");
}

function toggleAddComplaint() {
  const pop = document.getElementById("addComplaintPop");
  const input = document.getElementById("addComplaintInput");
  if (!pop || !input) return;
  if (pop.hasAttribute("hidden")) {
    pop.classList.remove("hidden");
    pop.removeAttribute("hidden");
    input.value = "";
    renderComplaintHits("");
    input.focus();
  } else {
    closeAddComplaint();
  }
}

function renderComplaintHits(q) {
  const box = document.getElementById("addComplaintResults");
  const speed = speedApi();
  if (!box || !speed) return;
  const list = activeData().templates.filter((t) => !activeTemplate || t.id !== activeTemplate.id);
  const hits = q.trim() ? speed.searchTemplates(list, q).slice(0, 6) : [];
  box.innerHTML = "";
  hits.forEach((hit) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "complaint-hit";
    btn.textContent = hit.template.title;
    btn.addEventListener("click", () => applyComplaint(hit.template));
    box.appendChild(btn);
  });
}

function applyComplaint(template) {
  const speed = speedApi();
  const api = fillApi();
  const msg = document.getElementById("addComplaintMsg");
  if (!speed || !api || !template) return;
  const block = speed.relevantSections(template.body, template.title, api);
  const merged = speed.appendComplaint(fillPreview ? fillPreview.value : "", block);
  if (!merged.added) {
    if (msg) msg.textContent = merged.reason === "already-in-note" ? "Already in this note." : "Nothing to add from that template.";
    return;
  }
  fillAppendices.push(block);
  if (fillDirty && fillPreview) fillPreview.value = merged.note;
  else syncFillPreview();
  refreshChangeSummary();
  if (msg) msg.textContent = "Added " + template.title;
  closeAddComplaint();
}

function noteIsPristine() {
  if (!filling || !fillPreview) return true;
  return !fillDirty && !fillAppendices.length && !fillSnippets.length && !fillMcPhrase && !fillQuickSel.length && !fillDictChanges.length && fillPreview.value === fillBaseline;
}

function resetFillAll() {
  const api = fillApi();
  if (!api || !activeTemplate) return;
  clearFillExtras();
  fillDirty = false;
  fillParsed = api.parseTemplate(activeTemplate.body);
  fillState = api.defaultState(fillParsed);
  fillBaseline = api.renderTemplate(fillParsed, fillState);
  resetDictate();
  renderFillFields();
  renderFillTools();
  syncFillPreview();
}

function focusSearch() {
  if (editing || view === "add") return;
  if (view !== "list") {
    if (!confirmDiscardIfEditing()) return;
    view = "list";
    activeTemplate = null;
    closeFill({ silent: true });
    render();
  }
  const input = searchBoxes[0].input;
  if (!input) return;
  input.focus();
  if (typeof input.select === "function") input.select();
}

function moveActiveRow(delta) {
  const rows = listRows.querySelectorAll("button.row");
  if (!rows.length) return;
  listActiveIndex = (listActiveIndex + delta + rows.length) % rows.length;
  markActiveRow();
  const row = rows[listActiveIndex];
  if (row && typeof row.scrollIntoView === "function") {
    try { row.scrollIntoView({ block: "nearest" }); } catch (err) { /* old browsers */ }
  }
}

function onGlobalKey(e) {
  const meta = e.metaKey || e.ctrlKey;
  const tag = document.activeElement && document.activeElement.tagName;
  const focused = document.activeElement;
  const hiddenFocus = focused && (focused.closest(".hidden") || focused.closest("[hidden]"));
  const editable = focused && focused.isContentEditable;
  const typing = !hiddenFocus && (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || editable);
  if (window.__phase7 && window.__phase7.onKey && window.__phase7.onKey(e)) return;
  if (meta && e.key === "Enter") {
    e.preventDefault();
    if (filling) handleFillCopy();
    else handleCopy();
    return;
  }
  if (meta && (e.key === "k" || e.key === "K")) {
    e.preventDefault();
    if (window.__phase5 && window.__phase5.toggle) window.__phase5.toggle();
    else focusSearch();
    return;
  }
  if (e.key === "/" && !typing && !meta && !e.altKey) {
    e.preventDefault();
    focusSearch();
    return;
  }
  if (e.key === "Escape") {
    if (window.__phase2 && window.__phase2.closeTop()) return;
    if (editReviewing) {
      hideEditDiff();
      return;
    }
    const pop = document.getElementById("addComplaintPop");
    if (pop && !pop.hasAttribute("hidden")) {
      closeAddComplaint();
      return;
    }
    if (filling && !noteIsPristine()) {
      e.preventDefault();
      resetFillAll();
      return;
    }
    if (filling) {
      closeFill();
      return;
    }
    if (view === "detail" || view === "add") {
      if (view === "add") closeAddView();
      else closeDetail();
      return;
    }
    if (query || activeCategory) {
      activeCategory = null;
      setQuery("");
    }
    return;
  }
  if (view !== "list") return;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    if (tag === "TEXTAREA" || tag === "SELECT") return;
    e.preventDefault();
    moveActiveRow(e.key === "ArrowDown" ? 1 : -1);
  } else if (e.key === "Enter" && !meta && tag !== "BUTTON") {
    const row = listRows.querySelector("button.row.is-active");
    if (row) {
      e.preventDefault();
      row.click();
    }
  }
}

function bindEvents() {
  modeToggle.querySelectorAll(".mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchMode(btn.dataset.mode));
  });

  searchBoxes.forEach(({ input, clearBtn }) => {
    input.addEventListener("input", () => setQuery(input.value, { fromInput: input }));
    input.addEventListener("focus", () => {
      if (view === "detail" || view === "add") setQuery(query);
    });
    clearBtn.addEventListener("click", clearQuery);
  });

  backBtn.addEventListener("click", closeDetail);
  copyBtn.addEventListener("click", handleCopy);
  copyBtnTop.addEventListener("click", handleCopy);
  starBtn.addEventListener("click", () => {
    if (activeTemplate) toggleStar(activeTemplate);
  });
  editBtn.addEventListener("click", enterEdit);
  cancelEditBtn.addEventListener("click", cancelEdit);
  if (undoEditBtn) undoEditBtn.addEventListener("click", undoEditDraft);
  saveEditBtn.addEventListener("click", reviewEdit);
  if (editDiffBack) editDiffBack.addEventListener("click", hideEditDiff);
  if (editDiffConfirm) editDiffConfirm.addEventListener("click", saveEdit);
  if (undoSaveBtn) undoSaveBtn.addEventListener("click", undoSavedEdit);

  addTemplateBtn.addEventListener("click", openAddTemplate);
  addBackBtn.addEventListener("click", closeAddView);
  cancelAddBtn.addEventListener("click", closeAddView);
  saveAddBtn.addEventListener("click", saveAddTemplate);

  fillBtn.addEventListener("click", toggleFill);
  fillCloseBtn.addEventListener("click", () => closeFill());
  fillCollapseBtn.addEventListener("click", toggleFillCollapsed);
  fillResetBtn.addEventListener("click", resetFillPreview);
  if (fillDictateApply) fillDictateApply.addEventListener("click", applyFillDictation);
  if (fillDictateClear) fillDictateClear.addEventListener("click", clearFillDictation);
  if (fillDictateUndo) fillDictateUndo.addEventListener("click", undoFillDictation);
  fillCopyBtn.addEventListener("click", handleFillCopy);
  fillPreview.addEventListener("input", onFillPreviewInput);
  const addComplaintBtn = document.getElementById("addComplaintBtn");
  const addComplaintInput = document.getElementById("addComplaintInput");
  if (addComplaintBtn) addComplaintBtn.addEventListener("click", toggleAddComplaint);
  if (addComplaintInput) addComplaintInput.addEventListener("input", () => renderComplaintHits(addComplaintInput.value));
  document.addEventListener("keydown", onGlobalKey);
  bindFillResize();
  if (fillWideQuery.addEventListener) {
    fillWideQuery.addEventListener("change", renderFillChrome);
  } else if (fillWideQuery.addListener) {
    fillWideQuery.addListener(renderFillChrome);
  }
  if (window.Phase2Ui) {
    window.__phase2 = window.Phase2Ui.mount({
      getMode: function () { return mode; },
      parentPath: templatesParentPath,
      snippetOn: function (text) { return fillSnippets.indexOf(text) !== -1; },
      toggleSnippet: toggleSnippet,
      forgetSnippet: forgetSnippet,
      getNote: function () { return fillPreview ? fillPreview.value : ""; },
      setNote: setFilledNote,
      copyNote: handleFillCopy,
      templates: function () { return activeData().templates; },
      editTemplate: function (id) {
        const found = activeData().templates.find((t) => t.id === id);
        if (!found) return;
        openTemplate(found);
        enterEdit();
      },
      fillApi: fillApi,
      speedApi: speedApi,
    });
  }
  if (window.Phase3Ui) {
    window.__phase3 = window.Phase3Ui.mount({
      parentPath: templatesParentPath,
      getNote: function () { return fillPreview ? fillPreview.value : ""; },
      setNote: setFilledNote,
      templateTitle: function () { return activeTemplate ? activeTemplate.title : ""; },
    });
  }
  if (window.Phase4Ui) {
    window.__phase4 = window.Phase4Ui.mount({
      parentPath: templatesParentPath,
      getMode: function () { return mode; },
      getNote: function () { return fillPreview ? fillPreview.value : ""; },
      setNote: setFilledNote,
      activeTemplate: function () { return activeTemplate; },
      speedApi: speedApi,
      snippetTexts: function () { return fillSnippets.slice(); },
      mcPhrase: function () { return fillMcPhrase; },
      launch: launchConsultBundle,
      setStarred: function (key, ids) {
        if (!data[key]) return;
        data[key].starredIds = new Set(ids);
      },
      rerender: function () { render(); },
    });
  }
  if (window.Phase5Ui) {
    window.__phase5 = window.Phase5Ui.mount({
      getTemplates: function () {
        const clinicRows = data.clinic.templates.map(function (t) {
          return { id: t.id, title: t.title, category: t.category, mode: "clinic" };
        });
        const teleRows = data.tele.templates.map(function (t) {
          return { id: t.id, title: t.title, category: t.category, mode: "tele" };
        });
        return clinicRows.concat(teleRows);
      },
      openTemplate: function (t) {
        if (!t) return;
        const target = t.mode === "tele" || t.mode === "clinic" ? t.mode : mode;
        if (target !== mode) {
          if (!confirmDiscardIfEditing()) return;
          switchMode(target);
        }
        if (mode !== target) return;
        const found = data[mode].templates.find(function (row) { return row.id === t.id; });
        if (found) openTemplate(found);
      },
      showList: function () {
        if (view !== "list") closeDetail();
      },
      noteOpen: function () { return filling && !!fillPreview; },
      getNote: function () { return fillPreview ? fillPreview.value : ""; },
      setNote: setFilledNote,
      speedApi: speedApi,
    });
  }
  if (window.Phase6Ui) {
    window.__phase6 = window.Phase6Ui.mount({
      noteOpen: function () { return filling && !!fillPreview; },
      getNote: function () { return fillPreview ? fillPreview.value : ""; },
      setNote: setFilledNote,
    });
  }
  if (window.Phase7Ui) {
    window.__phase7 = window.Phase7Ui.mount({
      noteOpen: function () { return filling && !!fillPreview; },
      getNote: function () { return fillPreview ? fillPreview.value : ""; },
      setNote: setFilledNote,
    });
  }
}

function launchConsultBundle(bundle) {
  const tools = window.Phase4Tools;
  const speed = speedApi();
  if (!tools || !speed || !bundle) return { ok: false, error: "Bundle is missing." };
  const target = bundle.mode === "tele" || bundle.mode === "clinic" ? bundle.mode : mode;
  if (target !== mode) {
    switchMode(target);
    if (mode !== target) return { ok: false, error: "Could not switch mode." };
  }
  const template = tools.resolveBundleTemplate(bundle, activeData().templates, function (list, query) {
    return speed.searchTemplates(list, query);
  });
  if (!template) return { ok: false, error: "No matching template." };
  openTemplate(template);
  openFill();
  const customApi = window.ConsultTools;
  const custom = customApi ? customApi.readSnippets(localStorage.getItem(customApi.SNIPPET_KEY)) : [];
  const actions = tools.bundleActions(bundle, speed.SNIPPETS.concat(custom));
  actions.snippetTexts.forEach(function (text) {
    if (fillSnippets.indexOf(text) === -1) fillSnippets.push(text);
  });
  if (actions.mcDays) {
    const chip = speed.DURATION_CHIPS.filter(function (row) { return row.days === actions.mcDays; })[0];
    if (chip) applyMcChip(chip);
  } else {
    renderFillTools();
    syncFillPreview();
  }
  if (actions.planLine && fillPreview) {
    const next = tools.insertIntoPlan(fillPreview.value, actions.planLine);
    if (window.__phase2 && window.__phase2.commitNote) window.__phase2.commitNote(next);
    else setFilledNote(next);
  }
  return { ok: true, title: template.title };
}

async function loadMode(key) {
  const cfg = MODES[key];
  const bucket = data[key];
  const remote = await SupaSync.pullState(cfg.app);
  if (remote && Array.isArray(remote.state && remote.state.templates)) {
    bucket.fromCache = false;
    bucket.templates = remote.state.templates;
    bucket.updatedAt = remote.updatedAt;
    bucket.starredIds = new Set(Array.isArray(remote.state.starred) ? remote.state.starred : []);
    localStorage.setItem(cfg.dataKey, JSON.stringify(bucket.templates));
    localStorage.setItem(cfg.updatedAtKey, bucket.updatedAt || "");
    localStorage.setItem(cfg.starredKey, JSON.stringify(Array.from(bucket.starredIds)));
  } else {
    bucket.fromCache = true;
    try {
      bucket.templates = JSON.parse(localStorage.getItem(cfg.dataKey) || "[]");
    } catch (err) {
      bucket.templates = [];
    }
    bucket.updatedAt = localStorage.getItem(cfg.updatedAtKey) || null;
    try {
      bucket.starredIds = new Set(JSON.parse(localStorage.getItem(cfg.starredKey) || "[]"));
    } catch (err) {
      bucket.starredIds = new Set();
    }
  }
}

async function bootTemplatesApp() {
  await Promise.all([loadMode("clinic"), loadMode("tele")]);
  renderModeToggle();
  bindEvents();
  render();
}

SupaSync.mountAuthGate(document.getElementById("authGate"), () => {
  document.getElementById("app").style.display = "";
  bootTemplatesApp();
});
