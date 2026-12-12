// On-device Phase 5 helpers: command palette ranking, dengue / emergency /
// MD131 reference, derm / eye / ear guidance, fingertip-unit maths, and
// print-sheet formatting.
//
// Nothing here talks to the network or stores a name, NRIC, phone
// number, or date of birth. Pinned tool ids live in the Phase 4
// settings backup (willow_templates_pinned_tools_v1). Checklist ticks,
// doses, and letter text stay in memory.
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Phase5Tools = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  function fold(s) {
    return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
  }

  function round2(n) {
    return Math.round((n + Number.EPSILON) * 100) / 100;
  }

  function tool(row) {
    return {
      id: row.id,
      label: row.label,
      short: row.short || row.label,
      group: row.group,
      aliases: row.aliases || [],
      action: row.action,
      hub: !!row.hub,
      pinnable: !!row.pinnable,
      standalone: row.standalone !== false,
    };
  }

  const TOOLS = [
    tool({ id: "paeds", label: "Paeds dose", short: "Paeds", group: "Calculators", action: "paeds", hub: true, pinnable: true, aliases: ["paeds", "paediatric", "pediatric", "syrup", "paracetamol dose"] }),
    tool({ id: "scores", label: "Scores", short: "Scores", group: "Calculators", action: "score:centor", hub: true, pinnable: true, aliases: ["scores", "score", "calculator"] }),
    tool({ id: "edd", label: "EDD", short: "EDD", group: "Calculators", action: "edd", hub: true, pinnable: true, aliases: ["edd", "lmp", "antenatal", "gestation", "naegele"] }),
    tool({ id: "convert", label: "Convert", short: "Convert", group: "Calculators", action: "convert", hub: true, pinnable: true, aliases: ["convert", "converter", "steroid equivalent", "corrected calcium"] }),
    tool({ id: "centor", label: "Centor", short: "Centor", group: "Scores", action: "score:centor", aliases: ["centor", "mcisaac", "strep"] }),
    tool({ id: "crb", label: "CRB-65", short: "CRB-65", group: "Scores", action: "score:crb", aliases: ["crb", "crb65", "crb-65", "pneumonia score"] }),
    tool({ id: "ottawa", label: "Ottawa", short: "Ottawa", group: "Scores", action: "score:ottawa", aliases: ["ottawa", "ankle", "ottawa ankle"] }),
    tool({ id: "wells", label: "Wells", short: "Wells", group: "Scores", action: "score:wells", aliases: ["wells", "dvt", "wells dvt"] }),
    tool({ id: "cha", label: "CHA2DS2-VASc", short: "CHA2DS2", group: "Scores", action: "score:cha", aliases: ["cha2ds2", "cha2ds2-vasc", "chads", "vasc", "atrial fibrillation"] }),
    tool({ id: "egfr", label: "eGFR", short: "eGFR", group: "Scores", action: "score:egfr", aliases: ["egfr", "ckd-epi", "ckd", "creatinine", "gfr"] }),
    tool({ id: "bmi", label: "BMI", short: "BMI", group: "Scores", action: "score:bmi", aliases: ["bmi", "hpb", "asian bmi"] }),
    tool({ id: "mood", label: "PHQ-2 / GAD-7", short: "PHQ-2", group: "Scores", action: "score:mood", aliases: ["phq", "phq-2", "phq2", "gad", "gad-7", "gad7", "anxiety", "depression"] }),
    tool({ id: "chronic", label: "Chronic", short: "Chronic", group: "Note", action: "chronic", hub: true, pinnable: true, aliases: ["chronic", "diabetes review", "hba1c review"] }),
    tool({ id: "patient", label: "Patient copy", short: "Patient copy", group: "Note", action: "patient", hub: true, pinnable: true, aliases: ["patient copy", "handout", "patient chat"] }),
    tool({ id: "referral", label: "Referral / Memo", short: "Referral", group: "Note", action: "referral", hub: true, pinnable: true, aliases: ["referral", "memo", "letter"] }),
    tool({ id: "vaccines", label: "Vaccines", short: "Vaccines", group: "Note", action: "vaccines", hub: true, pinnable: true, aliases: ["vaccines", "vaccine", "nais", "ncis", "screen for life"] }),
    tool({ id: "certs", label: "Certs", short: "Certs", group: "Note", action: "certs", hub: true, pinnable: true, aliases: ["certs", "certificate", "light duty", "fit to fly", "medical certificate"] }),
    tool({ id: "save", label: "Save bundle", short: "Save bundle", group: "Note", action: "save", hub: true, pinnable: true, aliases: ["save bundle"] }),
    tool({ id: "sgref", label: "SG Ref", short: "SG Ref", group: "Reference", action: "ref:targets", hub: true, pinnable: true, aliases: ["sg ref", "sgref", "moh targets"] }),
    tool({ id: "g6pd", label: "G6PD", short: "G6PD", group: "Reference", action: "ref:g6pd", aliases: ["g6pd", "favism", "nitrofurantoin g6pd"] }),
    tool({ id: "antibiotics", label: "Antibiotics", short: "Antibiotics", group: "Reference", action: "ref:antibiotics", aliases: ["antibiotics", "antibiotic", "abx"] }),
    tool({ id: "pregnancy", label: "Pregnancy", short: "Pregnancy", group: "Reference", action: "ref:pregnancy", aliases: ["pregnancy", "lactation", "breastfeeding"] }),
    tool({ id: "targets", label: "Targets", short: "Targets", group: "Reference", action: "ref:targets", aliases: ["targets", "ldl target", "bp target"] }),
    tool({ id: "dengue", label: "Dengue / Acute", short: "Dengue/Acute", group: "Reference", action: "dengue", hub: true, pinnable: true, aliases: ["dengue", "acute", "emergency", "anaphylaxis", "adrenaline", "notifiable", "md131"] }),
    tool({ id: "derm", label: "Derm / ENT", short: "Derm/ENT", group: "Reference", action: "derm", hub: true, pinnable: true, aliases: ["derm", "steroid ladder", "ftu", "fingertip", "red eye", "eye drops", "otitis", "ear drops", "sofradex"] }),
    tool({ id: "renal", label: "Renal / Rx Safety", short: "Renal", group: "Reference", action: "renal", hub: true, pinnable: true, aliases: ["renal", "rx safety", "drug safety", "metformin", "nitrofurantoin", "doac", "beers", "triple whammy", "interaction"] }),
    tool({ id: "labs", label: "Labs", short: "Labs", group: "Calculators", action: "labs", hub: true, pinnable: true, aliases: ["labs", "lab", "fbc", "anaemia", "anemia", "mentzer", "lft", "r-factor", "r factor", "tft", "tsh", "kdigo", "acr"] }),
    tool({ id: "wound", label: "Wound / MSK", short: "Wound", group: "Reference", action: "wound", hub: true, pinnable: true, aliases: ["wound", "msk", "tetanus", "lignocaine", "lidocaine", "suture", "ottawa knee", "wells pe", "perc", "burn", "aftercare"] }),
    tool({ id: "escalate", label: "Escalate", short: "Escalate", group: "Note", action: "escalate", hub: true, pinnable: true, aliases: ["escalate", "red flag", "a&e", "a and e", "in-person", "in person", "995"] }),
    tool({ id: "theme", label: "Theme", short: "Theme", group: "Library", action: "theme", hub: true, pinnable: true, aliases: ["theme", "dark", "light", "dark mode", "glare"] }),
    tool({ id: "cv", label: "CV / BP", short: "CV / BP", group: "Calculators", action: "cv", hub: true, pinnable: true, aliases: ["cv", "bp", "blood pressure", "statin", "ldl", "sadmans", "sick day"] }),
    tool({ id: "resp", label: "Resp / Asthma", short: "Resp", group: "Calculators", action: "resp", hub: true, pinnable: true, aliases: ["resp", "asthma", "act", "mmrc", "pefr", "peak flow", "gina", "inhaler", "action plan"] }),
    tool({ id: "wh", label: "WH / STI / Travel", short: "WH", group: "Reference", action: "wh", hub: true, pinnable: true, aliases: ["wh", "contraception", "missed pill", "emergency contraception", "sti", "dsc", "travel", "hajj"] }),
    tool({ id: "macros", label: "Quick macros", short: "Macros", group: "Note", action: "macros", hub: true, pinnable: true, aliases: ["macros", "quick macros", "quick text", "exam normal"] }),
    tool({ id: "density", label: "Density", short: "Density", group: "Library", action: "density", hub: true, pinnable: true, aliases: ["density", "compact", "comfortable"] }),
    tool({ id: "shortcuts", label: "Shortcuts", short: "Shortcuts", group: "Library", action: "shortcuts", hub: true, pinnable: true, aliases: ["shortcuts", "hotkeys", "keyboard", "?"] }),
    tool({ id: "audit", label: "Audit", short: "Audit", group: "Library", action: "audit", hub: true, pinnable: true, aliases: ["audit", "template health"] }),
    tool({ id: "bundles", label: "Bundles", short: "Bundles", group: "Library", action: "bundles", hub: true, pinnable: true, aliases: ["bundles", "bundle"] }),
  ];

  function scoreText(speed, title, query) {
    if (speed && typeof speed.scoreTemplate === "function") {
      return speed.scoreTemplate({ title: title, category: "" }, query);
    }
    const q = fold(query);
    const t = fold(title);
    if (!q || !t) return { score: 0, why: "" };
    if (t === q) return { score: 100, why: "title" };
    if (t.startsWith(q)) return { score: 92, why: "starts" };
    if (t.split(" ").some(function (word) { return word.startsWith(q); })) return { score: 84, why: "word" };
    if (t.includes(q)) return { score: 76, why: "contains" };
    return { score: 0, why: "" };
  }

  function scoreTool(item, query, speed) {
    let best = scoreText(speed, item.label, query);
    item.aliases.forEach(function (alias) {
      const next = scoreText(speed, alias, query);
      if (next.score > best.score) best = next;
    });
    return best;
  }

  function searchPalette(query, templates, speed, limit) {
    const q = fold(query);
    const cap = limit == null ? 16 : limit;
    if (!q) {
      return TOOLS.map(function (item) {
        return {
          kind: "tool",
          id: item.id,
          label: item.label,
          meta: item.group,
          group: item.group,
          score: 1,
          why: "",
          tool: item,
          template: null,
        };
      });
    }
    const hits = [];
    TOOLS.forEach(function (item) {
      const scored = scoreTool(item, query, speed);
      if (scored.score > 0) {
        hits.push({
          kind: "tool",
          id: item.id,
          label: item.label,
          meta: item.group,
          group: item.group,
          score: scored.score,
          why: scored.why,
          tool: item,
          template: null,
        });
      }
    });
    const list = Array.isArray(templates) ? templates : [];
    if (speed && typeof speed.searchTemplates === "function") {
      speed.searchTemplates(list, query).forEach(function (hit) {
        const template = hit.template || hit;
        if (!template) return;
        const mode = template.mode === "tele" ? "Teleconsult" : "In-Clinic";
        hits.push({
          kind: "template",
          id: (template.mode || "clinic") + ":" + template.id,
          label: template.title,
          meta: mode + (template.category ? " · " + template.category : ""),
          group: "Templates",
          score: hit.score || 0,
          why: hit.why || "",
          tool: null,
          template: template,
        });
      });
    }
    hits.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      if (a.kind !== b.kind) return a.kind === "template" ? -1 : 1;
      return String(a.label).localeCompare(String(b.label));
    });
    return cap > 0 ? hits.slice(0, cap) : hits;
  }

  const WARNING_SIGNS = [
    { id: "vomit", label: "Persistent vomiting" },
    { id: "pain", label: "Severe abdominal pain" },
    { id: "bleed", label: "Mucosal bleeding" },
    { id: "lethargy", label: "Lethargy or restlessness" },
    { id: "liver", label: "Hepatomegaly" },
    { id: "hct", label: "Rising haematocrit with a rapid platelet drop" },
  ];

  const AE_CRITERIA = [
    "Any dengue warning sign",
    "Platelets <50, or falling rapidly",
    "Haematocrit rise ≥20%",
    "Pregnancy, older age, comorbidity, or living alone",
  ];

  const FOLLOW_UP = [
    "Daily or alternate-day FBC",
    "Strict hydration",
    "Paracetamol only. Avoid NSAIDs and aspirin",
  ];

  const DENGUE_NET = "Dengue safety-net: daily or alternate-day FBC. Strict hydration. Paracetamol only for fever or pain — avoid NSAIDs and aspirin. Return to A&E immediately for persistent vomiting, severe abdominal pain, mucosal bleeding, lethargy or restlessness, breathing difficulty, or if platelets fall below 50 or the haematocrit rises by 20% or more.";

  function dengueDisposition(input) {
    const src = input || {};
    const reasons = [];
    const warnings = Number(src.warningCount);
    if (Number.isFinite(warnings) && warnings > 0) reasons.push("warning signs");
    if (src.platelets !== "" && src.platelets != null) {
      const plt = Number(src.platelets);
      if (Number.isFinite(plt) && plt < 50) reasons.push("platelets <50");
    }
    if (src.hctRise !== "" && src.hctRise != null) {
      const hct = Number(src.hctRise);
      if (Number.isFinite(hct) && hct >= 20) reasons.push("haematocrit rise ≥20%");
    }
    if (src.risk) reasons.push("pregnancy, older age, comorbidity, or living alone");
    return { refer: reasons.length > 0, reasons: reasons };
  }

  const ADRENALINE_BANDS = [
    { id: "under6", label: "<6 years", ml: 0.15 },
    { id: "6to12", label: "6–12 years", ml: 0.3 },
    { id: "adult", label: ">12 years / adult", ml: 0.5 },
  ];

  function adrenaline(kg) {
    const w = Number(kg);
    if (!Number.isFinite(w) || w < 1 || w > 200) return { ok: false, error: "Enter weight from 1 to 200 kg." };
    const raw = Math.round(w * 0.01 * 100) / 100;
    const ml = Math.min(0.5, raw);
    return {
      ok: true,
      ml: ml,
      capped: raw > 0.5,
      text: "IM adrenaline 1:1000 (1 mg/mL) " + ml + " mL (0.01 mL/kg, max 0.5 mL) into the anterolateral thigh. Repeat every 5–15 min if needed.",
    };
  }

  function prednisolone(kg) {
    const w = Number(kg);
    if (!Number.isFinite(w) || w <= 0 || w > 200) return { ok: false, error: "Enter weight in kg." };
    const mg = Math.min(40, Math.round(w));
    return { ok: true, mg: mg, text: "Prednisolone " + mg + " mg (1 mg/kg, max 40 mg)." };
  }

  const ASTHMA = {
    bronchodilator: "Salbutamol MDI with a spacer, 4–10 puffs, or nebulised salbutamol 2.5–5 mg.",
    steroid: "Prednisolone 1 mg/kg, maximum 40 mg.",
    refer: "Call SCDF 995 if the person cannot speak in sentences, is hypoxic, or is tiring.",
  };

  const EMERGENCY_995 = [
    {
      id: "acs",
      title: "Chest pain",
      points: [
        "Ongoing or crushing chest pain",
        "Pain into the arm, neck, or jaw",
        "Sweating, breathlessness, nausea, or syncope",
        "Known heart disease, diabetes, or older age with a new chest pain",
        "Call SCDF 995. Do not send an unstable person by car.",
      ],
    },
    {
      id: "stroke",
      title: "Stroke",
      points: [
        "Face droop",
        "Arm weakness",
        "Speech difficulty",
        "Sudden severe headache, vision loss, or imbalance",
        "Call SCDF 995 and note the time last known to be well.",
      ],
    },
  ];

  function disease(name, timing, aliases) {
    return { name: name, timing: timing, aliases: aliases || [] };
  }

  const DISEASES = [
    disease("Avian influenza", "immediate", ["bird flu", "h5n1"]),
    disease("Botulism", "immediate", []),
    disease("Diphtheria", "immediate", []),
    disease("Ebola virus disease", "immediate", ["ebola", "vhf"]),
    disease("MERS", "immediate", ["middle east respiratory syndrome"]),
    disease("Nipah virus infection", "immediate", ["nipah"]),
    disease("Plague", "immediate", []),
    disease("Poliomyelitis", "immediate", ["polio"]),
    disease("Rabies", "immediate", []),
    disease("SARS", "immediate", ["sars-cov"]),
    disease("Smallpox", "immediate", []),
    disease("Yellow fever", "immediate", []),
    disease("Acute viral hepatitis (A, B, C, E)", "24h", ["hepatitis", "hep a", "hep b"]),
    disease("Chikungunya", "24h", ["chik"]),
    disease("Cholera", "24h", []),
    disease("Dengue fever", "24h", ["dengue", "dhf"]),
    disease("Dengue haemorrhagic fever", "24h", ["dhf"]),
    disease("Hand, foot and mouth disease", "24h", ["hfmd"]),
    disease("Japanese encephalitis", "24h", []),
    disease("Legionellosis", "24h", ["legionella"]),
    disease("Leptospirosis", "24h", []),
    disease("Malaria", "24h", []),
    disease("Measles", "24h", []),
    disease("Melioidosis", "24h", ["burkholderia"]),
    disease("Meningococcal disease", "24h", ["meningococcus", "meningitis"]),
    disease("Mpox", "24h", ["monkeypox"]),
    disease("Paratyphoid", "24h", []),
    disease("Pertussis", "24h", ["whooping cough"]),
    disease("Invasive pneumococcal disease", "24h", ["pneumococcus"]),
    disease("Rubella", "24h", []),
    disease("Typhoid", "24h", ["enteric fever"]),
    disease("Zika", "24h", ["zika virus"]),
    disease("Acute encephalitis", "24h", ["encephalitis"]),
    disease("Tuberculosis", "72h", ["tb", "ptb"]),
    disease("HIV infection", "72h", ["hiv"]),
    disease("Syphilis", "72h", []),
    disease("Gonorrhoea", "72h", ["gonorrhea"]),
    disease("Chlamydia", "72h", []),
    disease("Leprosy", "72h", ["hansen"]),
  ];

  function diseaseMatch(row, q) {
    if (!q) return true;
    const name = fold(row.name);
    if (name.includes(q)) return true;
    return (row.aliases || []).some(function (alias) {
      const a = fold(alias);
      return a === q || a.includes(q);
    });
  }

  function filterDiseases(query, timing) {
    const q = fold(query);
    const which = timing || "all";
    return DISEASES.filter(function (row) {
      if (which === "soon" && row.timing === "72h") return false;
      if (which === "72h" && row.timing !== "72h") return false;
      if (which === "immediate" && row.timing !== "immediate") return false;
      if (which === "24h" && row.timing !== "24h") return false;
      return diseaseMatch(row, q);
    });
  }

  const STEROID_LADDER = [
    { id: "mild", potency: "Mild", drugs: ["Hydrocortisone 1%"], sites: "Face, flexures, and infants. Short course." },
    { id: "moderate", potency: "Moderate", drugs: ["Clobetasone butyrate 0.05%", "Betamethasone valerate 0.025%"], sites: "Trunk and limbs when mild is not enough. Prefer this over potent steroid in children." },
    { id: "potent", potency: "Potent", drugs: ["Betamethasone valerate 0.1%", "Mometasone furoate 0.1%"], sites: "Body. Short course. Not the face or flexures." },
    { id: "very", potency: "Very potent", drugs: ["Clobetasol propionate 0.05%"], sites: "Palms and soles. Avoid the face, flexures, and children." },
  ];

  const DERM_COUNSEL = "Derm counselling: apply a thin layer. One fingertip unit covers about two adult palm-prints (1 adult FTU ≈ 0.5 g). Face and flexures: mild steroid for a short course. Do not use a potent or very potent steroid on the face, eyelids, or in young children. Stop when the rash has settled. Return if it spreads, weeps, or is no better in 1–2 weeks.";

  // Adult fingertip units for one application (common GP chart).
  // A child is half and an infant a quarter. 1 adult FTU ≈ 0.5 g.
  const FTU_AREAS = [
    { id: "face", label: "Face and neck", ftu: 2.5 },
    { id: "scalp", label: "Scalp", ftu: 3 },
    { id: "hand", label: "One hand", ftu: 1 },
    { id: "hands", label: "Both hands", ftu: 2 },
    { id: "arm", label: "One arm", ftu: 3 },
    { id: "arms", label: "Both arms", ftu: 6 },
    { id: "trunk-front", label: "Front of trunk", ftu: 7 },
    { id: "trunk-back", label: "Back of trunk", ftu: 7 },
    { id: "foot", label: "One foot", ftu: 2 },
    { id: "feet", label: "Both feet", ftu: 4 },
    { id: "leg", label: "One leg", ftu: 6 },
    { id: "legs", label: "Both legs", ftu: 12 },
    { id: "palms", label: "Both palms", ftu: 2 },
    { id: "soles", label: "Both soles", ftu: 2 },
  ];

  const FTU_FACTOR = { adult: 1, child: 0.5, infant: 0.25 };

  function tubeFor(grams) {
    const sizes = [15, 30, 50, 100];
    for (let i = 0; i < sizes.length; i++) if (grams <= sizes[i] + 0.001) return sizes[i];
    return Math.ceil(grams / 50) * 50;
  }

  function ftu(input) {
    const src = input || {};
    const ids = Array.isArray(src.areas) ? src.areas : [];
    const days = Math.round(Number(src.days));
    const perDay = src.freq === "bd" ? 2 : src.freq === "od" ? 1 : 0;
    const factor = FTU_FACTOR[src.who] || 0;
    if (!perDay) return { ok: false, error: "Pick once daily or twice daily." };
    if (!Number.isFinite(days) || days < 1 || days > 28) return { ok: false, error: "Enter 1–28 days." };
    if (!factor) return { ok: false, error: "Pick adult, child, or infant." };
    let once = 0;
    const seen = {};
    ids.forEach(function (id) {
      if (seen[id]) return;
      seen[id] = true;
      const area = FTU_AREAS.filter(function (row) { return row.id === id; })[0];
      if (area) once += area.ftu;
    });
    if (!once) return { ok: false, error: "Pick a body area." };
    const totalFtu = round2(once * factor * perDay * days);
    const grams = round2(totalFtu * 0.5);
    const tube = tubeFor(grams);
    return {
      ok: true,
      ftuOnce: round2(once * factor),
      totalFtu: totalFtu,
      grams: grams,
      tube: tube,
      text: totalFtu + " FTU (" + grams + " g). Suggest a " + tube + " g tube. 1 adult FTU ≈ 0.5 g.",
    };
  }

  const EYE_RED_FLAGS = [
    "Eye pain",
    "Photophobia",
    "Reduced visual acuity",
    "Contact lens wearer (corneal ulcer risk)",
    "Hazy cornea",
    "Fixed mid-dilated pupil",
  ];

  const EYE_STEROID_WARNING = "Do not start steroid eye drops without ophthalmology. Unmonitored steroid drops can cause glaucoma and can perforate a herpes simplex keratitis.";

  const EYE_DROPS = [
    { id: "lubricant", label: "Lubricants", detail: "Hypromellose, carbomer, or sodium hyaluronate for dry or irritated eyes." },
    { id: "allergy", label: "Allergy drops", detail: "Olopatadine or ketotifen for allergic conjunctivitis." },
    { id: "antibiotic", label: "Antibiotic drops", detail: "Levofloxacin, moxifloxacin, or tobramycin when bacterial conjunctivitis is likely." },
  ];

  const EAR_SAFE = ["Ciprofloxacin drops", "Ofloxacin drops"];
  const EAR_AVOID = ["Neomycin", "Gentamicin", "Framycetin", "Sofradex"];
  const EAR_WAX = "Olive oil or sodium bicarbonate drops soften wax. Do not syringe if a perforation is suspected or the drum cannot be seen.";
  const EAR_RED_FLAGS = [
    "Malignant otitis externa: diabetes or older age, severe pain, granulation in the canal. Refer the same day.",
    "Mastoiditis: postauricular swelling, a protruding ear, fever. Send to A&E.",
  ];

  function formatPrint(input) {
    const src = input || {};
    const size = src.size === "a5" ? "a5" : "a4";
    const title = String(src.title || "Note").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim() || "Note";
    const text = String(src.text || "").replace(/\r\n/g, "\n").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim();
    return {
      size: size,
      page: size === "a5" ? "A5" : "A4",
      title: title,
      text: text,
      htmlClass: size === "a5" ? "print-a5" : "print-a4",
    };
  }

  return {
    TOOLS: TOOLS,
    searchPalette: searchPalette,
    WARNING_SIGNS: WARNING_SIGNS,
    AE_CRITERIA: AE_CRITERIA,
    FOLLOW_UP: FOLLOW_UP,
    DENGUE_NET: DENGUE_NET,
    dengueDisposition: dengueDisposition,
    ADRENALINE_BANDS: ADRENALINE_BANDS,
    adrenaline: adrenaline,
    prednisolone: prednisolone,
    ASTHMA: ASTHMA,
    EMERGENCY_995: EMERGENCY_995,
    DISEASES: DISEASES,
    filterDiseases: filterDiseases,
    STEROID_LADDER: STEROID_LADDER,
    DERM_COUNSEL: DERM_COUNSEL,
    FTU_AREAS: FTU_AREAS,
    ftu: ftu,
    EYE_RED_FLAGS: EYE_RED_FLAGS,
    EYE_STEROID_WARNING: EYE_STEROID_WARNING,
    EYE_DROPS: EYE_DROPS,
    EAR_SAFE: EAR_SAFE,
    EAR_AVOID: EAR_AVOID,
    EAR_WAX: EAR_WAX,
    EAR_RED_FLAGS: EAR_RED_FLAGS,
    formatPrint: formatPrint,
  };
});
