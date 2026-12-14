// Pure date, agenda, and money helpers for the Loh Family Hub.
// Every "today" is Asia/Singapore. Money figures are computed from the
// expenses rows the caller passes in — this file never invents amounts.
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.FamilyHubLogic = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  const TZ = "Asia/Singapore";
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const BRANDS = ["mcst", "geneco", "simba", "grok", "icloud", "empress", "singlife", "instarem", "amaze"];
  const BILL_KINDS = new Set(["bill", "renewal", "subscription"]);
  // Bills & Needs-you are household/combined only: adult insurance is
  // personal (Wei Liang / Zhen Ling), child policies (Anya, Anna)
  // stay. Full insurance list in Docs is unaffected.
  const CHILD_POLICY_PEOPLE = new Set(["anya", "anna", "yuna"]);
  function isChildPolicyPerson(person) {
    return CHILD_POLICY_PEOPLE.has(String(person || "").trim().toLowerCase());
  }
  function isCancelledItem(item) {
    if (!item) return false;
    if (/^cancelled$/i.test(String(item.status || "").trim())) return true;
    return /\bcancell?ed\b/i.test(String(item.title || ""));
  }

  function sgToday(now) {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: TZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now instanceof Date ? now : new Date());
  }

  function parseISO(iso) {
    const [y, m, d] = String(iso).split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  }

  function isoOf(date) {
    return date.toISOString().slice(0, 10);
  }

  function addDays(iso, n) {
    const dt = parseISO(iso);
    dt.setUTCDate(dt.getUTCDate() + n);
    return isoOf(dt);
  }

  function diffDays(fromIso, toIso) {
    return Math.round((parseISO(toIso).getTime() - parseISO(fromIso).getTime()) / 86400000);
  }

  function weekdayMon0(iso) {
    return (parseISO(iso).getUTCDay() + 6) % 7;
  }

  function weekStart(iso) {
    return addDays(iso, -weekdayMon0(iso));
  }

  function monthKey(iso) {
    return String(iso || "").slice(0, 7);
  }

  function formatDayMonth(iso) {
    const dt = parseISO(iso);
    return `${dt.getUTCDate()} ${MONTHS_SHORT[dt.getUTCMonth()]}`;
  }

  function formatDayMonthYear(iso) {
    const dt = parseISO(iso);
    return `${dt.getUTCDate()} ${MONTHS_SHORT[dt.getUTCMonth()]} ${dt.getUTCFullYear()}`;
  }

  function formatWeekdayDayMonth(iso) {
    const dt = parseISO(iso);
    return `${WEEKDAYS[dt.getUTCDay()]} ${dt.getUTCDate()} ${MONTHS_SHORT[dt.getUTCMonth()]}`;
  }

  function formatLong(iso) {
    const dt = parseISO(iso);
    return `${dt.getUTCDate()} ${MONTHS[dt.getUTCMonth()]} ${dt.getUTCFullYear()}`;
  }

  function monthTitle(iso) {
    const dt = parseISO(iso.length === 7 ? `${iso}-01` : iso);
    return `${MONTHS[dt.getUTCMonth()]} ${dt.getUTCFullYear()}`;
  }

  function formatWeekSpan(startIso) {
    const end = addDays(startIso, 6);
    const a = parseISO(startIso);
    const b = parseISO(end);
    if (a.getUTCMonth() === b.getUTCMonth() && a.getUTCFullYear() === b.getUTCFullYear()) {
      return `${a.getUTCDate()}–${b.getUTCDate()} ${MONTHS_SHORT[a.getUTCMonth()]}`;
    }
    return `${formatDayMonth(startIso)} – ${formatDayMonth(end)}`;
  }

  function ordinal(n) {
    const v = n % 100;
    if (v >= 11 && v <= 13) return `${n}th`;
    const suffix = { 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th";
    return `${n}${suffix}`;
  }

  function ageParts(born, today) {
    const b = parseISO(born);
    const t = parseISO(today);
    let months = (t.getUTCFullYear() - b.getUTCFullYear()) * 12 + (t.getUTCMonth() - b.getUTCMonth());
    if (t.getUTCDate() < b.getUTCDate()) months -= 1;
    if (months < 0) months = 0;
    const years = Math.floor(months / 12);
    const rem = months % 12;
    let label;
    if (years <= 0) label = `${months} month${months === 1 ? "" : "s"}`;
    else if (rem === 0) label = `${years} year${years === 1 ? "" : "s"}`;
    else label = `${years} year${years === 1 ? "" : "s"} ${rem} month${rem === 1 ? "" : "s"}`;
    return { months, years, rem, label };
  }

  function nextBirthday(born, today) {
    const b = parseISO(born);
    const t = parseISO(today);
    let year = t.getUTCFullYear();
    let date = isoOf(new Date(Date.UTC(year, b.getUTCMonth(), b.getUTCDate())));
    if (date < today) {
      year += 1;
      date = isoOf(new Date(Date.UTC(year, b.getUTCMonth(), b.getUTCDate())));
    }
    const turning = year - b.getUTCFullYear();
    const days = diffDays(today, date);
    return { date, turning, days, label: `${ordinal(turning)} birthday` };
  }

  function pregnancy(due, today) {
    const daysUntil = diffDays(today, due);
    const gestationalDays = 280 - daysUntil;
    const week = Math.floor(gestationalDays / 7);
    const weeksToGo = Math.floor(Math.max(daysUntil, 0) / 7);
    const extraDays = Math.max(daysUntil, 0) % 7;
    let trimester = "First";
    if (week >= 28) trimester = "Third";
    else if (week >= 13) trimester = "Second";
    const progress = Math.max(0, Math.min(1, gestationalDays / 280));
    return { daysUntil, gestationalDays, week, weeksToGo, extraDays, trimester, progress, due };
  }

  // Typical Singapore antenatal checkpoints, by gestational week. Generic
  // and approximate: her own doctor sets the real dates. Not medical advice.
  const ANTENATAL_CHECKPOINTS = [
    { id: "booking", label: "First antenatal visit and dating scan", fromWeek: 8, toWeek: 12 },
    { id: "first-screen", label: "First-trimester screen (nuchal scan and blood test)", fromWeek: 11, toWeek: 14 },
    { id: "anomaly", label: "Detailed anomaly scan", fromWeek: 18, toWeek: 22 },
    { id: "ogtt", label: "Glucose tolerance test (OGTT)", fromWeek: 24, toWeek: 28 },
    { id: "tdap", label: "Whooping-cough (Tdap) vaccine window, ask her doctor", fromWeek: 27, toWeek: 36 },
    { id: "gbs", label: "Group B strep (GBS) swab", fromWeek: 35, toWeek: 37 },
    { id: "weekly", label: "Weekly check-ups usually start", fromWeek: 36, toWeek: 40 },
  ];

  function pregnancyTimeline(due, today) {
    if (!due) return null;
    const base = pregnancy(due, today);
    if (base.daysUntil < 0) return { ...base, label: "Past the due date", checkpoints: [], next: null };
    const lmp = addDays(due, -280);
    const day = Math.max(base.gestationalDays, 0);
    const week = Math.floor(day / 7);
    const extra = day % 7;
    const checkpoints = ANTENATAL_CHECKPOINTS.map((item) => {
      const from = addDays(lmp, item.fromWeek * 7);
      const to = addDays(lmp, (item.toWeek + 1) * 7 - 1);
      const status = today > to ? "past" : today >= from ? "now" : "upcoming";
      return { ...item, from, to, status };
    }).sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
    const next = checkpoints.find((item) => item.status === "now") || checkpoints.find((item) => item.status === "upcoming") || null;
    return {
      ...base,
      week,
      extra,
      label: week < 1 ? "Before week 1" : `Week ${week}${extra ? ` and ${extra} day${extra === 1 ? "" : "s"}` : ""}`,
      checkpoints,
      next,
    };
  }

  function tripPlace(trip) {
    return String(trip.title || "Trip").replace(/\s*trip\s*$/i, "").trim() || "Trip";
  }

  function featuredTrip(state, today) {
    const trips = (state.trips || []).slice().sort((a, b) => String(a.start).localeCompare(String(b.start)));
    for (const trip of trips) {
      if (!trip.end || trip.end < today) continue;
      if (diffDays(today, trip.start) <= 45) return trip;
    }
    return null;
  }

  function tripHero(trip, today) {
    if (!trip) return null;
    const untilStart = diffDays(today, trip.start);
    const untilEnd = diffDays(today, trip.end);
    if (untilEnd < 0) return null;
    if (untilStart > 0) {
      return {
        kicker: `${tripPlace(trip)} trip`,
        headline: `Leaving in ${untilStart} day${untilStart === 1 ? "" : "s"}`,
        badge: String(untilStart),
        badgeLabel: untilStart === 1 ? "Day" : "Days",
        range: `${formatWeekdayDayMonth(trip.start)} – ${formatWeekdayDayMonth(trip.end)}`,
      };
    }
    if (untilStart === 0) {
      return {
        kicker: `${tripPlace(trip)} trip`,
        headline: "Leaving today",
        badge: "0",
        badgeLabel: "Days",
        range: `${formatWeekdayDayMonth(trip.start)} – ${formatWeekdayDayMonth(trip.end)}`,
      };
    }
    const dayNum = diffDays(trip.start, today) + 1;
    return {
      kicker: `${tripPlace(trip)} trip`,
      headline: untilEnd === 0 ? "Flying home today" : `Day ${dayNum} · back in ${untilEnd} day${untilEnd === 1 ? "" : "s"}`,
      badge: String(Math.max(untilEnd, 0)),
      badgeLabel: untilEnd === 1 ? "Day" : "Days",
      range: `${formatWeekdayDayMonth(trip.start)} – ${formatWeekdayDayMonth(trip.end)}`,
    };
  }

  // Trip card: stays, flights and cars stored on a trip. Every field is
  // optional and blank fields are simply not shown. Nothing is guessed.
  const TRIP_CARD_LEAD_DAYS = 7;

  function plainText(value) {
    return value == null ? "" : String(value).trim();
  }

  function clockText(value) {
    const text = plainText(value);
    return /^\d{1}:\d{2}$/.test(text) ? `0${text}` : text;
  }

  function isoOrEmpty(value) {
    const text = plainText(value);
    return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : "";
  }

  function telHref(value) {
    const text = plainText(value);
    return /^\+?[\d\s()-]{6,}$/.test(text) ? `tel:${text.replace(/[^\d+]/g, "")}` : "";
  }

  function mapsLink(stay) {
    const direct = safeUrl(stay.mapsUrl);
    if (direct) return direct;
    const query = [plainText(stay.name), plainText(stay.address)].filter(Boolean).join(", ");
    return query ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}` : "";
  }

  function relativeDay(today, iso) {
    const days = diffDays(today, iso);
    if (days === 0) return "today";
    if (days === 1) return "tomorrow";
    if (days > 1) return `in ${days} days`;
    return "";
  }

  function tripStays(trip, today) {
    const stays = (Array.isArray(trip.stays) ? trip.stays : [])
      .filter((raw) => raw && typeof raw === "object" && plainText(raw.name) && isoOrEmpty(raw.checkIn) && isoOrEmpty(raw.checkOut))
      .map((raw, index) => ({
        id: plainText(raw.id) || `stay-${index}`,
        name: plainText(raw.name),
        address: plainText(raw.address),
        mapsUrl: mapsLink(raw),
        phone: plainText(raw.phone),
        telHref: telHref(raw.phone),
        checkIn: raw.checkIn,
        checkInTime: clockText(raw.checkInTime),
        checkOut: raw.checkOut,
        checkOutTime: clockText(raw.checkOutTime),
        bookingRef: plainText(raw.bookingRef),
        notes: plainText(raw.notes),
        nights: Math.max(diffDays(raw.checkIn, raw.checkOut), 0),
      }))
      .sort((a, b) => a.checkIn.localeCompare(b.checkIn) || a.checkOut.localeCompare(b.checkOut));
    const tonight = stays.find((stay) => stay.checkIn <= today && today < stay.checkOut) || null;
    const leaving = stays.find((stay) => stay.checkOut === today && stay !== tonight) || null;
    const next = stays.find((stay) => stay.checkIn > today) || null;
    const out = [];
    if (leaving) out.push({ ...leaving, role: "checkout", label: "Check out today" });
    if (tonight) {
      const night = diffDays(tonight.checkIn, today) + 1;
      out.push({
        ...tonight,
        role: "tonight",
        label: tonight.checkIn === today ? "Checking in today" : "Tonight",
        nightNote: tonight.nights > 1 ? `Night ${night} of ${tonight.nights}` : "",
      });
    }
    if (next) out.push({ ...next, role: "next", label: "Next stay", when: relativeDay(today, next.checkIn) });
    return out;
  }

  function tripFlights(trip, today) {
    return (Array.isArray(trip.flights) ? trip.flights : [])
      .filter((raw) => raw && typeof raw === "object" && isoOrEmpty(raw.departDate) && (plainText(raw.label) || plainText(raw.from) || plainText(raw.to)))
      .map((raw, index) => ({
        id: plainText(raw.id) || `flight-${index}`,
        label: plainText(raw.label),
        from: plainText(raw.from),
        to: plainText(raw.to),
        departDate: raw.departDate,
        departTime: clockText(raw.departTime),
        departNote: plainText(raw.departNote),
        arriveDate: isoOrEmpty(raw.arriveDate) || raw.departDate,
        arriveTime: clockText(raw.arriveTime),
        arriveNote: plainText(raw.arriveNote),
        bookingRef: plainText(raw.bookingRef),
        notes: plainText(raw.notes),
      }))
      .filter((flight) => flight.departDate >= today)
      .sort((a, b) => `${a.departDate} ${a.departTime}`.localeCompare(`${b.departDate} ${b.departTime}`))
      .slice(0, 3)
      .map((flight) => ({ ...flight, when: relativeDay(today, flight.departDate) }));
  }

  function tripCars(trip, today) {
    return (Array.isArray(trip.cars) ? trip.cars : [])
      .filter((raw) => raw && typeof raw === "object" && (isoOrEmpty(raw.pickupDate) || isoOrEmpty(raw.returnDate)))
      .map((raw, index) => ({
        id: plainText(raw.id) || `car-${index}`,
        company: plainText(raw.company),
        label: plainText(raw.label),
        pickupDate: isoOrEmpty(raw.pickupDate),
        pickupTime: clockText(raw.pickupTime),
        pickupPlace: plainText(raw.pickupPlace),
        pickupPhone: plainText(raw.pickupPhone),
        pickupTel: telHref(raw.pickupPhone),
        returnDate: isoOrEmpty(raw.returnDate),
        returnTime: clockText(raw.returnTime),
        returnPlace: plainText(raw.returnPlace),
        bookingRef: plainText(raw.bookingRef),
        notes: plainText(raw.notes),
      }))
      .filter((car) => (car.returnDate || car.pickupDate) >= today)
      .map((car) => ({
        ...car,
        pickupWhen: car.pickupDate && car.pickupDate >= today ? relativeDay(today, car.pickupDate) : "",
        returnWhen: car.returnDate && car.returnDate >= today ? relativeDay(today, car.returnDate) : "",
      }));
  }

  // Trip shape (live row only; the seed carries none of the arrays):
  //   { id, title, start, end, notes, bookingRef,
  //     stays:   [{ id, name, address, mapsUrl, phone, checkIn,
  //                 checkInTime, checkOut, checkOutTime, bookingRef, notes }],
  //     flights: [{ id, label, from, to, departDate, departTime,
  //                 departNote, arriveDate, arriveTime, arriveNote,
  //                 bookingRef, notes }],
  //     cars:    [{ id, company, label, pickupDate, pickupTime,
  //                 pickupPlace, pickupPhone, returnDate, returnTime,
  //                 returnPlace, bookingRef, notes }] }
  // Dates are YYYY-MM-DD, times local HH:MM. bookingRef fields may
  // exist on the live row only — never in the seed, repo or tests with
  // real values, and the in-app editor deliberately has no ref field
  // (the existing tap-to-edit ref button on the trip card is separate).
  function validTripStays(trip) {
    return (Array.isArray(trip && trip.stays) ? trip.stays : []).filter(
      (stay) => stay && typeof stay === "object" && isValidIso(stay.checkIn) && isValidIso(stay.checkOut) && stay.checkOut > stay.checkIn
    );
  }

  function validTripFlights(trip) {
    return (Array.isArray(trip && trip.flights) ? trip.flights : []).filter(
      (flight) =>
        flight &&
        typeof flight === "object" &&
        isValidIso(flight.departDate) &&
        (plainText(flight.label) || plainText(flight.from) || plainText(flight.to))
    );
  }

  // Nights covered by stays vs trip nights, grouped gaps, and whether
  // flights/cars are on the trip at all. A night is covered when a
  // stay's checkIn <= night < checkOut; overlapping stays count once.
  function tripCoverage(trip) {
    const empty = {
      nights: 0,
      coveredNights: 0,
      gaps: [],
      gapNights: 0,
      stayCount: 0,
      flightCount: 0,
      carCount: 0,
      hasStays: false,
      hasFlights: false,
      fullyCovered: false,
      hotelStatus: "tbc",
      gapLabel: "",
    };
    if (!trip || typeof trip !== "object") return empty;
    const stays = validTripStays(trip);
    const flights = validTripFlights(trip);
    const cars = (Array.isArray(trip.cars) ? trip.cars : []).filter((car) => car && typeof car === "object");
    const base = {
      ...empty,
      stayCount: stays.length,
      flightCount: flights.length,
      carCount: cars.length,
      hasStays: stays.length > 0,
      hasFlights: flights.length > 0,
    };
    if (!isValidIso(trip.start) || !isValidIso(trip.end) || trip.end <= trip.start) return base;
    const nights = diffDays(trip.start, trip.end);
    const gaps = tripStayGaps(trip);
    const gapNights = gaps.reduce((sum, gap) => sum + diffDays(gap.from, gap.to), 0);
    const coveredNights = Math.max(0, nights - gapNights);
    const fullyCovered = gaps.length === 0;
    return {
      ...base,
      nights,
      coveredNights,
      gaps,
      gapNights,
      fullyCovered,
      hotelStatus: fullyCovered ? "booked" : stays.length ? "gap" : "tbc",
      gapLabel: gaps.map((gap) => `${formatDayMonth(gap.from)}–${formatDayMonth(gap.to)}`).join(", "),
    };
  }

  // Day-by-day itinerary: the canonical trip plan (restaurants,
  // activities, trains, who is on Anya duty). Items are
  // {id, date, time: "HH:MM"|"", title, notes, mapsUrl}; untimed
  // items sort before timed ones on the same day. Invalid rows are
  // dropped from views, never guessed at; validateTrip is what
  // stops them being saved in the first place.
  function isValidClock(value) {
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(clockText(value));
  }

  function tripItinerary(trip, today) {
    return (Array.isArray(trip && trip.itinerary) ? trip.itinerary : [])
      .filter((raw) => raw && typeof raw === "object" && plainText(raw.title) && isoOrEmpty(raw.date))
      .map((raw, index) => ({
        id: plainText(raw.id) || `plan-${index}`,
        date: raw.date,
        time: isValidClock(raw.time) ? clockText(raw.time) : "",
        title: plainText(raw.title),
        notes: plainText(raw.notes),
        mapsUrl: safeUrl(raw.mapsUrl),
        past: Boolean(today) && raw.date < today,
        isToday: raw.date === today,
        when: today ? relativeDay(today, raw.date) : "",
      }))
      .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || a.title.localeCompare(b.title));
  }

  // Home trip card slice: before the trip the next three items,
  // during the trip today + tomorrow, after it nothing.
  function itineraryCardItems(trip, today) {
    if (!trip || !isValidIso(trip.start) || !isValidIso(trip.end) || !isValidIso(today)) return [];
    const items = tripItinerary(trip, today);
    if (today < trip.start) return items.filter((item) => item.date >= today).slice(0, 3);
    if (today > trip.end) return [];
    const tomorrow = addDays(today, 1);
    return items.filter((item) => item.date === today || item.date === tomorrow);
  }

  // Full itinerary grouped by day for the Calendar Trips section.
  function itineraryByDay(trip, today) {
    const groups = [];
    for (const item of tripItinerary(trip, today)) {
      const last = groups[groups.length - 1];
      if (last && last.date === item.date) last.items.push(item);
      else groups.push({ date: item.date, label: formatWeekdayDayMonth(item.date), past: item.past, isToday: item.isToday, items: [item] });
    }
    return groups;
  }

  // Shape check shared by the in-app trip editor and documented for
  // the Muse upsert helper (which mirrors it in Python). Returns
  // human-readable errors; empty means the trip is safe to save.
  // Booking refs are allowed (live row only) and never inspected.
  function validateTrip(trip) {
    const errors = [];
    if (!trip || typeof trip !== "object" || Array.isArray(trip)) {
      return { ok: false, errors: ["Trip must be an object."] };
    }
    if (!plainText(trip.id)) errors.push("Trip needs an id.");
    if (!plainText(trip.title)) errors.push("Trip needs a title.");
    const startOk = isValidIso(trip.start);
    const endOk = isValidIso(trip.end);
    if (!startOk) errors.push("Trip start must be a YYYY-MM-DD date.");
    if (!endOk) errors.push("Trip end must be a YYYY-MM-DD date.");
    if (startOk && endOk && trip.end < trip.start) errors.push("Trip end is before its start.");
    const seen = new Set();
    const checkIds = (rows, kind) => {
      for (const row of rows) {
        const id = row && plainText(row.id);
        if (!id) continue;
        const key = `${kind}|${id}`;
        if (seen.has(key)) errors.push(`Duplicate ${kind} id "${id}".`);
        seen.add(key);
      }
    };
    if (trip.stays != null && !Array.isArray(trip.stays)) errors.push("Stays must be a list.");
    const stays = Array.isArray(trip.stays) ? trip.stays : [];
    checkIds(stays, "stay");
    stays.forEach((stay, index) => {
      const label = `Stay ${index + 1}`;
      if (!stay || typeof stay !== "object") {
        errors.push(`${label} must be an object.`);
        return;
      }
      if (!plainText(stay.name)) errors.push(`${label} needs a hotel name.`);
      const inOk = isValidIso(stay.checkIn);
      const outOk = isValidIso(stay.checkOut);
      if (!inOk) errors.push(`${label} check-in must be a YYYY-MM-DD date.`);
      if (!outOk) errors.push(`${label} check-out must be a YYYY-MM-DD date.`);
      if (inOk && outOk && stay.checkOut <= stay.checkIn) errors.push(`${label} check-out must be after check-in.`);
      if (inOk && outOk && startOk && endOk && (stay.checkOut <= trip.start || stay.checkIn >= trip.end)) {
        errors.push(`${label} does not overlap the trip dates.`);
      }
    });
    if (trip.flights != null && !Array.isArray(trip.flights)) errors.push("Flights must be a list.");
    const flights = Array.isArray(trip.flights) ? trip.flights : [];
    checkIds(flights, "flight");
    flights.forEach((flight, index) => {
      const label = `Flight ${index + 1}`;
      if (!flight || typeof flight !== "object") {
        errors.push(`${label} must be an object.`);
        return;
      }
      if (!plainText(flight.label) && !plainText(flight.from) && !plainText(flight.to)) {
        errors.push(`${label} needs a flight number or route.`);
      }
      if (!isValidIso(flight.departDate)) {
        errors.push(`${label} departure must be a YYYY-MM-DD date.`);
      } else if (startOk && endOk && (flight.departDate < addDays(trip.start, -1) || flight.departDate > addDays(trip.end, 1))) {
        errors.push(`${label} departs outside the trip dates.`);
      }
      if (flight.arriveDate && !isValidIso(flight.arriveDate)) {
        errors.push(`${label} arrival must be a YYYY-MM-DD date.`);
      }
    });
    if (trip.cars != null && !Array.isArray(trip.cars)) errors.push("Cars must be a list.");
    const cars = Array.isArray(trip.cars) ? trip.cars : [];
    checkIds(cars, "car");
    cars.forEach((car, index) => {
      if (!car || typeof car !== "object") errors.push(`Car ${index + 1} must be an object.`);
    });
    if (trip.itinerary != null && !Array.isArray(trip.itinerary)) errors.push("Itinerary must be a list.");
    const itinerary = Array.isArray(trip.itinerary) ? trip.itinerary : [];
    checkIds(itinerary, "itinerary");
    itinerary.forEach((item, index) => {
      const label = `Itinerary item ${index + 1}`;
      if (!item || typeof item !== "object") {
        errors.push(`${label} must be an object.`);
        return;
      }
      if (!plainText(item.title)) errors.push(`${label} needs a title.`);
      if (!isValidIso(item.date)) {
        errors.push(`${label} date must be a YYYY-MM-DD date.`);
      } else if (startOk && endOk && (item.date < trip.start || item.date > trip.end)) {
        errors.push(`${label} is outside the trip dates (${trip.start} to ${trip.end}).`);
      }
      if (plainText(item.time) && !isValidClock(item.time)) errors.push(`${label} time must be HH:MM.`);
      if (plainText(item.mapsUrl) && !safeUrl(item.mapsUrl)) errors.push(`${label} map link must be an http or https link.`);
    });
    return { ok: errors.length === 0, errors };
  }

  // Shows from TRIP_CARD_LEAD_DAYS before the first day until the last day.
  function tripCardView(state, today) {
    const trips = (state.trips || [])
      .filter((trip) => trip && trip.id && isoOrEmpty(trip.start) && isoOrEmpty(trip.end) && trip.end >= today && diffDays(today, trip.start) <= TRIP_CARD_LEAD_DAYS)
      .sort((a, b) => a.start.localeCompare(b.start));
    for (const trip of trips) {
      const stays = tripStays(trip, today);
      const flights = tripFlights(trip, today);
      const cars = tripCars(trip, today);
      const itinerary = itineraryCardItems(trip, today);
      if (!stays.length && !flights.length && !cars.length && !itinerary.length) continue;
      const coverage = tripCoverage(trip);
      return {
        tripId: trip.id,
        title: `${tripPlace(trip)} trip`,
        range: `${formatWeekdayDayMonth(trip.start)} – ${formatWeekdayDayMonth(trip.end)}`,
        bookingRef: plainText(trip.bookingRef),
        stays,
        flights,
        cars,
        itinerary,
        coverage,
        hotelStatus: coverage.hotelStatus,
        gapLabel: coverage.gapLabel,
      };
    }
    return null;
  }

  // ---- Key-date lifecycle -------------------------------------------------
  // A key date may carry recur: "monthly" | "quarterly" | "annual" and
  // endsOn: "YYYY-MM-DD". The stored date is the first occurrence; the
  // effective date rolls forward by whole periods (anchored on the
  // stored day, clamped to short months, so 31 Jan monthly lands on
  // 28 Feb then 31 Mar, and a 29 Feb annual lands on 28 Feb in common
  // years and 29 Feb again in leap years). Once today passes endsOn the
  // item expires: it is not shown and never nags as overdue. Without
  // recur/endsOn behaviour is exactly as before.
  const RECUR_MONTHS = { monthly: 1, quarterly: 3, annual: 12 };

  function isValidIso(value) {
    const text = isoOrEmpty(value);
    if (!text) return false;
    return isoOf(parseISO(text)) === text;
  }

  function addMonthsClamped(iso, months) {
    const [y, m, d] = String(iso).split("-").map(Number);
    const total = y * 12 + (m - 1) + months;
    const year = Math.floor(total / 12);
    const month = (total % 12) + 1;
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const day = Math.min(d, lastDay);
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }

  // The occurrence of a recurring key date on/after `fromIso`, or null.
  function keyDateOccurrenceFrom(item, fromIso) {
    if (!item || !isValidIso(item.date)) return null;
    const period = RECUR_MONTHS[item.recur];
    if (!period) return item.date >= fromIso ? item.date : null;
    if (item.date >= fromIso) return item.date;
    const [y1, m1] = item.date.split("-").map(Number);
    const [y2, m2] = String(fromIso).split("-").map(Number);
    let steps = Math.max(0, Math.floor(((y2 - y1) * 12 + (m2 - m1)) / period));
    let occurrence = addMonthsClamped(item.date, steps * period);
    while (occurrence < fromIso) {
      steps += 1;
      occurrence = addMonthsClamped(item.date, steps * period);
    }
    while (steps > 0 && addMonthsClamped(item.date, (steps - 1) * period) >= fromIso) {
      steps -= 1;
      occurrence = addMonthsClamped(item.date, steps * period);
    }
    return occurrence;
  }

  // Effective view of a key date as of `today`: rolled forward if it
  // recurs, null if expired (today past endsOn, or the next occurrence
  // falls after endsOn and the last one is already past). A recurring
  // item whose final occurrence has just passed but whose endsOn has
  // not keeps that final date, so it can still show as overdue until
  // it expires. `originalDate` keeps the stored date for the editor.
  function effectiveKeyDate(item, today) {
    if (!item || !isValidIso(item.date) || !isValidIso(today)) return null;
    const endsOn = isValidIso(item.endsOn) ? item.endsOn : "";
    if (endsOn && today > endsOn) return null;
    const period = RECUR_MONTHS[item.recur];
    if (!period) {
      if (endsOn && item.date > endsOn) return null;
      return { ...item, originalDate: item.date };
    }
    const next = keyDateOccurrenceFrom(item, today);
    if (!endsOn || next <= endsOn) {
      return { ...item, date: next, originalDate: item.date };
    }
    // Next occurrence is after the end: fall back to the last one on
    // or before endsOn, if it has already happened.
    const last = keyDateOccurrenceFrom(item, addDays(endsOn, 1));
    const stepsBack = Math.round(
      ((Number(last.slice(0, 4)) - Number(item.date.slice(0, 4))) * 12 +
        (Number(last.slice(5, 7)) - Number(item.date.slice(5, 7)))) / period
    );
    const previous = stepsBack > 0 ? addMonthsClamped(item.date, (stepsBack - 1) * period) : null;
    if (previous && previous <= endsOn && previous < today) {
      return { ...item, date: previous, originalDate: item.date };
    }
    return null;
  }

  function effectiveKeyDates(state, today) {
    return ((state && state.keyDates) || [])
      .map((item) => effectiveKeyDate(item, today))
      .filter(Boolean);
  }

  // Does this key date occur on exactly `iso` (agenda/calendar)?
  function keyDateOccursOn(item, iso) {
    if (!item || !isValidIso(item.date) || !isValidIso(iso)) return false;
    const endsOn = isValidIso(item.endsOn) ? item.endsOn : "";
    if (endsOn && iso > endsOn) return false;
    if (!RECUR_MONTHS[item.recur]) return item.date === iso;
    if (iso < item.date) return false;
    return keyDateOccurrenceFrom(item, iso) === iso;
  }

  // A recurring item may carry an optional start/end window
  // (YYYY-MM-DD, both inclusive) — the clinic rotation uses one item
  // per rotation period. A present-but-invalid start/end fails closed
  // (never occurs) rather than showing, say, clinic every matching
  // weekday forever; an absent/empty bound is simply unbounded.
  function occursOn(item, iso) {
    if (!item) return false;
    if (Array.isArray(item.skipDates) && item.skipDates.includes(iso)) return false;
    if (item.start != null && item.start !== "") {
      const start = isoOrEmpty(item.start);
      if (!start || iso < start) return false;
    }
    if (item.end != null && item.end !== "") {
      const end = isoOrEmpty(item.end);
      if (!end || iso > end) return false;
    }
    // Monthly bills may carry dayOfMonth (1-31, clamped to short
    // months). Without it a "Monthly" note alone never occurs, which
    // is deliberate: no due day is invented for Geneco.
    const dayOfMonth = Number(item.dayOfMonth);
    if (Number.isInteger(dayOfMonth) && dayOfMonth >= 1 && dayOfMonth <= 31) {
      const [y, m, d] = String(iso).split("-").map(Number);
      const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
      if (d === Math.min(dayOfMonth, lastDay)) return true;
    }
    const note = `${item.rruleNote || ""}`.toLowerCase();
    const wd = parseISO(iso).getUTCDay(); // 0 Sun
    if (/\bweekdays?\b/.test(note) && wd >= 1 && wd <= 5) return true;
    if (/\bthursdays?\b/.test(note) && wd === 4) return true;
    if (/\bsundays?\b/.test(note) && wd === 0) return true;
    if (/\bmondays?\b/.test(note) && wd === 1) return true;
    if (/\btuesdays?\b/.test(note) && wd === 2) return true;
    if (/\bwednesdays?\b/.test(note) && wd === 3) return true;
    if (/\bfridays?\b/.test(note) && wd === 5) return true;
    if (/\bsaturdays?\b/.test(note) && wd === 6) return true;
    return false;
  }

  function recurringSubtitle(item) {
    const note = `${item.rruleNote || ""}`.toLowerCase();
    if (/\bmornings?\b/.test(note)) return "Morning";
    if (item.notes) return String(item.notes).split(".")[0];
    return item.where || item.rruleNote || "";
  }

  // Singapore gazetted public holidays, 2026–2027 (MOM lists; the
  // 2027 list was published 18 Jun 2026). Observed Mondays are
  // included when the holiday falls on a Sunday. Hari Raya Puasa and
  // Hari Raya Haji are subject to moon-sighting confirmation and may
  // shift by a day; update here if MOM revises them. Add 2028 when
  // MOM publishes it, or childcare will show on those holidays.
  const SG_PUBLIC_HOLIDAYS = {
    "2026-01-01": "New Year's Day",
    "2026-02-17": "Chinese New Year",
    "2026-02-18": "Chinese New Year",
    "2026-03-21": "Hari Raya Puasa",
    "2026-04-03": "Good Friday",
    "2026-05-01": "Labour Day",
    "2026-05-27": "Hari Raya Haji",
    "2026-05-31": "Vesak Day",
    "2026-06-01": "Vesak Day (observed)",
    "2026-08-09": "National Day",
    "2026-08-10": "National Day (observed)",
    "2026-11-08": "Deepavali",
    "2026-11-09": "Deepavali (observed)",
    "2026-12-25": "Christmas Day",
    "2027-01-01": "New Year's Day",
    "2027-02-06": "Chinese New Year",
    "2027-02-07": "Chinese New Year",
    "2027-02-08": "Chinese New Year (observed)",
    "2027-03-10": "Hari Raya Puasa",
    "2027-03-26": "Good Friday",
    "2027-05-01": "Labour Day",
    "2027-05-17": "Hari Raya Haji",
    "2027-05-20": "Vesak Day",
    "2027-08-09": "National Day",
    "2027-10-28": "Deepavali",
    "2027-12-25": "Christmas Day",
  };

  function publicHolidayOn(iso) {
    return SG_PUBLIC_HOLIDAYS[iso] || null;
  }

  // Childcare closure dates live on state.childcare.closures (and,
  // for another child, kid.childcare.closures). Either closes the
  // drop-off routine; the closure itself still shows as an event.
  function childcareClosedOn(state, iso) {
    const sources = [state && state.childcare];
    for (const kid of (state && state.kids) || []) {
      if (kid && kid.childcare) sources.push(kid.childcare);
    }
    return sources.some(
      (source) =>
        source &&
        Array.isArray(source.closures) &&
        source.closures.some((closure) => closure && closure.date === iso)
    );
  }

  // Away mid-trip: after departure day, through the return day. The
  // departure morning's routine can still happen, so trip.start itself
  // is kept; the return day is still travel, so trip.end is away.
  function awayOnTrip(state, iso) {
    return (state.trips || []).some(
      (trip) =>
        trip &&
        isoOrEmpty(trip.start) &&
        isoOrEmpty(trip.end) &&
        trip.start < iso &&
        iso <= trip.end
    );
  }


  // Clinic roster synced from the Inspire Medical Doctor calendar
  // (read-only there; it has its own agent). Shape:
  //   state.roster = { syncedAt: ISO, source: "Inspire Medical
  //     Doctor calendar", from: "YYYY-MM-DD", to: "YYYY-MM-DD",
  //     days: [{ date, kind: "clinic" | "cover" | "overseas" }] }
  // Only WL entries: WL = clinic day, WL COVER = standby to cover
  // the locum (not a worked clinic day), WL OVERSEAS = away. When a
  // fresh roster covers a date it is authoritative for clinic/cover
  // and the rotation recurring items are suppressed; absent, stale
  // or out-of-range roster falls back to the rotation exactly.
  const ROSTER_KINDS = new Set(["clinic", "cover", "overseas"]);

  function rosterDays(state) {
    const roster = state && state.roster;
    if (!roster || typeof roster !== "object" || !Array.isArray(roster.days)) return [];
    const seen = new Set();
    return roster.days
      .filter((day) => day && isValidIso(day.date) && ROSTER_KINDS.has(day.kind))
      .filter((day) => {
        const key = `${day.date}|${day.kind}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  function rosterOn(state, iso) {
    return rosterDays(state).find((day) => day.date === iso) || null;
  }

  // Fresh: synced within three days of today (a future stamp from
  // clock skew counts as today) and, when iso is given, iso inside
  // the synced from..to window.
  function rosterFresh(state, today, iso) {
    const roster = state && state.roster;
    if (!roster || typeof roster !== "object") return false;
    const synced = String(roster.syncedAt || "").slice(0, 10);
    if (!isValidIso(synced) || !isValidIso(today)) return false;
    if (diffDays(synced, today) > 3) return false;
    if (iso != null) {
      if (!isValidIso(roster.from) || !isValidIso(roster.to)) return false;
      if (iso < roster.from || iso > roster.to) return false;
    }
    return true;
  }

  function rosterView(state, today) {
    const roster = state && state.roster;
    if (!roster || typeof roster !== "object") return null;
    const days = rosterDays(state);
    const sync = syncAge(roster.syncedAt, today);
    return {
      source: roster.source || "Inspire Medical Doctor calendar",
      from: isValidIso(roster.from) ? roster.from : "",
      to: isValidIso(roster.to) ? roster.to : "",
      syncedAt: roster.syncedAt || "",
      // Roster staleness is three days, not the sheet syncs' two.
      sync: sync ? { ...sync, stale: sync.days > 3 } : null,
      fresh: rosterFresh(state, today),
      counts: {
        clinic: days.filter((day) => day.kind === "clinic").length,
        cover: days.filter((day) => day.kind === "cover").length,
        overseas: days.filter((day) => day.kind === "overseas").length,
      },
    };
  }


  // Full primary-calendar sync (Wei Liang's, plus Zhen Ling's once
  // she shares hers): every event for the next 60 days, title + time
  // only — no locations, attendees or descriptions ever reach the
  // hub. Shape:
  //   state.schedule = { syncedAt: ISO, from: "YYYY-MM-DD",
  //     to: "YYYY-MM-DD", days: [{ date, blocks: [{ owner:
  //     "WL" | "ZL", kind, title, start: "HH:MM" | null,
  //     end: "HH:MM" | null, allDay: boolean }] }] }
  // Kinds are display tags only (dots, pills, off-day): nothing is
  // excluded except cancelled events and exact duplicates, which
  // the sync drops. Expected volume at first sync (8 Dec 2026):
  // 68 events / 60 days, 29 unique titles on the primary calendar.
  const SCHEDULE_KINDS = new Set([
    "telemed", "clinic", "cover", "work", "out", "family", "other",
  ]);
  const SCHEDULE_OWNERS = new Set(["WL", "ZL"]);
  // Work kinds cancel an off day (Wei Liang's blocks only).
  const SCHEDULE_WORK_KINDS = new Set(["telemed", "clinic", "cover", "work"]);

  // Tag a calendar title for display. Never null: an untagged event
  // is "other" and still shows. Order matters — telemedicine and
  // clinic meeting before generic clinic, family before lunch so a
  // family lunch is not an away block.
  function tagScheduleTitle(title) {
    const text = String(title || "");
    if (/parkway.*telemed|telemed.*parkway/i.test(text)) return "telemed";
    if (/\bFHG\b.*\bTM\b|fullerton/i.test(text)) return "telemed";
    if (/\bWC\b.*\bTM\b|whitecoat/i.test(text)) return "telemed";
    if (/telemedicine|telemed/i.test(text)) return "telemed";
    if (/clinic meeting/i.test(text)) return "work";
    if (/mob manning|reservist/i.test(text)) return "work";
    if (/inspire.*cover|cover.*inspire/i.test(text)) return "cover";
    if (/inspire medical|clinic at inspire/i.test(text)) return "clinic";
    if (/family|zhen|anya|anna|wife|play date|o&g|antenatal/i.test(text)) return "family";
    if (/badminton|open house|birthday party|lunch|dinner|gathering|\bparty\b/i.test(text)) return "out";
    if (/meeting|conference|course|training|workshop/i.test(text)) return "work";
    return "other";
  }

  // Titles sync as-is (shared login), except anything that looks
  // like a booking reference/code or a phone number, which is
  // stripped here and again in the sync helper. Flight numbers
  // (two letters + up to four digits) are not refs and stay.
  function stripScheduleTitle(title) {
    let text = String(title || "");
    // Labelled refs: "ref ABC123", "booking code: XYZ789", "PNR ...".
    // The (?![A-Za-z]) keeps the keyword a whole word, so "ref"
    // does not eat "refractive" (10 Dec 2026 hub bug).
    text = text.replace(
      /\b(?:booking\s*(?:ref(?:erence)?|code|id)|ref(?:erence)?|confirmation(?:\s*(?:code|no\.?|number))?|pnr|code)(?![A-Za-z])\s*[:#]?\s*[A-Za-z0-9][A-Za-z0-9-]{3,}\b/gi,
      " "
    );
    // Phone numbers: +65 XXXX XXXX, or a bare 8-digit SG number.
    text = text.replace(/\+\d{1,3}[\s-]?\d{4}[\s-]?\d{4}\b/g, " ");
    text = text.replace(/\b[689]\d{3}[\s-]?\d{4}\b/g, " ");
    // Standalone codes: 6+ chars mixing letters and digits, all
    // caps/digits (e.g. a booking ref pasted into the title).
    text = text.replace(/\b(?=[A-Z0-9-]{6,}\b)(?=[A-Z0-9-]*\d)(?=[A-Z0-9-]*[A-Z])[A-Z0-9][A-Z0-9-]*\b/g, " ");
    // Long digit runs (account / reference numbers).
    text = text.replace(/\b\d{7,}\b/g, " ");
    return text
      .replace(/\(\s*\)|\[\s*\]/g, " ")
      .replace(/\s*[-–—:]\s*$/g, "")
      .replace(/^\s*[-–—:]\s*/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function scheduleTime(value) {
    const text = String(value || "");
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(text) ? text : null;
  }

  // Normalised blocks for one date, deduped and sorted (all-day
  // first, then start time, owner, title). Invalid blocks and
  // cancelled events drop out; a missing owner means Wei Liang.
  function scheduleBlocksOn(state, iso) {
    const schedule = state && state.schedule;
    if (!schedule || typeof schedule !== "object" || !Array.isArray(schedule.days)) return [];
    const seen = new Set();
    const blocks = [];
    for (const day of schedule.days) {
      if (!day || day.date !== iso || !Array.isArray(day.blocks)) continue;
      for (const raw of day.blocks) {
        if (!raw || typeof raw !== "object") continue;
        if (String(raw.status || "").toLowerCase() === "cancelled") continue;
        const title = stripScheduleTitle(raw.title);
        if (!title) continue;
        const owner = SCHEDULE_OWNERS.has(raw.owner) ? raw.owner : "WL";
        const kind = SCHEDULE_KINDS.has(raw.kind) ? raw.kind : tagScheduleTitle(title);
        const allDay = Boolean(raw.allDay) || (!raw.start && !raw.end);
        const start = allDay ? null : scheduleTime(raw.start);
        const end = allDay ? null : scheduleTime(raw.end);
        const key = `${owner}|${title.toLowerCase()}|${start || ""}|${end || ""}`;
        if (seen.has(key)) continue;
        seen.add(key);
        blocks.push({ owner, kind, title, start, end, allDay });
      }
    }
    return blocks.sort(
      (a, b) =>
        Number(b.allDay) - Number(a.allDay) ||
        String(a.start || "").localeCompare(String(b.start || "")) ||
        a.owner.localeCompare(b.owner) ||
        a.title.localeCompare(b.title)
    );
  }

  // Same freshness rule as the roster: synced within three days
  // and, when iso is given, iso inside the synced from..to window.
  function scheduleFresh(state, today, iso) {
    const schedule = state && state.schedule;
    if (!schedule || typeof schedule !== "object") return false;
    const synced = String(schedule.syncedAt || "").slice(0, 10);
    if (!isValidIso(synced) || !isValidIso(today)) return false;
    if (diffDays(synced, today) > 3) return false;
    if (iso != null) {
      if (!isValidIso(schedule.from) || !isValidIso(schedule.to)) return false;
      if (iso < schedule.from || iso > schedule.to) return false;
    }
    return true;
  }

  function scheduleView(state, today) {
    const schedule = state && state.schedule;
    if (!schedule || typeof schedule !== "object") return null;
    const sync = syncAge(schedule.syncedAt, today);
    const owners = new Set();
    let blocks = 0;
    for (const day of Array.isArray(schedule.days) ? schedule.days : []) {
      for (const block of (day && day.blocks) || []) {
        if (!block || typeof block !== "object") continue;
        if (String(block.status || "").toLowerCase() === "cancelled") continue;
        owners.add(SCHEDULE_OWNERS.has(block.owner) ? block.owner : "WL");
        blocks += 1;
      }
    }
    return {
      from: isValidIso(schedule.from) ? schedule.from : "",
      to: isValidIso(schedule.to) ? schedule.to : "",
      syncedAt: schedule.syncedAt || "",
      sync: sync ? { ...sync, stale: sync.days > 3 } : null,
      fresh: scheduleFresh(state, today),
      owners: [...owners].sort(),
      blocks,
    };
  }

  // Title similarity for dedupe against the Family calendar: same
  // date plus identical normalised titles, one containing the
  // other, or strong token overlap.
  // Generic event words carry no identity: "Eli & BQ" and "Lunch
  // Eli Biquan" are the same lunch, "Alex Lunch" and "Sam lunch"
  // are not. Similarity is judged on the distinctive tokens left
  // after dropping these (and only ever combined with a same-date
  // time overlap at display time, so a shared name alone at
  // different times never merges two events).
  const SCHEDULE_GENERIC_WORDS = new Set([
    "s", "the", "a", "an", "and", "with", "at", "for", "of", "to",
    "lunch", "dinner", "breakfast", "brunch", "meeting", "gathering",
    "party", "session", "appointment", "visit", "catch", "up",
    "date", "day", "event", "family",
  ]);

  function scheduleTitleTokens(title) {
    return new Set(
      String(title || "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim()
        .split(" ")
        .filter((word) => word && !SCHEDULE_GENERIC_WORDS.has(word))
    );
  }

  // Exact normalised title (case/punctuation-insensitive). Same-owner
  // blocks dedupe on this only: "FHG TM 8am-1pm" and "WC TM 8am-1pm"
  // are two simultaneous telemed shifts, not one event copied twice,
  // even though their tokens mostly overlap.
  function scheduleTitlesExact(a, b) {
    const norm = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    return Boolean(norm(a)) && norm(a) === norm(b);
  }

  function scheduleTitlesSimilar(a, b) {
    const left = scheduleTitleTokens(a);
    const right = scheduleTitleTokens(b);
    if (!left.size || !right.size) {
      // Nothing distinctive left (e.g. both just "Lunch"): only an
      // identical normalised title counts.
      const norm = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      return Boolean(norm(a)) && norm(a) === norm(b);
    }
    const shared = [...left].filter((word) => right.has(word)).length;
    if (!shared) return false;
    // A single shared word inside a longer title is not identity
    // ("Badminton - Example Hall" vs "Example meeting").
    if (Math.min(left.size, right.size) === 1) return left.size === right.size;
    if (shared === left.size || shared === right.size) return true;
    // Half of the shorter title's distinctive tokens shared
    // ("eli" of {eli, bq} vs {eli, biquan}); word order and
    // punctuation never matter.
    return shared / Math.min(left.size, right.size) >= 0.5;
  }

  // Do two same-date blocks overlap in time? Both all-day counts,
  // identical starts count even without ends, back-to-back does
  // not. An all-day block never swallows a timed one.
  function scheduleBlocksOverlap(a, b) {
    if (a.allDay || b.allDay) return Boolean(a.allDay && b.allDay);
    if (!a.start || !b.start) return a.start === b.start;
    if (a.start === b.start) return true;
    const aEnd = a.end || a.start;
    const bEnd = b.end || b.start;
    return a.start < bEnd && b.start < aEnd;
  }

  // Wei Liang's off day: the schedule is fresh and covers the
  // date, he has no clinic/cover/telemedicine/other-work block,
  // the roster (when fresh) has no clinic/cover, the rotation has
  // no clinic day, and the family is not on a trip. Away/social
  // blocks do not cancel it — off work but out still shows both.
  // Zhen Ling's blocks never affect it.
  function isOffDay(state, iso, today) {
    const hub = state || {};
    if (!isValidIso(iso) || !scheduleFresh(hub, today || sgToday(), iso)) return false;
    const tripDay = (hub.trips || []).some(
      (trip) =>
        trip &&
        isoOrEmpty(trip.start) &&
        isoOrEmpty(trip.end) &&
        trip.start <= iso &&
        iso <= trip.end
    );
    if (tripDay) return false;
    const rosterActive = rosterFresh(hub, today || sgToday(), iso);
    const rosterDay = rosterActive ? rosterOn(hub, iso) : null;
    if (rosterDay && rosterDay.kind !== "overseas") return false;
    if (rosterDay && rosterDay.kind === "overseas") return false;
    if (
      !rosterActive &&
      (hub.recurring || []).some(
        (item) => item && /clinic/i.test(item.title || "") && occursOn(item, iso)
      )
    ) {
      return false;
    }
    return !scheduleBlocksOn(hub, iso).some(
      (block) => block.owner === "WL" && SCHEDULE_WORK_KINDS.has(block.kind)
    );
  }

  function eventsOn(state, iso, extras, today) {
    const events = [];
    const away = awayOnTrip(state, iso);
    // Childcare is also off on the departure day itself (the family
    // is travelling), on Singapore public holidays, and on centre
    // closure days. Clinic is not suppressed on a public holiday:
    // a clinic day that falls on one is still a clinic day.
    const tripDay = (state.trips || []).some(
      (trip) =>
        trip &&
        isoOrEmpty(trip.start) &&
        isoOrEmpty(trip.end) &&
        trip.start <= iso &&
        iso <= trip.end
    );
    const childcareOff =
      tripDay || Boolean(publicHolidayOn(iso)) || childcareClosedOn(state, iso);
    // A fresh roster covering this date replaces the rotation
    // recurring clinic items (including on days with no roster
    // entry: no WL entry means not clinic, not cover).
    const rosterActive = rosterFresh(state, today || sgToday(), iso);
    const rosterDay = rosterActive ? rosterOn(state, iso) : null;
    for (const item of state.recurring || []) {
      if (!occursOn(item, iso)) continue;
      // Place-bound routines do not happen while the family is away:
      // no childcare drop-off or clinic day mid-trip. Bills and other
      // recurring items, key dates and Family events are unchanged.
      if (/childcare/i.test(item.title || "") && childcareOff) continue;
      if (rosterActive && /clinic/i.test(item.title || "")) continue;
      if (away && /clinic/i.test(item.title || "")) continue;
      const clinic = /clinic/i.test(item.title || "");
      events.push({
        id: `${item.id}:${iso}`,
        source: "recurring",
        sourceId: item.id,
        title: item.title,
        subtitle: recurringSubtitle(item),
        kind: item.kind || (clinic ? "clinic" : "routine"),
        date: iso,
      });
    }
    // Roster clinic/cover for the day. Overseas shows nothing: the
    // trip card already covers being away. Mid-trip suppression
    // applies to clinic and cover alike.
    if (rosterDay && !away && rosterDay.kind !== "overseas") {
      events.push(
        rosterDay.kind === "clinic"
          ? {
              id: `roster:${iso}`,
              source: "roster",
              sourceId: "roster",
              title: "Clinic at Inspire Medical",
              subtitle: "Lina taxi",
              kind: "clinic",
              date: iso,
            }
          : {
              id: `roster:${iso}`,
              source: "roster",
              sourceId: "roster",
              title: "On cover standby (Inspire)",
              subtitle: "Standby only — not a clinic day",
              kind: "cover",
              date: iso,
            }
      );
    }
    for (const item of state.keyDates || []) {
      if (!keyDateOccursOn(item, iso)) continue;
      let subtitle = item.notes || "";
      if (item.kind === "birthday") {
        const tagged = (state.kids || []).find((kid) => kid && item.child && (kid.id === item.child || (kid.name && kid.name.toLowerCase() === String(item.child).toLowerCase())));
        const born = tagged ? tagged.bornDate || tagged.born : state.anya && state.anya.born;
        if (born) subtitle = `Born ${formatDayMonthYear(born)}`;
      }
      events.push({
        id: item.id,
        source: "keyDate",
        sourceId: item.id,
        title: item.title,
        subtitle,
        kind: item.kind || "date",
        date: iso,
      });
    }
    for (const trip of state.trips || []) {
      if (trip.start === iso) {
        events.push({
          id: `${trip.id}:start`,
          source: "trip",
          sourceId: trip.id,
          title: `Fly to ${tripPlace(trip)}`,
          subtitle: trip.end ? `Back ${formatWeekdayDayMonth(trip.end)}` : trip.notes || "",
          kind: "trip",
          date: iso,
        });
      } else if (trip.end === iso) {
        events.push({
          id: `${trip.id}:end`,
          source: "trip",
          sourceId: trip.id,
          title: `Back from ${tripPlace(trip)}`,
          subtitle: trip.title || "",
          kind: "trip",
          date: iso,
        });
      }
    }
    for (const item of insuranceOnDate(state.insurance, iso)) {
      events.push(item);
    }
    for (const item of remindersOnDate(state, iso)) {
      events.push(item);
    }
    for (const extra of extras || []) {
      if (!extra || extra.date !== iso || !extra.title) continue;
      const when = extra.allDay || !extra.start ? "All day" : extra.end ? `${extra.start}–${extra.end}` : String(extra.start);
      events.push({
        id: extra.id || `family:${iso}:${extra.title}`,
        source: "family",
        sourceId: extra.id || extra.title,
        title: extra.title,
        subtitle: when,
        kind: "family",
        date: iso,
        start: extra.allDay ? null : extra.start || null,
        end: extra.allDay ? null : extra.end || null,
        allDay: Boolean(extra.allDay),
      });
    }
    // Synced calendar blocks (Wei Liang, and Zhen Ling once hers is
    // shared). Deduped here, at display time, so the agenda never
    // doubles: clinic/cover copies yield to the roster (fresh
    // roster owns clinic/cover; otherwise to a rotation clinic
    // event already listed), blocks matching a Family calendar
    // event that day yield to it, and the same event on both
    // owners' calendars shows once, labelled WL+ZL together. Away blocks
    // are suppressed mid-trip; telemedicine/work blocks are not —
    // Needs you flags those as trip conflicts instead.
    const familyTitles = events
      .filter((event) => event.source === "family")
      .map((event) => event.title);
    const clinicListed = events.some((event) => event.kind === "clinic");
    const shownSchedule = []; // { block, event } already listed
    for (const block of scheduleBlocksOn(state, iso)) {
      if (away && block.kind === "out") continue;
      if (block.kind === "clinic" && (rosterActive || clinicListed)) continue;
      if (block.kind === "cover" && rosterActive) continue;
      if (familyTitles.some((title) => scheduleTitlesSimilar(title, block.title))) continue;
      // The same event on both calendars (similar title, overlapping
      // time, different owners) shows once, labelled together —
      // never duplicated under WL and ZL. Same-owner blocks merge
      // only on an exact title: fuzzy matching there swallows real
      // simultaneous shifts ("FHG TM 8am-1pm" vs "WC TM 8am-1pm").
      // Fuzzy matching stays for cross-owner and Family-calendar
      // copies (above), where wording differs between calendars.
      const dup = shownSchedule.find(
        (shown) =>
          scheduleBlocksOverlap(shown.block, block) &&
          (shown.block.owner === block.owner
            ? scheduleTitlesExact(shown.block.title, block.title)
            : scheduleTitlesSimilar(shown.block.title, block.title))
      );
      if (dup) {
        if (dup.block.owner !== block.owner && dup.event.owner !== "WL+ZL") {
          dup.event.owner = "WL+ZL";
          dup.event.owners = ["WL", "ZL"];
          dup.event.subtitle = `${dup.event.subtitle} · Together`;
          // Wei Liang's wording wins for the merged row.
          if (block.owner === "WL") {
            dup.event.title = block.title;
            dup.event.kind = block.kind;
          }
        }
        continue;
      }
      const when = block.allDay
        ? "All day"
        : block.end
          ? `${block.start}–${block.end}`
          : String(block.start);
      const kindLabel = {
        telemed: "Telemedicine",
        clinic: "Clinic",
        cover: "Cover standby",
        work: "Work",
        out: "Out",
        family: "Family",
        other: "",
      }[block.kind];
      const event = {
        id: `schedule:${iso}:${block.owner}:${block.title}:${block.start || ""}`,
        source: "schedule",
        sourceId: "schedule",
        owner: block.owner,
        owners: [block.owner],
        title: block.title,
        subtitle: kindLabel ? `${when} · ${kindLabel}` : when,
        kind: block.kind,
        date: iso,
        start: block.allDay ? null : block.start || null,
        end: block.allDay ? null : block.end || null,
        allDay: Boolean(block.allDay),
      };
      shownSchedule.push({ block, event });
      events.push(event);
    }
    return events;
  }

  // Today through Sunday, every event on each day. Weekday routines
  // (childcare drop-off) repeat through the week: hiding them after
  // today made the week view under-report the days ahead. Public
  // holidays, closures and trip days already suppress childcare in
  // eventsOn, so what repeats here is real.
  function homeAgenda(state, today, extras) {
    const end = addDays(weekStart(today), 6);
    const out = [];
    for (let iso = today; iso <= end; iso = addDays(iso, 1)) {
      out.push(...eventsOn(state, iso, extras, today));
    }
    return out;
  }

// ---- Month view (Calendar tab, added 9 Dec 2026) ------------------
  // A month grid on top of the weekly view, from the same display
  // merge as eventsOn: roster / schedule / recurring / trips /
  // keyDates / snapshot reminders / Family extras. No new sync and
  // no new state shape. The schedule only covers about 60 days and
  // the Family extras about 14, so a month further out honestly
  // shows roster, recurring, trip and key-date markers only;
  // monthView reports that coverage instead of implying a blank day
  // is a free day. Weeks start Monday, like the week strip.

  // "2026-12" (or any ISO date in the month) -> the month key, or
  // null when the input is not a real month.
  function normalizeMonthKey(value) {
    const text = String(value || "").slice(0, 7);
    const match = /^(\d{4})-(\d{2})$/.exec(text);
    if (!match) return null;
    const month = Number(match[2]);
    if (month < 1 || month > 12) return null;
    return text;
  }

  // Month arithmetic for prev/next navigation: Dec -> Jan rolls the
  // year, Jan -> Dec rolls it back, larger steps work too.
  function shiftMonth(month, delta) {
    const key = normalizeMonthKey(month);
    if (!key) return null;
    const [year, mon] = key.split("-").map(Number);
    const total = year * 12 + (mon - 1) + Math.trunc(Number(delta) || 0);
    const nextYear = Math.floor(total / 12);
    const nextMonth = (total % 12) + 1;
    return `${String(nextYear).padStart(4, "0")}-${String(nextMonth).padStart(2, "0")}`;
  }

  // The grid dates for one month: whole Mon-first weeks, with null
  // blanks before the 1st and after the last day (never neighbouring
  // months' dates, so a tap can never land outside the month shown).
  function monthGridDates(month) {
    const key = normalizeMonthKey(month);
    if (!key) return [];
    const [year, mon] = key.split("-").map(Number);
    const first = `${key}-01`;
    const daysInMonth = new Date(Date.UTC(year, mon, 0)).getUTCDate();
    const cells = [];
    for (let i = 0; i < weekdayMon0(first); i += 1) cells.push(null);
    for (let day = 1; day <= daysInMonth; day += 1) {
      cells.push(`${key}-${String(day).padStart(2, "0")}`);
    }
    while (cells.length % 7 !== 0) cells.push(null);
    const weeks = [];
    for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
    return weeks;
  }

  // Simplified markers (10 Dec 2026, Loh: eleven colours were too
  // many to tell apart). At most four dots: WL working (navy;
  // cover-only is a hollow navy ring so standby never reads as a
  // clinic day), WL off/out (light green), ZL (rose), and
  // together/Family (amber). Trip is the green day wash, key dates
  // are a star, childcare has no marker (it is a given). This one
  // marker kind also drives the agenda pills (pillFor in script.js
  // via markerKindForEvent), so month dots, legend, week strip and
  // day-detail pills can never disagree on colour.
  const MONTH_MARKER_ORDER = [
    "wl-work", "wl-cover", "wl-free", "zl", "together", "trip", "keydate",
  ];

  function markerKindForEvent(event) {
    if (!event) return null;
    if (event.kind === "trip") return "trip";
    // Insurance renewals get no star (10 Dec 2026, Loh: GIRO-auto
    // policies are not actionable and only add mental clutter).
    // They still show in the day agenda and Money/Docs insurance.
    if (event.source === "insurance") return null;
    if (
      event.source === "keyDate" ||
      event.source === "snapshot" ||
      event.kind === "birthday"
    ) {
      return "keydate";
    }
    // Childcare / routine rows: no marker.
    if (/childcare/i.test(event.title || "") || event.kind === "routine") return null;
    if (event.source === "family") return "together";
    if (event.source === "schedule") {
      if (event.owner === "WL+ZL") return "together";
      if (event.owner === "ZL") return "zl";
      if (["clinic", "telemed", "work"].includes(event.kind)) return "wl-work";
      if (event.kind === "cover") return "wl-cover";
      if (event.kind === "family") return "together";
      return "wl-free"; // out / other WL blocks
    }
    if (event.kind === "clinic" || event.kind === "telemed" || event.kind === "work") return "wl-work";
    if (event.kind === "cover") return "wl-cover";
    if (event.kind === "family") return "together";
    return null;
  }

  // Every marker kind on one date, priority-ordered. Derived from
  // eventsOn so the grid can never disagree with the agenda. Trip
  // wash covers every trip day (eventsOn lists fly-out/back only);
  // the off marker needs a fresh schedule covering the date, so
  // days beyond the ~60-day sync never claim to be off. A solid
  // working dot absorbs a same-day cover ring (one navy marker);
  // working + out/off both show.
  function monthMarkersOn(state, iso, extras, today) {
    const hub = state || {};
    if (!isValidIso(iso)) return [];
    const kinds = new Set();
    for (const event of eventsOn(hub, iso, extras, today)) {
      const kind = markerKindForEvent(event);
      if (kind) kinds.add(kind);
    }
    const onTrip = (hub.trips || []).some(
      (trip) =>
        trip &&
        isoOrEmpty(trip.start) &&
        isoOrEmpty(trip.end) &&
        trip.start <= iso &&
        iso <= trip.end
    );
    if (onTrip) kinds.add("trip");
    // Derived off only when nothing else explains the day; a real
    // out block already added wl-free above and always shows.
    const explained = ["wl-work", "wl-cover", "wl-free", "zl", "together"].some((k) => kinds.has(k));
    if (!explained && isOffDay(hub, iso, today)) kinds.add("wl-free");
    if (kinds.has("wl-work")) kinds.delete("wl-cover");
    return MONTH_MARKER_ORDER.filter((kind) => kinds.has(kind));
  }

  // The day detail under the grid: the same agenda rows eventsOn
  // gives the weekly view, plus a trip row on mid-trip days (where
  // eventsOn lists neither fly-out nor back) so tapping a trip day
  // always says which trip it is.
  function monthDayDetail(state, iso, extras, today) {
    const hub = state || {};
    if (!isValidIso(iso)) return null;
    const events = eventsOn(hub, iso, extras, today);
    for (const trip of hub.trips || []) {
      if (
        !trip ||
        !isoOrEmpty(trip.start) ||
        !isoOrEmpty(trip.end) ||
        iso <= trip.start ||
        iso >= trip.end
      ) {
        continue;
      }
      events.unshift({
        id: `${trip.id}:mid`,
        source: "trip",
        sourceId: trip.id,
        title: trip.title || tripPlace(trip),
        subtitle: `${formatDayMonth(trip.start)} – ${formatDayMonthYear(trip.end)}`,
        kind: "trip",
        date: iso,
      });
    }
    return {
      date: iso,
      events,
      markers: monthMarkersOn(hub, iso, extras, today),
      offDay: isOffDay(hub, iso, today),
    };
  }

  // One month ready to render: grid cells with markers, today and
  // selection flags, prev/next month keys, the selected day's
  // detail (only when the selection is inside this month — paging
  // to another month never invents a selection), and schedule
  // coverage so the UI can label months past the ~60-day sync.
  function monthView(state, month, extras, today, selected) {
    const hub = state || {};
    const day = isValidIso(today) ? today : sgToday();
    const key = normalizeMonthKey(month) || monthKey(day);
    const weeks = monthGridDates(key).map((week) =>
      week.map((iso) =>
        iso
          ? {
              date: iso,
              day: Number(iso.slice(8, 10)),
              isToday: iso === day,
              isSelected: iso === selected,
              markers: monthMarkersOn(hub, iso, extras, day),
            }
          : null
      )
    );
    const schedule = hub.schedule && typeof hub.schedule === "object" ? hub.schedule : null;
    const scheduleFrom = schedule && isValidIso(schedule.from) ? schedule.from : "";
    const scheduleTo = schedule && isValidIso(schedule.to) ? schedule.to : "";
    const monthStart = `${key}-01`;
    const monthEnd = addDays(`${shiftMonth(key, 1)}-01`, -1);
    return {
      month: key,
      title: monthTitle(key),
      prev: shiftMonth(key, -1),
      next: shiftMonth(key, 1),
      weeks,
      detail:
        isValidIso(selected) && monthKey(selected) === key
          ? monthDayDetail(hub, selected, extras, day)
          : null,
      // True when any of this month sits past the synced calendar
      // blocks (or before them): those days show roster, recurring,
      // trips and key dates only.
      beyondSchedule: Boolean(scheduleTo && monthEnd > scheduleTo),
      beforeSchedule: Boolean(scheduleFrom && monthStart < scheduleFrom),
      scheduleFrom,
      scheduleTo,
    };
  }

  function insuranceOnDate(insurance, iso) {
    return insuranceReminders(insurance, iso, 0).map((item) => ({
      id: item.id,
      source: "insurance",
      sourceId: item.id,
      title: item.title,
      subtitle: item.subtitle,
      kind: "renewal",
      date: iso,
    }));
  }

  // Overdue action dates for the Home "Needs you" card. Allowlist only:
  // birthday, family and trip dates are events that have passed, not
  // actions still owed, and an unknown kind is left out rather than
  // nagging about a kind this list has not been taught.
  const NEEDS_ATTENTION_KINDS = new Set([
    "task",
    "bill",
    "renewal",
    "subscription",
    "professional",
    "car",
    "document",
    "home",
  ]);

  function overdueLabel(days) {
    return `${days} day${days === 1 ? "" : "s"} overdue`;
  }

  // Dedupe key across sources: same date and same core title, ignoring
  // a leading person ("Anya · ", "Anya's ") and a trailing "renewal",
  // so a key date and the insurance sync describing the same renewal
  // collapse into one row.
  function needsDedupeKey(item) {
    const title = String(item.title || "")
      .toLowerCase()
      .replace(/^[^·]+·\s*/, "")
      .replace(/^[a-z]+'s\s+/, "")
      .replace(/\s+renewal$/, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
    return `${item.date}|${title}`;
  }

  // Nights of a trip not covered by any stay, grouped into gaps.
  // A night is covered when a stay's checkIn <= night < checkOut.
  function tripStayGaps(trip) {
    if (!trip || !isValidIso(trip.start) || !isValidIso(trip.end) || trip.end <= trip.start) return [];
    const stays = validTripStays(trip);
    const gaps = [];
    let gapStart = null;
    for (let night = trip.start; night < trip.end; night = addDays(night, 1)) {
      const covered = stays.some((stay) => stay.checkIn <= night && night < stay.checkOut);
      if (!covered && !gapStart) gapStart = night;
      if (covered && gapStart) {
        gaps.push({ from: gapStart, to: night });
        gapStart = null;
      }
    }
    if (gapStart) gaps.push({ from: gapStart, to: trip.end });
    return gaps;
  }

  function syncStaleItems(state, today) {
    const sources = [
      ["fixedCosts", "Fixed costs"],
      ["insurance", "Insurance"],
      ["netWorth", "Net worth"],
    ];
    const out = [];
    for (const [key, label] of sources) {
      const raw = state && state[key];
      if (!raw || typeof raw !== "object") continue;
      // syncedAt is when the daily job last wrote; asOf is the
      // figure's own date (net worth asOf is the Balances month
      // column, so it lags by design). Prefer syncedAt, and give a
      // net-worth block with only asOf a monthly threshold.
      const stamp = String(raw.syncedAt || raw.asOf || "").slice(0, 10);
      if (!isValidIso(stamp)) continue;
      const age = diffDays(stamp, today);
      const threshold = key === "netWorth" && !raw.syncedAt ? 35 : 2;
      if (age <= threshold) continue;
      out.push({
        id: `sync-stale-${key}`,
        title: `${label} sync is stale`,
        date: stamp,
        kind: "task",
        source: "sync",
        daysOverdue: age - threshold,
        subtitle: `Last synced ${formatDayMonth(stamp)} · ${age} days ago`,
      });
    }
    const roster = state && state.roster;
    if (roster && typeof roster === "object") {
      const stamp = String(roster.syncedAt || "").slice(0, 10);
      if (isValidIso(stamp)) {
        const age = diffDays(stamp, today);
        if (age > 3) {
          out.push({
            id: "sync-stale-roster",
            title: "Clinic roster sync is stale",
            date: stamp,
            kind: "task",
            source: "sync",
            daysOverdue: age - 3,
            subtitle: `Last synced ${formatDayMonth(stamp)} · ${age} days ago`,
          });
        }
      }
    }
    const schedule = state && state.schedule;
    if (schedule && typeof schedule === "object") {
      const stamp = String(schedule.syncedAt || "").slice(0, 10);
      if (isValidIso(stamp)) {
        const age = diffDays(stamp, today);
        if (age > 3) {
          out.push({
            id: "sync-stale-schedule",
            title: "Calendar sync is stale",
            date: stamp,
            kind: "task",
            source: "sync",
            daysOverdue: age - 3,
            subtitle: `Last synced ${formatDayMonth(stamp)} · ${age} days ago`,
          });
        }
      }
    }
    return out;
  }

  // Home "Needs you" card, v2: one overdue list from every source, so
  // a past-due date cannot hide by living in a snapshot instead of in
  // keyDates. Sources: overdue effective key dates (allowlist kinds
  // only), past-due active insurance, past snapshot dates (MCST, car,
  // warranties), stale daily syncs, and hotel gaps on trips starting
  // within 90 days. Deduped across sources, oldest/most urgent first.
  // Developmental milestone catalogue by age band (months), from
  // the HPB Child Health Booklet developmental checklists (Denver
  // Developmental Screening Test, Singapore): each item sits in
  // the first band at or after the booklet age by which 90% of
  // Singapore children achieve it (see HANDOVER for the per-item
  // ages and edition). Plain labels — a prompt list for the
  // parents, not a clinical record. Stored ticks match a
  // catalogue item by catalogueId, stable id, normalised text, or
  // a legacy alias (the pre-HPB starter labels), so existing
  // ticks migrate without breaking. A ticked item with no doneOn
  // keeps no date — achieved dates are never invented.
  const MILESTONE_CATALOGUE = [
    { months: 6, items: ["Laughs out loud", "Rolls over", "Gets excited at an attractive toy", "Looks at small objects like a raisin", "Bears weight on legs when held"] },
    { months: 9, items: [
      { text: "Sits alone without support", aliases: ["Sits steadily on her own", "ms-6-sits-steadily-on-her-own"] },
      "Passes a cube from hand to hand",
      "Turns towards a sound",
      "Works for a toy out of reach",
    ] },
    { months: 12, items: [
      "Waves bye-bye",
      "Claps hands",
      { text: "Pulls to stand", aliases: ["Crawls and cruises furniture", "ms-9-crawls-and-cruises-furniture", "ms-9-pulls-to-stand"] },
      "Picks up small things with thumb and finger",
      "Says single syllables like ba, da",
      "Bangs two blocks together",
    ] },
    { months: 15, items: [
      { text: "Indicates wants by pointing or gestures", aliases: ["Points to ask for something", "ms-15-points-to-ask-for-something"] },
      "Pincer grasp (thumb and index fingertips)",
      { text: "Says Papa/Mama specifically", aliases: ["First clear words", "ms-12-first-clear-words"] },
      "Stands alone",
    ] },
    { months: 18, items: [
      "Stoops to pick up a toy",
      { text: "Walks well with good balance", aliases: ["Walking independently", "Walks well on her own", "ms-12-walking-independently", "ms-15-walks-well-on-her-own"] },
      { text: "Scribbles", aliases: ["Scribbles with a crayon", "ms-12-scribbles-with-a-crayon"] },
      { text: "Copies household activities", aliases: ["Copies household chores", "ms-18-copies-household-chores"] },
      { text: "Builds a tower of 2 cubes", aliases: ["Stacks 2 blocks", "ms-12-stacks-2-blocks"] },
      { text: "Drinks from a cup", aliases: ["Drinks from a cup with some spilling", "ms-15-drinks-from-a-cup-with-some-spilling"] },
    ] },
    { months: 24, items: [
      { text: "Says 3 words other than Papa/Mama", aliases: ["Says 3 or more words besides mama/dada", "ms-15-says-3-or-more-words-besides-mama-dada"] },
      "Walks up steps",
      { text: "Uses a spoon to feed herself", aliases: ["Feeds herself with a spoon", "ms-18-feeds-herself-with-a-spoon"] },
      { text: "Builds a tower of 4 cubes", aliases: ["Stacks 4 blocks", "ms-18-stacks-4-blocks"] },
      "Removes a garment",
    ] },
    { months: 30, items: [
      "Plays imaginatively, like combing a doll's hair",
      "Walks down steps",
      { text: "Kicks a ball forward", aliases: ["Kicks a ball", "ms-24-kicks-a-ball"] },
      { text: "Combines 2 words", aliases: ["Puts 2 words together", "ms-24-puts-2-words-together"] },
      { text: "Builds a tower of 6 cubes", aliases: ["Stacks 6 blocks", "ms-24-stacks-6-blocks"] },
      { text: "Names 2 pictures", aliases: ["Names pictures in a book", "ms-30-names-pictures-in-a-book"] },
    ] },
    { months: 36, items: [
      { text: "Jumps up with both feet", aliases: ["Jumps with both feet", "ms-30-jumps-with-both-feet"] },
      "Puts on clothing",
      "Builds a tower of 8 cubes",
      "Names 4 pictures",
    ] },
  ];

  function milestoneSlug(text) {
    return String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  }

  function milestoneCatalogueItems() {
    const out = [];
    for (const band of MILESTONE_CATALOGUE) {
      for (const entry of band.items) {
        const text = typeof entry === "string" ? entry : entry.text;
        const aliases = typeof entry === "string" ? [] : entry.aliases || [];
        out.push({ id: `ms-${band.months}-${milestoneSlug(text)}`, text, months: band.months, aliases });
      }
    }
    return out;
  }

  // Current = unticked items from bands already reached (plus
  // unticked custom items). Upcoming = next band only, as preview.
  // Achieved = ticked items, newest first, doneOn shown only when
  // actually recorded. Unborn / no birth date = empty view.
  function milestoneView(kid, today) {
    const empty = { current: [], upcoming: [], achieved: [], ageMonths: null };
    const born = kid && (kid.bornDate || kid.born);
    if (!isValidIso(born) || !isValidIso(today) || born > today) return empty;
    const ageMonths = ageParts(born, today).months;
    const stored = Array.isArray(kid.milestones) ? kid.milestones : [];
    const catalogue = milestoneCatalogueItems();
    const byKey = new Map();
    for (const item of catalogue) {
      byKey.set(item.id, item);
      byKey.set(milestoneSlug(item.text), item);
      for (const alias of item.aliases || []) {
        byKey.set(alias, item);
        byKey.set(milestoneSlug(alias), item);
      }
    }
    const matched = new Map(); // catalogue id -> stored row
    const custom = [];
    for (const row of stored) {
      if (!row || !row.text) continue;
      const cat = byKey.get(row.catalogueId) || byKey.get(row.id) || byKey.get(milestoneSlug(row.text));
      if (cat && !matched.has(cat.id)) matched.set(cat.id, row);
      else custom.push(row);
    }
    const nextBand = MILESTONE_CATALOGUE.find((band) => band.months > ageMonths);
    const current = [];
    const upcoming = [];
    const achieved = [];
    for (const item of catalogue) {
      const row = matched.get(item.id);
      const view = {
        id: row && row.id ? row.id : item.id,
        catalogueId: item.id,
        text: row && row.text ? row.text : item.text,
        months: item.months,
        done: Boolean(row && row.done),
        doneOn: row && isValidIso(row.doneOn) ? row.doneOn : null,
      };
      if (view.done) achieved.push(view);
      else if (item.months <= ageMonths) current.push(view);
      else if (nextBand && item.months === nextBand.months) upcoming.push(view);
    }
    for (const row of custom) {
      const view = {
        id: row.id,
        catalogueId: null,
        text: row.text,
        months: null,
        done: Boolean(row.done),
        doneOn: isValidIso(row.doneOn) ? row.doneOn : null,
      };
      if (view.done) achieved.push(view);
      else current.push(view);
    }
    achieved.sort((a, b) => String(b.doneOn || "").localeCompare(String(a.doneOn || "")) || a.text.localeCompare(b.text));
    return { current, upcoming, achieved, ageMonths };
  }

  function needsAttention(state, today, limit, money) {
    const cap = limit == null ? 8 : Math.max(0, limit);
    const hub = state || {};
    const items = [];

    for (const item of effectiveKeyDates(hub, today)) {
      if (item.date >= today || !NEEDS_ATTENTION_KINDS.has(item.kind) || isCancelledItem(item)) continue;
      const days = diffDays(item.date, today);
      items.push({ ...item, source: "keyDate", daysOverdue: days, subtitle: overdueLabel(days) });
    }

    for (const policy of insurancePolicies(hub.insurance)) {
      // GIRO / MediSave / CPF premiums deduct themselves; a past
      // nextDue there is a stale sheet date, not an action owed.
      if (!isChildPolicyPerson(policy.person)) continue;
      if (policy.autoPayment) continue;
      if (policy.status === "cancelled" || !isValidIso(policy.nextDue) || policy.nextDue >= today) continue;
      const days = diffDays(policy.nextDue, today);
      items.push({
        id: policy.id,
        person: policy.person,
        title: `${policy.person} · ${policy.name}`,
        date: policy.nextDue,
        kind: "renewal",
        source: "insurance",
        daysOverdue: days,
        subtitle: overdueLabel(days),
      });
    }

    for (const item of oneOffReminders(hub)) {
      // Childcare closures in the past are events, not actions owed.
      if (String(item.id).startsWith("closure-")) continue;
      if (!isValidIso(item.date) || item.date >= today) continue;
      const days = diffDays(item.date, today);
      items.push({ ...item, daysOverdue: days, subtitle: overdueLabel(days) });
    }
    const warranties = (hub.home && Array.isArray(hub.home.warranties) ? hub.home.warranties : []);
    warranties.forEach((warranty, index) => {
      if (!warranty || !warranty.item || !isValidIso(warranty.until) || warranty.until >= today) return;
      const days = diffDays(warranty.until, today);
      items.push({
        id: `warranty-${index}`,
        title: `Warranty ended: ${warranty.item}`,
        date: warranty.until,
        kind: "home",
        source: "snapshot",
        daysOverdue: days,
        subtitle: overdueLabel(days),
      });
    });

    items.push(...syncStaleItems(hub, today));

    for (const trip of hub.trips || []) {
      if (!trip || !isValidIso(trip.start) || !isValidIso(trip.end)) continue;
      if (trip.end < today || diffDays(today, trip.start) > 90) continue;
      const coverage = tripCoverage(trip);
      if (!coverage.gaps.length) continue;
      const place = tripPlace(trip);
      const wholeTrip = coverage.hotelStatus === "tbc";
      items.push({
        id: `trip-gap-${trip.id || trip.start}`,
        tripId: trip.id || "",
        title: wholeTrip
          ? `${place} trip: hotel to be confirmed`
          : `${place} trip: hotel gap ${coverage.gapLabel}`,
        date: trip.start,
        kind: "trip",
        source: "trip",
        daysOverdue: Math.max(0, diffDays(trip.start, today)),
        subtitle: wholeTrip
          ? `${formatDayMonth(trip.start)}–${formatDayMonth(trip.end)} · no stay booked yet`
          : `No stay ${coverage.gapLabel} · ${coverage.coveredNights} of ${coverage.nights} nights covered`,
      });
    }

    // Telemedicine/other work synced onto a trip day is a clash to
    // resolve, not something to hide. Wei Liang's blocks only;
    // away blocks mid-trip are simply suppressed in the agenda.
    for (const trip of hub.trips || []) {
      if (!trip || !isValidIso(trip.start) || !isValidIso(trip.end)) continue;
      if (trip.end < today) continue;
      for (let iso = trip.start > today ? trip.start : today; iso <= trip.end; iso = addDays(iso, 1)) {
        for (const block of scheduleBlocksOn(hub, iso)) {
          if (block.owner !== "WL") continue;
          if (block.kind !== "telemed" && block.kind !== "work") continue;
          items.push({
            id: `schedule-trip-conflict-${iso}-${block.kind}`,
            tripId: trip.id || "",
            title: `${block.kind === "telemed" ? "Telemedicine" : "Work"} scheduled during ${trip.title || tripPlace(trip)}`,
            date: iso,
            kind: "task",
            source: "schedule",
            daysOverdue: 0,
            subtitle: `${block.title} · ${formatWeekdayDayMonth(iso)}`,
          });
        }
      }
    }

    // Month-end checklist left unticked from 3 days after the
    // month ended (last month only, never the current month). Only
    // judged when the expense log is loaded, so a derived reclaim
    // tick is honoured and an unread log never false-flags.
    if (money && money.autoState) {
      const view = moneyChecklistView(money.autoState, hub, today, "last", money.cards, money.expensesState);
      const monthEnd = addDays(`${view.month}-01`, 32).slice(0, 8) + "01";
      if (view.found && diffDays(monthEnd, today) + 1 >= 3) {
        for (const step of view.steps) {
          if (step.done) continue;
          items.push({
            id: `month-end-${view.month}-${step.id}`,
            title: `${view.title} month-end: ${step.id === "pay" ? "card bills not ticked as paid" : "joint-account reclaim not ticked"}`,
            date: monthEnd,
            kind: "task",
            source: "moneyChecklist",
            daysOverdue: diffDays(monthEnd, today),
            amount: step.id === "reclaim" ? step.remaining : null,
            subtitle: step.id === "reclaim"
              ? `${formatMoney(step.remaining)} to reclaim from the joint account`
              : "Pay the card bills from your own account",
          });
        }
      }
    }

    // Milestone prompts: unticked catalogue items from a band
    // reached over 30 days ago, capped at 2. Prompt only — a
    // milestone is never auto-ticked.
    let milestonePrompts = 0;
    for (const kid of hub.kids || []) {
      if (milestonePrompts >= 2) break;
      const born = kid && (kid.bornDate || kid.born);
      if (!isValidIso(born) || born > today) continue;
      const view = milestoneView(kid, today);
      // Only the most recent reached band prompts; older unticked
      // catalogue items stay on the list without nagging.
      const latestBand = Math.max(0, ...view.current.map((i) => i.months || 0));
      for (const item of view.current) {
        if (item.months !== latestBand) continue;
        if (milestonePrompts >= 2) break;
        if (item.months == null) continue;
        const bandDate = addMonthsClamped(born, item.months);
        if (diffDays(bandDate, today) <= 30) continue;
        milestonePrompts += 1;
        items.push({
          id: `milestone-${kid.id}-${item.catalogueId || item.id}`,
          title: `${kid.name || kid.id}: ${item.text.charAt(0).toLowerCase()}${item.text.slice(1)} yet?`,
          date: bandDate,
          kind: "task",
          source: "milestone",
          childId: kid.id,
          daysOverdue: diffDays(bandDate, today),
          subtitle: `${item.months}-month milestone — tick it in Kids when seen`,
        });
      }
    }

    const seen = new Set();
    return items
      .sort((a, b) =>
        (a.source === "moneyChecklist" ? 0 : 1) - (b.source === "moneyChecklist" ? 0 : 1) ||
        String(a.date).localeCompare(String(b.date)) ||
        String(a.title).localeCompare(String(b.title))
      )
      .filter((item) => {
        const key = needsDedupeKey(item);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, cap);
  }

  // Restock quick-add dedupe: an unchecked item with the same text
  // (trimmed, case-insensitive) already covers the tap. A ticked-off
  // item does not, so buying it again can be added afresh.
  function hasOpenListItem(items, text) {
    const wanted = String(text || "").trim().toLowerCase();
    if (!wanted) return false;
    return (items || []).some(
      (item) => item && !item.done && String(item.text || "").trim().toLowerCase() === wanted
    );
  }

  // Household top movers for the restock chips. Titles only — prices
  // are checked live before any buy, and a chip tap only adds the
  // item to the shopping list; it never orders anything.
  const RESTOCK_ITEMS = [
    "Tissue carton",
    "Baby wipes (blue anti-bacterial)",
    "Diapers — Anya M",
    "Kitchen towel",
    "Bin liners",
    "Baby laundry detergent",
    "Dishwasher packs",
    "Toothpaste",
  ];

  // Shopping display filter: bought items clear themselves. A done
  // item stamped doneAt (Asia/Singapore date, set when ticked) shows
  // for a week so a mis-tick can be undone, then drops off display.
  // Legacy done items with no stamp are the ones that lingered
  // forever, so they drop off too. Display only — nothing is
  // deleted from the stored list.
  function visibleListItems(items, today) {
    return (items || []).filter((item) => {
      if (!item || !item.done) return Boolean(item);
      if (!isValidIso(item.doneAt) || !isValidIso(today)) return false;
      return diffDays(item.doneAt, today) <= 7;
    });
  }

  // Family tasks / Shopping (Google Tasks, via the familyhub-tasks Edge
  // Function). The assignee rides in the Google task title as a "[WL] " /
  // "[ZL] " / "[Both] " prefix so it survives in Google Tasks itself; a
  // task with no prefix (added directly in Google Tasks) reads as Both.
  // Shopping titles are plain. These helpers mirror
  // supabase/functions/familyhub-tasks/transform.ts — keep the two in step.
  const FAMILY_TASK_ASSIGNEES = ["WL", "ZL", "Both"];
  const FAMILY_TASK_PREFIX = /^\[(WL|ZL|Both)\]\s*/i;

  function normalizeFamilyTaskAssignee(value) {
    const v = String(value || "").trim().toLowerCase();
    if (v === "wl") return "WL";
    if (v === "zl") return "ZL";
    return "Both";
  }

  function parseFamilyTaskTitle(raw) {
    const text = String(raw || "").replace(/\s+/g, " ").trim();
    const match = text.match(FAMILY_TASK_PREFIX);
    if (!match) return { assignee: "Both", title: text || "(untitled task)" };
    return {
      assignee: normalizeFamilyTaskAssignee(match[1]),
      title: text.slice(match[0].length).trim() || "(untitled task)",
    };
  }

  function formatFamilyTaskTitle(title, assignee) {
    const clean = String(title || "").replace(/\s+/g, " ").trim().replace(FAMILY_TASK_PREFIX, "").trim();
    return `[${normalizeFamilyTaskAssignee(assignee)}] ${clean}`;
  }

  // Whole days a task is past its due date; 0 when due today, in the
  // future, undated, or the dates do not parse. Date-part comparison
  // only — Google stores a due date as midnight UTC of that date.
  function familyTaskOverdueDays(task, today) {
    if (!task || !isValidIso(task.due) || !isValidIso(today)) return 0;
    return task.due < today ? diffDays(task.due, today) : 0;
  }

  // Open-task order: overdue first, then by due date, then by when the
  // task was created; undated tasks sit after the dated ones, oldest
  // first. Returns a sorted copy; the input is left alone.
  function sortFamilyTasks(tasks, today) {
    return [...(tasks || [])].sort((a, b) => {
      const dueA = a && isValidIso(a.due) ? a.due : "";
      const dueB = b && isValidIso(b.due) ? b.due : "";
      if (dueA && dueB && dueA !== dueB) return dueA < dueB ? -1 : 1;
      if (dueA && !dueB) return -1;
      if (!dueA && dueB) return 1;
      const createdA = String((a && a.created) || "");
      const createdB = String((b && b.created) || "");
      if (createdA !== createdB) return createdA < createdB ? -1 : 1;
      return String((a && a.title) || "").localeCompare(String((b && b.title) || ""));
    });
  }

  // Reshape one list from the familyhub-tasks reply for display:
  // defensive about missing fields, open tasks re-sorted here (so the
  // order holds even if the reply changes), overdue days recomputed
  // against the hub's Singapore today, completed capped at 20.
  function familyTaskListView(list, today, withAssignee) {
    const clean = (items, done) =>
      (Array.isArray(items) ? items : [])
        .filter((item) => item && item.id)
        .map((item) => {
          const parsed = withAssignee
            ? {
                assignee: FAMILY_TASK_ASSIGNEES.includes(item.assignee)
                  ? item.assignee
                  : parseFamilyTaskTitle(item.title).assignee,
                title: String(item.title || "").replace(/\s+/g, " ").trim() || "(untitled task)",
              }
            : {
                assignee: null,
                title: String(item.title || "").replace(/\s+/g, " ").trim() || "(untitled task)",
              };
          const task = {
            id: String(item.id),
            title: parsed.title,
            assignee: parsed.assignee,
            due: isValidIso(item.due) ? item.due : null,
            created: item.created || null,
            completed: item.completed || null,
            done,
          };
          task.overdueDays = done ? 0 : familyTaskOverdueDays(task, today);
          return task;
        });
    return {
      open: sortFamilyTasks(clean(list && list.open, false), today),
      completed: clean(list && list.completed, true).slice(0, 20),
    };
  }

  function familyTasksView(payload, today) {
    const lists = payload && typeof payload === "object" ? payload.lists || {} : {};
    return {
      connected: Boolean(payload && payload.connected),
      family: familyTaskListView(lists.family, today, true),
      shopping: familyTaskListView(lists.shopping, today, false),
    };
  }

  // Auto-refresh throttle: at most one quiet re-pull per interval when
  // the page becomes visible / regains focus. No previous refresh (or
  // a bogus timestamp) means refresh now; a clock that went backwards
  // waits rather than hammering.
  function shouldRefresh(lastMs, nowMs, minIntervalMs) {
    const interval =
      Number.isFinite(minIntervalMs) && minIntervalMs > 0 ? minIntervalMs : 30000;
    if (!Number.isFinite(nowMs)) return false;
    if (!Number.isFinite(lastMs) || lastMs <= 0) return true;
    return nowMs - lastMs >= interval;
  }

  // Key dates lists (Home upcoming, Calendar Key dates / Further
  // ahead) deliberately exclude insurance policies (10 Dec 2026,
  // Loh: GIRO-auto renewals are not actionable, just clutter).
  // Insurance data, Money bills and the Docs insurance view are
  // unaffected; Needs-you already excludes auto-paid policies.
  function upcomingKeyDates(state, today, limit) {
    const agendaIds = new Set(homeAgenda(state, today).filter((ev) => ev.source === "keyDate").map((ev) => ev.sourceId));
    const hub = effectiveKeyDates(state, today)
      .filter((item) => item.date >= today && diffDays(today, item.date) <= 120 && !agendaIds.has(item.id))
      .map((item) => ({ ...item, source: "keyDate" }));
    const extra = upcomingReminders(state, today, 120).filter((item) => !agendaIds.has(item.id));
    return hub
      .concat(extra)
      .sort((a, b) =>
        (a.source === "moneyChecklist" ? 0 : 1) - (b.source === "moneyChecklist" ? 0 : 1) ||
        String(a.date).localeCompare(String(b.date)) ||
        String(a.title).localeCompare(String(b.title))
      )
      .slice(0, limit || 8);
  }

  function remindersAfter(state, afterDate) {
    const hub = effectiveKeyDates(state, addDays(afterDate, 1))
      .filter((item) => item.date > afterDate)
      .map((item) => ({ id: item.id, title: item.title, date: item.date, kind: item.kind || "date", source: "keyDate" }));
    const extra = upcomingReminders(state, addDays(afterDate, 1), 800);
    return hub
      .concat(extra)
      .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
  }

  function reminder(id, title, date, kind, subtitle) {
    return { id, title, date, kind: kind || "date", source: "snapshot", subtitle: subtitle || "" };
  }

  function oneOffReminders(state) {
    const out = [];
    const mcst = state.home && state.home.mcst;
    if (mcst && mcst.nextDue) out.push(reminder("mcst-due", "MCST bill due", mcst.nextDue, "bill", mcst.agent || ""));
    const car = state.car || null;
    if (car && car.coeExpiry) out.push(reminder("car-coe", "Car COE expires", car.coeExpiry, "car", car.model || ""));
    if (car && car.roadTax && car.roadTax.end) out.push(reminder("car-road-tax", "Road tax ends", car.roadTax.end, "car", ""));
    if (car && car.insurance && car.insurance.end) out.push(reminder("car-insurance", "Car insurance ends", car.insurance.end, "car", (car.insurance && car.insurance.insurer) || ""));
    const closures = (state.childcare && state.childcare.closures) || [];
    closures.forEach((closure, index) => {
      if (!closure || !closure.date) return;
      const reason = closure.reason ? `Childcare closed · ${closure.reason}` : "Childcare closed";
      out.push(reminder(closure.id || `closure-${index}`, reason, closure.date, "task", (state.childcare && state.childcare.centre) || ""));
    });
    return out.filter((item) => item.date);
  }

  function annualDateFor(entry, year) {
    const month = Number(entry && entry.month);
    const day = Number(entry && entry.day);
    if (!month || !day || month > 12 || day > 31) return null;
    const iso = isoOf(new Date(Date.UTC(year, month - 1, day)));
    if (Number(iso.slice(5, 7)) !== month || Number(iso.slice(8, 10)) !== day) return null;
    return iso;
  }

  function nextAnnualDate(entry, today) {
    if (!entry || !entry.label) return null;
    const year = Number(String(today).slice(0, 4));
    let iso = annualDateFor(entry, year);
    if (iso && iso < today) iso = annualDateFor(entry, year + 1);
    if (!iso) return null;
    if (entry.sinceYear && Number(iso.slice(0, 4)) < Number(entry.sinceYear)) {
      iso = annualDateFor(entry, Number(entry.sinceYear));
      if (iso && iso < today) iso = annualDateFor(entry, Number(entry.sinceYear) + 1);
    }
    return iso;
  }

  function annualReminders(state, today, withinDays) {
    return (state.annualDates || [])
      .map((entry, index) => {
        const date = nextAnnualDate(entry, today);
        if (!date || diffDays(today, date) > withinDays) return null;
        return reminder(entry.id || `annual-${index}`, entry.label, date, "family", "Every year");
      })
      .filter(Boolean);
  }

  function remindersOnDate(state, iso) {
    const hits = oneOffReminders(state).filter((item) => item.date === iso);
    (state.annualDates || []).forEach((entry, index) => {
      const year = Number(iso.slice(0, 4));
      if (annualDateFor(entry, year) !== iso) return;
      if (entry.sinceYear && year < Number(entry.sinceYear)) return;
      hits.push(reminder(entry.id || `annual-${index}`, entry.label, iso, "family", "Every year"));
    });
    return hits.map((item) => ({
      id: item.id,
      source: "snapshot",
      sourceId: item.id,
      title: item.title,
      subtitle: item.subtitle,
      kind: item.kind,
      date: iso,
    }));
  }

  function upcomingReminders(state, today, withinDays) {
    return oneOffReminders(state)
      .filter((item) => item.date >= today && diffDays(today, item.date) <= withinDays)
      .concat(annualReminders(state, today, withinDays))
      .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
  }

  function round2(n) {
    return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  }

  function asAmount(value) {
    if (typeof value === "number") return Number.isFinite(value) ? value : 0;
    if (typeof value === "string" && value.trim() !== "") {
      const n = Number(value);
      return Number.isFinite(n) ? n : 0;
    }
    return 0;
  }

  function formatMoney(n) {
    const value = round2(n);
    const sign = value < 0 ? "−" : "";
    const formatted = Math.abs(value).toLocaleString("en-SG", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return `${sign}S$${formatted}`;
  }

  function formatBedtime(hhmm) {
    const match = /^(\d{2}):(\d{2})$/.exec(hhmm || "");
    if (!match) return hhmm || "";
    let hour = Number(match[1]);
    const minutes = match[2];
    const suffix = hour >= 12 ? "pm" : "am";
    hour %= 12;
    if (hour === 0) hour = 12;
    return `~${hour}${minutes === "00" ? "" : `:${minutes}`} ${suffix}`;
  }

  function brandsIn(text) {
    const hay = String(text || "").toLowerCase();
    return BRANDS.filter((brand) => hay.includes(brand));
  }

  function expenseRows(expensesState) {
    return ((expensesState && expensesState.expenses) || []).map((row) => ({ ...row, amount: asAmount(row.amount) }));
  }

  function excludedRows(autoState) {
    return ((autoState && autoState.excludedExpenses) || []).map((row) => ({ ...row, amount: asAmount(row.amount) }));
  }

  function lastChargeFor(item, expensesState, autoState) {
    const brands = brandsIn(`${item.title || ""} ${item.notes || ""}`);
    if (!brands.length) return null;
    const rows = expenseRows(expensesState).concat(excludedRows(autoState).filter((row) => row.type !== "trip"));
    const hits = rows.filter((row) => {
      const hay = `${row.note || ""} ${row.category || ""}`.toLowerCase();
      return brands.some((brand) => hay.includes(brand));
    });
    if (!hits.length) return null;
    hits.sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
    const latest = hits[0];
    if (!Number.isFinite(latest.amount)) return null;
    return { amount: round2(latest.amount), date: latest.date || "", count: hits.length };
  }

  function dedupeRows(rows) {
    const seen = new Map();
    for (const row of rows) {
      const key = row.id || `${row.date}|${row.amount}|${row.note || ""}`;
      if (!seen.has(key)) seen.set(key, row);
    }
    return [...seen.values()];
  }

  function matchingTripRule(rules, trip) {
    if (!trip) return null;
    const list = Array.isArray(rules) ? rules : [];
    return (
      list.find((rule) => rule && rule.from && rule.to && rule.from <= trip.end && rule.to >= trip.start) || null
    );
  }

  function summarizeMoney(expensesState, autoState, today, hub) {
    const source = hub || { trips: [], keyDates: [], recurring: [] };
    const personal = expenseRows(expensesState);
    const excluded = excludedRows(autoState);
    const month = monthKey(today);
    // Household budget card mirrors expense-tracker's Combined tab month
    // total: excludedExpenses with type "combined" in this calendar month.
    // The budget figure is combinedMonthlyBudget (Household Expenses
    // Summary!B1), not the personal monthlyBudget.
    const combinedRows = excluded.filter((row) => row.type === "combined" && monthKey(row.date) === month);
    const spent = round2(combinedRows.reduce((sum, row) => sum + row.amount, 0));
    const budgetRaw = autoState ? autoState.combinedMonthlyBudget : null;
    const budget = budgetRaw === null || budgetRaw === undefined || budgetRaw === "" ? null : round2(asAmount(budgetRaw));
    const totals = new Map();
    for (const row of combinedRows) {
      const name = row.category || "Uncategorised";
      const bucket = totals.get(name) || { amount: 0, lines: [] };
      bucket.amount += row.amount;
      bucket.lines.push({
        date: row.date || "",
        description: String(row.note || row.merchant || name).trim() || name,
        amount: round2(row.amount),
      });
      totals.set(name, bucket);
    }
    const categories = [...totals.entries()]
      .map(([name, bucket]) => ({
        name,
        amount: round2(bucket.amount),
        lines: bucket.lines.sort((a, b) => String(b.date).localeCompare(String(a.date)) || b.amount - a.amount),
      }))
      .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
    const maxCategory = categories.reduce((max, row) => Math.max(max, row.amount), 0);

    const tripTagged = dedupeRows(
      excluded.filter((row) => row.type === "trip").concat(personal.filter((row) => row.type === "trip" || row.trip))
    );
    const featured = featuredTrip(source, today);
    const rule = matchingTripRule(autoState && autoState.tripRules, featured);
    let included = [];
    let windowNote = "";
    if (featured) {
      const start = featured.start;
      const end = featured.end;
      // An explicit trip tag always wins over the date window: a refund
      // for another trip dated inside this trip stays in its own bucket.
      // Only untagged trip-type rows are swept in by date.
      included = tripTagged.filter(
        (row) =>
          (rule && row.trip === rule.label) ||
          (!row.trip && row.type === "trip" && row.date >= start && row.date <= end)
      );
        windowNote = rule
        ? `Tagged “${rule.label}” in the household expense log, plus any untagged trip-type charge dated ${formatDayMonth(start)}–${formatDayMonth(end)}.`
        : `Untagged trip-type charges dated ${formatDayMonth(start)}–${formatDayMonth(end)}.`;
    } else {
      included = tripTagged.filter((row) => !row.trip && monthKey(row.date) === month);
      windowNote = `Trip-type charges dated in ${monthTitle(today)}.`;
    }
    included.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const includedIds = new Set(included.map((row) => row.id));
    const otherMap = new Map();
    for (const row of tripTagged) {
      if (includedIds.has(row.id)) continue;
      const label = row.trip || "Untagged";
      const bucket = otherMap.get(label) || { label, total: 0, count: 0 };
      bucket.total = round2(bucket.total + row.amount);
      bucket.count += 1;
      otherMap.set(label, bucket);
    }

    let emptyMessage = null;
    if (!included.length) {
      emptyMessage = tripTagged.length
        ? "No trip-type entries found for this window."
        : "No trip-type entries found in expenses_automation.";
    }

    const personalIds = new Set(personal.filter((row) => row.type === "trip" || row.trip).map((row) => row.id));
    const lines = included.map((row) => ({
      date: row.date,
      category: row.category || "Trip",
      amount: round2(row.amount),
      inPersonalBudget: personalIds.has(row.id),
    }));

    const datedBills = effectiveKeyDates(source, today)
      .filter((item) => BILL_KINDS.has(item.kind) && !isCancelledItem(item) && item.date >= today && diffDays(today, item.date) <= 70)
      .map((item) => ({
        id: item.id,
        title: item.title,
        date: item.date,
        kind: item.kind,
        source: "keyDate",
        charge: lastChargeFor(item, expensesState, autoState),
      }));
    // Insurance renewals and the MCST snapshot due date belong on the
    // bills card too; they used to be absent there while duplicating
    // across Home/Kids. Deduped against key-date bills describing the
    // same thing (same brand, or same core title within a week).
    const billAlreadyListed = (title, date) =>
      datedBills.some((bill) => {
        const sameBrand = brandsIn(title).some((brand) => brandsIn(bill.title).includes(brand));
        const sameCore = needsDedupeKey({ title, date }) === needsDedupeKey(bill);
        const nearDate = Math.abs(diffDays(bill.date, date)) <= 7;
        return sameCore || (sameBrand && nearDate);
      });
    for (const renewal of insuranceReminders(source.insurance, today, 70).filter((r) => isChildPolicyPerson(r.person))) {
      if (billAlreadyListed(renewal.title, renewal.date)) continue;
      datedBills.push({
        id: renewal.id,
        title: renewal.title,
        date: renewal.date,
        kind: "renewal",
        source: "insurance",
        subtitle: renewal.subtitle,
        charge: lastChargeFor({ title: renewal.title }, expensesState, autoState),
      });
    }
    const mcst = source.home && source.home.mcst;
    if (mcst && isValidIso(mcst.nextDue) && mcst.nextDue >= today && diffDays(today, mcst.nextDue) <= 70) {
      if (!billAlreadyListed("MCST bill due", mcst.nextDue)) {
        datedBills.push({
          id: "mcst-due",
          title: "MCST bill due",
          date: mcst.nextDue,
          kind: "bill",
          source: "snapshot",
          subtitle: mcst.agent || "",
          charge: lastChargeFor({ title: "MCST bill due" }, expensesState, autoState),
        });
      }
    }
    datedBills.sort((a, b) => a.date.localeCompare(b.date) || String(a.title).localeCompare(String(b.title)));
    const covered = new Set(datedBills.flatMap((item) => brandsIn(item.title)));
    const monthlyBills = (source.recurring || [])
      .filter((item) => item.kind === "bill" && !isCancelledItem(item) && !/simba/i.test(`${item.id || ""} ${item.title || ""}`) && !brandsIn(item.title).some((brand) => covered.has(brand)))
      .map((item) => {
        // A known dayOfMonth gives the next due date; without one the
        // bill stays dateless rather than inventing a day.
        const dayOfMonth = Number(item.dayOfMonth);
        let date = null;
        if (Number.isInteger(dayOfMonth) && dayOfMonth >= 1 && dayOfMonth <= 31) {
          const anchor = `${today.slice(0, 8)}${String(dayOfMonth).padStart(2, "0")}`;
          date = addMonthsClamped(anchor, 0);
          if (date < today) date = addMonthsClamped(anchor, 1);
          if (diffDays(today, date) > 70) date = null;
        }
        return {
          id: item.id,
          title: item.title,
          date,
          kind: "bill",
          source: "recurring",
          note: item.rruleNote || "Monthly",
          charge: lastChargeFor(item, expensesState, autoState),
        };
      });

    const plannedView = plannedVsActual(categories, source.moneyPlanned);
    return {
      month,
      monthTitle: monthTitle(today),
      budget,
      spent,
      remaining: budget === null ? null : round2(budget - spent),
      categories: plannedView.rows.map((row) => ({ ...row, width: maxCategory > 0 ? row.amount / maxCategory : 0 })),
      planned: plannedView,
      trip: {
        title: featured ? `${tripPlace(featured)} trip spend` : "Trip spend",
        total: round2(included.reduce((sum, row) => sum + row.amount, 0)),
        count: included.length,
        note: windowNote,
        emptyMessage,
        lines,
        place: featured ? tripPlace(featured) : "Trip",
      },
      otherTrips: [...otherMap.values()].sort((a, b) => b.total - a.total),
      bills: datedBills
        .concat(monthlyBills)
        .sort((a, b) => String(a.date || "9999-12-31").localeCompare(String(b.date || "9999-12-31")) || String(a.title).localeCompare(String(b.title))),
      foundExpenses: Boolean(expensesState),
      foundAutomation: Boolean(autoState),
    };
  }

  // Category planned vs actual. Planned figures are synced hourly from
  // TeoLoh Saving/Spending into state.moneyPlanned (see HANDOVER):
  // { asOf, syncedAt, food, transport, bills, housekeeping, buffer }.
  // Actual category names come from the expense log; matching is by
  // normalised name with a few aliases. Categories with no plan
  // (Shopping, Health, anything else) are "unplanned" and measured
  // together against the buffer. Missing planned data hides the
  // planned layer entirely — bars stay actual-only.
  const PLANNED_KEYS = [
    { key: "food", label: "Food", aliases: ["food", "groceries", "grocery", "dining", "food & drink", "food and drink"] },
    { key: "transport", label: "Transport", aliases: ["transport", "transportation", "petrol", "taxi"] },
    { key: "bills", label: "Bills", aliases: ["bills", "bill", "utilities", "electricity", "electricity/water"] },
    { key: "housekeeping", label: "Housekeeping", aliases: ["housekeeping", "house keeping", "helper", "cleaning"] },
  ];

  function plannedVsActual(categories, plannedRaw) {
    const rows = (Array.isArray(categories) ? categories : []).map((row) => ({ ...row }));
    if (!plannedRaw || typeof plannedRaw !== "object") {
      return { available: false, rows, unplanned: null, buffer: null };
    }
    const planned = {};
    let any = false;
    for (const spec of PLANNED_KEYS) {
      planned[spec.key] = moneyOrNull(plannedRaw[spec.key]);
      if (planned[spec.key] !== null) any = true;
    }
    const buffer = moneyOrNull(plannedRaw.buffer);
    if (!any && buffer === null) return { available: false, rows, unplanned: null, buffer: null };
    const seen = new Set();
    let unplannedTotal = 0;
    const unplannedNames = [];
    for (const row of rows) {
      const name = String(row.name || "").trim().toLowerCase();
      const spec = PLANNED_KEYS.find((s) => s.aliases.includes(name));
      if (spec && planned[spec.key] !== null && !seen.has(spec.key)) {
        seen.add(spec.key);
        row.planned = planned[spec.key];
        row.plannedKey = spec.key;
        row.diff = round2(row.amount - row.planned);
        row.over = row.diff > 0;
        row.unplanned = false;
      } else {
        row.planned = null;
        row.diff = null;
        row.over = false;
        row.unplanned = true;
        unplannedTotal = round2(unplannedTotal + row.amount);
        unplannedNames.push(row.name);
      }
    }
    // Planned categories with no spend yet still show, at zero actual.
    for (const spec of PLANNED_KEYS) {
      if (planned[spec.key] !== null && !seen.has(spec.key)) {
        rows.push({ name: spec.label, amount: 0, lines: [], planned: planned[spec.key], plannedKey: spec.key, diff: round2(-planned[spec.key]), over: false, unplanned: false });
      }
    }
    rows.sort((a, b) => b.amount - a.amount || String(a.name).localeCompare(String(b.name)));
    return {
      available: true,
      asOf: plannedRaw.asOf || "",
      rows,
      buffer,
      unplanned: {
        total: unplannedTotal,
        names: unplannedNames,
        diff: buffer === null ? null : round2(unplannedTotal - buffer),
        over: buffer !== null && unplannedTotal > buffer,
      },
    };
  }

  function premiumView(value) {
    if (value && typeof value === "object") {
      return { monthly: moneyOrNull(value.monthly), yearly: moneyOrNull(value.yearly) };
    }
    return moneyOrNull(value);
  }

  function moneyOrNull(value) {
    if (typeof value === "number" && Number.isFinite(value)) return round2(value);
    if (typeof value === "string" && value.trim() !== "") {
      const n = Number(value);
      if (Number.isFinite(n)) return round2(n);
    }
    return null;
  }

  function allocationLines(value) {
    if (typeof value === "number" || typeof value === "string") {
      const amount = moneyOrNull(value);
      return amount === null ? [] : [{ name: "Variable allocations", amount }];
    }
    if (Array.isArray(value)) {
      return value
        .filter((item) => item && item.name)
        .map((item) => ({ name: String(item.name), amount: moneyOrNull(item.amount) }))
        .filter((item) => item.amount !== null);
    }
    if (value && typeof value === "object") {
      return Object.keys(value)
        .map((name) => ({ name, amount: moneyOrNull(value[name]) }))
        .filter((item) => item.amount !== null);
    }
    return [];
  }

  // Age of a daily sync stamp for the Money card badges. Stale is
  // more than two days, matching the Needs-you sync flag. A stamp in
  // the future (clock skew) reads as today; an unusable stamp is
  // null so no badge is invented.
  function syncAge(stamp, today) {
    const date = String(stamp || "").slice(0, 10);
    if (!isValidIso(date) || !isValidIso(today)) return null;
    const days = Math.max(0, diffDays(date, today));
    const label =
      days === 0 ? "synced today" : days === 1 ? "synced yesterday" : `synced ${days}d ago`;
    return { date, days, label, stale: days > 2 };
  }

  function fixedCostView(raw, today) {
    if (!raw || typeof raw !== "object") return null;
    const items = (Array.isArray(raw.items) ? raw.items : []).map((item, index) => ({
      id: item && item.id ? String(item.id) : `fc${index}`,
      name: (item && item.name) || "Item",
      amount: moneyOrNull(item && item.amount),
      note: (item && item.note) || "",
    }));
    const stored = moneyOrNull(raw.total);
    const summed = round2(items.reduce((sum, item) => sum + (item.amount || 0), 0));
    return {
      source: raw.source || "TeoLoh Financial Planning",
      asOf: raw.asOf || "",
      sync: syncAge(raw.syncedAt || raw.asOf, today),
      items,
      total: stored === null ? summed : stored,
      monthlyContribution: moneyOrNull(raw.monthlyContribution),
      householdFixedCosts: moneyOrNull(raw.householdFixedCosts),
      allocations: allocationLines(raw.variableAllocations),
    };
  }

  function policyIdentity(policy, index) {
    if (policy && policy.id) return String(policy.id);
    return `ins:${index}:${policy.person || ""}:${policy.name || ""}:${policy.nextDue || ""}`;
  }

  // Auto-deducted premiums: GIRO, MediSave or CPF, from the sheet
  // payment label or an explicit paymentMethod. Card/AMEX/cash and
  // unknown stay manual (flagged when past due, as before).
  function insuranceAutoPayment(policy) {
    const label = String((policy && (policy.paymentMethod || policy.payment)) || "");
    return /giro|medisave|cpf/i.test(label);
  }

  // Effective next due: auto-paid policies roll forward by their
  // frequency (yearly = 12 months, anything else monthly) so a
  // stale sheet date shows the next deduction, not an overdue.
  function effectiveInsuranceDue(policy, today) {
    const due = policy && policy.nextDue;
    if (!isValidIso(due) || !policy.autoPayment || due >= today) return due || null;
    const period = policy.frequency === "yearly" ? 12 : 1;
    let steps = 1;
    let occurrence = addMonthsClamped(due, period);
    while (occurrence < today && steps < 240) {
      steps += 1;
      occurrence = addMonthsClamped(due, steps * period);
    }
    return occurrence;
  }

  function insurancePolicies(raw) {
    if (!raw || typeof raw !== "object" || !Array.isArray(raw.policies)) return [];
    return raw.policies
      .filter((policy) => policy && typeof policy === "object")
      .map((policy, index) => ({
        id: policyIdentity(policy, index),
        person: /^yuna$/i.test(String(policy.person || "")) ? "Anna" : policy.person || "Family",
        category: policy.category || "",
        name: policy.name || "Cover",
        cover: policy.cover || "",
        premium: premiumView(policy.premium),
        frequency: policy.frequency || "",
        payment: policy.payment || policy.paymentMethod || "",
        paymentMethod: policy.paymentMethod || "",
        autoPayment: insuranceAutoPayment(policy),
        nextDue: policy.nextDue || null,
        status: policy.status === "cancelled" ? "cancelled" : "active",
      }));
  }

  function insuranceReminders(insurance, today, withinDays) {
    return insurancePolicies(insurance)
      .map((policy) => ({ policy, due: effectiveInsuranceDue(policy, today) }))
      .filter(({ policy, due }) => policy.status !== "cancelled" && due && due >= today && diffDays(today, due) <= withinDays)
      .map(({ policy, due }) => ({
        id: policy.id,
        person: policy.person,
        title: `${policy.person} · ${policy.name}`,
        date: due,
        kind: "renewal",
        source: "insurance",
        autoPayment: policy.autoPayment,
        subtitle: [policy.category, policy.frequency === "both" ? "" : policy.frequency, policy.autoPayment ? `${policy.payment || "GIRO"} · auto` : ""].filter(Boolean).join(" · "),
      }))
      .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
  }

  function insuranceView(raw, today, showCancelled) {
    const policies = insurancePolicies(raw).map((policy) => ({
      ...policy,
      nextDue: effectiveInsuranceDue(policy, today),
    }));
    if (!raw || typeof raw !== "object" || !Array.isArray(raw.policies)) return null;
    const visible = policies.filter((policy) => showCancelled || policy.status !== "cancelled");
    const preferred = ["Wei Liang", "Zhen Ling", "Anya", "Anna", "Yuna"];
    const people = preferred.concat(visible.map((policy) => policy.person).filter((person) => !preferred.includes(person)));
    const groups = [];
    for (const person of people) {
      const rows = visible.filter((policy) => policy.person === person);
      if (rows.length) groups.push({ person, policies: rows });
    }
    return {
      asOf: raw.asOf || "",
      sync: syncAge(raw.syncedAt || raw.asOf, today),
      groups,
      renewals: insuranceReminders(raw, today, 60),
      cancelledCount: policies.filter((policy) => policy.status === "cancelled").length,
    };
  }

  function homeCondoView(home, today) {
    if (!home || typeof home !== "object") return null;
    const mcst = home.mcst && typeof home.mcst === "object" ? home.mcst : null;
    if (!mcst && !Array.isArray(home.warranties) && !Array.isArray(home.facts)) return null;
    const breakdown = (mcst && mcst.breakdown) || {};
    const warranties = (Array.isArray(home.warranties) ? home.warranties : [])
      .filter((item) => item && item.item && (!item.until || item.until >= today))
      .map((item) => ({ item: item.item, until: item.until || null, note: item.note || "" }));
    const facts = (Array.isArray(home.facts) ? home.facts : [])
      .filter((fact) => fact && fact.label)
      .map((fact) => ({ label: String(fact.label), value: fact.value == null ? "" : String(fact.value) }));
    return {
      hasMcst: Boolean(mcst),
      agent: (mcst && mcst.agent) || "",
      mcstNo: (mcst && mcst.mcstNo) || "",
      quarterlyTotal: moneyOrNull(mcst && mcst.quarterlyTotal),
      breakdown: {
        management: moneyOrNull(breakdown.management),
        sinking: moneyOrNull(breakdown.sinking),
        gst: moneyOrNull(breakdown.gst),
      },
      currentPeriod: (mcst && mcst.currentPeriod) || null,
      nextDue: (mcst && mcst.nextDue) || "",
      folderUrl: safeUrl(mcst && mcst.folderUrl),
      warranties,
      facts,
      warrantiesLoaded: Array.isArray(home.warranties),
      factsLoaded: Array.isArray(home.facts),
    };
  }

  function carView(car, today) {
    if (!car || typeof car !== "object" || !car.model && !car.coeExpiry && !car.roadTax && !car.insurance) return null;
    const roadEnd = car.roadTax && car.roadTax.end;
    const coverEnd = car.insurance && car.insurance.end;
    return {
      model: car.model || "",
      registered: car.registered || "",
      owner: car.owner || "",
      coeExpiry: car.coeExpiry || "",
      loan: car.loan ? { lender: car.loan.lender || "", monthly: moneyOrNull(car.loan.monthly), method: car.loan.method || "" } : null,
      roadTax: car.roadTax ? { amount: moneyOrNull(car.roadTax.amount), start: car.roadTax.start || "", end: car.roadTax.end || "" } : null,
      insurance: car.insurance
        ? { insurer: car.insurance.insurer || "", premium: moneyOrNull(car.insurance.premium), start: car.insurance.start || "", end: car.insurance.end || "", ncd: car.insurance.ncd || "" }
        : null,
      folderUrl: safeUrl(car.folderUrl),
      roadTaxCheck: Boolean(roadEnd && roadEnd < today),
      insuranceCheck: Boolean(coverEnd && coverEnd < today),
    };
  }

  function childcareView(childcare, today) {
    if (!childcare || typeof childcare !== "object") return null;
    const closures = (Array.isArray(childcare.closures) ? childcare.closures : [])
      .filter((item) => item && item.date && item.date >= today)
      .map((item) => ({ date: item.date, reason: item.reason || "" }))
      .sort((a, b) => a.date.localeCompare(b.date));
    return {
      centre: childcare.centre || "",
      className: childcare.className || "",
      monthlyFee: moneyOrNull(childcare.monthlyFee),
      closures,
      folderUrl: safeUrl(childcare.folderUrl),
    };
  }

  // Earmarked joint funds + month movement, synced hourly from TeoLoh
  // Balances (joint block) into
  // state.netWorth.earmarked / .movement. Any missing figure simply
  // drops its row; no earmarked object hides the whole section.
  // Bucket List is Wei Liang's personal money (Personal Hub only) and
  // is deliberately absent here, so a stale bucketList on the row
  // never renders in the Family Hub.
  const EARMARKED_ROWS = [
    ["childInvestment", "Child Investment"],
    ["pregnancyFund", "Pregnancy Fund"],
    ["stupidFund", "Stupid Fund"],
    ["travel", "Travel"],
    ["miscFund", "Misc Fund"],
    ["jointTotal", "Joint Total"],
  ];

  function netWorthView(raw, today) {
    if (!raw || typeof raw !== "object") return null;
    const people = (Array.isArray(raw.byPerson) ? raw.byPerson : [])
      .filter((person) => person && person.name)
      .map((person) => ({ name: String(person.name), amount: moneyOrNull(person.amount) }));
    const earmarkedRaw = raw.earmarked && typeof raw.earmarked === "object" ? raw.earmarked : null;
    const earmarked = earmarkedRaw
      ? EARMARKED_ROWS.map(([key, label]) => ({ key, label, amount: moneyOrNull(earmarkedRaw[key]) })).filter((row) => row.amount !== null)
      : [];
    const movementRaw = raw.movement && typeof raw.movement === "object" ? raw.movement : null;
    const movementAmount = movementRaw ? moneyOrNull(movementRaw.amount) : null;
    return {
      asOf: raw.asOf || "",
      sync: syncAge(raw.syncedAt || raw.asOf, today),
      total: moneyOrNull(raw.total),
      byPerson: people,
      earmarked,
      movement: movementAmount === null ? null : {
        amount: movementAmount,
        vsMonth: movementRaw.vsMonth || "",
        up: movementAmount > 0,
        down: movementAmount < 0,
      },
      sourceUrl: safeUrl(raw.sourceUrl),
    };
  }

  function docLinkGroups(links) {
    if (!Array.isArray(links) || !links.length) return [];
    const groups = [];
    for (const link of links) {
      if (!link || !link.label) continue;
      const group = link.group || "Folders";
      let bucket = groups.find((item) => item.group === group);
      if (!bucket) {
        bucket = { group, links: [] };
        groups.push(bucket);
      }
      bucket.links.push({ label: String(link.label), url: safeUrl(link.url) });
    }
    return groups;
  }

  const DOC_GROUPS = ["Identity", "Family", "Kids & travel", "Home & car"];
  const DOC_GROUP_BY_ID = {
    "d-car": "Home & car", "d-insurance": "Home & car", "d-home": "Home & car",
    "d-s4k": "Kids & travel", "d-travel-packing": "Kids & travel",
  };
  // Docs tab grouping: explicit `group` field wins; known legacy ids are
  // inferred; anything else falls back to "Other" (shown last). Groups
  // render in DOC_GROUPS order, empty groups omitted, doc order preserved.
  function groupDocs(docs) {
    if (!Array.isArray(docs) || !docs.length) return [];
    const buckets = new Map();
    for (const doc of docs) {
      if (!doc || !doc.title) continue;
      let group = DOC_GROUPS.includes(doc.group) ? doc.group : DOC_GROUP_BY_ID[doc.id];
      if (!group) {
        const id = String(doc.id || "");
        if (/passport|nric|licence|license/.test(id)) group = "Identity";
        else if (/birth|marriage|lpa/.test(id)) group = "Family";
        else group = "Other";
      }
      if (!buckets.has(group)) buckets.set(group, []);
      buckets.get(group).push(doc);
    }
    return [...DOC_GROUPS, "Other"]
      .filter((group) => buckets.has(group))
      .map((group) => ({ group, docs: buckets.get(group) }));
  }

  function safeUrl(url) {
    try {
      const parsed = new URL(String(url || "").trim());
      if (parsed.protocol === "https:" || parsed.protocol === "http:") return parsed.href;
    } catch (err) {
      return "";
    }
    return "";
  }

  // The second child was first stored under a placeholder name. Her real
  // name is Anna. A row saved before the rename still carries the old id,
  // so rename the id, the label, and any key date tagged to her. Done in
  // memory on every load; the next save writes it back.
  function renameLegacySecondChild(state) {
    const OLD = "yuna";
    const NEW = "anna";
    const legacy = state.kids.filter((kid) => String(kid.id).toLowerCase() === OLD);
    if (legacy.length) {
      const existing = state.kids.find((kid) => kid.id === NEW);
      if (existing) {
        state.kids = state.kids.filter((kid) => String(kid.id).toLowerCase() !== OLD);
      } else {
        const kid = legacy[0];
        kid.id = NEW;
        state.kids = state.kids.filter((row) => row === kid || String(row.id).toLowerCase() !== OLD);
      }
    }
    for (const kid of state.kids) {
      if (kid.id === NEW && String(kid.name || "").toLowerCase() === OLD) kid.name = "Anna";
    }
    for (const item of Array.isArray(state.keyDates) ? state.keyDates : []) {
      if (!item || typeof item !== "object") continue;
      if (String(item.child || "").toLowerCase() === OLD) item.child = NEW;
      if (String(item.person || "").toLowerCase() === OLD) item.person = "Anna";
    }
  }

  // One Anna prep list. Kids (kids[anna].prep) is canonical; the Docs
  // "Anna & home" checklist used to be a second list on baby2.prep.
  // Merge any baby2 items not already on Anna's list (by id, then by
  // normalised text) into hers, then point baby2.prep at the same
  // array so both tabs render and edit one list and the next save
  // persists the merge. Nothing is dropped.
  function mergeAnnaPrep(state, anna) {
    if (!state.baby2 || typeof state.baby2 !== "object") state.baby2 = { prep: [] };
    if (!Array.isArray(anna.prep)) anna.prep = [];
    const legacy = Array.isArray(state.baby2.prep) ? state.baby2.prep : [];
    const ids = new Set(anna.prep.map((item) => item && item.id).filter(Boolean));
    const texts = new Set(
      anna.prep.map((item) => String((item && item.text) || "").trim().toLowerCase()).filter(Boolean)
    );
    for (const item of legacy) {
      if (!item || typeof item !== "object" || !item.text) continue;
      const text = String(item.text).trim().toLowerCase();
      if ((item.id && ids.has(item.id)) || texts.has(text)) continue;
      anna.prep.push(item);
      if (item.id) ids.add(item.id);
      texts.add(text);
    }
    state.baby2.prep = anna.prep;
    return anna.prep;
  }

  // Member pills for Home. family.members may predate Anna; add her
  // from state.kids (unborn, with her due date) when she is missing,
  // without mutating the stored list.
  function familyMembers(state) {
    const members = ((state && state.family && state.family.members) || []).filter(
      (member) => member && member.id
    );
    const anna = ((state && state.kids) || []).find((kid) => kid && kid.id === "anna");
    if (anna && !members.some((member) => member.id === "anna")) {
      members.push({
        id: "anna",
        name: anna.name || "Anna",
        short: "An",
        dueDate: anna.dueDate || null,
        bornDate: anna.bornDate || null,
      });
    }
    return members;
  }

  // Copies the legacy anya object into state.kids without dropping fields
  // that are already stored on a child. Anna is added if missing, and
  // her prep list absorbs the old Docs baby2.prep list (mergeAnnaPrep).
  function normalizeKids(state) {
    if (!state || typeof state !== "object") return state;
    if (!Array.isArray(state.kids)) state.kids = [];
    state.kids = state.kids.filter((kid) => kid && typeof kid === "object" && kid.id);
    const legacy = state.anya && typeof state.anya === "object" ? state.anya : {};
    state.anya = legacy;

    let anya = state.kids.find((kid) => kid.id === "anya");
    if (!anya) {
      anya = {
        id: "anya",
        name: "Anya",
        bornDate: legacy.born || legacy.bornDate || null,
        dueDate: legacy.dueDate || null,
        sleep: legacy.sleep && typeof legacy.sleep === "object" ? legacy.sleep : null,
        milestones: Array.isArray(legacy.milestones) ? legacy.milestones : [],
        vaccines: Array.isArray(legacy.vaccines) ? legacy.vaccines : [],
        notes: typeof legacy.notes === "string" ? legacy.notes : "",
        prep: Array.isArray(legacy.prep) ? legacy.prep : [],
      };
      state.kids.unshift(anya);
    } else {
      if (!anya.name) anya.name = "Anya";
      if (!Object.prototype.hasOwnProperty.call(anya, "bornDate") && (legacy.born || legacy.bornDate)) anya.bornDate = legacy.born || legacy.bornDate;
      if (!anya.dueDate && legacy.dueDate) anya.dueDate = legacy.dueDate;
      if (!anya.sleep && legacy.sleep && typeof legacy.sleep === "object") anya.sleep = legacy.sleep;
      if (!Array.isArray(anya.milestones)) anya.milestones = Array.isArray(legacy.milestones) ? legacy.milestones : [];
      if (!Array.isArray(anya.vaccines)) anya.vaccines = Array.isArray(legacy.vaccines) ? legacy.vaccines : [];
      if (typeof anya.notes !== "string") anya.notes = typeof legacy.notes === "string" ? legacy.notes : "";
      if (!Array.isArray(anya.prep)) anya.prep = [];
    }

    if (anya.bornDate) legacy.born = anya.bornDate;
    else if (!Object.prototype.hasOwnProperty.call(anya, "bornDate") && legacy.born) anya.bornDate = legacy.born;
    if (anya.sleep) legacy.sleep = anya.sleep;
    else if (legacy.sleep && typeof legacy.sleep === "object") anya.sleep = legacy.sleep;
    legacy.milestones = anya.milestones;
    legacy.vaccines = anya.vaccines;
    legacy.notes = typeof anya.notes === "string" ? anya.notes : "";
    anya.notes = legacy.notes;

    renameLegacySecondChild(state);
    let anna = state.kids.find((kid) => kid.id === "anna");
    if (!anna) {
      anna = { id: "anna", name: "Anna", dueDate: "2027-05-10", bornDate: null, prep: [] };
      state.kids.push(anna);
    } else {
      if (!anna.name) anna.name = "Anna";
      if (!anna.dueDate) anna.dueDate = "2027-05-10";
      if (!Object.prototype.hasOwnProperty.call(anna, "bornDate")) anna.bornDate = null;
      if (!Array.isArray(anna.prep)) anna.prep = [];
    }

    for (const kid of state.kids) {
      if (!Array.isArray(kid.milestones)) kid.milestones = [];
      if (!Array.isArray(kid.vaccines)) kid.vaccines = [];
      if (!Array.isArray(kid.prep)) kid.prep = [];
      if (typeof kid.notes !== "string") kid.notes = "";
    }
    mergeAnnaPrep(state, anna);
    return state;
  }

  function dueCountdown(due, day) {
    if (!due) return null;
    const days = diffDays(day, due);
    if (days == null) return null;
    if (days > 1) return `${days} days to go`;
    if (days === 1) return "1 day to go";
    if (days === 0) return "Due today";
    if (days === -1) return "1 day past the due date";
    return `${Math.abs(days)} days past the due date`;
  }

  const ANTENATAL_TITLE = /\b(antenatal|o&g|ob-?gyn|gynae|gynaecolog|obstetric|anomaly scan|ogtt|glucose tolerance)\b/i;

  // Antenatal appointments still to come. With `today` given, past
  // appointments drop off (they used to linger forever); without it
  // the old unfiltered behaviour is kept for other callers. Family
  // calendar events only cover the loaded 14-day window, so a
  // calendar appointment further out appears once the window reaches
  // it; tagged key dates have no such limit.
  function antenatalFor(state, kid, events, today) {
    if (!kid) return [];
    const from = isValidIso(today) ? today : "";
    const id = String(kid.id || "").toLowerCase();
    const name = String(kid.name || "").toLowerCase();
    const rows = [];
    for (const item of (state && state.keyDates) || []) {
      if (!item || !item.date) continue;
      const tag = String(item.child || "").toLowerCase();
      const person = String(item.person || "").toLowerCase();
      if (!tag && !person) continue;
      if (from && item.date < from) continue;
      if (tag === id || tag === name || person === id || person === name) {
        rows.push({
          title: item.title || "Appointment",
          date: item.date,
          where: item.notes || "",
          source: "keyDate",
        });
      }
    }
    const seen = new Set(rows.map((row) => `${row.date}|${String(row.title).toLowerCase()}`));
    for (const event of events || []) {
      const title = String((event && event.title) || "");
      const named = name && title.toLowerCase().includes(name);
      const antenatal = Boolean(kid.dueDate) && !kid.bornDate && ANTENATAL_TITLE.test(title);
      if (!named && !antenatal) continue;
      if (from && event.date && event.date < from) continue;
      const key = `${event.date || ""}|${title.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push({
        title,
        date: event.date || "",
        where: event.where || event.time || "",
        source: "calendar",
      });
    }
    rows.sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.title.localeCompare(b.title));
    return rows;
  }


  // ---- Money: month-end reconciliation checklist -------------------------
  // Reads the same expenses_automation rows as the Money cards. It never
  // writes to them. Ticks live on the hub row (state.moneyChecklist), so
  // there is no typed-in balance and no change to the expenses schema.
  function previousMonthKey(iso) {
    const [y, m] = String(iso).split("-").map(Number);
    return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
  }

  function receivableId(row) {
    return String(row.id || `${row.date || ""}|${round2(row.amount)}|${row.category || ""}`);
  }

  // Money owed by Zhen Ling, auto-netted. Only positive wife_personal
  // charges on cards Loh pays (cardId in the expense app's card list)
  // are receivables; a wife_personal charge on her own card is a
  // budget tag, not money owed. Negative wife_personal rows are her
  // repayment offsets: they net FIFO against the oldest open
  // receivables, auto-settling fully covered rows and leaving a
  // partial remainder on the row they partly cover. Offset rows are
  // never listed. Hand ticks (settledIds) still win and do not
  // consume offsets. `cards` is expensesState.cards; undefined keeps
  // the legacy behaviour for callers that cannot supply it, null
  // means the card list could not be read and owed is unknown.
  // Month-end reclaim evidence v2. The expense sync deliberately
  // skips self-transfers and card bill payments, so most months the
  // log holds no proof either step happened. Labelled reclaim rows
  // (note/category containing both "joint" and "reclaim", or
  // "household settlement") in the month-end window (last week of
  // the month to 45 days after it ends) are summed: one row or
  // several instalments totalling the computed reclaim within S$1
  // auto-ticks. A labelled total short of the reclaim is partial
  // evidence — shown with the remaining amount, never ticked. An
  // over-matching total is ambiguous and also never ticks. Rows
  // counted in the reclaim total itself (combined/trip) and
  // wife_personal rows never count; the same row appearing in both
  // logs counts once. When in doubt, do not tick.
  function reclaimEvidence(rows, month, reclaim) {
    if (!(reclaim > 0)) return null;
    const monthEnd = addDays(`${month}-01`, 32).slice(0, 8) + "01";
    const windowStart = addDays(monthEnd, -8);
    const windowEnd = addDays(monthEnd, 45);
    const seen = new Set();
    const hits = rows.filter((row) => {
      if (!row || !isValidIso(row.date)) return false;
      if (row.type === "combined" || row.type === "trip" || row.type === "wife_personal") return false;
      if (row.date < windowStart || row.date > windowEnd) return false;
      const hay = `${row.note || ""} ${row.category || ""}`.toLowerCase();
      if (!((hay.includes("joint") && hay.includes("reclaim")) || hay.includes("household settlement"))) return false;
      const key = String(row.id || `${row.date}|${round2(Math.abs(row.amount))}|${hay}`);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).sort((a, b) => String(a.date).localeCompare(String(b.date)));
    if (!hits.length) return null;
    const total = round2(hits.reduce((sum, row) => sum + Math.abs(row.amount), 0));
    return {
      rows: hits,
      total,
      remaining: round2(Math.max(reclaim - total, 0)),
      complete: Math.abs(total - reclaim) <= 1,
    };
  }

  function moneyChecklistView(autoState, hub, today, which, cards, expensesState) {
    const current = which === "current";
    const month = current ? monthKey(today) : previousMonthKey(today);
    const store = hub && hub.moneyChecklist && typeof hub.moneyChecklist === "object" ? hub.moneyChecklist : {};
    const ticks = (store.months && store.months[month]) || {};
    const settled = new Set(Array.isArray(store.settledIds) ? store.settledIds.map(String) : []);
    const base = { month, title: monthTitle(month), which: current ? "current" : "last" };
    if (!autoState || !Array.isArray(autoState.excludedExpenses)) {
      return { ...base, found: false, steps: [], owed: null, receivables: [] };
    }
    const rows = excludedRows(autoState);
    const inMonth = (type) => rows.filter((row) => row.type === type && monthKey(row.date) === month);
    const combinedRows = inMonth("combined");
    const tripRows = inMonth("trip");
    const combined = round2(combinedRows.reduce((sum, row) => sum + row.amount, 0));
    const trip = round2(tripRows.reduce((sum, row) => sum + row.amount, 0));
    const reclaim = round2(combined + trip);
    const wifeRows = rows
      .filter((row) => row.type === "wife_personal")
      .sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")) || String(a.id || "").localeCompare(String(b.id || "")));
    const cardIds =
      cards === undefined
        ? null
        : new Set((Array.isArray(cards) ? cards : []).map((card) => String(card && typeof card === "object" ? card.id : card)));
    const receivables =
      cards === null
        ? []
        : wifeRows
            .filter((row) => row.amount > 0 && (cardIds === null || cardIds.has(String(row.cardId || ""))))
            .map((row) => {
              const id = receivableId(row);
              const ticked = settled.has(id);
              return {
                id,
                date: row.date || "",
                category: row.category || "Personal",
                amount: round2(row.amount),
                remaining: ticked ? 0 : round2(row.amount),
                settled: ticked,
                autoSettled: false,
              };
            });
    let offsetPool = round2(
      wifeRows.filter((row) => row.amount < 0).reduce((sum, row) => sum - row.amount, 0)
    );
    for (const row of receivables) {
      if (row.settled || offsetPool <= 0) continue;
      const applied = Math.min(row.remaining, offsetPool);
      row.remaining = round2(row.remaining - applied);
      offsetPool = round2(offsetPool - applied);
      if (row.remaining <= 0) {
        row.remaining = 0;
        row.settled = true;
        row.autoSettled = true;
      }
    }
    const open = receivables.filter((row) => row.remaining > 0);
    const owed =
      cards === null
        ? null
        : { total: round2(open.reduce((sum, row) => sum + row.remaining, 0)), count: open.length };
    // Derived reclaim tick: evidence rows may sit in either log
    // (a transfer with no exclusion rule lands in personal rows).
    // Derived ticks are never stored; a hand tick still wins.
    const evidence = ticks.reclaim
      ? null
      : reclaimEvidence(rows.concat(expenseRows(expensesState)), month, reclaim);
    const steps = [
      {
        id: "pay",
        label: "Pay the card bills from your own account",
        // No auto-tick: bill payments to tracked cards are skipped
        // by the expense sync, so the log holds no evidence to
        // derive this from. Manual tick, deliberately.
        detail: `${combinedRows.length + tripRows.length} combined and trip charges in ${base.title} · tick by hand, bill payments aren't in the log`,
        amount: null,
        done: Boolean(ticks.pay),
        autoDone: false,
      },
      {
        id: "reclaim",
        label: "Reclaim combined and trip from the joint account, in one transfer",
        detail:
          `Combined ${formatMoney(combined)} + trip ${formatMoney(trip)}` +
          (evidence && evidence.complete
            ? ` · reclaimed, from the log · ${evidence.rows.map((row) => formatDayMonth(row.date)).join(", ")}`
            : evidence
              ? ` · ${formatMoney(evidence.total)} reclaimed, from the log · ${formatMoney(evidence.remaining)} left`
              : ""),
        amount: reclaim,
        done: Boolean(ticks.reclaim) || Boolean(evidence && evidence.complete),
        autoDone: Boolean(evidence && evidence.complete),
        reclaimed: evidence ? evidence.total : 0,
        remaining: evidence ? evidence.remaining : reclaim,
      },
    ];
    return { ...base, found: true, steps, combined, trip, reclaim, owed, receivables };
  }

  // ---- Kids: renewals and trip checklist ----------------------------------
  const TRIP_PREP_DEFAULTS = [
    "Flights and seats confirmed",
    "Passports valid for at least 6 months after the return date",
    "Travel insurance covers everyone",
    "Car seat sorted for the airport and hotel transfers",
    "Packing list done",
    "Check the airline's rules for Zhen Ling's stage of pregnancy",
    "Check what the hotel supplies (high chair, sterilizer, step stool)",
  ];

  function defaultTripItems() {
    return TRIP_PREP_DEFAULTS.map((text, index) => ({ id: `d${index + 1}`, text, done: false }));
  }

  function tripPrepView(state, today, withinDays) {
    const limit = withinDays || 240;
    const store = state && state.tripPrep && typeof state.tripPrep === "object" ? state.tripPrep : {};
    return ((state && state.trips) || [])
      .filter((trip) => trip && trip.id && trip.start && trip.end && trip.start > today && diffDays(today, trip.start) <= limit)
      .sort((a, b) => String(a.start).localeCompare(String(b.start)))
      .map((trip) => {
        const prep = store[trip.id] && typeof store[trip.id] === "object" ? store[trip.id] : {};
        const stored = Array.isArray(prep.items)
          ? prep.items.filter((item) => item && item.id && item.text).map((item) => ({ id: String(item.id), text: String(item.text), done: Boolean(item.done) }))
          : defaultTripItems();
        const stays = Array.isArray(trip.stays) ? trip.stays.filter((stay) => stay && typeof stay === "object") : [];
        const names = stays.map((stay) => stay.name).filter(Boolean);
        const coverage = tripCoverage(trip);
        // Derived rows reflect the trip details themselves and are
        // never stored as manual ticks: flights on the trip tick the
        // flights item, and the hotel row is done only when stays
        // cover every night. Editing the trip updates them; unticking
        // by hand cannot contradict the bookings.
        const items = stored.map((item) => {
          const isFlights = item.id === "d1" || /^flights and seats confirmed$/i.test(item.text.trim());
          if (isFlights && coverage.hasFlights) return { ...item, done: true, derived: true };
          return item;
        });
        if (coverage.hasFlights && !items.some((item) => item.derived)) {
          items.unshift({ id: "derived-flights", text: "Flights and seats confirmed", done: true, derived: true });
        }
        items.push({
          id: "derived-hotel",
          text: coverage.fullyCovered
            ? "Hotel booked for every night"
            : coverage.hotelStatus === "gap"
              ? `Hotel gap ${coverage.gapLabel}`
              : "Hotel to be confirmed",
          done: coverage.fullyCovered,
          derived: true,
        });
        const hotel =
          stays.length && coverage.stayCount === 0
            ? names.join(" · ") || "Booked"
            : coverage.hotelStatus === "tbc"
              ? "Hotel to be confirmed"
              : coverage.hotelStatus === "gap"
                ? `${names.join(" · ") || "Booked"} · gap ${coverage.gapLabel}`
                : names.join(" · ") || "Booked";
        return {
          id: trip.id,
          title: trip.title || "Trip",
          place: tripPlace(trip),
          start: trip.start,
          end: trip.end,
          daysToGo: diffDays(today, trip.start),
          nights: diffDays(trip.start, trip.end),
          hotelBooked: stays.length > 0,
          hotelStatus: coverage.hotelStatus,
          gapLabel: coverage.gapLabel,
          coverage,
          hotel,
          stays: stays
            .map((stay) => ({
              id: plainText(stay.id),
              name: plainText(stay.name),
              checkIn: isoOrEmpty(stay.checkIn),
              checkOut: isoOrEmpty(stay.checkOut),
            }))
            .filter((stay) => stay.id && stay.name),
          flights: validTripFlights(trip).map((flight) => ({
            id: plainText(flight.id),
            label: plainText(flight.label),
            from: plainText(flight.from),
            to: plainText(flight.to),
            departDate: flight.departDate,
          })).filter((flight) => flight.id),
          items,
          doneCount: items.filter((item) => item.done).length,
          packing: typeof prep.packing === "string" ? prep.packing : "",
          carSeat: typeof prep.carSeat === "string" ? prep.carSeat : "",
          notes: trip.notes || "",
        };
      });
  }

  // Current and upcoming trips for the Trips tab list, soonest
  // first. Past trips drop off here (tripsPageView keeps them in
  // their own section); invalid dates are left out rather than
  // guessed at.
  function tripRowView(trip, today) {
    const coverage = tripCoverage(trip);
    return {
      id: trip.id,
      title: trip.title || "Trip",
      place: tripPlace(trip),
      start: trip.start,
      end: trip.end,
      range: `${formatDayMonth(trip.start)} – ${formatDayMonthYear(trip.end)}`,
      nights: coverage.nights,
      hotelStatus: coverage.hotelStatus,
      gapLabel: coverage.gapLabel,
      stayCount: coverage.stayCount,
      flightCount: coverage.flightCount,
      itineraryCount: tripItinerary(trip, today).length,
      itinerary: itineraryByDay(trip, today),
      subtitle:
        coverage.hotelStatus === "tbc"
          ? "Hotel to be confirmed"
          : coverage.hotelStatus === "gap"
            ? `Hotel gap ${coverage.gapLabel}`
            : `${coverage.coveredNights} of ${coverage.nights} nights covered`,
    };
  }

  function tripsView(state, today) {
    return ((state && state.trips) || [])
      .filter((trip) => trip && trip.id && isValidIso(trip.start) && isValidIso(trip.end) && trip.end >= today)
      .sort((a, b) => a.start.localeCompare(b.start))
      .map((trip) => tripRowView(trip, today));
  }

  // Trips tab: current/upcoming soonest first, past trips most
  // recent first. Same row shape both ways, itinerary included;
  // booking refs are never part of a row.
  function tripsPageView(state, today) {
    const past = ((state && state.trips) || [])
      .filter((trip) => trip && trip.id && isValidIso(trip.start) && isValidIso(trip.end) && trip.end < today)
      .sort((a, b) => b.start.localeCompare(a.start))
      .map((trip) => tripRowView(trip, today));
    return { upcoming: tripsView(state, today), past };
  }

  const RENEWAL_KINDS = new Set(["renewal", "document", "bill", "subscription", "task", "professional", "car"]);

  function kidRenewals(state, kid, today, withinDays) {
    if (!kid) return [];
    const limit = withinDays || 400;
    const id = String(kid.id || "").toLowerCase();
    const name = String(kid.name || "").toLowerCase();
    const rows = [];
    for (const policy of insurancePolicies(state && state.insurance)) {
      if (policy.status === "cancelled" || !policy.nextDue || policy.nextDue < today || diffDays(today, policy.nextDue) > limit) continue;
      if (String(policy.person).toLowerCase() !== name) continue;
      rows.push({
        title: policy.name,
        date: policy.nextDue,
        subtitle: [policy.category, policy.frequency === "both" ? "" : policy.frequency].filter(Boolean).join(" · "),
        source: "insurance",
      });
    }
    for (const item of effectiveKeyDates(state, today)) {
      if (item.date < today || diffDays(today, item.date) > limit) continue;
      if (!RENEWAL_KINDS.has(item.kind)) continue;
      const tag = String(item.child || "").toLowerCase();
      const person = String(item.person || "").toLowerCase();
      const titled = name && new RegExp(`\\b${name.replace(/[^a-z]/g, "")}\\b`, "i").test(String(item.title || ""));
      if (!(tag === id || person === id || person === name || titled)) continue;
      rows.push({ title: item.title || "Reminder", date: item.date, subtitle: item.notes || "", source: "keyDate" });
    }
    const seen = new Set();
    return rows
      .filter((row) => {
        const key = `${row.date}|${String(row.title).toLowerCase()}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
  }

  // Cache-bust versions look like 20261207e: a date plus an optional
  // letter suffix for same-day deploys. Compare date first, then
  // suffix (no suffix sorts before "a"). Unparseable versions compare
  // equal, so a weird deploy never triggers a reload loop.
  function compareVersions(a, b) {
    const parse = (value) => {
      const match = /^(\d{8})([a-z]*)$/.exec(String(value || "").trim());
      return match ? { date: Number(match[1]), suffix: match[2] } : null;
    };
    const left = parse(a);
    const right = parse(b);
    if (!left || !right) return 0;
    if (left.date !== right.date) return left.date < right.date ? -1 : 1;
    if (left.suffix === right.suffix) return 0;
    return left.suffix < right.suffix ? -1 : 1;
  }

  // The deployed script.js cache-bust version inside index.html, for
  // the code-freshness check. Null when it cannot be found.
  function parseScriptVersion(html) {
    const match = /script\.js\?v=([0-9a-z]+)/i.exec(String(html || ""));
    return match ? match[1] : null;
  }

  function shoppingList(state) {
    const lists = state.lists || [];
    return lists.find((list) => list.id === "shopping") || lists.find((list) => list.shared) || lists[0] || null;
  }


  // ---- Calendar edit requests (9 Dec 2026) -------------------------
  // The hub calendar is a read-only mirror; tapping an event queues a
  // change in state.editRequests instead of editing Google Calendar
  // from the app (no Google OAuth in a public static page). The daily
  // sync job applies requests via the connector to the owning
  // calendar (WL primary, Family, or Zhen Ling's — she granted edit
  // access 9 Dec 2026; her primary is writer, sub-calendars reader,
  // so a reader-owned event fails with that reason), then re-syncs
  // so the hub reflects the result. Never the Inspire calendar.
  const EDIT_REQUEST_OWNERS = ["WL", "ZL", "Family"];
  function editRequestOwner(event) {
    if (!event) return "";
    if (event.source === "family") return "Family";
    if (event.source === "schedule") return event.owner === "ZL" ? "ZL" : "WL";
    return "";
  }
  function cleanRequestText(value, max) {
    return String(value || "").trim().slice(0, max || 200);
  }
  function validRequestDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))) return false;
    const dt = parseISO(value);
    return !Number.isNaN(dt.getTime()) && sgToday(dt) !== "" && dt.toISOString().slice(0, 10) === value;
  }
  function validRequestTime(value) {
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value || ""));
  }
  // input: {type, owner, eventTitle, eventDate, eventStart?,
  // eventEnd?, newTitle?, newDate?, newTime?, newEndTime?, note?}.
  // Returns {request} or
  // {error}. Only fields that actually change are stored.
  function buildEditRequest(input, id, createdAt) {
    const src = input || {};
    const type = ["edit", "cancel", "add"].includes(src.type) ? src.type : "";
    if (!type) return { error: "Choose what to change." };
    const owner = EDIT_REQUEST_OWNERS.includes(src.owner) ? src.owner : type === "add" ? "WL" : "";
    if (!owner) return { error: "This event can't be changed from the hub." };
    const eventTitle = cleanRequestText(src.eventTitle, 160);
    const eventDate = cleanRequestText(src.eventDate, 10);
    if (!eventTitle) return { error: type === "add" ? "Give the event a title." : "This event has no title to match on." };
    if (!validRequestDate(eventDate)) return { error: "Pick a valid date." };
    const request = {
      id: cleanRequestText(id, 80) || `req-${createdAt || ""}`,
      createdAt: cleanRequestText(createdAt, 40),
      type,
      eventTitle,
      eventDate,
      owner,
      status: "pending",
    };
    if (validRequestTime(src.eventStart)) request.eventStart = src.eventStart;
    if (validRequestTime(src.eventEnd)) request.eventEnd = src.eventEnd;
    const note = cleanRequestText(src.note, 400);
    if (note) request.note = note;
    if (type === "add") {
      if (src.newTime) {
        if (!validRequestTime(src.newTime)) return { error: "Pick a valid time." };
        request.newTime = src.newTime;
      }
      if (src.newEndTime) {
        if (!validRequestTime(src.newEndTime)) return { error: "Pick a valid end time." };
        if (!request.newTime) return { error: "Pick a start time as well as an end time." };
        if (src.newEndTime <= request.newTime) return { error: "End time must be after the start time." };
        request.newEndTime = src.newEndTime;
      }
      return { request };
    }
    if (type === "cancel") return { request };
    const newTitle = cleanRequestText(src.newTitle, 160);
    if (newTitle && newTitle !== eventTitle) request.newTitle = newTitle;
    if (src.newDate && src.newDate !== eventDate) {
      if (!validRequestDate(src.newDate)) return { error: "Pick a valid new date." };
      request.newDate = src.newDate;
    }
    if (src.newTime && src.newTime !== (src.eventStart || "")) {
      if (!validRequestTime(src.newTime)) return { error: "Pick a valid new time." };
      request.newTime = src.newTime;
    }
    if (src.newEndTime && src.newEndTime !== (src.eventEnd || "")) {
      if (!validRequestTime(src.newEndTime)) return { error: "Pick a valid new end time." };
      request.newEndTime = src.newEndTime;
    }
    // End must be after start. When only the start moved, the end
    // shifts by the same delta at apply time (duration preserved),
    // so that case needs no check here; when an end was set, it is
    // checked against the effective start.
    if (request.newEndTime) {
      const effectiveStart = request.newTime || src.eventStart || "";
      if (effectiveStart && request.newEndTime <= effectiveStart) {
        return { error: "End time must be after the start time." };
      }
    }
    if (!request.newTitle && !request.newDate && !request.newTime && !request.newEndTime && !request.note) {
      return { error: "Change the title, date or time — or add a note saying what to do." };
    }
    return { request };
  }
  function editRequestsOf(state) {
    return state && Array.isArray(state.editRequests) ? state.editRequests.filter((r) => r && r.id) : [];
  }
  function pendingEditRequests(state) {
    return editRequestsOf(state).filter((r) => r.status === "pending");
  }
  function editRequestLabel(request) {
    const r = request || {};
    const who = r.owner === "ZL" ? "Zhen Ling" : r.owner === "Family" ? "Family" : "Wei Liang";
    const when = validRequestDate(r.eventDate) ? formatWeekdayDayMonth(r.eventDate) : r.eventDate || "";
    if (r.type === "add") return `Add “${r.eventTitle}” · ${when}${r.newTime ? ` ${r.newTime}${r.newEndTime ? `–${r.newEndTime}` : ""}` : ""} · ${who}`;
    if (r.type === "cancel") return `Cancel “${r.eventTitle}” · ${when} · ${who}`;
    const bits = [];
    if (r.newTitle) bits.push(`rename to “${r.newTitle}”`);
    if (r.newDate) bits.push(`move to ${formatWeekdayDayMonth(r.newDate)}`);
    if (r.newTime) bits.push(`at ${r.newTime}`);
    if (r.newEndTime) bits.push(`ends ${r.newEndTime}`);
    if (!bits.length && r.note) bits.push("see note");
    return `Change “${r.eventTitle}” · ${when} · ${bits.join(", ")} · ${who}`;
  }
  function editRequestsView(state) {
    const all = editRequestsOf(state);
    const byNewest = (a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
    const pending = all.filter((r) => r.status === "pending").sort(byNewest);
    const recent = all
      .filter((r) => r.status === "applied" || r.status === "failed")
      .sort(byNewest)
      .slice(0, 5);
    return { pending, recent, pendingCount: pending.length };
  }
  function addEditRequest(draft, request) {
    if (!draft || !request) return draft;
    if (!Array.isArray(draft.editRequests)) draft.editRequests = [];
    draft.editRequests.push(request);
    // Keep the queue bounded: pending always stays, resolved
    // history trims to the newest 30.
    const resolved = draft.editRequests.filter((r) => r.status === "applied" || r.status === "failed");
    if (resolved.length > 30) {
      const drop = new Set(resolved.slice(0, resolved.length - 30).map((r) => r.id));
      draft.editRequests = draft.editRequests.filter((r) => !drop.has(r.id));
    }
    return draft;
  }
  // Withdraw is pending-only: once Willow has applied a
  // request, removing it here would rewrite history.
  function withdrawEditRequest(draft, id) {
    if (!draft || !Array.isArray(draft.editRequests)) return false;
    const before = draft.editRequests.length;
    draft.editRequests = draft.editRequests.filter((r) => !(r.id === id && r.status === "pending"));
    return draft.editRequests.length !== before;
  }

  return {
    TZ,
    sgToday,
    parseISO,
    addDays,
    diffDays,
    weekStart,
    weekdayMon0,
    monthKey,
    formatDayMonth,
    formatDayMonthYear,
    formatWeekdayDayMonth,
    formatLong,
    formatWeekSpan,
    monthTitle,
    ordinal,
    ageParts,
    nextBirthday,
    pregnancy,
    pregnancyTimeline,
    ANTENATAL_CHECKPOINTS,
    tripPlace,
    featuredTrip,
    tripHero,
    tripCardView,
    tripCoverage,
    tripItinerary,
    itineraryCardItems,
    itineraryByDay,
    validateTrip,
    tripsView,
    tripsPageView,
    mapsLink,
    occursOn,
    effectiveKeyDate,
    effectiveKeyDates,
    keyDateOccursOn,
    tripStayGaps,
    eventsOn,
    homeAgenda,
    shiftMonth,
    monthGridDates,
    monthMarkersOn,
    markerKindForEvent,
    monthDayDetail,
    monthView,
    MONTH_MARKER_ORDER,
    needsAttention,
    MILESTONE_CATALOGUE,
    milestoneView,
    hasOpenListItem,
    RESTOCK_ITEMS,
    visibleListItems,
    FAMILY_TASK_ASSIGNEES,
    normalizeFamilyTaskAssignee,
    parseFamilyTaskTitle,
    formatFamilyTaskTitle,
    familyTaskOverdueDays,
    sortFamilyTasks,
    familyTaskListView,
    familyTasksView,
    shouldRefresh,
    awayOnTrip,
    rosterOn,
    rosterFresh,
    rosterView,
    tagScheduleTitle,
    stripScheduleTitle,
    scheduleBlocksOn,
    scheduleFresh,
    scheduleView,
    scheduleTitlesSimilar,
    EDIT_REQUEST_OWNERS,
    editRequestOwner,
    buildEditRequest,
    editRequestsOf,
    pendingEditRequests,
    editRequestLabel,
    editRequestsView,
    addEditRequest,
    withdrawEditRequest,
    isOffDay,
    SG_PUBLIC_HOLIDAYS,
    publicHolidayOn,
    childcareClosedOn,
    syncAge,
    mergeAnnaPrep,
    familyMembers,
    compareVersions,
    parseScriptVersion,
    upcomingKeyDates,
    round2,
    formatMoney,
    formatBedtime,
    brandsIn,
    lastChargeFor,
    summarizeMoney,
    fixedCostView,
    insuranceView,
    insuranceReminders,
    insuranceAutoPayment,
    effectiveInsuranceDue,
    remindersAfter,
    upcomingReminders,
    nextAnnualDate,
    homeCondoView,
    carView,
    childcareView,
    netWorthView,
    plannedVsActual,
    docLinkGroups,
    groupDocs,
    DOC_GROUPS,
    safeUrl,
    shoppingList,
    normalizeKids,
    previousMonthKey,
    moneyChecklistView,
    defaultTripItems,
    tripPrepView,
    kidRenewals,
    dueCountdown,
    antenatalFor,
    WEEKDAYS,
    MONTHS,
    MONTHS_SHORT,
  };
});
