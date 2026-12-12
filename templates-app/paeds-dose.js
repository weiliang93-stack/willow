// On-device paediatric dosing for a Singapore GP consult.
// Weight and age stay in the page. Nothing here is stored, sent, or
// tied to a name, NRIC, or date of birth. Volumes round to the nearest
// 0.5 mL, then step down if that volume would pass the adult max.
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.PaedsDose = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  function tidy(n) {
    const r = Math.round(Number(n) * 10) / 10;
    if (!Number.isFinite(r)) return 0;
    if (Math.abs(r - Math.round(r)) < 1e-6) return Math.round(r);
    return r;
  }

  function formatQty(n) {
    const v = tidy(n);
    return Number.isInteger(v) ? String(v) : v.toFixed(1);
  }

  function parseWeight(value) {
    if (value === "" || value == null) return { error: "Enter a weight in kg." };
    const n = typeof value === "number" ? value : Number(String(value).trim());
    if (!Number.isFinite(n)) return { error: "Enter a weight in kg." };
    if (n < 1 || n > 120) return { error: "Weight should be between 1 and 120 kg." };
    return { kg: n };
  }

  function parseAge(value) {
    if (value === "" || value == null) return { years: null };
    const n = typeof value === "number" ? value : Number(String(value).trim());
    if (!Number.isFinite(n)) return { error: "Age should be between 0 and 18 years." };
    if (n < 0 || n > 18) return { error: "Age should be between 0 and 18 years." };
    return { years: n };
  }

  // Nearest 0.5 mL, then step down by 0.5 mL while the given mg exceeds the cap.
  function practicalVolume(targetMg, mgPer5, capMg) {
    const perMl = mgPer5 / 5;
    const capped = Math.min(targetMg, capMg);
    let ml = Math.round((capped / perMl) * 2) / 2;
    let guard = 0;
    while (ml > 0 && tidy(ml * perMl) > capMg && guard < 40) {
      ml = tidy(ml - 0.5);
      guard += 1;
    }
    if (ml < 0) ml = 0;
    return {
      ml: tidy(ml),
      givenMg: tidy(ml * perMl),
      targetMg: tidy(capped),
    };
  }

  function prep(spec) {
    const vol = practicalVolume(spec.targetMg, spec.mgPer5, spec.capMg);
    const maxDay = tidy(vol.givenMg * spec.dosesPerDay);
    const strength = spec.mgPer5 + " mg/5 mL";
    let line = spec.name + " " + formatQty(vol.givenMg) + " mg (" + formatQty(vol.ml) + " mL of " + strength + ") " + spec.freq + ".";
    if (spec.extra) line += " " + spec.extra;
    line += " Max " + formatQty(maxDay) + " mg/day.";
    return {
      id: spec.id,
      strength: strength,
      mg: vol.givenMg,
      ml: vol.ml,
      targetMg: vol.targetMg,
      frequency: spec.freq,
      dosesPerDay: spec.dosesPerDay,
      maxDayMg: maxDay,
      line: line,
    };
  }

  function paracetamol(kg) {
    const target = 15 * kg;
    return {
      id: "paracetamol",
      name: "Paracetamol",
      detail: "15 mg/kg/dose, q6h PRN. Max 1000 mg/dose, 4 doses/day.",
      caution: "",
      blocked: false,
      preparations: [
        prep({ id: "120", name: "Paracetamol", targetMg: target, mgPer5: 120, capMg: 1000, freq: "q6h PRN", dosesPerDay: 4 }),
        prep({ id: "250", name: "Paracetamol", targetMg: target, mgPer5: 250, capMg: 1000, freq: "q6h PRN", dosesPerDay: 4 }),
      ],
    };
  }

  function ibuprofen(kg, years) {
    const caution = "Avoid under 6 months, dehydration, or suspected dengue.";
    if (years != null && years < 0.5) {
      return {
        id: "ibuprofen",
        name: "Ibuprofen",
        detail: "10 mg/kg/dose, q8h PRN. Max 400 mg/dose.",
        caution: caution,
        blocked: true,
        blockReason: "Not for under 6 months in this list.",
        preparations: [],
      };
    }
    const target = 10 * kg;
    return {
      id: "ibuprofen",
      name: "Ibuprofen",
      detail: "10 mg/kg/dose, q8h PRN. Max 400 mg/dose.",
      caution: caution,
      blocked: false,
      preparations: [
        prep({ id: "100", name: "Ibuprofen", targetMg: target, mgPer5: 100, capMg: 400, freq: "q8h PRN", dosesPerDay: 3 }),
      ],
    };
  }

  function cetirizine(years) {
    const detail = "2–5 years: 2.5 mg OD. 6 years and over: 5–10 mg OD. Syrup 5 mg/5 mL.";
    if (years == null) {
      return {
        id: "cetirizine",
        name: "Cetirizine",
        detail: detail,
        caution: "",
        blocked: true,
        blockReason: "Enter age in years.",
        preparations: [],
      };
    }
    if (years < 2) {
      return {
        id: "cetirizine",
        name: "Cetirizine",
        detail: detail,
        caution: "",
        blocked: true,
        blockReason: "Not in this list under 2 years.",
        preparations: [],
      };
    }
    const doses = years < 6 ? [2.5] : [5, 10];
    return {
      id: "cetirizine",
      name: "Cetirizine",
      detail: detail,
      caution: "",
      blocked: false,
      preparations: doses.map((mg) => prep({
        id: String(mg),
        name: "Cetirizine",
        targetMg: mg,
        mgPer5: 5,
        capMg: 10,
        freq: "OD",
        dosesPerDay: 1,
      })),
    };
  }

  function amoxicillin(kg, high) {
    const perKg = high ? 90 : 45;
    const cap = high ? 1000 : 500;
    const daily = perKg * kg;
    const target = daily / 3;
    const extra = high ? "High-dose 90 mg/kg/day (AOM range 80–90)." : "";
    const detail = high
      ? "High-dose 90 mg/kg/day (AOM 80–90), divided TDS. Adult cap 1 g TDS."
      : "45 mg/kg/day, divided TDS. Adult cap 500 mg TDS.";
    return {
      id: "amoxicillin",
      name: "Amoxicillin",
      detail: detail,
      caution: "",
      blocked: false,
      preparations: [
        prep({ id: "125", name: "Amoxicillin", targetMg: target, mgPer5: 125, capMg: cap, freq: "TDS", dosesPerDay: 3, extra: extra }),
        prep({ id: "250", name: "Amoxicillin", targetMg: target, mgPer5: 250, capMg: cap, freq: "TDS", dosesPerDay: 3, extra: extra }),
      ],
    };
  }

  function augmentin(kg) {
    // 228 mg/5 mL is 200 mg amoxicillin / 5 mL. 457 mg/5 mL is 400 mg / 5 mL.
    // 25 mg/kg/day and 45 mg/kg/day are the two ends of the stated range.
    const low = (25 * kg) / 2;
    const high = (45 * kg) / 2;
    return {
      id: "augmentin",
      name: "Augmentin",
      detail: "Amoxicillin component, BD. 228 mg/5 mL at 25 mg/kg/day; 457 mg/5 mL at 45 mg/kg/day. Adult cap 875 mg/dose.",
      caution: "",
      blocked: false,
      preparations: [
        prep({
          id: "228",
          name: "Co-amoxiclav",
          targetMg: low,
          mgPer5: 200,
          capMg: 875,
          freq: "BD",
          dosesPerDay: 2,
          extra: "228 mg/5 mL, 25 mg/kg/day.",
        }),
        prep({
          id: "457",
          name: "Co-amoxiclav",
          targetMg: high,
          mgPer5: 400,
          capMg: 875,
          freq: "BD",
          dosesPerDay: 2,
          extra: "457 mg/5 mL, 45 mg/kg/day.",
        }),
      ],
    };
  }

  function prednisolone(kg) {
    const target = 1 * kg;
    return {
      id: "prednisolone",
      name: "Prednisolone",
      detail: "1 mg/kg OD for acute wheeze or asthma. Max 40 mg/day.",
      caution: "",
      blocked: false,
      preparations: [
        prep({ id: "5", name: "Prednisolone", targetMg: target, mgPer5: 5, capMg: 40, freq: "OD", dosesPerDay: 1 }),
        prep({ id: "15", name: "Prednisolone", targetMg: target, mgPer5: 15, capMg: 40, freq: "OD", dosesPerDay: 1 }),
      ],
    };
  }

  function calculate(input) {
    const weight = parseWeight(input && input.weightKg);
    if (weight.error) return { ok: false, error: weight.error };
    const age = parseAge(input && input.ageYears);
    if (age.error) return { ok: false, error: age.error };
    return {
      ok: true,
      weightKg: weight.kg,
      ageYears: age.years,
      amoxHigh: !!(input && input.amoxHigh),
      drugs: [
        paracetamol(weight.kg),
        ibuprofen(weight.kg, age.years),
        cetirizine(age.years),
        amoxicillin(weight.kg, !!(input && input.amoxHigh)),
        augmentin(weight.kg),
        prednisolone(weight.kg),
      ],
    };
  }

  return {
    calculate: calculate,
    parseWeight: parseWeight,
    parseAge: parseAge,
    practicalVolume: practicalVolume,
    formatQty: formatQty,
  };
});
