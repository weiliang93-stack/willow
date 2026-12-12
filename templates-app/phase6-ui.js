// Phase 6 drawers: renal / interaction / Beers, lab interpreter, wound and
// MSK kit, teleconsult escalation, and the light/dark toggle.
// Drawers stay inside this document (the templates iframe). No patient
// identifier is stored. Lab numbers live in memory and clear on close.
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Phase6Ui = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  const THEME_KEY = "willow_templates_theme_v1";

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

  function tools() { return window.Phase6Tools; }
  function pins() { return window.Phase4Tools; }

  function mount(ctx) {
    const api = tools();
    if (!api) return {};
    const renal = { egfr: "", tab: "dose", query: "" };
    const labs = { tab: "fbc", hb: "", mcv: "", rbc: "", ferritin: "", sex: "", alt: "", ast: "", alp: "", altUln: "40", alpUln: "130", tsh: "", ft4: "", tshLow: "0.4", tshHigh: "4", ft4Low: "12", ft4High: "22", egfr: "", acr: "" };
    const wound = { tab: "tetanus", wound: "clean", history: "lt5", kg: "", kind: "laceration", knee: {}, pe: {}, perc: { lowRisk: false } };
    let theme = "system";

    function freshLabs() {
      labs.hb = labs.mcv = labs.rbc = labs.ferritin = labs.sex = "";
      labs.alt = labs.ast = labs.alp = "";
      labs.altUln = "40";
      labs.alpUln = "130";
      labs.tsh = labs.ft4 = "";
      labs.tshLow = "0.4";
      labs.tshHigh = "4";
      labs.ft4Low = "12";
      labs.ft4High = "22";
      labs.egfr = labs.acr = "";
    }

    function readTheme() {
      const store = pins();
      if (store && store.readTheme) return store.readTheme(localStorage);
      try {
        const raw = localStorage.getItem(THEME_KEY);
        if (raw === "light" || raw === "dark" || raw === "system") return raw;
      } catch (err) { /* private mode */ }
      return "system";
    }

    function applyTheme(next, silent) {
      const value = next === "light" || next === "dark" ? next : "system";
      theme = value;
      const rootEl = document.documentElement;
      if (value === "system") rootEl.removeAttribute("data-theme");
      else rootEl.setAttribute("data-theme", value);
      const btn = document.getElementById("themeToggle");
      if (btn) {
        btn.textContent = value === "dark" ? "Dark" : value === "light" ? "Light" : "Auto";
        btn.setAttribute("aria-pressed", value === "dark" ? "true" : "false");
      }
      if (!silent) {
        const store = pins();
        if (store && store.writeTheme) store.writeTheme(localStorage, value);
        else {
          try { localStorage.setItem(THEME_KEY, value); } catch (err) { /* ignore */ }
        }
        try {
          if (window.parent && window.parent !== window) {
            window.parent.postMessage({ source: "willow-templates", type: "theme", theme: value }, window.location.origin);
          }
        } catch (err) { /* ignore */ }
      }
      return value;
    }

    function cycleTheme() {
      const order = ["system", "dark", "light"];
      const at = order.indexOf(theme);
      applyTheme(order[(at + 1) % order.length]);
    }

    function ensureThemeButton() {
      if (document.getElementById("themeToggle")) return;
      const jump = document.getElementById("jumpBtn");
      if (!jump || !jump.parentNode) return;
      let cluster = jump.parentNode.querySelector(".title-actions");
      if (!cluster) {
        cluster = el("div", { class: "title-actions" });
        jump.parentNode.insertBefore(cluster, jump);
        cluster.appendChild(jump);
      }
      const btn = el("button", { type: "button", id: "themeToggle", class: "jump-btn theme-toggle", "aria-label": "Colour theme" }, "Auto");
      cluster.insertBefore(btn, jump);
      btn.addEventListener("click", cycleTheme);
    }

    function openDrawer(paint, kind) {
      const drawer = document.getElementById("toolDrawer");
      const body = document.getElementById("toolDrawerBody");
      const title = document.getElementById("toolDrawerTitle");
      if (!drawer || !body || !title) return;
      if (window.__phase2 && window.__phase2.closeAudit) window.__phase2.closeAudit();
      hide(drawer, false);
      drawer.dataset.tool = kind || "";
      body.replaceChildren();
      paint(body, title);
      const close = document.getElementById("toolDrawerClose");
      if (close) close.onclick = function () {
        if (kind === "labs") freshLabs();
        hide(drawer, true);
        drawer.dataset.tool = "";
      };
      const undo = document.getElementById("drawerUndo");
      if (undo) undo.onclick = function () {
        if (window.__phase2 && window.__phase2.undoInsert) window.__phase2.undoInsert();
      };
    }

    function insertLine(text, msg) {
      if (!ctx.noteOpen || !ctx.noteOpen()) {
        if (msg) msg.textContent = "Open a note to insert this line.";
        return { ok: false, error: "Open a note to insert this line." };
      }
      const plan = window.Phase4Tools && window.Phase4Tools.insertIntoPlan;
      if (!plan) {
        if (msg) msg.textContent = "Could not update the note.";
        return { ok: false, error: "Could not update the note." };
      }
      const next = plan(ctx.getNote(), text);
      if (next === ctx.getNote()) {
        if (msg) msg.textContent = "Already in the note.";
        return { ok: false, error: "Already in the note." };
      }
      if (window.__phase2 && window.__phase2.commitNote) window.__phase2.commitNote(next);
      else if (ctx.setNote) ctx.setNote(next);
      if (msg) msg.textContent = "Added to the note.";
      return { ok: true };
    }

    function copyText(text, button) {
      if (!text) return;
      const prev = button.textContent;
      const done = function () {
        button.textContent = "Copied";
        setTimeout(function () { button.textContent = prev; }, 1200);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, done);
        return;
      }
      done();
    }

    function tabRow(specs, current, onPick, name) {
      const row = el("div", { class: "fill-quick-row", role: "tablist" });
      specs.forEach(function (spec) {
        const button = el("button", { type: "button", class: "fill-quick-chip", role: "tab" }, spec[1]);
        button.setAttribute("data-" + name + "-tab", spec[0]);
        button.id = name + "Tab-" + spec[0];
        button.setAttribute("aria-pressed", spec[0] === current ? "true" : "false");
        button.addEventListener("click", function () { onPick(spec[0]); });
        row.appendChild(button);
      });
      return row;
    }

    function field(id, label, value, onInput) {
      const wrap = el("label", { class: "chronic-field" });
      wrap.appendChild(el("span", { class: "tool-note" }, label));
      const input = el("input", {
        id: id,
        class: "tool-input",
        type: "text",
        inputmode: "decimal",
        "aria-label": label,
        spellcheck: "false",
        autocomplete: "off",
      });
      input.value = value || "";
      input.addEventListener("input", function () { onInput(input.value); });
      wrap.appendChild(input);
      return wrap;
    }

    function msgNode(id) {
      return el("p", { id: id, class: "tool-note" }, "");
    }

    function paintRenal(body, title) {
      title.textContent = "Renal / Rx Safety";
      body.appendChild(el("p", { class: "tool-note" }, "Singapore GP quick-check. Confirm the product insert before you change a dose. DOACs are licensed on creatinine clearance; eGFR is a stand-in. A preset uses the bottom of that range."));
      body.appendChild(tabRow([
        ["dose", "Renal dosing"],
        ["interact", "GP interactions"],
        ["beers", "Elderly / Beers"],
      ], renal.tab, function (tab) { renal.tab = tab; openDrawer(paintRenal, "renal"); }, "renal"));
      if (renal.tab === "interact") paintInteractions(body);
      else if (renal.tab === "beers") paintBeers(body);
      else paintDose(body);
    }

    function paintDose(body) {
      body.appendChild(field("renalEgfr", "eGFR (mL/min/1.73m²)", renal.egfr, function (value) {
        renal.egfr = value;
        paintDoseResult();
      }));
      const presets = el("div", { class: "fill-quick-row" });
      api.EGFR_PRESETS.forEach(function (preset) {
        const button = el("button", { type: "button", class: "fill-quick-chip", id: "renalPreset-" + preset.id }, preset.label);
        button.setAttribute("aria-pressed", String(renal.egfr) === String(preset.egfr) ? "true" : "false");
        button.addEventListener("click", function () {
          renal.egfr = String(preset.egfr);
          const input = document.getElementById("renalEgfr");
          if (input) input.value = renal.egfr;
          openDrawer(paintRenal, "renal");
        });
        presets.appendChild(button);
      });
      const use = el("button", { type: "button", class: "fill-quick-chip", id: "renalUseEgfr" }, "Use eGFR calculator");
      use.addEventListener("click", function () {
        const last = window.__willowEgfr;
        const note = document.getElementById("renalMsg");
        if (typeof last !== "number" || !Number.isFinite(last)) {
          if (note) note.textContent = "Open Scores, then eGFR, and calculate one first.";
          return;
        }
        renal.egfr = String(last);
        openDrawer(paintRenal, "renal");
      });
      presets.appendChild(use);
      body.appendChild(presets);
      const host = el("div", { id: "renalList" });
      body.appendChild(host);
      const msg = msgNode("renalMsg");
      body.appendChild(msg);
      const insert = el("button", { type: "button", class: "tool-insert", id: "renalInsert" }, "Insert renal review line");
      insert.addEventListener("click", function () {
        const line = api.renalReviewLine(renal.egfr);
        if (!line.ok) { msg.textContent = line.error; return; }
        insertLine(line.line, msg);
      });
      body.appendChild(insert);
      paintDoseResult();

      function paintDoseResult() {
        host.replaceChildren();
        const check = api.renalCheck(renal.egfr);
        if (!renal.egfr) {
          host.appendChild(el("p", { class: "tool-note" }, "Enter an eGFR or tap a preset."));
          return;
        }
        if (!check.ok) {
          host.appendChild(el("p", { class: "tool-note" }, check.error));
          return;
        }
        host.appendChild(el("p", { class: "tool-note" }, "eGFR " + check.egfr + " (" + check.bandLabel + ")."));
        check.drugs.forEach(function (drug) {
          const card = el("div", { class: "rx-card " + drug.level, id: "rx-" + drug.id });
          const head = el("div", { class: "rx-head" });
          head.appendChild(el("strong", null, drug.name));
          head.appendChild(el("span", { class: "rx-level " + drug.level }, drug.level === "green" ? "Usual" : drug.level === "amber" ? "Adjust" : "Avoid"));
          card.appendChild(head);
          card.appendChild(el("p", { class: "tool-note" }, drug.text));
          host.appendChild(card);
        });
      }
    }

    function paintInteractions(body) {
      body.appendChild(field("rxFilter", "Filter by drug", renal.query, function (value) {
        renal.query = value;
        paintList();
      }));
      const host = el("div", { id: "rxInteractList" });
      body.appendChild(host);
      paintList();
      function paintList() {
        host.replaceChildren();
        const rows = api.filterInteractions(renal.query);
        if (!rows.length) {
          host.appendChild(el("p", { class: "tool-note" }, "Nothing matches that drug."));
          return;
        }
        rows.forEach(function (row) {
          const card = el("div", { class: "rx-card " + (row.severity === "high" ? "red" : "amber"), id: "ix-" + row.id });
          card.appendChild(el("strong", null, row.drugs.join(" + ")));
          card.appendChild(el("p", { class: "tool-note" }, row.summary));
          host.appendChild(card);
        });
      }
    }

    function paintBeers(body) {
      body.appendChild(el("p", { class: "tool-note" }, "Reminders for older adults. Not a full Beers list."));
      api.BEERS.forEach(function (row) {
        const card = el("div", { class: "rx-card amber", id: "beers-" + row.id });
        card.appendChild(el("strong", null, row.title));
        card.appendChild(el("p", { class: "tool-note" }, row.examples));
        card.appendChild(el("p", { class: "tool-note" }, row.why));
        card.appendChild(el("p", { class: "tool-note" }, "Safer in GP care: " + row.safer));
        body.appendChild(card);
      });
    }

    function fillLabResult(box, result) {
      box.replaceChildren();
      const msg = msgNode("labMsg");
      if (!result) box.appendChild(el("p", { class: "tool-note" }, "Enter the numbers. Nothing is saved."));
      else if (!result.ok) box.appendChild(el("p", { class: "tool-note" }, result.error));
      else {
        box.appendChild(el("p", { class: "dose-name" }, result.summary));
        box.appendChild(el("pre", { id: "labPatientCopy", class: "patient-copy" }, result.patient));
        const row = el("div", { class: "fill-quick-row" });
        const insert = el("button", { type: "button", class: "tool-insert", id: "labInsert" }, "Insert lab summary");
        insert.addEventListener("click", function () { insertLine(result.summary, msg); });
        const copy = el("button", { type: "button", class: "fill-quick-chip", id: "labCopy" }, "Copy patient explanation");
        copy.addEventListener("click", function () { copyText(result.patient, copy); });
        row.appendChild(insert);
        row.appendChild(copy);
        if (window.Phase5Ui) {
          window.Phase5Ui.addPrintControl(row, {
            id: "labPrint",
            title: "Lab explanation",
            text: function () { return result.patient; },
          });
        }
        box.appendChild(row);
      }
      box.appendChild(msg);
    }

    function currentLab() {
      if (labs.tab === "lft") return (labs.alt && labs.ast && labs.alp) ? api.lft(labs) : null;
      if (labs.tab === "tft") return (labs.tsh !== "" && labs.ft4 !== "") ? api.tft(labs) : null;
      if (labs.tab === "ckd") return (labs.egfr !== "" && labs.acr !== "") ? api.kdigo({ egfr: labs.egfr, acr: labs.acr }) : null;
      return (labs.hb && labs.mcv && labs.rbc) ? api.fbc(labs) : null;
    }

    function paintLabs(body, title) {
      title.textContent = "Labs";
      body.appendChild(el("p", { class: "tool-note" }, "On this device only. Numbers clear when you close or reset. Nothing is written to the chart backup."));
      body.appendChild(tabRow([
        ["fbc", "FBC / Anaemia"],
        ["lft", "LFT pattern"],
        ["tft", "TFT"],
        ["ckd", "CKD / KDIGO"],
      ], labs.tab, function (tab) { labs.tab = tab; openDrawer(paintLabs, "labs"); }, "lab"));
      const box = el("div", { id: "labResult" });
      function bind(id, label, key) {
        body.appendChild(field(id, label, labs[key], function (v) {
          labs[key] = v;
          fillLabResult(box, currentLab());
        }));
      }
      if (labs.tab === "lft") {
        bind("labAlt", "ALT (U/L)", "alt");
        bind("labAst", "AST (U/L)", "ast");
        bind("labAlp", "ALP (U/L)", "alp");
        bind("labAltUln", "ALT upper limit", "altUln");
        bind("labAlpUln", "ALP upper limit", "alpUln");
      } else if (labs.tab === "tft") {
        bind("labTsh", "TSH (mIU/L)", "tsh");
        bind("labFt4", "Free T4 (pmol/L)", "ft4");
        bind("labTshLow", "TSH low", "tshLow");
        bind("labTshHigh", "TSH high", "tshHigh");
        bind("labFt4Low", "Free T4 low", "ft4Low");
        bind("labFt4High", "Free T4 high", "ft4High");
      } else if (labs.tab === "ckd") {
        bind("labEgfr", "eGFR (mL/min/1.73m²)", "egfr");
        bind("labAcr", "Urine ACR (mg/mmol)", "acr");
      } else {
        bind("labHb", "Hb (g/dL)", "hb");
        bind("labMcv", "MCV (fL)", "mcv");
        bind("labRbc", "RBC (×10¹²/L)", "rbc");
        bind("labFerritin", "Ferritin (µg/L, optional)", "ferritin");
        const sexes = el("div", { class: "fill-quick-row" });
        [["", "Sex not set"], ["female", "Female cutoff"], ["male", "Male cutoff"]].forEach(function (pair) {
          const button = el("button", { type: "button", class: "fill-quick-chip", id: "labSex-" + (pair[0] || "none") }, pair[1]);
          button.setAttribute("aria-pressed", labs.sex === pair[0] ? "true" : "false");
          button.addEventListener("click", function () {
            labs.sex = pair[0];
            fillLabResult(box, currentLab());
            sexes.querySelectorAll("button").forEach(function (node) {
              node.setAttribute("aria-pressed", node === button ? "true" : "false");
            });
          });
          sexes.appendChild(button);
        });
        body.appendChild(sexes);
      }
      fillLabResult(box, currentLab());
      body.appendChild(box);
      const reset = el("button", { type: "button", class: "fill-quick-chip", id: "labReset" }, "Reset");
      reset.addEventListener("click", function () {
        freshLabs();
        openDrawer(paintLabs, "labs");
      });
      body.appendChild(reset);
    }

    function paintWound(body, title) {
      title.textContent = "Wound / MSK";
      body.appendChild(tabRow([
        ["tetanus", "Tetanus"],
        ["la", "LA max dose"],
        ["msk", "MSK / PE"],
        ["care", "Aftercare"],
      ], wound.tab, function (tab) { wound.tab = tab; openDrawer(paintWound, "wound"); }, "wound"));
      if (wound.tab === "la") paintLa(body);
      else if (wound.tab === "msk") paintMsk(body);
      else if (wound.tab === "care") paintCare(body);
      else paintTetanus(body);
    }

    function paintTetanus(body) {
      const wounds = el("div", { class: "fill-quick-row", id: "tetanusWound" });
      [["clean", "Clean minor"], ["dirty", "Dirty / tetanus-prone"]].forEach(function (pair) {
        const button = el("button", { type: "button", class: "fill-quick-chip", id: "tetanusWound-" + pair[0] }, pair[1]);
        button.setAttribute("aria-pressed", wound.wound === pair[0] ? "true" : "false");
        button.addEventListener("click", function () { wound.wound = pair[0]; openDrawer(paintWound, "wound"); });
        wounds.appendChild(button);
      });
      body.appendChild(wounds);
      const history = el("div", { class: "fill-quick-row", id: "tetanusHistory" });
      [
        ["lt5", "≥3 doses, last <5y"],
        ["5to10", "≥3 doses, 5–10y"],
        ["gt10", "≥3 doses, >10y"],
        ["unknown", "<3 doses / unknown"],
      ].forEach(function (pair) {
        const button = el("button", { type: "button", class: "fill-quick-chip", id: "tetanusHx-" + pair[0] }, pair[1]);
        button.setAttribute("aria-pressed", wound.history === pair[0] ? "true" : "false");
        button.addEventListener("click", function () { wound.history = pair[0]; openDrawer(paintWound, "wound"); });
        history.appendChild(button);
      });
      body.appendChild(history);
      const plan = api.tetanusPlan(wound.wound, wound.history);
      const result = el("p", { id: "tetanusResult", class: "dose-name" }, plan.ok ? plan.line : plan.error);
      body.appendChild(result);
      const msg = msgNode("tetanusMsg");
      const insert = el("button", { type: "button", class: "tool-insert", id: "tetanusInsert" }, "Insert tetanus plan");
      insert.addEventListener("click", function () {
        const next = api.tetanusPlan(wound.wound, wound.history);
        if (!next.ok) { msg.textContent = next.error; return; }
        insertLine(next.line, msg);
      });
      body.appendChild(insert);
      body.appendChild(msg);
    }

    function paintLa(body) {
      const host = el("div", { id: "laResult" });
      function repaint() {
        host.replaceChildren();
        const dose = wound.kg ? api.laDose(wound.kg) : null;
        if (!dose) {
          host.appendChild(el("p", { class: "tool-note" }, "Enter a weight. The plain ceiling is 3–4.5 mg/kg (cap 300 mg). With adrenaline it is 7 mg/kg (cap 500 mg)."));
          return;
        }
        if (!dose.ok) {
          host.appendChild(el("p", { class: "tool-note" }, dose.error));
          return;
        }
        dose.rows.forEach(function (row) {
          const card = el("div", { class: "rx-card " + (row.capped ? "amber" : "green"), id: "la-" + row.id });
          card.appendChild(el("strong", null, row.label));
          card.appendChild(el("p", { class: "tool-note" }, row.mg + " mg · " + row.ml + " mL" + (row.capped ? " (milligram cap reached)" : "")));
          host.appendChild(card);
        });
        host.appendChild(el("p", { class: "dose-caution" }, dose.note));
      }
      body.appendChild(field("laKg", "Weight (kg)", wound.kg, function (v) { wound.kg = v; repaint(); }));
      repaint();
      body.appendChild(host);
      body.appendChild(el("h3", { class: "ref-band" }, "Suture removal"));
      const table = el("ul", { class: "phase5-list", id: "sutureTable" });
      api.SUTURE_REMOVAL.forEach(function (row) {
        table.appendChild(el("li", null, row.site + ": " + row.days));
      });
      body.appendChild(table);
    }

    function flagList(host, items, state, onChange, prefix) {
      items.forEach(function (item) {
        const label = el("label", { class: "tool-check" });
        const input = el("input", { type: "checkbox", id: prefix + "-" + item.id });
        input.checked = !!state[item.id];
        input.addEventListener("change", function () {
          state[item.id] = input.checked;
          onChange();
        });
        label.appendChild(input);
        label.appendChild(el("span", null, item.label + (item.points ? " (" + item.points + ")" : "")));
        host.appendChild(label);
      });
    }

    function scoreInsert(body, id, summary) {
      const msg = msgNode(id + "Msg");
      const button = el("button", { type: "button", class: "tool-insert", id: id }, "Insert score");
      button.addEventListener("click", function () { insertLine(summary, msg); });
      body.appendChild(button);
      body.appendChild(msg);
    }

    function paintMsk(body) {
      body.appendChild(el("h3", { class: "dose-name" }, "Ottawa knee"));
      const kneeHost = el("div", { id: "ottawaKnee" });
      flagList(kneeHost, api.OTTAWA_KNEE, wound.knee, function () { openDrawer(paintWound, "wound"); }, "knee");
      body.appendChild(kneeHost);
      const knee = api.ottawaKnee(wound.knee);
      body.appendChild(el("p", { id: "kneeResult", class: "tool-note" }, knee.summary));
      scoreInsert(body, "kneeInsert", knee.summary);

      body.appendChild(el("h3", { class: "dose-name" }, "Wells PE (2-tier)"));
      const peHost = el("div", { id: "wellsPe" });
      flagList(peHost, api.WELLS_PE, wound.pe, function () { openDrawer(paintWound, "wound"); }, "pe");
      body.appendChild(peHost);
      const pe = api.wellsPe(wound.pe);
      body.appendChild(el("p", { id: "peResult", class: "tool-note" }, pe.summary));
      scoreInsert(body, "peInsert", pe.summary);

      body.appendChild(el("h3", { class: "dose-name" }, "PERC"));
      const percHost = el("div", { id: "percRule" });
      const low = el("label", { class: "tool-check" });
      const lowInput = el("input", { type: "checkbox", id: "perc-lowRisk" });
      lowInput.checked = !!wound.perc.lowRisk;
      lowInput.addEventListener("change", function () {
        wound.perc.lowRisk = lowInput.checked;
        openDrawer(paintWound, "wound");
      });
      low.appendChild(lowInput);
      low.appendChild(el("span", null, "PE is already unlikely on clinical grounds"));
      percHost.appendChild(low);
      flagList(percHost, api.PERC, wound.perc, function () { openDrawer(paintWound, "wound"); }, "perc");
      body.appendChild(percHost);
      const perc = api.percRule(wound.perc);
      body.appendChild(el("p", { id: "percResult", class: "tool-note" }, perc.summary));
      scoreInsert(body, "percInsert", perc.summary);
    }

    function paintCare(body) {
      const row = el("div", { class: "fill-quick-row" });
      Object.keys(api.AFTERCARE).forEach(function (id) {
        const button = el("button", { type: "button", class: "fill-quick-chip", id: "care-" + id }, api.AFTERCARE[id].label);
        button.setAttribute("aria-pressed", wound.kind === id ? "true" : "false");
        button.addEventListener("click", function () { wound.kind = id; openDrawer(paintWound, "wound"); });
        row.appendChild(button);
      });
      body.appendChild(row);
      const sheet = api.aftercare(wound.kind);
      const pre = el("pre", { id: "woundHandout", class: "patient-copy" }, sheet.ok ? sheet.patient : "");
      body.appendChild(pre);
      const msg = msgNode("careMsg");
      const actions = el("div", { class: "fill-quick-row" });
      const insert = el("button", { type: "button", class: "tool-insert", id: "careInsert" }, "Insert into note");
      insert.addEventListener("click", function () {
        if (!sheet.ok) { msg.textContent = sheet.error; return; }
        insertLine(sheet.clinical, msg);
      });
      const copy = el("button", { type: "button", class: "fill-quick-chip", id: "careCopy" }, "Copy patient copy");
      copy.addEventListener("click", function () { if (sheet.ok) copyText(sheet.patient, copy); });
      actions.appendChild(insert);
      actions.appendChild(copy);
      if (window.Phase5Ui && sheet.ok) {
        window.Phase5Ui.addPrintControl(actions, {
          id: "carePrint",
          title: sheet.label,
          text: function () { return sheet.patient; },
        });
      }
      body.appendChild(actions);
      body.appendChild(msg);
    }

    function paintEscalate(body, title) {
      title.textContent = "Escalate / Red-flag";
      body.appendChild(el("p", { class: "tool-note" }, "Ready-to-insert teleconsult lines. No name or number is added."));
      const msg = msgNode("escalateMsg");
      api.ESCALATIONS.forEach(function (row) {
        const button = el("button", { type: "button", class: "tool-insert escalate-btn", id: "escalate-" + row.id }, row.label);
        button.addEventListener("click", function () { insertLine(row.line, msg); });
        body.appendChild(button);
        body.appendChild(el("p", { class: "tool-note", id: "escalateText-" + row.id }, row.line));
      });
      body.appendChild(msg);
    }

    function paintTheme(body, title) {
      title.textContent = "Theme";
      body.appendChild(el("p", { class: "tool-note" }, "Auto follows this phone’s setting. Light and Dark are saved on this device and shared with the clinic shell. Printed sheets stay black on white."));
      const row = el("div", { class: "fill-quick-row" });
      [["system", "Auto"], ["light", "Light"], ["dark", "Dark"]].forEach(function (pair) {
        const button = el("button", { type: "button", class: "fill-quick-chip", id: "theme-" + pair[0] }, pair[1]);
        button.setAttribute("aria-pressed", theme === pair[0] ? "true" : "false");
        button.addEventListener("click", function () {
          applyTheme(pair[0]);
          openDrawer(paintTheme, "theme");
        });
        row.appendChild(button);
      });
      body.appendChild(row);
    }

    function open(action) {
      if (action === "renal") openDrawer(paintRenal, "renal");
      else if (action === "labs") openDrawer(paintLabs, "labs");
      else if (action === "wound") openDrawer(paintWound, "wound");
      else if (action === "escalate") openDrawer(paintEscalate, "escalate");
      else if (action === "theme") openDrawer(paintTheme, "theme");
    }

    function demo(kind) {
      if (kind === "dark") {
        applyTheme("dark");
        renal.egfr = "32";
        renal.tab = "dose";
        open("renal");
        return;
      }
      if (kind === "renal") {
        renal.egfr = "32";
        renal.tab = "dose";
        open("renal");
        return;
      }
      if (kind === "labs") {
        labs.tab = "fbc";
        labs.hb = "10.2";
        labs.mcv = "72";
        labs.rbc = "5.8";
        labs.ferritin = "80";
        open("labs");
        return;
      }
      if (kind === "wound") {
        wound.tab = "tetanus";
        wound.wound = "dirty";
        wound.history = "unknown";
        open("wound");
        return;
      }
      if (kind === "theme") open("theme");
    }

    ensureThemeButton();
    applyTheme(readTheme(), true);
    window.addEventListener("storage", function (event) {
      if (event.key !== THEME_KEY) return;
      applyTheme(event.newValue || "system", true);
    });
    window.addEventListener("message", function (event) {
      if (event.origin !== window.location.origin) return;
      const data = event.data;
      if (!data || data.source !== "willow-clinic" || data.type !== "theme") return;
      applyTheme(data.theme, true);
    });

    return {
      open: open,
      demo: demo,
      setTheme: function (value) { return applyTheme(value); },
      theme: function () { return theme; },
    };
  }

  return { mount: mount, THEME_KEY: THEME_KEY };
});
