// node --test personal-hub/airdoctor.test.cjs
// Fictional reference numbers only (they are not real bookings).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const AD = require("./airdoctor.js");

const T = (s) => new Date(s);
const NOW = T("2027-02-01T02:00:00Z");

function add(state, ref, date, time, covered) {
  const r = AD.addBooking(state, { ref, date, time, covered }, NOW);
  assert.equal(r.error, undefined, r.error);
  return r.state;
}

test("reference numbers are digits only; names and other text are refused", () => {
  assert.equal(AD.normalizeRef("123456"), "123456");
  assert.equal(AD.normalizeRef("#123456"), "123456");
  assert.equal(AD.normalizeRef("  # 123456 "), "123456");
  for (const bad of ["", "1234", "123456789", "12 34 56", "A123456", "Tan Ah Kow", "123456 Tan", "12-3456", null, undefined, "1e6000"]) {
    assert.equal(AD.normalizeRef(bad), null, String(bad));
  }
  const r = AD.addBooking(AD.emptyState(), { ref: "Tan Ah Kow", date: "2027-02-01" }, NOW);
  assert.match(r.error, /digits only/);
  assert.deepEqual(r.state.bookings, {});
});

test("a booking is a ref, a date, an optional time, a cover flag and six step dates", () => {
  const s = add(AD.emptyState(), "123456", "2027-02-01", "09:30");
  assert.deepEqual(Object.keys(s.bookings["123456"]).sort(), ["covered", "date", "ref", "steps", "time", "updatedAt"]);
  assert.deepEqual(s.bookings["123456"].steps, {});
  assert.match(AD.addBooking(s, { ref: "123457", date: "01/02/2027" }, NOW).error, /date/);
  assert.match(AD.addBooking(s, { ref: "123457", date: "2027-02-01", time: "9.30am" }, NOW).error, /HH:MM/);
});

test("stored data is rebuilt from known fields only, so stray patient fields are dropped", () => {
  const dirty = {
    version: 1,
    patient: "Someone",
    settings: { financeTo: "billing@example.com", note: "x" },
    bookings: {
      "123456": { ref: "123456", date: "2027-02-01", time: "09:30", covered: true, name: "Someone", nric: "S0000000A", notes: "knee pain", steps: { visit: "2027-02-01", paid: "yesterday", other: "2027-02-01" }, updatedAt: "2027-02-01T00:00:00Z" },
      "Someone Else": { ref: "Someone Else", date: "2027-02-01" },
      "654321": { ref: "654321", date: "not a date" },
    },
  };
  const s = AD.normalizeState(dirty);
  assert.deepEqual(Object.keys(s.bookings), ["123456"]);
  assert.deepEqual(s.bookings["123456"].steps, { visit: "2027-02-01" });
  const text = JSON.stringify(s);
  for (const word of ["Someone", "nric", "knee", "S0000000A", "patient", "notes"]) assert.equal(text.includes(word), false, word);
});

test("every stored value is a ref, a date, a time, a flag, a step date or the two draft-email settings", () => {
  let s = add(AD.emptyState(), "111111", "2027-02-01", "10:00");
  s = add(s, "222222", "2027-02-02", "");
  s = AD.setStep(s, "111111", "visit", true, "2027-02-01", NOW);
  s = AD.setSettings(s, { financeTo: "billing@example.com", signOff: "Dr Example Name" }).state;
  s = AD.removeBooking(s, "222222", NOW);
  const strings = [];
  (function walk(v, key) {
    if (typeof v === "string") strings.push([key, v]);
    else if (v && typeof v === "object") for (const k of Object.keys(v)) walk(v[k], k);
  })(s, "");
  for (const [key, v] of strings) {
    const ok = /^\d{5,8}$/.test(v) || /^\d{4}-\d{2}-\d{2}$/.test(v) || /^\d{2}:\d{2}$/.test(v) || /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(v) || /@/.test(v) || v === "" || (key === "signOff" && /^[A-Za-z][A-Za-z.' -]*$/.test(v));
    assert.ok(ok, `${key}=${v}`);
  }
});

test("steps run visit, draft invoice, send, confirm in their system, payment, then Plato; next step is the first missing", () => {
  assert.deepEqual(AD.STEPS.map((x) => x.key), ["visit", "draft", "send", "confirm", "paid", "plato"]);
  assert.equal(AD.STEPS[5].label, "Record payment in Plato");
  let s = add(AD.emptyState(), "123456", "2027-02-01", "09:30");
  assert.equal(AD.nextStep(s.bookings["123456"]), "Visit done");
  s = AD.setStep(s, "123456", "visit", true, "2027-02-01", NOW);
  s = AD.setStep(s, "123456", "draft", true, "2027-02-02", NOW);
  assert.equal(AD.nextStep(s.bookings["123456"]), "Send invoice");
  s = AD.setStep(s, "123456", "draft", false, "2027-02-02", NOW);
  assert.equal(AD.nextStep(s.bookings["123456"]), "Draft invoice");
  s = AD.setStep(s, "123456", "nonsense", true, "2027-02-02", NOW);
  assert.deepEqual(s.bookings["123456"].steps, { visit: "2027-02-01" });
  for (const k of ["draft", "send", "confirm", "paid"]) s = AD.setStep(s, "123456", k, true, "2027-02-05", NOW);
  assert.equal(AD.isComplete(s.bookings["123456"]), false);
  assert.equal(AD.nextStep(s.bookings["123456"]), "Record payment in Plato");
  s = AD.setStep(s, "123456", "plato", true, "2027-02-06", NOW);
  assert.equal(AD.isComplete(s.bookings["123456"]), true);
  assert.equal(AD.nextStep(s.bookings["123456"]), null);
});

test("a booking that already has payment received still needs the Plato step", () => {
  let s = add(AD.emptyState(), "123456", "2027-01-20", "10:00");
  for (const k of ["visit", "draft", "send", "confirm", "paid"]) s = AD.setStep(s, "123456", k, true, "2027-01-25", NOW);
  assert.equal(AD.isComplete(s.bookings["123456"]), false);
  assert.equal(AD.nextStep(s.bookings["123456"]), "Record payment in Plato");
  const v = AD.views(s, "2027-02-01");
  assert.deepEqual(v.outstanding.map((b) => b.ref), ["123456"]);
});

test("re-entering a ref updates its date and time and keeps its ticks", () => {
  let s = add(AD.emptyState(), "123456", "2027-02-01", "09:30");
  s = AD.setStep(s, "123456", "visit", true, "2027-02-01", NOW);
  const again = AD.addBooking(s, { ref: "#123456", date: "2027-02-03", time: "14:00" }, NOW);
  assert.equal(again.existed, true);
  assert.equal(again.state.bookings["123456"].date, "2027-02-03");
  assert.deepEqual(again.state.bookings["123456"].steps, { visit: "2027-02-01" });
  assert.equal(Object.keys(again.state.bookings).length, 1);
});

test("today's view lists the count and times; older open bookings and later ones are separate", () => {
  let s = AD.emptyState();
  s = add(s, "100003", "2027-02-01", "15:45");
  s = add(s, "100001", "2027-02-01", "09:30");
  s = add(s, "100002", "2027-02-01", "");
  s = add(s, "100004", "2027-01-28", "10:00");
  s = add(s, "100005", "2027-01-20", "10:00");
  for (const k of AD.STEP_KEYS) s = AD.setStep(s, "100005", k, true, "2027-01-30", NOW);
  s = add(s, "100006", "2027-02-04", "11:00");
  const v = AD.views(s, "2027-02-01");
  assert.deepEqual(v.today.map((b) => b.ref), ["100001", "100003", "100002"]); // timed first, in time order
  assert.deepEqual(v.times, ["09:30", "15:45"]);
  assert.equal(v.untimed, 1);
  assert.deepEqual(v.outstanding.map((b) => b.ref), ["100004"]); // 100005 is fully done
  assert.deepEqual(v.upcoming.map((b) => b.ref), ["100006"]);
});

test("removing leaves a tombstone with the ref only, and it never shows", () => {
  let s = add(AD.emptyState(), "123456", "2027-02-01", "09:30");
  s = AD.removeBooking(s, "123456", NOW);
  assert.deepEqual(Object.keys(s.bookings["123456"]).sort(), ["deleted", "ref", "updatedAt"]);
  assert.equal(AD.views(s, "2027-02-01").today.length, 0);
});

test("two devices merge per booking, newest write wins, deletions stick", () => {
  const a = add(AD.emptyState(), "123456", "2027-02-01", "09:30");
  const later = T("2027-02-01T03:00:00Z");
  const b = AD.setStep(a, "123456", "visit", true, "2027-02-01", later);
  const onlyB = AD.addBooking(b, { ref: "222222", date: "2027-02-02" }, later).state;
  const merged = AD.mergeStates(a, onlyB);
  assert.deepEqual(Object.keys(merged.bookings).sort(), ["123456", "222222"]);
  assert.deepEqual(merged.bookings["123456"].steps, { visit: "2027-02-01" });
  const gone = AD.removeBooking(merged, "222222", T("2027-02-01T04:00:00Z"));
  assert.equal(AD.mergeStates(onlyB, gone).bookings["222222"].deleted, true);
  assert.equal(AD.mergeStates(gone, onlyB).bookings["222222"].deleted, true);
});

test("who is on duty: you, or the clinic cover (invoice after) when he is away", () => {
  assert.equal(AD.onDuty(null).who, "unknown");
  assert.equal(AD.onDuty({ inspire: true, unavailable: false, labels: [] }).who, "you");
  assert.equal(AD.onDuty({ inspire: false, unavailable: false, labels: [] }).who, "you");
  const away = AD.onDuty({ inspire: false, unavailable: true, labels: ["Example trip"] });
  assert.equal(away.who, "cover");
  assert.match(away.text, /invoice after/);
});

test("on duty names the roster doctor when there is one and falls back to the old text when there is not", () => {
  const base = { inspire: false, unavailable: false, labels: [] };
  assert.deepEqual(AD.onDuty({ ...base, duty: { kind: "doctor", name: "AB" } }), { who: "you", name: "AB", text: "On duty: AB." });
  assert.equal(AD.onDuty({ ...base, inspire: true, duty: { kind: "doctor", name: "AB" } }).text, "On duty: AB.");
  assert.equal(AD.onDuty({ ...base, duty: { kind: "locum", name: "Zed Locum" } }).text, "On duty: Zed Locum (locum).");
  const away = { ...base, unavailable: true, labels: ["Example trip"] };
  const covered = AD.onDuty({ ...away, duty: { kind: "locum", name: "Zed Locum" } });
  assert.equal(covered.who, "cover");
  assert.equal(covered.name, "Zed Locum");
  assert.equal(covered.text, "On duty: Zed Locum (clinic cover). You are away (Example trip); invoice after.");
  assert.equal(AD.onDuty({ ...away, inspire: true, duty: { kind: "doctor", name: "CD" } }).who, "cover"); // away beats a stale Inspire event
  assert.match(AD.onDuty({ ...away, duty: { kind: "needed", name: "" } }).text, /^On duty: cover not arranged yet\. You are away/);
  assert.equal(AD.onDuty({ ...base, duty: { kind: "closed", name: "" } }).text, "Clinic closed");
  for (const kind of ["unclear", "needed"]) assert.equal(AD.onDuty({ ...base, duty: { kind, name: "" } }).name, "");
  // no roster, or a roster entry with no usable name: the previous text
  assert.equal(AD.onDuty({ ...base, duty: null }).text, "On duty: you");
  assert.equal(AD.onDuty({ ...base, inspire: true, duty: null }).text, "On duty: you (Inspire Medical day)");
  assert.equal(AD.onDuty({ ...base, duty: { kind: "unclear", name: "" } }).text, "On duty: you");
  assert.match(AD.onDuty({ ...away, duty: null }).text, /^On duty: clinic cover\. You are away \(Example trip\); invoice after\.$/);
  assert.equal(AD.onDuty({ ...base, duty: { kind: "doctor", name: "" } }).name, "");
});

test("the draft email is built on demand from refs only and is not part of the state", () => {
  const one = AD.draftEmail(["123456"], { to: "billing@example.com", signOff: "Dr Example Name" });
  assert.deepEqual(one, {
    to: "billing@example.com",
    subject: "#123456 Invoice",
    body: "Hi,\n\nPlease find the attached invoice for visit #123456.\n\nRegards,\nDr Example Name",
  });
  assert.match(AD.draftEmail(["123456"], {}).body, /Regards$/);
  const two = AD.draftEmail(["123456", "654321"], {});
  assert.equal(two.subject, "#123456 and #654321 Invoice");
  assert.match(two.body, /visits #123456 and #654321/);
  assert.equal(two.to, "");
  assert.equal(AD.draftEmail(["not a ref"], {}), null);
  assert.equal(AD.draftEmail([], {}), null);
  assert.notEqual(AD.draftEmail(["123456"], {}), AD.draftEmail(["123456"], {})); // a fresh object each time
  const s = add(AD.emptyState(), "123456", "2027-02-01", "09:30");
  assert.equal(JSON.stringify(AD.normalizeState({ ...s, draft: one })).includes("Invoice"), false);
  assert.match(AD.mailtoUrl(one), /^mailto:billing@example\.com\?subject=%23123456%20Invoice&body=/);
});

test("settings: the finance address must look like an email and the sign-off can only be a name", () => {
  assert.match(AD.setSettings(AD.emptyState(), { financeTo: "not an email" }).error, /email/);
  assert.match(AD.setSettings(AD.emptyState(), { signOff: "Dr X, S1234567A / knee" }).error, /name/);
  const ok = AD.setSettings(AD.emptyState(), { financeTo: " a@b.co ", signOff: " Dr X " }).state;
  assert.deepEqual(ok.settings, { financeTo: "a@b.co", signOff: "Dr X" });
  assert.deepEqual(AD.setSettings(ok, {}).state.settings, { financeTo: "", signOff: "" });
  assert.equal(AD.normalizeState({ settings: { signOff: "123 <script>" } }).settings.signOff, "");
});

test("bookings from email: src and cancelled status are kept, nothing else is, and cancelled ones leave every list", () => {
  const raw = {
    bookings: {
      "111111": { date: "2027-01-04", time: "10:00", src: "email", status: "cancelled", patient: "Pat Example", updatedAt: "2027-01-01T00:00:00.000Z" },
      "222222": { date: "2027-01-05", time: "09:00", src: "email", updatedAt: "2027-01-01T00:00:00.000Z" },
      "333333": { date: "2027-01-06", src: "other", status: "weird", updatedAt: "" },
    },
  };
  const s = AD.normalizeState(raw);
  assert.deepEqual(s.bookings["111111"], { ref: "111111", date: "2027-01-04", time: "10:00", covered: false, steps: {}, updatedAt: "2027-01-01T00:00:00.000Z", status: "cancelled", src: "email" });
  assert.equal(s.bookings["222222"].src, "email");
  assert.equal(s.bookings["222222"].status, undefined);
  assert.equal(s.bookings["333333"].src, undefined);
  assert.equal(s.bookings["333333"].status, undefined);
  assert.equal(JSON.stringify(s).includes("Pat"), false);
  const v = AD.views(s, "2027-01-03");
  assert.deepEqual(v.upcoming.map((b) => b.ref), ["222222", "333333"]);
  assert.deepEqual(v.cancelled.map((b) => b.ref), ["111111"]);
  assert.equal(AD.isCancelled(s.bookings["111111"]), true);
  assert.deepEqual(AD.views(s, "2027-02-01").cancelled, []); // two weeks after, it drops off
  const readded = AD.addBooking(s, { ref: "111111", date: "2027-01-04", time: "10:00" }, new Date("2027-01-02T00:00:00Z")).state;
  assert.equal(readded.bookings["111111"].status, undefined); // adding the ref by hand brings it back
});
