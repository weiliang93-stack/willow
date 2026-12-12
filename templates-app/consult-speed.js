// On-device helpers for the consult template app: shorthand search,
// Singapore MC dates, duration chips, snippets, inline picks, a second
// complaint block, note/edit diffs, and per-field dictation undo.
//
// Nothing here talks to the network, reads a microphone, or stores
// text. Callers keep dictation and note text in memory only. These
// helpers never see a patient name, NRIC, or phone number — they work
// on template titles and the note the doctor is already writing.
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ConsultSpeed = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  // Clinical shorthand a Singapore GP actually types. Each key is the
  // shortcut; phrases are what a template title is likely to say.
  const ALIASES = {
    urti: ["urti", "uri", "upper respiratory", "common cold", "cold"],
    age: ["age", "gastroenteritis", "acute gastroenteritis", "food poisoning"],
    uti: ["uti", "urinary tract", "cystitis"],
    hld: ["hld", "hyperlipid", "hypercholester", "cholesterol", "dyslipid"],
    dm: ["dm", "t2dm", "diabetes", "diabetic"],
    htn: ["htn", "hypertension", "high blood pressure"],
    gord: ["gord", "gerd", "reflux", "gastro-oesophageal", "gastroesophageal", "heartburn", "dyspepsia"],
    eczema: ["eczema", "atopic dermatitis", "dermatitis"],
    gout: ["gout", "podagra", "gouty"],
    mc: ["mc", "medical certificate", "sick leave"],
    memo: ["memo", "memorandum"],
    referral: ["referral", "refer to", "specialist"],
  };

  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  const DURATION_CHIPS = [
    { id: "1d", label: "1d", days: 1 },
    { id: "2d", label: "2d", days: 2 },
    { id: "3d", label: "3d", days: 3 },
    { id: "1w", label: "1w", days: 7 },
  ];

  const SNIPPETS = [
    {
      id: "safetynet",
      label: "Safety-net",
      text: "Safety-netting given. Return earlier if worsening, breathless, persistent high fever, drowsiness, or unable to drink.",
    },
    { id: "fitwork", label: "Fit for work", text: "Fit to return to work." },
    { id: "fitschool", label: "Fit for school", text: "Fit to return to school." },
    { id: "nkda", label: "NKDA", text: "NKDA" },
    { id: "nopmhx", label: "No PMHx", text: "No PMHx" },
  ];

  // Pick-one groups. A whole line of these becomes exclusive chips;
  // the same words inline ("mucus clear / turbid") become quick picks.
  const PICK_GROUPS = [
    ["mild", "moderate", "severe"],
    ["clear", "turbid", "cloudy"],
    ["l", "r", "bilateral"],
    ["left", "right", "bilateral"],
    ["left", "right", "both"],
    ["yes", "no"],
  ];

  function fold(s) {
    return String(s || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "\"": "&quot;",
      "'": "&#39;",
    }[c]));
  }

  function acronym(title) {
    const skip = { and: 1, of: 1, the: 1, for: 1, with: 1, a: 1, to: 1 };
    return fold(title)
      .split(" ")
      .filter((w) => w.length > 1 && !skip[w])
      .map((w) => w[0])
      .join("");
  }

  function aliasHit(query, key, phrases) {
    if (query === key) return true;
    if (query.length < 3) return false;
    return phrases.some((p) => p === query || p.startsWith(query));
  }

  function titleHitsAlias(title, cat, acr, key, phrases) {
    if (title.includes(key) || cat.includes(key) || acr === key) return true;
    return phrases.some((p) => title.includes(p) || cat.includes(p));
  }

  function fuzzyScore(needle, hay) {
    const n = needle.replace(/ /g, "");
    const h = hay.replace(/ /g, "");
    if (n.length < 4 || n.length > h.length) return 0;
    let i = 0;
    let gaps = 0;
    let last = -2;
    for (const ch of n) {
      const at = h.indexOf(ch, i);
      if (at < 0) return 0;
      if (last >= 0 && at > last + 1) gaps += at - last - 1;
      last = at;
      i = at + 1;
    }
    const score = n.length / (n.length + gaps);
    return score >= 0.72 ? score : 0;
  }

  function scoreTemplate(template, query) {
    const title = fold(template && template.title);
    const cat = fold(template && template.category);
    const q = fold(query);
    if (!q) return { score: 0, why: "" };
    if (!title) return { score: 0, why: "" };
    const tokens = q.split(" ").filter(Boolean);
    const acr = acronym(template.title);
    let score = 0;
    let why = "";

    if (title === q) {
      score = 100;
      why = "title";
    } else if (title.startsWith(q)) {
      score = 92;
      why = "starts";
    } else if (title.split(" ").some((w) => w.startsWith(q))) {
      score = 84;
      why = "word";
    } else if (title.includes(q)) {
      score = 76;
      why = "contains";
    } else if (acr && acr === q.replace(/ /g, "")) {
      score = 88;
      why = "acronym";
    }

    for (const key of Object.keys(ALIASES)) {
      const phrases = ALIASES[key];
      if (!aliasHit(q, key, phrases)) continue;
      if (!titleHitsAlias(title, cat, acr, key, phrases)) continue;
      const next = q === key ? 90 : 82;
      if (next > score) {
        score = next;
        why = key;
      }
    }

    if (!score) {
      const fz = fuzzyScore(q, title);
      if (fz) {
        score = Math.round(50 + fz * 20);
        why = "fuzzy";
      }
    }

    if (tokens.length > 1 && score) {
      const blob = title + " " + cat + " " + acr;
      const ok = tokens.every((tok) => {
        if (blob.includes(tok)) return true;
        const phrases = ALIASES[tok];
        return phrases ? phrases.some((p) => title.includes(p) || cat.includes(p)) : false;
      });
      if (!ok) return { score: 0, why: "" };
    }
    return { score, why };
  }

  function searchTemplates(list, query) {
    const items = Array.isArray(list) ? list : [];
    const q = fold(query);
    if (!q) return items.map((template) => ({ template, score: 0, why: "" }));
    const hits = [];
    for (const template of items) {
      const scored = scoreTemplate(template, q);
      if (scored.score > 0) hits.push({ template, score: scored.score, why: scored.why });
    }
    hits.sort((a, b) => b.score - a.score || String(a.template.title).localeCompare(String(b.template.title)));
    return hits;
  }

  function highlightHtml(title, query) {
    const raw = String(title || "");
    const q = fold(query);
    if (!q) return escapeHtml(raw);
    const lower = raw.toLowerCase();
    const idx = lower.indexOf(q);
    if (idx !== -1) {
      return escapeHtml(raw.slice(0, idx)) + "<mark>" + escapeHtml(raw.slice(idx, idx + q.length)) + "</mark>" + escapeHtml(raw.slice(idx + q.length));
    }
    let phrase = "";
    for (const key of Object.keys(ALIASES)) {
      if (!aliasHit(q, key, ALIASES[key])) continue;
      const found = ALIASES[key]
        .filter((p) => p.length > 2 && lower.includes(p))
        .sort((a, b) => b.length - a.length)[0];
      if (found && found.length > phrase.length) phrase = found;
    }
    if (phrase) {
      const at = lower.indexOf(phrase);
      return escapeHtml(raw.slice(0, at)) + "<mark>" + escapeHtml(raw.slice(at, at + phrase.length)) + "</mark>" + escapeHtml(raw.slice(at + phrase.length));
    }
    const tokens = q.split(" ").filter((t) => t.length >= 2);
    if (!tokens.length) return escapeHtml(raw);
    return raw.split(/(\s+)/).map((part) => {
      const f = fold(part);
      if (f && tokens.some((t) => f.startsWith(t))) return "<mark>" + escapeHtml(part) + "</mark>";
      return escapeHtml(part);
    }).join("");
  }

  function sgtYmd(date) {
    const t = new Date(date.getTime() + 8 * 60 * 60 * 1000);
    return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
  }

  function parseYmd(s) {
    const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
  }

  function addDays(ymd, n) {
    const utc = Date.UTC(ymd.y, ymd.m - 1, ymd.d) + n * 86400000;
    const t = new Date(utc);
    return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
  }

  function fmtYmd(ymd) {
    return ymd.d + " " + MONTHS[ymd.m - 1] + " " + ymd.y;
  }

  // Inclusive Singapore civil dates. 2 days from 12 Dec covers 12 and 13.
  function mcPhrase(days, from) {
    const n = Math.round(Number(days));
    if (!Number.isFinite(n) || n < 1 || n > 60) return "";
    let start = null;
    if (typeof from === "string") start = parseYmd(from);
    else if (from instanceof Date && !isNaN(from.getTime())) start = sgtYmd(from);
    else start = sgtYmd(new Date());
    if (!start || start.m < 1 || start.m > 12 || start.d < 1 || start.d > 31) return "";
    const end = addDays(start, n - 1);
    if (n === 1) return "1 day MC on " + fmtYmd(start);
    return n + " days MC from " + fmtYmd(start) + " to " + fmtYmd(end);
  }

  function durationChipValue(chipId, unit) {
    const chip = DURATION_CHIPS.find((c) => c.id === chipId);
    if (!chip) return null;
    const u = String(unit || "7");
    if (u === "52") return chip.id === "1w" ? "1" : null;
    if (u === "12") return null;
    return String(chip.days);
  }

  function insertSnippet(note, snippetText) {
    const text = String(snippetText || "").trim();
    if (!text) return String(note || "");
    const lines = String(note || "").split("\n");
    const wanted = text.toLowerCase();
    if (lines.some((l) => l.trim().toLowerCase() === wanted || l.toLowerCase().includes(wanted))) {
      return String(note || "").replace(/\n+$/, "");
    }
    const trimmed = String(note || "").replace(/\s+$/, "");
    return (trimmed ? trimmed + "\n" : "") + text;
  }

  function lineDiff(before, after) {
    const a = String(before == null ? "" : before).split("\n");
    const b = String(after == null ? "" : after).split("\n");
    const n = a.length;
    const m = b.length;
    // Templates are short. Cap the grid so a pasted novel can't lock the tab.
    if (n * m > 250000) {
      return {
        lines: [{ op: "del", text: String(before || "") }, { op: "add", text: String(after || "") }],
        changed: String(before || "") !== String(after || ""),
      };
    }
    const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    const out = [];
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) {
        out.push({ op: "same", text: b[j] });
        i += 1;
        j += 1;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        out.push({ op: "del", text: a[i] });
        i += 1;
      } else {
        out.push({ op: "add", text: b[j] });
        j += 1;
      }
    }
    while (i < n) out.push({ op: "del", text: a[i++] });
    while (j < m) out.push({ op: "add", text: b[j++] });
    const changed = out.some((l) => l.op !== "same");
    return { lines: out, changed };
  }

  function noteChangeSummary(baseline, current) {
    const diff = lineDiff(baseline, current);
    const added = diff.lines.filter((l) => l.op === "add" && l.text.trim()).length;
    const removed = diff.lines.filter((l) => l.op === "del" && l.text.trim()).length;
    return { added, removed, changed: added + removed > 0, lines: diff.lines };
  }

  function isExclusiveChoice(options) {
    const folded = (options || []).map((o) => fold(typeof o === "string" ? o : o && o.text));
    if (folded.length < 2 || folded.length > 5) return false;
    return PICK_GROUPS.some((g) => folded.every((p) => g.includes(p)));
  }

  function scanQuickPicks(text) {
    const picks = [];
    const src = String(text || "");
    const re = /(?:^|[\s(])((?:[A-Za-z][A-Za-z-]{0,14})(?:\s*\/\s*[A-Za-z][A-Za-z-]{0,14}){1,4})(?=$|[\s).,;])/g;
    let m;
    while ((m = re.exec(src)) !== null) {
      const raw = m[1];
      const parts = raw.split(/\s*\/\s*/).map((p) => p.trim()).filter(Boolean);
      if (parts.length < 2 || parts.length > 5) continue;
      if (!isExclusiveChoice(parts)) continue;
      const start = m.index + m[0].indexOf(raw);
      picks.push({ start, end: start + raw.length, raw, options: parts });
    }
    return picks;
  }

  function applyQuickPicks(text, selections) {
    let out = String(text || "");
    const groups = {};
    for (const sel of selections || []) {
      if (!sel || !sel.choice || !sel.raw) continue;
      const key = sel.raw;
      if (!groups[key]) groups[key] = [];
      groups[key].push(sel);
    }
    const keys = Object.keys(groups).sort((a, b) => b.length - a.length);
    for (const raw of keys) {
      let seen = 0;
      const pattern = raw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s*\/\s*/g, "\\s*/\\s*");
      out = out.replace(new RegExp(pattern, "g"), (match) => {
        const sel = groups[raw].find((s) => (s.nth == null ? 0 : s.nth) === seen);
        seen += 1;
        if (!sel) return match;
        const chosen = match.split(/\s*\/\s*/).find((p) => p.trim().toLowerCase() === String(sel.choice).trim().toLowerCase());
        return chosen ? chosen.trim() : match;
      });
    }
    return out;
  }

  function sectionKind(line) {
    const n = String(line || "")
      .trim()
      .toLowerCase()
      .replace(/[.;:]+$/g, "")
      .replace(/\s+/g, " ");
    if (/^(o\/e|oe|on examination|exam|examination)$/.test(n)) return "exam";
    if (/^(imp|impression|dx|diagnosis)$/.test(n)) return "imp";
    if (/^(plan|plans)$/.test(n)) return "plan";
    if (/^advice$/.test(n)) return "advice";
    if (/^(ix|investigation|investigations)$/.test(n)) return "ix";
    if (/^(hx|history|currently p\/w|p\/w)$/.test(n)) return "hx";
    return null;
  }

  function cleanLines(arr) {
    const out = [];
    for (const line of arr) {
      if (!String(line).trim() && (!out.length || !out[out.length - 1].trim())) continue;
      out.push(line);
    }
    while (out.length && !String(out[0]).trim()) out.shift();
    while (out.length && !String(out[out.length - 1]).trim()) out.pop();
    return out;
  }

  // History (before the exam) and the plan. Exam, impression, and advice
  // stay with the template already on screen. Fixed teleconsult lines
  // (identity, location, red-flag script) are left out.
  function relevantSections(body, title, fillApi) {
    if (!fillApi || typeof fillApi.parseTemplate !== "function") return "";
    const parsed = fillApi.parseTemplate(body);
    const rendered = fillApi.renderTemplate(parsed, fillApi.defaultState(parsed));
    const buckets = { hx: [], plan: [] };
    let section = "hx";
    for (const line of String(rendered || "").split("\n")) {
      const kind = sectionKind(line);
      if (kind) {
        section = kind;
        continue;
      }
      if (fillApi.isFixedLine && fillApi.isFixedLine(line)) continue;
      if (section === "hx" || section === "plan") buckets[section].push(line);
    }
    const hx = cleanLines(buckets.hx);
    const plan = cleanLines(buckets.plan);
    const parts = [];
    if (hx.length) parts.push(hx.join("\n"));
    if (plan.length) parts.push("Plan\n" + plan.join("\n"));
    if (!parts.length) return "";
    const head = String(title || "Added").trim() || "Added";
    return head + "\n" + parts.join("\n");
  }

  function appendComplaint(note, block) {
    const extra = String(block || "").trim();
    if (!extra) return { note: String(note || ""), added: false, reason: "nothing-relevant" };
    const base = String(note || "").replace(/\s+$/, "");
    const baseLines = new Set(base.split("\n").map((l) => l.trim().toLowerCase()).filter(Boolean));
    const rows = extra.split("\n");
    const title = rows[0] && !sectionKind(rows[0]) ? rows[0].trim() : "";
    const kept = [];
    for (let i = title ? 1 : 0; i < rows.length; i++) {
      const line = rows[i];
      if (!line.trim()) {
        if (kept.length && kept[kept.length - 1].trim()) kept.push("");
        continue;
      }
      if (baseLines.has(line.trim().toLowerCase())) continue;
      kept.push(line);
    }
    while (kept.length && !kept[kept.length - 1].trim()) kept.pop();
    const meaningful = kept.filter((l) => l.trim() && l.trim().toLowerCase() !== "plan");
    if (!meaningful.length) return { note: base, added: false, reason: "already-in-note" };
    const head = title && !baseLines.has(title.toLowerCase()) ? title + "\n" : "";
    const chunk = head + kept.join("\n");
    return { note: (base ? base + "\n\n" : "") + chunk, added: true, title };
  }

  function undoDictationChange(state, change) {
    const next = JSON.parse(JSON.stringify(state || {}));
    if (!change) return next;
    if (!next.included) next.included = {};
    if (!next.values) next.values = {};
    if (!next.details) next.details = {};
    if (change.type === "tick") next.included[change.lineId] = change.from;
    else if (change.type === "value" && change.fieldId) next.values[change.fieldId] = change.from;
    else if (change.type === "details") next.details[change.lineId] = change.from;
    else if (change.type === "option" && next.options && next.options[change.lineId]) {
      next.options[change.lineId][change.fieldId] = change.from;
    }
    return next;
  }

  return {
    ALIASES,
    DURATION_CHIPS,
    SNIPPETS,
    searchTemplates,
    highlightHtml,
    scoreTemplate,
    acronym,
    mcPhrase,
    durationChipValue,
    insertSnippet,
    lineDiff,
    noteChangeSummary,
    isExclusiveChoice,
    scanQuickPicks,
    applyQuickPicks,
    relevantSections,
    appendComplaint,
    undoDictationChange,
    sectionKind,
  };
});
