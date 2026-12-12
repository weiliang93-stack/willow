// Turns a filled consult note's plan into plain-language patient
// counselling. Runs in the page only. The text is not stored.
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.PatientCopy = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  function headingKind(line) {
    const n = String(line || "")
      .trim()
      .toLowerCase()
      .replace(/[.;:]+$/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (/^(plan|plans|mx|management|treatment)$/.test(n)) return "plan";
    if (/^(advice|adv)$/.test(n)) return "advice";
    if (/^(o\/e|oe|on examination|exam|examination|imp|impression|dx|diagnosis|ix|investigation|investigations|hx|history|currently p\/w|p\/w)$/.test(n)) return "stop";
    return null;
  }

  function hasIdentifier(line) {
    const s = String(line || "");
    if (/\b[STFGM]\d{7}[A-Z]\b/.test(s)) return true;
    if (/\b(?:\+65[\s-]?)?[89]\d{7}\b/.test(s)) return true;
    if (/\b(?:name|nric|dob|date of birth|phone|hp|mobile)\s*:/i.test(s)) return true;
    return false;
  }

  function looksLikeMed(line) {
    return /\b(?:OD|OM|ON|BD|TDS|QDS|QID|PRN|nocte)\b/i.test(line)
      || /\d+(?:\.\d+)?\s*(?:mg|g|mcg|ml|%)\b/i.test(line)
      || /times a day/i.test(line)
      || /x\s*\d+\s*\/\s*(?:7|52)\b/i.test(line);
  }

  function simplePhrase(line) {
    const n = line.trim().toLowerCase().replace(/[.:]+$/g, "").trim();
    if (n === "symptomatic meds" || n === "symptomatic treatment" || n === "symptomatic medication" || n === "symptomatic medications") {
      return "Medicines for your symptoms, as discussed.";
    }
    if (n === "antifungal cream" || n === "antifungal") return "Antifungal cream, as discussed.";
    if (n === "continue current medicines" || n === "continue current medications" || n === "continue usual medicines") {
      return "Continue your current medicines as you have been taking them.";
    }
    return null;
  }

  function plainMed(line) {
    const raw = String(line || "").replace(/\s+/g, " ").trim();
    if (!raw || hasIdentifier(raw)) return null;
    const simple = simplePhrase(raw);
    if (simple) return simple;
    if (!looksLikeMed(raw) || isMc(raw) || isSafety(raw)) return null;

    let rest = raw;
    let duration = "";
    let supply = "";
    const week = /(?:^|\s)x\s*(\d+)\s*\/\s*52\b/i.exec(rest);
    const daySlash = /(?:^|\s)x\s*(\d+)\s*\/\s*7\b/i.exec(rest);
    const dayWord = /(?:^|\s)(?:x|for)\s*(\d+)\s*days?\b/i.exec(rest);
    const weekWord = /(?:^|\s)(?:x|for)\s*(\d+)\s*weeks?\b/i.exec(rest);
    if (week) {
      duration = "for " + week[1] + (week[1] === "1" ? " week" : " weeks");
      rest = rest.replace(week[0], " ");
    } else if (daySlash) {
      duration = "for " + daySlash[1] + (daySlash[1] === "1" ? " day" : " days");
      rest = rest.replace(daySlash[0], " ");
    } else if (weekWord) {
      duration = "for " + weekWord[1] + (weekWord[1] === "1" ? " week" : " weeks");
      rest = rest.replace(weekWord[0], " ");
    } else if (dayWord) {
      duration = "for " + dayWord[1] + (dayWord[1] === "1" ? " day" : " days");
      rest = rest.replace(dayWord[0], " ");
    } else {
      const qty = /(?:^|\s)x\s*(\d+)\b/i.exec(rest);
      if (qty) {
        supply = "supply of " + qty[1];
        rest = rest.replace(qty[0], " ");
      }
    }

    const freqs = [];
    const freqTable = [
      { re: /\b(?:QDS|QID)\b|four times a day|4 times a day|6[- ]hourly/i, text: "four times a day" },
      { re: /\bTDS\b|three times a day|3 times a day|8[- ]hourly/i, text: "three times a day" },
      { re: /\bBD\b|twice a day|twice daily|12[- ]hourly/i, text: "twice a day" },
      { re: /\bOM\b|every morning|in the morning/i, text: "in the morning" },
      { re: /\b(?:ON|nocte)\b|every night|at night/i, text: "at night" },
      { re: /\bOD\b|once a day|once daily/i, text: "once a day" },
    ];
    freqTable.forEach(function (item) {
      if (item.re.test(rest)) {
        freqs.push(item.text);
        rest = rest.replace(item.re, " ");
      }
    });
    let prn = false;
    if (/\bPRN\b|when needed|as needed/i.test(rest)) {
      prn = true;
      rest = rest.replace(/\bPRN\b|when needed|as needed/ig, " ");
    }

    let tablets = "";
    const tab = /(?:^|\s)(\d+)\s*(?:tabs?|tablets?|caps?|capsules?)?(?=\s|$)/i.exec(rest);
    const dose = /(\d+(?:\.\d+)?)\s*(mg|g|mcg|ml|%)\b/i.exec(rest);
    if (tab && (!dose || tab[1] !== dose[1])) {
      const word = /caps?/i.test(tab[0]) ? "capsule" : "tablet";
      tablets = tab[1] + " " + word + (tab[1] === "1" ? "" : "s");
      rest = rest.replace(tab[0], " ");
    }

    rest = rest.replace(/[-,/]+/g, " ").replace(/\s+/g, " ").trim();
    const name = rest || raw.split(/\s+/)[0];
    const bits = [name];
    const how = [];
    if (tablets) how.push(tablets);
    freqs.forEach(function (f) { how.push(f); });
    if (prn) how.push("when needed");
    if (duration) how.push(duration);
    if (supply) how.push(supply);
    if (!how.length) return name.charAt(0).toUpperCase() + name.slice(1);
    return bits[0] + " — " + how.join(", ");
  }

  function isMc(line) {
    return /\bMC\b/i.test(line) && !/\bmcg\b/i.test(line);
  }

  function plainMc(line) {
    const raw = String(line || "").replace(/\s+/g, " ").trim();
    let m = /(\d+)\s*days?\s+MC\s+from\s+(.+?)\s+to\s+(.+)/i.exec(raw);
    if (m) return "Medical certificate: " + m[1] + (m[1] === "1" ? " day" : " days") + ", from " + m[2].trim() + " to " + m[3].trim() + ".";
    m = /(\d+)\s*day\s+MC\s+on\s+(.+)/i.exec(raw);
    if (m) return "Medical certificate: 1 day, on " + m[2].trim() + ".";
    m = /(\d+)\s*days?\s+MC\b/i.exec(raw);
    if (m) return "Medical certificate: " + m[1] + (m[1] === "1" ? " day" : " days") + ".";
    m = /\bMC\s+for\s+(\d+)\s*days?\b/i.exec(raw);
    if (m) return "Medical certificate: " + m[1] + (m[1] === "1" ? " day" : " days") + ".";
    m = /\bMC\s+for\s+(\d+)\s*day\b/i.exec(raw);
    if (m) return "Medical certificate: 1 day.";
    if (/^MC$/i.test(raw)) return "A medical certificate was given, as discussed.";
    return null;
  }

  function isSafety(line) {
    const raw = String(line || "").trim();
    if (/^limits of teleconsult/i.test(raw)) return false;
    return /safety-?net|red flag|return advice|see a doctor|see doctor|come back|return if|worsen/i.test(raw);
  }

  function plainSafety(line) {
    const l = String(line || "").toLowerCase();
    const bits = [];
    if (/worsen|feeling unwell|feel unwell|more unwell/.test(l)) bits.push("you feel worse");
    if (/breathless|shortness of breath|short of breath/.test(l)) bits.push("you are short of breath");
    if (/fever/.test(l)) bits.push("a fever will not settle");
    if (/drows/.test(l)) bits.push("you feel very drowsy");
    if (/unable to drink|cannot drink|not drinking/.test(l)) bits.push("you cannot drink");
    if (/new symptom|new\/worsening/.test(l)) bits.push("new symptoms start");
    if (!bits.length) return "Please see a doctor sooner if you are worried or feel worse.";
    return "Please see a doctor sooner if " + joinOr(unique(bits)) + ".";
  }

  function unique(list) {
    const out = [];
    list.forEach(function (item) {
      if (out.indexOf(item) === -1) out.push(item);
    });
    return out;
  }

  function joinOr(list) {
    if (list.length === 1) return list[0];
    if (list.length === 2) return list[0] + " or " + list[1];
    return list.slice(0, -1).join(", ") + ", or " + list[list.length - 1];
  }

  function isRest(line) {
    return /\b(?:rest|fluids?|hydrat|drink|oral rehydration|light diet|ors)\b/i.test(line);
  }

  function plainRest(line) {
    const l = String(line || "").toLowerCase();
    if (/light diet/.test(l)) return "Keep to a light diet until your stomach settles.";
    if (/hydrat|fluids?|drink|oral rehydration|\bors\b/.test(l)) return "Drink enough fluids. Use oral rehydration if you are passing a lot of watery stool.";
    if (/rest/.test(l)) return "Rest.";
    return null;
  }

  const DEFAULT_FLAG = "Please see a doctor sooner if you feel worse, become short of breath, a fever will not settle, you feel very drowsy, or you cannot drink.";
  const DEFAULT_REST = "Rest, and drink enough fluids.";

  function patientCopy(note) {
    const lines = String(note || "").split("\n");
    let bucket = null;
    let sawPlan = false;
    const plan = [];
    const advice = [];
    lines.forEach(function (line) {
      const kind = headingKind(line);
      if (kind === "plan") {
        sawPlan = true;
        bucket = plan;
        return;
      }
      if (kind === "advice") {
        bucket = advice;
        return;
      }
      if (kind === "stop") {
        bucket = null;
        return;
      }
      if (bucket) bucket.push(line);
    });

    const meds = [];
    const mc = [];
    const flags = [];
    const rest = [];
    const seen = {};

    function take(line, allowMed) {
      const raw = String(line || "").trim();
      if (!raw || hasIdentifier(raw) || seen[raw.toLowerCase()]) return;
      if (isSafety(raw)) {
        seen[raw.toLowerCase()] = true;
        flags.push(plainSafety(raw));
        return;
      }
      if (isMc(raw)) {
        const text = plainMc(raw);
        if (text) {
          seen[raw.toLowerCase()] = true;
          mc.push(text);
        }
        return;
      }
      if (allowMed) {
        const med = plainMed(raw);
        if (med) {
          seen[raw.toLowerCase()] = true;
          meds.push(med);
          return;
        }
        const restLine = isRest(raw) ? plainRest(raw) : null;
        if (restLine) {
          seen[raw.toLowerCase()] = true;
          rest.push(restLine);
        }
      }
    }

    plan.forEach(function (line) { take(line, true); });
    advice.forEach(function (line) { take(line, true); });
    if (!sawPlan) {
      lines.forEach(function (line) {
        if (headingKind(line)) return;
        if (looksLikeMed(line) || simplePhrase(line)) take(line, true);
      });
    }
    lines.forEach(function (line) {
      if (isSafety(line) || isMc(line)) take(line, false);
    });

    const out = [];
    if (meds.length) {
      out.push("Medications");
      meds.forEach(function (med) { out.push("• " + med); });
      out.push("");
    }
    out.push("Rest and fluids");
    if (rest.length) rest.forEach(function (line) { out.push("• " + line); });
    else out.push("• " + DEFAULT_REST);
    out.push("");
    if (mc.length) {
      out.push("Medical certificate");
      mc.forEach(function (line) { out.push("• " + line); });
      out.push("");
    }
    out.push("When to see a doctor again");
    if (flags.length) flags.forEach(function (line) { out.push("• " + line); });
    else out.push("• " + DEFAULT_FLAG);
    return out.join("\n").replace(/\n+$/, "");
  }

  return {
    patientCopy: patientCopy,
    plainMed: plainMed,
    plainMc: plainMc,
    plainSafety: plainSafety,
    DEFAULT_FLAG: DEFAULT_FLAG,
    DEFAULT_REST: DEFAULT_REST,
  };
});
