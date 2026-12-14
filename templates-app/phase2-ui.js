// Fill-note tools that stay inside templates-app (and therefore inside
// clinic's iframe): paeds dosing, scores, snippets, referral text, and
// the audit list. Drawers use position:fixed in this document only, so
// they cannot cover clinic's tab bar or the parent float tracker.
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Phase2Ui = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  function el(tag, attrs, text) {
    const node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach((key) => {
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

  function tools() { return window.ConsultTools; }
  function doses() { return window.PaedsDose; }
  function scores() { return window.ClinicalScores; }

  function ensureShell() {
    const panel = document.getElementById("fillPanel");
    const snippetRow = document.getElementById("fillSnippetRow");
    if (snippetRow && !document.getElementById("fillCalcRow")) {
      const row = el("div", { id: "fillCalcRow", class: "fill-quick-row" });
      row.appendChild(el("button", { type: "button", id: "paedsDoseBtn", class: "fill-quick-chip" }, "Paeds dose"));
      row.appendChild(el("button", { type: "button", id: "scoresBtn", class: "fill-quick-chip" }, "Scores"));
      row.appendChild(el("button", { type: "button", id: "referralBtn", class: "fill-quick-chip" }, "Referral / Memo"));
      row.appendChild(el("button", { type: "button", id: "fillInsertUndo", class: "fill-quick-chip", hidden: "" }, "Undo insert"));
      snippetRow.insertAdjacentElement("afterend", row);
      hide(document.getElementById("fillInsertUndo"), true);
    }
    if (snippetRow && !document.getElementById("snippetManager")) {
      const box = el("div", { id: "snippetManager", class: "snippet-manager", hidden: "" });
      snippetRow.insertAdjacentElement("afterend", box);
      hide(box, true);
    }
    const host = document.getElementById("app") || document.body;
    if (host && !document.getElementById("toolDrawer")) {
      const drawer = el("div", { id: "toolDrawer", class: "tool-drawer", hidden: "", role: "dialog", "aria-modal": "true", "aria-labelledby": "toolDrawerTitle" });
      const bar = el("div", { class: "tool-drawer-bar" });
      bar.appendChild(el("h2", { id: "toolDrawerTitle", class: "tool-drawer-title" }, ""));
      const actions = el("div", { class: "tool-drawer-actions" });
      actions.appendChild(el("button", { type: "button", id: "drawerUndo", class: "fill-quick-chip", hidden: "" }, "Undo"));
      actions.appendChild(el("button", { type: "button", id: "toolDrawerClose", class: "fill-quick-chip" }, "Close"));
      bar.appendChild(actions);
      drawer.appendChild(bar);
      drawer.appendChild(el("div", { id: "toolDrawerBody", class: "tool-drawer-body" }));
      host.appendChild(drawer);
      hide(drawer, true);
      hide(document.getElementById("drawerUndo"), true);
    }
    const copyRow = document.querySelector(".fill-panel-copy");
    if (copyRow && !document.getElementById("fillCopyWcBtn")) {
      const wc = el("button", { type: "button", id: "fillCopyWcBtn", class: "fill-job-btn", hidden: "" }, "Copy + WC meds");
      const wcNo = el("button", { type: "button", id: "fillCopyWcNomedsBtn", class: "fill-job-btn", hidden: "" }, "Copy + WC no meds");
      const fhg = el("button", { type: "button", id: "fillCopyFhgBtn", class: "fill-job-btn", hidden: "" }, "Copy + FHG");
      copyRow.appendChild(wc);
      copyRow.appendChild(wcNo);
      copyRow.appendChild(fhg);
      hide(wc, true);
      hide(wcNo, true);
      hide(fhg, true);
    }
    if (panel && !document.getElementById("fillToast")) {
      const toast = el("div", { id: "fillToast", class: "fill-toast", hidden: "", role: "status" });
      toast.appendChild(el("span", { id: "fillToastText" }, ""));
      toast.appendChild(el("button", { type: "button", id: "fillToastUndo", class: "fill-quick-chip" }, "Undo"));
      const copy = panel.querySelector(".fill-panel-copy");
      if (copy) panel.insertBefore(toast, copy);
      else panel.appendChild(toast);
      hide(toast, true);
    }
    const app = document.getElementById("app");
    if (app && !document.getElementById("auditView")) {
      const view = el("div", { id: "auditView", class: "tool-drawer", hidden: "", role: "dialog", "aria-modal": "true" });
      const bar = el("div", { class: "tool-drawer-bar" });
      bar.appendChild(el("h2", { class: "tool-drawer-title" }, "Template health"));
      bar.appendChild(el("button", { type: "button", id: "auditClose", class: "fill-quick-chip" }, "Close"));
      view.appendChild(bar);
      view.appendChild(el("div", { id: "auditBody", class: "tool-drawer-body" }));
      app.appendChild(view);
      hide(view, true);
    }
    const meta = document.getElementById("listMeta");
    if (meta && !document.getElementById("auditBtn")) {
      const btn = el("button", { type: "button", id: "auditBtn", class: "audit-btn" }, "Audit");
      if (meta.parentNode) meta.parentNode.insertBefore(btn, meta.nextSibling);
    }
  }

  function mount(ctx) {
    ensureShell();
    const lineStack = [];
    const tallyStack = [];
    let tallyTimer = 0;
    let editingSnippet = "";

    function lineUndoVisible() {
      hide(document.getElementById("fillInsertUndo"), lineStack.length === 0);
      hide(document.getElementById("drawerUndo"), lineStack.length === 0);
    }

    function commitNote(next) {
      const note = ctx.getNote();
      if (next === note) return false;
      lineStack.push(note);
      ctx.setNote(next);
      lineUndoVisible();
      return true;
    }

    function insertLine(line) {
      const speed = ctx.speedApi();
      const note = ctx.getNote();
      const next = speed ? speed.insertSnippet(note, line) : ((note ? note.replace(/\s+$/, "") + "\n" : "") + line);
      return commitNote(next);
    }

    function undoInsert() {
      if (!lineStack.length) return false;
      ctx.setNote(lineStack.pop());
      lineUndoVisible();
      return true;
    }

    function readCustom() {
      const api = tools();
      if (!api) return [];
      try { return api.readSnippets(localStorage.getItem(api.SNIPPET_KEY)); }
      catch (err) { return []; }
    }

    function storeCustom(list) {
      const api = tools();
      if (!api) return;
      localStorage.setItem(api.SNIPPET_KEY, api.writeSnippets(list));
    }

    function renderSnippets() {
      const row = document.getElementById("fillSnippetRow");
      const speed = ctx.speedApi();
      const api = tools();
      if (!row || !speed || !api) return;
      row.replaceChildren();
      speed.SNIPPETS.forEach((snippet) => row.appendChild(chip(snippet.label, snippet.text)));
      readCustom().forEach((snippet) => row.appendChild(chip(snippet.label, snippet.text)));
      const add = el("button", { type: "button", class: "fill-quick-chip", id: "snippetAddBtn", "aria-label": "Add a snippet" }, "+");
      const manage = el("button", { type: "button", class: "fill-quick-chip", id: "snippetManageBtn" }, "Manage");
      add.addEventListener("click", () => openManager(""));
      manage.addEventListener("click", () => openManager(""));
      row.appendChild(add);
      row.appendChild(manage);
    }

    function chip(label, text) {
      const button = el("button", { type: "button", class: "fill-quick-chip" }, label);
      button.setAttribute("aria-pressed", ctx.snippetOn(text) ? "true" : "false");
      button.addEventListener("click", () => ctx.toggleSnippet(text));
      return button;
    }

    function openManager(id) {
      const box = document.getElementById("snippetManager");
      const api = tools();
      if (!box || !api) return;
      editingSnippet = id || "";
      hide(box, false);
      box.replaceChildren();
      const list = readCustom();
      if (!list.length) box.appendChild(el("p", { class: "tool-note" }, "No personal snippets yet. The five built-in ones stay."));
      list.forEach((snippet) => {
        const row = el("div", { class: "snippet-row" });
        row.appendChild(el("span", { class: "snippet-label" }, snippet.label));
        const edit = el("button", { type: "button", class: "fill-quick-chip" }, "Edit");
        const del = el("button", { type: "button", class: "fill-quick-chip" }, "Delete");
        edit.addEventListener("click", () => openManager(snippet.id));
        del.addEventListener("click", () => {
          ctx.forgetSnippet(snippet.text);
          storeCustom(api.deleteSnippet(list, snippet.id));
          renderSnippets();
          openManager("");
        });
        row.appendChild(edit);
        row.appendChild(del);
        box.appendChild(row);
      });
      const current = list.find((s) => s.id === editingSnippet);
      const label = el("input", { id: "snippetLabel", type: "text", maxlength: "32", placeholder: "Label", "aria-label": "Snippet label" });
      const text = el("textarea", { id: "snippetText", rows: "2", maxlength: "500", placeholder: "Text inserted into the note", "aria-label": "Snippet text" });
      if (current) {
        label.value = current.label;
        text.value = current.text;
      }
      const save = el("button", { type: "button", class: "tool-insert" }, current ? "Update" : "Save snippet");
      const restore = el("button", { type: "button", class: "fill-quick-chip" }, "Restore defaults");
      const msg = el("p", { class: "tool-note", id: "snippetMsg" }, "");
      save.addEventListener("click", () => {
        const result = current
          ? api.updateSnippet(readCustom(), current.id, { label: label.value, text: text.value })
          : api.addSnippet(readCustom(), { label: label.value, text: text.value });
        if (!result.ok) {
          msg.textContent = result.error;
          return;
        }
        if (current) ctx.forgetSnippet(current.text);
        storeCustom(result.snippets);
        renderSnippets();
        openManager("");
      });
      restore.addEventListener("click", () => {
        readCustom().forEach((snippet) => ctx.forgetSnippet(snippet.text));
        localStorage.removeItem(api.SNIPPET_KEY);
        renderSnippets();
        openManager("");
      });
      box.appendChild(label);
      box.appendChild(text);
      const actions = el("div", { class: "fill-quick-row" });
      actions.appendChild(save);
      actions.appendChild(restore);
      box.appendChild(actions);
      box.appendChild(msg);
      label.focus();
    }

    function openDrawer(kind, extra) {
      const drawer = document.getElementById("toolDrawer");
      const body = document.getElementById("toolDrawerBody");
      const title = document.getElementById("toolDrawerTitle");
      if (!drawer || !body || !title) return;
      hide(drawer, false);
      body.replaceChildren();
      if (kind === "dose") paintDose(body, title);
      else if (kind === "scores") paintScores(body, title, extra);
      else paintLetter(body, title);
      const close = document.getElementById("toolDrawerClose");
      if (close) close.onclick = closeDrawer;
      const undo = document.getElementById("drawerUndo");
      if (undo) undo.onclick = undoInsert;
      lineUndoVisible();
    }

    function closeDrawer() {
      hide(document.getElementById("toolDrawer"), true);
    }

    function paintDose(body, title) {
      title.textContent = "Paeds dose";
      const api = doses();
      if (!api) return;
      body.appendChild(el("p", { class: "tool-note" }, "On this device only. Volumes round to the nearest 0.5 mL and stop at the adult max."));
      const weight = el("input", { id: "doseWeight", class: "tool-input", type: "number", inputmode: "decimal", min: "1", max: "120", step: "0.1", placeholder: "Weight kg", "aria-label": "Weight in kilograms" });
      const age = el("input", { id: "doseAge", class: "tool-input", type: "number", inputmode: "decimal", min: "0", max: "18", step: "0.1", placeholder: "Age years, optional", "aria-label": "Age in years" });
      const toggle = el("label", { class: "tool-check" });
      const high = el("input", { id: "doseAmoxHigh", type: "checkbox" });
      toggle.appendChild(high);
      toggle.appendChild(document.createTextNode(" Amoxicillin high-dose AOM"));
      const results = el("div", { id: "doseResults" });
      function paint() {
        results.replaceChildren();
        const calc = api.calculate({ weightKg: weight.value, ageYears: age.value, amoxHigh: high.checked });
        if (!calc.ok) {
          results.appendChild(el("p", { class: "tool-note" }, calc.error));
          return;
        }
        calc.drugs.forEach((drug) => {
          const card = el("section", { class: "dose-card" });
          card.appendChild(el("h3", { class: "dose-name" }, drug.name));
          card.appendChild(el("p", { class: "tool-note" }, drug.detail));
          if (drug.caution) card.appendChild(el("p", { class: "dose-caution" }, drug.caution));
          if (drug.blocked) card.appendChild(el("p", { class: "tool-note" }, drug.blockReason));
          drug.preparations.forEach((prep) => {
            const row = el("div", { class: "dose-prep" });
            const info = el("div", {});
            info.appendChild(el("strong", null, prep.strength));
            info.appendChild(el("div", { class: "tool-note" }, prep.mg + " mg · " + prep.ml + " mL · " + prep.frequency + " · max " + prep.maxDayMg + " mg/day"));
            const button = el("button", { type: "button", class: "tool-insert" }, "Insert");
            button.addEventListener("click", () => insertLine(prep.line));
            row.appendChild(info);
            row.appendChild(button);
            card.appendChild(row);
          });
          results.appendChild(card);
        });
      }
      weight.addEventListener("input", paint);
      age.addEventListener("input", paint);
      high.addEventListener("change", paint);
      body.appendChild(el("label", { class: "tool-note", for: "doseWeight" }, "Weight (kg)"));
      body.appendChild(weight);
      body.appendChild(el("label", { class: "tool-note", for: "doseAge" }, "Age in years (optional, needed for cetirizine)"));
      body.appendChild(age);
      body.appendChild(toggle);
      body.appendChild(results);
      paint();
      weight.focus();
    }

    function checkRow(label, onChange) {
      const row = el("label", { class: "tool-check" });
      const input = el("input", { type: "checkbox" });
      input.addEventListener("change", () => onChange(input.checked));
      row.appendChild(input);
      row.appendChild(document.createTextNode(" " + label));
      return row;
    }

    function paintScores(body, title, initial) {
      title.textContent = "Scores";
      const api = scores();
      if (!api) return;
      const ids = [
        ["centor", "Centor"],
        ["crb", "CRB-65"],
        ["ottawa", "Ottawa"],
        ["wells", "Wells"],
        ["cha", "CHA2DS2-VASc"],
        ["egfr", "eGFR"],
        ["bmi", "BMI"],
        ["mood", "PHQ-2 / GAD-7"],
      ];
      let current = "centor";
      const state = {
        centor: { exudate: false, nodes: false, fever: false, noCough: false, age: "" },
        crb: { confusion: false, respiratoryRate: false, bloodPressure: false, age65: false },
        ottawa: { lateralMalleolus: false, medialMalleolus: false, fifthMetatarsal: false, navicular: false, unableToBearWeight: false },
        wells: {},
        cha: { age: "", female: false, heartFailure: false, hypertension: false, diabetes: false, stroke: false, vascular: false },
        egfr: { creatinine: "", unit: "umol", age: "", sex: "" },
        bmi: { weightKg: "", heightCm: "" },
        phq: ["", ""],
        gad: ["", "", "", "", "", "", ""],
      };
      const picker = el("div", { class: "fill-quick-row", id: "scorePicker" });
      const form = el("div", { id: "scoreForm" });
      const result = el("p", { class: "tool-result", id: "scoreResult" }, "");
      function select(id) {
        current = id;
        picker.querySelectorAll("button").forEach((button) => {
          button.setAttribute("aria-pressed", button.dataset.score === id ? "true" : "false");
        });
        form.replaceChildren();
        result.textContent = "";
        if (id === "centor") centorForm();
        else if (id === "crb") flagForm(state.crb, [
          ["confusion", "Confusion"],
          ["respiratoryRate", "Respiratory rate ≥30"],
          ["bloodPressure", "BP <90/60"],
          ["age65", "Age ≥65"],
        ]);
        else if (id === "ottawa") flagForm(state.ottawa, [
          ["lateralMalleolus", "Lateral malleolus tenderness"],
          ["medialMalleolus", "Medial malleolus tenderness"],
          ["fifthMetatarsal", "Base of 5th metatarsal"],
          ["navicular", "Navicular tenderness"],
          ["unableToBearWeight", "Unable to bear weight 4 steps"],
        ]);
        else if (id === "wells") wellsForm();
        else if (id === "cha") chaForm();
        else if (id === "egfr") egfrForm();
        else if (id === "bmi") bmiForm();
        else moodForm();
        showScore();
      }
      function showScore() {
        let out = null;
        if (current === "centor") out = api.centor(state.centor);
        else if (current === "crb") out = api.crb65(state.crb);
        else if (current === "ottawa") out = api.ottawa(state.ottawa);
        else if (current === "wells") out = api.wells(state.wells);
        else if (current === "cha") out = api.cha2ds2vasc(state.cha);
        else if (current === "egfr") {
          out = api.egfr(state.egfr);
          if (out && !out.error && out.egfr != null) window.__willowEgfr = out.egfr;
        }
        else if (current === "bmi") out = api.bmi(state.bmi);
        else {
          const phq = api.phq2(state.phq);
          const gad = api.gad7(state.gad);
          result.replaceChildren();
          result.appendChild(el("span", null, phq.error ? phq.error : phq.summary));
          if (!phq.error) {
            const add = el("button", { type: "button", class: "tool-insert" }, "Insert PHQ-2");
            add.addEventListener("click", () => insertLine(phq.summary));
            result.appendChild(add);
          }
          result.appendChild(el("span", null, gad.error ? gad.error : gad.summary));
          if (!gad.error) {
            const add = el("button", { type: "button", class: "tool-insert" }, "Insert GAD-7");
            add.addEventListener("click", () => insertLine(gad.summary));
            result.appendChild(add);
          }
          return;
        }
        result.replaceChildren();
        if (!out || out.error) {
          result.textContent = out && out.error ? out.error : "";
          return;
        }
        result.appendChild(el("span", null, out.summary));
        const add = el("button", { type: "button", class: "tool-insert" }, "Insert into note");
        add.addEventListener("click", () => insertLine(out.summary));
        result.appendChild(add);
      }
      function flagForm(bag, pairs) {
        pairs.forEach((pair) => form.appendChild(checkRow(pair[1], (on) => { bag[pair[0]] = on; showScore(); })));
      }
      function centorForm() {
        flagForm(state.centor, [
          ["exudate", "Tonsillar exudates"],
          ["nodes", "Tender anterior cervical nodes"],
          ["fever", "Fever >38°C"],
          ["noCough", "No cough"],
        ]);
        const age = el("input", { id: "scoreAge", class: "tool-input", type: "number", inputmode: "numeric", min: "0", max: "120", placeholder: "Age in years", "aria-label": "Age in years" });
        age.addEventListener("input", () => { state.centor.age = age.value; showScore(); });
        form.appendChild(age);
      }
      function wellsForm() {
        api.WELLS.forEach((item) => {
          form.appendChild(checkRow(item.label + " (" + (item.points > 0 ? "+" : "") + item.points + ")", (on) => {
            state.wells[item.id] = on;
            showScore();
          }));
        });
      }
      function chaForm() {
        const age = el("input", { class: "tool-input", type: "number", inputmode: "numeric", min: "0", max: "120", placeholder: "Age in years", "aria-label": "Age in years" });
        age.addEventListener("input", () => { state.cha.age = age.value; showScore(); });
        form.appendChild(age);
        form.appendChild(checkRow("Female", (on) => { state.cha.female = on; showScore(); }));
        flagForm(state.cha, [
          ["heartFailure", "Congestive heart failure"],
          ["hypertension", "Hypertension"],
          ["diabetes", "Diabetes"],
          ["stroke", "Prior stroke, TIA, or thromboembolism"],
          ["vascular", "Vascular disease"],
        ]);
      }
      function egfrForm() {
        const creat = el("input", { class: "tool-input", type: "number", inputmode: "decimal", step: "0.1", placeholder: "Creatinine", "aria-label": "Creatinine" });
        creat.addEventListener("input", () => { state.egfr.creatinine = creat.value; showScore(); });
        const units = el("div", { class: "fill-quick-row" });
        [["umol", "µmol/L"], ["mg/dl", "mg/dL"]].forEach((pair) => {
          const button = el("button", { type: "button", class: "fill-quick-chip" }, pair[1]);
          button.setAttribute("aria-pressed", state.egfr.unit === pair[0] ? "true" : "false");
          button.addEventListener("click", () => {
            state.egfr.unit = pair[0];
            units.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", b === button ? "true" : "false"));
            showScore();
          });
          units.appendChild(button);
        });
        const age = el("input", { class: "tool-input", type: "number", inputmode: "numeric", placeholder: "Age", "aria-label": "Age" });
        age.addEventListener("input", () => { state.egfr.age = age.value; showScore(); });
        const sex = el("div", { class: "fill-quick-row" });
        [["male", "Male"], ["female", "Female"]].forEach((pair) => {
          const button = el("button", { type: "button", class: "fill-quick-chip" }, pair[1]);
          button.addEventListener("click", () => {
            state.egfr.sex = pair[0];
            sex.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", b === button ? "true" : "false"));
            showScore();
          });
          sex.appendChild(button);
        });
        form.appendChild(creat);
        form.appendChild(units);
        form.appendChild(age);
        form.appendChild(sex);
      }
      function bmiForm() {
        const weight = el("input", { class: "tool-input", type: "number", inputmode: "decimal", placeholder: "Weight kg", "aria-label": "Weight in kilograms" });
        const height = el("input", { class: "tool-input", type: "number", inputmode: "decimal", placeholder: "Height cm", "aria-label": "Height in centimetres" });
        weight.addEventListener("input", () => { state.bmi.weightKg = weight.value; showScore(); });
        height.addEventListener("input", () => { state.bmi.heightCm = height.value; showScore(); });
        form.appendChild(weight);
        form.appendChild(height);
      }
      function moodScale(items, bag) {
        items.forEach((label, index) => {
          form.appendChild(el("p", { class: "tool-note" }, label));
          const row = el("div", { class: "fill-quick-row" });
          [0, 1, 2, 3].forEach((n) => {
            const button = el("button", { type: "button", class: "fill-quick-chip" }, String(n));
            button.addEventListener("click", () => {
              bag[index] = n;
              row.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", b === button ? "true" : "false"));
              showScore();
            });
            row.appendChild(button);
          });
          form.appendChild(row);
        });
      }
      function moodForm() {
        form.appendChild(el("h3", { class: "dose-name" }, "PHQ-2"));
        moodScale(api.PHQ2_ITEMS, state.phq);
        form.appendChild(el("h3", { class: "dose-name" }, "GAD-7"));
        moodScale(api.GAD7_ITEMS, state.gad);
      }
      ids.forEach((pair) => {
        const button = el("button", { type: "button", class: "fill-quick-chip" }, pair[1]);
        button.dataset.score = pair[0];
        button.addEventListener("click", () => select(pair[0]));
        picker.appendChild(button);
      });
      body.appendChild(picker);
      body.appendChild(form);
      body.appendChild(result);
      select(ids.some(function (pair) { return pair[0] === initial; }) ? initial : "centor");
    }

    function paintLetter(body, title) {
      title.textContent = "Referral / Memo";
      const api = tools();
      if (!api) return;
      body.appendChild(el("p", { class: "tool-note" }, "Copied from this screen only. Nothing here is saved."));
      let type = "specialist";
      let destination = "SGH";
      let urgency = "Routine";
      const typeRow = el("div", { class: "fill-quick-row" });
      api.LETTER_TYPES.forEach((item) => {
        const button = el("button", { type: "button", class: "fill-quick-chip" }, item.label);
        button.addEventListener("click", () => {
          type = item.id;
          if (item.id === "ae") urgency = "A&E Today";
          typeRow.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", b === button ? "true" : "false"));
          urgencyRow.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", b.textContent === urgency ? "true" : "false"));
          paint();
        });
        if (item.id === type) button.setAttribute("aria-pressed", "true");
        typeRow.appendChild(button);
      });
      const destRow = el("div", { class: "fill-quick-row" });
      const custom = el("input", { class: "tool-input", type: "text", maxlength: "80", placeholder: "Or type a destination", "aria-label": "Custom destination" });
      api.DESTINATIONS.forEach((name) => {
        const button = el("button", { type: "button", class: "fill-quick-chip" }, name);
        button.addEventListener("click", () => {
          destination = name;
          custom.value = "";
          destRow.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", b === button ? "true" : "false"));
          paint();
        });
        if (name === destination) button.setAttribute("aria-pressed", "true");
        destRow.appendChild(button);
      });
      custom.addEventListener("input", () => {
        destination = custom.value;
        destRow.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", "false"));
        paint();
      });
      const specialty = el("input", { class: "tool-input", type: "text", maxlength: "80", placeholder: "Specialty", "aria-label": "Specialty" });
      const urgencyRow = el("div", { class: "fill-quick-row" });
      api.URGENCIES.forEach((name) => {
        const button = el("button", { type: "button", class: "fill-quick-chip" }, name);
        if (name === urgency) button.setAttribute("aria-pressed", "true");
        button.addEventListener("click", () => {
          urgency = name;
          urgencyRow.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", b === button ? "true" : "false"));
          paint();
        });
        urgencyRow.appendChild(button);
      });
      const summary = el("textarea", { id: "letterSummary", class: "tool-area", rows: "5", "aria-label": "Clinical summary" });
      summary.value = ctx.getNote();
      const preview = el("textarea", { id: "letterPreview", class: "tool-area", rows: "8", readonly: "", "aria-label": "Letter preview" });
      const copy = el("button", { type: "button", class: "tool-insert", id: "copyLetterBtn" }, "Copy letter");
      const letterActions = el("div", { class: "fill-quick-row" });
      const status = el("p", { class: "tool-note", id: "letterStatus" }, "");
      function paint() {
        const built = api.buildLetter({
          type: type,
          destination: destination,
          specialty: specialty.value,
          urgency: urgency,
          date: api.formatSgtDate(new Date()),
          summary: summary.value,
        });
        preview.value = built.text;
      }
      specialty.addEventListener("input", paint);
      summary.addEventListener("input", paint);
      copy.addEventListener("click", async () => {
        const ok = await writeClipboard(preview.value);
        status.textContent = ok ? "Letter copied" : "Could not copy";
      });
      body.appendChild(typeRow);
      body.appendChild(destRow);
      body.appendChild(custom);
      body.appendChild(specialty);
      body.appendChild(urgencyRow);
      body.appendChild(el("p", { class: "tool-note" }, "Clinical summary"));
      body.appendChild(summary);
      body.appendChild(preview);
      letterActions.appendChild(copy);
      if (window.Phase5Ui) window.Phase5Ui.addPrintControl(letterActions, {
        id: "letterPrint",
        title: "Referral",
        text: function () { return preview.value; },
      });
      body.appendChild(letterActions);
      body.appendChild(status);
      paint();
    }

    async function writeClipboard(text) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        try {
          await navigator.clipboard.writeText(text);
          return true;
        } catch (err) { /* fall through */ }
      }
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

    function showToast(data) {
      const toast = document.getElementById("fillToast");
      const text = document.getElementById("fillToastText");
      const undo = document.getElementById("fillToastUndo");
      if (!toast || !text || !undo) return;
      window.clearTimeout(tallyTimer);
      if (!data || !data.ok) {
        text.textContent = "Note copied. Tracker did not update.";
        hide(undo, true);
        hide(toast, false);
        return;
      }
      if (data.undone) {
        const at = tallyStack.indexOf(data.token);
        if (at >= 0) tallyStack.splice(at, 1);
      } else if (tallyStack.indexOf(data.token) < 0) tallyStack.push(data.token);
      const name = data.company === "fhg" ? "Fullerton" : "Whitecoat";
      const extra = data.company === "wc" ? " · meds " + data.meds + " · no meds " + data.nomeds : "";
      const pay = typeof data.totalPay === "number"
        ? " · $" + data.totalPay + " today (WC $" + data.wcPay + " + FHG $" + data.fhgPay + ")"
        : "";
      text.textContent = name + " " + data.count + extra + pay;
      hide(undo, tallyStack.length === 0);
      hide(toast, false);
    }

    async function copyJob(company, meds) {
      const api = tools();
      if (!api) return;
      const wc = document.getElementById("fillCopyWcBtn");
      const fhg = document.getElementById("fillCopyFhgBtn");
      if (wc) wc.disabled = true;
      if (fhg) fhg.disabled = true;
      const copied = await ctx.copyNote();
      if (wc) wc.disabled = false;
      if (fhg) fhg.disabled = false;
      if (!copied) return;
      const msg = api.tallyRequest(company, undefined, meds);
      if (!msg || window.parent === window) return;
      window.parent.postMessage(msg, window.location.origin);
      window.clearTimeout(tallyTimer);
      tallyTimer = window.setTimeout(() => {
        const toast = document.getElementById("fillToast");
        if (toast && toast.hidden) showToast({ ok: false });
      }, 1500);
    }

    function openAudit() {
      const view = document.getElementById("auditView");
      const body = document.getElementById("auditBody");
      const api = tools();
      if (!view || !body || !api) return;
      hide(view, false);
      body.replaceChildren();
      const report = api.auditTemplates(ctx.templates(), ctx.fillApi(), ctx.speedApi());
      const count = report.findings.length;
      body.appendChild(el("p", { class: "tool-note" }, count
        ? count + (count === 1 ? " finding" : " findings") + " in the loaded templates. Edit opens the diff; nothing is written to the doc."
        : "No parser findings in the loaded templates."));
      if (report.truncated) body.appendChild(el("p", { class: "tool-note" }, "Showing the first 300."));
      const labels = {
        "duplicate-title": "Duplicate title",
        "unparsed-blank": "Unparsed blank",
        "unparsed-bracket": "Unparsed bracket",
        "ambiguous-slash": "Ambiguous slash",
        "long-symptom-line": "Long symptom line",
        "parse-error": "Could not parse",
      };
      report.findings.forEach((finding) => {
        const row = el("button", { type: "button", class: "audit-row" });
        row.appendChild(el("span", { class: "audit-kind" }, labels[finding.kind] || finding.kind));
        row.appendChild(el("span", { class: "audit-title" }, finding.title));
        row.appendChild(el("span", { class: "audit-detail" }, finding.detail));
        row.addEventListener("click", () => {
          closeAudit();
          ctx.editTemplate(finding.templateId);
        });
        body.appendChild(row);
      });
    }

    function closeAudit() {
      hide(document.getElementById("auditView"), true);
    }

    function sync() {
      const api = tools();
      const show = !!(api && api.jobCopyVisible(ctx.getMode(), ctx.parentPath()));
      hide(document.getElementById("fillCopyWcBtn"), !show);
      hide(document.getElementById("fillCopyWcNomedsBtn"), !show);
      hide(document.getElementById("fillCopyFhgBtn"), !show);
    }

    function closeTop() {
      const drawer = document.getElementById("toolDrawer");
      if (drawer && !drawer.hidden) {
        closeDrawer();
        return true;
      }
      const audit = document.getElementById("auditView");
      if (audit && !audit.hidden) {
        closeAudit();
        return true;
      }
      const manager = document.getElementById("snippetManager");
      if (manager && !manager.hidden) {
        hide(manager, true);
        return true;
      }
      return false;
    }

    function demo(kind) {
      if (kind === "audit") {
        closeDrawer();
        openAudit();
        return;
      }
      if (kind === "jobs") return;
      openDrawer(kind === "scores" || kind === "referral" ? kind : "dose");
      if (!kind || kind === "dose") {
        const weight = document.getElementById("doseWeight");
        const age = document.getElementById("doseAge");
        if (weight) {
          weight.value = "18";
          weight.dispatchEvent(new Event("input", { bubbles: true }));
        }
        if (age) {
          age.value = "4";
          age.dispatchEvent(new Event("input", { bubbles: true }));
        }
      }
      if (kind === "scores") {
        const boxes = document.querySelectorAll("#scoreForm input[type=checkbox]");
        boxes.forEach((box, index) => {
          if (index < 2) {
            box.checked = true;
            box.dispatchEvent(new Event("change", { bubbles: true }));
          }
        });
        const age = document.getElementById("scoreAge");
        if (age) {
          age.value = "6";
          age.dispatchEvent(new Event("input", { bubbles: true }));
        }
      }
    }

    const doseBtn = document.getElementById("paedsDoseBtn");
    const scoreBtn = document.getElementById("scoresBtn");
    const letterBtn = document.getElementById("referralBtn");
    const undoBtn = document.getElementById("fillInsertUndo");
    const auditBtn = document.getElementById("auditBtn");
    const auditClose = document.getElementById("auditClose");
    const wcBtn = document.getElementById("fillCopyWcBtn");
    const fhgBtn = document.getElementById("fillCopyFhgBtn");
    const toastUndo = document.getElementById("fillToastUndo");
    if (doseBtn) doseBtn.addEventListener("click", () => openDrawer("dose"));
    if (scoreBtn) scoreBtn.addEventListener("click", () => openDrawer("scores"));
    if (letterBtn) letterBtn.addEventListener("click", () => openDrawer("referral"));
    if (undoBtn) undoBtn.addEventListener("click", undoInsert);
    if (auditBtn) auditBtn.addEventListener("click", openAudit);
    if (auditClose) auditClose.addEventListener("click", closeAudit);
    if (wcBtn) wcBtn.addEventListener("click", () => copyJob("wc", true));
    const wcNomedsBtn = document.getElementById("fillCopyWcNomedsBtn");
    if (wcNomedsBtn) wcNomedsBtn.addEventListener("click", () => copyJob("wc", false));
    if (fhgBtn) fhgBtn.addEventListener("click", () => copyJob("fhg"));
    if (toastUndo) toastUndo.addEventListener("click", () => {
      const api = tools();
      const token = tallyStack[tallyStack.length - 1];
      if (!api || !token || window.parent === window) return;
      window.parent.postMessage(api.tallyUndo(token), window.location.origin);
    });
    window.addEventListener("message", (event) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data;
      const api = tools();
      if (!api || !data || data.source !== api.TALLY_REPLY || data.type !== "shift-tally-result") return;
      showToast(data);
    });
    renderSnippets();
    sync();

    return {
      renderSnippets: renderSnippets,
      sync: sync,
      closeTop: closeTop,
      closeAudit: closeAudit,
      noteReset: function () {
        lineStack.length = 0;
        lineUndoVisible();
      },
      demo: demo,
      openAudit: openAudit,
      openDose: function () { openDrawer("dose"); },
      openScore: function (id) { openDrawer("scores", id); },
      openLetter: function () { openDrawer("referral"); },
      commitNote: commitNote,
      undoInsert: undoInsert,
    };
  }

  return { mount: mount };
});
