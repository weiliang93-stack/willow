// Pure logic for the renewal-alert Edge Function. No Deno or network calls
// here, so Node can test it. Reads the family hub state blob and decides
// which renewals and key dates to message about.
//
// Rule: an item gets one alert when it is 7 days away (or the first run that
// sees it inside 7 days) and one more when it is 1 day away (or today).
// Nothing is sent when nothing newly qualifies.

export const WINDOW_DAYS = 30;
export const STAGES = [
  { stage: "1", maxDays: 1 },
  { stage: "7", maxDays: 7 },
];

const DAY_MS = 86400000;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function todayInSingapore(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Singapore",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function parseISO(iso) {
  return new Date(`${iso}T00:00:00Z`);
}

export function diffDays(from, to) {
  return Math.round((parseISO(to) - parseISO(from)) / DAY_MS);
}

function isIso(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function prettyDate(iso) {
  const d = parseISO(iso);
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

function annualDateFor(entry, year) {
  const month = Number(entry && entry.month);
  const day = Number(entry && entry.day);
  if (!month || !day || month > 12 || day > 31) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return d.toISOString().slice(0, 10);
}

function nextAnnualDate(entry, today) {
  const year = Number(today.slice(0, 4));
  let iso = annualDateFor(entry, year);
  if (iso && iso < today) iso = annualDateFor(entry, year + 1);
  if (iso && entry.sinceYear && Number(iso.slice(0, 4)) < Number(entry.sinceYear)) {
    iso = annualDateFor(entry, Number(entry.sinceYear));
    if (iso && iso < today) iso = annualDateFor(entry, Number(entry.sinceYear) + 1);
  }
  return iso;
}

// Every dated thing the hub tracks, as { key, title, date, source }.
// `key` is stable per occurrence (includes the date), so a yearly item
// alerts again next year and an edited date alerts again.
export function collectItems(state, today) {
  const s = state || {};
  const items = [];
  const add = (source, id, title, date) => {
    if (!isIso(date) || !title) return;
    items.push({ key: `${source}:${id}:${date}`, title: String(title), date, source });
  };

  const policies = (s.insurance && Array.isArray(s.insurance.policies) ? s.insurance.policies : []).filter(
    (p) => p && typeof p === "object" && p.status !== "cancelled",
  );
  policies.forEach((p, i) => {
    const who = p.person || "Family";
    add("insurance", p.id || `${who}-${p.name || i}`.toLowerCase(), `${who} · ${p.name || "Cover"} premium`, p.nextDue);
  });

  for (const k of Array.isArray(s.keyDates) ? s.keyDates : []) {
    if (k) add("key", k.id || k.title, k.title, k.date);
  }

  (Array.isArray(s.annualDates) ? s.annualDates : []).forEach((a, i) => {
    if (a && a.label) add("annual", a.id || `annual-${i}`, a.label, nextAnnualDate(a, today));
  });

  const car = s.car || {};
  add("car", "coe", "Car COE expires", car.coeExpiry);
  add("car", "road-tax", "Road tax ends", car.roadTax && car.roadTax.end);
  add("car", "insurance", "Car insurance ends", car.insurance && car.insurance.end);
  const mcst = s.home && s.home.mcst;
  add("home", "mcst", "MCST bill due", mcst && mcst.nextDue);

  // The same thing can sit in keyDates and in a card (for example COE).
  // One alert per title and date.
  const seen = new Set();
  return items.filter((item) => {
    const id = `${item.date}|${item.title.toLowerCase()}`;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

function stageFor(daysLeft) {
  for (const { stage, maxDays } of STAGES) {
    if (daysLeft <= maxDays) return stage;
  }
  return null;
}

// sent: { [key]: { "7"?: iso, "1"?: iso } }. Returns what is newly due.
export function pickAlerts(items, today, sent = {}) {
  const due = [];
  const upcoming = [];
  for (const item of items) {
    const daysLeft = diffDays(today, item.date);
    if (daysLeft < 0 || daysLeft > WINDOW_DAYS) continue;
    const stage = stageFor(daysLeft);
    const done = sent[item.key] || {};
    if (stage && !done[stage]) due.push({ ...item, daysLeft, stage });
    else upcoming.push({ ...item, daysLeft });
  }
  const order = (a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title);
  due.sort(order);
  upcoming.sort(order);
  return { due, upcoming };
}

function whenWord(daysLeft) {
  if (daysLeft <= 0) return "Today";
  if (daysLeft === 1) return "Tomorrow";
  return `In ${daysLeft} days`;
}

export function formatMessage({ due, upcoming }, today) {
  if (!due.length) return "";
  const lines = [`Renewals and dates, ${prettyDate(today)}`, ""];
  for (const item of due) {
    lines.push(`${whenWord(item.daysLeft)} (${prettyDate(item.date)}): ${item.title}`);
  }
  const rest = upcoming.slice(0, 5);
  if (rest.length) {
    lines.push("", "Later in the next 30 days:");
    for (const item of rest) lines.push(`${prettyDate(item.date)}: ${item.title}`);
    if (upcoming.length > rest.length) lines.push(`+${upcoming.length - rest.length} more`);
  }
  return lines.join("\n");
}

// Returns the new sent map after the alerts in `due` went out. A 1-day alert
// also marks the 7-day one, so a late-added item is not alerted twice.
export function markSent(sent, due, today) {
  const next = { ...sent };
  for (const item of due) {
    const entry = { ...(next[item.key] || {}) };
    entry[item.stage] = today;
    if (item.stage === "1") entry["7"] = entry["7"] || today;
    next[item.key] = entry;
  }
  // Drop entries whose date is long past: the key ends with the ISO date.
  for (const key of Object.keys(next)) {
    const date = key.slice(-10);
    if (isIso(date) && diffDays(date, today) > 14) delete next[key];
  }
  return next;
}
