// Command palette, tools hub, dengue / emergency / MD131, and derm / eye / ear.
// Drawers stay inside this document (the templates iframe), so they cannot
// cover clinic's tab bar or the parent Float tracker. No patient identifier
// is stored. Pinned ids go through the Phase 4 settings backup.
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Phase5Ui = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  const HIDDEN_IDS = [
    "paedsDoseBtn", "scoresBtn", "referralBtn",
    "chronicBtn", "patientCopyBtn", "sgRefBtn",
    "vaxBtn", "certBtn", "eddBtn", "convertBtn", "saveBundleBtn",
  ];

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

  function tools() { return window.Phase5Tools; }
  function pins() { return window.Phase4Tools; }

  function addPrintControl(row, opts) {
    let size = "a4";
    const a4 = el("button", { type: "button", class: "fill-quick-chip", id: opts.id + "A4" }, "A4");
    const a5 = el("button", { type: "button", class: "fill-quick-chip", id: opts.id + "A5" }, "A5");
    function pick(next) {
      size = next;
      a4.setAttribute("aria-pressed", size === "a4" ? "true" : "false");
      a5.setAttribute("aria-pressed", size === "a5" ? "true" : "false");
    }
    pick("a4");
    a4.addEventListener("click", function () { pick("a4"); });
    a5.addEventListener("click", function () { pick("a5"); });
    const print = el("button", { type: "button", class: "fill-quick-chip print-btn", id: opts.id }, "Print");
    print.addEventListener("click", function () {
      const text = opts.text ? opts.text() : "";
      if (!text || !window.__phase5 || !window.__phase5.print) return;
      window.__phase5.print({ title: opts.title, text: text, size: size });
    });
    row.appendChild(a4);
    row.appendChild(a5);
    row.appendChild(print);
  }

  function mount(ctx) {
    const api = tools();
    if (!api) return {};
    let activeIndex = 0;
    let lastHits = [];
    let dengueTab = "triage";
    let dermTab = "steroid";
    let diseaseQuery = "";
    let diseaseTiming = "all";
    const dengueState = { signs: {}, platelets: "", hctRise: "", risk: false, weight: "" };
    const ftuState = { areas: {}, days: "7", freq: "od", who: "adult" };

    function ensureShell() {
      HIDDEN_IDS.forEach(function (id) {
        const node = document.getElementById(id);
        if (!node) return;
        node.classList.add("hub-source");
        node.tabIndex = -1;
        node.setAttribute("aria-hidden", "true");
      });
      const anchor = document.getElementById("fillSnippetRow");
      if (anchor && !document.getElementById("fillHubRow")) {
        const row = el("div", { id: "fillHubRow", class: "fill-quick-row fill-hub-row" });
        row.appendChild(el("button", { type: "button", id: "toolsHubBtn", class: "fill-quick-chip" }, "Tools"));
        row.appendChild(el("div", { id: "pinChips", class: "pin-chips" }));
        anchor.insertAdjacentElement("afterend", row);
      }
      if (!document.getElementById("commandPalette")) {
        const palette = el("div", {
          id: "commandPalette",
          class: "command-palette",
          hidden: "",
          role: "dialog",
          "aria-modal": "true",
          "aria-label": "Jump",
        });
        const bar = el("div", { class: "command-bar" });
        bar.appendChild(el("input", {
          id: "commandInput",
          type: "search",
          placeholder: "Templates and tools",
          autocomplete: "off",
          spellcheck: "false",
          autocorrect: "off",
          "aria-label": "Search templates and tools",
          "aria-controls": "commandList",
          "aria-autocomplete": "list",
        }));
        bar.appendChild(el("button", { type: "button", id: "commandClose", class: "fill-quick-chip" }, "Close"));
        palette.appendChild(bar);
        palette.appendChild(el("div", { id: "commandList", class: "command-list", role: "listbox" }));
        (document.getElementById("app") || document.body).appendChild(palette);
        hide(palette, true);
      }
    }

    function markDrawer(kind) {
      const drawer = document.getElementById("toolDrawer");
      if (drawer) drawer.dataset.tool = kind || "";
    }

    function openDrawer(paint, kind) {
      const drawer = document.getElementById("toolDrawer");
      const body = document.getElementById("toolDrawerBody");
      const title = document.getElementById("toolDrawerTitle");
      if (!drawer || !body || !title) return;
      if (window.__phase2 && window.__phase2.closeAudit) window.__phase2.closeAudit();
      hide(drawer, false);
      markDrawer(kind);
      body.replaceChildren();
      paint(body, title);
      const close = document.getElementById("toolDrawerClose");
      if (close) close.onclick = function () {
        hide(drawer, true);
        markDrawer("");
      };
      const undo = document.getElementById("drawerUndo");
      if (undo) undo.onclick = function () {
        if (window.__phase2 && window.__phase2.undoInsert) window.__phase2.undoInsert();
      };
    }

    function insertLine(text) {
      if (!ctx.noteOpen || !ctx.noteOpen()) return { ok: false, error: "Open a note to insert this line." };
      const plan = window.Phase4Tools && window.Phase4Tools.insertIntoPlan;
      if (!plan) return { ok: false, error: "Could not update the note." };
      const next = plan(ctx.getNote(), text);
      if (next === ctx.getNote()) return { ok: false, error: "Already in the note." };
      if (window.__phase2 && window.__phase2.commitNote) window.__phase2.commitNote(next);
      else if (ctx.setNote) ctx.setNote(next);
      return { ok: true };
    }

    function currentPins() {
      const store = pins();
      if (!store) return [];
      const allow = {};
      api.TOOLS.forEach(function (item) { if (item.pinnable) allow[item.id] = true; });
      return store.readPins(localStorage).filter(function (id) { return allow[id]; }).slice(0, 4);
    }

    function toolById(id) {
      return api.TOOLS.filter(function (item) { return item.id === id; })[0] || null;
    }

    function renderPins() {
      const host = document.getElementById("pinChips");
      if (!host) return;
      host.replaceChildren();
      currentPins().forEach(function (id) {
        const item = toolById(id);
        if (!item) return;
        const button = el("button", { type: "button", class: "fill-quick-chip pin-chip", id: "pinChip-" + id }, item.short);
        button.addEventListener("click", function () { runAction(item.action); });
        host.appendChild(button);
      });
    }

    function togglePin(id) {
      const store = pins();
      if (!store) return { ok: false, error: "Could not save pins on this device." };
      const now = currentPins();
      let next;
      if (now.indexOf(id) !== -1) next = now.filter(function (item) { return item !== id; });
      else if (now.length >= 4) return { ok: false, error: "Four pins already. Unpin one first." };
      else next = now.concat([id]);
      if (!store.writePins(localStorage, next)) return { ok: false, error: "Could not save pins on this device." };
      renderPins();
      return { ok: true };
    }

    function runAction(action) {
      const phase2 = window.__phase2;
      const phase3 = window.__phase3;
      const phase4 = window.__phase4;
      if (action !== "hub") markDrawer(action);
      if (action === "paeds" && phase2 && phase2.openDose) phase2.openDose();
      else if (action.indexOf("score:") === 0 && phase2 && phase2.openScore) phase2.openScore(action.slice(6));
      else if (action === "referral" && phase2 && phase2.openLetter) phase2.openLetter();
      else if (action === "audit" && phase2 && phase2.openAudit) phase2.openAudit();
      else if (action === "chronic" && phase3 && phase3.openChronic) phase3.openChronic();
      else if (action === "patient" && phase3 && phase3.openPatient) phase3.openPatient();
      else if (action.indexOf("ref:") === 0 && phase3 && phase3.openRef) phase3.openRef(action.slice(4));
      else if (action === "vaccines" && phase4 && phase4.openTool) phase4.openTool("vaccines");
      else if (action === "certs" && phase4 && phase4.openTool) phase4.openTool("certs");
      else if (action === "edd" && phase4 && phase4.openTool) phase4.openTool("edd");
      else if (action === "convert" && phase4 && phase4.openTool) phase4.openTool("convert");
      else if (action === "save" && phase4 && phase4.openTool) phase4.openTool("save");
      else if (action === "renal" || action === "labs" || action === "wound" || action === "escalate" || action === "theme") {
        if (window.__phase6 && window.__phase6.open) window.__phase6.open(action);
      }
      else if (action === "cv" || action === "resp" || action === "wh" || action === "macros" || action === "density" || action === "shortcuts") {
        if (window.__phase7 && window.__phase7.open) window.__phase7.open(action);
      }
      else if (action === "dengue") openDengue();
      else if (action === "derm") openDerm();
      else if (action === "bundles") showBundles();
      else if (action === "hub") openHub();
    }

    function showBundles() {
      const drawer = document.getElementById("toolDrawer");
      hide(drawer, true);
      markDrawer("");
      if (window.__phase2 && window.__phase2.closeAudit) window.__phase2.closeAudit();
      if (ctx.showList) ctx.showList();
      const strip = document.getElementById("bundleStrip");
      if (strip && strip.scrollIntoView) {
        try { strip.scrollIntoView({ block: "nearest" }); } catch (err) { /* old browsers */ }
      }
    }

    function tabRow(specs, current, onPick, name) {
      const row = el("div", { class: "fill-quick-row", role: "tablist" });
      specs.forEach(function (spec) {
        const button = el("button", { type: "button", class: "fill-quick-chip", role: "tab" }, spec[1]);
        button.setAttribute("data-" + name + "-tab", spec[0]);
        button.setAttribute("aria-pressed", spec[0] === current ? "true" : "false");
        button.addEventListener("click", function () { onPick(spec[0]); });
        row.appendChild(button);
      });
      return row;
    }

    function bullets(lines) {
      const list = el("ul", { class: "phase5-list" });
      lines.forEach(function (line) { list.appendChild(el("li", null, line)); });
      return list;
    }

    function paintDengueTriage(body) {
      body.appendChild(el("h3", { class: "dose-name" }, "Warning signs"));
      api.WARNING_SIGNS.forEach(function (sign) {
        const label = el("label", { class: "tool-check" });
        const input = el("input", { type: "checkbox", id: "dengue-sign-" + sign.id });
        input.checked = !!dengueState.signs[sign.id];
        input.addEventListener("change", function () {
          dengueState.signs[sign.id] = input.checked;
          paintDengueResult();
        });
        label.appendChild(input);
        label.appendChild(el("span", { class: "tool-check-text" }, sign.label));
        body.appendChild(label);
      });
      const grid = el("div", { class: "chronic-grid" });
      const plt = field("denguePlt", "Platelets", dengueState.platelets, "e.g. 40");
      const hct = field("dengueHct", "Hct rise %", dengueState.hctRise, "e.g. 20");
      plt.input.addEventListener("input", function () { dengueState.platelets = plt.input.value; paintDengueResult(); });
      hct.input.addEventListener("input", function () { dengueState.hctRise = hct.input.value; paintDengueResult(); });
      grid.appendChild(plt.wrap);
      grid.appendChild(hct.wrap);
      body.appendChild(grid);
      const risk = el("button", { type: "button", class: "fill-quick-chip", id: "dengueRisk" }, "Pregnancy / older / comorbid / lives alone");
      risk.setAttribute("aria-pressed", dengueState.risk ? "true" : "false");
      risk.addEventListener("click", function () {
        dengueState.risk = !dengueState.risk;
        risk.setAttribute("aria-pressed", dengueState.risk ? "true" : "false");
        paintDengueResult();
      });
      body.appendChild(risk);
      body.appendChild(el("p", { id: "dengueResult", class: "tool-result" }, ""));
      body.appendChild(el("h3", { class: "ref-band" }, "Refer to A&E"));
      body.appendChild(bullets(api.AE_CRITERIA));
      body.appendChild(el("h3", { class: "ref-band" }, "Outpatient follow-up"));
      body.appendChild(bullets(api.FOLLOW_UP));
      const insert = el("button", { type: "button", id: "dengueInsert", class: "tool-insert" }, "Insert dengue safety-net");
      const msg = el("p", { id: "dengueMsg", class: "tool-note" }, "");
      insert.addEventListener("click", function () {
        const result = insertLine(api.DENGUE_NET);
        msg.textContent = result.ok ? "Added to the plan. Undo is at the top." : result.error;
      });
      body.appendChild(insert);
      body.appendChild(msg);
      paintDengueResult();
    }

    function paintDengueResult() {
      const host = document.getElementById("dengueResult");
      if (!host) return;
      const count = api.WARNING_SIGNS.filter(function (sign) { return dengueState.signs[sign.id]; }).length;
      const call = api.dengueDisposition({
        warningCount: count,
        platelets: dengueState.platelets,
        hctRise: dengueState.hctRise,
        risk: dengueState.risk,
      });
      host.textContent = call.refer
        ? "Refer to A&E (" + call.reasons.join(", ") + ")."
        : (count ? count + " warning signs." : "No A&E flag from the boxes yet.");
    }

    function paintEmergency(body) {
      body.appendChild(el("h3", { class: "dose-name" }, "Anaphylaxis"));
      body.appendChild(el("p", { class: "tool-note" }, "IM adrenaline 1:1000 (1 mg/mL), 0.01 mL/kg, max 0.5 mL. Anterolateral thigh. Repeat every 5–15 min."));
      api.ADRENALINE_BANDS.forEach(function (band) {
        const row = el("div", { class: "dose-prep" });
        row.appendChild(el("span", null, band.label));
        row.appendChild(el("strong", null, band.ml + " mL"));
        body.appendChild(row);
      });
      const weight = field("adrenalineWeight", "Weight (kg)", dengueState.weight, "e.g. 18");
      weight.input.addEventListener("input", function () {
        dengueState.weight = weight.input.value;
        paintWeightDoses();
      });
      body.appendChild(weight.wrap);
      body.appendChild(el("p", { id: "adrenalineResult", class: "tool-note" }, ""));
      body.appendChild(el("h3", { class: "ref-band" }, "Acute asthma"));
      body.appendChild(bullets([api.ASTHMA.bronchodilator, api.ASTHMA.steroid, api.ASTHMA.refer]));
      body.appendChild(el("p", { id: "prednisoloneResult", class: "tool-note" }, ""));
      api.EMERGENCY_995.forEach(function (card) {
        const box = el("section", { class: "ref-card" });
        box.appendChild(el("h3", { class: "dose-name" }, card.title));
        box.appendChild(bullets(card.points));
        body.appendChild(box);
      });
      paintWeightDoses();
    }

    function paintWeightDoses() {
      const adr = document.getElementById("adrenalineResult");
      const pred = document.getElementById("prednisoloneResult");
      const dose = api.adrenaline(dengueState.weight);
      const ster = api.prednisolone(dengueState.weight);
      if (adr) {
        adr.textContent = dose.ok
          ? dose.text
          : "Enter a weight for the mL dose. The age table is the quick pick.";
      }
      if (pred) pred.textContent = ster.ok ? ster.text : "";
    }

    function paintNotify(body, rerender) {
      body.appendChild(el("p", { class: "tool-note" }, "Memory aid. Notify through MOH CDLENS on form MD131. This list does not send anything."));
      const filter = el("input", {
        id: "diseaseFilter",
        class: "tool-input",
        type: "search",
        placeholder: "Filter, e.g. dengue, measles, TB",
        "aria-label": "Filter notifiable diseases",
        spellcheck: "false",
        autocomplete: "off",
      });
      filter.value = diseaseQuery;
      filter.addEventListener("input", function () {
        diseaseQuery = filter.value;
        paintDiseaseList();
      });
      body.appendChild(filter);
      body.appendChild(tabRow([
        ["all", "All"],
        ["soon", "Immediate / 24h"],
        ["72h", "72h"],
      ], diseaseTiming, function (id) {
        diseaseTiming = id;
        rerender();
      }, "disease"));
      body.appendChild(el("div", { id: "diseaseList" }));
      paintDiseaseList();
    }

    function paintDiseaseList() {
      const host = document.getElementById("diseaseList");
      if (!host) return;
      host.replaceChildren();
      const rows = api.filterDiseases(diseaseQuery, diseaseTiming);
      if (!rows.length) {
        host.appendChild(el("p", { class: "tool-note" }, "Nothing matches."));
        return;
      }
      const labels = { immediate: "Immediate", "24h": "Within 24 hours", "72h": "Within 72 hours" };
      let timing = "";
      rows.forEach(function (row) {
        if (row.timing !== timing) {
          timing = row.timing;
          host.appendChild(el("h3", { class: "ref-band" }, labels[timing] || timing));
        }
        const card = el("section", { class: "ref-card" });
        card.appendChild(el("h3", { class: "dose-name" }, row.name));
        host.appendChild(card);
      });
    }

    function paintDengue(body, title) {
      title.textContent = "Dengue / Acute";
      body.replaceChildren();
      body.appendChild(el("p", { class: "tool-note" }, "Offline. Nothing here is saved."));
      body.appendChild(tabRow([
        ["triage", "Dengue"],
        ["emergency", "Emergency"],
        ["notify", "MD131"],
      ], dengueTab, function (id) {
        dengueTab = id;
        paintDengue(body, title);
      }, "dengue"));
      if (dengueTab === "emergency") paintEmergency(body);
      else if (dengueTab === "notify") paintNotify(body, function () { paintDengue(body, title); });
      else paintDengueTriage(body);
    }

    function openDengue() { openDrawer(paintDengue, "dengue"); }

    function paintFtu(body) {
      body.appendChild(el("h3", { class: "dose-name" }, "Fingertip units"));
      body.appendChild(el("p", { class: "tool-note" }, "Tick each area once. One arm is one side. Child amounts are half an adult FTU, infant amounts a quarter. 1 adult FTU ≈ 0.5 g."));
      api.FTU_AREAS.forEach(function (area) {
        const label = el("label", { class: "tool-check" });
        const input = el("input", { type: "checkbox", id: "ftu-" + area.id });
        input.checked = !!ftuState.areas[area.id];
        input.addEventListener("change", function () {
          ftuState.areas[area.id] = input.checked;
          paintFtuResult();
        });
        label.appendChild(input);
        label.appendChild(el("span", { class: "tool-check-text" }, area.label + " · " + area.ftu + " FTU"));
        body.appendChild(label);
      });
      const days = field("ftuDays", "Days", ftuState.days, "7");
      days.input.addEventListener("input", function () { ftuState.days = days.input.value; paintFtuResult(); });
      body.appendChild(days.wrap);
      body.appendChild(choiceRow("ftuFreq", [["od", "OD"], ["bd", "BD"]], ftuState.freq, function (id) {
        ftuState.freq = id;
        paintFtuResult();
      }));
      body.appendChild(choiceRow("ftuWho", [["adult", "Adult"], ["child", "Child"], ["infant", "Infant"]], ftuState.who, function (id) {
        ftuState.who = id;
        paintFtuResult();
      }));
      body.appendChild(el("p", { id: "ftuResult", class: "tool-result" }, ""));
      paintFtuResult();
    }

    function paintFtuResult() {
      const host = document.getElementById("ftuResult");
      if (!host) return;
      const ids = Object.keys(ftuState.areas).filter(function (id) { return ftuState.areas[id]; });
      const result = api.ftu({ areas: ids, days: ftuState.days, freq: ftuState.freq, who: ftuState.who });
      host.textContent = result.ok ? result.text : result.error;
    }

    function choiceRow(name, specs, current, onPick) {
      const row = el("div", { class: "fill-quick-row", id: name });
      specs.forEach(function (spec) {
        const button = el("button", { type: "button", class: "fill-quick-chip" }, spec[1]);
        button.dataset.value = spec[0];
        button.setAttribute("aria-pressed", spec[0] === current ? "true" : "false");
        button.addEventListener("click", function () {
          row.querySelectorAll("button").forEach(function (node) {
            node.setAttribute("aria-pressed", node === button ? "true" : "false");
          });
          onPick(spec[0]);
        });
        row.appendChild(button);
      });
      return row;
    }

    function paintDerm(body, title) {
      title.textContent = "Derm / Eye / Ear";
      body.replaceChildren();
      body.appendChild(el("p", { class: "tool-note" }, "Offline GP reminder. Nothing here is saved."));
      body.appendChild(tabRow([
        ["steroid", "Steroid"],
        ["eye", "Eye"],
        ["ear", "Ear"],
      ], dermTab, function (id) {
        dermTab = id;
        paintDerm(body, title);
      }, "derm"));
      if (dermTab === "eye") paintEye(body);
      else if (dermTab === "ear") paintEar(body);
      else paintSteroid(body);
    }

    function paintSteroid(body) {
      api.STEROID_LADDER.forEach(function (step) {
        const card = el("section", { class: "ref-card" });
        card.appendChild(el("h3", { class: "dose-name" }, step.potency));
        card.appendChild(el("p", { class: "tool-note" }, step.drugs.join(" · ")));
        card.appendChild(el("p", { class: "tool-note" }, step.sites));
        body.appendChild(card);
      });
      paintFtu(body);
      const insert = el("button", { type: "button", id: "dermInsert", class: "tool-insert" }, "Insert derm counselling");
      const msg = el("p", { id: "dermMsg", class: "tool-note" }, "");
      insert.addEventListener("click", function () {
        const result = insertLine(api.DERM_COUNSEL);
        msg.textContent = result.ok ? "Added to the plan. Undo is at the top." : result.error;
      });
      body.appendChild(insert);
      body.appendChild(msg);
    }

    function paintEye(body) {
      body.appendChild(el("h3", { class: "dose-name" }, "Red flags — urgent ophthalmology or A&E"));
      body.appendChild(bullets(api.EYE_RED_FLAGS));
      body.appendChild(el("p", { class: "dose-caution" }, api.EYE_STEROID_WARNING));
      body.appendChild(el("h3", { class: "ref-band" }, "Common GP drops"));
      api.EYE_DROPS.forEach(function (drop) {
        const card = el("section", { class: "ref-card" });
        card.appendChild(el("h3", { class: "dose-name" }, drop.label));
        card.appendChild(el("p", { class: "tool-note" }, drop.detail));
        body.appendChild(card);
      });
    }

    function paintEar(body) {
      body.appendChild(el("h3", { class: "dose-name" }, "If the drum is perforated or cannot be seen"));
      body.appendChild(el("p", { class: "tool-note" }, "Fluoroquinolone drops are the safe choice."));
      body.appendChild(bullets(api.EAR_SAFE));
      body.appendChild(el("p", { class: "dose-caution" }, "Avoid aminoglycoside drops. They are ototoxic if they reach the middle ear: " + api.EAR_AVOID.join(", ") + "."));
      body.appendChild(el("h3", { class: "ref-band" }, "Wax"));
      body.appendChild(el("p", { class: "tool-note" }, api.EAR_WAX));
      body.appendChild(el("h3", { class: "ref-band" }, "Refer"));
      body.appendChild(bullets(api.EAR_RED_FLAGS));
    }

    function openDerm() { openDrawer(paintDerm, "derm"); }

    function paintHub(body, title, notice) {
      title.textContent = "Tools";
      body.replaceChildren();
      body.appendChild(el("p", { class: "tool-note" }, "On this device only. Pin up to four. They stay on the note."));
      body.appendChild(el("p", { id: "hubPinMsg", class: "tool-note" }, notice || ""));
      ["Calculators", "Note", "Reference", "Library"].forEach(function (group) {
        const rows = api.TOOLS.filter(function (item) { return item.hub && item.group === group; });
        if (!rows.length) return;
        body.appendChild(el("div", { class: "phase4-group" }, group));
        rows.forEach(function (item) {
          const line = el("div", { class: "hub-item" });
          const open = el("button", { type: "button", class: "hub-open", id: "hub-" + item.id }, item.label);
          open.addEventListener("click", function () { runAction(item.action); });
          const pinned = currentPins().indexOf(item.id) !== -1;
          const star = el("button", { type: "button", class: "fill-quick-chip pin-star", id: "pinToggle-" + item.id }, "Pin");
          star.setAttribute("aria-pressed", pinned ? "true" : "false");
          star.setAttribute("aria-label", (pinned ? "Unpin " : "Pin ") + item.label);
          star.addEventListener("click", function () {
            const result = togglePin(item.id);
            paintHub(body, title, result.ok ? "" : result.error);
          });
          line.appendChild(open);
          line.appendChild(star);
          body.appendChild(line);
        });
      });
    }

    function openHub() { openDrawer(function (body, title) { paintHub(body, title, ""); }, "hub"); }

    function field(id, label, value, placeholder) {
      const wrap = el("label", { class: "chronic-field" });
      wrap.appendChild(el("span", { class: "tool-note" }, label));
      const input = el("input", {
        id: id,
        class: "tool-input",
        type: "text",
        inputmode: "decimal",
        placeholder: placeholder,
        "aria-label": label,
        spellcheck: "false",
        autocomplete: "off",
      });
      input.value = value || "";
      wrap.appendChild(input);
      return { wrap: wrap, input: input };
    }

    function paletteOpen() {
      const node = document.getElementById("commandPalette");
      return !!(node && !node.hidden);
    }

    function renderPalette() {
      const input = document.getElementById("commandInput");
      const list = document.getElementById("commandList");
      if (!input || !list) return;
      const speed = ctx.speedApi ? ctx.speedApi() : null;
      const templates = ctx.getTemplates ? ctx.getTemplates() : [];
      lastHits = api.searchPalette(input.value, templates, speed);
      if (activeIndex >= lastHits.length) activeIndex = 0;
      if (activeIndex < 0) activeIndex = 0;
      list.replaceChildren();
      if (!lastHits.length) {
        list.appendChild(el("p", { class: "tool-note" }, "Nothing matches."));
        input.removeAttribute("aria-activedescendant");
        return;
      }
      const typed = input.value.trim();
      let group = "";
      lastHits.forEach(function (hit, index) {
        if (!typed && hit.group !== group) {
          group = hit.group;
          list.appendChild(el("div", { class: "phase4-group" }, group));
        }
        const button = el("button", {
          type: "button",
          class: "command-item" + (index === activeIndex ? " is-active" : ""),
          role: "option",
          id: "commandOpt" + index,
        });
        button.setAttribute("aria-selected", index === activeIndex ? "true" : "false");
        button.appendChild(el("span", { class: "command-kind" }, hit.kind === "template" ? "Template" : "Tool"));
        const label = el("span", { class: "command-label" });
        if (typed && speed && speed.highlightHtml) label.innerHTML = speed.highlightHtml(hit.label, input.value);
        else label.textContent = hit.label;
        button.appendChild(label);
        button.appendChild(el("span", { class: "command-meta" }, hit.meta));
        button.addEventListener("click", function () { choose(hit); });
        list.appendChild(button);
      });
      input.setAttribute("aria-activedescendant", "commandOpt" + activeIndex);
      const active = document.getElementById("commandOpt" + activeIndex);
      if (active && active.scrollIntoView) {
        try { active.scrollIntoView({ block: "nearest" }); } catch (err) { /* old browsers */ }
      }
    }

    function choose(hit) {
      closePalette();
      if (!hit) return;
      if (hit.kind === "template") {
        if (ctx.openTemplate) ctx.openTemplate(hit.template);
        return;
      }
      if (hit.tool) runAction(hit.tool.action);
    }

    function openPalette() {
      ensureShell();
      const node = document.getElementById("commandPalette");
      const input = document.getElementById("commandInput");
      hide(node, false);
      activeIndex = 0;
      if (input) {
        input.value = "";
        renderPalette();
        input.focus();
      }
    }

    function closePalette() {
      hide(document.getElementById("commandPalette"), true);
      const jump = document.getElementById("jumpBtn");
      if (jump && document.activeElement && document.activeElement.id === "commandInput") jump.focus();
    }

    function togglePalette() {
      if (paletteOpen()) closePalette();
      else openPalette();
    }

    function paintPrintRoot(formatted) {
      let root = document.getElementById("printRoot");
      if (!root) {
        root = el("div", { id: "printRoot", class: "print-root" });
        document.body.appendChild(root);
      }
      root.className = "print-root " + (formatted.size === "a5" ? "a5" : "a4");
      root.replaceChildren();
      root.appendChild(el("h1", { class: "print-title" }, formatted.title));
      root.appendChild(el("pre", { class: "print-body" }, formatted.text));
    }

    function printDoc(opts) {
      const formatted = api.formatPrint(opts || {});
      if (!formatted.text) return formatted;
      paintPrintRoot(formatted);
      const rootEl = document.documentElement;
      rootEl.classList.add("print-ready");
      rootEl.classList.toggle("print-a5", formatted.size === "a5");
      rootEl.classList.toggle("print-preview", !!(opts && opts.preview));
      if (!(opts && opts.preview) && typeof window.print === "function") window.print();
      return formatted;
    }

    function clearPrint() {
      document.documentElement.classList.remove("print-ready", "print-preview", "print-a5");
    }

    function refreshPins() {
      renderPins();
      const drawer = document.getElementById("toolDrawer");
      const body = document.getElementById("toolDrawerBody");
      const title = document.getElementById("toolDrawerTitle");
      if (drawer && !drawer.hidden && drawer.dataset.tool === "hub" && body && title) paintHub(body, title, "");
    }

    function demo(kind) {
      if (kind === "palette") { openPalette(); return; }
      if (kind === "dengue" || kind === "emergency" || kind === "notify") {
        dengueTab = kind === "emergency" ? "emergency" : kind === "notify" ? "notify" : "triage";
        openDengue();
        return;
      }
      if (kind === "derm" || kind === "eye" || kind === "ear") {
        dermTab = kind === "eye" || kind === "ear" ? kind : "steroid";
        if (dermTab === "steroid") {
          ftuState.areas.face = true;
          ftuState.days = "7";
          ftuState.freq = "od";
          ftuState.who = "adult";
        }
        openDerm();
        return;
      }
      if (kind === "hub") { openHub(); return; }
      if (kind === "print") {
        printDoc({
          title: "Referral",
          text: "Please review this fictional example.\nNo patient is named.",
          size: "a4",
          preview: true,
        });
      }
    }

    ensureShell();
    renderPins();
    const jump = document.getElementById("jumpBtn");
    if (jump) jump.addEventListener("click", togglePalette);
    const hubBtn = document.getElementById("toolsHubBtn");
    if (hubBtn) hubBtn.addEventListener("click", openHub);
    const palette = document.getElementById("commandPalette");
    const input = document.getElementById("commandInput");
    const closeBtn = document.getElementById("commandClose");
    if (input) input.addEventListener("input", function () { activeIndex = 0; renderPalette(); });
    if (closeBtn) closeBtn.addEventListener("click", closePalette);
    if (palette) {
      palette.addEventListener("keydown", function (e) {
        if (!paletteOpen()) return;
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          e.stopPropagation();
          if (!lastHits.length) return;
          const delta = e.key === "ArrowDown" ? 1 : -1;
          activeIndex = (activeIndex + delta + lastHits.length) % lastHits.length;
          renderPalette();
          return;
        }
        if (e.key === "Enter" && e.target && e.target.id === "commandInput") {
          e.preventDefault();
          e.stopPropagation();
          if (lastHits[activeIndex]) choose(lastHits[activeIndex]);
          return;
        }
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          closePalette();
        }
      });
    }
    window.addEventListener("afterprint", function () {
      if (document.documentElement.classList.contains("print-preview")) return;
      document.documentElement.classList.remove("print-ready", "print-a5");
    });
    const phase2 = window.__phase2;
    if (phase2 && !phase2.__phase5Wrapped) {
      const prev = phase2.closeTop;
      phase2.closeTop = function () {
        if (paletteOpen()) {
          closePalette();
          return true;
        }
        return prev ? prev() : false;
      };
      phase2.__phase5Wrapped = true;
    }

    return {
      toggle: togglePalette,
      open: openPalette,
      close: closePalette,
      print: printDoc,
      clearPrint: clearPrint,
      refreshPins: refreshPins,
      demo: demo,
    };
  }

  return { mount: mount, addPrintControl: addPrintControl };
});
