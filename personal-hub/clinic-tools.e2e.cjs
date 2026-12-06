// Headless end-to-end check of the Shift check and Air Doctor cards on the
// Work tab of the real personal-hub/index.html (they used to live in the Clinic
// app; the last test checks they are gone from there).
// Run from the repo root: CHROME_PATH=/opt/google/chrome/chrome node --test personal-hub/clinic-tools.e2e.cjs
//
// The Supabase scripts are swapped for an in-memory stub (calendar fixture,
// app_state rows) and the clock is frozen, so nothing leaves the machine and
// no real data is involved. Everything in the fixture is fictional.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

const ROOT = path.resolve(__dirname, "..");
const CHROME = process.env.CHROME_PATH || "google-chrome";

const STUB = `<script>
(function () {
  var RealDate = Date;
  var fixed = RealDate.parse("2026-12-06T04:00:00Z"); // Sun 6 Dec 2026, noon in Singapore
  function FakeDate() { return arguments.length ? new (Function.prototype.bind.apply(RealDate, [null].concat([].slice.call(arguments))))() : new RealDate(fixed); }
  FakeDate.prototype = RealDate.prototype; FakeDate.now = function () { return fixed; };
  FakeDate.parse = RealDate.parse; FakeDate.UTC = RealDate.UTC; window.Date = FakeDate;

  var errors = []; window.__errors = errors;
  window.addEventListener("error", function (e) { errors.push(String(e.message)); });

  function ev(id, date, kind, extra) { return Object.assign({ id: id, date: date, kind: kind, allDay: true, start: null, end: null, label: kind }, extra || {}); }
  var events = [
    ev("a1", "2026-12-07", "clinic", { label: "Inspire Medical Clinic" }),
    ev("a2", "2026-12-08", "tm-wc", { allDay: false, start: "08:00", end: "13:00", label: "WhiteCoat TM" }),
    ev("a3", "2026-12-08", "tm-fhg", { allDay: false, start: "08:00", end: "13:00", label: "FHG TM" }),
    ev("a4", "2026-12-09", "tm-wc", { allDay: false, start: "08:00", end: "13:00", label: "WhiteCoat TM" }),
    ev("t1", "2027-01-15", "away", { label: "Example trip" }),
    ev("t2", "2027-01-16", "away", { label: "Example trip" }),
    ev("t3", "2027-01-17", "away", { label: "Example trip" }),
    ev("t4", "2027-01-18", "away", { label: "Example trip" }),
    ev("t5", "2027-01-18", "clinic", { label: "Inspire Medical Clinic" })
  ];
  var flags = new URLSearchParams(location.search);
  var roster = [
    { date: "2026-12-06", kind: "doctor", name: "AB" },
    { date: "2027-01-16", kind: "locum", name: "Pat" },
    { date: "2027-01-18", kind: "locum", name: "Zed Locum" }
  ];
  window.__rows = {}; window.__pushes = []; window.__calls = [];
  // ?auto=1: what the clinic-auto function and the calendar function add by themselves.
  var autoAway = [{ date: "2026-12-11", kind: "s4k" }, { date: "2027-01-08", kind: "leave" }];
  if (flags.has("auto")) {
    window.__rows.airdoctor = { version: 1, settings: { financeTo: "", signOff: "" }, bookings: {
      "111111": { ref: "111111", date: "2026-12-06", time: "14:00", covered: false, steps: {}, src: "email", updatedAt: "2026-12-05T00:00:00.000Z" },
      "222222": { ref: "222222", date: "2026-12-07", time: "10:00", covered: false, steps: {}, src: "email", status: "cancelled", updatedAt: "2026-12-05T00:00:00.000Z" },
      "333333": { ref: "333333", date: "2026-12-08", time: "", covered: false, steps: {}, updatedAt: "2026-12-05T00:00:00.000Z" }
    } };
    window.__rows.clinicshift = { version: 1, away: [], parkwayTold: {}, parkwayEmail: { "2027-01-15": "2026-12-04" } };
  }
  window.SupaSync = {
    configured: true,
    mountAuthGate: function (el, cb) { if (el) el.style.display = "none"; cb({ id: "u" }); },
    getClient: function () {
      return { from: function () { return { select: function () { return { eq: function (_c, app) { return { maybeSingle: function () {
        if (flags.has("failread")) return Promise.resolve({ data: null, error: { message: "offline" } });
        return Promise.resolve({ data: window.__rows[app] ? { state: window.__rows[app] } : null, error: null });
      } }; } }; } }; } };
    },
    pullState: function () { return Promise.resolve(null); },
    pushState: function () {},
    pushStateNow: function (app, state) { window.__rows[app] = JSON.parse(JSON.stringify(state)); window.__pushes.push(app); return Promise.resolve(true); },
    invokeFunction: function (name, body) {
      // The hub's own calls are recorded as ":hub"; the Work cards always ask for away days.
      window.__calls.push(name + ":" + (body && body.away ? body.from : "hub"));
      if (name === "personal-calendar") {
        if (flags.has("nocal")) return Promise.resolve({ ok: false, error: "down" });
        var from = body.from, d = new RealDate(from + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 27);
        var last = d.toISOString().slice(0, 10);
        var data = { connected: true, from: from, days: 28, events: events.filter(function (e) { return e.date >= from && e.date <= last; }) };
        if (body.away && flags.has("auto")) data.autoAway = autoAway.filter(function (a) { return a.date >= from && a.date <= last; });
        if (body.roster && !flags.has("noroster")) {
          data.roster = roster.filter(function (r) { return r.date >= from && r.date <= last; });
          data.rosterStatus = "ok";
        } else if (body.roster) data.rosterStatus = "not_configured";
        return Promise.resolve({ ok: true, data: data });
      }
      return Promise.resolve({ ok: false, error: "not stubbed" });
    },
    signOut: function () {}
  };
})();
</script>`;

const DRIVER = `<script>
(function () {
  var out = { steps: {} };
  function q(s) { return document.querySelector(s); }
  function text(s) { var e = q(s); return e ? e.textContent.replace(/\\s+/g, " ").trim() : null; }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function submit(sel, values) {
    var f = q(sel); Object.keys(values).forEach(function (k) { f.elements[k].value = values[k]; });
    f.requestSubmit();
  }
  function click(sel) { q(sel).click(); }
  function done() {
    out.errors = window.__errors; out.rows = window.__rows; out.pushes = window.__pushes; out.calls = window.__calls;
    out.local = {}; for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); out.local[k] = localStorage.getItem(k); }
    var pre = document.createElement("pre"); pre.id = "e2e-results"; pre.textContent = btoa(unescape(encodeURIComponent(JSON.stringify(out))));
    document.body.appendChild(pre);
  }
  (async function () {
    try {
      await wait(1500);
      // The cards live on the Work tab: open it like a tap would.
      q('.tabbar button[data-tab="work"]').click();
      await wait(600);
      if (/[?&](failread|nocal|noroster)/.test(location.search)) {
        out.steps.shiftText = text("#ctShift");
        submit('[data-ct-form="booking"]', { ref: "123456", date: "2026-12-06", time: "09:30" });
        await wait(400);
        out.steps.adText = text("#ctAd");
        out.steps.bookingCount = document.querySelectorAll("#ctAd .ct-booking").length;
        done();
        return;
      }
      if (/[?&]auto/.test(location.search)) {
        out.steps.shiftText = text("#ctShift");
        out.steps.adText = text("#ctAd");
        out.steps.summary = text("#ctAd .ct-summary");
        out.steps.upcomingRefs = [].map.call(document.querySelectorAll("#ctAd .ct-booking .num"), function (e) { return e.textContent; });
        out.steps.cancelledText = text("#ctAd .ct-chips");
        out.steps.pkBefore = [].map.call(document.querySelectorAll("#ctShift .ct-pk"), function (e) { return e.textContent.replace(/\s+/g, " ").trim(); });
        click('#ctShift [data-ct="untold"]');
        await wait(300);
        out.steps.pkAfterUndo = [].map.call(document.querySelectorAll("#ctShift .ct-pk"), function (e) { return e.textContent.replace(/\s+/g, " ").trim(); });
        submit('[data-ct-form="away"]', { kind: "here", from: "2027-01-08", to: "" });
        await wait(300);
        out.steps.shiftAfterHere = text("#ctShift");
        done();
        return;
      }
      out.steps.shiftText = text("#ctShift");
      out.steps.adText0 = text("#ctAd");
      out.steps.monthCount = document.querySelectorAll("#ctShift .ct-month").length;
      out.steps.firstMonthHead = text("#ctShift .ct-month-head");
      out.steps.tellButtons = document.querySelectorAll('#ctShift [data-ct="told"]').length;

      // Air Doctor: a bad ref is refused, a good one is added with a time.
      submit('[data-ct-form="booking"]', { ref: "Tan Ah Kow", date: "2026-12-06", time: "10:00" });
      await wait(200);
      out.steps.badRefMsg = text("#ctAd .ct-flag");
      out.steps.bookingsAfterBad = document.querySelectorAll("#ctAd .ct-booking").length;
      submit('[data-ct-form="booking"]', { ref: "#123456", date: "2026-12-06", time: "09:30" });
      await wait(300);
      submit('[data-ct-form="booking"]', { ref: "654321", date: "2026-12-06", time: "14:00" });
      await wait(300);
      out.steps.summary = text("#ctAd .ct-summary");
      out.steps.duty = text("#ctAd .ct-duty");
      out.steps.todayDuty = text("#ctAd .ct-booking");
      out.steps.bookingCount = document.querySelectorAll("#ctAd .ct-booking").length;
      out.steps.stepLabels = [].map.call(q("#ctAd .ct-booking").querySelectorAll(".ct-step"), function (e) { return e.textContent.replace(/\\s+/g, " ").trim(); });

      // A booking dated inside the trip: the clinic covers it (invoice after).
      submit('[data-ct-form="booking"]', { ref: "777777", date: "2027-01-16", time: "11:00" });
      await wait(300);
      var coverBox = q('#ctAd [data-ct="covered"][data-ref="777777"]');
      out.steps.coverChecked = !!coverBox && coverBox.checked;
      out.steps.coverDutyText = text("#ctAd");
      var otherBox = q('#ctAd [data-ct="covered"][data-ref="123456"]');
      out.steps.otherCoverChecked = !!otherBox && otherBox.checked;

      // Tick "Visit done" on the first booking.
      q('#ctAd [data-ct="step"][data-step="visit"]').click();
      await wait(300);
      out.steps.nextAfterVisit = text("#ctAd .ct-next");
      out.steps.batchBtn = text('#ctAd [data-ct="draft-batch"]');

      // Draft email: built on click, shown, never stored.
      q('#ctAd [data-ct="draft"]').click();
      await wait(200);
      out.steps.draftSubject = q("#ctDraftSubject") && q("#ctDraftSubject").value;
      out.steps.draftBody = q("#ctDraftBody") && q("#ctDraftBody").value;
      out.steps.draftMail = q("#ctDraftMail") && q("#ctDraftMail").getAttribute("href");
      click('#ctAd [data-ct="draft-close"]');
      await wait(100);
      out.steps.draftClosed = !q("#ctDraft");

      // Parkway: mark the first 'tell' item told.
      q('#ctShift [data-ct="told"]').click();
      await wait(300);
      out.steps.toldCount = document.querySelectorAll("#ctShift .ct-pk.done").length;

      // Hand-added away date.
      submit('[data-ct-form="away"]', { kind: "s4k", from: "2026-12-10", to: "" });
      await wait(300);
      out.steps.chip = text("#ctShift .ct-chip");
      out.steps.awayAfter = text("#ctShift .ct-blocks");

      // The Work tab sits in the hub's nav and shows only itself; the other tabs still work.
      out.steps.tabs = [].map.call(document.querySelectorAll(".tabbar button"), function (b) { return b.dataset.tab; });
      out.steps.workOn = q('.tabbar button[data-tab="work"]').classList.contains("is-on");
      out.steps.workShown = !q("#work-panel").hidden && q("#main").hidden;
      out.steps.cardsOutsideMain = !q("#main").contains(q("#clinicTools"));
      out.steps.title = text("#work-panel h1");
      q('.tabbar button[data-tab="health"]').click();
      await wait(300);
      out.steps.healthShown = q("#work-panel").hidden && !q("#main").hidden && /Health/.test(text("#main"));
      q('.tabbar button[data-tab="week"]').click();
      await wait(300);
      out.steps.weekShown = q("#work-panel").hidden && !q("#main").hidden && text("#main").length > 20;
      q('.tabbar button[data-tab="work"]').click();
      await wait(300);
      out.steps.cardsKept = document.querySelectorAll("#ctShift").length === 1 && document.querySelectorAll("#ctAd .ct-booking").length === 3 && localStorage.getItem("personalhub.activeTab") === "work";
    } catch (e) { out.driverError = String(e && e.stack || e); }
    done();
  })();
})();
</script>`;

function contentType(file) {
  if (file.endsWith(".html")) return "text/html; charset=utf-8";
  if (file.endsWith(".css")) return "text/css; charset=utf-8";
  if (file.endsWith(".js")) return "text/javascript; charset=utf-8";
  return "application/octet-stream";
}

const SUPABASE_SCRIPTS = /  <script src="\.\.\/shared\/supabase-config\.js"><\/script>\n  <script src="https:\/\/cdn\.jsdelivr\.net[^\n]*<\/script>\n  <script src="\.\.\/shared\/supabase-sync\.js(?:\?v=\w+)?"><\/script>\n/;

function startServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      const rel = decodeURIComponent(url.pathname);
      const file = path.join(ROOT, rel);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404);
        res.end("not found");
        return;
      }
      if (/^\/personal-hub\/index\.html$/.test(rel) && !url.searchParams.has("raw")) {
        let html = fs.readFileSync(file, "utf8");
        assert.ok(SUPABASE_SCRIPTS.test(html), "supabase script block not found in " + rel);
        html = html.replace(SUPABASE_SCRIPTS, "");
        html = html.replace("<head>", "<head>\n" + STUB);
        html = html.replace("</body>", DRIVER + "\n</body>");
        res.writeHead(200, { "Content-Type": contentType(file) });
        res.end(html);
        return;
      }
      if (rel.startsWith("/templates-app/")) {
        // The Clinic shell iframes the templates app; keep it out of this test.
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end("<!doctype html><title>stub</title>");
        return;
      }
      res.writeHead(200, { "Content-Type": contentType(file) });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
    server.on("error", reject);
  });
}

function runChrome(url, width, height, extra) {
  return new Promise((resolve, reject) => {
    const args = ["--headless=new", "--disable-gpu", "--no-sandbox", "--disable-dev-shm-usage", `--window-size=${width},${height}`, "--virtual-time-budget=20000", ...(extra || ["--dump-dom"]), url];
    const child = spawn(CHROME, args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    const timer = setTimeout(() => { child.kill("SIGKILL"); reject(new Error("chrome timed out: " + err.slice(-400))); }, 60000);
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out.includes("e2e-results")) reject(new Error("chrome exited " + code + " " + err.slice(-400)));
      else resolve(out);
    });
  });
}

function extract(dom) {
  const m = dom.match(/id="e2e-results">([^<]*)</);
  if (!m) throw new Error("no e2e-results in dump");
  const out = JSON.parse(Buffer.from(m[1], "base64").toString("utf8"));
  // The hub saves its own row on start; that is not what these tests are about.
  out.pushes = (out.pushes || []).filter((a) => a !== "personalhub");
  return out;
}

let env;
before(async () => { env = await startServer(); });
after(() => { env.server.close(); });

for (const page of ["/personal-hub/index.html"]) {
  test(`shift check and Air Doctor work on the Work tab of ${page}`, async () => {
    const r = extract(await runChrome(`http://127.0.0.1:${env.port}${page}`, 1000, 1400));
    const s = r.steps;
    assert.equal(r.driverError, undefined, r.driverError);
    assert.deepEqual(r.errors, [], "page errors");

    // Calendar read in 28-day windows from the 1st of this month.
    assert.deepEqual(r.calls.filter((c) => c.startsWith("personal-calendar:2")), ["personal-calendar:2026-12-01", "personal-calendar:2026-12-29", "personal-calendar:2027-01-26", "personal-calendar:2027-02-23"]);

    // Shift check: three months, WC and FHG side by side, away warning, Parkway action.
    assert.equal(s.monthCount, 3);
    assert.match(s.firstMonthHead, /December 2026/);
    assert.match(s.shiftText, /WhiteCoat/);
    assert.match(s.shiftText, /Fullerton/);
    assert.match(s.shiftText, /projected/);
    assert.match(s.shiftText, /confirmed/);
    assert.match(s.shiftText, /Example trip/);
    assert.match(s.shiftText, /Warn from Fri 18 Dec/); // trip starts 15 Jan: 28 days earlier
    assert.match(s.shiftText, /Inspire clinic cover: Mon 18 Jan Zed Locum\./);
    assert.match(s.shiftText, /Tell Parkway/);
    assert.ok(s.tellButtons >= 2, "Mark told buttons for 15 and 18 Jan");
    assert.equal(s.toldCount, 1);
    assert.match(s.chip, /S4K closed Thu 10 Dec/);
    assert.match(s.awayAfter, /Thu 10 Dec/);

    // Air Doctor: refs only, today's count and times, on duty, six steps.
    assert.match(s.badRefMsg, /digits only/);
    assert.equal(s.bookingsAfterBad, 0);
    assert.equal(s.bookingCount, 2);
    assert.equal(s.coverChecked, true);
    assert.equal(s.otherCoverChecked, false);
    assert.match(s.coverDutyText, /Coming up/);
    assert.match(s.coverDutyText, /Duty: Pat/);
    assert.match(s.summary, /2 bookings today at 09:30, 14:00/);
    assert.match(s.duty, /^On duty: AB\.$/);
    assert.match(s.todayDuty, /Duty: AB/);
    assert.deepEqual(s.stepLabels, ["Visit done", "Draft invoice", "Send invoice", "Confirm visit in Air Doctor system", "Payment received", "Record payment in Plato"]);
    assert.equal(s.nextAfterVisit, "Next: Draft invoice");
    assert.match(s.batchBtn, /Draft one email for 1 visit/);
    assert.equal(s.draftSubject, "#123456 Invoice");
    assert.match(s.draftBody, /visit #123456/);
    assert.match(s.draftMail, /^mailto:\?subject=%23123456%20Invoice/);
    assert.equal(s.draftClosed, true);

    // Storage: what is saved is refs, dates, times and ticks. No draft text, no names.
    const ad = r.rows.airdoctor;
    assert.deepEqual(Object.keys(ad.bookings).sort(), ["123456", "654321", "777777"]);
    assert.equal(ad.bookings["777777"].covered, true);
    assert.equal(ad.bookings["123456"].steps.visit, "2026-12-06");
    const stored = JSON.stringify(r.rows) + JSON.stringify(r.local);
    for (const word of ["Please find", "Regards", "Tan Ah Kow", "Invoice"]) assert.equal(stored.includes(word), false, word);
    assert.equal(r.rows.clinicshift.away.length, 1);
    assert.deepEqual(Object.keys(r.rows.clinicshift.parkwayTold), ["2027-01-15"]);
    // Besides the hub's own row, no other app_state row is written.
    assert.deepEqual(Object.keys(r.rows).filter((k) => k !== "personalhub").sort(), ["airdoctor", "clinicshift"]);

    // The tab: one new "Work" tab, shown on its own, the other tabs unaffected.
    assert.deepEqual(s.tabs, ["week", "work", "health", "diary", "workout", "money", "budget"]);
    assert.equal(s.workOn, true);
    assert.equal(s.workShown, true);
    assert.equal(s.cardsOutsideMain, true);
    assert.equal(s.title, "Work");
    assert.equal(s.healthShown, true);
    assert.equal(s.weekShown, true);
    assert.equal(s.cardsKept, true);
  });
}

test("away days, bookings and Parkway ticks that arrive by themselves are shown and can be overridden", async () => {
  const r = extract(await runChrome(`http://127.0.0.1:${env.port}/personal-hub/index.html?auto=1`, 1000, 1400));
  const s = r.steps;
  assert.equal(r.driverError, undefined, r.driverError);
  assert.deepEqual(r.errors, []);
  // Away days from the calendar function: S4K closed and leave, with Parkway's Friday 8 Jan to tell.
  assert.match(s.shiftText, /Fri 11 Dec\s*S4K closed/);
  assert.match(s.shiftText, /Fri 8 Jan\s*Leave/);
  assert.match(s.pkBefore.join("|"), /Fri 8 Jan.*Tell Parkway/);
  // A Sent email to Parkway named 15 Jan: ticked, and says so.
  assert.match(s.pkBefore.join("|"), /Fri 15 Jan.*Told \(auto, Fri 4 Dec\)/);
  // Bookings from Air Doctor's notices: counted, tagged, cancelled ones listed apart.
  assert.match(s.summary, /^1 booking today at 14:00$/);
  assert.match(s.adText, /from email/);
  assert.match(s.adText, /Cancelled by Air Doctor/);
  assert.match(s.cancelledText, /#222222/);
  assert.deepEqual(s.upcomingRefs.sort(), ["#111111", "#333333"]);
  assert.match(s.adText, /arrive on their own from Air Doctor/);
  // Undo beats the email tick, and the override is saved without touching the server-owned map.
  assert.doesNotMatch(s.pkAfterUndo.join("|"), /Told/);
  assert.deepEqual(r.rows.clinicshift.parkwayEmail, { "2027-01-15": "2026-12-04" });
  assert.deepEqual(r.rows.clinicshift.parkwayTold, {});
  assert.ok(r.rows.clinicshift.parkwayAt["2027-01-15"]);
  // "Not away" cancels the calendar's leave day.
  assert.doesNotMatch(s.shiftAfterHere, /Fri 8 Jan\s*Leave/);
  assert.equal(r.rows.clinicshift.away.length, 1);
  assert.equal(r.rows.clinicshift.away[0].kind, "here");
  // Bookings written by the function are untouched by the page.
  assert.deepEqual(Object.keys(r.rows.airdoctor.bookings).sort(), ["111111", "222222", "333333"]);
  assert.equal(r.rows.airdoctor.bookings["222222"].status, "cancelled");
});

test("an older calendar function (no autoAway) still works", async () => {
  const r = extract(await runChrome(`http://127.0.0.1:${env.port}/personal-hub/index.html?noroster=1`, 1000, 1400));
  assert.equal(r.driverError, undefined, r.driverError);
  assert.doesNotMatch(r.steps.shiftText, /Fri 11 Dec\s*S4K closed|Fri 8 Jan\s*Leave/);
});

test("if the cloud row cannot be read, nothing is pushed over it and the booking is kept on the device", async () => {
  const r = extract(await runChrome(`http://127.0.0.1:${env.port}/personal-hub/index.html?failread=1`, 1000, 1400));
  assert.equal(r.driverError, undefined, r.driverError);
  assert.deepEqual(r.errors, []);
  assert.equal(r.steps.bookingCount, 1);
  assert.match(r.steps.adText, /Cloud not reachable/);
  assert.deepEqual(r.pushes, []);
  assert.match(r.local["airdoctor-v1"], /123456/);
});

test("without the roster secret the card keeps the old wording", async () => {
  const r = extract(await runChrome(`http://127.0.0.1:${env.port}/personal-hub/index.html?noroster=1`, 1000, 1400));
  assert.equal(r.driverError, undefined, r.driverError);
  assert.deepEqual(r.errors, []);
  assert.match(r.steps.adText, /On duty: you/);
  assert.doesNotMatch(r.steps.adText, /Duty:/);
  assert.match(r.steps.shiftText, /Inspire clinic on Mon 18 Jan: arrange cover/);
  assert.doesNotMatch(r.steps.shiftText, /Inspire clinic cover:/);
});

test("if the calendar cannot be read, the shift check says so and Air Doctor still works", async () => {
  const r = extract(await runChrome(`http://127.0.0.1:${env.port}/personal-hub/index.html?nocal=1`, 1000, 1400));
  assert.equal(r.driverError, undefined, r.driverError);
  assert.match(r.steps.shiftText, /Could not read the calendar/);
  assert.equal(r.steps.bookingCount, 1);
  assert.match(r.steps.adText, /On duty: unknown/);
  assert.ok(r.pushes.includes("airdoctor"));
});

test("the Work tab loads its scripts in order, and the Clinic app no longer has these sections", () => {
  const hub = fs.readFileSync(path.join(ROOT, "personal-hub/index.html"), "utf8");
  assert.match(hub, /<section id="work-panel"[^>]*hidden>[\s\S]*?<div id="clinicTools"><\/div>[\s\S]*?<\/section>/);
  assert.ok(hub.indexOf('id="work-panel"') > hub.indexOf('id="main"'), "the panel sits beside main, not inside it");
  let last = hub.indexOf("tasks.js");
  for (const name of ["shift-check.js", "airdoctor.js", "clinic-tools.js", "script.js?v="]) {
    const at = hub.indexOf(name);
    assert.ok(at > last, name + " loads in order, before script.js");
    last = at;
  }
  for (const name of ["shift-check.js", "airdoctor.js", "clinic-tools.js", "work.css"]) assert.match(hub, new RegExp(name + "\\?v=\\d{8}\\w*"));
  const script = fs.readFileSync(path.join(ROOT, "personal-hub/script.js"), "utf8");
  assert.match(script, /ClinicTools\.mount\(document\.getElementById\("clinicTools"\)\)/);
  for (const file of ["teleconsult-tracker/index.html", "clinic/index.html", "teleconsult-tracker/script.js", "teleconsult-tracker/style.css"]) {
    const body = fs.readFileSync(path.join(ROOT, file), "utf8");
    assert.doesNotMatch(body, /clinicTools|ClinicTools|clinic-tools|shift-check|airdoctor\.js|\.ct-|clinicshift|"airdoctor"/, file + " has no shift check or Air Doctor left");
  }
  for (const file of ["teleconsult-tracker", "clinic"]) {
    for (const gone of ["shift-check.js", "airdoctor.js", "clinic-tools.js"]) assert.equal(fs.existsSync(path.join(ROOT, file, gone)), false, file + "/" + gone + " moved to personal-hub");
  }
});
