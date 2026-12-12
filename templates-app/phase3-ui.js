// Fill-note tools for Phase 3: chronic review, patient counselling,
// the offline SG reference, and a RAM-only list of recent copies.
// Drawers stay inside this document, so they cannot cover clinic's
// tab bar or the parent float tracker.
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Phase3Ui = api;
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

  function field(id, label, attrs) {
    const wrap = el("label", { class: "chronic-field" });
    wrap.appendChild(el("span", { class: "tool-note" }, label));
    const input = el("input", Object.assign({
      id: id,
      class: "tool-input",
      type: "text",
      spellcheck: "false",
      autocomplete: "off",
      autocorrect: "off",
    }, attrs || {}));
    wrap.appendChild(input);
    return { wrap: wrap, input: input };
  }

  function check(id, label) {
    const row = el("label", { class: "tool-check" });
    const input = el("input", { id: id, type: "checkbox" });
    const text = el("span", { class: "tool-check-text" }, label);
    row.appendChild(input);
    row.appendChild(text);
    return { row: row, input: input };
  }

  function ensureShell() {
    const anchor = document.getElementById("fillCalcRow") || document.getElementById("fillSnippetRow");
    if (anchor && !document.getElementById("fillPhase3Row")) {
      const row = el("div", { id: "fillPhase3Row", class: "fill-quick-row" });
      row.appendChild(el("button", { type: "button", id: "chronicBtn", class: "fill-quick-chip" }, "Chronic"));
      row.appendChild(el("button", { type: "button", id: "patientCopyBtn", class: "fill-quick-chip" }, "Patient copy"));
      row.appendChild(el("button", { type: "button", id: "sgRefBtn", class: "fill-quick-chip" }, "SG Ref"));
      const recent = el("button", { type: "button", id: "recentCopiesBtn", class: "fill-quick-chip", hidden: "" }, "Recent (0)");
      row.appendChild(recent);
      anchor.insertAdjacentElement("afterend", row);
      const pop = el("div", { id: "recentPopover", class: "recent-popover", hidden: "", role: "region", "aria-label": "Recent copies" });
      row.insertAdjacentElement("afterend", pop);
      hide(recent, true);
      hide(pop, true);
    }
  }

  function mount(ctx) {
    ensureShell();
    const chronicApi = window.ChronicReview;
    const patientApi = window.PatientCopy;
    const refApi = window.SgRef;
    const recentApi = window.RecentCopies;
    const copies = recentApi ? recentApi.createStore() : null;
    const inClinic = /\/clinic(\/|$)/.test(String(ctx.parentPath ? ctx.parentPath() : ""));
    document.documentElement.classList.toggle("in-clinic", inClinic);

    const chronic = {
      hba1c: "", ldl: "", systolic: "", diastolic: "", egfr: "", uacr: "",
      eye: "", foot: "", carePlan: false, lifestyle: false, adherence: false, homeReadings: false,
    };
    let refTab = "targets";
    let refQuery = "";
    let recentOpen = false;

    function commit(next) {
      const phase2 = window.__phase2;
      if (phase2 && phase2.commitNote) return phase2.commitNote(next);
      const note = ctx.getNote();
      if (next === note) return false;
      ctx.setNote(next);
      return true;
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
      area.setAttribute("spellcheck", "false");
      area.style.position = "fixed";
      area.style.left = "-9999px";
      document.body.appendChild(area);
      area.select();
      let ok = false;
      try { ok = document.execCommand("copy"); } catch (err) { ok = false; }
      document.body.removeChild(area);
      return ok;
    }

    function openDrawer(paint) {
      const drawer = document.getElementById("toolDrawer");
      const body = document.getElementById("toolDrawerBody");
      const title = document.getElementById("toolDrawerTitle");
      if (!drawer || !body || !title) return;
      hideRecent(true);
      hide(drawer, false);
      body.replaceChildren();
      paint(body, title);
      const close = document.getElementById("toolDrawerClose");
      if (close) close.onclick = closeDrawer;
      const undo = document.getElementById("drawerUndo");
      if (undo) undo.onclick = function () {
        const phase2 = window.__phase2;
        if (phase2 && phase2.undoInsert) phase2.undoInsert();
      };
    }

    function closeDrawer() {
      hide(document.getElementById("toolDrawer"), true);
    }

    function blankChronic() {
      Object.keys(chronic).forEach(function (key) {
        chronic[key] = typeof chronic[key] === "boolean" ? false : "";
      });
    }

    function paintChronic(body, title) {
      title.textContent = "Chronic review";
      body.replaceChildren();
      if (!chronicApi) return;
      body.appendChild(el("p", { class: "tool-note" }, "On this device only. Nothing here is saved. General targets: HbA1c <7%, LDL <2.6 mmol/L, BP <140/90."));
      const grid = el("div", { class: "chronic-grid" });
      const specs = [
        ["hba1c", "HbA1c (%)", "decimal", "e.g. 7.2"],
        ["ldl", "LDL (mmol/L)", "decimal", "e.g. 2.1"],
        ["egfr", "eGFR (mL/min/1.73m²)", "decimal", "e.g. 58"],
        ["uacr", "uACR (mg/mmol)", "decimal", "e.g. 3"],
      ];
      const inputs = {};
      specs.forEach(function (spec) {
        const made = field("chronic-" + spec[0], spec[1], { inputmode: spec[2], placeholder: spec[3], "aria-label": spec[1] });
        made.input.value = chronic[spec[0]];
        made.input.addEventListener("input", function () {
          chronic[spec[0]] = made.input.value;
          paintPreview();
        });
        inputs[spec[0]] = made.input;
        grid.appendChild(made.wrap);
      });
      const bp = el("div", { class: "chronic-field" });
      bp.appendChild(el("span", { class: "tool-note" }, "BP (mmHg)"));
      const bpRow = el("div", { class: "chronic-bp" });
      const sys = el("input", { id: "chronic-sys", class: "tool-input", inputmode: "numeric", placeholder: "Systolic", "aria-label": "Systolic blood pressure", spellcheck: "false", autocomplete: "off" });
      const dia = el("input", { id: "chronic-dia", class: "tool-input", inputmode: "numeric", placeholder: "Diastolic", "aria-label": "Diastolic blood pressure", spellcheck: "false", autocomplete: "off" });
      sys.value = chronic.systolic;
      dia.value = chronic.diastolic;
      sys.addEventListener("input", function () { chronic.systolic = sys.value; paintPreview(); });
      dia.addEventListener("input", function () { chronic.diastolic = dia.value; paintPreview(); });
      bpRow.appendChild(sys);
      bpRow.appendChild(dia);
      bp.appendChild(bpRow);
      grid.appendChild(bp);
      const eye = field("chronic-eye", "Last eye screening", { placeholder: "YYYY-MM", "aria-label": "Last retinal or eye screening" });
      const foot = field("chronic-foot", "Last foot screening", { placeholder: "YYYY-MM", "aria-label": "Last foot screening" });
      eye.input.value = chronic.eye;
      foot.input.value = chronic.foot;
      eye.input.addEventListener("input", function () { chronic.eye = eye.input.value; paintPreview(); });
      foot.input.addEventListener("input", function () { chronic.foot = foot.input.value; paintPreview(); });
      grid.appendChild(eye.wrap);
      grid.appendChild(foot.wrap);
      body.appendChild(grid);

      const boxes = [
        ["carePlan", "Healthier SG care plan review"],
        ["lifestyle", "Lifestyle, diet and exercise counselling"],
        ["adherence", "Medication adherence good"],
        ["homeReadings", "SMBG / home BP reviewed"],
      ];
      boxes.forEach(function (pair) {
        const made = check("chronic-" + pair[0], pair[1]);
        made.input.checked = !!chronic[pair[0]];
        made.input.addEventListener("change", function () {
          chronic[pair[0]] = made.input.checked;
          paintPreview();
        });
        body.appendChild(made.row);
      });

      const preview = el("pre", { id: "chronicPreview", class: "tool-preview" }, "");
      const actions = el("div", { class: "fill-quick-row" });
      const insert = el("button", { type: "button", id: "chronicInsert", class: "tool-insert" }, "Insert into note");
      const clear = el("button", { type: "button", class: "fill-quick-chip" }, "Clear");
      const msg = el("p", { id: "chronicMsg", class: "tool-note" }, "");
      function built() { return chronicApi.format(chronic, new Date()); }
      function paintPreview() {
        const out = built();
        preview.textContent = out.empty ? "Add a value or a tick to build the block." : out.text;
      }
      insert.addEventListener("click", function () {
        const out = built();
        if (out.empty) {
          msg.textContent = "Nothing to insert yet.";
          return;
        }
        const next = chronicApi.insertBlock(ctx.getNote(), out.text);
        if (!commit(next)) msg.textContent = "Already in the note.";
        else msg.textContent = "Inserted. Undo puts the note back.";
      });
      clear.addEventListener("click", function () {
        blankChronic();
        paintChronic(body, title);
      });
      actions.appendChild(insert);
      actions.appendChild(clear);
      body.appendChild(preview);
      body.appendChild(actions);
      body.appendChild(msg);
      paintPreview();
      if (inputs.hba1c) inputs.hba1c.focus();
    }

    function paintPatient(body, title) {
      title.textContent = "Patient copy";
      body.replaceChildren();
      if (!patientApi) return;
      body.appendChild(el("p", { class: "tool-note" }, "Plain language from this note's plan, for the teleconsult chat. On this device only. Nothing is saved."));
      const area = el("textarea", { id: "patientCopyText", class: "tool-area", rows: "12", spellcheck: "false", autocomplete: "off", "aria-label": "Patient counselling" });
      area.value = patientApi.patientCopy(ctx.getNote());
      const actions = el("div", { class: "fill-quick-row" });
      const refresh = el("button", { type: "button", id: "patientCopyRefresh", class: "fill-quick-chip" }, "Refresh from note");
      const copy = el("button", { type: "button", id: "patientCopyBtnAction", class: "tool-insert" }, "Copy for patient");
      const msg = el("p", { id: "patientCopyMsg", class: "tool-note" }, "");
      refresh.addEventListener("click", function () {
        area.value = patientApi.patientCopy(ctx.getNote());
        msg.textContent = "";
      });
      copy.addEventListener("click", function () {
        writeClipboard(area.value).then(function (ok) {
          msg.textContent = ok ? "Copied for the patient chat." : "Could not copy.";
        });
      });
      actions.appendChild(copy);
      actions.appendChild(refresh);
      if (window.Phase5Ui) window.Phase5Ui.addPrintControl(actions, {
        id: "patientPrint",
        title: "For the patient",
        text: function () { return area.value; },
      });
      body.appendChild(area);
      body.appendChild(actions);
      body.appendChild(msg);
    }

    function paintRef(body, title) {
      const found = refApi ? refApi.tab(refTab) : null;
      title.textContent = found ? found.title : "SG Ref";
      body.replaceChildren();
      if (!refApi) return;
      body.appendChild(el("p", { class: "tool-note" }, "Offline reminder. It does not prescribe, and it is not saved."));
      const filter = el("input", {
        id: "sgRefFilter",
        class: "tool-input",
        type: "text",
        placeholder: "Filter, e.g. UTI, HbA1c, nitrofurantoin",
        "aria-label": "Filter the reference",
        spellcheck: "false",
        autocomplete: "off",
      });
      filter.value = refQuery;
      const tabs = el("div", { id: "sgRefTabs", class: "fill-quick-row", role: "tablist" });
      refApi.TABS.forEach(function (tab) {
        const button = el("button", { type: "button", class: "fill-quick-chip", role: "tab" }, tab.label);
        button.setAttribute("aria-pressed", tab.id === refTab ? "true" : "false");
        button.addEventListener("click", function () {
          refTab = tab.id;
          paintRef(body, title);
        });
        tabs.appendChild(button);
      });
      const list = el("div", { id: "sgRefList" });
      function render() {
        refQuery = filter.value;
        list.replaceChildren();
        const current = refApi.tab(refTab);
        title.textContent = current.title;
        const words = refQuery.toLowerCase().trim().split(/\s+/).filter(Boolean);
        let lastBand = "";
        const matches = current.items.filter(function (row) {
          return !words.length || words.every(function (word) { return row.hay.indexOf(word) !== -1; });
        });
        if (!matches.length) {
          list.appendChild(el("p", { class: "tool-note" }, "Nothing matches."));
          return;
        }
        matches.forEach(function (row) {
          if (row.band && row.band !== lastBand) {
            list.appendChild(el("h3", { class: "ref-band" }, row.band));
            lastBand = row.band;
          }
          const card = el("section", { class: "ref-card" });
          card.appendChild(el("h3", { class: "dose-name" }, row.title));
          if (row.status) {
            const status = el("div", { class: "ref-status" });
            [["T1", row.status.t1], ["T2", row.status.t2], ["T3", row.status.t3], ["BF", row.status.bf]].forEach(function (pair) {
              const pill = el("span", { class: "ref-pill ref-" + pair[1].toLowerCase() }, pair[0] + " " + pair[1]);
              status.appendChild(pill);
            });
            card.appendChild(status);
          }
          String(row.body || "").split("\n").forEach(function (line) {
            if (line) card.appendChild(el("p", { class: "tool-note" }, line));
          });
          list.appendChild(card);
        });
      }
      filter.addEventListener("input", render);
      body.appendChild(filter);
      body.appendChild(tabs);
      body.appendChild(el("p", { class: "tool-note" }, found ? found.blurb : ""));
      body.appendChild(list);
      if (refTab === "g6pd") {
        const insert = el("button", { type: "button", id: "g6pdInsert", class: "tool-insert" }, "Insert G6PD counselling");
        const msg = el("p", { id: "g6pdMsg", class: "tool-note" }, "");
        insert.addEventListener("click", function () {
          if (!chronicApi) return;
          const next = chronicApi.insertBlock(ctx.getNote(), refApi.G6PD_LINE);
          if (!commit(next)) msg.textContent = "Already in the note.";
          else msg.textContent = "Inserted into the plan. Undo puts the note back.";
        });
        body.appendChild(insert);
        body.appendChild(msg);
      }
      render();
    }

    function hideRecent(on) {
      recentOpen = !on ? recentOpen : false;
      if (on) recentOpen = false;
      hide(document.getElementById("recentPopover"), on);
    }

    function renderRecent() {
      const button = document.getElementById("recentCopiesBtn");
      const pop = document.getElementById("recentPopover");
      if (!button || !pop || !copies) return;
      const rows = copies.list();
      hide(button, rows.length === 0);
      button.textContent = "Recent (" + rows.length + ")";
      pop.replaceChildren();
      if (!rows.length) {
        hide(pop, true);
        recentOpen = false;
        return;
      }
      rows.forEach(function (row) {
        const line = el("div", { class: "recent-row" });
        line.appendChild(el("span", { class: "recent-time" }, row.time));
        line.appendChild(el("span", { class: "recent-title" }, row.title));
        const again = el("button", { type: "button", class: "fill-quick-chip" }, "Re-copy");
        again.addEventListener("click", function () {
          writeClipboard(row.text).then(function (ok) {
            again.textContent = ok ? "Copied" : "Could not copy";
            window.setTimeout(function () { again.textContent = "Re-copy"; }, 1200);
          });
        });
        line.appendChild(again);
        pop.appendChild(line);
      });
      const clear = el("button", { type: "button", id: "recentClear", class: "fill-quick-chip" }, "Clear all");
      clear.addEventListener("click", function () {
        copies.clear();
        recentOpen = false;
        renderRecent();
      });
      pop.appendChild(clear);
      hide(pop, !recentOpen);
    }

    function noteCopied(text, title) {
      if (!copies) return;
      copies.add({ text: text, title: title || "Note" });
      renderRecent();
    }

    function closeTop() {
      if (recentOpen) {
        recentOpen = false;
        hide(document.getElementById("recentPopover"), true);
        return true;
      }
      return false;
    }

    function demo(kind) {
      if (kind === "chronic") {
        chronic.hba1c = "7.4";
        chronic.ldl = "2.1";
        chronic.systolic = "146";
        chronic.diastolic = "92";
        chronic.egfr = "72";
        chronic.uacr = "2";
        chronic.eye = "2024-06";
        chronic.foot = "2026-01";
        chronic.carePlan = true;
        chronic.lifestyle = true;
        openDrawer(paintChronic);
        return;
      }
      if (kind === "patient") {
        openDrawer(paintPatient);
        return;
      }
      if (kind === "g6pd" || kind === "ref") {
        refTab = kind === "g6pd" ? "g6pd" : "targets";
        refQuery = "";
        openDrawer(paintRef);
        return;
      }
      if (kind === "recent") {
        closeDrawer();
        recentOpen = true;
        renderRecent();
      }
    }

    const chronicBtn = document.getElementById("chronicBtn");
    const patientBtn = document.getElementById("patientCopyBtn");
    const refBtn = document.getElementById("sgRefBtn");
    const recentBtn = document.getElementById("recentCopiesBtn");
    if (chronicBtn) chronicBtn.addEventListener("click", function () { openDrawer(paintChronic); });
    if (patientBtn) patientBtn.addEventListener("click", function () { openDrawer(paintPatient); });
    if (refBtn) refBtn.addEventListener("click", function () { openDrawer(paintRef); });
    if (recentBtn) recentBtn.addEventListener("click", function () {
      recentOpen = !recentOpen;
      renderRecent();
    });

    const phase2 = window.__phase2;
    if (phase2 && !phase2.__phase3Wrapped) {
      const prev = phase2.closeTop;
      phase2.closeTop = function () {
        if (closeTop()) return true;
        return prev ? prev() : false;
      };
      phase2.__phase3Wrapped = true;
    }
    renderRecent();

    return {
      noteCopied: noteCopied,
      closeTop: closeTop,
      demo: demo,
      openChronic: function () { openDrawer(paintChronic); },
      openPatient: function () { openDrawer(paintPatient); },
      openRef: function (tabId) {
        refTab = refApi && refApi.tab(tabId) ? tabId : "targets";
        refQuery = "";
        openDrawer(paintRef);
      },
      renderRecent: renderRecent,
      inClinic: inClinic,
    };
  }

  return { mount: mount };
});
