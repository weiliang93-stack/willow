// On-device chronic review block for DM / HTN / HLD.
// Values stay in memory for the open panel only. Nothing here is stored.
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ChronicReview = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  const HBA1C_TARGET = 7;
  const LDL_TARGET = 2.6;
  const BP_SYS = 140;
  const BP_DIA = 90;

  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const MONTH_INDEX = {};
  MONTHS.forEach(function (name, i) { MONTH_INDEX[name.toLowerCase()] = i + 1; });

  function sgtParts(date) {
    const d = date instanceof Date && !isNaN(date.getTime()) ? date : new Date();
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Singapore",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(d);
    const get = function (type) {
      const part = parts.find(function (p) { return p.type === type; });
      return part ? Number(part.value) : 0;
    };
    return { y: get("year"), m: get("month"), d: get("day") };
  }

  function daysInMonth(y, m) {
    return new Date(Date.UTC(y, m, 0)).getUTCDate();
  }

  function addMonths(today, delta) {
    let idx = today.y * 12 + (today.m - 1) + delta;
    let y = Math.floor(idx / 12);
    let m = idx % 12;
    if (m < 0) {
      m += 12;
      y -= 1;
    }
    m += 1;
    const dim = daysInMonth(y, m);
    return { y: y, m: m, d: Math.min(today.d, dim) };
  }

  function cmpDate(a, b) {
    if (a.y !== b.y) return a.y - b.y;
    if (a.m !== b.m) return a.m - b.m;
    return a.d - b.d;
  }

  function parseScreenDate(input) {
    const s = String(input == null ? "" : input).trim();
    if (!s) return { blank: true };
    let m = /^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/.exec(s);
    if (m) return finish(+m[1], +m[2], m[3] ? +m[3] : null, s);
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
    if (m) return finish(+m[3], +m[2], +m[1], s);
    m = /^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})$/.exec(s);
    if (m) {
      const month = MONTH_INDEX[m[2].slice(0, 3).toLowerCase()];
      if (month) return finish(+m[3], month, +m[1], s);
    }
    m = /^([A-Za-z]{3,9})\s+(\d{4})$/.exec(s);
    if (m) {
      const month = MONTH_INDEX[m[1].slice(0, 3).toLowerCase()];
      if (month) return finish(+m[2], month, null, s);
    }
    return { invalid: true, raw: s };
  }

  function finish(y, m, d, raw) {
    if (y < 1900 || y > 2200 || m < 1 || m > 12) return { invalid: true, raw: raw };
    if (d != null) {
      if (d < 1 || d > daysInMonth(y, m)) return { invalid: true, raw: raw };
      return { y: y, m: m, d: d, monthOnly: false, raw: raw };
    }
    return { y: y, m: m, d: null, monthOnly: true, raw: raw };
  }

  function screenStatus(input, today) {
    const parsed = parseScreenDate(input);
    if (parsed.blank) return { state: "blank" };
    if (parsed.invalid) return { state: "unreadable" };
    const point = {
      y: parsed.y,
      m: parsed.m,
      d: parsed.monthOnly ? daysInMonth(parsed.y, parsed.m) : parsed.d,
    };
    const cutoff = addMonths(today, -12);
    const overdue = cmpDate(point, cutoff) < 0;
    const label = parsed.monthOnly
      ? MONTHS[parsed.m - 1] + " " + parsed.y
      : parsed.d + " " + MONTHS[parsed.m - 1] + " " + parsed.y;
    return { state: overdue ? "overdue" : "within", label: label };
  }

  function num(value, min, max) {
    if (value == null || String(value).trim() === "") return null;
    const n = Number(String(value).trim().replace(",", "."));
    if (!Number.isFinite(n) || n < min || n > max) return null;
    return n;
  }

  function roundTrim(n) {
    const s = String(Math.round(n * 100) / 100);
    return s;
  }

  function targetWord(atTarget) {
    return atTarget ? "at general target" : "above general target";
  }

  function format(input, now) {
    const src = input || {};
    const today = sgtParts(now instanceof Date ? now : new Date());
    const lines = [];
    const flags = { hba1c: null, ldl: null, bp: null, eye: "blank", foot: "blank" };

    const hba1c = num(src.hba1c, 3, 20);
    if (hba1c != null) {
      const at = hba1c < HBA1C_TARGET;
      flags.hba1c = at ? "target" : "above";
      lines.push("HbA1c " + roundTrim(hba1c) + "% — " + targetWord(at) + " (<7%)");
    }

    const ldl = num(src.ldl, 0.1, 15);
    if (ldl != null) {
      const at = ldl < LDL_TARGET;
      flags.ldl = at ? "target" : "above";
      lines.push("LDL " + roundTrim(ldl) + " mmol/L — " + targetWord(at) + " (<2.6)");
    }

    const sys = num(src.systolic, 60, 260);
    const dia = num(src.diastolic, 30, 160);
    if (sys != null && dia != null) {
      const at = sys < BP_SYS && dia < BP_DIA;
      flags.bp = at ? "target" : "above";
      lines.push("BP " + roundTrim(sys) + "/" + roundTrim(dia) + " — " + targetWord(at) + " (<140/90)");
    } else if (sys != null || dia != null) {
      flags.bp = "incomplete";
      lines.push("BP " + (sys == null ? "—" : roundTrim(sys)) + "/" + (dia == null ? "—" : roundTrim(dia)) + " — enter both numbers");
    }

    const egfr = num(src.egfr, 0, 200);
    if (egfr != null) lines.push("eGFR " + roundTrim(egfr) + " mL/min/1.73m²");
    const uacr = num(src.uacr, 0, 5000);
    if (uacr != null) lines.push("uACR " + roundTrim(uacr) + " mg/mmol");

    const eye = screenStatus(src.eye, today);
    const foot = screenStatus(src.foot, today);
    flags.eye = eye.state;
    flags.foot = foot.state;

    const screenUseful = eye.state === "overdue" || eye.state === "within" || foot.state === "overdue" || foot.state === "within";
    const anyValue = lines.length > 0 || src.carePlan || src.lifestyle || src.adherence || src.homeReadings || screenUseful;
    if (!anyValue) {
      return { empty: true, text: "", flags: flags, today: today };
    }

    lines.push(screenLine("Eye screening", eye));
    lines.push(screenLine("Foot screening", foot));
    if (src.carePlan) lines.push("Healthier SG care plan reviewed");
    if (src.lifestyle) lines.push("Lifestyle, diet and exercise counselling done");
    if (src.adherence) lines.push("Medication adherence good");
    if (src.homeReadings) lines.push("SMBG / home BP reviewed");

    return {
      empty: false,
      text: ["Chronic review (DM / HTN / HLD)"].concat(lines).join("\n"),
      flags: flags,
      today: today,
    };
  }

  function screenLine(label, status) {
    if (status.state === "blank") return label + ": not entered";
    if (status.state === "unreadable") return label + ": date not read";
    if (status.state === "overdue") return label + " " + status.label + " — overdue (>12 months)";
    return label + " " + status.label + " — within 12 months";
  }

  function headingKind(line) {
    const n = String(line || "")
      .trim()
      .toLowerCase()
      .replace(/[.;:]+$/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (/^(plan|plans|mx|management|treatment)$/.test(n)) return "plan";
    if (n) return "other";
    return null;
  }

  function isSectionHeading(line) {
    const n = String(line || "")
      .trim()
      .toLowerCase()
      .replace(/[.;:]+$/g, "")
      .replace(/\s+/g, " ")
      .trim();
    return /^(plan|plans|mx|management|treatment|advice|adv|o\/e|oe|on examination|exam|examination|imp|impression|dx|diagnosis|ix|investigation|investigations|hx|history|currently p\/w|p\/w)$/.test(n);
  }

  function insertBlock(note, block) {
    const text = String(block || "").trim();
    const current = String(note || "").replace(/\n+$/, "");
    if (!text) return current;
    if (current.indexOf(text) !== -1) return current;
    const lines = current ? current.split("\n") : [];
    let planAt = -1;
    let insertAt = lines.length;
    for (let i = 0; i < lines.length; i++) {
      if (!isSectionHeading(lines[i])) continue;
      if (headingKind(lines[i]) === "plan") {
        planAt = i;
        insertAt = lines.length;
      } else if (planAt >= 0) {
        insertAt = i;
        break;
      }
    }
    const chunk = text.split("\n");
    lines.splice(insertAt, 0, ...chunk);
    return lines.join("\n").replace(/\n+$/, "");
  }

  return {
    HBA1C_TARGET: HBA1C_TARGET,
    LDL_TARGET: LDL_TARGET,
    BP_SYS: BP_SYS,
    BP_DIA: BP_DIA,
    sgtParts: sgtParts,
    parseScreenDate: parseScreenDate,
    screenStatus: screenStatus,
    format: format,
    insertBlock: insertBlock,
  };
});
