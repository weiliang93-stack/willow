// On-device Phase 6 helpers: renal and drug-safety checks, lab pattern
// maths, tetanus / local-anaesthetic / MSK scores, wound aftercare,
// teleconsult escalation lines, theme, and shift pace.
//
// Nothing here talks to the network, writes app_state, or stores a name,
// NRIC, phone number, or date of birth. Lab inputs and checklist ticks
// stay in memory. Theme is light / dark / system only.
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Phase6Tools = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  function fold(s) {
    return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
  }

  function num(v) {
    if (typeof v === "number") return v;
    if (v === "" || v == null) return NaN;
    return Number(String(v).trim());
  }

  function round1(n) {
    return Math.round((n + Number.EPSILON) * 10) / 10;
  }

  function round2(n) {
    return Math.round((n + Number.EPSILON) * 100) / 100;
  }

  function trimNum(n) {
    const rounded = round1(n);
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  }

  function inRange(n, lo, hi) {
    return Number.isFinite(n) && n >= lo && n <= hi;
  }

  const EGFR_PRESETS = [
    { id: "ge60", label: "≥60", egfr: 60 },
    { id: "45", label: "45–59", egfr: 45 },
    { id: "30", label: "30–44", egfr: 30 },
    { id: "15", label: "15–29", egfr: 15 },
    { id: "lt15", label: "<15", egfr: 10 },
  ];

  function bandLabel(egfr) {
    if (egfr >= 60) return "≥60";
    if (egfr >= 45) return "45–59";
    if (egfr >= 30) return "30–44";
    if (egfr >= 15) return "15–29";
    return "<15";
  }

  function parseEgfr(value) {
    const egfr = num(value);
    if (!Number.isFinite(egfr)) return { ok: false, error: "Enter an eGFR." };
    if (egfr < 1 || egfr > 200) return { ok: false, error: "Enter eGFR from 1 to 200." };
    return { ok: true, egfr: round1(egfr), bandLabel: bandLabel(egfr) };
  }

  function advise(id, name, egfr) {
    if (id === "metformin") {
      if (egfr >= 60) return { level: "green", brief: "metformin usual dose", text: "Usual dose. Review again if eGFR is falling." };
      if (egfr >= 45) return { level: "amber", brief: "metformin: review the dose and monitor renal function", text: "Continue only with monitoring. Consider a lower dose. Do not start a new high dose." };
      if (egfr >= 30) return { level: "amber", brief: "metformin: do not start, maximum 1 g/day", text: "Do not start. If already taking, reduce to a maximum of 1 g/day and monitor." };
      return { level: "red", brief: "metformin: stop", text: "Stop. Metformin is contraindicated below eGFR 30." };
    }
    if (id === "allopurinol") {
      if (egfr >= 60) return { level: "green", brief: "allopurinol 100–300 mg daily", text: "Start 100 mg daily. Usual range 100–300 mg daily." };
      if (egfr >= 45) return { level: "amber", brief: "allopurinol: maximum 200 mg daily", text: "Start 100 mg daily. Maximum 200 mg daily in this band." };
      if (egfr >= 30) return { level: "amber", brief: "allopurinol: maximum 100 mg daily", text: "Start low. Maximum 100 mg daily." };
      if (egfr >= 15) return { level: "amber", brief: "allopurinol: 50–100 mg daily", text: "50–100 mg daily. Stop and seek advice if a rash appears." };
      return { level: "red", brief: "allopurinol: 50 mg on alternate days, or specialist", text: "50 mg on alternate days, or ask a specialist. High risk of hypersensitivity if the dose is too high." };
    }
    if (id === "nitrofurantoin") {
      if (egfr >= 45) return { level: "green", brief: "nitrofurantoin: short course acceptable", text: "A short course for uncomplicated cystitis is acceptable. Avoid prolonged courses." };
      return { level: "red", brief: "nitrofurantoin: avoid", text: "Avoid. Below eGFR 45 it does not reach a useful urine level and is more toxic." };
    }
    if (id === "dabigatran") {
      if (egfr >= 50) return { level: "green", brief: "dabigatran 150 mg BD, or 110 mg BD if age ≥80 or higher bleed risk", text: "AF: 150 mg twice daily, or 110 mg twice daily if age is 80 or over or bleed risk is higher. DOAC doses are licensed on CrCl. Confirm with Cockcroft-Gault before changing the dose." };
      if (egfr >= 30) return { level: "amber", brief: "dabigatran 110 mg BD", text: "AF: 110 mg twice daily. Avoid if renal function is falling toward 30. Confirm with Cockcroft-Gault CrCl." };
      return { level: "red", brief: "dabigatran: avoid", text: "Avoid. Dabigatran is contraindicated below CrCl 30." };
    }
    if (id === "rivaroxaban") {
      if (egfr >= 50) return { level: "green", brief: "rivaroxaban 20 mg daily with food", text: "AF: 20 mg once daily with food. Confirm with Cockcroft-Gault CrCl." };
      if (egfr >= 15) return { level: "amber", brief: "rivaroxaban 15 mg daily with food", text: "AF: 15 mg once daily with food. Confirm with Cockcroft-Gault CrCl." };
      return { level: "red", brief: "rivaroxaban: avoid", text: "Avoid below CrCl 15." };
    }
    if (id === "apixaban") {
      if (egfr >= 30) return { level: "green", brief: "apixaban 5 mg BD unless 2 of age ≥80, weight ≤60 kg, creatinine ≥133", text: "AF: 5 mg twice daily. Use 2.5 mg twice daily if two or more of: age 80 or over, weight 60 kg or under, creatinine 133 µmol/L or over. Confirm CrCl." };
      if (egfr >= 15) return { level: "amber", brief: "apixaban 2.5 mg BD", text: "AF: 2.5 mg twice daily when eGFR is 15–29. Confirm CrCl." };
      return { level: "red", brief: "apixaban: avoid", text: "Avoid below eGFR 15 unless a specialist has already decided." };
    }
    if (id === "amoxclav") {
      if (egfr >= 30) return { level: "green", brief: "amoxicillin-clavulanate usual dose", text: "Usual adult dose, commonly 625 mg three times daily for a short course." };
      if (egfr >= 10) return { level: "amber", brief: "amoxicillin-clavulanate every 12 hours", text: "Reduce frequency: 625 mg every 12 hours." };
      return { level: "red", brief: "amoxicillin-clavulanate every 24 hours", text: "625 mg every 24 hours. Check the indication still needs this antibiotic." };
    }
    if (id === "ciprofloxacin") {
      if (egfr >= 30) return { level: "green", brief: "ciprofloxacin usual dose", text: "Usual oral dose, commonly 500 mg twice daily. Separate from calcium, iron, and antacids by 2 hours." };
      return { level: "amber", brief: "ciprofloxacin: 250–500 mg every 24 hours", text: "Reduce to 250–500 mg every 24 hours, depending on how serious the infection is." };
    }
    if (id === "cotrimoxazole") {
      if (egfr > 30) return { level: "green", brief: "cotrimoxazole usual dose", text: "Usual dose. Watch potassium if the patient is also on an ACE inhibitor, ARB, or spironolactone." };
      if (egfr >= 15) return { level: "amber", brief: "cotrimoxazole: half dose", text: "Use half the usual dose. Check potassium, especially with an ACE inhibitor, ARB, or spironolactone." };
      return { level: "red", brief: "cotrimoxazole: avoid", text: "Avoid unless a specialist is managing dialysis dosing." };
    }
    if (id === "gabapentin") {
      if (egfr >= 60) return { level: "green", brief: "gabapentin usual titration", text: "After titration, 300–1200 mg three times daily." };
      if (egfr >= 30) return { level: "amber", brief: "gabapentin: 200–700 mg twice daily", text: "Total daily range about 400–1400 mg, split twice daily (about 200–700 mg each dose)." };
      if (egfr >= 15) return { level: "amber", brief: "gabapentin: 200–700 mg once daily", text: "200–700 mg once daily." };
      return { level: "red", brief: "gabapentin: 100–300 mg once daily", text: "100–300 mg once daily. Ask for advice if unsure." };
    }
    if (id === "pregabalin") {
      if (egfr >= 60) return { level: "green", brief: "pregabalin usual titration", text: "150–600 mg/day in two or three doses after titration." };
      if (egfr >= 30) return { level: "amber", brief: "pregabalin: 75–300 mg/day", text: "Start 75 mg daily. Maximum about 300 mg/day, split into two doses." };
      if (egfr >= 15) return { level: "amber", brief: "pregabalin: 25–150 mg/day", text: "25–150 mg/day." };
      return { level: "red", brief: "pregabalin: 25–75 mg/day", text: "25–75 mg/day. Ask for advice if unsure." };
    }
    if (id === "nsaid") {
      if (egfr >= 60) return { level: "amber", brief: "NSAID: short course only; avoid the triple whammy", text: "Short course only, with food. Do not combine an NSAID with an ACE inhibitor or ARB plus a diuretic." };
      if (egfr >= 45) return { level: "amber", brief: "NSAID: avoid if possible", text: "Avoid if possible. A short course needs a clear reason, gastric cover if GI risk is high, and a creatinine check." };
      return { level: "red", brief: "NSAID: avoid", text: "Avoid. Risk of acute kidney injury, fluid retention, and a rise in potassium." };
    }
    return { level: "amber", brief: name + ": check a reference", text: "No rule is stored for this drug." };
  }

  const RENAL_DRUGS = [
    { id: "metformin", name: "Metformin" },
    { id: "allopurinol", name: "Allopurinol" },
    { id: "nitrofurantoin", name: "Nitrofurantoin" },
    { id: "dabigatran", name: "Dabigatran" },
    { id: "rivaroxaban", name: "Rivaroxaban" },
    { id: "apixaban", name: "Apixaban" },
    { id: "amoxclav", name: "Amoxicillin-clavulanate" },
    { id: "ciprofloxacin", name: "Ciprofloxacin" },
    { id: "cotrimoxazole", name: "Cotrimoxazole" },
    { id: "gabapentin", name: "Gabapentin" },
    { id: "pregabalin", name: "Pregabalin" },
    { id: "nsaid", name: "NSAIDs" },
  ];

  function renalCheck(value) {
    const parsed = parseEgfr(value);
    if (!parsed.ok) return parsed;
    const drugs = RENAL_DRUGS.map(function (drug) {
      const row = advise(drug.id, drug.name, parsed.egfr);
      return { id: drug.id, name: drug.name, level: row.level, brief: row.brief, text: row.text };
    });
    return { ok: true, egfr: parsed.egfr, bandLabel: parsed.bandLabel, drugs: drugs };
  }

  function renalReviewLine(value) {
    const check = renalCheck(value);
    if (!check.ok) return check;
    const flags = check.drugs.filter(function (drug) { return drug.level !== "green"; }).map(function (drug) { return drug.brief; });
    const body = flags.length ? flags.join("; ") : "no dose change on this quick-check";
    return {
      ok: true,
      egfr: check.egfr,
      line: "Renal review: eGFR " + trimNum(check.egfr) + " mL/min/1.73m² (" + check.bandLabel + "). " + body + ".",
    };
  }

  const INTERACTIONS = [
    { id: "clarithromycin-simvastatin", severity: "high", drugs: ["Clarithromycin", "Simvastatin"], summary: "Do not combine. Clarithromycin raises simvastatin levels and can cause myopathy or rhabdomyolysis. Hold simvastatin, or use azithromycin instead." },
    { id: "clarithromycin-atorvastatin", severity: "high", drugs: ["Clarithromycin", "Atorvastatin"], summary: "Avoid the combination, or hold atorvastatin for the antibiotic course. Myopathy risk is lower than with simvastatin but still real." },
    { id: "clarithromycin-warfarin", severity: "high", drugs: ["Clarithromycin", "Warfarin"], summary: "INR often rises. Check INR within a few days and warn about bleeding." },
    { id: "clarithromycin-doac", severity: "high", drugs: ["Clarithromycin", "Dabigatran", "Rivaroxaban", "Apixaban"], summary: "Clarithromycin raises DOAC levels and bleeding risk. Avoid the combination where you can. Azithromycin is the safer macrolide." },
    { id: "clarithromycin-colchicine", severity: "high", drugs: ["Clarithromycin", "Colchicine"], summary: "Do not combine. Colchicine toxicity can be fatal, especially if the kidneys are impaired. Use another antibiotic or another gout plan." },
    { id: "triple-whammy", severity: "high", drugs: ["NSAID", "ACE inhibitor", "ARB", "Diuretic"], summary: "Triple whammy: an NSAID plus an ACE inhibitor or ARB plus a diuretic can cause acute kidney injury. Avoid the combination. Check creatinine if it has already happened." },
    { id: "azole-statin", severity: "high", drugs: ["Fluconazole", "Itraconazole", "Simvastatin", "Atorvastatin"], summary: "Azole antifungals raise statin levels. Hold simvastatin. Keep atorvastatin to a low dose only if the antifungal cannot be changed." },
    { id: "azole-warfarin", severity: "high", drugs: ["Fluconazole", "Itraconazole", "Warfarin"], summary: "INR can rise sharply. Check INR early and reduce the warfarin dose if needed." },
    { id: "cotrimoxazole-potassium", severity: "high", drugs: ["Cotrimoxazole", "ACE inhibitor", "ARB", "Spironolactone"], summary: "Cotrimoxazole plus an ACE inhibitor, ARB, or spironolactone can cause dangerous hyperkalaemia. Check potassium, and avoid the stack in older adults when you can." },
    { id: "ciprofloxacin-cations", severity: "moderate", drugs: ["Ciprofloxacin", "Calcium", "Iron", "Antacid"], summary: "Calcium, iron, and antacids bind ciprofloxacin and the dose is wasted. Separate by at least 2 hours." },
    { id: "doxycycline-cations", severity: "moderate", drugs: ["Doxycycline", "Calcium", "Iron", "Antacid"], summary: "Calcium, iron, and antacids bind doxycycline. Separate by at least 2 hours, and stay upright after the dose." },
    { id: "tramadol-ssri", severity: "high", drugs: ["Tramadol", "SSRI", "Sertraline", "Escitalopram"], summary: "Tramadol plus an SSRI can cause serotonin syndrome. Prefer another analgesic. Counsel on agitation, sweating, tremor, and fever." },
    { id: "metronidazole-warfarin", severity: "high", drugs: ["Metronidazole", "Warfarin"], summary: "INR often rises. Check INR within a few days and warn about bleeding." },
    { id: "metronidazole-alcohol", severity: "moderate", drugs: ["Metronidazole", "Alcohol"], summary: "Alcohol during metronidazole, and for 48 hours after the last dose, can cause flushing, vomiting, and headache. Advise no alcohol." },
  ];

  function filterInteractions(query) {
    const q = fold(query);
    if (!q) return INTERACTIONS.map(function (row) { return Object.assign({}, row); });
    const parts = q.split(" ").filter(Boolean);
    return INTERACTIONS.filter(function (row) {
      const hay = fold(row.drugs.join(" ") + " " + row.summary + " " + row.id);
      return parts.every(function (part) { return hay.indexOf(part) !== -1; });
    }).map(function (row) { return Object.assign({}, row); });
  }

  const BEERS = [
    { id: "antihistamine", title: "First-generation antihistamines", examples: "Chlorpheniramine, hydroxyzine, diphenhydramine, promethazine", why: "Strong anticholinergic effect: confusion, urinary retention, constipation, and falls.", safer: "Loratadine, cetirizine, or fexofenadine. Use a topical agent for a local itch." },
    { id: "benzo", title: "Sedative-hypnotics and benzodiazepines", examples: "Diazepam, lorazepam, alprazolam, zolpidem, zopiclone", why: "Falls, fractures, daytime sedation, and delirium. The risk rises with each extra night.", safer: "Sleep habits first. Treat pain, nocturia, and depression. A short melatonin course is the least harmful drug option." },
    { id: "tca", title: "Tricyclic antidepressants", examples: "Amitriptyline, nortriptyline, doxepin", why: "Anticholinergic effects, orthostatic drop, falls, and cardiac conduction delay. Even a low night dose matters in the very old.", safer: "For neuropathic pain: a renal-adjusted gabapentinoid, duloxetine, or a topical agent. For mood: an SSRI at a low starting dose." },
    { id: "nsaid", title: "NSAIDs in older adults", examples: "Ibuprofen, naproxen, diclofenac, meloxicam", why: "Gastrointestinal bleed, acute kidney injury, heart failure, and higher blood pressure.", safer: "Paracetamol for pain. A topical NSAID for a local joint. Add gastric cover only if an oral NSAID is truly required, and keep it short." },
    { id: "sulfonylurea", title: "Long-acting sulfonylureas", examples: "Glibenclamide (glyburide). Gliclazide is shorter but still a hypoglycaemia risk.", why: "Prolonged hypoglycaemia, especially if meals are irregular or eGFR is low. Glibenclamide is the one to retire.", safer: "Stop glibenclamide. If a sulfonylurea is still needed, gliclazide is the shorter choice. Metformin if eGFR allows, or a DPP-4 or SGLT2 inhibitor when that fits the rest of care." },
  ];

  function mcvClass(mcv) {
    if (mcv < 80) return "microcytic";
    if (mcv <= 100) return "normocytic";
    return "macrocytic";
  }

  function hbReading(hb, sex) {
    if (sex === "male") return { anaemic: hb < 13, text: hb < 13 ? "anaemia (male cutoff 13 g/dL)" : "not anaemic (male cutoff 13 g/dL)" };
    if (sex === "female") return { anaemic: hb < 12, text: hb < 12 ? "anaemia (female cutoff 12 g/dL)" : "not anaemic (female cutoff 12 g/dL)" };
    if (hb < 12) return { anaemic: true, text: "anaemia (below both adult cutoffs)" };
    if (hb < 13) return { anaemic: false, text: "below the male cutoff (13 g/dL) and at or above the female cutoff (12 g/dL)" };
    return { anaemic: false, text: "not anaemic by either adult cutoff" };
  }

  function fbc(input) {
    const src = input || {};
    const hb = num(src.hb);
    const mcv = num(src.mcv);
    const rbc = num(src.rbc);
    const sex = src.sex === "male" || src.sex === "female" ? src.sex : "";
    if (!inRange(hb, 3, 22)) return { ok: false, error: "Enter Hb from 3 to 22 g/dL." };
    if (!inRange(mcv, 40, 150)) return { ok: false, error: "Enter MCV from 40 to 150 fL." };
    if (!inRange(rbc, 0.5, 10)) return { ok: false, error: "Enter RBC from 0.5 to 10 ×10¹²/L." };
    let ferritin = null;
    if (src.ferritin !== "" && src.ferritin != null) {
      ferritin = num(src.ferritin);
      if (!inRange(ferritin, 0, 5000)) return { ok: false, error: "Enter ferritin from 0 to 5000 µg/L, or leave it blank." };
    }
    const mentzer = round1(mcv / rbc);
    const klass = mcvClass(mcv);
    const hbText = hbReading(hb, sex);
    let mentzerText;
    if (klass === "microcytic" && hbText.anaemic) {
      mentzerText = mentzer < 13
        ? "Mentzer " + trimNum(mentzer) + " (<13): thalassaemia trait is more likely than iron deficiency."
        : "Mentzer " + trimNum(mentzer) + " (≥13): iron deficiency is more likely than thalassaemia trait.";
    } else {
      mentzerText = "Mentzer " + trimNum(mentzer) + ". It is most useful when the film is microcytic and the Hb is low.";
    }
    let ferritinText = "";
    if (ferritin != null) {
      if (ferritin < 30) ferritinText = " Ferritin " + trimNum(ferritin) + " µg/L supports iron deficiency.";
      else if (ferritin >= 100) ferritinText = " Ferritin " + trimNum(ferritin) + " µg/L makes plain iron deficiency less likely, unless inflammation is pushing it up.";
      else ferritinText = " Ferritin " + trimNum(ferritin) + " µg/L is indeterminate.";
    }
    if (ferritin != null && ferritin < 30 && mentzer < 13 && klass === "microcytic") {
      ferritinText += " Trait and iron deficiency can occur together.";
    }
    const summary = "FBC: Hb " + trimNum(hb) + " g/dL, MCV " + trimNum(mcv) + " fL, RBC " + trimNum(rbc) + ". " +
      (hbText.anaemic ? "Anaemia. " : "") + klass.charAt(0).toUpperCase() + klass.slice(1) + ". " + mentzerText + ferritinText;
    const patient = "Your haemoglobin is " + trimNum(hb) + " g/dL (" + hbText.text + "). The average red-cell size is " +
      (klass === "microcytic" ? "smaller than usual" : klass === "macrocytic" ? "larger than usual" : "in the usual range") +
      ". A clinic calculation (Mentzer index " + trimNum(mentzer) + ") " +
      (klass === "microcytic" && hbText.anaemic
        ? (mentzer < 13 ? "often fits thalassaemia trait, which is common in Singapore, more than iron deficiency." : "often fits iron deficiency more than thalassaemia trait.")
        : "is only a clue, and it is most helpful when the cells are small and the haemoglobin is low.") +
      (ferritin != null ? " Ferritin was " + trimNum(ferritin) + "." : "") +
      " This is a general explanation. Your doctor confirms what it means for you.";
    return {
      ok: true,
      hb: hb,
      mcv: mcv,
      rbc: rbc,
      ferritin: ferritin,
      mentzer: mentzer,
      klass: klass,
      anaemic: hbText.anaemic,
      summary: summary.replace(/\s+/g, " ").trim(),
      patient: patient.replace(/\s+/g, " ").trim(),
    };
  }

  function lft(input) {
    const src = input || {};
    const alt = num(src.alt);
    const ast = num(src.ast);
    const alp = num(src.alp);
    const altUln = src.altUln === "" || src.altUln == null ? 40 : num(src.altUln);
    const alpUln = src.alpUln === "" || src.alpUln == null ? 130 : num(src.alpUln);
    if (!inRange(alt, 1, 10000)) return { ok: false, error: "Enter ALT from 1 to 10000." };
    if (!inRange(ast, 1, 10000)) return { ok: false, error: "Enter AST from 1 to 10000." };
    if (!inRange(alp, 1, 10000)) return { ok: false, error: "Enter ALP from 1 to 10000." };
    if (!inRange(altUln, 1, 1000) || !inRange(alpUln, 1, 1000)) return { ok: false, error: "Enter ALT and ALP upper limits above 0." };
    const r = round1((alt / altUln) / (alp / alpUln));
    let pattern;
    if (r >= 5) pattern = "Hepatocellular";
    else if (r <= 2) pattern = "Cholestatic";
    else pattern = "Mixed";
    const ratio = round2(ast / alt);
    const ratioNote = ratio >= 2
      ? "AST:ALT " + trimNum(ratio) + " (≥2) can fit alcohol-related injury when both enzymes are raised."
      : "AST:ALT " + trimNum(ratio) + ".";
    const summary = "LFT: ALT " + trimNum(alt) + ", AST " + trimNum(ast) + ", ALP " + trimNum(alp) +
      ". R-factor " + trimNum(r) + ": " + pattern + ". " + ratioNote;
    const plain = pattern === "Hepatocellular"
      ? "the liver-cell enzymes are up more than the bile-flow enzyme"
      : pattern === "Cholestatic"
        ? "the bile-flow enzyme is up as much as, or more than, the liver-cell enzymes"
        : "both the liver-cell and bile-flow enzymes are up, without one pattern winning";
    const patient = "The liver-test pattern is " + pattern.toLowerCase() + " (R-factor " + trimNum(r) + "). That means " + plain +
      ". This does not name a cause. Your doctor reads it with the rest of the results.";
    return { ok: true, r: r, pattern: pattern, ratio: ratio, summary: summary, patient: patient };
  }

  function tft(input) {
    const src = input || {};
    const tsh = num(src.tsh);
    const ft4 = num(src.ft4);
    const tshLow = src.tshLow === "" || src.tshLow == null ? 0.4 : num(src.tshLow);
    const tshHigh = src.tshHigh === "" || src.tshHigh == null ? 4 : num(src.tshHigh);
    const ft4Low = src.ft4Low === "" || src.ft4Low == null ? 12 : num(src.ft4Low);
    const ft4High = src.ft4High === "" || src.ft4High == null ? 22 : num(src.ft4High);
    if (!inRange(tsh, 0, 200)) return { ok: false, error: "Enter TSH from 0 to 200 mIU/L." };
    if (!inRange(ft4, 0, 100)) return { ok: false, error: "Enter free T4 from 0 to 100 pmol/L." };
    if (!(tshLow < tshHigh) || !(ft4Low < ft4High)) return { ok: false, error: "The reference range low value must sit below the high value." };
    const tshBand = tsh < tshLow ? "low" : tsh > tshHigh ? "high" : "normal";
    const ft4Band = ft4 < ft4Low ? "low" : ft4 > ft4High ? "high" : "normal";
    let klass;
    if (tshBand === "normal" && ft4Band === "normal") klass = "Euthyroid";
    else if (tshBand === "high" && ft4Band === "low") klass = "Overt hypothyroidism";
    else if (tshBand === "high" && ft4Band === "normal") klass = "Subclinical hypothyroidism";
    else if (tshBand === "low" && ft4Band === "high") klass = "Overt hyperthyroidism";
    else if (tshBand === "low" && ft4Band === "normal") klass = "Subclinical hyperthyroidism";
    else if (tshBand === "low" && ft4Band === "low") klass = "Non-primary pattern (consider central hypothyroidism)";
    else klass = "Discordant pattern (check the assay and binding)";
    const summary = "TFT: TSH " + trimNum(tsh) + " mIU/L, free T4 " + trimNum(ft4) + " pmol/L. " + klass + ".";
    const patient = "Thyroid-stimulating hormone is " + trimNum(tsh) + " and free T4 is " + trimNum(ft4) + " pmol/L. The pattern fits: " +
      klass.toLowerCase() + ". Ranges differ a little between laboratories. Your doctor matches this to how you feel.";
    return { ok: true, klass: klass, tshBand: tshBand, ft4Band: ft4Band, summary: summary, patient: patient };
  }

  function gStage(egfr) {
    if (egfr >= 90) return "G1";
    if (egfr >= 60) return "G2";
    if (egfr >= 45) return "G3a";
    if (egfr >= 30) return "G3b";
    if (egfr >= 15) return "G4";
    return "G5";
  }

  function aStage(acr) {
    if (acr < 3) return "A1";
    if (acr <= 30) return "A2";
    return "A3";
  }

  const KDIGO_RISK = {
    G1: { A1: "Low", A2: "Moderate", A3: "High" },
    G2: { A1: "Low", A2: "Moderate", A3: "High" },
    G3a: { A1: "Moderate", A2: "High", A3: "Very high" },
    G3b: { A1: "High", A2: "Very high", A3: "Very high" },
    G4: { A1: "Very high", A2: "Very high", A3: "Very high" },
    G5: { A1: "Very high", A2: "Very high", A3: "Very high" },
  };

  function kdigoPrompt(risk, g, acr) {
    if (risk === "Low") return "Low risk. If there is diabetes or hypertension, check eGFR and urine ACR yearly.";
    if (risk === "Moderate") return "Moderate risk. Recheck eGFR and ACR at least yearly. Review blood pressure and stop an unnecessary NSAID.";
    if (risk === "High") return "High risk. Recheck every 3–6 months. Refer if eGFR is falling or ACR is rising.";
    const extra = g === "G4" || g === "G5" || acr > 70 ? " eGFR under 30 or ACR over 70 mg/mmol should be referred." : "";
    return "Very high risk. Refer nephrology and recheck every 1–3 months." + extra;
  }

  function kdigo(input) {
    const src = input || {};
    const parsed = parseEgfr(src.egfr);
    if (!parsed.ok) return parsed;
    const acr = num(src.acr);
    if (!inRange(acr, 0, 1000)) return { ok: false, error: "Enter urine ACR from 0 to 1000 mg/mmol." };
    const g = gStage(parsed.egfr);
    const a = aStage(acr);
    const risk = KDIGO_RISK[g][a];
    const prompt = kdigoPrompt(risk, g, acr);
    const summary = "CKD: eGFR " + trimNum(parsed.egfr) + " (" + g + "), urine ACR " + trimNum(acr) + " mg/mmol (" + a + "). KDIGO risk " + risk + ". " + prompt;
    const patient = "The kidney filtration number is " + trimNum(parsed.egfr) + " (" + g + ") and the urine protein ratio is " + a +
      ". On the KDIGO chart that is " + risk.toLowerCase() + " risk. Your clinic uses this to decide how often to recheck, and whether a kidney specialist should see you.";
    return { ok: true, g: g, a: a, risk: risk, egfr: parsed.egfr, acr: acr, prompt: prompt, summary: summary, patient: patient };
  }

  function tetanusPlan(wound, history) {
    const dirty = wound === "dirty";
    const clean = wound === "clean";
    const known = history === "lt5" || history === "5to10" || history === "gt10";
    if (!clean && !dirty) return { ok: false, error: "Choose a wound type." };
    if (!known && history !== "unknown") return { ok: false, error: "Choose the vaccination history." };
    let toxoid = false;
    let tig = false;
    if (history === "unknown") {
      toxoid = true;
      tig = dirty;
    } else if (history === "gt10") toxoid = true;
    else if (history === "5to10") toxoid = dirty;
    const woundText = dirty ? "dirty or tetanus-prone wound" : "clean minor wound";
    let action;
    if (toxoid && tig) action = "Give Tdap (or Td) now, complete the primary course, and give TIG in a separate site.";
    else if (toxoid) action = "Give Tdap (or Td) now. No TIG.";
    else action = "No tetanus toxoid and no TIG.";
    const historyText = history === "lt5" ? "primary series complete and last dose under 5 years"
      : history === "5to10" ? "primary series complete and last dose 5–10 years ago"
        : history === "gt10" ? "primary series complete and last dose over 10 years ago"
          : "primary series incomplete or unknown";
    return {
      ok: true,
      toxoid: toxoid,
      tig: tig,
      line: "Tetanus: " + woundText + ", " + historyText + ". " + action,
    };
  }

  const SUTURE_REMOVAL = [
    { id: "face", site: "Face", days: "3–5 days" },
    { id: "scalp", site: "Scalp", days: "7–10 days" },
    { id: "trunk", site: "Trunk and arms", days: "7–10 days" },
    { id: "legs", site: "Legs", days: "10–14 days" },
    { id: "joint", site: "Over a joint", days: "10–14 days" },
  ];

  function laDose(kg) {
    const weight = num(kg);
    if (!inRange(weight, 1, 200)) return { ok: false, error: "Enter weight from 1 to 200 kg." };
    function row(id, label, mgPerKg, capMg, percent) {
      const mgPerMl = percent === 2 ? 20 : 10;
      const raw = mgPerKg * weight;
      const mg = Math.min(raw, capMg);
      return {
        id: id,
        label: label,
        mgPerKg: mgPerKg,
        capMg: capMg,
        percent: percent,
        mg: round1(mg),
        ml: round1(mg / mgPerMl),
        capped: raw > capMg + 1e-9,
      };
    }
    return {
      ok: true,
      kg: weight,
      rows: [
        row("plain3-1", "Lignocaine 1% plain, 3 mg/kg", 3, 300, 1),
        row("plain3-2", "Lignocaine 2% plain, 3 mg/kg", 3, 300, 2),
        row("plain45-1", "Lignocaine 1% plain, 4.5 mg/kg", 4.5, 300, 1),
        row("plain45-2", "Lignocaine 2% plain, 4.5 mg/kg", 4.5, 300, 2),
        row("adr-1", "Lignocaine 1% with adrenaline, 7 mg/kg", 7, 500, 1),
        row("adr-2", "Lignocaine 2% with adrenaline, 7 mg/kg", 7, 500, 2),
      ],
      note: "Use 3 mg/kg plain as the safer ceiling in a small, elderly, or frail adult. Never exceed the milligram cap. Avoid adrenaline on digits, the nose, the ear, and the penis.",
    };
  }

  const OTTAWA_KNEE = [
    { id: "age55", label: "Age 55 or older" },
    { id: "patella", label: "Isolated tenderness of the patella" },
    { id: "fibula", label: "Tenderness at the head of the fibula" },
    { id: "flex", label: "Cannot flex the knee to 90°" },
    { id: "weight", label: "Cannot bear weight for 4 steps, both immediately and in the clinic" },
  ];

  function ottawaKnee(input) {
    const src = input || {};
    const hits = OTTAWA_KNEE.filter(function (item) { return !!src[item.id]; });
    if (!hits.length) {
      return { ok: true, indicated: false, summary: "Ottawa knee: X-ray not indicated (no rule positive). For adults with an acute injury." };
    }
    return {
      ok: true,
      indicated: true,
      summary: "Ottawa knee: X-ray indicated (" + hits.map(function (item) { return item.label.toLowerCase(); }).join("; ") + ").",
    };
  }

  const WELLS_PE = [
    { id: "dvt", label: "Clinical signs and symptoms of DVT", points: 3 },
    { id: "likely", label: "PE is the leading diagnosis, or equally likely", points: 3 },
    { id: "hr", label: "Heart rate over 100", points: 1.5 },
    { id: "immobile", label: "Immobilisation at least 3 days, or surgery in the past 4 weeks", points: 1.5 },
    { id: "previous", label: "Previous DVT or PE", points: 1.5 },
    { id: "haemoptysis", label: "Haemoptysis", points: 1 },
    { id: "cancer", label: "Malignancy treated within 6 months, or palliative", points: 1 },
  ];

  function formatPoints(n) {
    return Math.abs(n - Math.round(n)) < 1e-9 ? String(Math.round(n)) : n.toFixed(1);
  }

  function wellsPe(input) {
    const src = input || {};
    let score = 0;
    WELLS_PE.forEach(function (item) { if (src[item.id]) score += item.points; });
    const likely = score > 4;
    return {
      ok: true,
      score: score,
      likely: likely,
      summary: "Wells PE " + formatPoints(score) + " (2-tier): PE " + (likely ? "likely" : "unlikely") + ".",
    };
  }

  const PERC = [
    { id: "age50", label: "Age 50 or older" },
    { id: "hr", label: "Heart rate 100 or over" },
    { id: "spo2", label: "Oxygen saturation under 95% on room air" },
    { id: "leg", label: "Unilateral leg swelling" },
    { id: "haemoptysis", label: "Haemoptysis" },
    { id: "surgery", label: "Surgery or trauma within 4 weeks" },
    { id: "previous", label: "Prior DVT or PE" },
    { id: "hormone", label: "Hormone use (oral contraceptive or HRT)" },
  ];

  function percRule(input) {
    const src = input || {};
    const hits = PERC.filter(function (item) { return !!src[item.id]; });
    if (!src.lowRisk) {
      return { ok: true, exclude: false, summary: "PERC not applied: use it only when PE is already unlikely on clinical grounds." };
    }
    if (hits.length) {
      return { ok: true, exclude: false, summary: "PERC positive (" + hits.length + "). It does not exclude PE." };
    }
    return { ok: true, exclude: true, summary: "PERC negative. In a low-probability patient, no D-dimer is needed." };
  }

  const AFTERCARE = {
    laceration: {
      label: "Minor laceration with sutures",
      clinical: "Wound care: minor sutured laceration. Keep clean and dry for 24 hours, then gentle wash. Watch for spreading redness, pus, fever, or opening of the wound. Suture removal timed to the site.",
      patient: [
        "Care of a small stitched wound",
        "",
        "Keep the dressing on and the wound dry for the first 24 hours.",
        "After that, you may shower. Pat the wound dry. Do not soak it in a bath or a pool.",
        "Leave the stitches alone. Do not pull them.",
        "Come back for removal on the day you were given. Face stitches are often ready in 3–5 days. Scalp, trunk, and arms are often 7–10 days. Legs and skin over a joint are often 10–14 days.",
        "Return the same day if the wound opens, bleeds and will not stop, becomes much more red or painful, leaks pus, or you develop a fever.",
        "This sheet is general aftercare. It does not replace the advice you were given for this wound.",
      ].join("\n"),
    },
    abrasion: {
      label: "Abrasion or skin tear",
      clinical: "Wound care: abrasion or skin tear. Clean, non-stick dressing, and review if redness spreads, pain rises, or the tear extends.",
      patient: [
        "Care of a graze or skin tear",
        "",
        "Keep a clean non-stick dressing on the area.",
        "Change the dressing if it is wet or dirty. Wash your hands first.",
        "You may shower, then pat the area dry and put on a new dressing.",
        "Do not rub the tear or pull at loose skin.",
        "Return if the redness spreads, pain gets worse after the first day, the area smells, or you develop a fever.",
        "This sheet is general aftercare. It does not replace the advice you were given for this wound.",
      ].join("\n"),
    },
    burn: {
      label: "Superficial minor burn",
      clinical: "Burn care: superficial minor burn. Cool running water for 20 minutes if still within 3 hours, non-stick dressing, analgesia, and review if the burn blisters widely, circles a limb, or involves the face, hands, or genitals.",
      patient: [
        "Care of a small superficial burn",
        "",
        "If the burn is still fresh (within 3 hours), cool it under gentle running water for 20 minutes. Do not use ice.",
        "Cover it with a clean non-stick dressing. Do not put toothpaste, butter, or oil on it.",
        "Paracetamol is suitable for pain if it is safe for you.",
        "Go to A&E the same day if the burn is on the face, hands, feet, or genitals, goes all the way around a limb, is larger than the palm of your hand, or looks white, brown, or painless.",
        "Return if blisters keep spreading, pain rises, or you feel unwell.",
        "This sheet is for a small superficial burn only.",
      ].join("\n"),
    },
  };

  function aftercare(kind) {
    const row = AFTERCARE[kind];
    if (!row) return { ok: false, error: "Choose a wound type." };
    return { ok: true, id: kind, label: row.label, clinical: row.clinical, patient: row.patient };
  }

  const ESCALATIONS = [
    {
      id: "in-person",
      label: "Convert to in-person clinic review",
      line: "Teleconsult converted to in-person clinic review: a physical examination, auscultation, or measured vitals are needed and cannot be done on video. Patient advised to attend clinic today. Safety-net given.",
    },
    {
      id: "ae",
      label: "Direct to A&E / call 995",
      line: "Red flags explained. Patient advised to go to A&E now or call 995, and not to drive. Emergency symptoms discussed include chest pain, severe breathlessness, collapse, a new neurological deficit, and bleeding that will not stop. Patient acknowledged.",
    },
    {
      id: "limits",
      label: "Teleconsult limitations and safety-net",
      line: "Teleconsult limitations acknowledged: no physical examination, no auscultation, and no measured vitals on this call. Safety-net given. Return to clinic or A&E if symptoms worsen, a red flag appears, or recovery is not as discussed. Patient understood.",
    },
  ];

  function escalation(id) {
    const row = ESCALATIONS.filter(function (item) { return item.id === id; })[0];
    if (!row) return { ok: false, error: "Choose an escalation line." };
    return { ok: true, id: row.id, label: row.label, line: row.line };
  }

  function shiftPace(input) {
    const src = input || {};
    const cases = num(src.cases);
    if (!Number.isFinite(cases) || cases < 0) return { ok: false, error: "Case count is missing." };
    const startedAt = num(src.startedAt);
    const now = num(src.now);
    if (cases === 0 || !Number.isFinite(startedAt) || startedAt <= 0 || !Number.isFinite(now)) {
      return { ok: true, active: false, cases: cases, label: "No cases yet" };
    }
    const ms = now - startedAt;
    if (ms < 0) return { ok: false, error: "Clock went backwards." };
    const minutes = Math.floor(ms / 60000);
    let duration;
    if (minutes < 1) duration = "<1 min";
    else if (minutes < 60) duration = minutes + " min";
    else {
      const h = Math.floor(minutes / 60);
      const m = minutes % 60;
      duration = h + "h " + (m < 10 ? "0" : "") + m + "m";
    }
    let label = duration;
    if (minutes >= 1) {
      const rate = cases / (ms / 3600000);
      label += " · " + (Math.round(rate * 10) / 10).toFixed(1) + " cases/hr";
    }
    return { ok: true, active: true, cases: cases, minutes: minutes, label: label };
  }

  return {
    EGFR_PRESETS: EGFR_PRESETS,
    RENAL_DRUGS: RENAL_DRUGS,
    INTERACTIONS: INTERACTIONS,
    BEERS: BEERS,
    SUTURE_REMOVAL: SUTURE_REMOVAL,
    OTTAWA_KNEE: OTTAWA_KNEE,
    WELLS_PE: WELLS_PE,
    PERC: PERC,
    AFTERCARE: AFTERCARE,
    ESCALATIONS: ESCALATIONS,
    bandLabel: bandLabel,
    parseEgfr: parseEgfr,
    renalCheck: renalCheck,
    renalReviewLine: renalReviewLine,
    filterInteractions: filterInteractions,
    fbc: fbc,
    lft: lft,
    tft: tft,
    gStage: gStage,
    aStage: aStage,
    kdigo: kdigo,
    tetanusPlan: tetanusPlan,
    laDose: laDose,
    ottawaKnee: ottawaKnee,
    wellsPe: wellsPe,
    percRule: percRule,
    aftercare: aftercare,
    escalation: escalation,
    shiftPace: shiftPace,
    fold: fold,
  };
});
