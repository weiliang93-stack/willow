// Fill-note and list UI for Phase 4. Drawers stay inside this document
// (the templates iframe), so they cannot cover clinic's tab bar or the
// parent Float tracker. Age, LMP, and letter text stay in memory.
// Bundles and the settings file are template ids, snippets, and labels.
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Phase4Ui = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  function el(tag, attrs, text) {
    const node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        if (key === "class") node.className = attrs[key];
        else node.setAttribute(key, attrs[key]);
      });
    }
    if (text != null) node.textContent = text;
    return node;
  }

  function hide(node, on) {
    if (!node) return;
    node.hidden = !!on;
    node.classList.toggle("hidden", !!on);
    if (on) node.setAttribute("hidden", "");
    else node.removeAttribute("hidden");
  }

  function tools() { return window.Phase4Tools; }

  function ensureShell() {
    const anchor = document.getElementById("fillPhase3Row") || document.getElementById("fillCalcRow") || document.getElementById("fillSnippetRow");
    if (anchor && !document.getElementById("fillPhase4Row")) {
      const row = el("div", { id: "fillPhase4Row", class: "fill-quick-row" });
      row.appendChild(el("button", { type: "button", id: "vaxBtn", class: "fill-quick-chip" }, "Vaccines"));
      row.appendChild(el("button", { type: "button", id: "certBtn", class: "fill-quick-chip" }, "Certs"));
      row.appendChild(el("button", { type: "button", id: "eddBtn", class: "fill-quick-chip" }, "EDD"));
      row.appendChild(el("button", { type: "button", id: "convertBtn", class: "fill-quick-chip" }, "Convert"));
      row.appendChild(el("button", { type: "button", id: "saveBundleBtn", class: "fill-quick-chip" }, "Save bundle"));
      anchor.insertAdjacentElement("afterend", row);
    }
    const audit = document.getElementById("auditBtn");
    const meta = document.getElementById("listMeta");
    const listAnchor = audit || meta;
    if (listAnchor && !document.getElementById("bundleStrip")) {
      const strip = el("div", { id: "bundleStrip", class: "bundle-strip" });
      strip.appendChild(el("div", { class: "list-meta" }, "Bundles"));
      strip.appendChild(el("p", { id: "bundleHint", class: "tool-note" }, ""));
      strip.appendChild(el("div", { id: "bundleChips", class: "bundle-chips" }));
      strip.appendChild(el("p", { id: "bundleStripMsg", class: "tool-note" }, ""));
      strip.appendChild(el("div", { id: "bundleManage", class: "bundle-manage", hidden: "" }));
      listAnchor.insertAdjacentElement("afterend", strip);
      hide(document.getElementById("bundleManage"), true);
    }
  }

  function mount(ctx) {
    ensureShell();
    const api = tools();
    let manageOpen = false;
    const vax = blankVax();
    const cert = blankCert();
    const edd = blankEdd();
    const conv = blankConv();

    function blankVax() {
      return { years: "", months: "", sex: "", pregnant: false, dm: false, heart: false, lung: false, renal: false, overrides: {} };
    }
    function blankCert() {
      return { kind: "duty", days: 3, restrictions: [], pe: true, cca: true, swim: true, flags: [], place: "both", weeks: "", gaDays: "", multiple: false, ear: false, dvt: true };
    }
    function blankEdd() {
      return { mode: "lmp", lmp: "", scanDate: "", scanWeeks: "", scanDays: "" };
    }
    function blankConv() {
      return { tab: "steroid", from: "prednisolone", mg: "20", ca: "", alb: "", hbaKind: "pct", hba: "", lab: "glucose", labFrom: "mmol", labValue: "" };
    }

    function clearClinical() {
      const nextV = blankVax();
      const nextC = blankCert();
      const nextE = blankEdd();
      const nextX = blankConv();
      Object.keys(vax).forEach(function (key) { delete vax[key]; });
      Object.assign(vax, nextV);
      Object.keys(cert).forEach(function (key) { delete cert[key]; });
      Object.assign(cert, nextC);
      Object.keys(edd).forEach(function (key) { delete edd[key]; });
      Object.assign(edd, nextE);
      Object.keys(conv).forEach(function (key) { delete conv[key]; });
      Object.assign(conv, nextX);
    }

    function writeClipboard(text) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return fallbackCopy(text); });
      }
      return Promise.resolve(fallbackCopy(text));
    }

    function fallbackCopy(text) {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.left = "-9999px";
      document.body.appendChild(area);
      area.select();
      let ok = false;
      try { ok = document.execCommand("copy"); } catch (err) { ok = false; }
      document.body.removeChild(area);
      return ok;
    }

    function insertBlock(text) {
      if (!api || !text) return false;
      const next = api.insertIntoPlan(ctx.getNote(), text);
      if (next === ctx.getNote()) return false;
      const phase2 = window.__phase2;
      if (phase2 && phase2.commitNote) return phase2.commitNote(next);
      ctx.setNote(next);
      return true;
    }

    function openDrawer(paint) {
      const drawer = document.getElementById("toolDrawer");
      const body = document.getElementById("toolDrawerBody");
      const title = document.getElementById("toolDrawerTitle");
      if (!drawer || !body || !title) return;
      hide(drawer, false);
      body.replaceChildren();
      paint(body, title);
      const close = document.getElementById("toolDrawerClose");
      if (close) close.onclick = function () { hide(drawer, true); };
      const undo = document.getElementById("drawerUndo");
      if (undo) undo.onclick = function () {
        const phase2 = window.__phase2;
        if (phase2 && phase2.undoInsert) phase2.undoInsert();
      };
    }

    function note(text) {
      return el("p", { class: "tool-note" }, text);
    }

    function chip(label, pressed, onClick) {
      const button = el("button", { type: "button", class: "fill-quick-chip" }, label);
      button.setAttribute("aria-pressed", pressed ? "true" : "false");
      button.addEventListener("click", onClick);
      return button;
    }

    function paintVaxResult() {
      const host = document.getElementById("vaxResult");
      if (!host || !api) return;
      const advice = api.vaccineAdvice(vax);
      host.replaceChildren();
      if (!advice.ok) {
        host.appendChild(note(advice.error));
        return;
      }
      host.appendChild(note(advice.ageLabel + (advice.sex ? " · " + advice.sex : "") + ". Tick what to add. Nothing is saved."));
      let group = "";
      advice.items.forEach(function (row) {
        if (row.group !== group) {
          group = row.group;
          host.appendChild(el("div", { class: "phase4-group" }, api.GROUP_LABELS[group] || group));
        }
        const label = el("label", { class: "tool-check" });
        const input = el("input", { type: "checkbox" });
        input.checked = !!row.selected;
        input.addEventListener("change", function () {
          vax.overrides[row.id] = input.checked;
          const preview = document.getElementById("vaxPreview");
          const again = api.vaccineAdvice(vax);
          if (preview) preview.textContent = again.text || "Nothing selected.";
        });
        const text = el("span", { class: "tool-check-text" });
        text.appendChild(el("span", null, row.title));
        text.appendChild(el("span", { class: "vax-detail" }, row.detail));
        label.appendChild(input);
        label.appendChild(text);
        host.appendChild(label);
      });
      host.appendChild(el("p", { id: "vaxPreview", class: "tool-preview" }, advice.text || "Nothing selected."));
      const actions = el("div", { class: "fill-quick-row" });
      const insert = el("button", { type: "button", id: "vaxInsert", class: "tool-insert", "data-phase4": "insert" }, "Insert counselling");
      const msg = el("p", { id: "vaxMsg", class: "tool-note" }, "");
      insert.addEventListener("click", function () {
        const again = api.vaccineAdvice(vax);
        if (!again.ok || !again.text) {
          msg.textContent = again.error || "Tick at least one line.";
          return;
        }
        msg.textContent = insertBlock(again.text) ? "Added to the plan. Undo is at the top." : "Already in the note.";
      });
      actions.appendChild(insert);
      host.appendChild(actions);
      host.appendChild(msg);
    }

    function paintVaccines(body, title) {
      title.textContent = "Vaccines";
      body.appendChild(note("NAIS, NCIS, and Screen for Life. On this device only. Nothing is saved."));
      const grid = el("div", { class: "chronic-grid" });
      const years = field("vaxYears", "Age (years)", vax.years, "numeric");
      const months = field("vaxMonths", "or months", vax.months, "numeric");
      years.input.addEventListener("input", function () { vax.years = years.input.value; vax.overrides = {}; paintVaxResult(); });
      months.input.addEventListener("input", function () { vax.months = months.input.value; vax.overrides = {}; paintVaxResult(); });
      grid.appendChild(years.wrap);
      grid.appendChild(months.wrap);
      body.appendChild(grid);
      const sexRow = el("div", { class: "fill-quick-row" });
      sexRow.appendChild(el("span", { class: "fill-quick-label" }, "Sex"));
      ["F", "M"].forEach(function (sex) {
        const button = chip(sex, vax.sex === sex, function () {
          vax.sex = vax.sex === sex ? "" : sex;
          vax.overrides = {};
          sexRow.querySelectorAll("button").forEach(function (node) {
            node.setAttribute("aria-pressed", node.textContent === vax.sex ? "true" : "false");
          });
          paintVaxResult();
        });
        button.dataset.vaxSex = sex;
        sexRow.appendChild(button);
      });
      body.appendChild(sexRow);
      const flags = el("div", { class: "fill-quick-row" });
      [["pregnant", "Pregnant"], ["dm", "DM"], ["heart", "Heart"], ["lung", "Lung"], ["renal", "Renal"]].forEach(function (pair) {
        const button = chip(pair[1], !!vax[pair[0]], function () {
          vax[pair[0]] = !vax[pair[0]];
          vax.overrides = {};
          button.setAttribute("aria-pressed", vax[pair[0]] ? "true" : "false");
          paintVaxResult();
        });
        button.dataset.vaxFlag = pair[0];
        flags.appendChild(button);
      });
      body.appendChild(flags);
      body.appendChild(el("div", { id: "vaxResult" }));
      paintVaxResult();
    }

    function field(id, label, value, mode) {
      const wrap = el("label", { class: "chronic-field" });
      wrap.appendChild(el("span", { class: "tool-note" }, label));
      const input = el("input", {
        id: id,
        class: "tool-input",
        type: "text",
        inputmode: mode || "text",
        spellcheck: "false",
        autocomplete: "off",
        "aria-label": label,
      });
      input.value = value || "";
      wrap.appendChild(input);
      return { wrap: wrap, input: input };
    }

    function certPayload() {
      const payload = Object.assign({}, cert);
      if (cert.kind === "fly") payload.days = cert.gaDays;
      return payload;
    }

    function paintCertPreview() {
      const preview = document.getElementById("certPreview");
      if (!preview || !api) return;
      const result = api.certificate(certPayload());
      preview.textContent = result.ok ? result.text : result.error;
    }

    function paintCerts(body, title) {
      title.textContent = "Certificates";
      body.appendChild(note("Singapore dates (UTC+8). On this device only. Nothing is saved."));
      const kinds = el("div", { class: "fill-quick-row", role: "tablist" });
      [["duty", "Light duty"], ["excuse", "Excuse"], ["fit", "Fit return"], ["fly", "Fit to fly"]].forEach(function (pair) {
        const button = chip(pair[1], cert.kind === pair[0], function () {
          cert.kind = pair[0];
          openDrawer(paintCerts);
        });
        button.dataset.certKind = pair[0];
        kinds.appendChild(button);
      });
      body.appendChild(kinds);
      if (cert.kind === "duty" || cert.kind === "excuse") {
        const days = el("div", { class: "fill-quick-row" });
        api.CERT_DAYS.forEach(function (row) {
          const button = chip(row.label, cert.days === row.days, function () {
            cert.days = row.days;
            days.querySelectorAll("button").forEach(function (node) {
              node.setAttribute("aria-pressed", node.dataset.certDays === String(cert.days) ? "true" : "false");
            });
            paintCertPreview();
          });
          button.dataset.certDays = String(row.days);
          days.appendChild(button);
        });
        body.appendChild(days);
      }
      if (cert.kind === "duty") {
        const limits = el("div", { class: "fill-quick-row" });
        api.LIGHT_RESTRICTIONS.forEach(function (row) {
          const on = cert.restrictions.indexOf(row.id) !== -1;
          const button = chip(row.label, on, function () {
            const at = cert.restrictions.indexOf(row.id);
            if (at === -1) cert.restrictions.push(row.id);
            else cert.restrictions.splice(at, 1);
            button.setAttribute("aria-pressed", cert.restrictions.indexOf(row.id) !== -1 ? "true" : "false");
            paintCertPreview();
          });
          button.dataset.certRestrict = row.id;
          limits.appendChild(button);
        });
        body.appendChild(limits);
      }
      if (cert.kind === "excuse") {
        const acts = el("div", { class: "fill-quick-row" });
        [["pe", "PE"], ["cca", "CCA"], ["swim", "Swimming"]].forEach(function (pair) {
          const button = chip(pair[1], cert[pair[0]] !== false, function () {
            cert[pair[0]] = cert[pair[0]] === false;
            button.setAttribute("aria-pressed", cert[pair[0]] !== false ? "true" : "false");
            paintCertPreview();
          });
          acts.appendChild(button);
        });
        body.appendChild(acts);
      }
      if (cert.kind === "fit") {
        const places = el("div", { class: "fill-quick-row" });
        [["both", "Childcare or school"], ["childcare", "Childcare"], ["school", "School"]].forEach(function (pair) {
          const button = chip(pair[1], cert.place === pair[0], function () {
            cert.place = pair[0];
            places.querySelectorAll("button").forEach(function (node) {
              node.setAttribute("aria-pressed", node.dataset.place === cert.place ? "true" : "false");
            });
            paintCertPreview();
          });
          button.dataset.place = pair[0];
          places.appendChild(button);
        });
        body.appendChild(places);
        api.FIT_FLAGS.forEach(function (row) {
          const label = el("label", { class: "tool-check" });
          const input = el("input", { type: "checkbox" });
          input.checked = cert.flags.indexOf(row.id) !== -1;
          input.addEventListener("change", function () {
            const at = cert.flags.indexOf(row.id);
            if (input.checked && at === -1) cert.flags.push(row.id);
            if (!input.checked && at !== -1) cert.flags.splice(at, 1);
            paintCertPreview();
          });
          label.appendChild(input);
          label.appendChild(el("span", { class: "tool-check-text" }, row.label));
          body.appendChild(label);
        });
      }
      if (cert.kind === "fly") {
        const grid = el("div", { class: "chronic-grid" });
        const weeks = field("flyWeeks", "Gestation weeks", cert.weeks, "numeric");
        const days = field("flyDays", "Days", cert.gaDays, "numeric");
        weeks.input.addEventListener("input", function () { cert.weeks = weeks.input.value; paintCertPreview(); });
        days.input.addEventListener("input", function () { cert.gaDays = days.input.value; paintCertPreview(); });
        grid.appendChild(weeks.wrap);
        grid.appendChild(days.wrap);
        body.appendChild(grid);
        [["multiple", "Multiple pregnancy"], ["ear", "Ear / sinus clear"], ["dvt", "DVT advice"]].forEach(function (pair) {
          const label = el("label", { class: "tool-check" });
          const input = el("input", { type: "checkbox", id: "fly-" + pair[0] });
          input.checked = !!cert[pair[0]];
          input.addEventListener("change", function () { cert[pair[0]] = input.checked; paintCertPreview(); });
          label.appendChild(input);
          label.appendChild(el("span", { class: "tool-check-text" }, pair[1]));
          body.appendChild(label);
        });
      }
      body.appendChild(el("p", { id: "certPreview", class: "tool-preview" }, ""));
      const actions = el("div", { class: "fill-quick-row" });
      const insert = el("button", { type: "button", id: "certInsert", class: "tool-insert", "data-phase4": "insert" }, "Insert into note");
      const copy = el("button", { type: "button", id: "certCopy", class: "fill-quick-chip" }, "Copy certificate");
      const msg = el("p", { id: "certMsg", class: "tool-note" }, "");
      insert.addEventListener("click", function () {
        const result = api.certificate(certPayload());
        if (!result.ok) { msg.textContent = result.error; return; }
        msg.textContent = insertBlock(result.text) ? "Added to the plan. Undo is at the top." : "Already in the note.";
      });
      copy.addEventListener("click", function () {
        const result = api.certificate(certPayload());
        if (!result.ok) { msg.textContent = result.error; return; }
        writeClipboard(result.text).then(function (ok) {
          msg.textContent = ok ? "Certificate copied. Nothing was saved." : "Could not copy.";
        });
      });
      actions.appendChild(insert);
      actions.appendChild(copy);
      if (window.Phase5Ui) window.Phase5Ui.addPrintControl(actions, {
        id: "certPrint",
        title: "Certificate",
        text: function () {
          const result = api.certificate(certPayload());
          return result.ok ? result.text : "";
        },
      });
      body.appendChild(actions);
      body.appendChild(msg);
      paintCertPreview();
    }

    function paintEddResult() {
      const host = document.getElementById("eddResult");
      if (!host || !api) return;
      const result = api.antenatal(edd);
      host.replaceChildren();
      if (!result.ok) {
        host.appendChild(note(result.error));
        return;
      }
      host.appendChild(el("p", { id: "eddPreview", class: "tool-preview" }, result.sentence));
      result.milestones.forEach(function (row) {
        host.appendChild(note(row.label + " " + row.window + " · " + row.status + " · " + row.fromText + " – " + row.toText));
      });
    }

    function paintEdd(body, title) {
      title.textContent = "EDD";
      body.appendChild(note("Naegele (+280 days) and today's Singapore date. On this device only. Nothing is saved."));
      const modes = el("div", { class: "fill-quick-row" });
      [["lmp", "LMP"], ["scan", "Scan"]].forEach(function (pair) {
        const button = chip(pair[1], edd.mode === pair[0], function () {
          edd.mode = pair[0];
          openDrawer(paintEdd);
        });
        button.id = pair[0] === "lmp" ? "eddModeLmp" : "eddModeScan";
        modes.appendChild(button);
      });
      body.appendChild(modes);
      if (edd.mode === "scan") {
        const scan = field("eddScanDate", "Scan date", edd.scanDate, "text");
        scan.input.placeholder = "YYYY-MM-DD";
        const weeks = field("eddWeeks", "Weeks at scan", edd.scanWeeks, "numeric");
        const days = field("eddDays", "Days", edd.scanDays, "numeric");
        scan.input.addEventListener("input", function () { edd.scanDate = scan.input.value; paintEddResult(); });
        weeks.input.addEventListener("input", function () { edd.scanWeeks = weeks.input.value; paintEddResult(); });
        days.input.addEventListener("input", function () { edd.scanDays = days.input.value; paintEddResult(); });
        body.appendChild(scan.wrap);
        const grid = el("div", { class: "chronic-grid" });
        grid.appendChild(weeks.wrap);
        grid.appendChild(days.wrap);
        body.appendChild(grid);
      } else {
        const lmp = field("eddLmp", "LMP", edd.lmp, "text");
        lmp.input.placeholder = "YYYY-MM-DD";
        lmp.input.addEventListener("input", function () { edd.lmp = lmp.input.value; paintEddResult(); });
        body.appendChild(lmp.wrap);
      }
      body.appendChild(el("div", { id: "eddResult" }));
      const insert = el("button", { type: "button", id: "eddInsert", class: "tool-insert", "data-phase4": "insert" }, "Insert into note");
      const msg = el("p", { id: "eddMsg", class: "tool-note" }, "");
      insert.addEventListener("click", function () {
        const result = api.antenatal(edd);
        if (!result.ok) { msg.textContent = result.error; return; }
        msg.textContent = insertBlock(result.sentence) ? "Added to the plan. Undo is at the top." : "Already in the note.";
      });
      body.appendChild(insert);
      body.appendChild(msg);
      paintEddResult();
    }

    function convertResult() {
      if (!api) return { ok: false, error: "Converter is missing.", text: "" };
      if (conv.tab === "calcium") return api.correctedCalcium(conv.ca, conv.alb);
      if (conv.tab === "hba1c") return api.hba1cConvert({ kind: conv.hbaKind, value: conv.hba });
      if (conv.tab === "labs") return api.labConvert({ analyte: conv.lab, from: conv.labFrom, value: conv.labValue });
      return api.steroidEquiv(conv.from, conv.mg);
    }

    function paintConvert(body, title) {
      title.textContent = "Convert";
      body.appendChild(note("Equivalents for the consult. On this device only. Nothing is saved."));
      const tabs = el("div", { class: "fill-quick-row", role: "tablist" });
      [["steroid", "Steroid"], ["calcium", "Calcium"], ["hba1c", "HbA1c"], ["labs", "Labs"]].forEach(function (pair) {
        const button = chip(pair[1], conv.tab === pair[0], function () {
          conv.tab = pair[0];
          openDrawer(paintConvert);
        });
        button.dataset.conv = pair[0];
        tabs.appendChild(button);
      });
      body.appendChild(tabs);
      if (conv.tab === "steroid") {
        const drugs = el("div", { class: "fill-quick-row" });
        api.STEROIDS.forEach(function (row) {
          const button = chip(row.label, conv.from === row.id, function () {
            conv.from = row.id;
            openDrawer(paintConvert);
          });
          drugs.appendChild(button);
        });
        body.appendChild(drugs);
        const dose = field("convMg", "Dose (mg)", conv.mg, "decimal");
        dose.input.addEventListener("input", function () { conv.mg = dose.input.value; paintConvPreview(); });
        body.appendChild(dose.wrap);
      } else if (conv.tab === "calcium") {
        const grid = el("div", { class: "chronic-grid" });
        const ca = field("convCa", "Calcium (mmol/L)", conv.ca, "decimal");
        const alb = field("convAlb", "Albumin (g/L)", conv.alb, "decimal");
        ca.input.addEventListener("input", function () { conv.ca = ca.input.value; paintConvPreview(); });
        alb.input.addEventListener("input", function () { conv.alb = alb.input.value; paintConvPreview(); });
        grid.appendChild(ca.wrap);
        grid.appendChild(alb.wrap);
        body.appendChild(grid);
        body.appendChild(note("Corrected Ca = total + 0.02 × (40 − albumin)."));
      } else if (conv.tab === "hba1c") {
        const kinds = el("div", { class: "fill-quick-row" });
        [["pct", "%"], ["ifcc", "mmol/mol"], ["eagMmol", "eAG mmol/L"], ["eagMg", "eAG mg/dL"]].forEach(function (pair) {
          const button = chip(pair[1], conv.hbaKind === pair[0], function () {
            conv.hbaKind = pair[0];
            openDrawer(paintConvert);
          });
          kinds.appendChild(button);
        });
        body.appendChild(kinds);
        const value = field("convHba", "Value", conv.hba, "decimal");
        value.input.addEventListener("input", function () { conv.hba = value.input.value; paintConvPreview(); });
        body.appendChild(value.wrap);
      } else {
        const labs = el("div", { class: "fill-quick-row" });
        [["glucose", "Glucose"], ["cholesterol", "Total chol"], ["ldl", "LDL"], ["hdl", "HDL"], ["triglycerides", "TG"]].forEach(function (pair) {
          const button = chip(pair[1], conv.lab === pair[0], function () {
            conv.lab = pair[0];
            openDrawer(paintConvert);
          });
          labs.appendChild(button);
        });
        body.appendChild(labs);
        const units = el("div", { class: "fill-quick-row" });
        [["mmol", "mmol/L"], ["mg", "mg/dL"]].forEach(function (pair) {
          const button = chip(pair[1], conv.labFrom === pair[0], function () {
            conv.labFrom = pair[0];
            units.querySelectorAll("button").forEach(function (node) {
              node.setAttribute("aria-pressed", node.dataset.unit === conv.labFrom ? "true" : "false");
            });
            paintConvPreview();
          });
          button.dataset.unit = pair[0];
          units.appendChild(button);
        });
        body.appendChild(units);
        const value = field("convLab", "Value", conv.labValue, "decimal");
        value.input.addEventListener("input", function () { conv.labValue = value.input.value; paintConvPreview(); });
        body.appendChild(value.wrap);
      }
      body.appendChild(el("p", { id: "convPreview", class: "tool-preview" }, ""));
      const insert = el("button", { type: "button", id: "convInsert", class: "tool-insert", "data-phase4": "insert" }, "Insert result");
      const msg = el("p", { id: "convMsg", class: "tool-note" }, "");
      insert.addEventListener("click", function () {
        const result = convertResult();
        if (!result.ok) { msg.textContent = result.error; return; }
        msg.textContent = insertBlock(result.text) ? "Added to the plan. Undo is at the top." : "Already in the note.";
      });
      body.appendChild(insert);
      body.appendChild(msg);
      paintConvPreview();
    }

    function paintConvPreview() {
      const preview = document.getElementById("convPreview");
      if (!preview) return;
      const result = convertResult();
      preview.textContent = result.ok ? result.text : (result.error || "");
    }

    function catalog() {
      const speed = ctx.speedApi ? ctx.speedApi() : null;
      const customApi = window.ConsultTools;
      const custom = customApi ? customApi.readSnippets(localStorage.getItem(customApi.SNIPPET_KEY)) : [];
      return (speed ? speed.SNIPPETS : []).concat(custom);
    }

    function saveCurrent(name, planLine) {
      const template = ctx.activeTemplate ? ctx.activeTemplate() : null;
      if (!template) return { ok: false, error: "Open a template first." };
      const speed = ctx.speedApi ? ctx.speedApi() : null;
      const list = catalog();
      const on = ctx.snippetTexts ? ctx.snippetTexts() : [];
      const snippetIds = list.filter(function (row) { return on.indexOf(row.text) !== -1; }).map(function (row) { return row.id; });
      let mcDays = null;
      const phrase = ctx.mcPhrase ? ctx.mcPhrase() : "";
      if (speed && phrase) {
        [1, 2, 3, 7].forEach(function (days) {
          if (speed.mcPhrase(days, new Date()) === phrase) mcDays = days;
        });
      }
      const result = api.captureBundle({
        name: name,
        templateId: template.id,
        mode: ctx.getMode(),
        mcDays: mcDays,
        snippetIds: snippetIds,
        planLine: planLine,
        knownSnippetIds: list.map(function (row) { return row.id; }),
      });
      if (!result.ok) return result;
      const saved = api.readBundles(localStorage.getItem(api.BUNDLE_KEY));
      saved.push(result.bundle);
      localStorage.setItem(api.BUNDLE_KEY, JSON.stringify(saved.slice(0, 40)));
      renderStrip();
      return result;
    }

    function paintSave(body, title) {
      title.textContent = "Save bundle";
      const template = ctx.activeTemplate ? ctx.activeTemplate() : null;
      body.appendChild(note(template ? template.title + " · " + (ctx.getMode() === "tele" ? "Teleconsult" : "In-Clinic") : "Open a template first."));
      body.appendChild(note("Saves the template, MC chip, snippet labels, and an optional plan line on this device. Not the note."));
      const name = field("bundleName", "Name", "", "text");
      name.input.maxLength = 40;
      name.input.placeholder = "e.g. URTI + MC 2d";
      const plan = field("bundlePlan", "Optional plan line", "", "text");
      plan.input.maxLength = 240;
      body.appendChild(name.wrap);
      body.appendChild(plan.wrap);
      const save = el("button", { type: "button", id: "bundleSave", class: "tool-insert" }, "Save on this device");
      const msg = el("p", { id: "bundleSaveMsg", class: "tool-note" }, "");
      save.addEventListener("click", function () {
        const result = saveCurrent(name.input.value, plan.input.value);
        msg.textContent = result.ok ? "Saved. It is on the template list." : result.error;
      });
      body.appendChild(save);
      body.appendChild(msg);
    }

    function savedBundles() {
      return api ? api.readBundles(localStorage.getItem(api.BUNDLE_KEY)) : [];
    }

    function renderStrip() {
      ensureShell();
      const chips = document.getElementById("bundleChips");
      const hint = document.getElementById("bundleHint");
      if (!chips || !api) return;
      const saved = savedBundles();
      const rows = saved.length ? saved : api.STARTERS;
      if (hint) hint.textContent = saved.length ? "" : "Examples — not saved";
      chips.replaceChildren();
      rows.forEach(function (bundle) {
        const button = el("button", { type: "button", class: "fill-quick-chip bundle-chip" }, bundle.name);
        button.dataset.bundleId = bundle.id;
        button.addEventListener("click", function () {
          const result = ctx.launch ? ctx.launch(bundle) : { ok: false, error: "Cannot open that yet." };
          const msg = document.getElementById("bundleStripMsg");
          if (msg) msg.textContent = result && result.ok ? "" : (result && result.error) || "";
        });
        chips.appendChild(button);
      });
      const manage = el("button", { type: "button", id: "bundleManageBtn", class: "fill-quick-chip" }, "Manage");
      manage.addEventListener("click", function () {
        manageOpen = !manageOpen;
        paintManage();
      });
      chips.appendChild(manage);
      if (manageOpen) paintManage();
    }

    function paintManage() {
      const box = document.getElementById("bundleManage");
      if (!box || !api) return;
      hide(box, !manageOpen);
      if (!manageOpen) return;
      box.replaceChildren();
      box.appendChild(note("Saved on this device. Examples disappear once you save your own."));
      const saved = savedBundles();
      if (!saved.length) box.appendChild(note("No saved bundles yet."));
      saved.forEach(function (bundle) {
        const row = el("div", { class: "snippet-row" });
        row.appendChild(el("span", { class: "snippet-label" }, bundle.name));
        const del = el("button", { type: "button", class: "fill-quick-chip" }, "Delete");
        del.addEventListener("click", function () {
          const next = savedBundles().filter(function (row) { return row.id !== bundle.id; });
          localStorage.setItem(api.BUNDLE_KEY, JSON.stringify(next));
          renderStrip();
        });
        row.appendChild(del);
        box.appendChild(row);
      });
      box.appendChild(el("div", { class: "phase4-group" }, "Backup"));
      box.appendChild(note("Exports starred template ids, custom snippets, bundles, pinned tools, quick macros, density, and theme. No note text and no patient details."));
      const actions = el("div", { class: "fill-quick-row" });
      const exp = el("button", { type: "button", id: "bundleExport", class: "fill-quick-chip" }, "Export");
      const imp = el("button", { type: "button", id: "bundleImportBtn", class: "fill-quick-chip" }, "Import");
      const file = el("input", { id: "bundleImport", type: "file", accept: "application/json,.json", hidden: "" });
      exp.addEventListener("click", function () {
        const data = api.exportSettings(localStorage);
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = "willow-templates-settings.json";
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
        const msg = document.getElementById("bundleMsg");
        if (msg) msg.textContent = "Exported. The file stays on this device until you move it.";
      });
      imp.addEventListener("click", function () { file.click(); });
      file.addEventListener("change", function () {
        const picked = file.files && file.files[0];
        if (!picked) return;
        const reader = new FileReader();
        reader.onload = function () { importText(String(reader.result || "")); };
        reader.readAsText(picked);
        file.value = "";
      });
      actions.appendChild(exp);
      actions.appendChild(imp);
      box.appendChild(actions);
      box.appendChild(file);
      box.appendChild(el("p", { id: "bundleMsg", class: "tool-note" }, ""));
    }

    function importText(raw) {
      const result = api.importSettings(localStorage, raw);
      if (result.ok && ctx.setStarred) {
        ctx.setStarred("clinic", result.starred.clinic);
        ctx.setStarred("tele", result.starred.tele);
      }
      if (result.ok && window.__phase2 && window.__phase2.renderSnippets) window.__phase2.renderSnippets();
      if (result.ok && window.__phase5 && window.__phase5.refreshPins) window.__phase5.refreshPins();
      manageOpen = true;
      if (result.ok && ctx.rerender) ctx.rerender();
      else renderStrip();
      const msg = document.getElementById("bundleMsg");
      if (msg) msg.textContent = result.ok ? result.message : result.error;
      return result;
    }

    function closeTop() {
      if (!manageOpen) return false;
      manageOpen = false;
      paintManage();
      return true;
    }

    function demo(kind) {
      if (kind === "vaccines") {
        vax.years = "67";
        vax.months = "";
        vax.sex = "F";
        vax.dm = true;
        vax.overrides = {};
        openDrawer(paintVaccines);
        return;
      }
      if (kind === "certs") {
        cert.kind = "duty";
        cert.days = 3;
        cert.restrictions = ["lift"];
        openDrawer(paintCerts);
        return;
      }
      if (kind === "edd") {
        const today = api.sgtToday(new Date());
        edd.mode = "lmp";
        edd.lmp = api.toYmd(api.addDays(today, -171));
        openDrawer(paintEdd);
        return;
      }
      if (kind === "convert") {
        conv.tab = "calcium";
        conv.ca = "2.10";
        conv.alb = "30";
        openDrawer(paintConvert);
        return;
      }
      if (kind === "bundles") {
        hide(document.getElementById("toolDrawer"), true);
        manageOpen = true;
        renderStrip();
      }
    }

    const vaxBtn = document.getElementById("vaxBtn");
    const certBtn = document.getElementById("certBtn");
    const eddBtn = document.getElementById("eddBtn");
    const convertBtn = document.getElementById("convertBtn");
    const saveBtn = document.getElementById("saveBundleBtn");
    if (vaxBtn) vaxBtn.addEventListener("click", function () { openDrawer(paintVaccines); });
    if (certBtn) certBtn.addEventListener("click", function () { openDrawer(paintCerts); });
    if (eddBtn) eddBtn.addEventListener("click", function () { openDrawer(paintEdd); });
    if (convertBtn) convertBtn.addEventListener("click", function () { openDrawer(paintConvert); });
    if (saveBtn) saveBtn.addEventListener("click", function () { openDrawer(paintSave); });

    const phase2 = window.__phase2;
    if (phase2 && !phase2.__phase4Wrapped) {
      const prev = phase2.closeTop;
      phase2.closeTop = function () {
        if (closeTop()) return true;
        return prev ? prev() : false;
      };
      phase2.__phase4Wrapped = true;
    }
    renderStrip();

    return {
      clearClinical: clearClinical,
      renderStrip: renderStrip,
      importText: importText,
      demo: demo,
      closeTop: closeTop,
      openTool: function (kind) {
        if (kind === "vaccines") openDrawer(paintVaccines);
        else if (kind === "certs") openDrawer(paintCerts);
        else if (kind === "edd") openDrawer(paintEdd);
        else if (kind === "convert") openDrawer(paintConvert);
        else if (kind === "save") openDrawer(paintSave);
      },
    };
  }

  return { mount: mount };
});
