// On-device helpers for Phase 2 of the clinic template tools:
// custom snippets, referral / memo text, template-health audit,
// and the teleconsult tally message. No network, no patient identifiers.
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ConsultTools = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  const SNIPPET_KEY = "willow_templates_custom_snippets_v1";
  const MAX_SNIPPETS = 24;
  const MAX_LABEL = 32;
  const MAX_TEXT = 500;

  const TALLY_SOURCE = "willow-templates";
  const TALLY_REPLY = "willow-clinic";

  const LETTER_TYPES = [
    { id: "specialist", label: "Specialist Referral" },
    { id: "ae", label: "A&E Referral" },
    { id: "polyclinic", label: "Polyclinic Referral" },
    { id: "memo", label: "Medical Memo" },
  ];

  const DESTINATIONS = ["SGH", "CGH", "KKH", "TTSH", "NUH", "SKH", "Polyclinic"];
  const URGENCIES = ["Routine", "Urgent", "A&E Today"];

  function newToken() {
    return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  }

  function clean(value, max) {
    return String(value == null ? "" : value)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
      .trim()
      .slice(0, max);
  }

  function readSnippets(raw) {
    let data;
    try {
      data = JSON.parse(raw || "[]");
    } catch (err) {
      return [];
    }
    if (!Array.isArray(data)) return [];
    const out = [];
    const seen = {};
    for (const item of data) {
      if (!item || typeof item !== "object") continue;
      const label = clean(item.label, MAX_LABEL);
      const text = clean(item.text, MAX_TEXT);
      const id = String(item.id || "");
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) continue;
      if (!label || !text || seen[id]) continue;
      seen[id] = true;
      out.push({ id: id, label: label, text: text });
      if (out.length >= MAX_SNIPPETS) break;
    }
    return out;
  }

  function writeSnippets(list) {
    return JSON.stringify(readSnippets(JSON.stringify(list || [])));
  }

  function addSnippet(list, input, id) {
    const current = readSnippets(JSON.stringify(list || []));
    const label = clean(input && input.label, MAX_LABEL);
    const text = clean(input && input.text, MAX_TEXT);
    if (!label || !text) return { ok: false, error: "Label and text are both needed.", snippets: current };
    if (current.length >= MAX_SNIPPETS) return { ok: false, error: "Snippet list is full (24).", snippets: current };
    const next = current.concat([{ id: id || newToken(), label: label, text: text }]);
    return { ok: true, snippets: next };
  }

  function updateSnippet(list, id, input) {
    const current = readSnippets(JSON.stringify(list || []));
    const label = clean(input && input.label, MAX_LABEL);
    const text = clean(input && input.text, MAX_TEXT);
    if (!label || !text) return { ok: false, error: "Label and text are both needed.", snippets: current };
    const idx = current.findIndex((s) => s.id === id);
    if (idx < 0) return { ok: false, error: "That snippet is gone.", snippets: current };
    const next = current.slice();
    next[idx] = { id: id, label: label, text: text };
    return { ok: true, snippets: next };
  }

  function deleteSnippet(list, id) {
    const current = readSnippets(JSON.stringify(list || []));
    return current.filter((s) => s.id !== id);
  }

  function formatSgtDate(date) {
    const d = date instanceof Date && !isNaN(date.getTime()) ? date : new Date();
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Singapore",
      day: "numeric",
      month: "short",
      year: "numeric",
    }).formatToParts(d);
    const get = (type) => {
      const part = parts.find((p) => p.type === type);
      return part ? part.value : "";
    };
    return get("day") + " " + get("month") + " " + get("year");
  }

  function buildLetter(opts) {
    const src = opts || {};
    const known = LETTER_TYPES.find((t) => t.id === src.type);
    const type = known || LETTER_TYPES[0];
    const date = clean(src.date, 40) || formatSgtDate(src.now instanceof Date ? src.now : new Date());
    const dest = clean(src.destination, 80);
    const specialty = clean(src.specialty, 80);
    let urgency = URGENCIES.indexOf(src.urgency) >= 0 ? src.urgency : "";
    if (!urgency) urgency = type.id === "ae" ? "A&E Today" : "Routine";
    const summary = clean(src.summary, 4000);
    const lines = [date, ""];
    if (type.id === "memo") {
      lines.push("Medical Memo", "");
      lines.push("This memo records today's consult.", "");
      lines.push("Clinical summary:");
      lines.push(summary || "—");
      lines.push("");
      lines.push("Issued for administrative purposes.");
    } else {
      lines.push(type.label);
      const to = [dest, specialty].filter(Boolean).join(" — ");
      lines.push("To: " + (to || "—"));
      lines.push("Urgency: " + urgency, "");
      lines.push("Dear Colleague,", "");
      if (type.id === "ae") lines.push("Please see this patient in the emergency department.");
      else if (type.id === "polyclinic") lines.push("I would be grateful if the polyclinic could follow up with this patient.");
      else lines.push("I would be grateful if you could see this patient.");
      lines.push("", "Clinical summary:");
      lines.push(summary || "—");
      lines.push("", "Thank you.");
    }
    return { text: lines.join("\n"), type: type.id, date: date, urgency: urgency };
  }

  function jobCopyVisible(mode, parentPath) {
    if (mode !== "tele") return false;
    return /\/clinic(\/|$)/.test(String(parentPath || ""));
  }

  function tallyRequest(company, token, meds) {
    if (company !== "wc" && company !== "fhg") return null;
    const id = clean(token, 80) || newToken();
    const msg = { source: TALLY_SOURCE, type: "shift-tally", company: company, token: id };
    if (company === "wc") msg.meds = meds !== false;
    return msg;
  }

  function tallyUndo(token) {
    const id = clean(token, 80);
    if (!id) return null;
    return { source: TALLY_SOURCE, type: "shift-tally", undo: true, token: id };
  }

  function isTallyRequest(data) {
    if (!data || data.source !== TALLY_SOURCE || data.type !== "shift-tally") return false;
    if (data.undo) return typeof data.token === "string" && data.token.length > 0 && data.token.length <= 80;
    return (data.company === "wc" || data.company === "fhg") && typeof data.token === "string" && data.token.length > 0 && data.token.length <= 80;
  }

  function cloneState(state) {
    const src = state || {};
    return {
      wcMeds: Math.max(0, Math.round(Number(src.wcMeds) || 0)),
      wcNomeds: Math.max(0, Math.round(Number(src.wcNomeds) || 0)),
      fhgPatients: Math.max(0, Math.round(Number(src.fhgPatients) || 0)),
      tokens: Array.isArray(src.tokens) ? src.tokens.map((t) => ({ token: t.token, company: t.company, meds: t.meds })) : [],
    };
  }

  function replyFor(state, company, token, undone) {
    const wc = state.wcMeds + state.wcNomeds;
    return {
      ok: true,
      company: company,
      count: company === "wc" ? wc : state.fhgPatients,
      meds: state.wcMeds,
      nomeds: state.wcNomeds,
      fhg: state.fhgPatients,
      token: token,
      undone: !!undone,
    };
  }

  function applyShiftTally(state, message) {
    const next = cloneState(state);
    if (!isTallyRequest(message)) return { ok: false, reason: "bad-message", state: next };
    if (message.undo) {
      const idx = next.tokens.findIndex((t) => t.token === message.token);
      if (idx < 0) return { ok: false, reason: "unknown-token", state: next };
      const item = next.tokens.splice(idx, 1)[0];
      if (item.company === "wc") { if (item.meds === false) next.wcNomeds = Math.max(0, next.wcNomeds - 1); else next.wcMeds = Math.max(0, next.wcMeds - 1); }
      else next.fhgPatients = Math.max(0, next.fhgPatients - 1);
      return { ok: true, state: next, reply: replyFor(next, item.company, item.token, true) };
    }
    if (message.company === "wc") {
      if (message.meds === false) next.wcNomeds += 1; else next.wcMeds += 1;
      next.tokens.push({ token: message.token, company: "wc", meds: message.meds !== false });
      return { ok: true, state: next, reply: replyFor(next, "wc", message.token, false) };
    }
    next.fhgPatients += 1;
    next.tokens.push({ token: message.token, company: "fhg" });
    return { ok: true, state: next, reply: replyFor(next, "fhg", message.token, false) };
  }

  function shiftTallyText(input) {
    const src = input || {};
    const date = clean(src.dateLabel, 40) || formatSgtDate(src.date instanceof Date ? src.date : new Date());
    const meds = Math.max(0, Math.round(Number(src.wcMeds) || 0));
    const nomeds = Math.max(0, Math.round(Number(src.wcNomeds) || 0));
    const fhg = Math.max(0, Math.round(Number(src.fhgPatients) || 0));
    return [
      date,
      "Whitecoat " + (meds + nomeds) + " (meds " + meds + ", no meds " + nomeds + ")",
      "Fullerton " + fhg,
    ].join("\n");
  }

  function isExampleBracket(inner) {
    return /^\s*e\.?\s*g\.?\b/i.test(inner) || /^\s*eg\b/i.test(inner);
  }

  function textPieces(line) {
    if (!line) return [];
    if (line.type === "choice") {
      return (line.options || []).map((opt) => (typeof opt === "string" ? opt : (opt && (opt.text || opt.label)) || ""));
    }
    if (line.type === "heading" || line.type === "blank") return [];
    const segs = line.segments || [];
    return segs.filter((seg) => seg && seg.type === "text").map((seg) => seg.text || "");
  }

  function pushFinding(out, template, kind, detail, line) {
    if (out.length >= 300) return;
    out.push({
      templateId: template.id,
      title: template.title || "Untitled",
      kind: kind,
      detail: detail,
      line: line || "",
    });
  }

  function exclusive(speedApi, parts) {
    if (!speedApi || typeof speedApi.isExclusiveChoice !== "function") return false;
    return speedApi.isExclusiveChoice(parts);
  }

  function scanSlashes(blob, speedApi) {
    const found = [];
    const re = /[A-Za-z][A-Za-z-]{1,20}(?:\s*\/\s*[A-Za-z][A-Za-z-]{1,20}){2,}/g;
    let match;
    while ((match = re.exec(blob)) !== null) {
      const raw = match[0];
      const parts = raw.split(/\s*\/\s*/);
      if (exclusive(speedApi, parts)) continue;
      found.push(raw);
    }
    return found;
  }

  function isLongSymptomLine(raw) {
    const line = String(raw || "").trim();
    if (line.length < 28) return false;
    if (/\d+\s*mg|\b(?:OD|OM|ON|BD|TDS|QDS|PRN)\b/i.test(line)) return false;
    const parts = line.split(/,|\band\b/i).map((s) => s.trim()).filter(Boolean);
    if (parts.length < 3) return false;
    if (!parts.every((p) => p.length <= 48)) return false;
    return /\b(a\/w|c\/o|with|fever|cough|pain|vomit|diarrh|rash|sore|runny|breath|giddy|nausea|itch|headache)\b/i.test(line);
  }

  function auditTemplates(templates, fillApi, speedApi) {
    const list = Array.isArray(templates) ? templates : [];
    const findings = [];
    const groups = new Map();
    list.forEach((template) => {
      const key = String(template && template.title || "").trim().toLowerCase();
      if (!key) return;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(template);
    });
    groups.forEach((group) => {
      if (group.length < 2) return;
      group.forEach((template) => {
        pushFinding(findings, template, "duplicate-title", group.length + " templates share this title", "");
      });
    });
    if (!fillApi || typeof fillApi.parseTemplate !== "function") {
      return { findings: findings, truncated: findings.length >= 300 };
    }
    list.forEach((template) => {
      if (findings.length >= 300) return;
      let parsed;
      try {
        parsed = fillApi.parseTemplate(template.body || "");
      } catch (err) {
        pushFinding(findings, template, "parse-error", "This template could not be parsed.", "");
        return;
      }
      (parsed.lines || []).forEach((line) => {
        if (findings.length >= 300) return;
        const pieces = textPieces(line);
        const blob = pieces.join("\n");
        if (/_{3,}/.test(blob)) {
          pushFinding(findings, template, "unparsed-blank", "A blank (___) was not turned into a field.", line.raw || blob);
        }
        const brackets = blob.match(/\[[^\]]+\]/g) || [];
        brackets.forEach((token) => {
          const inner = token.slice(1, -1);
          if (isExampleBracket(inner)) return;
          pushFinding(findings, template, "unparsed-bracket", "A bracket (" + token + ") was not turned into a field.", line.raw || blob);
        });
        if (line.type !== "choice" && line.type !== "heading") {
          scanSlashes(line.raw || blob, speedApi).forEach((group) => {
            pushFinding(findings, template, "ambiguous-slash", "Slash choices were left as text: " + group, line.raw || "");
          });
        }
        if (line.type === "item" && isLongSymptomLine(line.raw || line.body || "")) {
          pushFinding(findings, template, "long-symptom-line", "Several symptoms sit on one line, so one tick covers all of them.", line.raw || "");
        }
      });
    });
    return { findings: findings, truncated: findings.length >= 300 };
  }

  function isApiRequest(urlString) {
    let url;
    try {
      url = new URL(urlString);
    } catch (err) {
      return false;
    }
    const host = url.hostname;
    return host.endsWith("supabase.co") || host.endsWith("workers.dev") || host.endsWith("googleapis.com") || host.endsWith("gstatic.com") || host === "cdn.jsdelivr.net";
  }

  function isShellRequest(urlString) {
    let url;
    try {
      url = new URL(urlString, "https://weiliang93-stack.github.io");
    } catch (err) {
      return false;
    }
    return /\/(clinic|templates-app|shared|teleconsult-tracker)\//.test(url.pathname);
  }

  return {
    SNIPPET_KEY: SNIPPET_KEY,
    MAX_SNIPPETS: MAX_SNIPPETS,
    LETTER_TYPES: LETTER_TYPES,
    DESTINATIONS: DESTINATIONS,
    URGENCIES: URGENCIES,
    TALLY_SOURCE: TALLY_SOURCE,
    TALLY_REPLY: TALLY_REPLY,
    newToken: newToken,
    readSnippets: readSnippets,
    writeSnippets: writeSnippets,
    addSnippet: addSnippet,
    updateSnippet: updateSnippet,
    deleteSnippet: deleteSnippet,
    formatSgtDate: formatSgtDate,
    buildLetter: buildLetter,
    jobCopyVisible: jobCopyVisible,
    tallyRequest: tallyRequest,
    tallyUndo: tallyUndo,
    isTallyRequest: isTallyRequest,
    applyShiftTally: applyShiftTally,
    shiftTallyText: shiftTallyText,
    auditTemplates: auditTemplates,
    isApiRequest: isApiRequest,
    isShellRequest: isShellRequest,
  };
});
