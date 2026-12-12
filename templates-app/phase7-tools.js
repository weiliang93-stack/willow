// On-device Phase 7 helpers: blood pressure, lipids, sick-day rules,
// asthma scores, peak flow, inhaler references, contraception, STI,
// travel advice, and the shortcut list.
//
// Nothing here talks to the network, writes app_state, or stores a name,
// NRIC, phone number, or date of birth. Readings and ticks stay in memory.
// Quick macros and density live in the Phase 4 settings backup.
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Phase7Tools = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  function num(v) {
    if (typeof v === "number") return v;
    if (v == null) return NaN;
    const text = String(v).trim();
    if (!text) return NaN;
    return Number(text);
  }

  function phiFree(text) {
    const s = String(text || "");
    if (/\b[STFGM]\d{7}[A-Z]\b/.test(s)) return false;
    if (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(s)) return false;
    if (/(?:\+65[\s-]?)?[689]\d{7}\b/.test(s)) return false;
    if (/\b(?:nric|passport|date of birth|d\.o\.b)\b/i.test(s)) return false;
    return true;
  }

  function cleanName(value, fallback, max) {
    const text = String(value == null ? "" : value).replace(/[\u0000-\u001F]/g, "").trim();
    if (!text) return fallback;
    if (text.length > max || !phiFree(text)) return null;
    return text;
  }

  const BP_LIMITS = {
    clinic: { high: [130, 85], stage1: [140, 90], stage2: [160, 100], crisis: [180, 120] },
    home: { high: [125, 80], stage1: [135, 85], stage2: [150, 95], crisis: [180, 120] },
  };

  const BP_LABELS = {
    normal: "Normal",
    "high-normal": "High-normal",
    stage1: "Stage 1",
    stage2: "Stage 2",
    crisis: "Hypertensive urgency / crisis",
  };

  function classifyBp(systolic, diastolic, setting) {
    const limits = BP_LIMITS[setting];
    if (!limits) return "normal";
    function hits(pair) { return systolic >= pair[0] || diastolic >= pair[1]; }
    let stage = "normal";
    if (hits(limits.high)) stage = "high-normal";
    if (hits(limits.stage1)) stage = "stage1";
    if (hits(limits.stage2)) stage = "stage2";
    if (hits(limits.crisis)) stage = "crisis";
    return stage;
  }

  function averageBp(input) {
    const src = input || {};
    const setting = src.setting === "home" || src.setting === "clinic" ? src.setting : "";
    if (!setting) return { ok: false, error: "Choose clinic or home." };
    const list = Array.isArray(src.readings) ? src.readings : [];
    if (list.length > 3) return { ok: false, error: "Use 2 or 3 readings." };
    const pairs = [];
    for (let i = 0; i < list.length; i++) {
      const row = list[i] || {};
      const sRaw = row.systolic == null ? "" : String(row.systolic).trim();
      const dRaw = row.diastolic == null ? "" : String(row.diastolic).trim();
      if (!sRaw && !dRaw) continue;
      if (!sRaw || !dRaw) return { ok: false, error: "Enter both numbers for each reading." };
      const systolic = num(sRaw);
      const diastolic = num(dRaw);
      if (!Number.isFinite(systolic) || !Number.isFinite(diastolic)) return { ok: false, error: "Readings must be numbers." };
      if (systolic < 70 || systolic > 260 || diastolic < 40 || diastolic > 160) return { ok: false, error: "That reading is outside 70-260 / 40-160." };
      if (systolic <= diastolic) return { ok: false, error: "Systolic should be higher than diastolic." };
      pairs.push({ systolic: systolic, diastolic: diastolic });
    }
    if (pairs.length < 2) return { ok: false, error: "Enter 2 or 3 readings." };
    let sSum = 0;
    let dSum = 0;
    pairs.forEach(function (pair) { sSum += pair.systolic; dSum += pair.diastolic; });
    const systolic = Math.round(sSum / pairs.length);
    const diastolic = Math.round(dSum / pairs.length);
    const stage = classifyBp(systolic, diastolic, setting);
    const where = setting === "home" ? "home" : "clinic";
    let summary = "Mean BP " + systolic + "/" + diastolic + " mmHg (" + where + "). " + BP_LABELS[stage] + ".";
    if (stage === "crisis") summary += " Red flag: 180/120 or higher.";
    return {
      ok: true,
      setting: setting,
      count: pairs.length,
      systolic: systolic,
      diastolic: diastolic,
      stage: stage,
      label: BP_LABELS[stage],
      crisis: stage === "crisis",
      summary: summary,
      line: summary + " Singapore MOH thresholds.",
    };
  }

  const LIPID_TIERS = [
    { id: "very-high", label: "Very high", detail: "ASCVD, or diabetes with target-organ damage", ldl: "<1.4", intensity: "high" },
    { id: "high", label: "High", detail: "Diabetes, CKD stage 3 or worse, or LDL-C 4.9 mmol/L or higher", ldl: "<1.8", intensity: "high" },
    { id: "moderate", label: "Moderate", detail: "Risk above low, without a very-high or high feature", ldl: "<2.6", intensity: "moderate" },
    { id: "low", label: "Low", detail: "No major risk feature", ldl: "<3.4", intensity: "lifestyle" },
  ];

  const STATINS = {
    high: ["Rosuvastatin 20-40 mg", "Atorvastatin 40-80 mg"],
    moderate: ["Simvastatin 20-40 mg", "Atorvastatin 10-20 mg", "Rosuvastatin 5-10 mg"],
  };

  const EZETIMIBE = "If LDL-C stays above target on a tolerated statin, add ezetimibe 10 mg daily.";

  function lipidGuide(tierId) {
    const tier = LIPID_TIERS.filter(function (row) { return row.id === tierId; })[0];
    if (!tier) return { ok: false, error: "Choose a risk tier." };
    const statins = STATINS[tier.intensity] ? STATINS[tier.intensity].slice() : [];
    let line = "Lipid target: " + tier.label.toLowerCase() + " risk, LDL-C " + tier.ldl + " mmol/L.";
    if (tier.intensity === "high") line += " High-intensity statin (rosuvastatin 20-40 mg or atorvastatin 40-80 mg).";
    else if (tier.intensity === "moderate") line += " Moderate-intensity statin (simvastatin 20-40 mg, atorvastatin 10-20 mg, or rosuvastatin 5-10 mg).";
    else line += " Lifestyle first. A statin is not automatic unless LDL-C stays at or above 3.4 mmol/L.";
    if (tier.intensity !== "lifestyle") line += " " + EZETIMIBE;
    return {
      ok: true,
      id: tier.id,
      label: tier.label,
      detail: tier.detail,
      ldl: tier.ldl,
      intensity: tier.intensity,
      statins: statins,
      ezetimibe: tier.intensity === "lifestyle" ? "" : EZETIMIBE,
      line: line,
    };
  }

  const SADMANS = [
    { id: "su", letter: "S", name: "Sulfonylureas", why: "Hypoglycaemia when intake is poor." },
    { id: "ace", letter: "A", name: "ACE inhibitors", why: "Acute kidney injury when volume is down." },
    { id: "diuretic", letter: "D", name: "Diuretics", why: "Dehydration and acute kidney injury." },
    { id: "metformin", letter: "M", name: "Metformin", why: "Lactic acidosis if the person is unwell or dehydrated." },
    { id: "arb", letter: "A", name: "ARBs", why: "Same kidney risk as an ACE inhibitor." },
    { id: "nsaid", letter: "N", name: "NSAIDs", why: "Acute kidney injury, especially with an ACE inhibitor and a diuretic." },
    { id: "sglt2", letter: "S", name: "SGLT2 inhibitors", why: "Volume loss and euglycaemic ketoacidosis." },
  ];

  const TITRATION = [
    { id: "bp", title: "Blood pressure", text: "Confirm with home readings. Titrate every 2-4 weeks. Do not chase one clinic spike." },
    { id: "ace", title: "ACE inhibitor or ARB", text: "Recheck creatinine and potassium in 1-2 weeks. A creatinine rise up to about 30% can be accepted if the person is well. A larger rise: reduce or stop, and look for dehydration." },
    { id: "statin", title: "Statin", text: "Recheck lipids in 6-8 weeks. New muscle pain: stop the statin and check CK." },
    { id: "metformin", title: "Metformin", text: "Take with meals. Pause on sick days. Stop if eGFR is under 30." },
    { id: "sglt2", title: "SGLT2 inhibitor", text: "Pause on sick days. Do not start below the product's eGFR cut-off." },
  ];

  const SICK_CLINICAL = "Sick-day advice: if vomiting, diarrhoea, or poor intake, pause sulfonylurea, ACE inhibitor or ARB, diuretic, metformin, NSAID, and SGLT2 inhibitor until eating and drinking normally. Seek care if drowsy, unable to keep fluids down, or very unwell (possible euglycaemic ketoacidosis).";

  const SICK_PATIENT = "If you are vomiting, have diarrhoea, or cannot eat and drink as usual, pause these tablets until you are eating and drinking normally: sulfonylurea diabetes tablets, ACE inhibitor or ARB blood-pressure tablets, water tablets, metformin, anti-inflammatory painkillers, and SGLT2 inhibitor tablets. An SGLT2 inhibitor can cause ketoacidosis even when the sugar looks normal. Restart the tablets when you are well, unless a doctor has said otherwise. Get help the same day if you are drowsy, cannot keep fluids down, or feel very unwell.";

  function sickDay() {
    return {
      rules: SADMANS.map(function (row) { return { id: row.id, letter: row.letter, name: row.name, why: row.why }; }),
      pearls: TITRATION.map(function (row) { return { id: row.id, title: row.title, text: row.text }; }),
      clinical: SICK_CLINICAL,
      patient: SICK_PATIENT,
    };
  }

  const ACT_ITEMS = [
    {
      id: "activity",
      prompt: "In the past 4 weeks, how much of the time did asthma stop you getting things done?",
      options: [
        { score: 1, label: "All of the time" },
        { score: 2, label: "Most of the time" },
        { score: 3, label: "Some of the time" },
        { score: 4, label: "A little of the time" },
        { score: 5, label: "None of the time" },
      ],
    },
    {
      id: "breath",
      prompt: "How often have you been short of breath?",
      options: [
        { score: 1, label: "More than once a day" },
        { score: 2, label: "Once a day" },
        { score: 3, label: "3 to 6 times a week" },
        { score: 4, label: "Once or twice a week" },
        { score: 5, label: "Not at all" },
      ],
    },
    {
      id: "night",
      prompt: "How often did asthma wake you at night or earlier than usual?",
      options: [
        { score: 1, label: "4 or more nights a week" },
        { score: 2, label: "2 to 3 nights a week" },
        { score: 3, label: "Once a week" },
        { score: 4, label: "Once or twice" },
        { score: 5, label: "Not at all" },
      ],
    },
    {
      id: "reliever",
      prompt: "How often have you used the reliever inhaler?",
      options: [
        { score: 1, label: "3 or more times a day" },
        { score: 2, label: "1 or 2 times a day" },
        { score: 3, label: "2 or 3 times a week" },
        { score: 4, label: "Once a week or less" },
        { score: 5, label: "Not at all" },
      ],
    },
    {
      id: "control",
      prompt: "How would you rate asthma control?",
      options: [
        { score: 1, label: "Not controlled at all" },
        { score: 2, label: "Poorly controlled" },
        { score: 3, label: "Somewhat controlled" },
        { score: 4, label: "Well controlled" },
        { score: 5, label: "Completely controlled" },
      ],
    },
  ];

  function actScore(answers) {
    if (!Array.isArray(answers) || answers.length !== 5) return { ok: false, error: "Answer all 5 items." };
    let total = 0;
    for (let i = 0; i < 5; i++) {
      const score = Number(answers[i]);
      if (!Number.isInteger(score) || score < 1 || score > 5) return { ok: false, error: "Answer all 5 items." };
      total += score;
    }
    let band = "poor";
    let label = "Very poorly controlled";
    if (total >= 20) { band = "well"; label = "Well controlled"; }
    else if (total >= 16) { band = "not-well"; label = "Not well controlled"; }
    return { ok: true, score: total, min: 5, max: 25, band: band, label: label, line: "ACT " + total + "/25. " + label + "." };
  }

  const MMRC = [
    { grade: 0, short: "Strenuous exercise only", label: "Breathless only with strenuous exercise." },
    { grade: 1, short: "Hurrying or a slight hill", label: "Short of breath when hurrying on the level or walking up a slight hill." },
    { grade: 2, short: "Slower than peers on the level", label: "Walks slower than people of the same age on the level because of breathlessness, or has to stop for breath when walking at their own pace." },
    { grade: 3, short: "Stops after about 100 m", label: "Stops for breath after walking about 100 metres or after a few minutes on the level." },
    { grade: 4, short: "Too breathless to leave the house", label: "Too breathless to leave the house, or breathless when dressing or undressing." },
  ];

  function mmrcGrade(grade) {
    const n = Number(grade);
    const row = MMRC.filter(function (item) { return item.grade === n; })[0];
    if (!row) return { ok: false, error: "Choose an mMRC grade from 0 to 4." };
    return { ok: true, grade: row.grade, short: row.short, label: row.label, line: "mMRC grade " + row.grade + ". " + row.short + "." };
  }

  function predictedPefr(sex, age, heightCm) {
    const who = sex === "male" || sex === "female" ? sex : "";
    const years = num(age);
    const height = num(heightCm);
    if (!who) return { ok: false, error: "Choose sex." };
    if (!Number.isFinite(years) || !Number.isFinite(height)) return { ok: false, error: "Enter age and height." };
    if (years < 15 || years > 85 || height < 140 || height > 210) return { ok: false, error: "Adult formula only: age 15-85 years, height 140-210 cm." };
    const ln = who === "male"
      ? 0.544 * Math.log(years) - 0.0151 * years - 74.7 / height + 5.48
      : 0.376 * Math.log(years) - 0.0120 * years - 58.8 / height + 5.63;
    return { ok: true, sex: who, age: years, height: height, predicted: Math.round(Math.exp(ln)) };
  }

  function pefrZone(percent) {
    if (percent >= 80) return { id: "green", label: "Green" };
    if (percent >= 50) return { id: "yellow", label: "Yellow" };
    return { id: "red", label: "Red" };
  }

  function pefrAssessment(input) {
    const src = input || {};
    const predicted = predictedPefr(src.sex, src.age, src.height);
    if (!predicted.ok) return predicted;
    const measured = num(src.measured);
    if (!Number.isFinite(measured)) return { ok: false, error: "Enter the measured peak flow." };
    if (measured < 50 || measured > 900) return { ok: false, error: "Measured peak flow should be 50-900 L/min." };
    const percentPredicted = Math.round(measured / predicted.predicted * 100);
    let personal = null;
    let percentBest = null;
    const bestRaw = src.personalBest == null ? "" : String(src.personalBest).trim();
    if (bestRaw) {
      personal = num(bestRaw);
      if (!Number.isFinite(personal) || personal < 50 || personal > 900) return { ok: false, error: "Personal best should be 50-900 L/min." };
      percentBest = Math.round(measured / personal * 100);
    }
    const zone = pefrZone(percentBest == null ? percentPredicted : percentBest);
    let line = "PEFR " + Math.round(measured) + " L/min, " + percentPredicted + "% of predicted " + predicted.predicted + " L/min";
    if (percentBest != null) line += ", " + percentBest + "% of personal best " + Math.round(personal) + " L/min";
    line += ". " + zone.label + " zone.";
    return {
      ok: true,
      predicted: predicted.predicted,
      measured: Math.round(measured),
      percentPredicted: percentPredicted,
      personalBest: personal == null ? null : Math.round(personal),
      percentBest: percentBest,
      zone: zone.id,
      zoneLabel: zone.label,
      zoneFrom: percentBest == null ? "predicted" : "best",
      line: line,
    };
  }

  const GINA = {
    track1: {
      title: "Track 1 (preferred)",
      summary: "Low-dose ICS-formoterol is the reliever. Do not use a SABA alone.",
      steps: [
        "Steps 1-2: as-needed low-dose ICS-formoterol.",
        "Step 3: maintenance and reliever therapy (MART) with low-dose ICS-formoterol.",
        "Step 4: MART with medium-dose ICS-formoterol.",
        "Step 5: add a LAMA, check technique and adherence, and refer.",
      ],
    },
    track2: {
      title: "Track 2 (alternative)",
      summary: "Use when ICS-formoterol is not available or not suitable. The reliever is a SABA, and an ICS is still required.",
      steps: [
        "Step 1: take an ICS dose whenever the SABA is taken.",
        "Step 2: daily low-dose ICS, plus as-needed SABA.",
        "Step 3: low-dose ICS-LABA maintenance, plus as-needed SABA.",
        "Steps 4-5: medium-dose ICS-LABA, then add a LAMA and refer.",
      ],
    },
  };

  const GOLD = [
    { id: "A", label: "Group A", who: "mMRC 0-1 and 0-1 moderate exacerbations, none needing a hospital.", rx: "A bronchodilator: short-acting, a LABA, or a LAMA." },
    { id: "B", label: "Group B", who: "mMRC 2 or higher and 0-1 moderate exacerbations, none needing a hospital.", rx: "LABA plus LAMA." },
    { id: "E", label: "Group E", who: "2 or more moderate exacerbations, or any hospital admission.", rx: "LABA plus LAMA. Add an ICS if eosinophils are 300 or higher, or 100 or higher with exacerbations." },
  ];

  const DEVICES = [
    { id: "mdi", name: "MDI + spacer", steps: ["Shake the canister and fit it in the spacer.", "Breathe out, seal the lips, and press once.", "One slow breath and a 10-second hold, or 5 tidal breaths.", "One puff at a time. Rinse the mouth after an inhaled steroid."] },
    { id: "turbuhaler", name: "Turbuhaler", steps: ["Unscrew the cover. Hold upright.", "Twist the base one way, then back, until it clicks.", "Breathe out away from the mouthpiece.", "Seal the lips and breathe in strongly and deeply, then hold.", "Replace the cover. Rinse after an inhaled steroid."] },
    { id: "accuhaler", name: "Accuhaler", steps: ["Open with the thumb grip until it clicks.", "Slide the lever until it clicks. Do not tip it after that.", "Breathe out away from the mouthpiece.", "Seal the lips, breathe in steadily, and hold.", "Close the thumb grip. Rinse after an inhaled steroid."] },
    { id: "ellipta", name: "Ellipta", steps: ["Slide the cover down until it clicks. Do not shake.", "Breathe out away from the mouthpiece.", "Seal the lips and take one long steady breath in.", "Hold, then close the cover. Opening it once is one dose."] },
    { id: "respimat", name: "Respimat", steps: ["With the cap closed, twist the base until it clicks.", "Flip the cap open.", "Breathe out, seal the lips, then press and breathe in slowly together.", "Hold, and close the cap.", "A new inhaler is primed into the air as the leaflet says."] },
  ];

  function deviceLine(id) {
    const device = DEVICES.filter(function (row) { return row.id === id; })[0];
    if (!device) return { ok: false, error: "Choose a device." };
    return { ok: true, id: device.id, name: device.name, line: "Inhaler technique reviewed (" + device.name + "): " + device.steps.join(" ") };
  }

  function sgtStamp(now) {
    const when = now instanceof Date ? now : new Date();
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Singapore",
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(when);
  }

  function asthmaPlan(input) {
    const src = input || {};
    const preventer = cleanName(src.preventer, "preventer inhaler", 40);
    const preventerPuffs = cleanName(src.preventerPuffs, "2 puffs twice a day", 40);
    const reliever = cleanName(src.reliever, "reliever inhaler", 40);
    const relieverPuffs = cleanName(src.relieverPuffs, "2 puffs", 40);
    if (!preventer || !preventerPuffs || !reliever || !relieverPuffs) return { ok: false, error: "Inhaler names cannot include a phone number or NRIC." };
    let best = null;
    const bestRaw = src.personalBest == null ? "" : String(src.personalBest).trim();
    if (bestRaw) {
      best = num(bestRaw);
      if (!Number.isFinite(best) || best < 50 || best > 900) return { ok: false, error: "Personal best should be 50-900 L/min." };
      best = Math.round(best);
    }
    const date = cleanName(src.date, sgtStamp(src.now), 32);
    if (!date) return { ok: false, error: "The date was not usable." };
    const greenCut = best == null ? "" : Math.round(best * 0.8) + " L/min";
    const redCut = best == null ? "" : Math.round(best * 0.5) + " L/min";
    const bestLine = best == null
      ? "Use your usual personal best if you know it."
      : "Personal best " + best + " L/min. Green is at least " + greenCut + " (80%). Yellow is 50-79%. Red is under " + redCut + " (50%).";
    const patient = [
      "Asthma action plan. " + date + ". This sheet has no name on it.",
      "",
      "GREEN — usual day.",
      bestLine,
      "Continue " + preventer + ", " + preventerPuffs + ". Use " + reliever + " " + relieverPuffs + " only if you need it.",
      "",
      "YELLOW — getting worse.",
      "Peak flow 50-79% of your best, or you need the reliever more often, or symptoms wake you.",
      "Take " + reliever + " " + relieverPuffs + ", and repeat every 4 hours if you are still tight. See a GP today or the next working day.",
      "",
      "RED — emergency.",
      "Peak flow under 50% of your best, the reliever is not lasting, or you cannot speak a full sentence.",
      "Take " + reliever + " " + relieverPuffs + " now, sit upright, and call 995 if it does not settle. Do not drive yourself.",
    ].join("\n");
    const summary = "Asthma plan (" + date + "): green, continue " + preventer + ". Yellow 50-79%: extra " + reliever + " and see a GP. Red, under 50% or unable to speak a sentence: " + reliever + " now and call 995.";
    return {
      ok: true,
      date: date,
      preventer: preventer,
      reliever: reliever,
      personalBest: best,
      greenCut: best == null ? null : Math.round(best * 0.8),
      redCut: best == null ? null : Math.round(best * 0.5),
      summary: summary,
      patient: patient,
    };
  }

  function missedPill(input) {
    const src = input || {};
    const count = Number(src.count);
    const week = Number(src.week);
    if (count !== 1 && count !== 2) return { ok: false, error: "Choose 1 missed pill, or 2 or more." };
    if (week !== 1 && week !== 2 && week !== 3) return { ok: false, error: "Choose week 1, 2, or 3 of the pack." };
    if (count === 1) {
      const steps = [
        "Take the missed pill as soon as you remember.",
        "Take the next pill at the usual time, even if that is two pills in one day.",
        "No extra contraception is needed.",
        "Emergency contraception is not usually needed.",
      ];
      return {
        ok: true,
        count: 1,
        week: week,
        backup: false,
        ec: "not-usually",
        steps: steps,
        line: "Missed 1 combined pill in week " + week + ". Take it as soon as remembered and continue the pack. No extra contraception. Emergency contraception is not usually needed.",
      };
    }
    const steps = [
      "Take the most recent missed pill now. Leave any earlier missed pills.",
      "Keep taking the rest of the pack at the usual time.",
      "Use condoms, or abstain, for the next 7 days.",
    ];
    let ec = "not-usually";
    if (week === 1) {
      ec = "consider";
      steps.push("Consider emergency contraception if there was unprotected sex in the pill-free interval or in week 1.");
    } else if (week === 2) {
      steps.push("Emergency contraception is not usually needed if the 7 pills before the miss were taken correctly.");
    } else {
      steps.push("Finish the active pills and start the next pack straight away. Skip the pill-free interval.");
      steps.push("Emergency contraception is not usually needed if the 7 pills before the miss were taken correctly.");
    }
    const line = "Missed 2 or more combined pills in week " + week + ". " + steps.join(" ");
    return { ok: true, count: 2, week: week, backup: true, ec: ec, steps: steps, line: line };
  }

  const EC_OPTIONS = [
    { id: "lng", name: "Levonorgestrel 1.5 mg", window: "Within 72 hours. Sooner is better.", note: "Less effective above 70 kg or BMI 26. A copper IUD or ulipristal is then the better choice." },
    { id: "upa", name: "Ulipristal acetate 30 mg", window: "Within 120 hours.", note: "Preferred over levonorgestrel from 72 to 120 hours. Do not start a hormonal method for 5 days afterwards." },
    { id: "iud", name: "Copper IUD", window: "Within 5 days of unprotected sex, or up to 5 days after the earliest likely ovulation.", note: "The most effective emergency method. It can stay in as ongoing contraception." },
  ];

  const COCP_CI = [
    { id: "aura", title: "Migraine with aura", grade: "UKMEC 4", detail: "Do not use a combined pill at any age." },
    { id: "vte", title: "Current or past venous thromboembolism", grade: "UKMEC 4", detail: "Do not use a combined pill." },
    { id: "smoke", title: "Smoker aged 35 or over", grade: "UKMEC 4 at 15 or more cigarettes a day. UKMEC 3 if fewer.", detail: "Offer a progestogen-only method." },
    { id: "bp", title: "Blood pressure 160/100 or higher", grade: "UKMEC 4", detail: "Control the pressure first." },
    { id: "cvd", title: "Ischaemic heart disease or stroke", grade: "UKMEC 4", detail: "Do not use a combined pill." },
    { id: "breast", title: "Current breast cancer", grade: "UKMEC 4", detail: "Do not use a combined pill." },
    { id: "thrombophilia", title: "Known thrombogenic mutation", grade: "UKMEC 4", detail: "Do not use a combined pill." },
  ];

  const STI_COUNSEL = "STI counselling: finish the treatment discussed. No sex for 7 days, and until partners have been treated. Partners need a check. Return if symptoms persist, and have a repeat test in about 3 months.";

  const STI_TOPICS = [
    { id: "urethritis", title: "Urethritis and cervicitis", points: [
      "NAAT for gonorrhoea and chlamydia, on a first-void urine or a swab.",
      "Treat both while results are pending: ceftriaxone 500 mg IM once, plus doxycycline 100 mg twice daily for 7 days.",
      "Azithromycin 1 g once is the alternative when doxycycline is not suitable, including pregnancy.",
      "Test of cure if symptoms persist, or if the throat was the site. Retest at about 3 months.",
      "Partner notification. No sex for 7 days after treatment starts, and until partners have been treated.",
    ] },
    { id: "ulcer", title: "Genital ulcer and herpes", points: [
      "Swab for HSV PCR when you can. Send syphilis serology.",
      "First episode: aciclovir 400 mg three times daily for 5 days, longer if new lesions are still appearing.",
      "Pain control. Do not put a steroid on an ulcer you have not diagnosed.",
    ] },
    { id: "vaginal", title: "Bacterial vaginosis and candidiasis", points: [
      "Bacterial vaginosis: metronidazole 400 mg twice daily for 7 days. No alcohol during the course and for 48 hours after.",
      "Candidiasis: a clotrimazole pessary. Oral fluconazole 150 mg once only if not pregnant.",
      "Do not use fluconazole in pregnancy. Use topical clotrimazole instead.",
    ] },
    { id: "dsc", title: "DSC Clinic, Kelantan Lane", points: [
      "Specialist STI clinic at Kelantan Lane. Walk-in. Partners can be seen as well.",
      "Refer for syphilis, pelvic inflammatory disease, recurrent herpes, or a syndrome that is not settling.",
      "This card stores no name, number, or visit reference.",
    ] },
  ];

  const STANDBY = [
    { id: "ors", name: "Oral rehydration salts", note: "First treatment for travellers' diarrhoea." },
    { id: "loperamide", name: "Loperamide", note: "Not if there is blood in the stool, a high fever, or a child." },
    { id: "azithromycin", name: "Azithromycin", note: "One standby course for severe travellers' diarrhoea, then see a doctor." },
    { id: "acetazolamide", name: "Acetazolamide", note: "Only for high altitude. Not a routine beach-trip medicine." },
  ];

  const TRAVEL_REGIONS = [
    { id: "sea", label: "Southeast Asia", vaccines: [
      { id: "hepa", name: "Hepatitis A" },
      { id: "typhoid", name: "Typhoid" },
      { id: "tdap", name: "Tdap" },
      { id: "flu", name: "Influenza" },
      { id: "je", name: "Japanese encephalitis", note: "Consider for a rural or prolonged stay." },
      { id: "rabies", name: "Rabies", note: "Consider for rural travel or animal contact." },
    ], malaria: "Not routine for Singapore, city Malaysia, or city Thailand. It may be needed for rural Papua, parts of Indonesia, Myanmar, and forest borders." },
    { id: "east", label: "East Asia / Japan / Korea", vaccines: [
      { id: "hepa", name: "Hepatitis A" },
      { id: "tdap", name: "Tdap" },
      { id: "flu", name: "Influenza" },
      { id: "je", name: "Japanese encephalitis", note: "Consider for a long rural stay." },
    ], malaria: "Not routine for Japan, Korea, or cities in China and Taiwan." },
    { id: "south", label: "South Asia / India", vaccines: [
      { id: "hepa", name: "Hepatitis A" },
      { id: "typhoid", name: "Typhoid" },
      { id: "tdap", name: "Tdap" },
      { id: "flu", name: "Influenza" },
      { id: "rabies", name: "Rabies", note: "Consider for rural travel or animal contact." },
      { id: "je", name: "Japanese encephalitis", note: "Consider for a rural stay in the transmission season." },
    ], malaria: "Present in much of India and the region. Prophylaxis is often atovaquone-proguanil or doxycycline. Check the exact area." },
    { id: "africa", label: "Africa / South America", vaccines: [
      { id: "hepa", name: "Hepatitis A" },
      { id: "typhoid", name: "Typhoid" },
      { id: "tdap", name: "Tdap" },
      { id: "flu", name: "Influenza" },
      { id: "yf", name: "Yellow fever", note: "A certificate is required for many countries. The vaccine is given only at an approved centre, at least 10 days before travel." },
      { id: "rabies", name: "Rabies", note: "Consider for rural travel." },
    ], malaria: "Most of sub-Saharan Africa needs prophylaxis. Parts of the Amazon do too. Check the country." },
    { id: "hajj", label: "Hajj / Umrah", vaccines: [
      { id: "menacwy", name: "Meningococcal ACWY", note: "Required. Give it at least 10 days before arrival. The certificate is usually valid for 5 years." },
      { id: "flu", name: "Influenza" },
      { id: "hepa", name: "Hepatitis A" },
      { id: "tdap", name: "Tdap" },
    ], malaria: "Not routine for Mecca or Medina. Check the current Saudi entry rules before travel." },
  ];

  function travelPlan(regionId) {
    const region = TRAVEL_REGIONS.filter(function (row) { return row.id === regionId; })[0];
    if (!region) return { ok: false, error: "Choose a region." };
    const names = region.vaccines.map(function (row) { return row.name; }).join(", ");
    const line = "Travel (" + region.label + "): " + names + ". Malaria: " + region.malaria + " Standby kit: oral rehydration salts, loperamide (not if blood or fever), azithromycin for severe diarrhoea, acetazolamide only for high altitude.";
    return { ok: true, id: region.id, label: region.label, vaccines: region.vaccines.map(function (row) { return { id: row.id, name: row.name, note: row.note || "" }; }), malaria: region.malaria, standby: STANDBY.map(function (row) { return { id: row.id, name: row.name, note: row.note }; }), line: line };
  }

  const SHORTCUTS = [
    { id: "search", keys: "/", what: "Focus search" },
    { id: "jump", keys: "Ctrl or Cmd + K", what: "Open Jump" },
    { id: "arrows", keys: "Up or Down", what: "Move through the list or the Jump results" },
    { id: "enter", keys: "Enter", what: "Open the highlighted template or tool" },
    { id: "copy", keys: "Ctrl or Cmd + Enter", what: "Copy the filled note" },
    { id: "esc", keys: "Esc", what: "Close Jump, then restore a dirty note, then close the panel" },
    { id: "help", keys: "?", what: "Open this shortcut list" },
  ];

  function isTypingTarget(node) {
    if (!node || typeof node !== "object") return false;
    const tag = String(node.tagName || "").toUpperCase();
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    return !!node.isContentEditable;
  }

  function shortcutKey(event) {
    if (!event || event.metaKey || event.ctrlKey || event.altKey) return false;
    if (event.key !== "?" && !(event.key === "/" && event.shiftKey)) return false;
    if (isTypingTarget(event.target)) return false;
    return true;
  }

  return {
    BP_LIMITS: BP_LIMITS,
    BP_LABELS: BP_LABELS,
    classifyBp: classifyBp,
    averageBp: averageBp,
    LIPID_TIERS: LIPID_TIERS,
    STATINS: STATINS,
    EZETIMIBE: EZETIMIBE,
    lipidGuide: lipidGuide,
    SADMANS: SADMANS,
    TITRATION: TITRATION,
    sickDay: sickDay,
    ACT_ITEMS: ACT_ITEMS,
    actScore: actScore,
    MMRC: MMRC,
    mmrcGrade: mmrcGrade,
    predictedPefr: predictedPefr,
    pefrZone: pefrZone,
    pefrAssessment: pefrAssessment,
    GINA: GINA,
    GOLD: GOLD,
    DEVICES: DEVICES,
    deviceLine: deviceLine,
    sgtStamp: sgtStamp,
    asthmaPlan: asthmaPlan,
    missedPill: missedPill,
    EC_OPTIONS: EC_OPTIONS,
    COCP_CI: COCP_CI,
    STI_COUNSEL: STI_COUNSEL,
    STI_TOPICS: STI_TOPICS,
    STANDBY: STANDBY,
    TRAVEL_REGIONS: TRAVEL_REGIONS,
    travelPlan: travelPlan,
    SHORTCUTS: SHORTCUTS,
    isTypingTarget: isTypingTarget,
    shortcutKey: shortcutKey,
    phiFree: phiFree,
  };
});
