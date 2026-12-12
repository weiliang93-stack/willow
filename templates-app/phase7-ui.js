// Phase 7 drawers: CV / BP, respiratory, women's health / STI / travel,
// quick macros, density, and the shortcut sheet.
// Drawers stay inside this document (the templates iframe). Readings
// clear on close. Macros and density are the only new local preferences.
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Phase7Ui = api;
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

  function tools() { return window.Phase7Tools; }
  function store() { return window.Phase4Tools; }

  function mount(ctx) {
    const api = tools();
    if (!api) return {};
    const bp = { tab: "bp", setting: "clinic", readings: [{ systolic: "", diastolic: "" }, { systolic: "", diastolic: "" }, { systolic: "", diastolic: "" }] };
    const lipidTier = { id: "high" };
    const resp = { tab: "act", act: ["", "", "", "", ""], mmrc: "", sex: "", age: "", height: "", measured: "", personalBest: "", device: "mdi", preventer: "", preventerPuffs: "", reliever: "", relieverPuffs: "", planBest: "" };
    const wh = { tab: "cocp", count: "", week: "", region: "sea" };
    let density = "comfortable";

    function freshBp() {
      bp.tab = "bp";
      bp.setting = "clinic";
      bp.readings = [{ systolic: "", diastolic: "" }, { systolic: "", diastolic: "" }, { systolic: "", diastolic: "" }];
      lipidTier.id = "high";
    }

    function freshResp() {
      resp.tab = "act";
      resp.act = ["", "", "", "", ""];
      resp.mmrc = "";
      resp.sex = "";
      resp.age = "";
      resp.height = "";
      resp.measured = "";
      resp.personalBest = "";
      resp.device = "mdi";
      resp.preventer = "";
      resp.preventerPuffs = "";
      resp.reliever = "";
      resp.relieverPuffs = "";
      resp.planBest = "";
    }

    function freshWh() {
      wh.tab = "cocp";
      wh.count = "";
      wh.week = "";
      wh.region = "sea";
    }

    function readDensity() {
      const saved = store();
      if (saved && saved.readDensity) return saved.readDensity(localStorage);
      return "comfortable";
    }

    function applyDensity(value, silent) {
      density = value === "compact" ? "compact" : "comfortable";
      if (density === "compact") document.documentElement.setAttribute("data-density", "compact");
      else document.documentElement.removeAttribute("data-density");
      if (!silent) {
        const saved = store();
        if (saved && saved.writeDensity) saved.writeDensity(localStorage, density);
      }
      return density;
    }

    function openDrawer(paint, kind) {
      closeShortcuts();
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
        if (kind === "cv") freshBp();
        if (kind === "resp") freshResp();
        if (kind === "wh") freshWh();
        hide(drawer, true);
        drawer.dataset.tool = "";
      };
      const undo = document.getElementById("drawerUndo");
      if (undo) undo.onclick = function () {
        if (window.__phase2 && window.__phase2.undoInsert) window.__phase2.undoInsert();
      };
    }

    function insertLine(text, msg) {
      if (!text) return { ok: false, error: "Nothing to add." };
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
      if (!text || !button) return;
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
        button.id = name + "Tab-" + spec[0];
        button.setAttribute("aria-pressed", spec[0] === current ? "true" : "false");
        button.addEventListener("click", function () { onPick(spec[0]); });
        row.appendChild(button);
      });
      return row;
    }

    function textField(id, label, value, onInput) {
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

    function plainField(id, label, value, onInput) {
      const wrap = textField(id, label, value, onInput);
      const input = wrap.querySelector("input");
      if (input) input.setAttribute("inputmode", "text");
      return wrap;
    }

    function areaField(id, label, value, onInput) {
      const wrap = el("label", { class: "chronic-field" });
      wrap.appendChild(el("span", { class: "tool-note" }, label));
      const input = el("textarea", {
        id: id,
        class: "tool-area",
        rows: "2",
        "aria-label": label,
        spellcheck: "false",
      });
      input.value = value || "";
      input.addEventListener("input", function () { onInput(input.value); });
      wrap.appendChild(input);
      return wrap;
    }

    function chipRow(specs, current, onPick, prefix) {
      const row = el("div", { class: "fill-quick-row" });
      specs.forEach(function (spec) {
        const button = el("button", { type: "button", class: "fill-quick-chip", id: prefix + spec[0] }, spec[1]);
        button.setAttribute("aria-pressed", String(spec[0]) === String(current) ? "true" : "false");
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

    function actionRow(insertId, insertLabel, onInsert, copyId, copyLabel, copyValue) {
      const row = el("div", { class: "fill-quick-row" });
      const msg = el("p", { id: insertId + "Msg", class: "tool-note" }, "");
      if (insertLabel) {
        const insert = el("button", { type: "button", class: "tool-insert", id: insertId }, insertLabel);
        insert.addEventListener("click", function () { onInsert(msg); });
        row.appendChild(insert);
      }
      if (copyLabel) {
        const copy = el("button", { type: "button", class: "fill-quick-chip", id: copyId }, copyLabel);
        copy.addEventListener("click", function () { copyText(copyValue(), copy); });
        row.appendChild(copy);
      }
      return { row: row, msg: msg };
    }

    function paintCv(body, title) {
      title.textContent = "CV / BP";
      body.appendChild(el("p", { class: "tool-note" }, "On this device only. Readings clear when you close or reset. Nothing is written to the chart."));
      body.appendChild(tabRow([
        ["bp", "BP"],
        ["lipids", "Lipids"],
        ["sick", "Sick day"],
      ], bp.tab, function (tab) { bp.tab = tab; openDrawer(paintCv, "cv"); }, "cv"));
      if (bp.tab === "lipids") paintLipids(body);
      else if (bp.tab === "sick") paintSick(body);
      else paintBp(body);
    }

    function paintBp(body) {
      body.appendChild(chipRow([["clinic", "Clinic BP"], ["home", "Home BP"]], bp.setting, function (setting) {
        bp.setting = setting;
        openDrawer(paintCv, "cv");
      }, "bpSetting-"));
      bp.readings.forEach(function (reading, index) {
        const pair = el("div", { class: "bp-pair" });
        pair.appendChild(textField("bpSys" + (index + 1), "Systolic " + (index + 1), reading.systolic, function (value) {
          bp.readings[index].systolic = value;
          paintBpResult();
        }));
        pair.appendChild(textField("bpDia" + (index + 1), "Diastolic " + (index + 1), reading.diastolic, function (value) {
          bp.readings[index].diastolic = value;
          paintBpResult();
        }));
        body.appendChild(pair);
      });
      body.appendChild(el("p", { id: "bpResult", class: "tool-note" }, "Enter 2 or 3 readings. The third can stay blank."));
      const actions = actionRow("bpInsert", "Insert BP summary", function (msg) {
        const result = api.averageBp({ setting: bp.setting, readings: bp.readings });
        if (!result.ok) { msg.textContent = result.error; return; }
        insertLine(result.line, msg);
      });
      const reset = el("button", { type: "button", class: "fill-quick-chip", id: "bpReset" }, "Reset");
      reset.addEventListener("click", function () { freshBp(); openDrawer(paintCv, "cv"); });
      actions.row.appendChild(reset);
      body.appendChild(actions.row);
      body.appendChild(actions.msg);
      paintBpResult();
    }

    function paintBpResult() {
      const node = document.getElementById("bpResult");
      if (!node) return;
      const any = bp.readings.some(function (row) { return String(row.systolic || row.diastolic || "").trim(); });
      const result = api.averageBp({ setting: bp.setting, readings: bp.readings });
      node.className = "tool-note" + (result.ok && result.crisis ? " dose-caution" : "");
      if (result.ok) node.textContent = result.summary;
      else node.textContent = any ? result.error : "Enter 2 or 3 readings. The third can stay blank.";
    }

    function paintLipids(body) {
      body.appendChild(chipRow(api.LIPID_TIERS.map(function (tier) { return [tier.id, tier.label]; }), lipidTier.id, function (id) {
        lipidTier.id = id;
        openDrawer(paintCv, "cv");
      }, "lipidTier-"));
      const guide = api.lipidGuide(lipidTier.id);
      const card = el("section", { class: "ref-card", id: "lipidCard" });
      card.appendChild(el("h3", { class: "dose-name" }, guide.label + " risk"));
      card.appendChild(el("p", { class: "tool-note" }, guide.detail));
      card.appendChild(el("p", { id: "lipidTarget", class: "tool-note" }, "LDL-C target " + guide.ldl + " mmol/L."));
      if (guide.statins.length) card.appendChild(bullets(guide.statins));
      if (guide.ezetimibe) card.appendChild(el("p", { id: "lipidEzetimibe", class: "tool-note" }, guide.ezetimibe));
      body.appendChild(card);
      const actions = actionRow("lipidInsert", "Insert lipid target line", function (msg) {
        insertLine(guide.line, msg);
      });
      body.appendChild(actions.row);
      body.appendChild(actions.msg);
    }

    function paintSick(body) {
      const sheet = api.sickDay();
      body.appendChild(el("h3", { class: "dose-name" }, "SADMANS"));
      sheet.rules.forEach(function (rule) {
        const card = el("section", { class: "ref-card", id: "sadmans-" + rule.id });
        card.appendChild(el("h3", { class: "dose-name" }, rule.letter + " — " + rule.name));
        card.appendChild(el("p", { class: "tool-note" }, rule.why));
        body.appendChild(card);
      });
      body.appendChild(el("h3", { class: "ref-band" }, "Titration pearls"));
      sheet.pearls.forEach(function (pearl) {
        const card = el("section", { class: "ref-card", id: "pearl-" + pearl.id });
        card.appendChild(el("h3", { class: "dose-name" }, pearl.title));
        card.appendChild(el("p", { class: "tool-note" }, pearl.text));
        body.appendChild(card);
      });
      body.appendChild(el("pre", { id: "sickPatient", class: "patient-copy" }, sheet.patient));
      const actions = actionRow("sickInsert", "Insert sick-day advice", function (msg) {
        insertLine(sheet.clinical, msg);
      }, "sickCopy", "Copy patient sick-day copy", function () { return sheet.patient; });
      body.appendChild(actions.row);
      body.appendChild(actions.msg);
    }

    function paintResp(body, title) {
      title.textContent = "Resp / Asthma";
      body.appendChild(el("p", { class: "tool-note" }, "On this device only. Scores clear when you close or reset."));
      body.appendChild(tabRow([
        ["act", "ACT"],
        ["pefr", "PEFR"],
        ["inhalers", "Inhalers"],
        ["plan", "Action plan"],
      ], resp.tab, function (tab) { resp.tab = tab; openDrawer(paintResp, "resp"); }, "resp"));
      if (resp.tab === "pefr") paintPefr(body);
      else if (resp.tab === "inhalers") paintInhalers(body);
      else if (resp.tab === "plan") paintPlan(body);
      else paintAct(body);
    }

    function paintAct(body) {
      api.ACT_ITEMS.forEach(function (item, index) {
        body.appendChild(el("h3", { class: "dose-name" }, (index + 1) + ". " + item.prompt));
        body.appendChild(chipRow(item.options.map(function (option) { return [option.score, option.label]; }), resp.act[index], function (score) {
          resp.act[index] = score;
          openDrawer(paintResp, "resp");
        }, "act-" + index + "-"));
      });
      const score = api.actScore(resp.act.map(function (value) { return value === "" ? NaN : Number(value); }));
      body.appendChild(el("p", { id: "actResult", class: "tool-note" }, score.ok ? score.line : "Answer all 5 items. Score 5-25."));
      const actActions = actionRow("actInsert", "Insert score", function (msg) {
        const next = api.actScore(resp.act.map(function (value) { return value === "" ? NaN : Number(value); }));
        if (!next.ok) { msg.textContent = next.error; return; }
        insertLine(next.line, msg);
      });
      body.appendChild(actActions.row);
      body.appendChild(actActions.msg);
      body.appendChild(el("h3", { class: "ref-band" }, "mMRC"));
      body.appendChild(chipRow(api.MMRC.map(function (row) { return [row.grade, "Grade " + row.grade]; }), resp.mmrc, function (grade) {
        resp.mmrc = grade;
        openDrawer(paintResp, "resp");
      }, "mmrc-"));
      const grade = resp.mmrc === "" ? null : api.mmrcGrade(resp.mmrc);
      body.appendChild(el("p", { id: "mmrcResult", class: "tool-note" }, grade && grade.ok ? grade.label : "Grade 0 is strenuous exercise only. Grade 4 is housebound."));
      const mmrcActions = actionRow("mmrcInsert", "Insert score", function (msg) {
        const next = api.mmrcGrade(resp.mmrc);
        if (!next.ok) { msg.textContent = next.error; return; }
        insertLine(next.line, msg);
      });
      body.appendChild(mmrcActions.row);
      body.appendChild(mmrcActions.msg);
    }

    function paintPefr(body) {
      body.appendChild(chipRow([["female", "Female"], ["male", "Male"]], resp.sex, function (sex) {
        resp.sex = sex;
        openDrawer(paintResp, "resp");
      }, "pefrSex-"));
      const grid = el("div", { class: "chronic-grid" });
      grid.appendChild(textField("pefrAge", "Age (years)", resp.age, function (value) { resp.age = value; paintPefrResult(); }));
      grid.appendChild(textField("pefrHeight", "Height (cm)", resp.height, function (value) { resp.height = value; paintPefrResult(); }));
      grid.appendChild(textField("pefrMeasured", "Measured PEFR (L/min)", resp.measured, function (value) { resp.measured = value; paintPefrResult(); }));
      grid.appendChild(textField("pefrBest", "Personal best (L/min)", resp.personalBest, function (value) { resp.personalBest = value; paintPefrResult(); }));
      body.appendChild(grid);
      body.appendChild(el("p", { id: "pefrResult", class: "tool-note" }, "Adult EU / Nunn-Gregg reference. Personal best is optional."));
      const actions = actionRow("pefrInsert", "Insert PEFR line", function (msg) {
        const result = currentPefr();
        if (!result.ok) { msg.textContent = result.error; return; }
        insertLine(result.line, msg);
      });
      const reset = el("button", { type: "button", class: "fill-quick-chip", id: "pefrReset" }, "Reset");
      reset.addEventListener("click", function () { freshResp(); resp.tab = "pefr"; openDrawer(paintResp, "resp"); });
      actions.row.appendChild(reset);
      body.appendChild(actions.row);
      body.appendChild(actions.msg);
      paintPefrResult();
    }

    function currentPefr() {
      return api.pefrAssessment({
        sex: resp.sex,
        age: resp.age,
        height: resp.height,
        measured: resp.measured,
        personalBest: resp.personalBest,
      });
    }

    function paintPefrResult() {
      const node = document.getElementById("pefrResult");
      if (!node) return;
      const result = currentPefr();
      node.className = "tool-note" + (result.ok ? " zone-" + result.zone : "");
      node.textContent = result.ok ? result.line : result.error;
    }

    function paintInhalers(body) {
      const track1 = el("section", { class: "ref-card" });
      track1.appendChild(el("h3", { class: "dose-name" }, api.GINA.track1.title));
      track1.appendChild(el("p", { class: "tool-note" }, api.GINA.track1.summary));
      track1.appendChild(bullets(api.GINA.track1.steps));
      body.appendChild(track1);
      const track2 = el("section", { class: "ref-card" });
      track2.appendChild(el("h3", { class: "dose-name" }, api.GINA.track2.title));
      track2.appendChild(el("p", { class: "tool-note" }, api.GINA.track2.summary));
      track2.appendChild(bullets(api.GINA.track2.steps));
      body.appendChild(track2);
      body.appendChild(el("h3", { class: "ref-band" }, "GOLD ABE"));
      api.GOLD.forEach(function (group) {
        const card = el("section", { class: "ref-card", id: "gold-" + group.id });
        card.appendChild(el("h3", { class: "dose-name" }, group.label));
        card.appendChild(el("p", { class: "tool-note" }, group.who));
        card.appendChild(el("p", { class: "tool-note" }, group.rx));
        body.appendChild(card);
      });
      body.appendChild(el("h3", { class: "ref-band" }, "Device"));
      body.appendChild(chipRow(api.DEVICES.map(function (device) { return [device.id, device.name]; }), resp.device, function (id) {
        resp.device = id;
        openDrawer(paintResp, "resp");
      }, "device-"));
      const device = api.DEVICES.filter(function (row) { return row.id === resp.device; })[0];
      if (device) body.appendChild(bullets(device.steps));
      const actions = actionRow("deviceInsert", "Insert technique line", function (msg) {
        const line = api.deviceLine(resp.device);
        if (!line.ok) { msg.textContent = line.error; return; }
        insertLine(line.line, msg);
      });
      body.appendChild(actions.row);
      body.appendChild(actions.msg);
    }

    function currentPlan() {
      return api.asthmaPlan({
        preventer: resp.preventer,
        preventerPuffs: resp.preventerPuffs,
        reliever: resp.reliever,
        relieverPuffs: resp.relieverPuffs,
        personalBest: resp.planBest,
      });
    }

    function paintPlan(body) {
      const grid = el("div", { class: "chronic-grid" });
      grid.appendChild(plainField("planPreventer", "Preventer", resp.preventer, function (value) { resp.preventer = value; paintPlanResult(); }));
      grid.appendChild(plainField("planPreventerPuffs", "Preventer puffs", resp.preventerPuffs, function (value) { resp.preventerPuffs = value; paintPlanResult(); }));
      grid.appendChild(plainField("planReliever", "Reliever", resp.reliever, function (value) { resp.reliever = value; paintPlanResult(); }));
      grid.appendChild(plainField("planRelieverPuffs", "Reliever puffs", resp.relieverPuffs, function (value) { resp.relieverPuffs = value; paintPlanResult(); }));
      body.appendChild(grid);
      body.appendChild(textField("planBest", "Personal best (L/min)", resp.planBest, function (value) { resp.planBest = value; paintPlanResult(); }));
      body.appendChild(el("pre", { id: "planPatient", class: "patient-copy" }, ""));
      const actions = actionRow("planInsert", "Insert summary", function (msg) {
        const sheet = currentPlan();
        if (!sheet.ok) { msg.textContent = sheet.error; return; }
        insertLine(sheet.summary, msg);
      }, "planCopy", "Copy patient copy", function () {
        const sheet = currentPlan();
        return sheet.ok ? sheet.patient : "";
      });
      if (window.Phase5Ui) {
        window.Phase5Ui.addPrintControl(actions.row, {
          id: "planPrint",
          title: "Asthma action plan",
          text: function () {
            const sheet = currentPlan();
            return sheet.ok ? sheet.patient : "";
          },
        });
      }
      body.appendChild(actions.row);
      body.appendChild(actions.msg);
      paintPlanResult();
    }

    function paintPlanResult() {
      const node = document.getElementById("planPatient");
      if (!node) return;
      const sheet = currentPlan();
      node.textContent = sheet.ok ? sheet.patient : sheet.error;
    }

    function paintWh(body, title) {
      title.textContent = "WH / STI / Travel";
      body.appendChild(el("p", { class: "tool-note" }, "On this device only. Choices clear when you close or reset."));
      body.appendChild(tabRow([
        ["cocp", "Pill / EC"],
        ["sti", "STI"],
        ["travel", "Travel"],
      ], wh.tab, function (tab) { wh.tab = tab; openDrawer(paintWh, "wh"); }, "wh"));
      if (wh.tab === "sti") paintSti(body);
      else if (wh.tab === "travel") paintTravel(body);
      else paintCocp(body);
    }

    function paintCocp(body) {
      body.appendChild(el("h3", { class: "dose-name" }, "Missed combined pill"));
      body.appendChild(chipRow([["1", "1 missed"], ["2", "2 or more"]], wh.count, function (count) {
        wh.count = count;
        openDrawer(paintWh, "wh");
      }, "cocpCount-"));
      body.appendChild(chipRow([["1", "Week 1"], ["2", "Week 2"], ["3", "Week 3"]], wh.week, function (week) {
        wh.week = week;
        openDrawer(paintWh, "wh");
      }, "cocpWeek-"));
      const advice = wh.count && wh.week ? api.missedPill({ count: wh.count, week: wh.week }) : { ok: false, error: "Choose how many pills and which week." };
      const result = el("div", { id: "cocpResult" });
      if (advice.ok) result.appendChild(bullets(advice.steps));
      else result.appendChild(el("p", { class: "tool-note" }, advice.error));
      body.appendChild(result);
      const cocpActions = actionRow("cocpInsert", "Insert counselling line", function (msg) {
        const next = api.missedPill({ count: wh.count, week: wh.week });
        if (!next.ok) { msg.textContent = next.error; return; }
        insertLine(next.line, msg);
      });
      body.appendChild(cocpActions.row);
      body.appendChild(cocpActions.msg);
      body.appendChild(el("h3", { class: "ref-band" }, "Emergency contraception"));
      api.EC_OPTIONS.forEach(function (option) {
        const card = el("section", { class: "ref-card", id: "ec-" + option.id });
        card.appendChild(el("h3", { class: "dose-name" }, option.name));
        card.appendChild(el("p", { class: "tool-note" }, option.window));
        card.appendChild(el("p", { class: "tool-note" }, option.note));
        body.appendChild(card);
      });
      body.appendChild(el("h3", { class: "ref-band" }, "Combined pill: do not use"));
      api.COCP_CI.forEach(function (row) {
        const card = el("section", { class: "ref-card", id: "ukmec-" + row.id });
        card.appendChild(el("h3", { class: "dose-name" }, row.title));
        card.appendChild(el("p", { class: "tool-note" }, row.grade + ". " + row.detail));
        body.appendChild(card);
      });
    }

    function paintSti(body) {
      api.STI_TOPICS.forEach(function (topic) {
        const card = el("section", { class: "ref-card", id: "sti-" + topic.id });
        card.appendChild(el("h3", { class: "dose-name" }, topic.title));
        card.appendChild(bullets(topic.points));
        body.appendChild(card);
      });
      const actions = actionRow("stiInsert", "Insert STI counselling line", function (msg) {
        insertLine(api.STI_COUNSEL, msg);
      });
      body.appendChild(actions.row);
      body.appendChild(actions.msg);
    }

    function paintTravel(body) {
      body.appendChild(chipRow(api.TRAVEL_REGIONS.map(function (region) { return [region.id, region.label]; }), wh.region, function (id) {
        wh.region = id;
        openDrawer(paintWh, "wh");
      }, "travel-"));
      const plan = api.travelPlan(wh.region);
      const card = el("section", { class: "ref-card", id: "travelCard" });
      card.appendChild(el("h3", { class: "dose-name" }, plan.label));
      plan.vaccines.forEach(function (vaccine) {
        card.appendChild(el("p", { class: "tool-note", id: "vax-" + vaccine.id }, vaccine.name + (vaccine.note ? ". " + vaccine.note : "")));
      });
      card.appendChild(el("p", { id: "travelMalaria", class: "tool-note" }, "Malaria: " + plan.malaria));
      body.appendChild(card);
      body.appendChild(el("h3", { class: "ref-band" }, "Standby kit"));
      body.appendChild(bullets(plan.standby.map(function (item) { return item.name + ". " + item.note; })));
      const actions = actionRow("travelInsert", "Insert travel checklist", function (msg) {
        insertLine(plan.line, msg);
      });
      const reset = el("button", { type: "button", class: "fill-quick-chip", id: "whReset" }, "Reset");
      reset.addEventListener("click", function () { freshWh(); wh.tab = "travel"; openDrawer(paintWh, "wh"); });
      actions.row.appendChild(reset);
      body.appendChild(actions.row);
      body.appendChild(actions.msg);
    }

    function savedMacros() {
      const saved = store();
      if (!saved || !saved.readMacros) return [];
      return saved.readMacros(localStorage);
    }

    function renderMacroBar() {
      const anchor = document.getElementById("fillHubRow");
      if (!anchor) return;
      let bar = document.getElementById("macroBar");
      if (!bar) {
        bar = el("div", { id: "macroBar", class: "fill-quick-row fill-hub-row macro-bar" });
        anchor.insertAdjacentElement("afterend", bar);
      }
      bar.replaceChildren();
      savedMacros().forEach(function (macro) {
        const button = el("button", { type: "button", class: "fill-quick-chip macro-chip", id: "macroChip-" + macro.id }, macro.label);
        button.addEventListener("click", function () { insertLine(macro.text, null); });
        bar.appendChild(button);
      });
      const edit = el("button", { type: "button", class: "fill-quick-chip", id: "macroEdit" }, "Macros");
      edit.addEventListener("click", function () { open("macros"); });
      bar.appendChild(edit);
    }

    function paintMacros(body, title) {
      title.textContent = "Quick macros";
      body.appendChild(el("p", { class: "tool-note" }, "Saved on this device only, and included in the settings backup. A phone number or NRIC is rejected."));
      if (density === "compact") body.appendChild(el("p", { id: "macroDensity", class: "tool-note" }, "Compact spacing is on."));
      const saved = store();
      if (!saved) {
        body.appendChild(el("p", { class: "tool-note" }, "Macros could not be saved on this device."));
        return;
      }
      savedMacros().forEach(function (macro, index, list) {
        const card = el("section", { class: "macro-row", id: "macroRow-" + macro.id });
        function fields() {
          const labelInput = document.getElementById("macroLabel-" + macro.id);
          const textInput = document.getElementById("macroText-" + macro.id);
          return {
            label: labelInput ? labelInput.value : macro.label,
            text: textInput ? textInput.value : macro.text,
          };
        }
        card.appendChild(plainField("macroLabel-" + macro.id, "Label", macro.label, function () {
          const result = saved.updateMacro(localStorage, macro.id, fields());
          const msg = document.getElementById("macroMsg");
          if (msg) msg.textContent = result.ok ? "" : result.error;
          if (result.ok) renderMacroBar();
        }));
        card.appendChild(areaField("macroText-" + macro.id, "Line", macro.text, function () {
          const result = saved.updateMacro(localStorage, macro.id, fields());
          const msg = document.getElementById("macroMsg");
          if (msg) msg.textContent = result.ok ? "" : result.error;
          if (result.ok) renderMacroBar();
        }));
        const row = el("div", { class: "fill-quick-row" });
        const up = el("button", { type: "button", class: "fill-quick-chip", id: "macroUp-" + macro.id }, "Up");
        const down = el("button", { type: "button", class: "fill-quick-chip", id: "macroDown-" + macro.id }, "Down");
        const insert = el("button", { type: "button", class: "tool-insert", id: "macroInsert-" + macro.id }, "Insert");
        const copy = el("button", { type: "button", class: "fill-quick-chip", id: "macroCopy-" + macro.id }, "Copy");
        const remove = el("button", { type: "button", class: "fill-quick-chip", id: "macroRemove-" + macro.id }, "Remove");
        up.disabled = index === 0;
        down.disabled = index === list.length - 1;
        up.addEventListener("click", function () { saved.moveMacro(localStorage, macro.id, -1); openDrawer(paintMacros, "macros"); });
        down.addEventListener("click", function () { saved.moveMacro(localStorage, macro.id, 1); openDrawer(paintMacros, "macros"); });
        insert.addEventListener("click", function () {
          const msg = document.getElementById("macroMsg");
          const result = saved.updateMacro(localStorage, macro.id, fields());
          if (!result.ok) { if (msg) msg.textContent = result.error; return; }
          const row = result.macros.filter(function (item) { return item.id === macro.id; })[0];
          insertLine(row ? row.text : "", msg);
        });
        copy.addEventListener("click", function () {
          const current = fields();
          if (!window.Phase4Tools.phiFree(current.text)) {
            const msg = document.getElementById("macroMsg");
            if (msg) msg.textContent = "That line looks like a phone number or NRIC.";
            return;
          }
          copyText(current.text, copy);
        });
        remove.addEventListener("click", function () { saved.removeMacro(localStorage, macro.id); openDrawer(paintMacros, "macros"); });
        row.appendChild(up);
        row.appendChild(down);
        row.appendChild(insert);
        row.appendChild(copy);
        row.appendChild(remove);
        card.appendChild(row);
        body.appendChild(card);
      });
      const add = el("section", { class: "macro-row", id: "macroAddRow" });
      add.appendChild(el("h3", { class: "dose-name" }, "Add a line"));
      let draftLabel = "";
      let draftText = "";
      add.appendChild(plainField("macroNewLabel", "Label", "", function (value) { draftLabel = value; }));
      add.appendChild(areaField("macroNewText", "Line", "", function (value) { draftText = value; }));
      const addBtn = el("button", { type: "button", class: "tool-insert", id: "macroAdd" }, "Add macro");
      addBtn.addEventListener("click", function () {
        const result = saved.addMacro(localStorage, { label: draftLabel, text: draftText });
        const msg = document.getElementById("macroMsg");
        if (!result.ok) { if (msg) msg.textContent = result.error; return; }
        openDrawer(paintMacros, "macros");
      });
      add.appendChild(addBtn);
      body.appendChild(add);
      const reset = el("button", { type: "button", class: "fill-quick-chip", id: "macroReset" }, "Reset defaults");
      reset.addEventListener("click", function () { saved.resetMacros(localStorage); openDrawer(paintMacros, "macros"); });
      body.appendChild(reset);
      body.appendChild(el("p", { id: "macroMsg", class: "tool-note" }, ""));
      renderMacroBar();
    }

    function paintDensity(body, title) {
      title.textContent = "Density";
      body.appendChild(el("p", { class: "tool-note" }, "Comfortable is the usual spacing. Compact fits more on a clinic monitor. Saved on this device only."));
      const row = el("div", { class: "fill-quick-row" });
      [["comfortable", "Comfortable"], ["compact", "Compact"]].forEach(function (pair) {
        const button = el("button", { type: "button", class: "fill-quick-chip", id: "density-" + pair[0] }, pair[1]);
        button.setAttribute("aria-pressed", density === pair[0] ? "true" : "false");
        button.addEventListener("click", function () {
          applyDensity(pair[0]);
          openDrawer(paintDensity, "density");
        });
        row.appendChild(button);
      });
      body.appendChild(row);
      body.appendChild(el("p", { id: "densityNow", class: "tool-note" }, density === "compact" ? "Compact spacing is on." : "Comfortable spacing is on."));
    }

    function ensureShortcuts() {
      if (document.getElementById("shortcutSheet")) return;
      const sheet = el("div", {
        id: "shortcutSheet",
        class: "shortcut-sheet",
        hidden: "",
        role: "dialog",
        "aria-modal": "true",
        "aria-labelledby": "shortcutTitle",
      });
      const card = el("div", { class: "shortcut-card" });
      const head = el("div", { class: "shortcut-head" });
      head.appendChild(el("h2", { id: "shortcutTitle", class: "tool-drawer-title" }, "Shortcuts"));
      const close = el("button", { type: "button", id: "shortcutClose", class: "fill-quick-chip" }, "Close");
      close.addEventListener("click", closeShortcuts);
      head.appendChild(close);
      card.appendChild(head);
      card.appendChild(el("p", { class: "tool-note" }, "These work when you are not typing in a field."));
      const list = el("ul", { id: "shortcutList", class: "shortcut-list" });
      api.SHORTCUTS.forEach(function (row) {
        const item = el("li", { id: "shortcut-" + row.id });
        item.appendChild(el("kbd", null, row.keys));
        item.appendChild(el("span", null, row.what));
        list.appendChild(item);
      });
      card.appendChild(list);
      sheet.appendChild(card);
      sheet.addEventListener("click", function (event) { if (event.target === sheet) closeShortcuts(); });
      (document.getElementById("app") || document.body).appendChild(sheet);
      hide(sheet, true);
    }

    function shortcutOpen() {
      const sheet = document.getElementById("shortcutSheet");
      return !!(sheet && !sheet.hidden);
    }

    function openShortcuts() {
      ensureShortcuts();
      const drawer = document.getElementById("toolDrawer");
      if (drawer) { hide(drawer, true); drawer.dataset.tool = ""; }
      hide(document.getElementById("shortcutSheet"), false);
    }

    function closeShortcuts() {
      hide(document.getElementById("shortcutSheet"), true);
    }

    function open(action) {
      if (action === "cv") openDrawer(paintCv, "cv");
      else if (action === "resp") openDrawer(paintResp, "resp");
      else if (action === "wh") openDrawer(paintWh, "wh");
      else if (action === "macros") openDrawer(paintMacros, "macros");
      else if (action === "density") openDrawer(paintDensity, "density");
      else if (action === "shortcuts") openShortcuts();
    }

    function onKey(event) {
      if (!api.shortcutKey(event)) return false;
      event.preventDefault();
      if (shortcutOpen()) closeShortcuts();
      else openShortcuts();
      return true;
    }

    function demo(kind) {
      if (kind === "cv") {
        freshBp();
        bp.readings = [
          { systolic: "142", diastolic: "88" },
          { systolic: "138", diastolic: "86" },
          { systolic: "146", diastolic: "90" },
        ];
        open("cv");
        return;
      }
      if (kind === "pefr") {
        freshResp();
        resp.tab = "pefr";
        resp.sex = "female";
        resp.age = "30";
        resp.height = "165";
        resp.measured = "360";
        open("resp");
        return;
      }
      if (kind === "sti") {
        freshWh();
        wh.tab = "sti";
        open("wh");
        return;
      }
      if (kind === "macros") {
        applyDensity("compact");
        open("macros");
        return;
      }
      if (kind === "shortcuts") openShortcuts();
    }

    const phase2 = window.__phase2;
    if (phase2 && !phase2.__phase7Wrapped) {
      const prev = phase2.closeTop;
      phase2.closeTop = function () {
        if (shortcutOpen()) {
          closeShortcuts();
          return true;
        }
        return prev ? prev() : false;
      };
      phase2.__phase7Wrapped = true;
    }

    applyDensity(readDensity(), true);
    renderMacroBar();

    return {
      open: open,
      demo: demo,
      onKey: onKey,
      openShortcuts: openShortcuts,
      closeShortcuts: closeShortcuts,
      density: function () { return density; },
      renderMacros: renderMacroBar,
    };
  }

  return { mount: mount };
});
