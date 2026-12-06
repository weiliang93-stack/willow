// Air Doctor tracker: pure logic, no network, no DOM.
//
// Privacy rule: nothing about a patient is ever read, typed, stored or shown.
// A booking is its Air Doctor reference number (digits only), a date, an
// optional time, a "clinic covered" flag and six checklist dates. Every
// function that accepts stored data rebuilds the record from those fields
// only, so stray fields (a name pasted into a note, say) are dropped.
//
// Bookings can also arrive by themselves: the clinic-auto Edge Function reads
// Air Doctor's own booking notices and writes only {ref, date, time, status}.
// Such a booking carries src "email"; a cancelled one carries status
// "cancelled" (kept visible, left out of counts, lists and invoicing).
//
// The draft email is built on demand by draftEmail() and is never part of the
// stored state.
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.AirDoctor = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  // In the order they happen.
  const STEPS = [
    { key: "visit", label: "Visit done" },
    { key: "draft", label: "Draft invoice" },
    { key: "send", label: "Send invoice" },
    { key: "confirm", label: "Confirm visit in Air Doctor system" },
    { key: "paid", label: "Payment received" },
    { key: "plato", label: "Record payment in Plato" },
  ];
  const STEP_KEYS = STEPS.map((s) => s.key);
  const ISO = /^\d{4}-\d{2}-\d{2}$/;
  const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
  const REF = /^\d{5,8}$/;
  const EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;
  const SIGN_OFF = /^[A-Za-z][A-Za-z.' -]{0,59}$/;

  function emptyState() {
    return { version: 1, bookings: {}, settings: { financeTo: "", signOff: "" } };
  }

  // "#694565", " 694565 " -> "694565"; anything that is not 5-8 digits -> null.
  function normalizeRef(input) {
    const s = String(input == null ? "" : input).trim().replace(/^#/, "").trim();
    return REF.test(s) ? s : null;
  }

  function cleanSteps(raw) {
    const out = {};
    if (!raw || typeof raw !== "object") return out;
    for (const k of STEP_KEYS) if (typeof raw[k] === "string" && ISO.test(raw[k])) out[k] = raw[k];
    return out;
  }

  function cleanBooking(ref, raw) {
    const r = normalizeRef(ref);
    if (!r || !raw || typeof raw !== "object") return null;
    const updatedAt = typeof raw.updatedAt === "string" ? raw.updatedAt.slice(0, 40) : "";
    if (raw.deleted === true) return { ref: r, deleted: true, updatedAt };
    if (typeof raw.date !== "string" || !ISO.test(raw.date)) return null;
    const out = {
      ref: r,
      date: raw.date,
      time: typeof raw.time === "string" && TIME.test(raw.time) ? raw.time : "",
      covered: raw.covered === true,
      steps: cleanSteps(raw.steps),
      updatedAt,
    };
    if (raw.status === "cancelled") out.status = "cancelled";
    if (raw.src === "email") out.src = "email";
    return out;
  }

  function normalizeState(raw) {
    const out = emptyState();
    if (!raw || typeof raw !== "object") return out;
    const src = raw.bookings && typeof raw.bookings === "object" ? raw.bookings : {};
    for (const ref of Object.keys(src)) {
      const b = cleanBooking(ref, src[ref]);
      if (b) out.bookings[b.ref] = b;
    }
    const to = raw.settings && typeof raw.settings.financeTo === "string" ? raw.settings.financeTo.trim() : "";
    out.settings.financeTo = EMAIL.test(to) ? to : "";
    const sign = raw.settings && typeof raw.settings.signOff === "string" ? raw.settings.signOff.trim() : "";
    out.settings.signOff = SIGN_OFF.test(sign) ? sign : "";
    return out;
  }

  // Per-booking merge by updatedAt; a deletion is a tombstone with the ref only.
  function mergeStates(local, remote) {
    const a = normalizeState(local);
    const b = normalizeState(remote);
    const out = emptyState();
    for (const ref of new Set([...Object.keys(a.bookings), ...Object.keys(b.bookings)])) {
      const x = a.bookings[ref];
      const y = b.bookings[ref];
      out.bookings[ref] = x && y ? ((y.updatedAt || "") > (x.updatedAt || "") ? y : x) : x || y;
    }
    out.settings.financeTo = a.settings.financeTo || b.settings.financeTo;
    out.settings.signOff = a.settings.signOff || b.settings.signOff;
    return out;
  }

  function stamp(now) {
    return now.toISOString();
  }

  function addBooking(state, input, now) {
    const s = normalizeState(state);
    const ref = normalizeRef(input && input.ref);
    if (!ref) return { state: s, error: "Enter the Air Doctor reference number (digits only, no names)." };
    if (!input.date || !ISO.test(input.date)) return { state: s, error: "Pick the visit date." };
    const time = input.time ? String(input.time) : "";
    if (time && !TIME.test(time)) return { state: s, error: "Time must be HH:MM." };
    const prev = s.bookings[ref] && !s.bookings[ref].deleted ? s.bookings[ref] : null;
    s.bookings[ref] = {
      ref,
      date: input.date,
      time,
      covered: input.covered === true || (prev ? prev.covered : false),
      steps: prev ? prev.steps : {},
      updatedAt: stamp(now),
    };
    return { state: s, ref, existed: !!prev };
  }

  function setStep(state, ref, step, done, today, now) {
    const s = normalizeState(state);
    const b = s.bookings[ref];
    if (!b || b.deleted || !STEP_KEYS.includes(step)) return s;
    const steps = { ...b.steps };
    if (done) steps[step] = today;
    else delete steps[step];
    s.bookings[ref] = { ...b, steps, updatedAt: stamp(now) };
    return s;
  }

  function setCovered(state, ref, covered, now) {
    const s = normalizeState(state);
    const b = s.bookings[ref];
    if (!b || b.deleted) return s;
    s.bookings[ref] = { ...b, covered: !!covered, updatedAt: stamp(now) };
    return s;
  }

  function removeBooking(state, ref, now) {
    const s = normalizeState(state);
    if (s.bookings[ref]) s.bookings[ref] = { ref, deleted: true, updatedAt: stamp(now) };
    return s;
  }

  // The two draft-email settings: where invoices go and how the email is signed.
  function setSettings(state, input) {
    const s = normalizeState(state);
    const to = String((input && input.financeTo) || "").trim();
    const sign = String((input && input.signOff) || "").trim();
    if (to && !EMAIL.test(to)) return { state: s, error: "That does not look like an email address." };
    if (sign && !SIGN_OFF.test(sign)) return { state: s, error: "Sign-off can only be a name (letters, spaces, dots)." };
    s.settings.financeTo = to;
    s.settings.signOff = sign;
    return { state: s };
  }

  function live(state) {
    return Object.values(normalizeState(state).bookings).filter((b) => !b.deleted);
  }

  function isCancelled(b) {
    return !!b && b.status === "cancelled";
  }

  function addDaysISO(s, n) {
    const d = new Date(s + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }

  function byTime(a, b) {
    return (a.date + (a.time || "99:99") + a.ref < b.date + (b.time || "99:99") + b.ref) ? -1 : 1;
  }

  function nextStep(b) {
    const step = STEPS.find((s) => !b.steps[s.key]);
    return step ? step.label : null;
  }

  function isComplete(b) {
    return STEP_KEYS.every((k) => b.steps[k]);
  }

  // Today's bookings, older ones still waiting on a step, and later ones.
  function views(state, today) {
    const every = live(state).sort(byTime);
    const all = every.filter((b) => !isCancelled(b));
    const todays = all.filter((b) => b.date === today);
    return {
      today: todays,
      times: todays.filter((b) => b.time).map((b) => b.time),
      untimed: todays.filter((b) => !b.time).length,
      outstanding: all.filter((b) => b.date < today && !isComplete(b)),
      upcoming: all.filter((b) => b.date > today),
      // Cancelled by Air Doctor, from two weeks back onwards.
      cancelled: every.filter((b) => isCancelled(b) && b.date >= addDaysISO(today, -14)),
    };
  }

  // Who does the visit. `who` is you, the clinic cover (he is away, so he
  // invoices afterwards) or unknown. `name` is the duty doctor the clinic
  // roster calendar names for that date, when the roster is connected.
  // `day` is a ShiftCheck day record (or null when the calendar was not read).
  function onDuty(day) {
    if (!day) return { who: "unknown", name: "", text: "On duty: unknown (calendar not read)" };
    // Away (trip, no work, hand-added) means the clinic covers, even when the
    // calendar still carries his Inspire Medical event for that day.
    const who = day.unavailable ? "cover" : "you";
    const duty = day.duty || null;
    const name = duty && (duty.kind === "doctor" || duty.kind === "locum") && duty.name ? duty.name : "";
    const away = day.unavailable ? ` You are away (${day.labels.join(", ") || "away"}); invoice after.` : "";
    if (duty && duty.kind === "closed") return { who, name: "", text: "Clinic closed" + away };
    if (duty && duty.kind === "needed") return { who, name: "", text: "On duty: cover not arranged yet." + away };
    if (name) {
      const tag = who === "cover" ? " (clinic cover)" : duty.kind === "locum" ? " (locum)" : "";
      return { who, name, text: `On duty: ${name}${tag}.${away}`.replace(/\.\./, ".") };
    }
    if (who === "cover") return { who, name: "", text: `On duty: clinic cover.${away}` };
    return { who, name: "", text: day.inspire ? "On duty: you (Inspire Medical day)" : "On duty: you" };
  }

  // Builds the text on demand. Returns a fresh object each call; callers must
  // not put it in storage. Refs only, no patient details.
  function draftEmail(refs, opts) {
    const list = (Array.isArray(refs) ? refs : [refs]).map(normalizeRef).filter(Boolean);
    if (!list.length) return null;
    const to = opts && EMAIL.test(String((opts && opts.to) || "")) ? opts.to : "";
    const tags = list.map((r) => "#" + r);
    const joined = tags.length === 1 ? tags[0] : tags.slice(0, -1).join(", ") + " and " + tags[tags.length - 1];
    const sign = opts && SIGN_OFF.test(String(opts.signOff || "")) ? opts.signOff : "";
    return {
      to,
      subject: `${joined} Invoice`,
      body: `Hi,\n\nPlease find the attached invoice for visit${list.length > 1 ? "s" : ""} ${joined}.\n\nRegards${sign ? ",\n" + sign : ""}`,
    };
  }

  function mailtoUrl(draft) {
    if (!draft) return "";
    return `mailto:${encodeURIComponent(draft.to).replace(/%40/g, "@")}?subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(draft.body)}`;
  }

  return {
    STEPS,
    STEP_KEYS,
    emptyState,
    normalizeRef,
    normalizeState,
    mergeStates,
    addBooking,
    setStep,
    setCovered,
    removeBooking,
    setSettings,
    views,
    nextStep,
    isComplete,
    isCancelled,
    onDuty,
    draftEmail,
    mailtoUrl,
  };
});
