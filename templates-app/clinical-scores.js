// On-device clinical scores for a Singapore GP consult.
// Inputs stay in the page. Nothing is stored or sent.
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ClinicalScores = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  function flag(v) {
    return !!v;
  }

  function num(v) {
    if (typeof v === "number") return v;
    if (v === "" || v == null) return NaN;
    return Number(String(v).trim());
  }

  function centor(input) {
    const src = input || {};
    const age = num(src.age);
    if (!Number.isFinite(age) || age < 0 || age > 120) return { error: "Enter age in years." };
    let score = 0;
    if (flag(src.exudate)) score += 1;
    if (flag(src.nodes)) score += 1;
    if (flag(src.fever)) score += 1;
    if (flag(src.noCough)) score += 1;
    if (age < 15) score += 1;
    else if (age >= 45) score -= 1;
    let guidance;
    let band;
    if (score <= 1) {
      band = "unlikely";
      guidance = "Strep unlikely. Symptomatic care; antibiotics not indicated.";
    } else if (score <= 3) {
      band = "intermediate";
      guidance = "Intermediate. Consider a throat swab; antibiotics if positive.";
    } else {
      band = "likely";
      guidance = "Strep likely. Consider empiric antibiotics or confirm with a swab.";
    }
    return { score: score, band: band, summary: "Centor/McIsaac " + score + ": " + guidance };
  }

  function crb65(input) {
    const src = input || {};
    let score = 0;
    if (flag(src.confusion)) score += 1;
    if (flag(src.respiratoryRate)) score += 1;
    if (flag(src.bloodPressure)) score += 1;
    if (flag(src.age65)) score += 1;
    let guidance;
    if (score <= 0) guidance = "low risk; suitable for home treatment.";
    else if (score <= 2) guidance = "consider hospital assessment.";
    else guidance = "urgent hospital admission.";
    return { score: score, summary: "CRB-65 " + score + ": " + guidance };
  }

  function ottawa(input) {
    const src = input || {};
    const ankle = flag(src.lateralMalleolus) || flag(src.medialMalleolus);
    const foot = flag(src.fifthMetatarsal) || flag(src.navicular);
    const weight = flag(src.unableToBearWeight);
    const indicated = ankle || foot || weight;
    if (!indicated) return { indicated: false, summary: "Ottawa ankle: X-ray not indicated." };
    let where;
    if (ankle && foot) where = "ankle and foot";
    else if (ankle) where = "ankle";
    else if (foot) where = "foot";
    else where = "unable to bear weight 4 steps";
    return { indicated: true, summary: "Ottawa ankle: X-ray indicated (" + where + ")." };
  }

  const WELLS = [
    { id: "cancer", label: "Active cancer", points: 1 },
    { id: "paralysis", label: "Paralysis, paresis, or recent plaster", points: 1 },
    { id: "bedridden", label: "Bedridden >3 days or surgery within 12 weeks", points: 1 },
    { id: "tenderness", label: "Tenderness along the deep veins", points: 1 },
    { id: "legSwollen", label: "Entire leg swollen", points: 1 },
    { id: "calf", label: "Calf swelling >3 cm vs the other side", points: 1 },
    { id: "oedema", label: "Pitting oedema in the symptomatic leg", points: 1 },
    { id: "collateral", label: "Collateral superficial veins", points: 1 },
    { id: "previous", label: "Previous DVT", points: 1 },
    { id: "alternate", label: "Alternative diagnosis at least as likely", points: -2 },
  ];

  function wells(input) {
    const src = input || {};
    let score = 0;
    WELLS.forEach((item) => {
      if (flag(src[item.id])) score += item.points;
    });
    const likely = score >= 2;
    return {
      score: score,
      likely: likely,
      summary: "Wells DVT " + score + ": DVT " + (likely ? "likely" : "unlikely") + ".",
    };
  }

  function chaGuidance(score, female) {
    if (female) {
      if (score >= 3) return "anticoagulation recommended.";
      if (score >= 2) return "consider anticoagulation.";
      return "anticoagulation not recommended.";
    }
    if (score >= 2) return "anticoagulation recommended.";
    if (score >= 1) return "consider anticoagulation.";
    return "anticoagulation not recommended.";
  }

  function cha2ds2vasc(input) {
    const src = input || {};
    const age = num(src.age);
    if (!Number.isFinite(age) || age < 0 || age > 120) return { error: "Enter age in years." };
    const female = flag(src.female);
    let score = 0;
    if (flag(src.heartFailure)) score += 1;
    if (flag(src.hypertension)) score += 1;
    if (age >= 75) score += 2;
    else if (age >= 65) score += 1;
    if (flag(src.diabetes)) score += 1;
    if (flag(src.stroke)) score += 2;
    if (flag(src.vascular)) score += 1;
    if (female) score += 1;
    const guidance = chaGuidance(score, female);
    return {
      score: score,
      summary: "CHA2DS2-VASc " + score + " (" + (female ? "female" : "male") + "): " + guidance,
    };
  }

  function ckdStage(egfr) {
    if (egfr >= 90) return "G1";
    if (egfr >= 60) return "G2";
    if (egfr >= 45) return "G3a";
    if (egfr >= 30) return "G3b";
    if (egfr >= 15) return "G4";
    return "G5";
  }

  // CKD-EPI 2021 creatinine, race-free. Scr in mg/dL.
  function egfrFromScr(scr, age, female) {
    const kappa = female ? 0.7 : 0.9;
    const alpha = female ? -0.241 : -0.302;
    const ratio = scr / kappa;
    const min = Math.min(ratio, 1);
    const max = Math.max(ratio, 1);
    let value = 142 * Math.pow(min, alpha) * Math.pow(max, -1.2) * Math.pow(0.9938, age);
    if (female) value *= 1.012;
    return value;
  }

  function egfr(input) {
    const src = input || {};
    const age = num(src.age);
    const sex = src.sex === "female" || src.sex === "male" ? src.sex : "";
    const unit = src.unit === "mg/dl" ? "mg/dl" : "umol";
    const raw = num(src.creatinine);
    if (!sex) return { error: "Select sex." };
    if (!Number.isFinite(age) || age < 18 || age > 120) return { error: "CKD-EPI 2021 is for age 18 and over." };
    if (!Number.isFinite(raw)) return { error: "Enter creatinine." };
    const umol = unit === "mg/dl" ? raw * 88.4 : raw;
    if (umol < 10 || umol > 3000) return { error: "Creatinine is outside 10–3000 µmol/L." };
    const scr = umol / 88.4;
    const rawGfr = egfrFromScr(scr, age, sex === "female");
    const rounded = Math.round(rawGfr);
    const stage = ckdStage(rounded);
    return {
      egfr: rounded,
      stage: stage,
      summary: "eGFR " + rounded + " mL/min/1.73m² (CKD-EPI 2021): CKD " + stage + ".",
    };
  }

  function bmi(input) {
    const src = input || {};
    const weight = num(src.weightKg);
    const height = num(src.heightCm);
    if (!Number.isFinite(weight) || weight < 2 || weight > 300) return { error: "Enter weight from 2 to 300 kg." };
    if (!Number.isFinite(height) || height < 40 || height > 250) return { error: "Enter height from 40 to 250 cm." };
    const value = weight / Math.pow(height / 100, 2);
    const shown = Math.round(value * 10) / 10;
    let category;
    if (value < 18.5) category = "underweight";
    else if (value < 23) category = "normal";
    else if (value < 27.5) category = "moderate risk / overweight";
    else category = "high risk / obese";
    const text = Number.isInteger(shown) ? String(shown) : shown.toFixed(1);
    return {
      bmi: shown,
      category: category,
      summary: "BMI " + text + ": " + category + " (HPB Asian).",
    };
  }

  function scoreItems(items, count, max) {
    if (!Array.isArray(items) || items.length !== count) return { error: "Answer every item." };
    let total = 0;
    for (let i = 0; i < items.length; i++) {
      const n = num(items[i]);
      if (!Number.isInteger(n) || n < 0 || n > max) return { error: "Each item is 0 to " + max + "." };
      total += n;
    }
    return { score: total };
  }

  function phq2(items) {
    const scored = scoreItems(items, 2, 3);
    if (scored.error) return scored;
    const positive = scored.score >= 3;
    return {
      score: scored.score,
      positive: positive,
      summary: "PHQ-2 " + scored.score + ": " + (positive ? "positive screen" : "negative screen") + ".",
    };
  }

  function gad7(items) {
    const scored = scoreItems(items, 7, 3);
    if (scored.error) return scored;
    let severity;
    if (scored.score <= 4) severity = "minimal";
    else if (scored.score <= 9) severity = "mild";
    else if (scored.score <= 14) severity = "moderate";
    else severity = "severe";
    return { score: scored.score, severity: severity, summary: "GAD-7 " + scored.score + ": " + severity + "." };
  }

  const PHQ2_ITEMS = [
    "Little interest or pleasure in doing things",
    "Feeling down, depressed, or hopeless",
  ];

  const GAD7_ITEMS = [
    "Feeling nervous, anxious, or on edge",
    "Not being able to stop or control worrying",
    "Worrying too much about different things",
    "Trouble relaxing",
    "Being so restless it is hard to sit still",
    "Becoming easily annoyed or irritable",
    "Feeling afraid, as if something awful might happen",
  ];

  return {
    centor: centor,
    crb65: crb65,
    ottawa: ottawa,
    wells: wells,
    WELLS: WELLS,
    cha2ds2vasc: cha2ds2vasc,
    egfr: egfr,
    ckdStage: ckdStage,
    bmi: bmi,
    phq2: phq2,
    gad7: gad7,
    PHQ2_ITEMS: PHQ2_ITEMS,
    GAD7_ITEMS: GAD7_ITEMS,
  };
});
