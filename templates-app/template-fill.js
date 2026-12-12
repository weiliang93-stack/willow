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
//      Round 4 adds more inline widgets on the same footing: a
//      medication mini-editor (dose / count boxes, frequency picker,
//      quantity), clock-time boxes, pick-one chips for "A or B" and
//      right/left/both, and a Y/N toggle. On positive and omit lines
//      every box stays usable when unticked and re-ticks the line.
//      Denials get number boxes too; history denials and unflippable
//      a/w lines take a details box on untick (empty = omitted).
//      Normal-vital lines ("Temperature afebrile", "HR regular")
//      take a value box on untick: "Temperature 38.2" / "HR 110".
//      An empty box still omits the line.
//   6. Unticked options in a slash-list are dropped; remaining options
//      are joined with "/". If none remain, the whole line is dropped.
//      Neighbouring blank lines collapse to at most one when a line is
//      omitted.
//   7. Fixed lines (round 8) are always copied: the teleconsult opening
//      ("Photo Identity Verified", "Patient's current location confirmed"
//      or "Current Location at home / confirmed", "Teleconsult started"), "Red flags and return advice given…", and
//      "Limits of Teleconsult explained…". Matched by a case- and
//      punctuation-insensitive prefix. They cannot be unticked or changed
//      by dictation; blanks in them stay editable.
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
      // right/left/both is a side to pick, not a multi-select list.
      "\\b(?:right|left|rt|lt|both|bilateral|bilat)(?:\\s*/\\s*(?:right|left|rt|lt|both|bilateral|bilat)\\b)+",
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
        // Ages and age limits ("6 months+", "1 year old") are not the patient's quantity.
        if (/^\s*[A-Za-z]+\s*(?:old\b|\+)/.test(t.slice(end))) continue;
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

  // --- Inline widgets (round 4) -------------------------------------
  // Besides plain number boxes a line can carry: a medication mini-editor
  // (dose / count number boxes plus a frequency picker), clock-time boxes,
  // pick-one controls for "A or B" and right/left/both, and a Y/N toggle.
  // Every widget renders the template's own text until it is changed.
  const FREQ_OPTIONS = ["OD", "OM", "ON", "BD", "TDS", "QDS", "nocte", "PRN"];
  // OM / ON only count in capitals: "on" is an ordinary word.
  const FREQ_TOKEN_RE = /\b(?:OD|BD|TDS|TID|QDS|QID|nocte|PRN)\b|\b(?:OM|ON)\b/gi;
  function isFreqToken(tok) {
    if (/^(om|on)$/i.test(tok)) return tok === tok.toUpperCase();
    return true;
  }
  const DOSE_LOOK = "(?=\\s*(?:(?:mg|mcg|g|ml|mls|iu|units?)\\b|%))";
  const COUNT_UNIT_RE = "(?:tabs?|tablets?|caps?|capsules?|sachets?|drops?|puffs?|suppositor(?:y|ies))";
  const ADVICE_START_RE = /^\s*(?:\d+\.\s*)?(?:advis\w*|counsel\w*|explain\w*|educat\w*|informed|if|return|refer|to|not to|please|should|may|can|patient understands|given)\b/i;
  const THRESHOLD_LINE_RE = /\b(less than|more than|at least|up to)\b/i;

  function firstFreqToken(t) {
    FREQ_TOKEN_RE.lastIndex = 0;
    let m;
    while ((m = FREQ_TOKEN_RE.exec(t)) !== null) {
      if (isFreqToken(m[0])) return { start: m.index, end: m.index + m[0].length, raw: m[0] };
    }
    return null;
  }

  function isMedLine(text) {
    const t = String(text || "");
    if (ADVICE_START_RE.test(t) || THRESHOLD_LINE_RE.test(t)) return false;
    const hasFreq = !!firstFreqToken(t) ||
      /\b\d+\s*times\s+(?:a|per)\s+day\b/i.test(t) ||
      /\b(?:once|twice)\s+(?:a\s+)?(?:daily|day)\b/i.test(t) ||
      /\bevery\s+\d+\s*(?:hours?|hrs?|h)\b/i.test(t) || /\bq\d+h\b/i.test(t);
    const hasDose = new RegExp("\\d\\s*(?:(?:mg|mcg|g|ml|mls|iu|units?)\\b|%)", "i").test(t) ||
      new RegExp("\\b\\d+\\s*" + COUNT_UNIT_RE + "\\b", "i").test(t) ||
      /(?:^|[^A-Za-z0-9])[xX]\s*\d/.test(t);
    return hasFreq && hasDose;
  }

  function parenDepthAt(t, i) {
    let d = 0;
    for (let k = 0; k < i; k++) {
      if (t[k] === "(") d += 1;
      else if (t[k] === ")" && d > 0) d -= 1;
    }
    return d;
  }

  // Number-like tokens that only make sense on a medication line.
  function findMedTokens(t) {
    const out = [];
    const finders = [
      // 500mg, 4ml, 0.1% (not the formulation in brackets: "(15mg/5ml)")
      { re: new RegExp(PRE + "()(" + NUM + ")" + DOSE_LOOK, "gi"), unit: true },
      // 2 tabs, 1 sachet, 2 drops
      { re: new RegExp(PRE + "()(" + NUM + ")(?=\\s*" + COUNT_UNIT_RE + "\\b)", "gi"), unit: true },
      // "2 BD", "1 tds" (tablets per dose, no unit written)
      { re: /(^|[^\w.\-\u2013/<>=])()(\d+)(?=\s+(?:OD|OM|ON|BD|TDS|TID|QDS|QID|nocte|PRN)\b)/gi, cap: "each" },
      // 3 times a day
      { re: new RegExp(PRE + "()(\\d+)(?=\\s*times\\s+(?:a|per)\\s+day\\b)", "gi"), cap: "times/day" },
    ];
    for (const f of finders) {
      f.re.lastIndex = 0;
      let m;
      while ((m = f.re.exec(t)) !== null) {
        if (m.index === f.re.lastIndex) f.re.lastIndex += 1;
        const start = m.index + m[1].length + m[2].length;
        const raw = m[3];
        const end = start + raw.length;
        if (parenDepthAt(t, start) > 0) continue;
        if (/^\s*[-\u2013]\s*\d/.test(t.slice(end))) continue; // 1-2 tabs
        let cap = f.cap || "";
        if (f.unit) {
          const u = t.slice(end).match(/^\s*([A-Za-z%]+)/);
          cap = u ? u[1].toLowerCase() : "dose";
        }
        out.push({ start, end, raw, cap, kind: "number", phraseStart: start });
      }
    }
    const fq = firstFreqToken(t);
    if (fq) out.push({ start: fq.start, end: fq.end, raw: fq.raw, cap: "freq", kind: "freq" });
    return out;
  }

  // 1600hr, at 0830hrs, 8.15pm, 3pm.
  function findClockTokens(t) {
    const out = [];
    const re24 = /(^|[^\d.:])((?:[01]\d|2[0-3])[0-5]\d)(?=\s*(?:hrs?|h)\b)/gi;
    const re12 = /(^|[^\w.:])((?:1[0-2]|0?[1-9])(?:[.:][0-5]\d)?\s*(?:am|pm))\b/gi;
    let m;
    while ((m = re24.exec(t)) !== null) {
      const start = m.index + m[1].length;
      out.push({ start, end: start + m[2].length, raw: m[2], cap: "time (hrs)", kind: "number", clock: true });
    }
    while ((m = re12.exec(t)) !== null) {
      const start = m.index + m[1].length;
      out.push({ start, end: start + m[2].length, raw: m[2], cap: "time", kind: "number", clock: true });
    }
    return out;
  }

  const SIDE_WORD = "(?:right|left|rt|lt|both|bilateral|bilat)";
  const OR_LEFT_STOP = /^(a\/w|c\/o|with|either|of|in|on|at|to|for|and|the|a|an|no|nil|is|are|be|has|have|had|by|from)$/i;
  const OR_RIGHT_STOP = /^(for|to|in|on|at|with|if|when|after|before|x|and|but|nil|no|due|of|the|a|an|by|from|since)$/i;

  // "c/o right/left/both ear tinnitus", "Right/left/Bilateral lower limb".
  function findSideTokens(t) {
    const out = [];
    const re = new RegExp("\\b" + SIDE_WORD + "(?:\\s*/\\s*" + SIDE_WORD + "\\b){1,3}", "gi");
    let m;
    while ((m = re.exec(t)) !== null) {
      const options = m[0].split("/").map((x) => x.trim()).filter(Boolean);
      out.push({ start: m.index, end: m.index + m[0].length, raw: m[0], cap: "side", kind: "pick", options });
    }
    return out;
  }

  function orLineAllowed(body) {
    const t = String(body || "").trim();
    if (!t || wordCount(t) > 14) return false;
    if (/^(no|nil|not|denies|denied|-ve|negative|without)\b/i.test(t)) return false;
    if (ADVICE_START_RE.test(t) || /^\d+\./.test(t)) return false;
    if (/\b(if|your|advised|informed|counsel\w*|refer|should|avoid|not|may|can)\b/i.test(t)) return false;
    return true;
  }

  // "brown loose stools or watery stools", "either contusion or rib fracture".
  function findOrTokens(t) {
    const out = [];
    const re = /\s+or\s+/gi;
    let m;
    while ((m = re.exec(t)) !== null) {
      const leftText = t.slice(0, m.index);
      const rightText = t.slice(m.index + m[0].length);
      // A denial earlier in the same clause ("no scales or ...") means neither.
      const clause = leftText.split(/[,.;:]/).pop();
      if (/\b(no|nil|not|without)\b/i.test(clause)) continue;
      const lw = leftText.match(/[A-Za-z][\w'\-]*$/) ? leftText.split(/\s+/) : [];
      const leftWords = [];
      for (let i = lw.length - 1; i >= 0 && leftWords.length < 3; i--) {
        const w = lw[i];
        if (!w || /[,.;:()/]/.test(w) || OR_LEFT_STOP.test(w)) break;
        leftWords.unshift(w);
      }
      const rw = rightText.split(/\s+/);
      const rightWords = [];
      // The right-hand option must run to punctuation or the line end,
      // otherwise we are cutting a phrase ("difficulty in breathing").
      let rightClosed = false;
      for (let i = 0; i < rw.length && rightWords.length < 3; i++) {
        const w = rw[i];
        if (!w) {
          rightClosed = true;
          break;
        }
        if (OR_RIGHT_STOP.test(w)) break;
        const cut = w.search(/[,.;:()/]/);
        if (cut === 0) {
          rightClosed = true;
          break;
        }
        if (cut > 0) {
          // Only real word-ending punctuation closes the option, not
          // "albumin:creatinine".
          if (!/^[,.;:)]+$/.test(w.slice(cut))) break;
          rightWords.push(w.slice(0, cut));
          rightClosed = true;
          break;
        }
        rightWords.push(w);
        if (i === rw.length - 1) rightClosed = true;
      }
      if (!leftWords.length || !rightWords.length || !rightClosed) continue;
      // "hearing, smell or taste" is a list of three, not a pick-one.
      const beforeLeft = leftText.slice(0, leftText.length - leftWords.join(" ").length);
      if (/,\s*$/.test(beforeLeft)) continue;
      if (Math.abs(leftWords.length - rightWords.length) > 1) continue;
      const leftStr = leftWords.join(" ");
      const rightStr = rightWords.join(" ");
      const start = m.index - leftStr.length;
      if (t.slice(start, m.index) !== leftStr) continue;
      const end = m.index + m[0].length + rightStr.length;
      if (t.slice(m.index + m[0].length, end) !== rightStr) continue;
      out.push({ start, end, raw: t.slice(start, end), cap: "pick one", kind: "pick", options: [leftStr, rightStr] });
    }
    return out;
  }

  // "Heat intolerance: Y/N" at the end of a segment.
  function findYnToken(t) {
    const m = t.match(/(:\s*)(Y\s*\/\s*N)(\s*)$/i);
    if (!m) return null;
    const start = m.index + m[1].length;
    const label = t.slice(0, m.index).trim();
    return { start, end: start + m[2].length, raw: m[2], cap: label || "Y/N", kind: "yn", options: ["yes", "no"] };
  }

  const WIDGET_PRIORITY = { yn: 0, freq: 1, pick: 2, number: 3 };
  // Field kinds drawn inside the tick row rather than as their own row.
  const INLINE_KINDS = { number: true, freq: true, pick: true, yn: true };

  // All inline widgets for one text segment of an item line.
  function findWidgetTokens(text, ctx) {
    const t = String(text || "");
    let all = [];
    const yn = ctx.yn ? findYnToken(t) : null;
    if (yn) all.push(yn);
    all = all.concat(findNumberTokens(t).map((x) => Object.assign({ kind: "number" }, x)));
    all = all.concat(findClockTokens(t));
    if (ctx.med) all = all.concat(findMedTokens(t));
    if (ctx.picks) {
      all = all.concat(findSideTokens(t));
      if (ctx.or) all = all.concat(findOrTokens(t));
    }
    all.sort((a, b) => a.start - b.start || WIDGET_PRIORITY[a.kind] - WIDGET_PRIORITY[b.kind] || (b.end - b.start) - (a.end - a.start));
    // Resolve overlaps by priority, then keep reading order.
    const chosen = [];
    const byPriority = all.slice().sort((a, b) => WIDGET_PRIORITY[a.kind] - WIDGET_PRIORITY[b.kind] || a.start - b.start);
    for (const tok of byPriority) {
      if (chosen.some((c) => tok.start < c.end && c.start < tok.end)) continue;
      chosen.push(tok);
    }
    chosen.sort((a, b) => a.start - b.start);
    const max = ctx.med ? 5 : MAX_NUMBERS_PER_LINE;
    return chosen.slice(0, max);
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
    if (/^pain\s*(?:score|scale)\b/i.test(s)) return false;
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
      // "a/w swelling, gradually worsening" cannot be denied as "no
      // swelling, gradually worsening". If the part before the first
      // comma is a clean symptom, deny just that ("no swelling");
      // otherwise leave it to omit (with a details box on untick).
      if (!isSafeSymptomRest(rest) || /\b(improv\w*|worse\w*|gradual\w*|likely|resolv\w*|started)\b/i.test(rest)) {
        const head = rest.split(/\s*[,;]\s*/)[0];
        if (head && head !== rest && isSafeSymptomRest(head) && wordCount(head) <= 4 &&
          !/\b(improv\w*|worse\w*|gradual\w*|likely|resolv\w*|started|feeling)\b/i.test(head) && SYMPTOM_RE.test(head)) {
          return "no " + lowerFirstWord(head);
        }
        return null;
      }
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

  // A short "the vital is normal" line. Unticked + a typed value
  // writes the template's own label and the number ("Temperature
  // afebrile" -> "Temperature 38.2"; bare "afebrile" ->
  // "Temperature 38.2"). Empty still omits. Compound exam lines
  // ("alert, comfortable, afebrile") are left alone.
  const ACCORDING_RE = "(?:\\s*[,;]?\\s*(?:\\(\\s*)?according to (?:the )?patient\\s*\\)?)?";
  const TEMP_NUM_RE = "(?:\\s+[tT]?\\s*\\d{2}(?:\\.\\d)?|\\s+[tT]\\d{2}(?:\\.\\d)?)?";
  const TEMP_NORMAL_RE = "(?:afebrile|apyrexial|normothermic|normal|nil)";

  function vitalPolarity(vital, label, placeholder, hint, unit) {
    return {
      kind: "omit",
      flipped: "",
      label: label,
      hint: hint,
      detailsMode: "vital",
      detailsStem: label,
      vital: vital,
      detailsPlaceholder: placeholder,
      vitalUnit: unit || "",
    };
  }

  function classifyNormalVital(t) {
    const s = String(t || "").trim();
    if (!s) return null;

    let m = s.match(new RegExp("^(Temperature|Temp|Tmax|T)\\s*:?\\s*" + TEMP_NORMAL_RE + "\\b" + ACCORDING_RE + TEMP_NUM_RE + "\\s*$", "i"));
    if (m) return vitalPolarity("temp", m[1], "e.g. 38.2", "untick to type the temperature");

    m = s.match(new RegExp("^(" + TEMP_NORMAL_RE + ")" + ACCORDING_RE + "\\s*$", "i"));
    if (m) return vitalPolarity("temp", "Temperature", "e.g. 38.2", "untick to type the temperature");

    m = s.match(/^(BP|Blood pressure)\s*:?\s*(?:normal|stable|n)\s*\.?$/i);
    if (m) return vitalPolarity("bp", m[1], "e.g. 150/90", "untick to type the BP");
    if (/^normotensive\s*\.?$/i.test(s)) return vitalPolarity("bp", "BP", "e.g. 150/90", "untick to type the BP");

    m = s.match(/^(HR|Heart rate|Pulse)\s*:?\s*(?:regular|normal|n)\s*\.?$/i);
    if (m) return vitalPolarity("hr", m[1], "e.g. 110", "untick to type the heart rate");

    m = s.match(/^(RR|Respiratory rate)\s*:?\s*(?:normal|n|comfortable)\s*\.?$/i);
    if (m) return vitalPolarity("rr", m[1], "e.g. 24", "untick to type the respiratory rate");

    m = s.match(/^(SpO2|Sats|O2 sats?)\s*:?\s*(?:normal|n|ok)\s*%?\s*\.?$/i);
    if (m) return vitalPolarity("spo2", m[1], "e.g. 94", "untick to type the SpO2", "%");

    m = s.match(/^(Pain\s*(?:score|scale))\s*(?:of\s*)?0(?:\s*(\/\s*10))?\s*\.?$/i);
    if (m) return vitalPolarity("pain", m[1].replace(/\s+/g, " "), "e.g. 6", "untick to type the pain score", m[2] ? m[2].replace(/\s+/g, "") : "");

    m = s.match(/^(HGT|CBG|DXT|BSL|Glucose|Capillary (?:blood )?glucose)\s*:?\s*(?:normal|n)\s*\.?$/i);
    if (m) return vitalPolarity("glucose", m[1], "e.g. 12.0", "untick to type the glucose");

    m = s.match(/^(Weight|Wt|Body weight)\s*:?\s*(?:normal|stable|n)\s*\.?$/i);
    if (m) return vitalPolarity("weight", m[1], "e.g. 72", "untick to type the weight");

    return null;
  }

  function formatVitalValue(label, details, unit) {
    let d = String(details || "").trim();
    if (!d) return null;
    const lab = String(label || "").trim();
    const low = d.toLowerCase();
    const lowLab = lab.toLowerCase();
    // Already "Temperature 38.2" or "Temp: 38.2" — keep the value, use the
    // template's label wording.
    if (low === lowLab || low.startsWith(lowLab + " ") || low.startsWith(lowLab + ":")) {
      const rest = d.replace(/^[^:\s]+(?:\s*:\s*|\s+)/, "").trim();
      d = rest || d;
    }
    if (unit === "%" && /^\d+(?:\.\d+)?$/.test(d)) d += "%";
    if (unit && /^\//.test(unit) && !new RegExp(unit.replace("/", "\\/") + "$", "i").test(d)) d += unit;
    return lab + " " + d;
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

    const vital = classifyNormalVital(t);
    if (vital) return vital;

    const neg = tryFlipNegative(t);
    if (neg) {
      return { kind: "negative", flipped: neg, label: "", hint: "untick: " + neg };
    }

    const pos = tryNegatePositive(t);
    if (pos) {
      return { kind: "positive", flipped: pos, label: "", hint: "untick: " + pos };
    }

    const detail = detailsOnUntick(t);
    if (detail) return detail;
    return { kind: "omit", flipped: "", label: "", hint: "omit" };
  }

  function upperFirst(s) {
    const str = String(s || "");
    return str ? str[0].toUpperCase() + str.slice(1) : str;
  }

  // Omit lines that still deserve a box when unticked. The kind stays
  // "omit" (an empty box still drops the line), but typing writes:
  //   "No travel history in the past 7 days" + "Bali" ->
  //     "Travel history in the past 7 days: Bali"
  //   "a/w heartburn worse at night" + "heartburn only after meals" ->
  //     "heartburn only after meals" (typed text replaces the line)
  function detailsOnUntick(t) {
    const hist = t.match(/^(no|nil)\s+(.+)$/i);
    if (hist && isHistoryContext(t) && !remainderHasExtraNegation(hist[2])) {
      const stem = upperFirst(hist[2].replace(/[.\s]+$/, ""));
      return { kind: "omit", flipped: "", label: "", hint: "omit", detailsStem: stem, detailsMode: "label" };
    }
    if (POSITIVE_PREFIX_RE.test(t)) {
      return { kind: "omit", flipped: "", label: "", hint: "omit", detailsStem: "", detailsMode: "replace" };
    }
    return null;
  }

  function omitDetailsRendered(polarity, details) {
    const d = String(details || "").trim();
    if (!d || !polarity.detailsMode) return null;
    if (polarity.detailsMode === "vital") return formatVitalValue(polarity.detailsStem, d, polarity.vitalUnit);
    if (polarity.detailsMode === "label") return formatLabelValue(polarity.detailsStem, d);
    return d;
  }

  // The flipped wording, recomputed from the line as currently filled so
  // a picked side, typed number or duration carries over to the flip.
  function liveFlipped(line, state) {
    const polarity = line.polarity;
    const values = (state && state.values) || {};
    if (!line.segments || !line.segments.some((s) => isFieldEdited(s, values))) return polarity.flipped;
    const live = classifyPolarity(renderSegments(line.segments, values));
    return live.kind === polarity.kind && live.flipped ? live.flipped : polarity.flipped;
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
    if (line.fixed) {
      return {
        kind: "fixed",
        label: preview,
        hint: "always included",
        showDetails: false,
        detailsPlaceholder: "",
        numbers: numberBoxes(line, state),
        widgets: widgetBoxes(line, state),
        rendered: line.raw,
      };
    }
    const polarity = line.polarity || { kind: "omit", flipped: "", hint: "omit" };
    const numbers = numberBoxes(line, state);
    const widgets = widgetBoxes(line, state);
    const values = (state && state.values) || {};
    if (on) {
      // With inline widgets the label follows what was typed or picked
      // ("total times 6", "c/o left ear tinnitus").
      const liveLabel = widgets.length
        ? renderSegments(line.segments, values).replace(/\s+/g, " ").trim()
        : preview;
      const flippedNow = polarity.kind === "positive" || polarity.kind === "negative" ? liveFlipped(line, state) : "";
      return {
        kind: polarity.kind,
        label: liveLabel,
        hint: polarity.kind === "omit"
          ? (polarity.detailsMode === "vital" ? (polarity.hint || "") : "")
          : (flippedNow ? "untick: " + flippedNow : (polarity.hint || "")),
        showDetails: false,
        detailsPlaceholder: "",
        numbers,
        widgets,
        rendered: line.raw,
      };
    }
    if (polarity.kind === "positive") {
      const flipped = liveFlipped(line, state);
      return {
        kind: "positive",
        label: flipped,
        hint: widgets.length ? "written as negative; edit a box to put it back" : "written as negative",
        showDetails: false,
        detailsPlaceholder: "",
        numbers,
        widgets,
        rendered: flipped,
      };
    }
    if (polarity.kind === "negative") {
      const rendered = applyDetails(liveFlipped(line, state), details);
      return {
        kind: "negative",
        label: rendered,
        hint: "add details",
        showDetails: true,
        detailsPlaceholder: "e.g. x 2 days, 38.5",
        numbers,
        widgets,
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
    if (polarity.detailsMode) {
      const typed = omitDetailsRendered(polarity, details);
      const vital = polarity.detailsMode === "vital";
      return {
        kind: "omit",
        label: typed || preview,
        hint: typed
          ? (vital ? "written with the value you typed" : "written from your details")
          : (vital ? "type a value, or leave blank to omit" : "omit, or type details"),
        showDetails: true,
        detailsPlaceholder: vital
          ? (polarity.detailsPlaceholder || "e.g. 38.2")
          : (polarity.detailsMode === "label" ? "details, e.g. Bali, 3 days ago" : "type what to write instead"),
        detailsKind: vital ? "vital" : "text",
        detailsCap: vital ? (polarity.label || polarity.detailsStem || "") : "",
        numbers,
        widgets,
        rendered: typed,
      };
    }
    return {
      kind: "omit",
      label: preview,
      hint: widgets.length ? "omit; edit a box to include it" : "omit",
      showDetails: false,
      detailsPlaceholder: "",
      numbers,
      widgets,
      rendered: null,
    };
  }

  // Every inline widget of an item line (number, freq, pick, yn), in
  // reading order, with its current value.
  function widgetBoxes(line, state) {
    if (line.type !== "item") return [];
    const out = [];
    for (const s of line.segments) {
      if (s.type === "field" && INLINE_KINDS[s.kind]) {
        const v = state && state.values ? state.values[s.id] : undefined;
        out.push({
          id: s.id,
          kind: s.kind,
          label: s.label,
          original: s.blankRaw,
          value: v == null ? s.prefill : v,
          options: s.options ? s.options.slice() : null,
        });
      }
    }
    return out;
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
  // Round 4: the same applies to every box on a positive or omit line
  // (durations, blanks, pickers, Y/N), but never to denials, allergy or
  // PMHx lines, whose untick has its own meaning.
  function setFieldValue(parsed, state, fieldId, value) {
    if (!state.values) state.values = {};
    state.values[fieldId] = value == null ? "" : String(value);
    const trimmed = state.values[fieldId].trim();
    if (!trimmed) return { ticked: false };
    for (const line of parsed.lines) {
      if (line.type !== "item") continue;
      const seg = line.segments.find((s) => s.type === "field" && s.id === fieldId);
      if (!seg) continue;
      const kind = line.polarity ? line.polarity.kind : "omit";
      const vitalUntick = line.polarity && line.polarity.detailsMode === "vital";
      if ((kind === "positive" || kind === "omit") && !vitalUntick && state.included[line.id] === false) {
        state.included[line.id] = true;
        return { ticked: true, lineId: line.id };
      }
      break;
    }
    return { ticked: false };
  }

  // Lines whose own boxes stay usable while unticked (typing re-ticks).
  function fieldsLiveWhenUnticked(line) {
    const kind = line && line.polarity ? line.polarity.kind : "omit";
    if (line && line.polarity && line.polarity.detailsMode === "vital") return false;
    return line && line.type === "item" && (kind === "positive" || kind === "omit");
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

  const VITAL_LABELS = ["BP", "HR", "Temp", "SpO2", "BMI", "Height", "Weight", "Tmax", "T", "Temperature", "RR"];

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

  // Lines that always stay in the note: teleconsult opening, red-flag
  // advice, and the limits-of-teleconsult closing. Matched by a folded
  // prefix so trailing spaces, punctuation, "Patient's" vs "Patients",
  // and "Current Location at home / confirmed" do not matter. Other "red flags" wording ("no red flags", "given
  // red flag advice") is left alone.
  const FIXED_PREFIXES = [
    "photo identity verified",
    "patients current location confirmed",
    "current location",
    "teleconsult started",
    "red flags and return advice given",
    "limits of teleconsult explained",
  ];

  function foldLineText(s) {
    return String(s || "")
      .toLowerCase()
      .replace(/['\u2018\u2019\u201b\u2032`]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  function isFixedLine(text) {
    const key = foldLineText(text);
    if (!key) return false;
    for (const prefix of FIXED_PREFIXES) {
      if (key === prefix || key.startsWith(prefix + " ")) return true;
    }
    return false;
  }

  function ensureFixedIncluded(parsed, state) {
    if (!parsed || !state || !state.included) return state;
    for (const line of parsed.lines) {
      if (line.fixed) state.included[line.id] = true;
    }
    return state;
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

    // "Pain score /10" is a score blank, not a "no pain score /10" symptom.
    if (!segments.some((s) => s.type === "field")) {
      const pain = body.match(/^(\s*Pain\s*(?:score|scale))(\s*)(\/\s*10)\s*$/i);
      if (pain) {
        segments = [
          { type: "text", text: pain[1] + (pain[2] || " ") },
          {
            type: "field",
            id: nextId("f"),
            kind: "text",
            label: pain[1].trim(),
            blankRaw: "",
            prefill: "",
            vital: true,
            joinPad: "",
          },
          { type: "text", text: pain[3] },
        ];
      }
    }

    // Bare count lines ("-total times", "times") get a blank after the label.
    if (!segments.some((s) => s.type === "field")) {
      const bare = body.match(/^(\s*(?:total\s+)?times)(\s*:?\s*)$/i);
      if (bare) {
        segments = [
          { type: "text", text: bare[1] },
          { type: "field", id: nextId("f"), kind: "text", label: "times", blankRaw: "", prefill: "", vital: true, joinPad: " " },
        ];
        if (bare[2]) segments.push({ type: "text", text: bare[2] });
      }
    }

    const polarity = classifyPolarity(body);
    // Allergy and PMHx lines carry no quantity to type; their untick has
    // a free-text box. Denials get number / time boxes only (round 4).
    if (polarity.kind !== "allergy" && polarity.kind !== "pmhx") {
      const denial = polarity.kind === "negative";
      segments = widgetizeSegments(segments, {
        med: !denial && isMedLine(body),
        picks: !denial,
        or: !denial && orLineAllowed(body),
        yn: !denial && /:\s*Y\s*\/\s*N\s*$/i.test(body),
      });
    }

    const fixed = isFixedLine(body);
    return {
      type: "item",
      index,
      raw,
      id: lineId,
      includable: true,
      fixed,
      bullet,
      body,
      segments,
      polarity,
    };
  }

  // Split the plain-text segments of an item line around quantity
  // numbers, turning each into a "number" field whose prefill is the
  // number already in the template.
  function widgetizeSegments(segments, ctx) {
    const out = [];
    let budget = ctx.med ? 5 : MAX_NUMBERS_PER_LINE;
    for (const seg of segments) {
      if (seg.type !== "text" || budget <= 0) {
        out.push(seg);
        continue;
      }
      const tokens = findWidgetTokens(seg.text, ctx).slice(0, budget);
      budget -= tokens.length;
      if (!tokens.length) {
        out.push(seg);
        continue;
      }
      let cursor = 0;
      for (const tok of tokens) {
        if (tok.start > cursor) out.push({ type: "text", text: seg.text.slice(cursor, tok.start) });
        const field = {
          type: "field",
          id: nextId("f"),
          kind: tok.kind || "number",
          label: tok.cap,
          blankRaw: tok.raw,
          prefill: tok.kind === "pick" || tok.kind === "yn" ? "" : tok.raw,
        };
        if (tok.options) field.options = tok.options.slice();
        if (tok.kind === "freq") {
          const known = FREQ_OPTIONS.find((o) => o.toLowerCase() === tok.raw.toLowerCase());
          field.options = known ? FREQ_OPTIONS.slice() : [tok.raw].concat(FREQ_OPTIONS);
        }
        if (tok.clock) field.clock = true;
        out.push(field);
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
    const st = { included, values, options, details: {} };
    return ensureFixedIncluded(parsed, st);
  }

  function fieldReplacement(segment, value) {
    const v = value == null ? "" : String(value);
    const trimmed = v.trim();
    if (segment.kind === "number") return trimmed || segment.blankRaw;
    if (segment.kind === "freq") {
      if (!trimmed || trimmed.toLowerCase() === segment.blankRaw.toLowerCase()) return segment.blankRaw;
      // Keep the template's own style: "tds" stays lower case.
      const lower = segment.blankRaw === segment.blankRaw.toLowerCase();
      return lower || /^nocte$/i.test(trimmed) ? trimmed.toLowerCase() : trimmed.toUpperCase();
    }
    if (segment.kind === "pick") {
      return segment.options && segment.options.indexOf(trimmed) !== -1 ? trimmed : segment.blankRaw;
    }
    if (segment.kind === "yn") {
      return trimmed === "yes" || trimmed === "no" ? trimmed : segment.blankRaw;
    }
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
      return (segment.joinPad != null ? segment.joinPad : " ") + trimmed;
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
    if (s.kind === "freq" && v.toLowerCase() === s.blankRaw.toLowerCase()) return false;
    if (s.kind === "pick" && (!s.options || s.options.indexOf(v) === -1)) return false;
    if (s.kind === "yn" && v !== "yes" && v !== "no") return false;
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
    if (line.includable && !line.fixed && state.included[line.id] === false) {
      if (line.type === "item" && line.polarity && (line.polarity.kind !== "omit" || line.polarity.detailsMode)) {
        const r = describeLine(line, state).rendered;
        if (r == null) return null;
        // Typed-details omit lines keep their dash bullet.
        return line.polarity.kind === "omit" ? line.bullet + r : r;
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
      if (line.includable && !line.fixed && state.included[line.id] === false) {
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
    ensureFixedIncluded(parsed, st);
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
    let widgetFields = 0;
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
      else if (f.kind === "freq" || f.kind === "pick" || f.kind === "yn") widgetFields += 1;
      else textFields += 1;
    }
    return { textFields, durationFields, numberFields, widgetFields, lineChecks, choiceLines, choiceOptions, headings };
  }

  // True when the default render of a body equals the original with
  // newlines normalised. Used in tests and the live-corpus check.
  function roundTrips(body) {
    const parsed = parseTemplate(body);
    const rendered = renderTemplate(parsed, defaultState(parsed));
    const normalised = String(body == null ? "" : body).replace(/\r\n|\r/g, "\n").replace(/\n+$/, "");
    return rendered === normalised;
  }

  // --- Dictation matcher (round 6) -----------------------------------
  // Pure, on-device keyword matching of text typed by the device's own
  // dictation (Mac Fn-Fn, iPhone keyboard mic, Win+H). No network, no
  // speech API, nothing stored. Given the parsed template and the
  // current panel state it returns a NEW state plus a list of changes.
  // It only touches fields it has evidence for, and leaves a field alone
  // when the dictation contradicts itself ("fever yesterday but not
  // today") or is unsure ("not sure got fever or not").

  const NUMBER_WORDS = {
    zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
    ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
    seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
    sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
  };
  const TENS = { twenty: 1, thirty: 1, forty: 1, fifty: 1, sixty: 1, seventy: 1, eighty: 1, ninety: 1 };

  // Singlish / spoken particles that carry no clinical meaning. They are
  // removed before matching so "no fever leh" reads as "no fever".
  const PARTICLE_RE = /\b(?:lah|lar|leh|lor|loh|meh|mah|sia|hor|liao|already|ah|eh|wor|one lah)\b/g;
  // Fillers that are not clinical evidence on their own.
  const FILLER_RE = /\b(?:jialat|cannot tahan|can't tahan|cant tahan|tahan|heaty|very|quite|abit|a bit|bit|so|really|damn|super|like that|also)\b/g;

  function wordsToNumbers(text) {
    // "thirty eight point two" -> "38.2", "three times" -> "3 times",
    // "38 point 2" -> "38.2", "a hundred and twenty over eighty" ->
    // "120 over 80".
    const toks = text.split(/([a-z]+)/).filter((x) => x !== "");
    const out = [];
    let i = 0;
    function readNum(k) {
      // returns [value, nextIndex] reading word numbers from toks[k]
      let total = null;
      let cur = 0;
      let j = k;
      let consumed = false;
      while (j < toks.length) {
        const w = toks[j];
        if (/^[ \t-]+$/.test(w)) { j += 1; continue; }
        const lw = w.toLowerCase();
        if (lw in NUMBER_WORDS) {
          const v = NUMBER_WORDS[lw];
          if (v === 100) cur = (cur || 1) * 100;
          else if (TENS[lw] && cur % 100 !== 0) break;
          else cur += v;
          consumed = true;
          j += 1;
          // "twenty" may be followed by "one".."nine"
          continue;
        }
        if (lw === "and" && consumed && cur >= 100) { j += 1; continue; }
        break;
      }
      if (!consumed) return null;
      total = cur;
      // trim trailing whitespace consumed
      while (j > k && /^[ \t-]+$/.test(toks[j - 1])) j -= 1;
      return [total, j];
    }
    while (i < toks.length) {
      const w = toks[i];
      const lw = w.toLowerCase();
      if (lw in NUMBER_WORDS && !(lw === "one" && /^\s*(?:of|day|more|side)\b/i.test(toks.slice(i + 1).join("")) && false)) {
        const r = readNum(i);
        if (r) {
          out.push(String(r[0]));
          i = r[1];
          continue;
        }
      }
      out.push(w);
      i += 1;
    }
    return out.join("")
      .replace(/\b(\d+)\s+point\s+(\d+)\b/g, "$1.$2")
      .replace(/\b(\d+)\s*(?:over|on)\s*(\d+)\b/g, (m, a, b) => (Number(a) >= 60 && Number(a) <= 260 && Number(b) >= 30 && Number(b) <= 160 ? a + "/" + b : m));
  }

  function normalizeDictation(text) {
    let t = String(text || "").toLowerCase();
    t = t.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"');
    t = t.replace(/\btwice\b/g, "2 times").replace(/\bthrice\b/g, "3 times");
    t = t.replace(/\bonce\b(?!\s+(?:a|per)\s+day|\s+daily)/g, "1 time");
    t = wordsToNumbers(t);
    // Question particles ("fever ah?", "got fever ar?") become a "?" so the
    // Q&A reader sees a question; then "a bit" / "little bit" read as a yes.
    t = t.replace(/\b(?:ah|ar)\b(?=\s*\?|\s+(?:yes|yeah|ya|yah|yep|yup|no|nope|nah|got|never|not|nothing|can|a bit|a little|little)\b)/g, " ? ");
    t = t.replace(/\bnot (?:a bit|a little|at all)\b/g, " no ")
      .replace(/\b(?:a little bit of|a little of|a bit of|little bit of)\b/g, " ")
      .replace(/\b(?:a little bit|little bit|a bit|abit|a little)\b/g, " yes ");
    t = t.replace(PARTICLE_RE, " ").replace(FILLER_RE, " ");
    t = t.replace(/\bdegrees?\b|\bdeg\b|°c?/g, " ");
    t = t.replace(/[ \t]+/g, " ");
    return t;
  }

  // Clauses: sentence breaks, "but"/"however"/"though"/"except". Commas
  // stay inside a clause; negation scope across a comma is decided per
  // mention (see mentionPolarity).
  function splitClauses(t) {
    return t
      .split(/(?:[.;!?\n]+(?=\s|$))|\n|\b(?:but|however|though|although|except|whereas)\b/)
      .map((c) => c.trim())
      .filter(Boolean);
  }

  // concept -> dictation phrases (regex sources), line terms (template
  // lines), inverse line terms (a line asserting the concept is ABSENT,
  // e.g. "able to tolerate orally"), and absent phrases (dictation that
  // means the concept is absent, e.g. "eating ok").
  const CONCEPTS = [
    { id: "fever", say: ["fever(?:ish)?", "feverish", "febrile", "high temp(?:erature)?", "hot hot", "warm body", "body hot"], line: /\bfever|\bpyrexi|\bfebrile\b/i },
    { id: "chills", say: ["chills?", "rigou?rs?", "shivering", "cold sweat"], line: /\bchills?|\brigou?rs?/i },
    { id: "cough", say: ["cough(?:ing)?", "coughs"], line: /\bcough/i },
    { id: "phlegm", say: ["phlegm", "sputum", "kahak", "chesty cough", "productive cough"], absent: ["dry cough", "no phlegm cough"], line: /phlegm|sputum|productive/i, inverseLine: /^\s*dry(?:\s+cough)?\s*\.?\s*$/i },
    { id: "soreThroat", say: ["sore throat", "sorethroat", "throat (?:pain|painful|sore|itchy|itch|scratchy)", "itchy throat", "painful throat", "pain(?:ful)? (?:on|when) swallow(?:ing)?"], line: /sore throat|sorethroat|\bST\b|throat pain|odynophagia/ },
    { id: "runnyNose", say: ["runny nose", "running nose", "rhinorrh?o?ea", "nose running", "flu", "nasal discharge", "sniffles?"], line: /runny nose|rhinorrh|\bRN\b|nasal discharge/ },
    { id: "blockedNose", say: ["blocked nose", "stuffy nose", "nose blocked", "nose block", "nasal congestion", "congested nose"], line: /blocked nose|nose block|nasal congestion|stuffy nose|\bBN\b/ },
    { id: "nausea", say: ["nausea", "nauseous", "nauseated", "want to vomit", "feel like vomiting", "feel like vomit"], line: /nause/i },
    { id: "vomiting", say: ["vomit(?:ing|ed|s)?", "threw up", "throw(?:ing)? up", "throwing up", "puk(?:e|ed|ing)"], line: /vomit/i },
    { id: "diarrhoea", say: ["diarrh?o?ea", "lao sai", "lau sai", "laosai", "lausai", "lao sigh", "lau sigh", "lousy sai", "lousy(?=\\s+(?:\\d|since|for|x\\b|times?|stool))", "loose stools?", "loose motions?", "watery stools?", "stomach run(?:ning)?", "running stomach", "runny stools?"], line: /diarrh|loose stool|watery stool/i },
    { id: "abdoPain", say: ["abd(?:o|ominal)? pain", "abdominal discomfort", "tummy (?:pain|ache|painful|discomfort)", "stomach (?:pain|ache|painful|discomfort|cramps?)", "stomachache", "tummyache", "stomach jialat", "tummy jialat", "gastric pain", "stomach not (?:ok|good|comfortable)", "epigastric pain", "belly pain", "cramps?"], line: /abd(?:o|omen|ominal)?\.? (?:pain|discomfort)|abdominal discomfort|tummy|stomach pain|epigastric pain|central abdominal|gastric pain/i },
    { id: "bloodStool", say: ["blood in (?:the )?stools?", "bloody stools?", "bloody diarrh?o?ea", "pr bleed(?:ing)?", "blood when (?:pass|passing) motion", "black stools?", "melaena", "melena"], line: /\bPR bleed|blood in stool|bloody stool|haematochezia|hematochezia|mela?ena/i },
    { id: "headache", say: ["headaches?", "head pain", "head (?:very )?pain"], line: /headache/i },
    { id: "giddiness", say: ["giddy", "giddiness", "dizzy", "dizziness", "head spin(?:ning)?", "head pusing", "pusing", "lightheaded", "light headed"], line: /giddi|dizz/i },
    { id: "syncope", say: ["pengsan", "peng san", "pen san", "pang san", "fainted", "faint(?:ing)?", "black(?:ed)? out", "passed out", "syncope", "lost consciousness"], line: /syncope|\bfaint|\bLOC\b|loss of consciousness|blackout/i },
    { id: "bodyAche", say: ["body (?:ache|aches|pain|pains|sore|aching)", "myalgia", "muscle (?:ache|aches|pain)", "aching all over"], line: /body ache|myalgia|body pain|muscle ache/i },
    { id: "breathless", say: ["breathless(?:ness)?", "short(?:ness)? of breath", "sob", "cannot breathe(?: properly)?", "can't breathe(?: properly)?", "cant breathe(?: properly)?", "difficulty breathing", "chesty", "breathing difficult(?:y)?", "chest tight(?:ness)?"], line: /\bSOB\b|breathless|shortness of breath|dyspn|breathing difficult/i },
    { id: "chestPain", say: ["chest pain", "chest painful", "pain (?:in|on) (?:the )?chest"], line: /chest pain/i },
    { id: "rash", say: ["rash(?:es)?", "red spots"], line: /\brash/i },
    { id: "itch", say: ["itch(?:y|ing|iness)?"], line: /\bitch|prurit/i },
    { id: "poorIntake", say: ["cannot eat", "can't eat", "cant eat", "no appetite", "poor appetite", "loss of appetite", "lost appetite", "not eating", "don't feel like eating", "dont feel like eating", "eat (?:very )?little", "poor oral intake", "cannot keep (?:food|anything) down"], absent: ["eating (?:well|ok|okay|fine|normal(?:ly)?)", "can eat", "appetite (?:ok|okay|good|normal|fine)", "tolerating (?:well|orally|oral(?:ly)?)", "drinking (?:well|ok|okay)"], line: /\bappetite|\bLOA\b|oral intake/i, inverseLine: /able to tolerate|tolerat(?:e|ing) (?:well )?oral|tolerat(?:e|ing) well|eating well|appetite (?:ok|good|normal)/i },
    { id: "insomnia", say: ["cannot sleep", "can't sleep", "cant sleep", "insomnia", "trouble sleeping", "poor sleep", "not sleeping"], absent: ["sleeping (?:well|ok|okay|fine)", "can sleep"], line: /insomnia|\bsleep/i, inverseLine: /sleeping well|sleep (?:ok|well|normal)/i },
    { id: "fatigue", say: ["tired(?:ness)?", "lethargic", "lethargy", "fatigue", "no energy", "weak(?:ness)?"], line: /lethargy|lethargic|fatigue|tired/i },
    { id: "constipation", say: ["constipat(?:ed|ion)", "cannot pass motion", "can't pass motion", "hard stools?"], line: /constipat/i },
    { id: "dysuria", say: ["dysuria", "pain(?:ful)? (?:when|on) (?:pee|peeing|urinat(?:e|ing))", "burning (?:when|on) (?:pee|peeing|urinat(?:e|ing))", "pain passing urine", "pee pain", "pain pee", "urine pain", "uti", "urine infection"], line: /dysuria|\buti\b|urinary tract infection|cystitis/i },
    { id: "wheeze", say: ["wheez(?:e|y|ing)"], line: /wheez/i },
    { id: "earPain", say: ["ear (?:pain|ache|painful)", "earache"], line: /ear pain|otalgia|earache/i },
    { id: "heartburn", say: ["heartburn", "acid reflux", "gord", "gerd", "reflux"], line: /heartburn|acid reflux|\bGORD\b|\bGERD\b|\breflux\b|dyspepsia/i },
    { id: "gout", say: ["gout", "gouty", "podagra", "big toe pain"], line: /\bgout(?:y)?\b|podagra/i },
    { id: "eczema", say: ["eczema", "atopic dermatitis"], line: /eczema|atopic dermatitis/i },
    { id: "urineFreq", say: ["urinary frequency", "peeing often", "peeing a lot", "urine many times", "passing urine often"], line: /urinary frequency|frequency of urine|peeing often/i },
  ];
  for (const c of CONCEPTS) {
    c.sayRe = new RegExp("\\b(?:" + c.say.join("|") + ")\\b", "g");
    c.absentRe = c.absent ? new RegExp("\\b(?:" + c.absent.join("|") + ")\\b", "g") : null;
  }

  // Multi-word cues first so "no have" / "never have" are one cue and the
  // "have" inside them is not read as a presence word.
  const NEG_CUE_RE = /\b(?:don't have|dont have|dun have|do not have|never have|never had|no have|didn't have|didnt have|did not have|doesn't have|does not have|negative for|no more|didn't|didnt|did not|doesn't|doesnt|does not|denies|denied|deny|without|nothing|neither|never|none|nil|nor|not|no)\b/g;
  const POS_CUE_RE = /\b(?:got|have|has|having|had|still|with|complain(?:s|ing)? of|c\/o|a\/w|now got|also)\b/g;
  const UNSURE_RE = /\b(?:not sure|unsure|maybe|don't know|dont know|dunno|or not|unclear|cannot remember|can't remember)\b/;
  const RESOLVED_RE = /\b(?:ok now|now ok|okay now|now okay|recovered|resolved|gone|no more|better now|now better|settled|stopped)\b/;

  function findMentions(clause) {
    const out = [];
    for (const c of CONCEPTS) {
      c.sayRe.lastIndex = 0;
      let m;
      while ((m = c.sayRe.exec(clause)) !== null) {
        out.push({ concept: c.id, start: m.index, end: m.index + m[0].length, text: m[0], absentPhrase: false });
      }
      if (c.absentRe) {
        c.absentRe.lastIndex = 0;
        while ((m = c.absentRe.exec(clause)) !== null) {
          out.push({ concept: c.id, start: m.index, end: m.index + m[0].length, text: m[0], absentPhrase: true });
        }
      }
    }
    // Drop a mention fully inside a longer one ("cough" inside "chesty cough").
    out.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
    const kept = [];
    for (const m of out) {
      if (kept.some((k) => m.start >= k.start && m.end <= k.end && !(m.concept !== k.concept && k.concept === "phlegm" && m.concept === "cough"))) continue;
      kept.push(m);
    }
    return kept;
  }

  // Polarity of one mention: negated if a negation cue sits before it in
  // the same clause with no presence cue in between, and the scope has
  // not been broken by a comma that starts a new finding with a number.
  function mentionPolarity(clause, mention) {
    if (mention.absentPhrase) return -1;
    const before = clause.slice(0, mention.start);
    // A negation word inside the phrase itself ("no appetite", "cannot eat")
    // is part of the symptom, not a denial.
    let lastNeg = -1;
    NEG_CUE_RE.lastIndex = 0;
    let m;
    while ((m = NEG_CUE_RE.exec(before)) !== null) lastNeg = m.index + m[0].length;
    if (lastNeg < 0) return 1;
    const between = before.slice(lastNeg);
    POS_CUE_RE.lastIndex = 0;
    if (POS_CUE_RE.test(between)) return 1;
    // "no fever, vomit 3 times": a comma followed by a finding that carries
    // a number or is long ends the denial's scope.
    const parts = between.split(",");
    for (let k = 1; k < parts.length; k++) {
      const seg = k === parts.length - 1 ? parts[k] + clause.slice(mention.start).split(",")[0] : parts[k];
      if (/\d/.test(seg) || wordCount(seg) > 4) return 1;
    }
    return -1;
  }

  // "but not today", "now ok already", "no more": a clause made only of
  // denial / time / recovery words reverses the clause before it.
  const REVERSAL_WORDS = /\b(?:no|not|nil|never|none|more|anymore|any|today|now|tonight|this|morning|afternoon|evening|night|since|then|after|that|it|is|was|ok|okay|fine|better|well|recovered|resolved|gone|settled|stopped|the|and|already|yet|still|same|day|week|last|yesterday|have|has|had|got|dont|don't|didn't|did)\b/g;
  function isBareReversal(clause) {
    const rest = clause.replace(REVERSAL_WORDS, " ").replace(/[^a-z0-9]+/g, "");
    if (rest) return false;
    NEG_CUE_RE.lastIndex = 0;
    return NEG_CUE_RE.test(clause) || RESOLVED_RE.test(clause) || /\b(?:ok|okay|fine|better)\b/.test(clause);
  }

  function parseDurationIn(clause) {
    let m = clause.match(/\b(\d+(?:\.\d+)?)\s*(days?|d|weeks?|wks?|months?|mths?)\b(?:\s*ago)?/);
    if (m) {
      const n = Number(m[1]);
      const u = /^w/.test(m[2]) ? "w" : /^m/.test(m[2]) ? "m" : "d";
      return { n, unit: u };
    }
    if (/\bday before yesterday\b/.test(clause)) return { n: 2, unit: "d" };
    if (/\b(?:since )?(?:yesterday|last night|ytd)\b/.test(clause)) return { n: 1, unit: "d" };
    return null;
  }

  // "MC for 2 days", "2 days MC", "medical certificate 2", "mc 2".
  function parseMcDays(text) {
    const t = String(text || "");
    let m = t.match(/\b(?:mc|medical certificate|sick leave)\s*(?:for|of|x)?\s*(\d+)\s*(?:days?|d)?\b/);
    if (m) return m[1];
    m = t.match(/\b(\d+)\s*(?:days?|d)\s*(?:of\s+)?(?:mc|medical certificate|sick leave)\b/);
    if (m) return m[1];
    return null;
  }

  function durationFor(unit, dur) {
    if (!dur) return null;
    const days = dur.unit === "d" ? dur.n : dur.unit === "w" ? dur.n * 7 : dur.n * 30;
    if (unit === "7") return dur.unit === "d" ? String(dur.n) : dur.unit === "w" ? String(dur.n * 7) : null;
    if (unit === "52") return dur.unit === "w" ? String(dur.n) : dur.unit === "d" && days % 7 === 0 ? String(days / 7) : null;
    if (unit === "12") return dur.unit === "m" ? String(dur.n) : null;
    return null;
  }

  // Counts: "vomit 3 times", "lao sai 5 times", "x3", "3 episodes".
  function countsIn(clause) {
    const out = [];
    const re = /\b(\d+)\s*(?:times?|episodes?|bouts?|x\b)(?!\s+(?:a|per)\s+day)(?!\s+daily)|\bx\s*(\d+)\b(?!\s*(?:days?|weeks?|\/))/g;
    let m;
    while ((m = re.exec(clause)) !== null) out.push({ n: m[1] || m[2], at: m.index });
    return out;
  }

  function parseVitals(t) {
    const v = {};
    let m = t.match(/\b(?:t\s*max|tmax|max(?:imum)? temp(?:erature)?|highest(?: temp(?:erature)?)?|fever (?:up to|of|until))\s*(?:is|was|of|:|up to)?\s*(3[4-9](?:\.\d)?|4[0-2](?:\.\d)?)\b/);
    if (m) v.tmax = m[1];
    m = t.match(/\b(?:temp(?:erature)?|t)\s*(?:is|was|of|:|now)?\s*(3[4-9](?:\.\d)?|4[0-2](?:\.\d)?)\b/);
    if (m) v.temp = m[1];
    else {
      m = t.match(/\bfever\s*(?:of|is|was)?\s*(3[7-9](?:\.\d)?|4[0-2](?:\.\d)?)\b/);
      if (m && !v.tmax) v.temp = m[1];
    }
    m = t.match(/\b(?:bp|blood pressure)\s*(?:is|was|of|:)?\s*(\d{2,3})\s*\/\s*(\d{2,3})\b/);
    if (m) v.bp = m[1] + "/" + m[2];
    if (!v.bp) {
      m = t.match(/\b(?:bp|blood pressure)\s*(?:is|was|of|:)?\s*(\d{2,3})\s+(\d{2,3})\b/);
      if (m && Number(m[1]) >= 60 && Number(m[1]) <= 260 && Number(m[2]) >= 30 && Number(m[2]) <= 160) v.bp = m[1] + "/" + m[2];
    }
    m = t.match(/\b(?:hr|heart rate|pulse(?: rate)?)\s*(?:is|was|of|:)?\s*(\d{2,3})\b/);
    if (m) v.hr = m[1];
    m = t.match(/\b(?:spo2|sp o2|o2 sat|oxygen sat|sats?|saturation|oxygen(?: level)?|o2)\s*(?:is|was|of|:)?\s*(\d{2,3})\s*%?/);
    if (m && Number(m[1]) <= 100) v.spo2 = m[1];
    m = t.match(/\b(?:rr|resp(?:iratory)? rate)\s*(?:is|was|of|:)?\s*(\d{1,2})\b/);
    if (m) v.rr = m[1];
    m = t.match(/\bpain (?:score|scale)\s*(?:is|was|of|:)?\s*(\d{1,2})\b/);
    if (m && Number(m[1]) <= 10) v.pain = m[1];
    return v;
  }

  function cleanListText(s) {
    return String(s || "")
      .replace(/\b(?:and|also|only)\s*$/g, "")
      .replace(/^\s*(?:to|of|is|was|the)\s+/g, "")
      .replace(/[.,;\s]+$/g, "")
      .replace(/^[.,;\s]+/g, "")
      .trim();
  }

  function parseAllergy(t) {
    if (/\b(?:no known drug allerg(?:y|ies)|no drug allerg(?:y|ies)|no allerg(?:y|ies)|nkda|nka|not allergic to (?:any|anything)|no known allerg(?:y|ies)|don't have (?:any )?allerg(?:y|ies)|dont have (?:any )?allerg(?:y|ies)|never have allerg(?:y|ies)|no have allerg(?:y|ies))\b/.test(t)) {
      return { none: true };
    }
    const items = [];
    const re = /\b(?:allergic to|allergy to|allergies to|allergy is|allergic is)\s+([a-z0-9 ,\/-]+?)(?=[.;\n]|\s+(?:but|and got|got|no|since|for)\b|$)/g;
    let m;
    while ((m = re.exec(t)) !== null) {
      const s = cleanListText(m[1]);
      if (s && !/^(?:any|anything|nothing)$/.test(s)) items.push(s);
    }
    const re2 = /\b([a-z]{4,}(?: [a-z]{4,})?) allergy\b/g;
    while ((m = re2.exec(t)) !== null) {
      const s = m[1].replace(/^(?:drug|food|known|got|has|have|no)\s+/, "").trim();
      if (s && !/^(?:drug|food|known|any|skin|nasal|dust)$/.test(s) && !items.includes(s)) items.push(s);
    }
    return items.length ? { items } : null;
  }

  function parsePmhx(t) {
    if (/\b(?:no (?:past )?medical (?:history|problems?|conditions?|illness(?:es)?)|no pmhx?|no chronic (?:illness(?:es)?|disease|conditions?|medical problems?)|no medical background|no history of (?:any )?(?:illness|medical problems?)|healthy (?:otherwise|person)|otherwise healthy|no past history)\b/.test(t)) {
      return { none: true };
    }
    const items = [];
    const re = /\b(?<!family )(?<!travel )(?<!contact )(?:past medical history of|past history of|history of|hx of|known (?:case of|history of)?|background of|pmhx(?: of| is)?|got history of)\s+([a-z0-9 ,\/-]+?)(?=[.;\n]|\s+(?:but|no|since|for|on|and got|got)\b|$)/g;
    let m;
    while ((m = re.exec(t)) !== null) {
      const pre = t.slice(Math.max(0, m.index - 10), m.index);
      if (/\b(?:no|nil|denies|never)\s*$/.test(pre)) continue;
      const s = cleanListText(m[1]);
      if (s && !/^(?:any|anything|nothing|similar|this)$/.test(s)) items.push(s);
    }
    return items.length ? { items } : null;
  }

  const FREQ_PHRASES = [
    [/\b(?:four times (?:a|per) day|4 times (?:a|per) day|qds|qid|4 times daily)\b/, "QDS"],
    [/\b(?:three times (?:a|per) day|3 times (?:a|per) day|tds|tid|3 times daily)\b/, "TDS"],
    [/\b(?:twice (?:a|per) day|2 times (?:a|per) day|two times (?:a|per) day|twice daily|bd|bid|2 times daily|morning and night)\b/, "BD"],
    [/\bnocte\b/, "nocte"],
    [/\b(?:at night|every night|night time|nighttime|before (?:bed|sleep)|bedtime|nightly|on)\b/, "ON"],
    [/\b(?:in the morning|every morning|om)\b/, "OM"],
    [/\b(?:once (?:a|per) day|1 time (?:a|per) day|once daily|daily|every day|od)\b/, "OD"],
    [/\b(?:as needed|when needed|when necessary|if needed|when required|prn)\b/, "PRN"],
  ];

  const MED_STOP = /^(?:oral|ora|topical|tabs?|tablets?|caps?|capsules?|syrup|cream|ointment|gel|drops?|drop|spray|patch|plaster|empirical|antibiotics?|antibiotic|steroids?|antifungal|antihistamines?|paste|solution|suspension|lotion|nasal|eye|ear|both|eyes|vials?|sachets?|puffs?|inhaler|then|with|and|for|each|daily|limit|before|after|hours?|weeks?|days?|sleep|best|max|not|exceeding|to|in)$/;
  // Drug names on a medication line: words before the first number plus
  // names in brackets ("zopiclone (imovane)").
  function medAliases(body) {
    const t = String(body || "").toLowerCase();
    const aliases = new Set();
    const paren = t.match(/\(([a-z][a-z \-]{3,})\)/g) || [];
    for (const p of paren) {
      for (const w of p.replace(/[()]/g, "").split(/\s+/)) if (w.length >= 4 && !MED_STOP.test(w)) aliases.add(w);
    }
    const head = t.replace(/\([^)]*\)/g, " ").split(/\d/)[0];
    for (const w of head.match(/[a-z][a-z\-]{3,}/g) || []) if (!MED_STOP.test(w)) aliases.add(w);
    return Array.from(aliases);
  }

  const GENERAL_PMHX_RE = /^(?:pmhx?|pmh|past medical history|past hx|medical history)\s*[:\-]?\s*(?:nil|none|nad|-|nil significant|no significant)?\.?$|^(?:no|nil)\s+(?:significant\s+)?(?:pmhx?|pmh|past medical history|medical history)\.?$/i;
  function joinItems(items) {
    return items.join(", ").replace(/\s+and\s+/g, ", ").replace(/\s*,\s*,?\s*/g, ", ");
  }

  // Template lines grouped by section, so history keywords do not tick
  // or untick exam / plan / advice lines.
  const PLAN_HEADINGS = /^(?:imp|impression|plan|plans|advice|dx|diagnosis)$/;
  const EXAM_HEADINGS = /^(?:o\/e|oe|on examination|exam|examination)$/;

  function lineSections(parsed) {
    let section = "hx";
    const map = {};
    for (const line of parsed.lines) {
      if (line.type === "heading") {
        const h = line.heading;
        if (PLAN_HEADINGS.test(h)) section = "plan";
        else if (EXAM_HEADINGS.test(h)) section = "exam";
        else section = "hx";
        continue;
      }
      if (line.id) map[line.id] = section;
    }
    return map;
  }

  function lineConcepts(line) {
    const body = String(line.body || "");
    const out = [];
    for (const c of CONCEPTS) {
      if (c.line.test(body) || (c.inverseLine && c.inverseLine.test(body))) out.push(c.id);
    }
    // "no abdo pain" mentions "pain" but not the other pain concepts.
    return out;
  }

  function lineAssertsAbsence(line) {
    const body = String(line.body || "").trim();
    if (line.polarity && line.polarity.kind === "negative") return true;
    if (/^(?:no|nil|not|denies|denied|without|-ve|negative)\b/i.test(body)) return true;
    for (const c of CONCEPTS) if (c.inverseLine && c.inverseLine.test(body)) return true;
    return false;
  }

  // A field's own label, else the words just before it ("BP ___").
  function fieldLabel(line, field) {
    if (field.label) return String(field.label).trim();
    const segs = line.segments || [];
    const i = segs.indexOf(field);
    const prev = i > 0 ? segs[i - 1] : null;
    if (!prev || prev.type !== "text") return "";
    const m = prev.text.replace(/[\s:=\-]+$/, "").match(/([A-Za-z][A-Za-z0-9 ]{0,24})$/);
    return m ? m[1].trim() : "";
  }

  function cloneState(state) {
    const s = state || {};
    const copy = (o) => Object.assign({}, o || {});
    const options = {};
    for (const k of Object.keys(s.options || {})) options[k] = copy(s.options[k]);
    return { included: copy(s.included), values: copy(s.values), options, details: copy(s.details) };
  }

  // --- Q&A reading (round 7) -------------------------------------------
  // The doctor's questions and the patient's answers arrive in one
  // transcript with no speaker labels and often no question marks. A
  // symptom named inside a question is NOT evidence ("any fever" asks);
  // the reply that follows decides. Everything here is plain keyword
  // rules on this device.

  // Clauses with the delimiter kept, so a clause that ended in "?" is
  // known to be a question.
  function splitClausesQ(t) {
    const out = [];
    const re = /([.;!?\n]+)(?=\s|$)|\n|\b(?:but|however|though|although|except|whereas)\b/g;
    let last = 0;
    let m;
    while ((m = re.exec(t)) !== null) {
      const text = t.slice(last, m.index).trim();
      if (text) out.push({ text, q: !!m[1] && m[1].indexOf("?") !== -1 });
      last = m.index + m[0].length;
    }
    const tail = t.slice(last).trim();
    if (tail) out.push({ text: tail, q: false });
    return out;
  }

  const Q_CUE_RE = /(?:^|\s)((?:any(?: other| more| kind of| type of| form of)?|do you (?:have|got|get|feel|experience)(?: any)?|did you (?:have|get|feel|experience|got)?|have you (?:been |also |ever )?(?:had|got|getting|having|felt|feeling|noticed|experienced)?(?: any)?|are you (?:having|feeling|getting|experiencing|got)(?: any)?|is there(?: any)?|are there(?: any)?|was there(?: any)?|were there(?: any)?|how about|what about|got any|ever (?:had|have|got)|you (?:got|have|having)(?: any)?))(?=\s|$)/g;
  // "don't have any fever" is the patient talking, not a question. A bare "no" before
  // "any" is a reply to the previous question ("any vomiting no any fever ...").
  const NEG_BEFORE_CUE_RE = /(?:^|\s)(?:never have|never had|without|nil|nor|neither|don't have|dont have|dun have|do not have|no have|haven't|havent|hasn't|didn't have|didnt have|not have)\s*$/;
  const Q_SUFFIX_RE = /^\s*(?:(?:got|have|has|is there|is it|ever|can)\s+)?or\s+(?:not|no|never)\b/;
  const STILL_CUE_RE = /(?:^|\s)(still(?: got| have| having)?)\s*$/;
  const ANSWER_AFTER_RE = /^\s*(?:yes|yeah|yea|yep|yup|ya|yah|no|nope|nah|not really|not|never|nothing)\b/;
  const CONNECTOR_GAP_RE = /^[\s,\/]*(?:(?:and|or|and\/or)[\s,\/]*)*$/;
  const QUAL_Q_RE = /\b(?:how many (?:times?|episodes?|bouts?|motions?|stools?)(?: (?:a|per|in a|each) day)?|how often|(?:for |since )?how long|since when|when did (?:it|this|that|the \w+) (?:start|begin)|when (?:it |this )?started|how many (?:days?|weeks?|months?|hours?)|how high(?: (?:was|is) (?:it|the (?:fever|temp(?:erature)?)))?|what(?:'s| is| was) the (?:temp(?:erature)?|highest))\b/g;
  const QUAL_AFTER_RE = /^\s*(?:(?:you|have|had|are|been|did|do|of|with|the|it|this|got|for|having|your)\s+)*/;
  const QUAL_BEFORE_GAP_RE = /^\s*(?:got|have|had|been|you|is|are|has)?\s*$/;
  const ALLERGY_Q_RE = /\b(?:(?:any|do you have(?: any)?|have you (?:got|had)(?: any)?|got any|is there(?: any)?|are you allergic to(?: any)?)\s*(?:known |drug |medication |medicine |food )*(?:allerg(?:y|ies)|allergic)(?: to (?:any )?(?:drugs?|medicines?|medications?|anything))?(?:\s+or\s+(?:not|no))?|(?:drug )?allerg(?:y|ies) or (?:not|no))\b/g;
  const PMHX_Q_RE = /\b(?:any|do you have(?: any)?|have you (?:got|had)(?: any)?|got any|is there(?: any)?)\s*(?:known |past |significant |other |chronic |previous )*(?:medical (?:history|problems?|conditions?|illness(?:es)?)|history|pmhx?|chronic (?:illness(?:es)?|diseases?|conditions?)|illness(?:es)?|health (?:problems?|conditions?))(?:\s+or\s+(?:not|no))?\b/g;
  const PMHX_SPECIFIC_Q_RE = /\b(?:any|do you have(?: any)?|have you (?:got|had)(?: any)?|got any|is there(?: any)?)\s+(?:past )?(?:medical )?(?:history|hx) of ([a-z][a-z ]{2,30}?)(?=\s+(?:or not|yes|yeah|yea|ya|yah|yep|no|nope|nah|never|not|got|can)\b|\s*$)/g;

  // Find the questions inside one clause. Returns events sorted by
  // position: {kind:"q"|"qual"|"qa-allergy"|"qa-pmhx", start, end, ...}.
  function qaEvents(c, endsQ) {
    const events = [];
    const mentions = findMentions(c);
    const used = new Set();
    function span(start, end) {
      for (const m of mentions) if (m.start >= start && m.end <= end) used.add(m);
    }

    // Allergy / PMHx questions.
    PMHX_SPECIFIC_Q_RE.lastIndex = 0;
    let m;
    while ((m = PMHX_SPECIFIC_Q_RE.exec(c)) !== null) {
      events.push({ kind: "qa-pmhx", start: m.index, end: m.index + m[0].length, specific: m[1].trim() });
    }
    for (const [re, kind] of [[ALLERGY_Q_RE, "qa-allergy"], [PMHX_Q_RE, "qa-pmhx"]]) {
      re.lastIndex = 0;
      while ((m = re.exec(c)) !== null) {
        const s = m.index;
        const e = m.index + m[0].length;
        if (events.some((x) => s < x.end && e > x.start)) continue;
        if (NEG_BEFORE_CUE_RE.test(c.slice(0, s))) continue;
        events.push({ kind, start: s, end: e, specific: "" });
      }
    }

    // "how many times", "since when", "how long": a question about the
    // number or the duration of the symptom being discussed.
    QUAL_Q_RE.lastIndex = 0;
    while ((m = QUAL_Q_RE.exec(c)) !== null) {
      let start = m.index;
      let end = m.index + m[0].length;
      if (events.some((x) => start < x.end && end > x.start)) continue;
      const text = m[0];
      const isTemp = /how high|what(?:'s| is| was) the/.test(text);
      const isCount = /how many (?:times?|episodes?|bouts?|motions?|stools?)|how often/.test(text);
      const unitM = text.match(/how many (days?|weeks?|months?|hours?)/);
      const ev0 = { kind: "qual", which: isTemp ? "temp" : isCount ? "count" : "duration", unit: unitM ? unitM[1][0] : "", concept: null, start, end };
      // A symptom named right next to it belongs to the question.
      const tail = c.slice(end).match(QUAL_AFTER_RE)[0];
      const after = mentions.find((x) => x.start === end + tail.length && !used.has(x));
      const before = mentions.filter((x) => x.end <= start && !used.has(x)).pop();
      if (after) {
        ev0.concept = after.concept;
        ev0.end = after.end;
        used.add(after);
      } else if (before && QUAL_BEFORE_GAP_RE.test(c.slice(before.end, start))) {
        ev0.concept = before.concept;
        ev0.start = before.start;
        used.add(before);
      }
      events.push(ev0);
    }
    for (const x of events) span(x.start, x.end);

    // Symptom questions.
    const cand = mentions.filter((x) => !used.has(x));
    for (const x of cand) {
      x.cue = null;
      const before = c.slice(0, x.start);
      Q_CUE_RE.lastIndex = 0;
      const cues = [];
      let cm;
      while ((cm = Q_CUE_RE.exec(before)) !== null) {
        const cs = cm.index + cm[0].length - cm[1].length;
        cues.push({ start: cs, end: cs + cm[1].length });
      }
      for (let k = cues.length - 1; k >= 0; k--) {
        const rest = before.slice(cues[k].end);
        if (!/^\s*(?:[a-z']+\s+){0,2}$/.test(rest)) continue;
        if (cand.some((o) => o !== x && o.start >= cues[k].end && o.end <= x.start)) continue;
        const pre = before.slice(0, cues[k].start);
        if (NEG_BEFORE_CUE_RE.test(pre)) continue;
        // "no any headache" by itself is a denial; after a question it is
        // the reply to that question followed by the next question.
        const bare = /(?:^|\s)(?:no|nope|not|never|nothing|none)\s*$/.exec(pre);
        if (bare) {
          const lead = pre.slice(0, bare.index);
          const afterQuestion = cand.some((o) => o !== x && o.end <= bare.index && /^\s*(?:(?:got|have|has)?\s*or\s+(?:not|no)\b)?\s*$/.test(lead.slice(o.end))) ||
            events.some((o) => o.end <= bare.index && /^\s*$/.test(lead.slice(o.end)));
          if (!afterQuestion) continue;
        }
        x.cue = cues[k].start;
        break;
      }
      const sm = Q_SUFFIX_RE.exec(c.slice(x.end));
      x.suffix = sm ? sm[0].length : 0;
      x.asked = x.cue != null || x.suffix > 0;
      if (!x.asked && STILL_CUE_RE.test(before) && ANSWER_AFTER_RE.test(c.slice(x.end))) {
        x.asked = true;
        x.cue = before.search(STILL_CUE_RE);
        if (x.cue < 0) x.cue = null;
      }
    }
    const askedAny = cand.some((x) => x.asked);
    const groups = [];
    let cur = null;
    for (const x of cand) {
      const gapOk = cur && CONNECTOR_GAP_RE.test(c.slice(cur.items[cur.items.length - 1].end, x.start));
      if (x.cue != null) {
        cur = { items: [x], start: x.cue, suffixOnly: false };
        groups.push(cur);
      } else if (cur && gapOk) {
        cur.items.push(x);
      } else if (x.suffix > 0) {
        cur = { items: [x], start: x.start, suffixOnly: true };
        groups.push(cur);
      } else if (!askedAny && endsQ) {
        cur = { items: [x], start: x.start, suffixOnly: true };
        groups.push(cur);
      } else {
        cur = null;
      }
    }
    for (const g of groups) {
      // "got fever or cough or not": walk back over earlier mentions
      // joined by connectors.
      if (g.suffixOnly) {
        let idx = cand.indexOf(g.items[0]);
        while (idx > 0) {
          const prev = cand[idx - 1];
          if (groups.some((o) => o.items.indexOf(prev) !== -1)) break;
          if (!CONNECTOR_GAP_RE.test(c.slice(prev.end, cand[idx].start))) break;
          g.items.unshift(prev);
          g.start = prev.start;
          idx -= 1;
        }
      }
      const first = g.items[0];
      const last = g.items[g.items.length - 1];
      // "got" / "have" right before a suffix-only question belongs to it.
      let start = g.start;
      if (g.suffixOnly) {
        const lead = c.slice(0, first.start).match(/(?:^|\s)((?:got|have|has)\s+)$/);
        if (lead) start = first.start - lead[1].length;
      }
      const concepts = [];
      for (const x of g.items) if (concepts.indexOf(x.concept) === -1) concepts.push(x.concept);
      events.push({
        kind: "q",
        start,
        end: last.end + (last.suffix || 0),
        concepts,
        invert: g.items.every((x) => x.absentPhrase),
      });
    }
    events.sort((a, b) => a.start - b.start || a.end - b.end);
    const kept = [];
    for (const x of events) {
      if (kept.length && x.start < kept[kept.length - 1].end) continue;
      kept.push(x);
    }
    return kept;
  }

  // Flat list of segments over every clause: statements ("stmt") and
  // questions. A clause with no question in it stays one statement, so
  // text without questions is read exactly as in round 6.
  function qaSegments(clauseObjs) {
    const segs = [];
    for (const co of clauseObjs) {
      const events = qaEvents(co.text, co.q);
      if (!events.length) {
        segs.push({ kind: "stmt", text: co.text });
        continue;
      }
      let cursor = 0;
      for (const ev of events) {
        const lead = co.text.slice(cursor, ev.start).trim();
        if (lead) segs.push({ kind: "stmt", text: lead });
        segs.push(Object.assign({}, ev, { text: co.text.slice(ev.start, ev.end) }));
        cursor = ev.end;
      }
      const tail = co.text.slice(cursor).trim();
      if (tail) segs.push({ kind: "stmt", text: tail });
    }
    return segs;
  }

  const REPLY_FILLER_RE = /^(?:(?:ok(?:ay)?|um+|uh+|er+|erm|hmm+|mm+|then|so|well|oh|doctor|dr|sir|i)\b[\s,]*)+/;
  const AFF_HEAD_RE = /^(?:yes|yeah|yea|yep|yup|ya|yah|ok got|got|have|has|had|can(?!['\u2019]t|\s+not)|sometimes|slightly|mild(?:ly)?|correct|right|true|still got|still have|still)\b/;
  const NEG_HEAD_RE = /^(?:no(?:pe)?|nah|never(?: have)?|not really|not at all|not much|not so much|not|nothing|none|nil|don't have|dont have|dun have|do not have|no have|negative|haven't|havent|have not|didn't|didnt|did not)\b/;
  const STRONG_AFF_RE = /^(?:yes|yeah|yea|yep|yup|ya|yah)\b/;
  const QUAL_WORDS_RE = /^(?:(?:since|for|about|around|yesterday|last|night|ago|days?|weeks?|months?|hours?|times?|episodes?|x|today|this|morning|afternoon|evening|tonight|now|past|few|couple|more|than|at|in|a|an|the|one|and|ok|okay|doctor|dr|i|it|is|was|have|had|got|has|just|only|like|mild|mildly|slightly|then|every|each|per|lately|recently|\d+(?:\.\d+)?)\b[\s,]*)+/;
  const IMPLICIT_YES_RE = /^(?:\d|since\b|for\b|about\b|around\b|yesterday\b|last night\b|today\b|just\b|only\b|a few\b|few\b)/;
  const HEDGE_RE = /\b(?:think|guess|probably|not sure|unsure|maybe|don't know|dont know|dunno|cannot remember|can't remember|forgot|depends|or not)\b/;
  const REPLY_REVERSAL_RE = /\b(?:went away|gone|all gone|stopped|better now|now better|ok now|now ok|okay now|now okay|recovered|resolved|settled|before|last time|used to|earlier|previously)\b/;

  // Read the head of a reply: yes / no / implicit yes (a number or a
  // duration), plus the qualifier words that go with it.
  function readReplyHead(text) {
    const R = text.trim().replace(REPLY_FILLER_RE, "").trim();
    if (!R) return { kind: "none", R, qualText: "", remainder: "" };
    let head = null;
    let kind = "none";
    let m = NEG_HEAD_RE.exec(R);
    if (m) {
      kind = "no";
      head = m[0];
    } else if ((m = AFF_HEAD_RE.exec(R))) {
      kind = "yes";
      head = m[0];
    } else if (IMPLICIT_YES_RE.test(R)) {
      kind = "yes";
      head = "";
    } else {
      return { kind: "none", R, qualText: "", remainder: R };
    }
    let rest = R.slice(head.length).replace(/^[\s,]+/, "");
    const qm = QUAL_WORDS_RE.exec(rest);
    const qual = qm ? qm[0] : "";
    rest = rest.slice(qual.length).trim();
    return { kind, R, head, qualText: (head + " " + qual).trim(), qualConsumed: qual.trim().length > 0, remainder: rest };
  }

  function parseQualReply(q, R) {
    if (R.split(/\s+/).filter(Boolean).length > 8) return null;
    if (q.which === "count") {
      const m = R.match(/\b(\d+)\b/);
      return m ? { count: m[1] } : null;
    }
    const d = parseDurationIn(R);
    if (d) return { duration: d };
    const m = R.match(/^\s*(?:about |around |for )?(\d+)\s*$/);
    if (m && q.unit && q.unit !== "h") return { duration: { n: Number(m[1]), unit: q.unit } };
    return null;
  }

  function applyDictation(parsed, state, text) {
    const next = cloneState(state);
    ensureFixedIncluded(parsed, next);
    const changes = [];
    const flags = [];
    const flagLineIds = [];
    function flag(line) {
      if (flagLineIds.indexOf(line.id) !== -1) return;
      flagLineIds.push(line.id);
      flags.push(linePreviewTextInternal(line));
    }
    const raw = String(text || "");
    if (!raw.trim() || !parsed) return { state: next, changes, flags, flagLineIds: [], summary: "Nothing to match" };
    const norm = normalizeDictation(raw);
    const segs = qaSegments(splitClausesQ(norm));
    const hasQa = segs.some((sg) => sg.kind !== "stmt");

    // 1. Evidence per concept.
    const ev = {};
    function E(c) {
      return ev[c] || (ev[c] = { pos: 0, neg: 0, unsure: false, askedUnclear: false, qual: null, clauses: [], mentions: [] });
    }
    let lastPositive = null;
    function note(concept, pol, clause, mention) {
      const e = E(concept);
      if (pol > 0) {
        e.pos += 1;
        lastPositive = concept;
      } else e.neg += 1;
      e.clauses.push(clause);
      e.mentions.push({ clause, mention, pol });
    }
    const stmtTexts = [];
    let prevConcepts = [];
    function processStatement(clause) {
      if (!clause || !clause.trim()) return;
      stmtTexts.push(clause);
      const mentions = findMentions(clause);
      if (UNSURE_RE.test(clause)) {
        for (const m of mentions) E(m.concept).unsure = true;
        prevConcepts = mentions.map((m) => m.concept);
        return;
      }
      if (!mentions.length) {
        // "fever yesterday but not today", "... now ok already": a denial
        // or resolution with no symptom of its own contradicts the
        // previous clause, so those findings are left alone.
        if (isBareReversal(clause) && prevConcepts.length) {
          for (const c of prevConcepts) E(c).unsure = true;
        }
        return;
      }
      for (const m of mentions) {
        const pol = mentionPolarity(clause, m);
        if (pol > 0 && RESOLVED_RE.test(clause.slice(m.end))) {
          E(m.concept).unsure = true;
          continue;
        }
        note(m.concept, pol, clause, m);
      }
      prevConcepts = mentions.map((m) => m.concept);
    }

    // Q&A: each question takes the statement right after it as its reply.
    const pairs = [];
    let qaAllergy = null;
    let qaPmhx = null;
    let qaAllergyFlag = false;
    let qaPmhxFlag = false;
    let qaTmax = null;
    let lastYes = null; // single symptom just answered "yes": a bare number next can still qualify it
    function flagPair(pair, concepts) {
      pair.status = "flag";
      for (const c of concepts || []) if (c.charAt(0) !== "$") E(c).askedUnclear = true;
    }
    function itemsFrom(text) {
      const t = cleanListText(text.replace(/^(?:it is|its|is|was|to|of)\s+/, ""));
      return t && !/^(?:any|anything|nothing)$/.test(t) ? [t.replace(/\s+and\s+/g, ", ")] : [];
    }
    function handleQuestion(q, reply) {
      const pair = { kind: q.kind, concepts: q.concepts || (q.concept ? [q.concept] : []), status: "flag" };
      pairs.push(pair);
      lastYes = null;
      if (q.kind === "q") prevConcepts = q.concepts.slice();
      else if (q.concept) prevConcepts = [q.concept];
      if (!reply || !reply.text.trim()) return flagPair(pair, pair.concepts);
      const read = readReplyHead(reply.text);

      // Question about how many / how long.
      if (q.kind === "qual") {
        const concept = q.concept || (q.which === "temp" ? "fever" : lastPositive);
        pair.concepts = concept ? [concept] : [];
        if (q.which === "temp") {
          const tm = read.R && !findMentions(read.R).length ? read.R.match(/\b(3[4-9](?:\.\d)?|4[0-2](?:\.\d)?)\b/) : null;
          if (!tm) return flagPair(pair, pair.concepts);
          qaTmax = tm[1];
          reply.text = "";
          pair.status = "ok";
          return undefined;
        }
        if (!read.R || HEDGE_RE.test(read.R) || findMentions(read.R).length) return flagPair(pair, pair.concepts);
        const got = parseQualReply(q, read.R);
        if (!got || !concept) return flagPair(pair, pair.concepts);
        const e = E(concept);
        e.qual = Object.assign(e.qual || {}, got);
        reply.text = "";
        pair.status = "ok";
        return undefined;
      }

      // Allergy / PMHx questions.
      if (q.kind === "qa-allergy" || q.kind === "qa-pmhx") {
        const isAllergy = q.kind === "qa-allergy";
        pair.concepts = [isAllergy ? "$allergy" : "$pmhx"];
        const keyword = isAllergy ? /allerg/ : /\b(?:history|hx|pmhx?|history of)\b/;
        if (!read.R || HEDGE_RE.test(read.R) || REPLY_REVERSAL_RE.test(read.R)) return flagQa(isAllergy);
        if (keyword.test(read.R)) {
          pair.status = "ok"; // volunteers it in full: the statement reader takes it
          return undefined;
        }
        if (read.kind === "no") {
          if (read.remainder.split(/\s+/).filter(Boolean).length > 6) return flagQa(isAllergy);
          if (!q.specific) {
            if (isAllergy) qaAllergy = { none: true };
            else qaPmhx = { none: true };
          }
          reply.text = "";
          pair.status = "ok";
          return undefined;
        }
        if (read.kind === "yes") {
          const items = q.specific ? [q.specific] : itemsFrom(read.remainder);
          if (!items.length) return flagQa(isAllergy);
          if (isAllergy) qaAllergy = { items };
          else qaPmhx = { items };
          reply.text = "";
          pair.status = "ok";
          return undefined;
        }
        return flagQa(isAllergy);
      }

      // Symptom question.
      const asked = q.concepts;
      const multi = asked.length > 1;
      if (!read.R) return flagPair(pair, asked);
      if (HEDGE_RE.test(read.R) || REPLY_REVERSAL_RE.test(read.R) || (read.kind === "none" && isBareReversal(read.R))) return flagPair(pair, asked);
      const rmentions = findMentions(read.R);
      // The reply names a symptom that was asked: read it as an ordinary
      // statement (round-6 rules), e.g. "no fever", "yes got fever 2 days".
      if (rmentions.some((m) => asked.indexOf(m.concept) !== -1)) {
        const named = new Set(rmentions.map((m) => m.concept));
        const missing = asked.filter((c) => !named.has(c));
        pair.status = "ok";
        if (missing.length) flagPair(pair, missing);
        return undefined;
      }
      if (read.kind === "none") {
        flagPair(pair, asked); // some other talk: the statement reader still sees it
        return undefined;
      }
      // A yes / no followed straight away by another symptom ("no cough"):
      // that is a statement about the other symptom, not an answer.
      const nextM = findMentions(read.remainder)[0];
      if (nextM && nextM.start === 0 && !read.qualConsumed) {
        flagPair(pair, asked);
        return undefined;
      }
      const rem = read.remainder;
      if (rem) {
        const remWords = rem.split(/\s+/).filter(Boolean).length;
        const opposite = read.kind === "yes" ? NEG_HEAD_RE.test(rem) : STRONG_AFF_RE.test(rem);
        if (opposite) return flagPair(pair, asked); // contradictory: "yes no"
        if (!findMentions(rem).length && remWords > 10) return flagPair(pair, asked); // rambling
      }
      const sign = (read.kind === "yes" ? 1 : -1) * (q.invert ? -1 : 1);
      if (read.kind === "yes" && multi) {
        flagPair(pair, asked); // "any fever or cough?" "yes": which one?
        reply.text = rem;
        return undefined;
      }
      for (const c of asked) {
        note(c, sign, read.qualText || read.kind, { start: 0, end: 0, concept: c });
      }
      if (read.kind === "yes" && !multi && sign > 0) lastYes = asked[0];
      reply.text = rem;
      pair.status = "ok";
      return undefined;
    }
    function flagQa(isAllergy) {
      if (isAllergy) qaAllergyFlag = true;
      else qaPmhxFlag = true;
      pairs[pairs.length - 1].status = "flag";
      return undefined;
    }
    for (let i = 0; i < segs.length; i++) {
      const sg = segs[i];
      if (sg.kind === "stmt") {
        // A bare number right after a "yes": "any vomiting? yes. 3 times"
        if (lastYes && sg.text.trim()) {
          const t = sg.text.trim();
          const vocab = QUAL_WORDS_RE.exec(t);
          if (vocab && vocab[0].trim() === t && !findMentions(t).length) {
            const e = E(lastYes);
            const d = parseDurationIn(t);
            const cts = countsIn(t);
            const add = {};
            if (d) add.duration = d;
            if (cts.length) add.count = cts[0].n;
            if (add.duration || add.count) {
              e.qual = Object.assign(e.qual || {}, add);
              continue;
            }
          }
          lastYes = null;
        }
        processStatement(sg.text);
        if (findMentions(sg.text).length) lastYes = null;
        continue;
      }
      const nxt = segs[i + 1];
      handleQuestion(sg, nxt && nxt.kind === "stmt" ? nxt : null);
    }
    // The other readers (meds, picks, Y/N, plain lines) only see
    // statements, never question text.
    const clauses = stmtTexts;

    function polarityOf(concept) {
      const e = ev[concept];
      if (!e || e.unsure) return e && e.unsure ? "conflict" : null;
      if (e.pos && e.neg) return "conflict";
      if (e.pos) return "present";
      if (e.neg) return "absent";
      return null;
    }
    // Qualifiers (duration / count) for a present concept, from the
    // clauses that mention it positively.
    function qualifiersFor(concept) {
      const e = ev[concept];
      if (!e) return {};
      const q = Object.assign({}, e.qual || {});
      for (const { clause, mention, pol } of e.mentions) {
        if (pol <= 0) continue;
        const d = parseDurationIn(clause);
        if (d && !q.duration) q.duration = d;
        const counts = countsIn(clause);
        if (counts.length && !q.count) {
          // nearest count after this mention, else the nearest before
          const all = findMentions(clause);
          const after = counts.filter((c) => c.at >= mention.end);
          const pick = after.find((c) => !all.some((o) => o !== mention && o.start > mention.end && o.start < c.at)) ||
            counts.filter((c) => c.at < mention.start).pop();
          if (pick) q.count = pick.n;
        }
      }
      return q;
    }

    const sections = lineSections(parsed);
    const vitals = parseVitals(norm);
    if (qaTmax && !vitals.tmax) vitals.tmax = qaTmax;
    const parseText = hasQa ? stmtTexts.join(". ") : norm;
    const allergy = parseAllergy(parseText) || qaAllergy;
    const pmhx = parsePmhx(parseText) || qaPmhx;

    function setIncluded(line, on, why) {
      if (line.fixed) return;
      const before = next.included[line.id] !== false;
      if (before === on) return;
      next.included[line.id] = on;
      changes.push({ type: "tick", lineId: line.id, from: before, to: on, label: linePreviewTextInternal(line), why });
    }
    function setValue(line, field, value, why) {
      const v = String(value);
      const before = next.values[field.id] == null ? "" : String(next.values[field.id]);
      if (before === v) return;
      next.values[field.id] = v;
      changes.push({ type: "value", lineId: line.id, fieldId: field.id, from: before, to: v, label: field.label || "", why });
    }
    function setDetails(line, value, why) {
      const v = String(value);
      const before = next.details[line.id] || "";
      if (before === v) return;
      next.details[line.id] = v;
      changes.push({ type: "details", lineId: line.id, from: before, to: v, label: linePreviewTextInternal(line), why });
    }
    function fieldsOf(line) {
      return (line.segments || []).filter((s) => s.type === "field");
    }
    function isTempLabel(l) { return /^(?:t|temp|temperature)$/i.test(String(l || "").trim()); }

    let lastConceptLine = null;
    for (const line of parsed.lines) {
      if (line.type !== "item") continue;
      if (line.fixed) continue;
      const section = sections[line.id] || "hx";
      const pol = line.polarity || { kind: "omit" };
      const fields = fieldsOf(line);

      // Allergy / PMHx lines.
      if (pol.kind === "allergy" && qaAllergyFlag) flag(line);
      if (pol.kind === "pmhx" && qaPmhxFlag && GENERAL_PMHX_RE.test(String(line.body || "").trim())) flag(line);
      if (pol.kind === "allergy" && allergy) {
        if (allergy.none) setIncluded(line, true, "no known drug allergies");
        else {
          setIncluded(line, false, "allergy");
          setDetails(line, joinItems(allergy.items), "allergy");
        }
        continue;
      }
      if (pol.kind === "pmhx" && pmhx && GENERAL_PMHX_RE.test(String(line.body || "").trim())) {
        if (pmhx.none) setIncluded(line, true, "no past medical history");
        else {
          setIncluded(line, false, "past medical history");
          setDetails(line, joinItems(pmhx.items), "past medical history");
        }
        continue;
      }

      // Vitals, any section.
      if (pol.detailsMode === "vital") {
        const key = pol.vital;
        const val = key === "temp" ? (vitals.temp || vitals.tmax) : vitals[key];
        if (val) {
          setIncluded(line, false, "vital");
          setDetails(line, val, "vital");
        }
      }
      for (const f of fields) {
        const lab = fieldLabel(line, f);
        let val = null;
        if (/^tmax$/i.test(lab)) val = vitals.tmax || vitals.temp;
        else if (isTempLabel(lab)) val = vitals.temp || (section !== "exam" ? vitals.tmax : null);
        else if (/^bp$/i.test(lab)) val = vitals.bp;
        else if (/^(?:hr|pr|pulse)$/i.test(lab)) val = vitals.hr;
        else if (/^spo2$/i.test(lab)) val = vitals.spo2;
        else if (/^rr$/i.test(lab)) val = vitals.rr;
        else if (/^pain (?:score|scale)$/i.test(lab)) val = vitals.pain;
        if (val && (f.kind === "number" || f.kind === "text") && !f.clock) {
          setValue(line, f, val, "vital");
          if (next.included[line.id] === false && fieldsLiveWhenUnticked(line)) setIncluded(line, true, "vital");
        }
      }

      // Medication lines: dose / frequency / days when the drug is named.
      const freqField = fields.find((f) => f.kind === "freq");
      const doseFields = fields.filter((f) => f.kind === "number" && /^(?:mg|mcg|g|ml|mls|iu|units?|%)$/i.test(f.label || ""));
      if (freqField || doseFields.length || fields.some((f) => f.label === "times/day")) {
        const aliases = medAliases(line.body);
        const medSegs = [];
        for (const clause of clauses) for (const seg of clause.split(/,|\band\b|\bthen\b|\bplus\b/)) if (seg.trim()) medSegs.push(seg);
        for (const clause of medSegs) {
          const hit = aliases.find((a) => new RegExp("\\b" + a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b").test(clause));
          if (!hit) continue;
          const after = clause.slice(clause.indexOf(hit) + hit.length);
          const dm = after.match(/\b(\d+(?:\.\d+)?)\s*(mg|mcg|g|ml|mls|iu|units?)\b/);
          if (dm) {
            const df = doseFields.find((f) => f.label.toLowerCase().replace(/s$/, "") === dm[2].replace(/s$/, "")) || (doseFields.length === 1 ? doseFields[0] : null);
            if (df) setValue(line, df, dm[1], "medication dose");
          }
          const fq = FREQ_PHRASES.find(([re]) => re.test(after));
          if (fq && freqField && freqField.options.indexOf(fq[1]) !== -1) setValue(line, freqField, fq[1], "medication frequency");
          const perDay = after.match(/\b(\d)\s*times\s+(?:a|per)\s+day\b/);
          const tpd = fields.find((f) => f.label === "times/day");
          if (perDay && tpd) setValue(line, tpd, perDay[1], "medication frequency");
          const days = after.match(/\bfor\s+(\d+)\s*(days?|weeks?)\b/);
          if (days) {
            const df2 = fields.find((f) => f.kind === "number" && /^(?:x\s+)?days?$/i.test(f.label || "") && /^d/.test(days[2])) ||
              fields.find((f) => f.kind === "number" && /^(?:x\s+)?weeks?$/i.test(f.label || "") && /^w/.test(days[2])) ||
              (/^d/.test(days[2]) ? fields.find((f) => f.kind === "number" && /^x$/i.test(f.label || "")) : null);
            if (df2) setValue(line, df2, days[1], "medication days");
          }
          setIncluded(line, true, "medication mentioned");
          break;
        }
        continue;
      }

      if (section !== "hx") continue;

      // Symptom lines.
      let concepts = lineConcepts(line);
      const absenceLine = lineAssertsAbsence(line);
      // Y/N lines use their own label as the keyword.
      const yn = fields.find((f) => f.kind === "yn");
      if (yn) {
        const labelRe = new RegExp("\\b" + String(yn.label).toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b");
        let p = 0;
        let n = 0;
        for (const clause of clauses) {
          const m = clause.match(labelRe);
          if (!m) continue;
          const pp = mentionPolarity(clause, { start: m.index, end: m.index + m[0].length });
          if (pp > 0) p += 1;
          else n += 1;
        }
        if (p && !n) setValue(line, yn, "yes", "Y/N");
        else if (n && !p) setValue(line, yn, "no", "Y/N");
        continue;
      }

      if (!concepts.length) {
        // Sub-bullets ("-total times 4") inherit the previous symptom line
        // for counts / durations only; they are never ticked from it.
        if (line.bullet && lastConceptLine) {
          const q = qualifiersFor(lastConceptLine.concept);
          if (polarityOf(lastConceptLine.concept) === "present" && q.count) {
            const cf = fields.find((f) => f.kind === "number" && /^times$/i.test(f.label || "")) ||
              fields.find((f) => f.kind === "text" && /^times$/i.test(f.label || ""));
            if (cf) {
              setValue(line, cf, q.count, "count");
              if (next.included[line.id] === false) setIncluded(line, true, "count");
            }
          }
        }
        // Ad-hoc keyword: a short denial or "a/w X" line matches its own words.
        const stem = adHocStem(line);
        if (!stem) continue;
        const adhoc = adHocPolarity(stem, clauses);
        if (!adhoc) continue;
        if (adhoc === "conflict") continue;
        if (absenceLine) {
          if (adhoc === "absent") setIncluded(line, true, "denied");
          else setIncluded(line, false, "reported");
        } else if (adhoc === "present") setIncluded(line, true, "reported");
        else setIncluded(line, false, "denied");
        continue;
      }

      if (!line.bullet || !lastConceptLine) lastConceptLine = { line, concept: concepts[0] };
      else if (concepts.length) lastConceptLine = { line, concept: concepts[0] };

      if (concepts.some((c) => ev[c] && ev[c].askedUnclear)) flag(line);
      const evid = concepts.map((c) => ({ c, p: polarityOf(c) }));
      if (evid.some((e) => e.p === "conflict")) {
        flag(line);
        continue;
      }
      if (!evid.some((e) => e.p)) continue;

      // A-or-B chips and side chips on the line.
      for (const f of fields) {
        if (f.kind !== "pick") continue;
        const choice = pickFromDictation(f, clauses, line);
        if (choice) setValue(line, f, choice, "pick");
      }

      // What the line itself says about each symptom ("brown loose stools,
      // nil PR bleed" = diarrhoea present, PR bleed absent), compared with
      // what was dictated.
      const says = lineConceptPolarity(line, concepts);
      const agree = evid.filter((e) => e.p && (e.p === "present") === (says[e.c] > 0));
      const disagree = evid.filter((e) => e.p && (e.p === "present") !== (says[e.c] > 0));
      const ticked = next.included[line.id] !== false;

      if (!disagree.length) {
        // Everything dictated matches the line: keep or tick it, and fill
        // its boxes from the first reported symptom.
        if (!ticked) setIncluded(line, true, "matches dictation");
        const present = agree.find((e) => e.p === "present");
        if (present) fillQualifiers(line, fields, present.c);
        continue;
      }
      // Untick only when every symptom on the line was contradicted, so
      // "no nausea/vomiting" never flips from "vomit 3 times" alone.
      if (!agree.length && disagree.length === concepts.length) {
        setIncluded(line, false, "contradicted");
        if (concepts.length === 1 && pol.kind === "negative" && disagree[0].p === "present") {
          const q = qualifiersFor(concepts[0]);
          const bits = [];
          if (q.count) bits.push("x " + q.count);
          if (q.duration) bits.push(durationWords(q.duration));
          if (concepts[0] === "fever" && (vitals.tmax || vitals.temp)) bits.push("Tmax " + (vitals.tmax || vitals.temp));
          if (bits.length) setDetails(line, bits.join(", "), "details");
        }
        continue;
      }
      flag(line);
    }

    function fillQualifiers(line, fields, concept) {
      const q = qualifiersFor(concept);
      for (const f of fields) {
        if (f.kind === "duration") {
          const v = durationFor(f.durationUnit, q.duration);
          if (v) setValue(line, f, v, "duration");
        } else if (f.kind === "number" && /^(?:times|x|x times|x episodes)$/i.test(f.label || "") && q.count) {
          setValue(line, f, q.count, "count");
        }
      }
      if (concept === "fever") {
        const tf = fields.find((f) => /^tmax$/i.test(f.label || ""));
        if (tf && (vitals.tmax || vitals.temp)) setValue(line, tf, vitals.tmax || vitals.temp, "Tmax");
      }
    }

    const mcDays = parseMcDays(parseText);
    if (mcDays) {
      for (const line of parsed.lines) {
        if (line.type !== "item" || line.fixed) continue;
        if (!/\b(?:MC|medical certificate|sick leave)\b/i.test(line.body || "")) continue;
        const fields = fieldsOf(line);
        const df = fields.find((f) => f.kind === "duration") ||
          fields.find((f) => f.kind === "number" && /day/i.test(f.label || "")) ||
          fields.find((f) => f.kind === "number");
        if (!df) {
          if (next.included[line.id] === false) setIncluded(line, true, "MC days");
          continue;
        }
        const v = df.kind === "duration" ? durationFor(df.durationUnit, { n: Number(mcDays), unit: "d" }) : mcDays;
        if (!v) continue;
        setValue(line, df, v, "MC days");
        if (next.included[line.id] === false) setIncluded(line, true, "MC days");
      }
    }

    // Side and A-or-B chips on lines with no concept keyword (exam lines
    // excluded): "c/o right/left/both ear tinnitus" + "left ear".
    for (const line of parsed.lines) {
      if (line.type !== "item" || line.fixed || (sections[line.id] || "hx") !== "hx") continue;
      if (lineConcepts(line).length) continue;
      for (const f of fieldsOf(line)) {
        if (f.kind !== "pick") continue;
        const choice = pickFromDictation(f, clauses, line);
        if (choice) setValue(line, f, choice, "pick");
      }
    }

    // Q&A pairs: answered cleanly, or left for the doctor to check.
    let qaApplied = 0;
    let qaFlagged = 0;
    for (const pr of pairs) {
      const conflict = pr.status === "ok" && pr.concepts.some((c) => c.charAt(0) !== "$" && polarityOf(c) === "conflict");
      if (pr.status === "ok" && !conflict) qaApplied += 1;
      else qaFlagged += 1;
    }
    const qaNote = pairs.length ? "Q&A: " + qaApplied + " applied" + (qaFlagged ? ", " + qaFlagged + " flagged" : "") : "";
    const changedFields = new Set(changes.map((c) => c.fieldId || c.lineId));
    const n = changedFields.size;
    const summary = (n === 0
      ? "No matching fields found"
      : n + (n === 1 ? " field updated" : " fields updated")) +
      (qaNote ? "; " + qaNote : "") +
      (n > 0 && flags.length ? "; " + flags.length + " to check" : "");
    return { state: next, changes, flags, flagLineIds, summary, normalized: norm, qa: { applied: qaApplied, flagged: qaFlagged, pairs: pairs.map((pr) => ({ kind: pr.kind, concepts: pr.concepts, status: pr.status })) } };
  }

  function durationWords(d) {
    const unit = d.unit === "d" ? "day" : d.unit === "w" ? "week" : "month";
    return d.n + " " + unit + (d.n === 1 ? "" : "s");
  }

  // +1 / -1 per concept for what a template line asserts.
  function lineConceptPolarity(line, concepts) {
    const body = String(line.body || "").toLowerCase();
    const out = {};
    for (const id of concepts) {
      const c = CONCEPTS.find((x) => x.id === id);
      if (c.inverseLine && c.inverseLine.test(line.body)) {
        out[id] = -1;
        continue;
      }
      const re = new RegExp(c.line.source, "i");
      const m = body.match(re);
      if (!m) {
        out[id] = 1;
        continue;
      }
      // Commas in a template line separate findings, so a denial only
      // reaches across "/" lists ("No cough/runny nose/sore throat").
      const clause = body.slice(0, m.index).split(/[,.;]/).pop() + body.slice(m.index);
      const at = clause.length - (body.length - m.index);
      out[id] = mentionPolarity(clause, { start: at, end: at + m[0].length });
      if (out[id] > 0 && /^\s*(?:no|nil)\b/.test(body) && body.indexOf(",") === -1) out[id] = -1;
    }
    return out;
  }

  const SIDE_ALIASES = { right: "right", rt: "right", left: "left", lt: "left", both: "both", bilateral: "both", bilat: "both" };

  function pickFromDictation(field, clauses, line) {
    const opts = field.options || [];
    const sideOpts = opts.filter((o) => SIDE_ALIASES[o.toLowerCase()]);
    if (sideOpts.length === opts.length && opts.length) {
      // Side chips: only from a clause that shares a content word with the
      // line ("left ear" for "... ear tinnitus").
      const content = line ? String(line.body || "").toLowerCase().match(/[a-z]{3,}/g) || [] : [];
      const words = content.filter((w) => !SIDE_ALIASES[w] && !/^(?:c\/o|with|and|the|sided|side|over|of)$/.test(w));
      const found = new Set();
      for (const clause of clauses) {
        if (line && !words.some((w) => new RegExp("\\b" + w).test(clause))) continue;
        const m = clause.match(/\b(right|rt|left|lt|both|bilateral|bilat)\b/g);
        if (m) m.forEach((s) => found.add(SIDE_ALIASES[s]));
      }
      if (found.size !== 1) return null;
      const want = Array.from(found)[0];
      return opts.find((o) => SIDE_ALIASES[o.toLowerCase()] === want) || null;
    }
    if (opts.length !== 2) return null;
    // A-or-B: words unique to one option ("brown"/"loose" vs "watery").
    const words = opts.map((o) => o.toLowerCase().match(/[a-z]{3,}/g) || []);
    const uniq = words.map((ws, i) => ws.filter((w) => !words[1 - i].includes(w) && !/^(?:stools?|the|and)$/.test(w)));
    const hits = uniq.map((ws) => clauses.some((clause) => ws.some((w) => {
      const m = clause.match(new RegExp("\\b" + w.replace(/s$/, "") + "s?\\b"));
      return m && mentionPolarity(clause, { start: m.index, end: m.index + m[0].length }) > 0;
    })));
    if (hits[0] && !hits[1]) return opts[0];
    if (hits[1] && !hits[0]) return opts[1];
    return null;
  }

  // A short keyword from a line with no known concept: "no PR bleed" ->
  // "pr bleed", "a/w tearing" -> "tearing". Only 1-3 words.
  function adHocStem(line) {
    const body = String(line.body || "").trim().toLowerCase().replace(/\s+/g, " ");
    let m = body.match(/^(?:no|nil|denies|denied)\s+([a-z][a-z \/-]*?)\s*\.?$/);
    if (!m) m = body.match(/^(?:a\/w|c\/o|with|complains of)\s+([a-z][a-z \/-]*?)\s*\.?$/);
    if (!m) return null;
    const stem = m[1].trim();
    if (stem.indexOf("/") !== -1) return null;
    if (wordCount(stem) > 3 || stem.length < 4) return null;
    if (/\b(?:history|medications?|travel|contact|allerg|pmhx|symptoms?|issues?|problems?|signs?|changes?|recent|previous|other)\b/.test(stem)) return null;
    return stem;
  }

  function adHocPolarity(stem, clauses) {
    const re = new RegExp("\\b" + stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b");
    let p = 0;
    let n = 0;
    for (const clause of clauses) {
      if (UNSURE_RE.test(clause)) continue;
      const m = clause.match(re);
      if (!m) continue;
      const pp = mentionPolarity(clause, { start: m.index, end: m.index + m[0].length });
      if (pp > 0) p += 1;
      else n += 1;
    }
    if (p && n) return "conflict";
    if (p) return "present";
    if (n) return "absent";
    return null;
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
    applyDictation,
    isFixedLine,
    fieldsLiveWhenUnticked,
    FREQ_OPTIONS,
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
      findWidgetTokens,
      isMedLine,
      orLineAllowed,
      classifyNormalVital,
      isFixedLine,
      foldLineText,
      normalizeDictation,
      splitClauses,
      splitClausesQ,
      qaSegments,
      findMentions,
      mentionPolarity,
      parseVitals,
      parseAllergy,
      parsePmhx,
      medAliases,
    },
  };
});
