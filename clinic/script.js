// Clinic shell: tab navigation between templates-app (embedded unmodified
// as an iframe, exactly the money/ pattern) and teleconsult-tracker's own
// markup (vendored directly into index.html and running in this top-level
// document, not an iframe -- Document Picture-in-Picture refuses to open
// from inside one, see CLAUDE.md). Everything below is just tab-switching
// plus this shell's own sign-in gate; neither embedded app's own code
// changed, and each keeps handling its own auth/state exactly as it does
// standalone -- teleconsult-tracker/script.js still calls its own
// SupaSync.mountAuthGate against the vendored #authGate/#app, independent
// of this shell's gate (harmless and redundant once signed in once, since
// the session is shared via localStorage).

const TAB_STORAGE_KEY = "clinic.activeTab";

function setActiveTab(tab) {
  document.querySelectorAll(".clinic-tab").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tab);
  });
  document.getElementById("panelTemplates").classList.toggle("hidden", tab !== "templates");
  document.getElementById("panelTeleconsult").classList.toggle("hidden", tab !== "teleconsult");
  localStorage.setItem(TAB_STORAGE_KEY, tab);
}

document.getElementById("clinicTabbar").addEventListener("click", function (event) {
  var btn = event.target.closest(".clinic-tab");
  if (!btn) return;
  setActiveTab(btn.dataset.tab);
});

SupaSync.mountAuthGate(document.getElementById("clinicAuthGate"), function () {
  document.getElementById("clinicApp").style.display = "";
  setActiveTab(localStorage.getItem(TAB_STORAGE_KEY) || "templates");
});

var tallyQueue = [];

function deliverTally(event, data) {
  var result = window.WillowShift
    ? window.WillowShift.apply(data)
    : { ok: false, reason: "tracker-not-ready", token: data && data.token };
  var reply = {
    source: "willow-clinic",
    type: "shift-tally-result",
    ok: !!(result && result.ok),
    company: result && result.company,
    count: result && result.count,
    meds: result && result.meds,
    nomeds: result && result.nomeds,
    fhg: result && result.fhg,
    wcPay: result && result.wcPay,
    fhgPay: result && result.fhgPay,
    totalPay: result && result.totalPay,
    token: result && result.token || data && data.token,
    undone: !!(result && result.undone)
  };
  if (event.source && event.origin) event.source.postMessage(reply, event.origin);
}

window.addEventListener("message", function (event) {
  if (event.origin !== window.location.origin) return;
  var frame = document.getElementById("templatesFrame");
  if (!frame || event.source !== frame.contentWindow) return;
  var data = event.data;
  if (!window.ConsultTools || !window.ConsultTools.isTallyRequest(data)) return;
  if (!window.WillowShift) {
    tallyQueue.push({ event: event, data: data });
    return;
  }
  deliverTally(event, data);
});

window.addEventListener("willow-shift-ready", function () {
  var queued = tallyQueue.splice(0);
  queued.forEach(function (item) { deliverTally(item.event, item.data); });
});
