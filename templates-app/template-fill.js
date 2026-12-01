// Pure parser/renderer for consult-note templates.
// Turns template text into fields (text inputs, include/omit line
// checkboxes, and slash-separated option lists) and renders a plain-text
// note back out. The original template text is the source of truth —
// this module never writes to Google Docs or app_state.
//
// Render rules (also summarised in templates-app/README.md):
//   1. An untouched template (default state) renders back to the
//      original body, with newlines normalised to \n.
//   2. Unfilled text fields keep their original blank (underscores,
//      "X/7", or [placeholder]) so the pasted note still shows where
//      a value is needed.
//   3. Filled text fields replace just the blank, leaving the rest of
//      the line intact ("x ___/7" + "3" -> "x 3/7"; "X/7" + "3" -> "3/7").
//   4. Symptom polarity: unticking a positive symptom line writes the
//      negative ("a/w sore throat" -> "no sore throat"); unticking a
//      simple negative writes the positive ("no fever" -> "fever") and
//      may take a details box. Allergy / PMHx lines are special: untick
//      opens a free-text box and writes "Drug allergies: …" / "PMHx: …"
//      using the template's own label when it has one. Lines that cannot
//      be safely rewritten are omitted, as before.
//   5. Quantity numbers inside a line ("total times 4", "x 3 days",
//      "Tmax 38", "T 36.5", "RR 16", "BP 130/80", "MC for 10 days") become
//      number fields. The box is shown whether the line is ticked or
//      not; typing in an unticked line ticks it (see setFieldValue).
//      An unedited box renders the original number, so an untouched
//      template still copies back unchanged. Unticking a positive line
//      that carries a quantity drops the quantity ("a/w fever Tmax 38"
//      -> "no fever") instead of writing "no fever Tmax 38".
//   6. Unticked options in a slash-list are dropped; remaining options
//      are joined with "/". If none remain, the whole line is dropped.
//      Neighbouring blank lines collapse to at most one when a line is
//      omitted.
//
// What is parsed, and what is left alone:
//   - Runs of 3+ underscores become text fields.
//   - Duration placeholders (x ___/7, X/7, X /7, x 2/52) become text
//     fields, prefilled when a number is already there.
//   - [placeholders] become text fields, except [eg, ...] / [e.g. ...].
//   - A short "Label:" or "Label:____" line (not a section heading)
//     becomes a labelled text field.
//   - A line that is only BP / HR / both becomes vital text fields.
//   - A whole line (minus a leading dash) that is a slash-separated
//     list of short phrases, and is not a "no/nil/not ..." denial,
//     becomes a multi-select option group. "no nausea/vomiting" stays
//     one include/omit line — the slash means "and".
//   - Other non-heading lines become checkboxes, default on. Positive
//     and negative symptom lines flip polarity when unticked; allergy
//     and PMHx lines take a details box; everything else is omitted.
//   - Quantities (see rule 5) become number fields on include/omit and
//     positive lines (not on denials, allergy or PMHx lines, or choice
//     lists). Ranges (2-3 days), ordinals (1st), thresholds (> 37.5,
//     more than 2) and counselling numbers (up to 4 times daily) are
//     left as text.
//   - Section headings (O/E, Imp, Plan, ...) stay static.
//   - Angle brackets (CRT<2s, <5mm) are never fields.
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.TemplateFill = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  const HEADING_NAMES = new Set([
    "o/e", "oe", "on examination",
    "imp", "impression",
    "plan", "plans",
    "hx", "history",
    "advice",
    "ix", "investigation", "investigations",
    "dx", "diagnosis",
    "currently p/w", "p/w",
    "pmhx",
    "da",
    "exam", "examination",
  ]);

  // Cyrillic / fullwidth lookalikes that show up in a few headings
  // after a Docs paste (e.g. "о/e" with a Cyrillic o).
  const LOOKALIKES = /[\u043E\u0430\u0441\u0435\u0456\uFF4F]/g;
  const LOOKALIKE_MAP = {
    "\u043E": "o",
    "\u0430": "a",
    "\u0441": "c",
    "\u0435": "e",
    "\u0456": "i",
    "\uFF4F": "o",
  };

  function foldLookalikes(s) {
    return String(s).replace(LOOKALIKES, (ch) => LOOKALIKE_MAP[ch] || ch);
  }

  function normalizeHeading(s) {
    return foldLookalikes(s)
      .trim()
      .toLowerCase()
      .replace(/[.;:]+$/g, "")
      .replace(/\s+/g, " ");
  }

  function isHeadingLine(raw) {
    const n = normalizeHeading(raw);
    return n.length > 0 && HEADING_NAMES.has(n);
  }

  function isExampleBracket(inner) {
    return /^\s*e\.?\s*g\.?\b/i.test(inner) || /^\s*eg,/i.test(inner);
  }

  // Duration: "x ___/7", "X/7", "X /7", "x 2/52", "x___/12".
  const DURATION_RE = /\b[xX](\s*)(_{3,}|\d+)?(\s*)\/(\s*)(7|12|52)\b/g;

  function isDenialStart(text) {
    return /^(no|nil|not|n\/a|neg(?:ative)?)\b/i.test(text.trim());
  }

  // Slashes that are abbreviations or durations, not option separators.
  const PROTECTED_SLASH_RE = new RegExp(
    [
      "\\b[cC]/[oO]\\b",
      "\\b[oO]/[eE]\\b",
      "\\b[aA]/[wW]\\b",
      "\\b[nN]/[aA]\\b",
      "\\b[wW]/[oO]\\b",
      "\\b[sS]/[pP]\\b",
      "\\band/or\\b",
      "\\b[xX]\\s*(?:_{3,}|\\d+)?\\s*/\\s*(?:7|12|52)\\b",
      // BP 110/72, 15mg/5ml, 10mg/kg: a slash between numbers or a
      // dose per unit is not an option separator.
      "\\d\\s*/\\s*\\d",
      "\\d\\s*[a-zA-Z]{1,4}\\s*/\\s*(?:\\d|kg\\b|ml\\b|dl\\b|l\\b|day\\b|dose\\b|hr\\b|h\\b|min\\b)",
    ].join("|"),
    "g",
  );

  function maskProtectedSlashes(text) {
    return text.replace(PROTECTED_SLASH_RE, (m) => m.replace(/\//g, "\0"));
  }

  function splitSlashParts(text) {
    return text.split("/").map((p) => p.trim()).filter(Boolean);
  }

  // A whole line (already stripped of a leading dash) is a choice list
  // when it is only short slash-separated phrases and is not a denial.
  // "no nausea/vomiting", "c/o cough x ___/7", and mid-sentence lists
  // like "topical fusidic/clindamycin/erythromycin applied twice daily"
  // are not choice lists.
  function isChoiceList(text) {
    const t = text.trim();
    if (!t || isDenialStart(t)) return false;
    if (t.indexOf("/") === -1) return false;
    if (/\[/.test(t) || /\]/.test(t)) return false;
    // "Age/Sex: ___", "NKDA / Allergies: ___" are labelled blanks, not lists.
    if (/.+:\s*(_{3,})?\s*$/.test(t)) return false;
    const masked = maskProtectedSlashes(t);
    if (masked.indexOf("/") === -1) return false;
    const maskedParts = masked.split("/").map((p) => p.trim()).filter(Boolean);
    if (maskedParts.length < 2) return false;
    const restored = maskedParts.map((p) => p.replace(/\0/g, "/"));
    const wordCounts = [];
    for (const p of restored) {
      const words = p.split(/\s+/).filter(Boolean);
      wordCounts.push(words.length);
      if (words.length === 0 || words.length > 6 || p.length > 70) return false;
      if (p.length <= 1) return false;
      if (/^\d+$/.test(p)) return false;
      if (/\.\s/.test(p) || /\.$/.test(p)) return false;
      if (/\s-\s/.test(p) || /\s–\s/.test(p)) return false;
    }
    const minW = Math.min.apply(null, wordCounts);
    const maxW = Math.max.apply(null, wordCounts);
    if (minW > 0 && maxW / minW > 3) return false;
    return true;
  }


  // --- Quantity numbers -------------------------------------------
  // A whitelist of "the doctor types the real value here" patterns. Each
  // finder returns the number's own span plus a wider phrase span (used
  // to drop the quantity when a positive line is flipped to a negative).
  const NUM = "\\d+(?:\\.\\d+)?";
  const NOT_RANGE = "(?![\\d]|\\.\\d|\\s*[-\\u2013/]\\s*\\d)";
  const PRE = "(^|[^\\w.\\-\\u2013/<>=])";
  const UNIT_DUR = "(?:days?|weeks?|wks?|months?|mths?|years?|yrs?|hours?|hrs?)";
  const THRESHOLD_BEFORE_RE = /(less than|more than|at least|up to|over|under|within|around|about|approx\.?|>=?|<=?)\s*$/i;

  const NUMBER_FINDERS = [
    // total times 4
    { re: new RegExp("(\\btimes?\\s+)(" + NUM + ")" + NOT_RANGE, "gi"), cap: "times" },
    // 4 times / 2 episodes / 1 episode last night (not "3 times a day")
    {
      re: new RegExp(
        PRE + "()(" + NUM + ")(?=\\s*(?:times?|episodes?|stools?|bouts?|motions?|vomits?)\\b" +
          "(?!\\s+(?:a|per|each|every|daily|weekly|monthly|in|within|over|before|after)\\b))",
        "gi",
      ),
      cap: "times",
    },
    // x 3, X3, X 20, x 5 days (never x 1/7: that is a duration field)
    { re: new RegExp("(^|[^A-Za-z0-9])([xX]\\s*)(" + NUM + ")" + NOT_RANGE, "g"), cap: "x", xUnit: true },
    // for 14 days / last 2 weeks / past 3 days
    {
      re: new RegExp("(\\b(?:for|last|past)\\s+)(" + NUM + ")(?=\\s*" + UNIT_DUR + "\\b)" + NOT_RANGE, "gi"),
      cap: "days",
      unitAfter: true,
    },
    // 2 days ago, 2months ago
    {
      re: new RegExp(PRE + "()(" + NUM + ")(?=\\s*" + UNIT_DUR + "\\s+ago\\b)", "gi"),
      cap: "ago",
      unitAfter: true,
    },
    // MC 3 days / MC for 10 days
    { re: new RegExp("(\\bMC\\s+(?:for\\s+)?)(" + NUM + ")(?=\\s*days?\\b)", "gi"), cap: "MC days" },
    // Tmax 38, T 36.5, Temp 37.2, Temperature 37.5, T36
    { re: new RegExp("(\\b(?:Tmax|Temp(?:erature)?|T)\\s*[:=]?\\s*)((?:3\\d|4[0-4])(?:\\.\\d)?)(?!\\d|\\s*[-\\u2013/]\\s*\\d)", "g"), capFromLabel: true },
    // RR 16, HR 80, SpO2 96, BMI 35, Weight 84, Height 155
    { re: new RegExp("(\\b(?:RR|HR|PR|SpO2|BMI|CBG|HGT|DXT|Weight|Height)\\s*[:=]?\\s*)(" + NUM + ")" + NOT_RANGE, "gi"), capFromLabel: true },
    // BP 130/80
    { re: /(\bBP\s*[:=]?\s*)(\d{2,3}\s*\/\s*\d{2,3})(?!\d)/gi, capFromLabel: true },
  ];

  // Returns [{ start, end, phraseStart, cap }] in order, no overlaps, at
  // most MAX_NUMBERS_PER_LINE.
  const MAX_NUMBERS_PER_LINE = 3;
  function findNumberTokens(text) {
    const t = String(text || "");
    // Threshold and counselling wording ("less than 2 episodes in past 6
    // months", "up to 4 times daily") quotes a rule, not the patient.
    if (/\b(less than|more than|at least|up to)\b/i.test(t)) return [];
    const byStart = new Map();
    for (const f of NUMBER_FINDERS) {
      f.re.lastIndex = 0;
      let m;
      while ((m = f.re.exec(t)) !== null) {
        if (m.index === f.re.lastIndex) f.re.lastIndex += 1;
        // Finders with a leading PRE group capture three groups
        // (PRE, optional "x " lead, number); the others capture two
        // (lead text, number).
        const hasPreGroup = m.length >= 4;
        const numStr = hasPreGroup ? m[3] : m[2];
        const lead = hasPreGroup ? m[1].length + m[2].length : m[1].length;
        const start = m.index + lead;
        const end = start + numStr.length;
        if (THRESHOLD_BEFORE_RE.test(t.slice(Math.max(0, start - 14), start))) continue;
        if (byStart.has(start)) continue;
        let phraseStart = hasPreGroup ? m.index + m[1].length : m.index;
        let cap = f.cap || "";
        if (f.capFromLabel) cap = m[1].replace(/[\s:=]+$/, "");
        if (f.xUnit) {
          const nx = t.slice(end).match(/^\s+([A-Za-z]+)\b/);
          cap = nx && /^(days?|weeks?|wks?|months?|mths?|years?|yrs?|hours?|hrs?|times?|episodes?|tabs?|doses?)$/i.test(nx[1]) ? "x " + nx[1].toLowerCase() : "x";
        }
        if (f.unitAfter) {
          const nx = t.slice(end).match(/^\s*([A-Za-z]+)\b/);
          if (nx) cap = nx[1].toLowerCase();
        }
        byStart.set(start, { start, end, phraseStart, cap: cap || "no.", raw: numStr });
      }
    }
    const all = Array.from(byStart.values()).sort((a, b) => a.start - b.start);
    const kept = [];
    let lastEnd = -1;
    for (const tok of all) {
      if (tok.start < lastEnd) continue;
      kept.push(tok);
      lastEnd = tok.end;
      if (kept.length >= MAX_NUMBERS_PER_LINE) break;
    }
    return kept;
  }

  // --- Symptom / history polarity ---------------------------------
  // Conservative on purpose: only rewrite a line when the flipped
  // wording is clinically unambiguous. Everything else falls back to
  // omit, and the UI marks that clearly.

  const DURATION_TAIL_RE = /\s*[xX]\s*(?:_{3,}|\d+)?\s*\/\s*(7|12|52)\s*$/;

  const SYMPTOM_RE = new RegExp(
    "\\b(" +
      "pains?|painful|fever|febrile|cough(?:ing)?|rash(?:es)?|itch(?:y|ing)?|pruritus|" +
      "nausea|vomiting|vomit(?:s|ing)?|diarrh(?:o|e)ea|constipation|discharge|" +
      "bleed(?:ing)?|hematuria|haematuria|haemoptysis|hemoptysis|hematemesis|" +
      "dysuria|frequency|urgency|nocturia|dyspareunia|" +
      "swelling|swollen|sore|throat|headache|giddiness|dizz(?:y|iness)|" +
      "sob|dyspn(?:o|e)ea|shortness|chills?|rigors?|malaise|myalgia|" +
      "rhinorrho?ea|runny|blocked|congestion|wheeze|hoarse|" +
      "photophobia|redness|lesions?|ulcers?|blisters?|vesicles?|" +
      "pus|erythema|erythematous|tender(?:ness)?|colicky|discomfort|" +
      "burning|stiffness|snapping|catching|loos(?:e)? stools?|" +
      "heartburn|brash|melena|melaena|hematochezia|haematochezia|" +
      "haemorrhoid|hemorrhoid|dysphagia|odynophagia|jaundice|" +
      "bloatedness|bloating|post[- ]prandial" +
    ")\\b",
    "i",
  );

  const POSITIVE_PREFIX_RE = /^(a\/w|c\/o|w\/|with|associated with|complains of|complaining of|presenting with|p\/w)\s+/i;

  function wordCount(s) {
    return String(s).trim().split(/\s+/).filter(Boolean).length;
  }

  function stripDurationTail(s) {
    return String(s).replace(DURATION_TAIL_RE, "").trim();
  }

  function lowerFirstWord(s) {
    const m = String(s).match(/^([A-Za-z]+)([\s\S]*)$/);
    if (!m) return s;
    const w = m[1];
    if (w.length > 1 && w === w.toUpperCase()) return s;
    if (/^[A-Z]/.test(w)) return w.toLowerCase() + m[2];
    return s;
  }

  function extractColonLabel(text) {
    const m = String(text).match(/^(.+?)\s*:/);
    return m ? m[1].trim() : null;
  }

  function formatLabelValue(label, details) {
    const lab = String(label || "").replace(/\s*:\s*$/, "");
    const d = String(details || "").trim();
    return d ? lab + ": " + d : lab + ":";
  }

  function applyDetails(stem, details) {
    const d = String(details || "").trim();
    if (!d) return stem;
    const lowStem = stem.toLowerCase();
    const lowD = d.toLowerCase();
    if (lowD === lowStem || lowD.startsWith(lowStem + " ") || lowD.startsWith(lowStem + ",")) {
      return d;
    }
    return stem + " " + d;
  }

  function classifyAllergyOrPmhx(body) {
    const t = body.trim();
    const n = t.toLowerCase().replace(/\s+/g, " ");

    if (
      /^nkda\b/.test(n) ||
      /^nka\b/.test(n) ||
      /^(no|nil|denies|denied)\s+(known\s+)?(drug\s+)?allergies\b/.test(n) ||
      /^no known drug allergies\b/.test(n) ||
      /^nil known drug allergies\b/.test(n) ||
      /^(drug\s+)?allergies\s*:/.test(n) ||
      /^da\s*:/.test(n) ||
      /^nkda\s*\/\s*allergies\s*:/.test(n)
    ) {
      const label = extractColonLabel(t) || (/allergies/i.test(t) && !/^nkda\b/i.test(t) && !/^nka\b/i.test(t)
        ? (extractColonLabel(t) || (/drug/i.test(t) ? "Drug allergies" : "Allergies"))
        : "Drug allergies");
      // "NKDA / Allergies: ___" keeps "NKDA / Allergies"; plain NKDA uses Drug allergies.
      const named = extractColonLabel(t);
      return { kind: "allergy", label: named || "Drug allergies", flipped: named || "Drug allergies" };
    }

    if (
      /^(no|nil|denies|denied)\s+(known\s+)?(pmhx|pmh|past medical history|chronic medical problems?|medical problems?|medical history)\b/.test(n) ||
      /^(pmhx|pmh|past medical history)\s*:/.test(n)
    ) {
      const named = extractColonLabel(t);
      let label = named;
      if (!label) {
        if (/\bpast medical history\b/i.test(t)) label = "Past medical history";
        else if (/\bchronic medical problems?\b/i.test(t)) label = "Chronic medical problems";
        else label = "PMHx";
      }
      return { kind: "pmhx", label, flipped: label };
    }
    return null;
  }

  function isHistoryContext(body) {
    const n = body.trim().toLowerCase().replace(/\s+/g, " ");
    if (classifyAllergyOrPmhx(body)) return false;
    return (
      /\b(family history|contact history|travel history|medical history|past medical|\bhx of\b|history of)\b/.test(n) ||
      /^(no|nil)\s+(previous|recent|new)\b/.test(n) ||
      /\b(medications?|meds\b|nsaids|tcms?|antibiotics?|nitrates|scopes?|vaccinations?|sexually active|body products|raw food|seafood intake|expired food)\b/.test(n) ||
      /^not on\b/.test(n) ||
      /^has not\b/.test(n) ||
      /^not to\b/.test(n) ||
      /\bno family history\b/.test(n) ||
      /\bno travel history\b/.test(n) ||
      /\bno contact history\b/.test(n)
    );
  }

  function hasNestedNegation(rest) {
    return /(?:^|\.|;|,)\s*(no|nil|not|denies|denied)\s+/i.test(" " + rest) ||
      /\s(no|nil|not|denies|denied)\s+/i.test(" " + rest + " ");
  }

  // "no fever or chills" is fine; "no fever, no chills" is not.
  function remainderHasExtraNegation(rest) {
    return /(?:^|[.,;:]\s*|\s)(no|nil|denies|denied|not)\s+/i.test(rest);
  }

  function tryFlipNegative(body) {
    const t = body.trim();
    if (isHistoryContext(t)) return null;

    const ve = t.match(/^-ve\s+(for\s+)?(.*)$/i) || t.match(/^negative\s+for\s+(.*)$/i);
    if (ve) {
      const rest = (ve[2] != null ? ve[2] : ve[1] || "").trim();
      if (!rest || remainderHasExtraNegation(rest)) return null;
      if (ve[0].toLowerCase().indexOf("negative") === 0) return "positive for " + rest;
      return (ve[1] ? "+ve for " : "+ve ") + rest;
    }

    const m = t.match(/^(no|nil|denies|denied)\s+(.*)$/i);
    if (!m) return null;
    const rest = m[2].trim();
    if (!rest) return null;
    if (/^(much|to|really|been|only|always|usually)\b/i.test(rest)) return null;
    if (/^relation to\b/i.test(rest)) return null;
    if (remainderHasExtraNegation(rest)) return null;
    return rest;
  }

  function isSafeSymptomRest(rest) {
    if (!rest || !rest.trim()) return false;
    if (/\b(advised|counselled|counseled|explained|noted|return if|understands|photo identity|teleconsult)\b/i.test(rest)) return false;
    if (remainderHasExtraNegation(rest)) return false;
    return true;
  }

  function isShortSymptomPhrase(t) {
    const s = t.trim();
    if (wordCount(s) > 6 || s.length > 70) return false;
    if (/[.]/.test(s)) return false;
    if (/\b(advised|counselled|counseled|explained|alert|comfortable|afebrile|hydration|return|cream|meds|photo|teleconsult|identity|understands|playing well|eating and drinking|vaccinations?)\b/i.test(s)) return false;
    if (isHistoryContext(s)) return false;
    if (/^(no|nil|not|denies|denied|-ve|negative|without)\b/i.test(s)) return false;
    // Already a finding rather than a bare symptom: "neck ROM full, pain
    // free", "cornea clear, no gross corneal lesion", "Imp: functional
    // constipation", "constipation improved". "no" in front of those
    // reads as nonsense, so they are omitted instead.
    if (/:/.test(s) || /\b(no|nil|not|non|normal|clear|full|free|improv\w*|worse\w*|resolv\w*|likely|started|woke|gradual\w*|some|more|noted|limited|y\/n)\b|\bnon-/i.test(s)) return false;
    if (/,/.test(s)) return false;
    return SYMPTOM_RE.test(s);
  }

  function tryNegatePositive(body) {
    const t = body.trim();
    if (!t) return null;
    if (/^(no|nil|not|denies|denied|-ve|negative|without)\b/i.test(t)) return null;

    if (/\+ve\b/i.test(t) || /\bpositive for\b/i.test(t)) {
      const flipped = t.replace(/\+ve\b/g, "-ve").replace(/\+VE\b/g, "-VE")
        .replace(/\bpositive for\b/gi, "negative for");
      if (flipped !== t) return flipped;
    }

    // A quantity ("Tmax 38", "x 2", "1 episode last night") belongs to the
    // positive wording only: "a/w fever Tmax 38" unticks to "no fever",
    // never "no fever Tmax 38". If more than a few words follow the
    // quantity we cannot tell what to keep, so the line is omitted.
    const quantity = findNumberTokens(t);
    if (quantity.length) {
      const first = quantity[0];
      const last = quantity[quantity.length - 1];
      const stemText = t.slice(0, first.phraseStart).replace(/[\s,;:\-\u2013]+$/, "").replace(/\s+(?:x|for|over|since)$/i, "").trim();
      if (!stemText || wordCount(t.slice(last.end)) > 3) return null;
      return tryNegatePositive(stemText);
    }

    const pref = t.match(/^(a\/w|c\/o|w\/|with|associated with|complains of|complaining of|presenting with|p\/w)\s+(.+)$/i);
    if (pref) {
      const rest = stripDurationTail(pref[2]);
      if (!isSafeSymptomRest(rest)) return null;
      // "a/w swelling, gradually worsening" cannot be denied as "no
      // swelling, gradually worsening"; leave it to omit.
      if (/\b(improv\w*|worse\w*|gradual\w*|likely|resolv\w*|started)\b/i.test(rest)) return null;
      return "no " + lowerFirstWord(rest);
    }

    if (DURATION_TAIL_RE.test(t)) {
      const rest = stripDurationTail(t);
      if (isSafeSymptomRest(rest) && wordCount(rest) <= 8) {
        return "no " + lowerFirstWord(rest);
      }
    }

    if (isShortSymptomPhrase(t)) {
      return "no " + lowerFirstWord(t);
    }
    return null;
  }

  function classifyPolarity(body) {
    const t = String(body || "").trim();
    if (!t) return { kind: "omit", flipped: "", label: "", hint: "omit" };

    const special = classifyAllergyOrPmhx(t);
    if (special) {
      return {
        kind: special.kind,
        flipped: special.label,
        label: special.label,
        hint: special.kind === "allergy" ? "untick to type allergies" : "untick to type PMHx",
      };
    }

    const neg = tryFlipNegative(t);
    if (neg) {
      return { kind: "negative", flipped: neg, label: "", hint: "untick: " + neg };
    }

    const pos = tryNegatePositive(t);
    if (pos) {
      return { kind: "positive", flipped: pos, label: "", hint: "untick: " + pos };
    }

    return { kind: "omit", flipped: "", label: "", hint: "omit" };
  }

  function describeLine(line, state) {
    const preview = linePreviewTextInternal(line);
    const on = !state || !state.included || state.included[line.id] !== false;
    const details = (state && state.details && state.details[line.id]) || "";
    if (line.type === "choice") {
      return {
        kind: "choice",
        label: preview,
        hint: on ? "" : "omit",
        showDetails: false,
        detailsPlaceholder: "",
        rendered: on ? line.raw : null,
      };
    }
    const polarity = line.polarity || { kind: "omit", flipped: "", hint: "omit" };
    const numbers = numberBoxes(line, state);
    if (on) {
      // With number boxes the label follows what was typed ("total times 6").
      const liveLabel = numbers.length
        ? renderSegments(line.segments, state && state.values ? state.values : {}).replace(/\s+/g, " ").trim()
        : preview;
      return {
        kind: polarity.kind,
        label: liveLabel,
        hint: polarity.kind === "omit" ? "" : (polarity.hint || ""),
        showDetails: false,
        detailsPlaceholder: "",
        numbers,
        rendered: line.raw,
      };
    }
    if (polarity.kind === "positive") {
      return {
        kind: "positive",
        label: polarity.flipped,
        hint: numbers.length ? "written as negative; edit the number to put it back" : "written as negative",
        showDetails: false,
        detailsPlaceholder: "",
        numbers,
        rendered: polarity.flipped,
      };
    }
    if (polarity.kind === "negative") {
      const rendered = applyDetails(polarity.flipped, details);
      return {
        kind: "negative",
        label: rendered,
        hint: "add details",
        showDetails: true,
        detailsPlaceholder: "e.g. x 2 days, 38.5",
        rendered,
      };
    }
    if (polarity.kind === "allergy" || polarity.kind === "pmhx") {
      const rendered = formatLabelValue(polarity.label, details);
      return {
        kind: polarity.kind,
        label: rendered,
        hint: polarity.kind === "allergy" ? "type allergies" : "type PMHx",
        showDetails: true,
        detailsPlaceholder: polarity.kind === "allergy" ? "e.g. penicillin — rash" : "e.g. asthma, hypertension",
        rendered,
      };
    }
    const omitNumbers = numberBoxes(line, state);
    return {
      kind: "omit",
      label: preview,
      hint: omitNumbers.length ? "omit; edit the number to include it" : "omit",
      showDetails: false,
      detailsPlaceholder: "",
      numbers: omitNumbers,
      rendered: null,
    };
  }

  // The inline number boxes of an item line, in reading order.
  function numberBoxes(line, state) {
    if (line.type !== "item") return [];
    const out = [];
    for (const s of line.segments) {
      if (s.type === "field" && s.kind === "number") {
        const v = state && state.values ? state.values[s.id] : undefined;
        out.push({ id: s.id, label: s.label, original: s.blankRaw, value: v == null ? s.prefill : v });
      }
    }
    return out;
  }

  // Set a field's value. Typing into a number box on an UNTICKED line
  // means the finding is present with that number, so the line is
  // ticked again. Returns { ticked: true } when that happened so the UI
  // can update the checkbox without rebuilding (and losing focus).
  function setFieldValue(parsed, state, fieldId, value) {
    if (!state.values) state.values = {};
    state.values[fieldId] = value == null ? "" : String(value);
    const trimmed = state.values[fieldId].trim();
    if (!trimmed) return { ticked: false };
    for (const line of parsed.lines) {
      if (line.type !== "item") continue;
      const seg = line.segments.find((s) => s.type === "field" && s.id === fieldId);
      if (!seg) continue;
      if (seg.kind === "number" && state.included[line.id] === false) {
        state.included[line.id] = true;
        return { ticked: true, lineId: line.id };
      }
      break;
    }
    return { ticked: false };
  }

  function linePreviewTextInternal(line) {
    if (line.type === "choice") {
      return line.options.map((o) => o.text).join(" / ");
    }
    const body = line.body || (line.raw || "").replace(/^\s*-\s*/, "");
    return body.replace(/\s+/g, " ").trim();
  }

  function leadingBullet(raw) {
    // "-ve for protein" is a lab finding, not a dashed list item.
    if (/^\s*-ve\b/i.test(raw)) return "";
    const m = raw.match(/^(\s*-\s*)/);
    return m ? m[1] : "";
  }

  function stripBullet(raw) {
    return raw.replace(/^\s*-\s*/, "");
  }

  let _id = 0;
  function nextId(prefix) {
    _id += 1;
    return prefix + _id;
  }

  function resetIds() {
    _id = 0;
  }

  // Scan a string (no leading bullet) left to right for blanks, durations,
  // and [placeholders]. Returns { segments, rest } where segments live
  // inside the string and any trailing labelled-colon / vital handling
  // is done by the caller on lines without those.
  function scanInlineFields(text) {
    const segments = [];
    let last = 0;
    const re = new RegExp(
      DURATION_RE.source + "|\\[(?!e\\.?g\\.?\\b)([^\\]]+)\\]|_{3,}",
      "g",
    );
    // The duration branch is first so "x ___/7" is one field, not a
    // bare underscore field sitting after an "x ".
    let m;
    const tokenRe = /\[(?!e\.?g\.?\b)([^\]]+)\]|\b[xX](\s*)(_{3,}|\d+)?(\s*)\/(\s*)(7|12|52)\b|_{3,}/g;
    while ((m = tokenRe.exec(text)) !== null) {
      if (isExampleBracketCheck(text, m)) {
        continue;
      }
      if (m.index > last) {
        segments.push({ type: "text", text: text.slice(last, m.index) });
      }
      if (m[0][0] === "[") {
        const inner = m[1];
        if (isExampleBracket(inner)) {
          segments.push({ type: "text", text: m[0] });
        } else {
          segments.push({
            type: "field",
            id: nextId("f"),
            kind: "text",
            label: inner.trim(),
            blankRaw: m[0],
            prefill: "",
          });
        }
      } else if (m[0].search(/[xX]/) === 0 && /\/\s*(7|12|52)/.test(m[0])) {
        const prefill = m[3] && !/^_+$/.test(m[3]) ? m[3] : "";
        segments.push({
          type: "field",
          id: nextId("f"),
          kind: "duration",
          label: "Duration (/" + m[6] + ")",
          blankRaw: m[0],
          prefill,
          durationUnit: m[6],
          xPrefix: m[0][0],
          spaceAfterX: m[2] || "",
          spaceAfterValue: m[4] || "",
          spaceAfterSlash: m[5] || "",
        });
      } else {
        segments.push({
          type: "field",
          id: nextId("f"),
          kind: "text",
          label: "",
          blankRaw: m[0],
          prefill: "",
        });
      }
      last = m.index + m[0].length;
    }
    if (last < text.length) {
      segments.push({ type: "text", text: text.slice(last) });
    }
    if (segments.length === 0) {
      segments.push({ type: "text", text });
    }
    return segments;
  }

  function isExampleBracketCheck(text, m) {
    if (m[0][0] !== "[") return false;
    const inner = m[1] || m[0].slice(1, -1);
    return isExampleBracket(inner);
  }

  const VITAL_LABELS = ["BP", "HR", "Temp", "SpO2", "BMI", "Height", "Weight"];

  function tryVitalLine(text) {
    const trimmed = text.trim();
    const tokens = trimmed.split(/\s+/);
    if (tokens.length === 0 || tokens.length > 4) return null;
    const labels = [];
    for (const tok of tokens) {
      const bare = tok.replace(/:$/, "");
      const hit = VITAL_LABELS.find((v) => v.toLowerCase() === bare.toLowerCase());
      if (!hit) return null;
      labels.push({ raw: tok, label: hit });
    }
    if (labels.length === 0) return null;
    const segments = [];
    let cursor = 0;
    for (let i = 0; i < labels.length; i++) {
      const idx = text.indexOf(labels[i].raw, cursor);
      if (idx > cursor) segments.push({ type: "text", text: text.slice(cursor, idx) });
      const afterLabel = idx + labels[i].raw.length;
      segments.push({ type: "text", text: labels[i].raw });
      const nextIdx = i + 1 < labels.length
        ? text.indexOf(labels[i + 1].raw, afterLabel)
        : text.length;
      const between = text.slice(afterLabel, nextIdx);
      // If the gap is only whitespace (or empty), insert a vital field
      // after the label. Trailing space is kept before the next label.
      const sp = between.match(/^(\s*)/);
      const gap = sp ? sp[1] : "";
      const restGap = between.slice(gap.length);
      if (restGap === "") {
        segments.push({
          type: "field",
          id: nextId("f"),
          kind: "text",
          label: labels[i].label,
          blankRaw: "",
          prefill: "",
          vital: true,
          joinPad: " ",
        });
        if (gap) segments.push({ type: "text", text: gap });
      } else {
        segments.push({ type: "text", text: between });
      }
      cursor = nextIdx;
    }
    if (cursor < text.length) segments.push({ type: "text", text: text.slice(cursor) });
    return segments;
  }

  // "LMP:" or "Name: ___" or "Height:____ Weight:____ BMI:____"
  // as labelled blanks. Only when the value is empty or underscores.
  const LABEL_FIELD_RE = /([A-Za-z][A-Za-z0-9'./+ \-]{0,40}?):\s*(_{3,})?/g;

  function tryLabelledFields(text) {
    const matches = [];
    const re = /([A-Za-z][A-Za-z0-9'./+ \-]{0,40}?):\s*(_{3,})?/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      const label = m[1].trim();
      if (HEADING_NAMES.has(normalizeHeading(label))) return null;
      const wordCount = label.split(/\s+/).length;
      if (wordCount > 5) return null;
      const value = m[2] || "";
      const end = m.index + m[0].length;
      const next = text.slice(end);
      // The value must be only the optional underscores; anything else
      // on the same field (e.g. "Imp: menorrhagia") is already filled
      // prose, not a blank to type into.
      if (value === "" && next.length > 0 && !/^\s*$/.test(next) && !/^\s*[A-Za-z][A-Za-z0-9'./+ \-]{0,40}:/.test(next)) {
        return null;
      }
      matches.push({
        index: m.index,
        end,
        label,
        blankRaw: m[0].slice(m[1].length + 1).replace(/^\s*/, function (sp) {
          // Keep the original ":" + spaces + underscores as blankRaw
          // starting from the colon so we can replace just the blank.
          return null;
        }),
        raw: m[0],
        colonPart: m[0].slice(label.length === m[1].length ? m[1].length : text.slice(m.index).indexOf(m[1]) + m[1].length),
      });
    }
    if (matches.length === 0) return null;

    const segments = [];
    let cursor = 0;
    for (const hit of matches) {
      const relLabelStart = hit.index;
      if (relLabelStart > cursor) {
        segments.push({ type: "text", text: text.slice(cursor, relLabelStart) });
      }
      const full = text.slice(hit.index, hit.end);
      const colonAt = full.indexOf(":");
      const beforeColon = full.slice(0, colonAt + 1);
      const afterColon = full.slice(colonAt + 1);
      segments.push({ type: "text", text: beforeColon });
      segments.push({
        type: "field",
        id: nextId("f"),
        kind: "text",
        label: hit.label,
        blankRaw: afterColon, // spaces + underscores (may be "")
        prefill: "",
        labelled: true,
      });
      cursor = hit.end;
    }
    if (cursor < text.length) segments.push({ type: "text", text: text.slice(cursor) });
    return segments;
  }

  function parseChoiceOptions(bodyText) {
    const masked = maskProtectedSlashes(bodyText);
    const maskedParts = masked.split("/").map((p) => p.trim()).filter(Boolean);
    const options = [];
    for (const part of maskedParts) {
      const textPart = part.replace(/\0/g, "/");
      options.push({
        id: nextId("o"),
        text: textPart,
        raw: textPart,
        segments: scanInlineFields(textPart),
      });
    }
    return options;
  }

  function parseLine(raw, index) {
    if (raw.trim() === "") {
      return { type: "blank", index, raw, includable: false };
    }
    if (isHeadingLine(raw)) {
      return { type: "heading", index, raw, includable: false, heading: normalizeHeading(raw) };
    }

    const bullet = leadingBullet(raw);
    const body = bullet ? stripBullet(raw) : raw;
    const lineId = nextId("l");

    if (isChoiceList(body)) {
      return {
        type: "choice",
        index,
        raw,
        id: lineId,
        includable: true,
        bullet,
        options: parseChoiceOptions(body),
        exclusive: false,
      };
    }

    // Prefer inline blanks/durations/brackets if any are present.
    let segments = scanInlineFields(body);
    const hasField = segments.some((s) => s.type === "field");
    if (!hasField) {
      const labelled = tryLabelledFields(body);
      if (labelled) segments = labelled;
      else {
        const vitals = tryVitalLine(body);
        if (vitals) segments = vitals;
      }
    } else {
      // A line may also start with a label ("LMP:________") already
      // captured as text + underscore field. That's fine.
    }

    const polarity = classifyPolarity(body);
    // Denials, allergy and PMHx lines carry no quantity to type; their
    // untick already has a details / free-text box.
    if (polarity.kind === "omit" || polarity.kind === "positive") {
      segments = numberizeSegments(segments);
    }

    return {
      type: "item",
      index,
      raw,
      id: lineId,
      includable: true,
      bullet,
      body,
      segments,
      polarity,
    };
  }

  // Split the plain-text segments of an item line around quantity
  // numbers, turning each into a "number" field whose prefill is the
  // number already in the template.
  function numberizeSegments(segments) {
    const out = [];
    for (const seg of segments) {
      if (seg.type !== "text") {
        out.push(seg);
        continue;
      }
      const tokens = findNumberTokens(seg.text);
      if (!tokens.length) {
        out.push(seg);
        continue;
      }
      let cursor = 0;
      for (const tok of tokens) {
        if (tok.start > cursor) out.push({ type: "text", text: seg.text.slice(cursor, tok.start) });
        out.push({
          type: "field",
          id: nextId("f"),
          kind: "number",
          label: tok.cap,
          blankRaw: tok.raw,
          prefill: tok.raw,
        });
        cursor = tok.end;
      }
      if (cursor < seg.text.length) out.push({ type: "text", text: seg.text.slice(cursor) });
    }
    return out;
  }

  function parseTemplate(body) {
    resetIds();
    const text = String(body == null ? "" : body);
    const endedWithNewline = /\n$/.test(text);
    const parts = text.split(/\r\n|\r|\n/);
    // split keeps a trailing empty string when the body ends in a newline
    const lines = parts.map((raw, i) => parseLine(raw, i));
    const fields = collectFields(lines);
    return {
      lines,
      fields,
      endedWithNewline,
      original: parts.join("\n"),
    };
  }

  function guessLabel(segment, precedingText) {
    if (segment.label) return segment.label;
    const colon = String(precedingText || "").match(/^\s*(.+?)\s*:\s*$/);
    if (colon && colon[1].trim()) return colon[1].trim();
    const before = String(precedingText || "").replace(/[:\s]+$/, "").trim();
    if (!before) return "Details";
    const words = before.split(/\s+/);
    const last = words[words.length - 1];
    if (last && last.length <= 40 && notLooksLikeBlank(last)) return last.replace(/:$/, "");
    const tail = words.slice(-4).join(" ");
    if (tail && tail.length <= 40) return tail;
    return "Details";
  }

  function notLooksLikeBlank(s) {
    return !/^_+$/.test(s);
  }

  function collectFields(parsedLines) {
    const fields = [];
    function collectFromSegments(segs, line) {
      let preceding = "";
      for (const s of segs) {
        if (s.type === "field") {
          fields.push({
            id: s.id,
            kind: s.kind,
            label: guessLabel(s, preceding),
            prefill: s.prefill || "",
            lineIndex: line.index,
          });
          preceding = "";
        } else if (s.type === "text") {
          preceding += s.text;
        }
      }
    }
    for (const line of parsedLines) {
      if (line.type === "item") collectFromSegments(line.segments, line);
      if (line.type === "choice") {
        for (const opt of line.options) collectFromSegments(opt.segments, line);
      }
    }
    return fields;
  }

  function defaultState(parsed) {
    const included = {};
    const values = {};
    const options = {};
    for (const line of parsed.lines) {
      if (line.includable) included[line.id] = true;
      if (line.type === "choice") {
        const flags = {};
        for (const opt of line.options) flags[opt.id] = true;
        options[line.id] = flags;
      }
    }
    for (const f of parsed.fields) {
      values[f.id] = f.prefill || "";
    }
    return { included, values, options, details: {} };
  }

  function fieldReplacement(segment, value) {
    const v = value == null ? "" : String(value);
    const trimmed = v.trim();
    if (segment.kind === "number") return trimmed || segment.blankRaw;
    if (segment.kind === "duration") {
      if (!trimmed) return segment.blankRaw;
      // "X/7" -> "3/7"; "x ___/7" or "x 2/52" -> "x 3/52".
      const unit = segment.durationUnit;
      const isBareX = segment.blankRaw.search(/^([xX])\s*\/\s*(7|12|52)$/) === 0
        && !(segment.blankRaw.match(/_{3,}|\d+/));
      // bare "X/7" or "X /7" (no value between X and /)
      const hadValue = /[xX]\s*(_{3,}|\d+)\s*\//.test(segment.blankRaw);
      if (!hadValue) {
        return trimmed + "/" + unit;
      }
      return segment.xPrefix + segment.spaceAfterX + trimmed +
        segment.spaceAfterValue + "/" + segment.spaceAfterSlash + unit;
    }
    if (!trimmed) {
      // Labelled fields with an empty blankRaw ("LMP:") stay "LMP:"
      // by returning "". Vital fields with empty blankRaw also stay
      // as just the label (the joinPad is only used when filled).
      return segment.blankRaw;
    }
    if (segment.vital && segment.blankRaw === "") {
      return (segment.joinPad || " ") + trimmed;
    }
    if (segment.labelled && segment.blankRaw === "") {
      return " " + trimmed;
    }
    // Replace the underscore run (and any leading spaces inside
    // blankRaw for labelled fields) with the value, keeping a single
    // leading space if the original blank had one.
    if (segment.labelled) {
      const sp = segment.blankRaw.match(/^\s*/);
      return (sp ? sp[0] : "") + (sp && sp[0] ? "" : " ") + trimmed;
    }
    return trimmed;
  }

  // A number box that still holds the template's own number (or is
  // empty) is not an edit, so the original line is kept byte for byte.
  function isFieldEdited(s, values) {
    if (s.type !== "field") return false;
    const v = String((values && values[s.id]) || "").trim();
    if (!v) return false;
    if (s.kind === "number" && v === s.blankRaw) return false;
    return true;
  }

  function renderSegments(segments, values) {
    let out = "";
    for (const s of segments) {
      if (s.type === "text") out += s.text;
      else out += fieldReplacement(s, values[s.id]);
    }
    return out;
  }

  function renderLine(line, state) {
    if (line.type === "blank") return line.raw;
    if (line.type === "heading") return line.raw;
    if (line.includable && state.included[line.id] === false) {
      if (line.type === "item" && line.polarity && line.polarity.kind !== "omit") {
        return describeLine(line, state).rendered;
      }
      return null;
    }

    if (line.type === "choice") {
      const flags = state.options[line.id] || {};
      const allOn = line.options.every((o) => flags[o.id] !== false);
      const noneOn = line.options.every((o) => flags[o.id] === false);
      if (noneOn) return null;
      if (allOn) {
        // Unchanged option set: keep the original line exactly, but
        // still apply any inner field values.
        const anyInner = line.options.some((o) =>
          o.segments.some((s) => s.type === "field" && String(state.values[s.id] || "").trim()),
        );
        if (!anyInner) return line.raw;
      }
      const kept = line.options.filter((o) => flags[o.id] !== false);
      const rendered = kept.map((o) => renderSegments(o.segments, state.values).trim());
      return line.bullet + rendered.join("/");
    }

    // item
    const anyFilled = line.segments.some((s) => isFieldEdited(s, state.values));
    if (!anyFilled) return line.raw;
    const body = renderSegments(line.segments, state.values);
    return line.bullet + body;
  }

  function hasStructuralChange(parsed, state) {
    for (const line of parsed.lines) {
      if (line.includable && state.included[line.id] === false) {
        if (!(line.type === "item" && line.polarity && line.polarity.kind !== "omit")) return true;
      }
      if (line.type === "choice") {
        const flags = state.options[line.id] || {};
        if (line.options.some((o) => flags[o.id] === false)) return true;
      }
    }
    return false;
  }

  function renderTemplate(parsed, state) {
    const st = state || defaultState(parsed);
    const out = [];
    for (const line of parsed.lines) {
      const rendered = renderLine(line, st);
      if (rendered == null) continue;
      out.push(rendered);
    }
    // Keep original blank-line structure when only field values changed
    // (or nothing changed). Collapse leftover blank runs only after a
    // line or option was omitted, so the note doesn't end up with holes.
    if (!hasStructuralChange(parsed, st)) {
      let text = out.join("\n");
      if (parsed.endedWithNewline && text && !/\n$/.test(text)) text += "\n";
      return text.replace(/\n+$/, "");
    }
    const collapsed = [];
    let blankRun = 0;
    for (const row of out) {
      if (row.trim() === "") {
        blankRun += 1;
        if (blankRun === 1) collapsed.push(row);
      } else {
        blankRun = 0;
        collapsed.push(row);
      }
    }
    while (collapsed.length && collapsed[0].trim() === "") collapsed.shift();
    while (collapsed.length && collapsed[collapsed.length - 1].trim() === "") collapsed.pop();
    return collapsed.join("\n");
  }

  function summarize(parsed) {
    let textFields = 0;
    let durationFields = 0;
    let numberFields = 0;
    let lineChecks = 0;
    let choiceLines = 0;
    let choiceOptions = 0;
    let headings = 0;
    for (const line of parsed.lines) {
      if (line.type === "heading") headings += 1;
      if (line.type === "choice") {
        choiceLines += 1;
        choiceOptions += line.options.length;
      } else if (line.type === "item") {
        lineChecks += 1;
      }
    }
    for (const f of parsed.fields) {
      if (f.kind === "duration") durationFields += 1;
      else if (f.kind === "number") numberFields += 1;
      else textFields += 1;
    }
    return { textFields, durationFields, numberFields, lineChecks, choiceLines, choiceOptions, headings };
  }

  // True when the default render of a body equals the original with
  // newlines normalised. Used in tests and the live-corpus check.
  function roundTrips(body) {
    const parsed = parseTemplate(body);
    const rendered = renderTemplate(parsed, defaultState(parsed));
    const normalised = String(body == null ? "" : body).replace(/\r\n|\r/g, "\n").replace(/\n+$/, "");
    return rendered === normalised;
  }

  return {
    parseTemplate,
    defaultState,
    renderTemplate,
    summarize,
    roundTrips,
    isHeadingLine,
    isChoiceList,
    classifyPolarity,
    describeLine,
    setFieldValue,
    // Exported for tests
    _test: {
      normalizeHeading,
      isDenialStart,
      scanInlineFields,
      tryLabelledFields,
      tryVitalLine,
      tryNegatePositive,
      tryFlipNegative,
      classifyAllergyOrPmhx,
      isHistoryContext,
      stripDurationTail,
      applyDetails,
      findNumberTokens,
    },
  };
});
