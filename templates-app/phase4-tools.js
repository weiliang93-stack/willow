// On-device Phase 4 helpers: Singapore vaccine and screening advice,
// light-duty and fitness letters, antenatal dates, unit converters,
// consult bundles, and a settings backup. Pinned tool ids from the
// Fill note hub are included in that backup.
//
// Nothing here talks to the network or stores a name, NRIC, phone
// number, or date of birth. Callers keep age, LMP, and letter text in
// memory. Bundles and the backup hold template ids, snippet text, and
// labels only.
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Phase4Tools = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const BUNDLE_KEY = "willow_templates_bundles_v1";
  const SNIPPET_KEY = "willow_templates_custom_snippets_v1";
  const PIN_KEY = "willow_templates_pinned_tools_v1";
  const THEME_KEY = "willow_templates_theme_v1";
  const MACRO_KEY = "willow_templates_quick_macros_v1";
  const DENSITY_KEY = "willow_templates_density_v1";
  const DEFAULT_MACROS = [
    { id: "cardio", label: "Heart and lungs", text: "Heart sounds dual, no murmur. Lungs clear with good air entry bilaterally." },
    { id: "ent", label: "ENT exam", text: "Throat not injected. Tonsils not enlarged. Ear canals and drums normal. No cervical lymphadenopathy." },
    { id: "tele", label: "Video consult", text: "Teleconsult by live video. The person on screen matches the appointment. They agree to a video consult." },
    { id: "net", label: "Safety-net", text: "Safety-net: return or go to the emergency department if breathing worsens, chest pain, a persistent high fever, drowsiness, confusion, or fluids will not stay down." },
    { id: "counsel", label: "MC counsel", text: "Medical certificate and medication counselling given, including the dose, the timing, and common side effects." },
    { id: "follow", label: "Follow-up", text: "Follow up if needed, or earlier if symptoms worsen." },
  ];
  const DEFAULT_PINS = ["paeds", "scores", "sgref", "dengue"];
  const PIN_RE = /^[a-z0-9-]{1,32}$/;
  const STARRED_KEYS = {
    clinic: "willow_templates_starred",
    tele: "willow_teletemplates_starred",
  };
  const BUILTIN_SNIPPET_IDS = ["safetynet", "fitwork", "fitschool", "nkda", "nopmhx"];
  const MC_DAYS = [1, 2, 3, 7];
  const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,179}$/;
  const NRIC_RE = /\b[STFGM]\d{7}[A-Z]\b/;
  const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
  const PHONE_RE = /(?:\+65[\s-]?)?[689]\d{7}\b/;
  const PHI_WORD_RE = /\b(?:nric|passport|date of birth|d\.o\.b)\b/i;
  const BANNED_KEYS = { nric: 1, patient: 1, patientname: 1, phone: 1, mobile: 1, dob: 1, email: 1, address: 1 };

  const GROUP_LABELS = { nais: "NAIS", ncis: "NCIS", sfl: "Screen for Life" };

  const CERT_DAYS = [
    { id: "1d", label: "1d", days: 1 },
    { id: "3d", label: "3d", days: 3 },
    { id: "5d", label: "5d", days: 5 },
    { id: "1w", label: "1w", days: 7 },
    { id: "2w", label: "2w", days: 14 },
  ];

  const LIGHT_RESTRICTIONS = [
    { id: "lift", label: "No heavy lifting >5kg", sentence: "No heavy lifting more than 5 kg." },
    { id: "stand", label: "No prolonged standing", sentence: "No prolonged standing." },
    { id: "desk", label: "Desk-bound duties only", sentence: "Desk-bound duties only." },
    { id: "bend", label: "Avoid repetitive bending/stooping", sentence: "Avoid repetitive bending or stooping." },
  ];

  const FIT_FLAGS = [
    { id: "hfmd", label: "HFMD resolved, all lesions crusted/dry", sentence: "HFMD resolved, all lesions crusted and dry." },
    { id: "age", label: "AGE resolved, >24h no vomiting/diarrhoea", sentence: "AGE resolved, no vomiting or diarrhoea for more than 24 hours." },
    { id: "conj", label: "Conjunctivitis resolved, no discharge", sentence: "Conjunctivitis resolved, no discharge." },
    { id: "fever", label: "Afebrile >24h without antipyretics", sentence: "Afebrile for more than 24 hours without antipyretics." },
  ];

  const STEROIDS = [
    { id: "prednisolone", label: "Prednisolone", mg: 5 },
    { id: "hydrocortisone", label: "Hydrocortisone", mg: 20 },
    { id: "methylprednisolone", label: "Methylprednisolone", mg: 4 },
    { id: "dexamethasone", label: "Dexamethasone", mg: 0.75 },
    { id: "betamethasone", label: "Betamethasone", mg: 0.75 },
  ];

  const LAB_FACTORS = { glucose: 18.018, cholesterol: 38.67, ldl: 38.67, hdl: 38.67, triglycerides: 88.57 };
  const LAB_NAMES = {
    glucose: "Glucose",
    cholesterol: "Total cholesterol",
    ldl: "LDL",
    hdl: "HDL",
    triglycerides: "Triglycerides",
  };

  // Day offsets from LMP. Window ends are inclusive (13+6, 32+6, …).
  const MILESTONES = [
    { id: "fts", label: "FTS/NIPT", window: "11–13+6w", start: 77, end: 97 },
    { id: "tdap", label: "Tdap", window: "16–32w", start: 112, end: 230 },
    { id: "anomaly", label: "Anomaly scan", window: "18–22w", start: 126, end: 160 },
    { id: "ogtt", label: "OGTT", window: "24–28w", start: 168, end: 202 },
    { id: "gbs", label: "GBS swab", window: "35–37w", start: 245, end: 265 },
  ];

  const NCIS_BANDS = [
    { id: "birth", min: 0, max: 2, label: "Birth", plan: "NCIS birth: BCG and hepatitis B dose 1." },
    { id: "2m", min: 2, max: 4, label: "2 months", plan: "NCIS 2 months: 6-in-1 (DTaP-IPV-Hib-HepB) dose 1 and PCV dose 1. Confirm BCG and hepatitis B birth dose." },
    { id: "4m", min: 4, max: 6, label: "4 months", plan: "NCIS 4 months: 6-in-1 (DTaP-IPV-Hib-HepB) dose 2." },
    { id: "6m", min: 6, max: 12, label: "6 months", plan: "NCIS 6 months: 6-in-1 (DTaP-IPV-Hib-HepB) dose 3 and PCV dose 2. Influenza yearly from 6 months until age 5 (2 doses the first year if never vaccinated)." },
    { id: "12m", min: 12, max: 15, label: "12 months", plan: "NCIS 12 months: MMR dose 1, PCV booster, and varicella dose 1. Influenza yearly until age 5." },
    { id: "15m", min: 15, max: 18, label: "15 months", plan: "NCIS 15 months: MMR dose 2. Influenza yearly until age 5." },
    { id: "18m", min: 18, max: 24, label: "18 months", plan: "NCIS 18 months: DTaP-IPV-Hib booster. Influenza yearly until age 5." },
    { id: "2to5", min: 24, max: 60, label: "2 to under 5 years", plan: "NCIS: influenza yearly until age 5. Check BCG, hepatitis B, 6-in-1, PCV, two MMR doses, and varicella are complete." },
    { id: "5to9", min: 60, max: 108, label: "5 to 8 years", plan: "NCIS: childhood primary series should be complete (BCG, hepatitis B, 6-in-1, PCV, two MMR doses, varicella)." },
    { id: "9to11", min: 108, max: 132, label: "9 to 10 years", plan: "NCIS: Tdap/IPV booster around Primary 5 (10–11 years). Check the childhood series is complete." },
    { id: "11to18", min: 132, max: 216, label: "11 to 17 years", plan: "NCIS: Tdap/IPV booster if not given at Primary 5. Check the childhood series is complete." },
  ];

  const STARTERS = [
    { id: "starter-urti", name: "URTI + MC 2d", query: "URTI", mode: "", mcDays: 2, snippetIds: ["safetynet"], planLine: "", starter: true },
    { id: "starter-age", name: "AGE + MC 1d", query: "AGE", mode: "", mcDays: 1, snippetIds: ["safetynet"], planLine: "", starter: true },
    { id: "starter-gout", name: "Gout", query: "gout", mode: "", mcDays: null, snippetIds: ["safetynet"], planLine: "", starter: true },
  ];

  function sgtToday(date) {
    const d = date instanceof Date ? date : new Date();
    const t = new Date(d.getTime() + 8 * 60 * 60 * 1000);
    return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
  }

  function parseYmd(s) {
    const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    const t = new Date(Date.UTC(y, mo - 1, d));
    if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
    return { y: y, m: mo, d: d };
  }

  function toYmd(ymd) {
    const p = function (n) { return n < 10 ? "0" + n : String(n); };
    return ymd.y + "-" + p(ymd.m) + "-" + p(ymd.d);
  }

  function addDays(ymd, n) {
    const t = new Date(Date.UTC(ymd.y, ymd.m - 1, ymd.d) + n * 86400000);
    return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
  }

  function diffDays(a, b) {
    return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86400000);
  }

  function fmtYmd(ymd) {
    return ymd.d + " " + MONTHS[ymd.m - 1] + " " + ymd.y;
  }

  function resolveDay(from) {
    if (from == null || from === "") return sgtToday(new Date());
    if (typeof from === "string") return parseYmd(from);
    if (from instanceof Date && !isNaN(from.getTime())) return sgtToday(from);
    if (from && from.y && from.m && from.d) return parseYmd(toYmd(from));
    return null;
  }

  function whole(raw) {
    if (raw == null || String(raw).trim() === "") return { blank: true, value: 0 };
    if (!/^\d{1,3}$/.test(String(raw).trim())) return { error: true };
    return { value: Number(String(raw).trim()) };
  }

  function parseAge(input) {
    const src = input || {};
    const years = whole(src.years);
    const months = whole(src.months);
    if (years.error || months.error) return { error: "Enter age in whole years or months." };
    if (years.blank && months.blank) return { error: "Enter an age." };
    const y = years.blank ? 0 : years.value;
    const m = months.blank ? 0 : months.value;
    if (y > 120) return { error: "Enter an age." };
    if (y > 0 && m > 11) return { error: "Months are 0–11 when years are set. For infants, use months only." };
    if (y === 0 && m > 216) return { error: "Enter an age." };
    const total = y * 12 + m;
    return { years: Math.floor(total / 12), totalMonths: total };
  }

  function ageLabel(total) {
    if (total < 24) return total === 1 ? "1 month" : total + " months";
    const y = Math.floor(total / 12);
    const m = total % 12;
    const years = y === 1 ? "1 year" : y + " years";
    if (!m) return years;
    return years + " " + (m === 1 ? "1 month" : m + " months");
  }

  function sexOf(input) {
    const s = String((input && input.sex) || "").trim().toUpperCase();
    if (s === "M" || s === "MALE") return "M";
    if (s === "F" || s === "FEMALE") return "F";
    return "";
  }

  function flagOn(input, name) {
    const src = input || {};
    if (Array.isArray(src.flags)) return src.flags.indexOf(name) !== -1;
    if (src.flags && typeof src.flags === "object") return !!src.flags[name];
    return !!src[name];
  }

  function item(id, group, title, detail, plan, selected) {
    return { id: id, group: group, title: title, detail: detail, plan: plan, selected: selected !== false };
  }

  function counsellingText(items) {
    return (items || []).filter(function (row) { return row.selected; }).map(function (row) { return row.plan; }).join("\n");
  }

  function applyOverrides(items, overrides) {
    if (!overrides) return items;
    return items.map(function (row) {
      if (Object.prototype.hasOwnProperty.call(overrides, row.id)) {
        return Object.assign({}, row, { selected: !!overrides[row.id] });
      }
      return row;
    });
  }

  function vaccineAdvice(input) {
    const age = parseAge(input);
    if (age.error) return { ok: false, error: age.error, items: [], text: "" };
    const sex = sexOf(input);
    const pregnant = flagOn(input, "pregnant");
    const chronic = !!(flagOn(input, "dm") || flagOn(input, "heart") || flagOn(input, "lung") || flagOn(input, "renal") || (input && input.chronic));
    const years = age.years;
    const adult = years >= 18;
    const items = [];

    if (adult || pregnant) {
      const priority = years >= 65 || chronic || pregnant;
      items.push(item(
        "flu",
        "nais",
        "Influenza",
        priority ? "Annual. Priority: 65 or older, chronic disease, or pregnancy." : "Annual for adults.",
        priority
          ? "Influenza vaccine annually (priority: 65 or older, chronic disease, or pregnancy)."
          : "Influenza vaccine annually.",
        true
      ));
    }
    if (years >= 65 || (adult && chronic)) {
      items.push(item(
        "pneumo",
        "nais",
        "Pneumococcal",
        "PCV20 once, or PCV13 followed by PPSV23.",
        "Pneumococcal vaccine: PCV20 once, or PCV13 then PPSV23 (65 or older, or chronic disease).",
        true
      ));
    }
    if (years >= 60) {
      items.push(item("shingrix", "nais", "Shingrix", "2 doses, 2–6 months apart.", "Shingrix (shingles), 2 doses.", true));
    } else if (adult) {
      items.push(item("shingrix", "nais", "Shingrix", "If immunocompromised: 2 doses.", "Discuss Shingrix if immunocompromised.", false));
    }
    if (pregnant) {
      items.push(item("tdap", "nais", "Tdap", "Once at 16–32 weeks, each pregnancy.", "Tdap once at 16–32 weeks this pregnancy.", true));
    } else if (adult) {
      items.push(item("tdap", "nais", "Tdap", "One adult booster, then Td or Tdap every 10 years.", "Tdap booster if none given as an adult, then Td or Tdap every 10 years.", true));
    }
    if (sex === "F" && years >= 9 && years <= 26) {
      items.push(item(
        "hpv",
        "nais",
        "HPV",
        pregnant ? "Defer until after pregnancy. Females 9–26 years." : "Females 9–26 years. 2 doses if started before 15; 3 doses from 15.",
        pregnant
          ? "Defer HPV vaccine until after pregnancy (female, 9–26 years)."
          : "HPV vaccine if the series is not complete (female, 9–26 years).",
        !pregnant
      ));
    }
    if (adult) {
      items.push(item("hepb", "nais", "Hepatitis B", "3 doses if no documented series or non-immune.", "Hepatitis B, 3 doses, if unvaccinated or non-immune.", true));
      items.push(item(
        "mmr",
        "nais",
        "MMR",
        pregnant ? "Contraindicated in pregnancy. Give after delivery if non-immune." : "2 doses if non-immune.",
        pregnant
          ? "MMR is contraindicated in pregnancy. Check immunity and give after delivery if non-immune."
          : "MMR, 2 doses, if non-immune.",
        !pregnant
      ));
      items.push(item(
        "varicella",
        "nais",
        "Varicella",
        pregnant ? "Contraindicated in pregnancy. Give after delivery if non-immune." : "2 doses if non-immune.",
        pregnant
          ? "Varicella is contraindicated in pregnancy. Check immunity and give after delivery if non-immune."
          : "Varicella, 2 doses, if non-immune.",
        !pregnant
      ));
    }

    if (age.totalMonths < 216) {
      const band = NCIS_BANDS.filter(function (row) {
        return age.totalMonths >= row.min && age.totalMonths < row.max;
      })[0];
      if (band) {
        items.push(item("ncis-" + band.id, "ncis", "NCIS " + band.label, band.plan, band.plan, true));
      }
    }

    if (years >= 40 || (adult && chronic)) {
      items.push(item(
        "sfl-cvd",
        "sfl",
        "Cardiovascular, diabetes, lipids",
        years >= 40 ? "Screen for Life from age 40." : "From age 18 because of chronic disease.",
        years >= 40
          ? "Screen for Life: blood pressure, diabetes and lipids (from age 40)."
          : "Screen for Life: blood pressure, diabetes and lipids (from age 18, chronic disease).",
        true
      ));
    }
    if (years >= 50) {
      items.push(item("sfl-fit", "sfl", "Colorectal FIT", "Yearly from age 50.", "Colorectal screening: FIT yearly from age 50.", true));
    }
    if (sex === "F" && years >= 25 && years <= 29) {
      items.push(item("sfl-pap", "sfl", "Cervical Pap", "Every 3 years, age 25–29.", "Cervical screening: Pap smear every 3 years (age 25–29).", true));
    }
    if (sex === "F" && years >= 30 && years <= 69) {
      items.push(item("sfl-hpv", "sfl", "Cervical HPV DNA", "Every 5 years, age 30–69.", "Cervical screening: HPV DNA every 5 years (age 30–69).", true));
    }
    if (sex === "F" && years >= 40 && years <= 49) {
      items.push(item("sfl-mammo-discuss", "sfl", "Mammogram", "Discuss at age 40–49. Routine programme is 50–69, every 2 years.", "Discuss mammogram (age 40–49). Routine mammogram is every 2 years from 50 to 69.", true));
    }
    if (sex === "F" && years >= 50 && years <= 69) {
      items.push(item("sfl-mammo", "sfl", "Mammogram", "Every 2 years, age 50–69.", "Mammogram every 2 years (age 50–69).", true));
    }

    const picked = applyOverrides(items, input && input.overrides);
    return {
      ok: true,
      years: years,
      totalMonths: age.totalMonths,
      ageLabel: ageLabel(age.totalMonths),
      sex: sex,
      items: picked,
      text: counsellingText(picked),
    };
  }

  function rangePhrase(days, from) {
    const n = Number(days);
    if (!Number.isInteger(n) || n < 1 || n > 28) return null;
    const start = resolveDay(from);
    if (!start) return null;
    const end = addDays(start, n - 1);
    if (n === 1) return { start: start, end: end, phrase: "on " + fmtYmd(start) };
    return { start: start, end: end, phrase: "from " + fmtYmd(start) + " to " + fmtYmd(end) };
  }

  function sentences(ids, table) {
    return table.filter(function (row) { return (ids || []).indexOf(row.id) !== -1; }).map(function (row) { return row.sentence; });
  }

  function lightDuty(form) {
    const src = form || {};
    const range = rangePhrase(src.days, src.from);
    if (!range) return { ok: false, error: "Choose 1–28 days.", text: "" };
    const extra = sentences(src.restrictions, LIGHT_RESTRICTIONS);
    return { ok: true, text: ["Light duties " + range.phrase + "."].concat(extra).join(" "), warnings: [] };
  }

  function excuseActivities(form) {
    const src = form || {};
    const which = [];
    if (src.pe !== false) which.push("PE");
    if (src.cca !== false) which.push("CCA");
    if (src.swim !== false) which.push("swimming");
    if (!which.length) return { ok: false, error: "Pick at least one of PE, CCA, or swimming.", text: "" };
    const range = rangePhrase(src.days, src.from);
    if (!range) return { ok: false, error: "Choose 1–28 days.", text: "" };
    let list = which[0];
    if (which.length === 2) list = which[0] + " and " + which[1];
    if (which.length > 2) list = which.slice(0, -1).join(", ") + " and " + which[which.length - 1];
    return { ok: true, text: "Excuse " + list + " " + range.phrase + ".", warnings: [] };
  }

  function fitReturn(form) {
    const src = form || {};
    const where = src.place === "childcare" ? "childcare" : src.place === "school" ? "school" : "childcare or school";
    const extra = sentences(src.flags, FIT_FLAGS);
    return { ok: true, text: ["Fit to return to " + where + "."].concat(extra).join(" "), warnings: [] };
  }

  function fitnessToFly(form) {
    const src = form || {};
    const day = resolveDay(src.from);
    if (!day) return { ok: false, error: "Enter a valid date.", text: "" };
    const lines = ["Fitness to fly assessed on " + fmtYmd(day) + " (Singapore)."];
    const warnings = [];
    const weeksRaw = src.weeks;
    const hasWeeks = weeksRaw != null && String(weeksRaw).trim() !== "";
    if (hasWeeks) {
      if (!/^\d{1,2}$/.test(String(weeksRaw).trim())) return { ok: false, error: "Enter gestation in whole weeks.", text: "" };
      const w = Number(weeksRaw);
      const dRaw = src.days == null || String(src.days).trim() === "" ? "0" : String(src.days).trim();
      if (!/^\d$/.test(dRaw)) return { ok: false, error: "Days are 0–6.", text: "" };
      const d = Number(dRaw);
      if (w > 45 || d > 6) return { ok: false, error: "Enter gestation as weeks and days.", text: "" };
      const gaDays = w * 7 + d;
      const multiple = !!src.multiple;
      const limit = multiple ? 32 : 36;
      const kind = multiple ? "multiple pregnancy" : "singleton pregnancy";
      const label = w + "+" + d + "w";
      if (gaDays >= limit * 7) {
        warnings.push("over-limit");
        lines.push("Not fit to fly on standard airline rules: " + kind + " at " + label + " (usual limit " + limit + " weeks).");
      } else if (gaDays >= 28 * 7) {
        warnings.push("certificate-window");
        lines.push("Fit to fly with a certificate: " + kind + " at " + label + ". Most airlines ask from 28 weeks and decline " + (multiple ? "a multiple pregnancy" : "a singleton") + " from " + limit + " weeks.");
      } else {
        lines.push(kind.charAt(0).toUpperCase() + kind.slice(1) + " at " + label + ". A certificate is not usually required before 28 weeks (usual limit " + limit + " weeks).");
      }
    }
    if (src.ear) lines.push("No acute ear or sinus disease. Fit with respect to barotrauma risk.");
    if (src.dvt !== false) lines.push("Advise hydration and calf movement or walking on the flight to lower DVT risk.");
    return { ok: true, text: lines.join(" "), warnings: warnings };
  }

  function certificate(form) {
    const kind = form && form.kind;
    if (kind === "excuse") return excuseActivities(form);
    if (kind === "fit") return fitReturn(form);
    if (kind === "fly") return fitnessToFly(form);
    return lightDuty(form);
  }

  function antenatal(input) {
    const src = input || {};
    const today = resolveDay(src.today);
    if (!today) return { ok: false, error: "Enter today's date." };
    let lmp = null;
    if (src.mode === "scan") {
      const scan = parseYmd(src.scanDate);
      if (!scan) return { ok: false, error: "Enter the scan date as YYYY-MM-DD." };
      if (!/^\d{1,2}$/.test(String(src.scanWeeks == null ? "" : src.scanWeeks).trim())) {
        return { ok: false, error: "Enter gestation at the scan in whole weeks." };
      }
      const w = Number(src.scanWeeks);
      const dRaw = src.scanDays == null || String(src.scanDays).trim() === "" ? "0" : String(src.scanDays).trim();
      if (!/^\d$/.test(dRaw)) return { ok: false, error: "Scan days are 0–6." };
      const d = Number(dRaw);
      if (w > 42 || d > 6) return { ok: false, error: "Enter gestation at the scan as weeks and days." };
      if (diffDays(today, scan) > 0) return { ok: false, error: "That scan date is after today." };
      lmp = addDays(scan, -(w * 7 + d));
    } else {
      lmp = parseYmd(src.lmp);
      if (!lmp) return { ok: false, error: "Enter LMP as YYYY-MM-DD." };
    }
    const gaDays = diffDays(lmp, today);
    if (gaDays < 0) return { ok: false, error: "That date is after today." };
    if (gaDays > 50 * 7) return { ok: false, error: "That date is too far back." };
    const weeks = Math.floor(gaDays / 7);
    const days = gaDays % 7;
    const trimester = weeks < 14 ? "1st" : weeks < 28 ? "2nd" : "3rd";
    const edd = addDays(lmp, 280);
    const milestones = MILESTONES.map(function (row) {
      let status = "upcoming";
      if (gaDays > row.end) status = "passed";
      else if (gaDays >= row.start) status = "due";
      return {
        id: row.id,
        label: row.label,
        window: row.window,
        status: status,
        startDay: row.start,
        fromText: fmtYmd(addDays(lmp, row.start)),
        toText: fmtYmd(addDays(lmp, row.end)),
      };
    });
    const due = milestones.filter(function (row) { return row.status === "due"; }).sort(function (a, b) {
      return b.startDay - a.startDay;
    });
    let sentence = "Antenatal: G at " + weeks + "+" + days + "w (" + trimester + " trimester), EDD " + fmtYmd(edd) + ".";
    if (due.length) {
      const names = due.map(function (row) { return row.label + " (" + row.window + ")"; });
      let joined = names[0];
      if (names.length === 2) joined = names[0] + " and " + names[1];
      if (names.length > 2) joined = names.slice(0, -1).join(", ") + " and " + names[names.length - 1];
      sentence += " Due for " + joined + ".";
    }
    return {
      ok: true,
      weeks: weeks,
      days: days,
      gaText: weeks + "+" + days,
      trimester: trimester,
      eddText: fmtYmd(edd),
      lmpText: fmtYmd(lmp),
      milestones: milestones,
      sentence: sentence,
    };
  }

  function sectionKind(line) {
    const n = String(line || "").trim().toLowerCase().replace(/[.;:]+$/g, "").replace(/\s+/g, " ");
    if (/^(o\/e|oe|on examination|exam|examination)$/.test(n)) return "exam";
    if (/^(imp|impression|dx|diagnosis)$/.test(n)) return "imp";
    if (/^(plan|plans)$/.test(n)) return "plan";
    if (/^advice$/.test(n)) return "advice";
    if (/^(ix|investigation|investigations)$/.test(n)) return "ix";
    if (/^(hx|history)$/.test(n)) return "hx";
    return null;
  }

  function insertIntoPlan(note, text) {
    const incoming = String(text || "").split("\n").map(function (line) { return line.trim(); }).filter(Boolean);
    const src = String(note || "");
    if (!incoming.length) return src;
    const have = {};
    src.split("\n").forEach(function (line) {
      const key = line.trim().toLowerCase();
      if (key) have[key] = true;
    });
    const fresh = incoming.filter(function (line) { return !have[line.toLowerCase()]; });
    if (!fresh.length) return src.replace(/\n+$/, "");
    const lines = src.split("\n");
    let planAt = -1;
    let next = lines.length;
    for (let i = 0; i < lines.length; i++) {
      const kind = sectionKind(lines[i]);
      if (kind === "plan" && planAt < 0) planAt = i;
      else if (planAt >= 0 && kind) { next = i; break; }
    }
    if (planAt < 0) {
      const trimmed = src.replace(/\s+$/, "");
      return (trimmed ? trimmed + "\n" : "") + fresh.join("\n");
    }
    const before = lines.slice(0, next);
    while (before.length && !String(before[before.length - 1]).trim()) before.pop();
    const after = lines.slice(next);
    const out = before.concat(fresh);
    if (!after.length) return out.join("\n");
    return out.concat([""]).concat(after).join("\n");
  }

  function readNumber(raw) {
    if (raw == null || String(raw).trim() === "") return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }

  function steroidEquiv(fromId, mg) {
    const from = STEROIDS.filter(function (row) { return row.id === fromId; })[0];
    const dose = readNumber(mg);
    if (!from || dose == null || dose < 0) return { ok: false, error: "Enter a steroid dose.", rows: [] };
    const rows = STEROIDS.map(function (row) {
      return { id: row.id, label: row.label, mg: Math.round((dose * row.mg / from.mg) * 100) / 100 };
    });
    const text = "Steroid equivalent of " + from.label.toLowerCase() + " " + trimNum(dose) + " mg: " + rows.map(function (row) {
      return row.label.toLowerCase() + " " + trimNum(row.mg) + " mg";
    }).join(", ") + ".";
    return { ok: true, rows: rows, text: text };
  }

  function trimNum(n) {
    return (Math.round(Number(n) * 100) / 100).toFixed(2).replace(/\.00$/, "").replace(/(\.\d)0$/, "$1");
  }

  function correctedCalcium(ca, albumin) {
    const c = readNumber(ca);
    const a = readNumber(albumin);
    if (c == null || a == null) {
      return { ok: false, error: "Enter calcium in mmol/L and albumin in g/L." };
    }
    const corrected = Math.round((c + 0.02 * (40 - a)) * 100) / 100;
    return {
      ok: true,
      mmol: corrected,
      text: "Corrected calcium " + trimNum(corrected) + " mmol/L (total " + trimNum(c) + " mmol/L, albumin " + trimNum(a) + " g/L).",
    };
  }

  function hba1cConvert(input) {
    const src = input || {};
    const v = readNumber(src.value);
    if (v == null) return { ok: false, error: "Enter a value." };
    let pct;
    if (src.kind === "ifcc") pct = v / 10.929 + 2.15;
    else if (src.kind === "eagMmol") pct = (v + 2.59) / 1.59;
    else if (src.kind === "eagMg") pct = (v + 46.7) / 28.7;
    else if (src.kind === "pct") pct = v;
    else return { ok: false, error: "Choose a unit." };
    const ifcc = Math.round((pct - 2.15) * 10.929);
    const eagMg = Math.round(28.7 * pct - 46.7);
    const eagMmol = Math.round((1.59 * pct - 2.59) * 10) / 10;
    const shown = Math.round(pct * 10) / 10;
    return {
      ok: true,
      pct: shown,
      ifcc: ifcc,
      eagMmol: eagMmol,
      eagMg: eagMg,
      text: "HbA1c " + trimNum(shown) + "% (" + ifcc + " mmol/mol), eAG " + trimNum(eagMmol) + " mmol/L (" + eagMg + " mg/dL).",
    };
  }

  function labConvert(input) {
    const src = input || {};
    const factor = LAB_FACTORS[src.analyte];
    const v = readNumber(src.value);
    if (!factor || v == null) return { ok: false, error: "Enter a number." };
    const mmol = src.from === "mg" ? v / factor : v;
    const mg = src.from === "mg" ? v : v * factor;
    const mmolR = Math.round(mmol * 100) / 100;
    const mgR = Math.round(mg * 10) / 10;
    return {
      ok: true,
      mmol: mmolR,
      mg: mgR,
      text: LAB_NAMES[src.analyte] + " " + trimNum(mmolR) + " mmol/L ≈ " + trimNum(mgR) + " mg/dL.",
    };
  }

  function phiFree(text) {
    const s = String(text || "");
    return !NRIC_RE.test(s) && !EMAIL_RE.test(s) && !PHONE_RE.test(s) && !PHI_WORD_RE.test(s);
  }

  function cleanLine(value, max) {
    const text = String(value == null ? "" : value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim();
    if (!text || text.length > max || !phiFree(text)) return "";
    return text;
  }

  function newId(prefix) {
    return prefix + "-" + Math.random().toString(36).slice(2, 10);
  }

  function normalizeBundle(raw, snippetIds) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const name = cleanLine(raw.name, 40);
    const templateId = String(raw.templateId || "");
    const mode = raw.mode === "tele" ? "tele" : raw.mode === "clinic" ? "clinic" : "";
    if (!name || !ID_RE.test(templateId) || !mode) return null;
    let mcDays = null;
    if (raw.mcDays != null && raw.mcDays !== "") {
      const n = Number(raw.mcDays);
      if (MC_DAYS.indexOf(n) === -1) return null;
      mcDays = n;
    }
    const allowed = {};
    BUILTIN_SNIPPET_IDS.forEach(function (id) { allowed[id] = true; });
    (snippetIds || []).forEach(function (id) { allowed[id] = true; });
    if (!Array.isArray(raw.snippetIds)) return null;
    const ids = [];
    for (let i = 0; i < raw.snippetIds.length; i++) {
      const id = String(raw.snippetIds[i] || "");
      if (!allowed[id] || ids.indexOf(id) !== -1) return null;
      ids.push(id);
    }
    const planLine = raw.planLine == null || String(raw.planLine).trim() === "" ? "" : cleanLine(raw.planLine, 240);
    if (raw.planLine && String(raw.planLine).trim() && !planLine) return null;
    const id = ID_RE.test(String(raw.id || "")) ? String(raw.id) : "";
    if (!id) return null;
    return { id: id, name: name, templateId: templateId, mode: mode, mcDays: mcDays, snippetIds: ids, planLine: planLine };
  }

  function captureBundle(input) {
    const id = (input && input.id) || newId("b");
    const bundle = normalizeBundle(Object.assign({}, input, { id: id }), input && input.knownSnippetIds);
    if (!bundle) return { ok: false, error: "Name, template, and mode are required. No phone numbers or NRIC." };
    return { ok: true, bundle: bundle };
  }

  function readBundles(raw) {
    let data;
    try { data = JSON.parse(raw || "[]"); } catch (err) { return []; }
    if (!Array.isArray(data)) return [];
    const out = [];
    data.forEach(function (row) {
      const bundle = normalizeBundle(row, (row && row.snippetIds) || []);
      if (bundle) out.push(bundle);
    });
    return out.slice(0, 40);
  }

  function bundleActions(bundle, catalog) {
    const byId = {};
    (catalog || []).forEach(function (row) { if (row && row.id) byId[row.id] = row; });
    const texts = [];
    (bundle.snippetIds || []).forEach(function (id) {
      if (byId[id] && byId[id].text) texts.push(byId[id].text);
    });
    return { mcDays: bundle.mcDays || null, snippetTexts: texts, planLine: bundle.planLine || "" };
  }

  function resolveBundleTemplate(bundle, templates, search) {
    const list = Array.isArray(templates) ? templates : [];
    if (bundle && bundle.templateId) {
      const hit = list.filter(function (row) { return row && row.id === bundle.templateId; })[0];
      if (hit) return hit;
    }
    if (bundle && bundle.query && typeof search === "function") {
      const hits = search(list, bundle.query) || [];
      if (hits[0]) return hits[0].template || hits[0];
    }
    return null;
  }

  function readIdList(raw) {
    let data;
    try { data = JSON.parse(raw || "[]"); } catch (err) { return []; }
    if (!Array.isArray(data)) return [];
    return data.filter(function (id) { return typeof id === "string" && ID_RE.test(id); }).slice(0, 500);
  }

  function readSnippetExport(raw) {
    let data;
    try { data = JSON.parse(raw || "[]"); } catch (err) { return []; }
    if (!Array.isArray(data)) return [];
    const out = [];
    data.forEach(function (row) {
      if (!row || typeof row !== "object") return;
      const id = String(row.id || "");
      const label = cleanLine(row.label, 32);
      const text = cleanLine(row.text, 500);
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(id) || !label || !text) return;
      out.push({ id: id, label: label, text: text });
    });
    return out.slice(0, 24);
  }

  function bannedKey(key) {
    return !!BANNED_KEYS[String(key || "").toLowerCase()];
  }

  function normalizePins(list) {
    if (!Array.isArray(list) || list.length > 4) return null;
    const out = [];
    const seen = {};
    for (let i = 0; i < list.length; i++) {
      const id = list[i];
      if (typeof id !== "string" || !PIN_RE.test(id) || seen[id]) return null;
      seen[id] = true;
      out.push(id);
    }
    return out;
  }

  function normalizeTheme(value) {
    if (value == null || value === "" || value === "system") return "system";
    if (value === "light" || value === "dark") return value;
    return null;
  }

  function readTheme(storage) {
    const store = storage || { getItem: function () { return null; } };
    const raw = store.getItem(THEME_KEY);
    if (raw == null || raw === "") return "system";
    return normalizeTheme(raw) || "system";
  }

  function writeTheme(storage, value) {
    const theme = normalizeTheme(value);
    if (!theme || !storage || typeof storage.setItem !== "function") return false;
    storage.setItem(THEME_KEY, theme);
    return true;
  }

  function readPins(storage) {
    const store = storage || { getItem: function () { return null; } };
    const raw = store.getItem(PIN_KEY);
    if (raw == null || raw === "") return DEFAULT_PINS.slice();
    let data;
    try { data = JSON.parse(raw); } catch (err) { return DEFAULT_PINS.slice(); }
    const pins = normalizePins(data);
    return pins ? pins.slice() : DEFAULT_PINS.slice();
  }

  function writePins(storage, list) {
    const pins = normalizePins(list);
    if (!pins || !storage || typeof storage.setItem !== "function") return false;
    storage.setItem(PIN_KEY, JSON.stringify(pins));
    return true;
  }

  function exportSettings(storage) {
    const store = storage || { getItem: function () { return null; } };
    return {
      version: 1,
      kind: "willow-templates-settings",
      starred: {
        clinic: readIdList(store.getItem(STARRED_KEYS.clinic)),
        tele: readIdList(store.getItem(STARRED_KEYS.tele)),
      },
      snippets: readSnippetExport(store.getItem(SNIPPET_KEY)),
      bundles: readBundles(store.getItem(BUNDLE_KEY)),
      pinned: readPins(store),
      theme: readTheme(store),
      macros: readMacros(store),
      density: readDensity(store),
    };
  }

  function onlyKeys(obj, allowed) {
    return Object.keys(obj).every(function (key) { return allowed.indexOf(key) !== -1 && !bannedKey(key); });
  }

  function copyMacro(row) {
    return { id: row.id, label: row.label, text: row.text };
  }

  function normalizeMacro(row, seen) {
    if (!row || typeof row !== "object" || Array.isArray(row)) return null;
    if (!onlyKeys(row, ["id", "label", "text"])) return null;
    const id = String(row.id || "");
    const label = cleanLine(row.label, 32);
    const text = cleanLine(row.text, 240);
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(id) || !label || !text || seen[id]) return null;
    seen[id] = true;
    return { id: id, label: label, text: text };
  }

  function normalizeMacroList(list) {
    if (!Array.isArray(list) || list.length > 16) return null;
    const seen = {};
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const row = normalizeMacro(list[i], seen);
      if (!row) return null;
      out.push(row);
    }
    return out;
  }

  function readMacros(storage) {
    const store = storage || { getItem: function () { return null; } };
    const raw = store.getItem(MACRO_KEY);
    if (raw == null || raw === "") return DEFAULT_MACROS.map(copyMacro);
    let data;
    try { data = JSON.parse(raw); } catch (err) { return DEFAULT_MACROS.map(copyMacro); }
    if (!Array.isArray(data)) return DEFAULT_MACROS.map(copyMacro);
    if (!data.length) return [];
    const seen = {};
    const out = [];
    for (let i = 0; i < data.length && out.length < 16; i++) {
      const row = normalizeMacro(data[i], seen);
      if (row) out.push(row);
    }
    return out.length ? out : DEFAULT_MACROS.map(copyMacro);
  }

  function writeMacros(storage, list) {
    const next = normalizeMacroList(list);
    if (!next || !storage || typeof storage.setItem !== "function") return false;
    storage.setItem(MACRO_KEY, JSON.stringify(next));
    return true;
  }

  function addMacro(storage, input) {
    const list = readMacros(storage);
    if (list.length >= 16) return { ok: false, error: "Sixteen macros already. Remove one first." };
    const row = {
      id: "m-" + Math.random().toString(36).slice(2, 8),
      label: input && input.label,
      text: input && input.text,
    };
    const next = normalizeMacroList(list.concat([row]));
    if (!next || next.length !== list.length + 1) return { ok: false, error: "A label and a line are required. No phone number or NRIC." };
    if (!writeMacros(storage, next)) return { ok: false, error: "Could not save macros on this device." };
    return { ok: true, id: row.id, macros: next };
  }

  function updateMacro(storage, id, input) {
    const list = readMacros(storage);
    let found = false;
    const draft = list.map(function (row) {
      if (row.id !== id) return row;
      found = true;
      return { id: row.id, label: input && input.label, text: input && input.text };
    });
    if (!found) return { ok: false, error: "That macro is not on this device." };
    const next = normalizeMacroList(draft);
    if (!next) return { ok: false, error: "A label and a line are required. No phone number or NRIC." };
    if (!writeMacros(storage, next)) return { ok: false, error: "Could not save macros on this device." };
    return { ok: true, macros: next };
  }

  function removeMacro(storage, id) {
    const list = readMacros(storage).filter(function (row) { return row.id !== id; });
    if (!writeMacros(storage, list)) return { ok: false, error: "Could not save macros on this device." };
    return { ok: true, macros: list };
  }

  function moveMacro(storage, id, dir) {
    const list = readMacros(storage);
    let index = -1;
    for (let i = 0; i < list.length; i++) if (list[i].id === id) index = i;
    const nextIndex = index + (dir < 0 ? -1 : 1);
    if (index < 0 || nextIndex < 0 || nextIndex >= list.length) return { ok: false, error: "That macro cannot move further." };
    const next = list.slice();
    const row = next.splice(index, 1)[0];
    next.splice(nextIndex, 0, row);
    if (!writeMacros(storage, next)) return { ok: false, error: "Could not save macros on this device." };
    return { ok: true, macros: next };
  }

  function resetMacros(storage) {
    const next = DEFAULT_MACROS.map(copyMacro);
    if (!writeMacros(storage, next)) return { ok: false, error: "Could not save macros on this device." };
    return { ok: true, macros: next };
  }

  function readDensity(storage) {
    const store = storage || { getItem: function () { return null; } };
    return store.getItem(DENSITY_KEY) === "compact" ? "compact" : "comfortable";
  }

  function writeDensity(storage, value) {
    if ((value !== "compact" && value !== "comfortable") || !storage || typeof storage.setItem !== "function") return false;
    storage.setItem(DENSITY_KEY, value);
    return true;
  }

  function importSettings(storage, raw) {
    if (storage && typeof storage.getItem !== "function") return { ok: false, error: "Cannot read settings on this device." };
    const text = typeof raw === "string" ? raw : "";
    if (!text || text.length > 100000) return { ok: false, error: "That file is not a settings backup." };
    if (!phiFree(text)) return { ok: false, error: "That file looks like it contains a phone number or NRIC. Settings backups do not." };
    let data;
    try { data = JSON.parse(text); } catch (err) { return { ok: false, error: "That file is not a settings backup." }; }
    if (!data || typeof data !== "object" || Array.isArray(data)) return { ok: false, error: "That file is not a settings backup." };
    if (data.version !== 1 || data.kind !== "willow-templates-settings") return { ok: false, error: "That file is not a settings backup." };
    if (!onlyKeys(data, ["version", "kind", "starred", "snippets", "bundles", "pinned", "theme", "macros", "density"])) return { ok: false, error: "That file has fields this app does not keep." };
    if (!data.starred || typeof data.starred !== "object" || Array.isArray(data.starred) || !onlyKeys(data.starred, ["clinic", "tele"])) {
      return { ok: false, error: "Starred templates were not in the expected shape." };
    }
    const starred = { clinic: [], tele: [] };
    if (!Array.isArray(data.starred.clinic) || !Array.isArray(data.starred.tele)) {
      return { ok: false, error: "Starred templates were not in the expected shape." };
    }
    for (let i = 0; i < data.starred.clinic.length; i++) {
      if (typeof data.starred.clinic[i] !== "string" || !ID_RE.test(data.starred.clinic[i])) return { ok: false, error: "A starred id was not a template id." };
      starred.clinic.push(data.starred.clinic[i]);
    }
    for (let j = 0; j < data.starred.tele.length; j++) {
      if (typeof data.starred.tele[j] !== "string" || !ID_RE.test(data.starred.tele[j])) return { ok: false, error: "A starred id was not a template id." };
      starred.tele.push(data.starred.tele[j]);
    }
    if (!Array.isArray(data.snippets) || !Array.isArray(data.bundles)) return { ok: false, error: "Snippets or bundles were not in the expected shape." };
    if (data.snippets.length > 24 || data.bundles.length > 40) return { ok: false, error: "That backup is larger than this app keeps." };
    const snippets = [];
    const seenSnip = {};
    for (let s = 0; s < data.snippets.length; s++) {
      const row = data.snippets[s];
      if (!row || typeof row !== "object" || Array.isArray(row) || !onlyKeys(row, ["id", "label", "text"])) {
        return { ok: false, error: "A snippet was not in the expected shape." };
      }
      const id = String(row.id || "");
      const label = cleanLine(row.label, 32);
      const body = cleanLine(row.text, 500);
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(id) || !label || !body || seenSnip[id]) {
        return { ok: false, error: "A snippet was empty or looked like a phone number or NRIC." };
      }
      seenSnip[id] = true;
      snippets.push({ id: id, label: label, text: body });
    }
    const known = snippets.map(function (row) { return row.id; });
    const bundles = [];
    const seenBundle = {};
    for (let b = 0; b < data.bundles.length; b++) {
      const row = data.bundles[b];
      if (!row || typeof row !== "object" || Array.isArray(row) || !onlyKeys(row, ["id", "name", "templateId", "mode", "mcDays", "snippetIds", "planLine"])) {
        return { ok: false, error: "A bundle was not in the expected shape." };
      }
      const bundle = normalizeBundle(row, known);
      if (!bundle || seenBundle[bundle.id]) return { ok: false, error: "A bundle was incomplete or looked like a phone number or NRIC." };
      seenBundle[bundle.id] = true;
      bundles.push(bundle);
    }
    let pins = null;
    if (Object.prototype.hasOwnProperty.call(data, "pinned")) {
      pins = normalizePins(data.pinned);
      if (!pins) return { ok: false, error: "Pinned tools were not in the expected shape." };
    }
    let theme = null;
    if (Object.prototype.hasOwnProperty.call(data, "theme")) {
      theme = normalizeTheme(data.theme);
      if (!theme) return { ok: false, error: "Theme was not light, dark, or system." };
    }
    let macros = null;
    if (Object.prototype.hasOwnProperty.call(data, "macros")) {
      macros = normalizeMacroList(data.macros);
      if (!macros) return { ok: false, error: "A quick macro was empty or looked like a phone number or NRIC." };
    }
    let density = null;
    if (Object.prototype.hasOwnProperty.call(data, "density")) {
      if (data.density !== "comfortable" && data.density !== "compact") return { ok: false, error: "Density was not comfortable or compact." };
      density = data.density;
    }
    if (storage) {
      storage.setItem(STARRED_KEYS.clinic, JSON.stringify(starred.clinic));
      storage.setItem(STARRED_KEYS.tele, JSON.stringify(starred.tele));
      storage.setItem(SNIPPET_KEY, JSON.stringify(snippets));
      storage.setItem(BUNDLE_KEY, JSON.stringify(bundles));
      if (pins) storage.setItem(PIN_KEY, JSON.stringify(pins));
      if (theme) storage.setItem(THEME_KEY, theme);
      if (Array.isArray(macros)) storage.setItem(MACRO_KEY, JSON.stringify(macros));
      if (density) storage.setItem(DENSITY_KEY, density);
    }
    return {
      ok: true,
      starred: starred,
      snippets: snippets,
      bundles: bundles,
      pinned: pins,
      theme: theme,
      macros: macros,
      density: density,
      message: "Imported " + bundles.length + " bundles, " + snippets.length + " snippets, " + (starred.clinic.length + starred.tele.length) + " stars." + (pins ? " " + pins.length + " pins." : ""),
    };
  }

  return {
    BUNDLE_KEY: BUNDLE_KEY,
    SNIPPET_KEY: SNIPPET_KEY,
    PIN_KEY: PIN_KEY,
    THEME_KEY: THEME_KEY,
    MACRO_KEY: MACRO_KEY,
    DENSITY_KEY: DENSITY_KEY,
    DEFAULT_MACROS: DEFAULT_MACROS,
    readTheme: readTheme,
    writeTheme: writeTheme,
    readMacros: readMacros,
    writeMacros: writeMacros,
    addMacro: addMacro,
    updateMacro: updateMacro,
    removeMacro: removeMacro,
    moveMacro: moveMacro,
    resetMacros: resetMacros,
    readDensity: readDensity,
    writeDensity: writeDensity,
    normalizeTheme: normalizeTheme,
    DEFAULT_PINS: DEFAULT_PINS,
    STARRED_KEYS: STARRED_KEYS,
    BUILTIN_SNIPPET_IDS: BUILTIN_SNIPPET_IDS,
    GROUP_LABELS: GROUP_LABELS,
    CERT_DAYS: CERT_DAYS,
    LIGHT_RESTRICTIONS: LIGHT_RESTRICTIONS,
    FIT_FLAGS: FIT_FLAGS,
    STEROIDS: STEROIDS,
    STARTERS: STARTERS,
    sgtToday: sgtToday,
    parseYmd: parseYmd,
    toYmd: toYmd,
    addDays: addDays,
    fmtYmd: fmtYmd,
    vaccineAdvice: vaccineAdvice,
    counsellingText: counsellingText,
    rangePhrase: rangePhrase,
    lightDuty: lightDuty,
    excuseActivities: excuseActivities,
    fitReturn: fitReturn,
    fitnessToFly: fitnessToFly,
    certificate: certificate,
    antenatal: antenatal,
    insertIntoPlan: insertIntoPlan,
    steroidEquiv: steroidEquiv,
    correctedCalcium: correctedCalcium,
    hba1cConvert: hba1cConvert,
    labConvert: labConvert,
    captureBundle: captureBundle,
    readBundles: readBundles,
    bundleActions: bundleActions,
    resolveBundleTemplate: resolveBundleTemplate,
    exportSettings: exportSettings,
    importSettings: importSettings,
    readPins: readPins,
    writePins: writePins,
    normalizePins: normalizePins,
    phiFree: phiFree,
  };
});
