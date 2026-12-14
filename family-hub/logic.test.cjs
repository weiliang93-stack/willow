const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const logic = require("./logic.js");
const seed = require("./seed.js");

const TODAY = "2026-11-23";

test("Singapore calendar date, not UTC and not the machine zone", () => {
  assert.equal(logic.sgToday(new Date("2026-11-22T16:30:00Z")), "2026-11-23");
  assert.equal(logic.sgToday(new Date("2026-11-23T15:59:00Z")), "2026-11-23");
  assert.equal(logic.sgToday(new Date("2026-11-23T16:30:00Z")), "2026-11-24");
});

test("week starts Monday", () => {
  assert.equal(logic.weekStart("2026-11-23"), "2026-11-23");
  assert.equal(logic.weekStart("2026-11-29"), "2026-11-23");
  assert.equal(logic.formatWeekSpan("2026-11-23"), "23–29 Nov");
});

test("Anya age and 1st birthday countdown on 23 Nov 2026", () => {
  assert.equal(logic.ageParts("2025-11-27", TODAY).label, "11 months");
  assert.equal(logic.ageParts("2025-11-27", "2026-11-27").label, "1 year");
  const birthday = logic.nextBirthday("2025-11-27", TODAY);
  assert.equal(birthday.date, "2026-11-27");
  assert.equal(birthday.days, 4);
  assert.equal(birthday.turning, 1);
  assert.equal(birthday.label, "1st birthday");
  const after = logic.nextBirthday("2025-11-27", "2026-11-28");
  assert.equal(after.date, "2027-11-27");
  assert.equal(after.turning, 2);
});

test("baby #2 is week 16 with 24 weeks to go on 23 Nov 2026", () => {
  const pregnancy = logic.pregnancy("2027-05-10", TODAY);
  assert.equal(pregnancy.daysUntil, 168);
  assert.equal(pregnancy.week, 16);
  assert.equal(pregnancy.weeksToGo, 24);
  assert.equal(pregnancy.extraDays, 0);
  assert.equal(pregnancy.trimester, "Second");
});

test("home week follows the Mon/Wed clinic rotation and repeats childcare on weekdays", () => {
  const titlesOn = (iso) => logic.eventsOn(seed, iso).map((event) => event.title);
  // Nov 2026–Jan 2027 rotation is Mon/Wed: Mon 23 and Wed 25 Nov are
  // clinic days; Thu 26 Nov is not, and neither is Sun 29 Nov (Japan
  // departure) or Sun 13 Dec 2026, which is a COVER standby day.
  assert.ok(titlesOn("2026-11-23").includes("Clinic at Inspire Medical"));
  assert.ok(titlesOn("2026-11-25").includes("Clinic at Inspire Medical"));
  assert.equal(titlesOn("2026-11-26").includes("Clinic at Inspire Medical"), false);
  assert.ok(titlesOn("2026-11-26").includes("Childcare drop-off"));
  assert.ok(titlesOn("2026-11-29").includes("Fly to Japan"));
  assert.equal(titlesOn("2026-11-29").includes("Clinic at Inspire Medical"), false);
  assert.equal(titlesOn("2026-12-13").includes("Clinic at Inspire Medical"), false);

  const home = logic.homeAgenda(seed, TODAY);
  const childcare = home.filter((event) => event.sourceId === "childcare-dropoff");
  // Mon 23 to Fri 27 Nov: drop-off every weekday, not just today.
  assert.deepEqual(childcare.map((event) => event.date),
    ["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27"]);
  assert.equal(childcare[0].subtitle, "Morning");
  assert.ok(home.some((event) => event.date === "2026-11-23" && event.kind === "clinic"));
  assert.ok(home.some((event) => event.date === "2026-11-25" && event.kind === "clinic"));
  assert.equal(home.some((event) => event.date === "2026-11-26" && event.kind === "clinic"), false);
  assert.ok(home.some((event) => event.date === "2026-11-27" && event.kind === "birthday"));
  assert.ok(home.some((event) => event.id === "japan-2026:start"));
  assert.equal(home.some((event) => event.date === "2026-11-29" && event.kind === "clinic"), false);
});

test("clinic rotation periods bound the recurring items, COVER never shows", () => {
  const clinicOn = (iso) =>
    logic.eventsOn({ recurring: seed.recurring, trips: [] }, iso)
      .some((event) => event.title === "Clinic at Inspire Medical");
  // Mon/Wed to 31 Jan 2027 (a Sunday): last clinic days Wed 27 Jan,
  // and Mon 1 Feb is already the Tue/Fri rotation, so no clinic.
  assert.equal(clinicOn("2027-01-27"), true);
  assert.equal(clinicOn("2027-01-31"), false);
  assert.equal(clinicOn("2027-02-01"), false);
  assert.equal(clinicOn("2027-02-02"), true, "Tue/Fri rotation starts");
  assert.equal(clinicOn("2027-02-03"), false);
  assert.equal(clinicOn("2027-02-05"), true);
  // Thu/Sun May–Jul 2027.
  assert.equal(clinicOn("2027-05-02"), true, "Sunday clinic in Thu/Sun period");
  assert.equal(clinicOn("2027-05-06"), true);
  assert.equal(clinicOn("2027-05-03"), false);
  // Mon/Wed Aug–Oct 2027, then Tue/Fri Nov 2027–Jan 2028, then done.
  assert.equal(clinicOn("2027-08-02"), true);
  assert.equal(clinicOn("2027-11-02"), true);
  assert.equal(clinicOn("2028-01-28"), true, "last Friday of the seeded rotation");
  assert.equal(clinicOn("2028-02-01"), false, "no clinic after 31 Jan 2028");
  assert.equal(seed.recurring.some((item) => /cover/i.test(item.title)), false);
});

test("recurring start/end window is inclusive and invalid bounds fail closed", () => {
  const item = { id: "x", title: "Clinic at Inspire Medical", rruleNote: "Mondays and Wednesdays", start: "2026-11-23", end: "2026-11-25" };
  assert.equal(logic.occursOn(item, "2026-11-23"), true, "start day included");
  assert.equal(logic.occursOn(item, "2026-11-24"), false, "Tuesday never matches");
  assert.equal(logic.occursOn(item, "2026-11-25"), true, "end day included");
  assert.equal(logic.occursOn(item, "2026-11-30"), false, "after end");
  assert.equal(logic.occursOn({ ...item, start: "2026-11-24" }, "2026-11-23"), false, "before start");
  // Absent/empty bounds are unbounded; present-but-invalid fails closed.
  assert.equal(logic.occursOn({ id: "x", rruleNote: "Mondays" }, "2026-11-23"), true);
  assert.equal(logic.occursOn({ id: "x", rruleNote: "Mondays", start: "", end: null }, "2026-11-23"), true);
  assert.equal(logic.occursOn({ ...item, start: "soon" }, "2026-11-23"), false);
  assert.equal(logic.occursOn({ ...item, end: "2026/11/25" }, "2026-11-23"), false);
  assert.equal(logic.occursOn({ ...item, start: "2026-11-25", end: "2026-11-23" }, "2026-11-23"), false);
  // skipDates still wins inside the window.
  assert.equal(logic.occursOn({ ...item, skipDates: ["2026-11-23"] }, "2026-11-23"), false);
});

test("Japan hero counts six days on the mockup week", () => {
  const trip = logic.featuredTrip(seed, TODAY);
  assert.equal(trip.id, "japan-2026");
  const hero = logic.tripHero(trip, TODAY);
  assert.equal(hero.headline, "Leaving in 6 days");
  assert.equal(hero.badge, "6");
  assert.equal(hero.range, "Sun 29 Nov – Fri 11 Dec");
  assert.equal(logic.featuredTrip(seed, "2026-12-12"), null);
});

test("money uses the combined household budget and keeps trip spend separate", () => {
  const expenses = {
    monthlyBudget: 6319.189999999999,
    expenses: [
      { id: "food", date: "2026-11-02", amount: 100.1, category: "Food", note: "lunch" },
      { id: "grok", date: "2026-11-22", amount: "31.98", category: "Shopping", note: "Grok Bot Premium" },
      { id: "old", date: "2026-10-02", amount: 999, category: "Food", note: "last month" },
      { id: "slipped", date: "2026-11-20", amount: 15, category: "Travel", type: "trip", trip: "Japan Dec 2026", note: "pocket wifi" },
    ],
  };
  const automation = {
    combinedMonthlyBudget: 3502.7825,
    tripRules: [
      { from: "2026-11-28", to: "2026-12-12", label: "Japan Dec 2026", active: true },
      { from: "2027-02-26", to: "2027-03-04", label: "Korea Feb 2027", active: true },
    ],
    excludedExpenses: [
      { id: "j1", date: "2026-11-11", amount: 50.5, type: "trip", trip: "Japan Dec 2026", category: "Restaurant", note: "dinner" },
      { id: "j2", date: "2026-11-14", amount: 10, type: "trip", trip: "Japan Dec 2026", category: "Travel", note: "SINGLIFE booking 5D4K3Y" },
      { id: "k1", date: "2026-11-14", amount: 80, type: "trip", trip: "Korea Feb 2027", category: "Travel", note: "hotel" },
      { id: "empress", date: "2026-11-09", amount: 383, type: "combined", category: "Food", note: "EMPRESS porridge" },
      { id: "groceries", date: "2026-11-18", amount: 42.5, type: "combined", category: "Food", note: "fairprice" },
      { id: "last-month", date: "2026-10-18", amount: 500, type: "combined", category: "Food", note: "old" },
      { id: "mcst", date: "2026-11-01", amount: 70, type: "fixed", category: "Bills", note: "MCST quarterly" },
      { id: "wife", date: "2026-11-03", amount: 40, type: "wife_personal", category: "Shopping", note: "personal" },
    ],
  };

  const summary = logic.summarizeMoney(expenses, automation, TODAY, seed);
  assert.equal(summary.budget, 3502.78);
  assert.notEqual(summary.budget, 6319.19);
  assert.equal(summary.spent, 425.5);
  assert.equal(summary.remaining, 3077.28);
  assert.deepEqual(
    summary.categories.map((row) => [row.name, row.amount]),
    [["Food", 425.5]]
  );
  assert.deepEqual(summary.categories[0].lines, [
    { date: "2026-11-18", description: "fairprice", amount: 42.5 },
    { date: "2026-11-09", description: "EMPRESS porridge", amount: 383 },
  ]);
  assert.equal(summary.categories[0].lines.reduce((sum, line) => sum + line.amount, 0), summary.categories[0].amount);
  assert.equal(summary.trip.total, 75.5);
  assert.equal(summary.trip.title, "Japan trip spend");
  assert.equal(summary.trip.lines.some((line) => line.inPersonalBudget), true);
  assert.deepEqual(
    summary.otherTrips.map((row) => row.label),
    ["Korea Feb 2027"]
  );

  const byTitle = Object.fromEntries(summary.bills.map((bill) => [bill.id, bill]));
  assert.equal(byTitle["empress-renew"], undefined, "settled seed bill removed");
  assert.equal(byTitle["mcst-dec"].charge.amount, 70);
  assert.equal(byTitle["grok-renew"], undefined, "cancelled seed bill excluded");
  assert.equal(byTitle["anya-cancer-renew"].charge, null);
  assert.equal(byTitle["anya-shield-renew"].charge, null);
  assert.equal(byTitle["icloud-renew"], undefined, "personal iCloud+ key date removed from seed");
  assert.equal(byTitle["geneco-monthly"].charge, null);
  assert.equal(byTitle["simba-monthly"], undefined, "Simba is personal, not a household bill");
  assert.equal(seed.recurring.some((item) => /simba/i.test(`${item.id} ${item.title}`)), false, "simba absent from seed");
  assert.equal(logic.formatMoney(summary.budget), "S$3,502.78");
  assert.equal(logic.formatMoney(-2), "−S$2.00");
});

test("explicit trip tag wins over featured date window (other-trip refund)", () => {
  const hub = {
    trips: [
      { id: "japan", title: "Japan trip", start: "2026-11-29", end: "2026-12-11", stays: [] },
      { id: "korea", title: "Korea trip", start: "2027-02-26", end: "2027-03-04", stays: [] },
    ],
    keyDates: [],
    recurring: [],
  };
  const automation = {
    combinedMonthlyBudget: 1000,
    tripRules: [
      { from: "2026-11-28", to: "2026-12-12", label: "Japan Dec 2026", active: true },
      { from: "2027-02-26", to: "2027-03-04", label: "Korea Feb 2027", active: true },
    ],
    excludedExpenses: [
      { id: "j-tagged", date: "2026-12-02", amount: 100, type: "trip", trip: "Japan Dec 2026", category: "Travel" },
      { id: "j-untagged", date: "2026-12-02", amount: 50, type: "trip", category: "Food" },
      { id: "k-charge", date: "2026-11-14", amount: 80, type: "trip", trip: "Korea Feb 2027", category: "Travel" },
      { id: "k-refund", date: "2026-12-03", amount: -80, type: "trip", trip: "Korea Feb 2027", category: "Travel" },
      { id: "k-kept", date: "2026-11-21", amount: 20, type: "trip", trip: "Korea Feb 2027", category: "Travel" },
    ],
  };
  const summary = logic.summarizeMoney({ expenses: [] }, automation, "2026-12-08", hub);
  assert.equal(summary.trip.total, 150, "featured = matching tag + untagged in window, no Korea refund");
  assert.deepEqual(
    summary.otherTrips.map((row) => [row.label, row.total]),
    [["Korea Feb 2027", 20]],
    "Korea bucket nets its refund even though dated inside Japan window"
  );
});

test("empty trip data stays empty instead of inventing a figure", () => {
  const summary = logic.summarizeMoney({ monthlyBudget: 1000, expenses: [{ id: "p", date: "2026-11-02", amount: 80, category: "Food" }] }, { excludedExpenses: [], tripRules: [] }, TODAY, seed);
  assert.equal(summary.budget, null);
  assert.equal(summary.spent, 0);
  assert.deepEqual(summary.categories, []);
  assert.equal(summary.trip.emptyMessage, "No trip-type entries found in expenses_automation.");
  assert.equal(summary.trip.total, 0);
  assert.equal(summary.bills.every((bill) => bill.charge === null), true);
});

test("family calendar events join this week without replacing hub items", () => {
  const extras = [
    { id: "swim", title: "Swimming", date: "2026-11-25", allDay: false, start: "16:00", end: "17:00" },
    { id: "later", title: "Too far", date: "2026-12-20", allDay: true },
  ];
  const home = logic.homeAgenda(seed, TODAY, extras);
  const swim = home.find((event) => event.title === "Swimming");
  assert.ok(swim);
  assert.equal(swim.date, "2026-11-25");
  assert.equal(swim.kind, "family");
  assert.equal(swim.subtitle, "16:00–17:00");
  assert.equal(home.some((event) => event.title === "Too far"), false);
  assert.equal(home.filter((event) => event.sourceId === "childcare-dropoff").length, 5);
});

test("doc links only allow http(s)", () => {
  assert.equal(logic.safeUrl("https://drive.google.com/drive/folders/abc"), "https://drive.google.com/drive/folders/abc");
  assert.equal(logic.safeUrl("javascript:alert(1)"), "");
  assert.equal(logic.safeUrl(""), "");
});

test("fixed costs and insurance use the hub snapshot, with fake figures only", () => {
  assert.equal(logic.fixedCostView(null), null);
  assert.equal(logic.insuranceView(null, TODAY, false), null);
  const fixed = logic.fixedCostView({
    source: "TeoLoh Financial Planning",
    asOf: "2026-01-15",
    items: [
      { name: "Example rent", amount: 1 },
      { name: "Example levy", amount: 2, note: "fake" },
    ],
    total: 3,
    monthlyContribution: 4,
    householdFixedCosts: 5,
    variableAllocations: { "Example groceries": 6 },
  });
  assert.equal(fixed.total, 3);
  assert.equal(fixed.items[1].note, "fake");
  assert.deepEqual(fixed.allocations, [{ name: "Example groceries", amount: 6 }]);

  const hub = {
    ...seed,
    insurance: {
      asOf: "2026-01-01",
      policies: [
        { person: "Wei Liang", category: "Life", name: "Example life", cover: "Sample sum", premium: 2, frequency: "monthly", payment: "Card", nextDue: "2026-11-30", status: "active" },
        { person: "Anya", category: "Health", name: "Example cover", cover: "Sample ward", premium: 1, frequency: "yearly", payment: "Cash", nextDue: "2026-12-20", status: "active" },
        { person: "Zhen Ling", category: "Extras", name: "Old example", cover: "Sample", premium: 3, frequency: "yearly", payment: "Cash", nextDue: "2026-12-01", status: "cancelled" },
        { person: "Zhen Ling", category: "Health", name: "Far example", cover: "Sample", premium: 4, frequency: "yearly", payment: "Cash", nextDue: "2027-06-01", status: "active" },
      ],
    },
  };
  const view = logic.insuranceView(hub.insurance, TODAY, false);
  assert.deepEqual(view.renewals.map((item) => item.title), ["Wei Liang · Example life", "Anya · Example cover"]);
  assert.equal(view.groups.some((group) => group.policies.some((policy) => policy.status === "cancelled")), false);
  assert.equal(view.cancelledCount, 1);
  const shown = logic.insuranceView(hub.insurance, TODAY, true);
  assert.equal(shown.groups.some((group) => group.person === "Zhen Ling"), true);
  const onDue = logic.eventsOn(hub, "2026-11-30").find((event) => event.source === "insurance");
  assert.equal(onDue.title, "Wei Liang · Example life");
  const upcoming = logic.upcomingKeyDates(hub, TODAY, 6);
  assert.equal(upcoming.some((item) => item.source === "insurance"), false, "insurance excluded from Key dates");
  assert.equal(JSON.stringify(view).includes("policyNumber"), false);

  const both = logic.insuranceView({
    asOf: "2026-01-15",
    policies: [
      { person: "Zhen Ling", category: "Health", name: "Example giro", cover: "Ward", premium: { monthly: 9, yearly: 108 }, frequency: "both", payment: "GIRO", nextDue: "2026-12-01", status: "active" },
    ],
  }, TODAY, false);
  assert.deepEqual(both.groups[0].policies[0].premium, { monthly: 9, yearly: 108 });
  assert.equal(both.renewals[0].subtitle, "Health · GIRO · auto");
  assert.equal(both.renewals[0].subtitle.includes("both"), false);
});

test("condo, car, childcare, net worth, annual dates, and folder links stay on the hub row", () => {
  const today = "2026-11-23";
  assert.equal(logic.homeCondoView(null, today), null);
  assert.equal(logic.carView(null, today), null);
  assert.equal(logic.childcareView(null, today), null);
  assert.equal(logic.netWorthView(null), null);
  assert.deepEqual(logic.docLinkGroups(null), []);

  const hub = {
    keyDates: [],
    home: {
      mcst: {
        agent: "Example agent",
        mcstNo: "0000",
        quarterlyTotal: 9,
        breakdown: { management: 4, sinking: 4, gst: 1 },
        currentPeriod: { start: "2026-11-01", end: "2027-01-31" },
        nextDue: "2026-12-03",
        folderUrl: "https://drive.google.com/drive/folders/example-home",
      },
      warranties: [
        { item: "Example fridge", until: null, note: "Show this note" },
        { item: "Old example", until: "2020-01-01", note: "expired" },
      ],
      facts: [{ label: "Example floor", value: "Sample" }],
    },
    car: {
      model: "Example hatch",
      registered: "2020-01-01",
      owner: "Example owner",
      coeExpiry: "2027-02-01",
      loan: { lender: "Example bank", monthly: 7, method: "GIRO" },
      roadTax: { amount: 8, start: "2025-10-01", end: "2026-10-01" },
      insurance: { insurer: "Example insurer", premium: 5, start: "2026-03-01", end: "2027-03-01", ncd: "10%" },
      folderUrl: "https://drive.google.com/drive/folders/example-car",
      plate: "SHOULD-NOT-SHOW",
    },
    childcare: {
      centre: "Example centre",
      className: "Sample class",
      monthlyFee: 3,
      closures: [{ date: "2026-12-04", reason: "Example holiday" }, { date: "2026-01-01", reason: "Past" }],
      folderUrl: "https://drive.google.com/drive/folders/example-care",
    },
    netWorth: { asOf: "2026-01-15", total: 10, byPerson: [{ name: "Example person", amount: 10 }], sourceUrl: "https://docs.google.com/spreadsheets/d/example" },
    annualDates: [
      { label: "Example anniversary", month: 1, day: 2, sinceYear: 2020 },
      { label: "Too early", month: 6, day: 1, sinceYear: 2030 },
    ],
    docLinks: [
      { group: "Home", label: "Example folder", url: "https://drive.google.com/drive/folders/example" },
      { group: "Home", label: "Blocked", url: "javascript:alert(1)" },
    ],
    insurance: {
      asOf: "2026-01-01",
      policies: [{ person: "Anya", category: "Health", name: "Example cover", cover: "Sample ward", premium: 1, frequency: "yearly", payment: "Cash", nextDue: "2026-12-20", status: "active" }],
    },
  };

  const condo = logic.homeCondoView(hub.home, today);
  assert.equal(condo.quarterlyTotal, 9);
  assert.deepEqual(condo.warranties.map((item) => item.item), ["Example fridge"]);
  assert.equal(condo.warranties[0].note, "Show this note");
  const car = logic.carView(hub.car, today);
  assert.equal(car.roadTaxCheck, true);
  assert.equal(car.insuranceCheck, false);
  assert.equal(JSON.stringify(car).includes("SHOULD-NOT-SHOW"), false);
  assert.equal(JSON.stringify(car).includes("plate"), false);
  const care = logic.childcareView(hub.childcare, today);
  assert.deepEqual(care.closures.map((item) => item.reason), ["Example holiday"]);
  assert.equal(logic.netWorthView(hub.netWorth).total, 10);
  assert.equal(logic.docLinkGroups(hub.docLinks)[0].links[1].url, "");
  assert.equal(logic.nextAnnualDate(hub.annualDates[0], today), "2027-01-02");
  assert.equal(logic.nextAnnualDate(hub.annualDates[1], today), "2030-06-01");
  const titles = logic.upcomingKeyDates(hub, today, 20).map((item) => item.title);
  assert.ok(titles.includes("MCST bill due"));
  assert.ok(titles.includes("Car COE expires"));
  assert.equal(titles.includes("Road tax ends"), false);
  assert.ok(titles.includes("Childcare closed · Example holiday"));
  assert.ok(titles.includes("Example anniversary"));
  assert.equal(titles.includes("Anya · Example cover"), false, "insurance excluded from Key dates");
  assert.equal(logic.insuranceView(hub.insurance, today, false).groups[0].person, "Anya");
});

test("the app script only pulls expense rows and only pushes familyhub", () => {
  const src = fs.readFileSync(path.join(__dirname, "script.js"), "utf8");
  assert.match(src, /pullState\(\s*["']expenses["']\s*\)/);
  assert.match(src, /pullState\(\s*["']expenses_automation["']\s*\)/);
  assert.match(src, /pushStateNow\(\s*["']familyhub["']/);
  assert.equal(/pushState(?:Now)?\(\s*["']expenses/.test(src), false);
  assert.equal(/pushState(?:Now)?\(\s*["']expenses_automation/.test(src), false);
});

test("legacy Anya fields migrate into kids and Anna prep absorbs the Docs list", () => {
  const raw = {
    anya: {
      born: "2025-11-27",
      notes: "Keep this note",
      milestones: [{ id: "m1", text: "Sits steadily", done: true }],
      vaccines: [{ id: "v1", name: "MMR, 1st dose", status: "due" }],
      sleep: { napsPerDay: 2, bedtime: "19:00" },
    },
    baby2: { due: "2027-05-10", prep: [{ id: "p1", text: "Move crib to Bedroom 3", done: false }] },
  };
  const state = logic.normalizeKids(raw);
  const anya = state.kids.find((kid) => kid.id === "anya");
  const anna = state.kids.find((kid) => kid.id === "anna");
  assert.equal(anya.bornDate, "2025-11-27");
  assert.equal(anya.notes, "Keep this note");
  assert.equal(anya.milestones[0].id, "m1");
  assert.equal(anya.milestones, state.anya.milestones);
  assert.equal(anya.vaccines[0].name, "MMR, 1st dose");
  assert.equal(state.anya.born, "2025-11-27");
  assert.equal(anna.name, "Anna");
  assert.equal(anna.dueDate, "2027-05-10");
  assert.equal(anna.bornDate, null);
  // One prep list: the Docs baby2 item lands on Anna, and baby2.prep
  // points at the same array so both tabs edit the same list.
  assert.equal(anna.prep.length, 1);
  assert.equal(anna.prep[0].text, "Move crib to Bedroom 3");
  assert.equal(state.baby2.prep, anna.prep);

  anya.milestones.push({ id: "m2", text: "Added later", done: false });
  assert.equal(state.anya.milestones.length, 2);

  const again = logic.normalizeKids(state);
  assert.equal(again.kids.filter((kid) => kid.id === "anna").length, 1);
  assert.equal(again.kids.find((kid) => kid.id === "anya").milestones.length, 2);
});

test("an existing child entry is kept, including a prep item already saved for Anna", () => {
  const state = logic.normalizeKids({
    anya: { born: "2025-11-27", milestones: [{ id: "old", text: "Legacy", done: false }] },
    kids: [
      { id: "anya", name: "Anya", bornDate: "2025-11-27", milestones: [{ id: "kept", text: "Already on the child", done: false }], vaccines: [], notes: "Kid note", prep: [] },
      { id: "anna", name: "Anna", dueDate: "2027-05-10", bornDate: null, prep: [{ id: "cloth", text: "Example muslin", done: false }] },
    ],
  });
  assert.equal(state.kids.find((kid) => kid.id === "anya").milestones[0].id, "kept");
  assert.equal(state.anya.notes, "Kid note");
  assert.equal(state.kids.find((kid) => kid.id === "anna").prep[0].text, "Example muslin");
});

test("Anna countdown and tagged antenatal rows, with untagged dates left out", () => {
  assert.equal(logic.dueCountdown("2027-05-10", TODAY), "168 days to go");
  assert.equal(logic.dueCountdown("2026-11-23", TODAY), "Due today");
  const state = {
    keyDates: [
      { id: "scan", title: "Example scan", date: "2026-12-15", child: "anna" },
      { id: "other", title: "MCST bill due", date: "2026-12-01", kind: "bill" },
      { id: "person", title: "Example class", date: "2026-12-02", person: "Anna" },
    ],
  };
  const rows = logic.antenatalFor(state, { id: "anna", name: "Anna" }, [
    { title: "Anna midwife", date: "2026-12-20", where: "Clinic" },
    { title: "School meeting", date: "2026-12-03" },
  ]);
  assert.deepEqual(rows.map((row) => row.title), ["Example class", "Example scan", "Anna midwife"]);
});

test("fixed cost card keeps the stored total when it differs from the item sum", () => {
  const view = logic.fixedCostView({
    asOf: "2026-01-15",
    items: [{ name: "Example rent", amount: 1 }, { name: "Example levy", amount: 2 }],
    total: 3.01,
    monthlyContribution: 4,
    householdFixedCosts: 5,
    variableAllocations: 6,
  });
  assert.equal(view.total, 3.01);
  assert.equal(view.allocations[0].amount, 6);
});

test("the fixed-cost card is read-only and the kids tab is labelled Kids", () => {
  const src = fs.readFileSync(path.join(__dirname, "script.js"), "utf8");
  const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  assert.match(src, /Synced from sheet/);
  assert.equal(src.includes('data-add="fixedItem"'), false);
  assert.equal(src.includes('data-add="insurance"'), false);
  assert.equal(src.includes('pencilButton("insurance"'), false);
  assert.equal(src.includes("ensureFixed"), false);
  assert.equal(src.includes("ensureInsurance"), false);
  assert.match(html, /<span>Kids<\/span>/);
  assert.match(html, /script\.js\?v=20261214a/);
});

test("home renders Needs you above the date strip", () => {
  const src = fs.readFileSync(path.join(__dirname, "script.js"), "utf8");
  const home = src.slice(src.indexOf("function renderHome"), src.indexOf("function tripsHtml"));
  const needs = home.indexOf("${overdueHtml}");
  const strip = home.indexOf("${weekStrip(week, selected)}");
  assert.ok(needs !== -1 && strip !== -1 && needs < strip);
});

test("hub copy does not name Penny", () => {
  const files = ["script.js", "logic.js", "HANDOVER.md", "seed.js"].map((name) => fs.readFileSync(path.join(__dirname, name), "utf8"));
  files.push(fs.readFileSync(path.join(__dirname, "../AGENTS.md"), "utf8"));
  const claude = fs.readFileSync(path.join(__dirname, "../CLAUDE.md"), "utf8");
  const section = claude.slice(claude.indexOf("**family-hub/**"), claude.indexOf("## Sync architecture"));
  files.push(section);
  for (const text of files) assert.equal(/penny/i.test(text), false, text.slice(0, 80));
});


// Trip card. Fictional hotels and numbers only: the real stays live in the
// familyhub row, never in this repo.
const TRIP_STATE = {
  trips: [
    {
      id: "demo-trip",
      title: "Demo trip",
      start: "2027-01-10",
      end: "2027-01-16",
      stays: [
        { id: "s2", name: "Hotel Beta", address: "2 Beta Road, Beta City", checkIn: "2027-01-12", checkInTime: "14:00", checkOut: "2027-01-14", checkOutTime: "12:00", bookingRef: "B-2" },
        { id: "s1", name: "Hotel Alpha", address: "1 Alpha Road, Alpha City", mapsUrl: "https://maps.example.com/alpha", phone: "+81 6 0000 0000", checkIn: "2027-01-10", checkInTime: "15:00", checkOut: "2027-01-12", checkOutTime: "11:00", bookingRef: "A-1" },
        { id: "s3", name: "Hotel Gamma", checkIn: "2027-01-14", checkOut: "2027-01-16" },
      ],
      flights: [
        { id: "f2", label: "XX2", from: "BBB", to: "AAA", departDate: "2027-01-16", departTime: "10:05", arriveTime: "16:00" },
        { id: "f1", label: "XX1", from: "AAA", to: "BBB", departDate: "2027-01-10", departTime: "8:25", departNote: "local", arriveTime: "15:30", bookingRef: "F-1" },
      ],
      cars: [{ id: "c1", company: "Demo Rentals", label: "Compact", pickupDate: "2027-01-12", pickupTime: "10:00", pickupPlace: "Station", returnDate: "2027-01-14", returnTime: "16:00", notes: "Charged on pick-up day" }],
    },
  ],
};

test("trip card shows from 7 days before to the last day, not earlier", () => {
  assert.equal(logic.tripCardView(TRIP_STATE, "2027-01-02"), null);
  assert.ok(logic.tripCardView(TRIP_STATE, "2027-01-03"));
  assert.ok(logic.tripCardView(TRIP_STATE, "2027-01-16"));
  assert.equal(logic.tripCardView(TRIP_STATE, "2027-01-17"), null);
  assert.equal(logic.tripCardView({ trips: [{ id: "bare", title: "Bare trip", start: "2027-01-10", end: "2027-01-16" }] }, "2027-01-10"), null);
});

test("trip card before the trip leads with the first stay and the upcoming flight", () => {
  const view = logic.tripCardView(TRIP_STATE, "2027-01-08");
  assert.equal(view.title, "Demo trip");
  assert.deepEqual(view.stays.map((s) => [s.role, s.name, s.when]), [["next", "Hotel Alpha", "in 2 days"]]);
  assert.deepEqual(view.flights.map((f) => [f.label, f.when, f.departTime]), [["XX1", "in 2 days", "08:25"], ["XX2", "in 8 days", "10:05"]]);
  assert.equal(view.stays[0].checkInTime, "15:00");
  assert.equal(view.stays[0].mapsUrl, "https://maps.example.com/alpha");
  assert.equal(view.stays[0].telHref, "tel:+81600000000");
  assert.equal(view.stays[0].bookingRef, "A-1");
});

test("trip card on a change-over day shows check-out, tonight and the next stay", () => {
  const view = logic.tripCardView(TRIP_STATE, "2027-01-12");
  assert.deepEqual(view.stays.map((s) => [s.role, s.name, s.label]), [
    ["checkout", "Hotel Alpha", "Check out today"],
    ["tonight", "Hotel Beta", "Checking in today"],
    ["next", "Hotel Gamma", "Next stay"],
  ]);
  assert.equal(view.stays[0].checkOutTime, "11:00");
  assert.equal(view.cars[0].pickupWhen, "today");
  assert.equal(view.cars[0].returnWhen, "in 2 days");
});

test("trip card mid-stay, generated maps link, blank fields stay blank, past flights drop", () => {
  const view = logic.tripCardView(TRIP_STATE, "2027-01-13");
  assert.deepEqual(view.stays.map((s) => [s.role, s.name, s.nightNote || ""]), [["tonight", "Hotel Beta", "Night 2 of 2"], ["next", "Hotel Gamma", ""]]);
  assert.equal(view.stays[0].mapsUrl, "https://www.google.com/maps/search/?api=1&query=Hotel%20Beta%2C%202%20Beta%20Road%2C%20Beta%20City");
  assert.equal(view.stays[1].address, "");
  assert.equal(view.stays[1].bookingRef, "");
  assert.equal(view.stays[1].mapsUrl, "https://www.google.com/maps/search/?api=1&query=Hotel%20Gamma");
  assert.deepEqual(view.flights.map((f) => f.label), ["XX2"]);
});

test("trip card last day shows check-out and the flight home, with no next stay", () => {
  const view = logic.tripCardView(TRIP_STATE, "2027-01-16");
  assert.deepEqual(view.stays.map((s) => [s.role, s.name]), [["checkout", "Hotel Gamma"]]);
  assert.deepEqual(view.flights.map((f) => [f.label, f.when]), [["XX2", "today"]]);
  assert.deepEqual(view.cars, []);
});

test("trip card ignores unsafe map links and bad phone text", () => {
  const state = { trips: [{ id: "t", title: "T trip", start: "2027-01-10", end: "2027-01-12", stays: [{ id: "x", name: "H", mapsUrl: "javascript:alert(1)", phone: "call me", checkIn: "2027-01-10", checkOut: "2027-01-12" }] }] };
  const stay = logic.tripCardView(state, "2027-01-10").stays[0];
  assert.match(stay.mapsUrl, /^https:\/\/www\.google\.com\/maps\/search\//);
  assert.equal(stay.telHref, "");
});

test("seed carries no trip bookings", () => {
  const text = JSON.stringify(seed);
  assert.equal(/"stays"|"flights"|"cars"|bookingRef/.test(text), false);
});

test("pregnancy timeline gives week, trimester and checkpoint status from the due date", () => {
  const t = logic.pregnancyTimeline("2027-05-10", "2026-11-28");
  assert.equal(t.week, 16);
  assert.equal(t.extra, 5);
  assert.equal(t.label, "Week 16 and 5 days");
  assert.equal(t.trimester, "Second");
  const byId = Object.fromEntries(t.checkpoints.map((item) => [item.id, item]));
  assert.equal(byId["first-screen"].status, "past");
  assert.equal(byId.anomaly.status, "upcoming");
  assert.equal(byId.anomaly.from, "2026-12-07");
  assert.equal(t.next.id, "anomaly");
  const later = logic.pregnancyTimeline("2027-05-10", "2026-12-20");
  assert.equal(later.next.id, "anomaly");
  assert.equal(later.checkpoints.find((item) => item.id === "anomaly").status, "now");
});

test("pregnancy timeline is empty without a due date and past the due date", () => {
  assert.equal(logic.pregnancyTimeline("", "2026-11-28"), null);
  const over = logic.pregnancyTimeline("2027-05-10", "2027-05-12");
  assert.deepEqual(over.checkpoints, []);
  assert.equal(over.next, null);
});

test("antenatalFor also picks up antenatal-looking Family events for an unborn child, without duplicates", () => {
  const state = { keyDates: [{ id: "k", title: "O&G visit", date: "2026-12-17", child: "anna" }] };
  const kid = { id: "anna", name: "Anna", dueDate: "2027-05-10", bornDate: null };
  const rows = logic.antenatalFor(state, kid, [
    { title: "O&G visit", date: "2026-12-17" },
    { title: "Antenatal class", date: "2027-02-01" },
    { title: "Dentist", date: "2027-02-02" },
  ]);
  assert.deepEqual(rows.map((row) => row.title), ["O&G visit", "Antenatal class"]);
  const born = logic.antenatalFor({}, { ...kid, bornDate: "2027-05-09" }, [{ title: "Antenatal class", date: "2027-02-01" }]);
  assert.equal(born.length, 0);
});

// ---- Round 5: Anna rename, money checklist, kids renewals and trip prep ----

test("a row saved under the old placeholder id is renamed to Anna, key dates included", () => {
  const state = {
    kids: [
      { id: "anya", name: "Anya", bornDate: "2025-11-27" },
      { id: "yuna", name: "Yuna", dueDate: "2027-05-10", bornDate: null, prep: [{ id: "p", text: "Example", done: false }], docLinks: [{ label: "Example doc", url: "https://example.com/x" }] },
    ],
    keyDates: [
      { id: "kd-yuna-og", title: "O&G appointment", date: "2026-12-17", child: "yuna" },
      { id: "kd-person", title: "Example class", date: "2026-12-18", person: "Yuna" },
    ],
  };
  logic.normalizeKids(state);
  assert.deepEqual(state.kids.map((kid) => kid.id), ["anya", "anna"]);
  const anna = state.kids.find((kid) => kid.id === "anna");
  assert.equal(anna.name, "Anna");
  assert.equal(anna.prep[0].text, "Example");
  assert.equal(anna.docLinks.length, 1);
  assert.equal(state.keyDates[0].child, "anna");
  assert.equal(state.keyDates[1].person, "Anna");
  assert.equal(JSON.stringify(state).toLowerCase().includes("yuna"), true, "key date ids may keep the old text");
  assert.equal(JSON.stringify(state.kids).toLowerCase().includes("yuna"), false);
  assert.equal(logic.antenatalFor(state, anna, []).length, 2);
  logic.normalizeKids(state);
  assert.equal(state.kids.filter((kid) => kid.id === "anna").length, 1);
});

test("the old placeholder name survives only in the legacy-rename code", () => {
  for (const name of ["seed.js", "index.html", "style.css"]) {
    assert.equal(/yuna/i.test(fs.readFileSync(path.join(__dirname, name), "utf8")), false, name);
  }
  const script = fs.readFileSync(path.join(__dirname, "script.js"), "utf8");
  const hits = script.split("\n").filter((line) => /yuna/i.test(line));
  assert.equal(hits.length, 1);
  assert.match(hits[0], /savedChild/);
});

const AUTO = {
  excludedExpenses: [
    { id: "c1", type: "combined", date: "2026-11-03", amount: 100.1, category: "Food" },
    { id: "c2", type: "combined", date: "2026-11-20", amount: 50.25, category: "Home" },
    { id: "c3", type: "combined", date: "2026-12-02", amount: 7, category: "Food" },
    { id: "t1", type: "trip", date: "2026-11-30", amount: 200, category: "Travel", trip: "Example trip" },
    { id: "t2", type: "trip", date: "2026-12-02", amount: 9, category: "Travel" },
    { id: "w1", type: "wife_personal", date: "2026-11-22", amount: 30.5, category: "Food" },
    { id: "w2", type: "wife_personal", date: "2026-12-02", amount: 400, category: "Travel" },
    { id: "f1", type: "fixed", date: "2026-11-05", amount: 999, category: "Rent" },
  ],
};

test("month-end checklist: reclaim is combined plus trip for the month, owed is open wife_personal rows", () => {
  const last = logic.moneyChecklistView(AUTO, {}, "2026-12-06", "last");
  assert.equal(last.month, "2026-11");
  assert.equal(last.combined, 150.35);
  assert.equal(last.trip, 200);
  assert.equal(last.reclaim, 350.35);
  assert.equal(last.owed.total, 430.5);
  assert.equal(last.owed.count, 2);
  assert.deepEqual(last.steps.map((step) => step.id), ["pay", "reclaim"]);
  assert.equal(last.steps[1].amount, 350.35);
  const current = logic.moneyChecklistView(AUTO, {}, "2026-12-06", "current");
  assert.equal(current.month, "2026-12");
  assert.equal(current.reclaim, 16);
  assert.equal(current.owed.total, 430.5, "owed does not depend on the month shown");
});

test("ticks come from the hub row: settled receivables leave the owed total, steps carry their tick", () => {
  const hub = { moneyChecklist: { months: { "2026-11": { pay: true } }, settledIds: ["w1"] } };
  const view = logic.moneyChecklistView(AUTO, hub, "2026-12-06", "last");
  assert.equal(view.owed.total, 400);
  assert.equal(view.owed.count, 1);
  assert.equal(view.receivables.find((row) => row.id === "w1").settled, true);
  assert.equal(view.steps[0].done, true);
  assert.equal(view.steps[1].done, false);
});

test("money checklist says nothing when the expense log could not be read, and January looks back to December", () => {
  const view = logic.moneyChecklistView(null, {}, "2027-01-05", "last");
  assert.equal(view.found, false);
  assert.equal(view.month, "2026-12");
  assert.equal(view.owed, null);
  assert.deepEqual(logic.moneyChecklistView({ excludedExpenses: [] }, {}, "2027-01-05", "last").owed, { total: 0, count: 0 });
});

test("money checklist never writes to or reshapes the expense rows", () => {
  const before = JSON.stringify(AUTO);
  logic.moneyChecklistView(AUTO, {}, "2026-12-06", "last");
  assert.equal(JSON.stringify(AUTO), before);
});

const KIDS_STATE = {
  trips: [
    { id: "past", title: "Past trip", start: "2026-11-01", end: "2026-11-10" },
    { id: "soon", title: "Demo trip", start: "2027-02-26", end: "2027-03-04", notes: "Example note" },
    { id: "booked", title: "Booked trip", start: "2027-01-14", end: "2027-01-19", stays: [{ id: "s", name: "Hotel Gamma" }] },
    { id: "far", title: "Far trip", start: "2028-01-01", end: "2028-01-05" },
  ],
  tripPrep: { soon: { items: [{ id: "x", text: "Custom item", done: true }], packing: "Example packing", carSeat: "Example seat" } },
  insurance: {
    asOf: "2026-12-01",
    policies: [
      { person: "Anya", name: "Example shield", category: "Health", frequency: "yearly", nextDue: "2026-12-29", status: "active" },
      { person: "Anya", name: "Example old", category: "Health", nextDue: "2026-12-30", status: "cancelled" },
      { person: "Wei Liang", name: "Example term", nextDue: "2026-12-20", status: "active" },
    ],
  },
  keyDates: [
    { id: "k1", title: "Anya's example passport check", date: "2027-03-01", kind: "document" },
    { id: "k2", title: "Example household bill", date: "2027-03-02", kind: "bill" },
    { id: "k3", title: "Antenatal visit", date: "2026-12-17", kind: "family", child: "anna" },
    { id: "k4", title: "Far away", date: "2030-01-01", kind: "document", child: "anya" },
  ],
};

test("trip prep lists upcoming trips only, with hotel TBD until a stay is on the trip", () => {
  const trips = logic.tripPrepView(KIDS_STATE, "2026-12-06");
  assert.deepEqual(trips.map((trip) => trip.id), ["booked", "soon"]);
  const soon = trips.find((trip) => trip.id === "soon");
  assert.equal(soon.hotelBooked, false);
  assert.equal(soon.hotel, "Hotel to be confirmed");
  assert.equal(soon.nights, 6);
  assert.equal(soon.daysToGo, 82);
  assert.equal(soon.items.length, 2, "stored items win over the defaults, plus the derived hotel row");
  assert.equal(soon.items[0].text, "Custom item");
  assert.equal(soon.items[1].derived, true);
  assert.equal(soon.doneCount, 1);
  assert.equal(soon.packing, "Example packing");
  assert.equal(soon.carSeat, "Example seat");
  const booked = trips.find((trip) => trip.id === "booked");
  assert.equal(booked.hotelBooked, true);
  assert.equal(booked.hotel, "Hotel Gamma");
  assert.equal(booked.items.length, logic.defaultTripItems().length + 1, "defaults plus derived hotel row");
  assert.equal(booked.items.every((item) => item.done === false), true);
});

test("trip checklist defaults make no suggestion about sleeping arrangements", () => {
  const text = logic.defaultTripItems().map((item) => item.text).join(" ").toLowerCase();
  for (const word of ["cot", "crib", "bed", "bassinet"]) assert.equal(new RegExp(`\\b${word}\\b`).test(text), false, word);
  assert.equal(text.includes("car seat"), true);
  assert.equal(text.includes("packing"), true);
});

test("kid renewals pick the child's own policies and tagged dates, within 13 months", () => {
  const anya = logic.kidRenewals(KIDS_STATE, { id: "anya", name: "Anya" }, "2026-12-06");
  assert.deepEqual(anya.map((row) => row.title), ["Example shield", "Anya's example passport check"]);
  const anna = logic.kidRenewals(KIDS_STATE, { id: "anna", name: "Anna" }, "2026-12-06");
  assert.deepEqual(anna, [], "an antenatal date is not a renewal");
});

test("insurance rows written under the old name show under Anna", () => {
  const view = logic.insuranceView({ asOf: "x", policies: [{ person: "Yuna", name: "Example", nextDue: "2027-01-01" }] }, "2026-12-06", false);
  assert.deepEqual(view.groups.map((group) => group.person), ["Anna"]);
});

test("privacy: a signed-out visitor is never shown the seed or an uncached hub", () => {
  const src = fs.readFileSync(path.join(__dirname, "script.js"), "utf8");
  assert.equal(src.includes("loadLocal() || clone(SEED)"), false);
  assert.match(src, /showSignedOutGate\(\)/);
  assert.match(src, /SIGNED_OUT/);
  const boot = src.slice(src.indexOf("async function boot(user)"), src.indexOf("const remote = await SupaSync.pullState"));
  assert.ok(boot.indexOf("showSignedOutGate()") < boot.indexOf("revealApp()"), "gate check runs before the hub is revealed");
});

test("privacy: the public seed carries no Drive links and no passport dates", () => {
  const text = JSON.stringify(seed);
  assert.equal(/drive\.google|docs\.google/.test(text), false);
  assert.equal(/passport/i.test(text), false);
});

test("needs you: overdue action dates only, oldest first, today and future excluded", () => {
  const state = {
    keyDates: [
      { id: "future", title: "Future bill", date: "2026-12-10", kind: "bill" },
      { id: "today", title: "Today task", date: "2026-12-07", kind: "task" },
      { id: "recent", title: "Recent renewal", date: "2026-12-05", kind: "renewal" },
      { id: "oldest", title: "Oldest task", date: "2026-11-20", kind: "task" },
      { id: "middle", title: "Middle document", date: "2026-12-01", kind: "document" },
    ],
  };
  const rows = logic.needsAttention(state, "2026-12-07");
  assert.deepEqual(rows.map((row) => row.id), ["oldest", "middle", "recent"]);
  assert.deepEqual(rows.map((row) => row.daysOverdue), [17, 6, 2]);
  assert.equal(rows.every((row) => row.source === "keyDate"), true);
});

test("needs you: birthday, family, trip and unknown kinds do not nag", () => {
  const state = {
    keyDates: [
      { id: "b", title: "Past birthday", date: "2026-11-27", kind: "birthday" },
      { id: "f", title: "Past family date", date: "2026-11-28", kind: "family" },
      { id: "t", title: "Past trip", date: "2026-11-29", kind: "trip" },
      { id: "u", title: "Past mystery", date: "2026-11-30", kind: "celebration" },
      { id: "h", title: "Past home switch", date: "2026-11-27", kind: "home" },
      { id: "c", title: "Past car date", date: "2026-11-26", kind: "car" },
    ],
  };
  assert.deepEqual(logic.needsAttention(state, "2026-12-07").map((row) => row.id), ["c", "h"]);
});

test("needs you: capped, oldest kept", () => {
  const keyDates = Array.from({ length: 9 }, (_, i) => ({
    id: `k${i}`,
    title: `Task ${i}`,
    date: `2026-11-${String(10 + i).padStart(2, "0")}`,
    kind: "task",
  }));
  const rows = logic.needsAttention({ keyDates }, "2026-12-07");
  assert.equal(rows.length, 8);
  assert.deepEqual(rows.map((row) => row.id), ["k0", "k1", "k2", "k3", "k4", "k5", "k6", "k7"]);
  assert.equal(logic.needsAttention({ keyDates }, "2026-12-07", 2).length, 2);
  assert.deepEqual(logic.needsAttention({}, "2026-12-07"), []);
});

test("restock dedupe: unchecked same text blocks, ticked or different text does not", () => {
  const items = [
    { id: "a", text: "  tissue carton ", done: false },
    { id: "b", text: "Baby wipes", done: true },
  ];
  assert.equal(logic.hasOpenListItem(items, "Tissue carton"), true);
  assert.equal(logic.hasOpenListItem(items, "Baby wipes"), false, "a ticked item can be added again");
  assert.equal(logic.hasOpenListItem(items, "Diapers — Anya M"), false);
  assert.equal(logic.hasOpenListItem(items, "  "), false);
  assert.equal(logic.hasOpenListItem(null, "Tissue carton"), false);
});

test("auto-refresh throttle: once per interval, first refresh always", () => {
  assert.equal(logic.shouldRefresh(0, 100000, 30000), true);
  assert.equal(logic.shouldRefresh(null, 100000, 30000), true);
  assert.equal(logic.shouldRefresh(100000, 100000, 30000), false);
  assert.equal(logic.shouldRefresh(100000, 129999, 30000), false);
  assert.equal(logic.shouldRefresh(100000, 130000, 30000), true);
  assert.equal(logic.shouldRefresh(100000, 90000, 30000), false, "clock backwards waits");
  assert.equal(logic.shouldRefresh(100000, Number.NaN, 30000), false);
  assert.equal(logic.shouldRefresh(100000, 131000), true, "default interval is 30s");
});

test("place-bound recurring is suppressed mid-trip; childcare also off on departure day", () => {
  const recurring = [
    { id: "childcare", title: "Childcare drop-off", rruleNote: "Weekday mornings" },
    { id: "clinic", title: "Clinic at Inspire Medical", rruleNote: "Weekdays" },
    { id: "power", title: "Geneco electricity", rruleNote: "Weekdays", kind: "bill" },
  ];
  const state = {
    recurring,
    trips: [{ id: "trip", title: "Japan trip", start: "2026-11-30", end: "2026-12-04" }],
    keyDates: [{ id: "kd", title: "Mid-trip date", date: "2026-12-02", kind: "task" }],
  };
  const titles = (iso, extras) => logic.eventsOn(state, iso, extras).map((event) => event.title);

  // Departure day (Mon 30 Nov): no childcare (family travelling),
  // but a clinic day that morning still counts.
  assert.equal(titles("2026-11-30").includes("Childcare drop-off"), false);
  assert.ok(titles("2026-11-30").includes("Clinic at Inspire Medical"));

  // Mid-trip (Wed 2 Dec): childcare and clinic are suppressed, bills,
  // key dates and Family events are not.
  const mid = titles("2026-12-02", [{ id: "fam", title: "Family lunch", date: "2026-12-02", allDay: true }]);
  assert.equal(mid.includes("Childcare drop-off"), false);
  assert.equal(mid.includes("Clinic at Inspire Medical"), false);
  assert.ok(mid.includes("Geneco electricity"));
  assert.ok(mid.includes("Mid-trip date"));
  assert.ok(mid.includes("Family lunch"));

  // Return day (Fri 4 Dec) is still travel; the next weekday is back.
  assert.equal(titles("2026-12-04").includes("Childcare drop-off"), false);
  assert.ok(titles("2026-12-07").includes("Childcare drop-off"));
  assert.ok(titles("2026-12-07").includes("Clinic at Inspire Medical"));

  // No trip, or a trip with unusable dates, changes nothing.
  const noTrip = { recurring, trips: [] };
  assert.ok(logic.eventsOn(noTrip, "2026-12-02").some((event) => event.title === "Childcare drop-off"));
  const badTrip = { recurring, trips: [{ id: "x", title: "Someday", start: "soon", end: "later" }] };
  assert.ok(logic.eventsOn(badTrip, "2026-12-02").some((event) => event.title === "Childcare drop-off"));
});

test("money owed auto-nets repayments and ignores her own card", () => {
  const auto = {
    excludedExpenses: [
      { id: "onui", type: "wife_personal", date: "2026-11-22", amount: 442.43, category: "Shopping", cardId: "loh-card" },
      { id: "taka", type: "wife_personal", date: "2026-11-30", amount: 970.82, category: "Shopping", cardId: "loh-card" },
      { id: "ticket", type: "wife_personal", date: "2026-12-02", amount: 1741.7, category: "Travel", cardId: "loh-card" },
      { id: "circles", type: "wife_personal", date: "2026-12-03", amount: 35.7, category: "Bills", cardId: "wife-card" },
      { id: "repay", type: "wife_personal", date: "2026-12-06", amount: -2712.52, category: "Repayment", cardId: "cash" },
    ],
  };
  const cards = [{ id: "loh-card" }];
  const beforeTick = logic.moneyChecklistView(auto, {}, "2026-12-07", "current", cards);
  assert.equal(beforeTick.owed.total, 442.43);
  assert.equal(beforeTick.owed.count, 1);
  assert.deepEqual(beforeTick.receivables.map((row) => row.id), ["onui", "taka", "ticket"]);
  // FIFO: the repayment settles the oldest rows first, leaving the
  // same total as a remainder on the newest row until ONUI is ticked
  // as settled separately, after which it covers Taka + ticket exactly.
  assert.equal(beforeTick.receivables.find((row) => row.id === "onui").autoSettled, true);
  assert.equal(beforeTick.receivables.find((row) => row.id === "taka").autoSettled, true);
  assert.equal(beforeTick.receivables.find((row) => row.id === "ticket").remaining, 442.43);

  const hub = { moneyChecklist: { settledIds: ["onui"] } };
  const afterTick = logic.moneyChecklistView(auto, hub, "2026-12-07", "current", cards);
  assert.deepEqual(afterTick.owed, { total: 0, count: 0 });

  // Unknown card list: owed is unknown, never guessed.
  const unknown = logic.moneyChecklistView(auto, hub, "2026-12-07", "current", null);
  assert.equal(unknown.owed, null);
  assert.deepEqual(unknown.receivables, []);
});

test("money owed: partial repayment leaves a remainder, overpayment floors at zero", () => {
  const cards = [{ id: "loh-card" }];
  const partial = logic.moneyChecklistView(
    {
      excludedExpenses: [
        { id: "a", type: "wife_personal", date: "2026-12-01", amount: 100, category: "A", cardId: "loh-card" },
        { id: "b", type: "wife_personal", date: "2026-12-02", amount: 50, category: "B", cardId: "loh-card" },
        { id: "r", type: "wife_personal", date: "2026-12-03", amount: -120, category: "Repayment", cardId: "cash" },
      ],
    },
    {},
    "2026-12-07",
    "current",
    cards
  );
  assert.deepEqual(partial.owed, { total: 30, count: 1 });
  assert.equal(partial.receivables[0].autoSettled, true);
  assert.equal(partial.receivables[1].remaining, 30);
  assert.equal(partial.receivables[1].settled, false);

  const over = logic.moneyChecklistView(
    {
      excludedExpenses: [
        { id: "a", type: "wife_personal", date: "2026-12-01", amount: 100, category: "A", cardId: "loh-card" },
        { id: "r", type: "wife_personal", date: "2026-12-03", amount: -150, category: "Repayment", cardId: "cash" },
      ],
    },
    {},
    "2026-12-07",
    "current",
    cards
  );
  assert.deepEqual(over.owed, { total: 0, count: 0 });
});

test("key-date lifecycle: annual rolls, endsOn expires, no permanent overdue nag", () => {
  const icloud = { id: "icloud", title: "iCloud+ renews", date: "2026-12-07", kind: "subscription", recur: "annual" };
  assert.equal(logic.effectiveKeyDate(icloud, "2026-12-07").date, "2026-12-07");
  assert.equal(logic.effectiveKeyDate(icloud, "2026-12-08").date, "2027-12-07");
  assert.deepEqual(logic.needsAttention({ keyDates: [icloud] }, "2026-12-08"), []);
  assert.equal(logic.keyDateOccursOn(icloud, "2027-12-07"), true);
  assert.equal(logic.keyDateOccursOn(icloud, "2027-12-08"), false);

  const grok = { id: "grok", title: "Grok ends (cancelled)", date: "2026-12-13", kind: "subscription", endsOn: "2026-12-13" };
  assert.equal(logic.effectiveKeyDate(grok, "2026-12-13").date, "2026-12-13");
  assert.equal(logic.effectiveKeyDate(grok, "2026-12-14"), null);
  assert.deepEqual(logic.needsAttention({ keyDates: [grok] }, "2026-12-14"), []);

  // No recur/endsOn: unchanged behaviour.
  const plain = { id: "p", title: "Plain task", date: "2026-12-01", kind: "task" };
  assert.equal(logic.effectiveKeyDate(plain, "2026-12-07").date, "2026-12-01");
  assert.equal(logic.needsAttention({ keyDates: [plain] }, "2026-12-07")[0].daysOverdue, 6);
});

test("key-date lifecycle: monthly and quarterly clamp to short months, leap annual", () => {
  const monthly = { id: "m", title: "Monthly", date: "2027-01-31", kind: "bill", recur: "monthly" };
  assert.equal(logic.effectiveKeyDate(monthly, "2027-02-01").date, "2027-02-28");
  assert.equal(logic.effectiveKeyDate(monthly, "2027-03-01").date, "2027-03-31");
  assert.equal(logic.keyDateOccursOn(monthly, "2027-02-28"), true);
  assert.equal(logic.keyDateOccursOn(monthly, "2027-03-28"), false);

  const quarterly = { id: "q", title: "MCST bill due", date: "2026-12-01", kind: "bill", recur: "quarterly" };
  assert.equal(logic.effectiveKeyDate(quarterly, "2026-12-02").date, "2027-03-01");
  assert.equal(logic.effectiveKeyDate(quarterly, "2027-03-01").date, "2027-03-01");

  const leap = { id: "l", title: "Leap day", date: "2024-02-29", kind: "family", recur: "annual" };
  assert.equal(logic.effectiveKeyDate(leap, "2025-03-01").date, "2026-02-28");
  assert.equal(logic.effectiveKeyDate(leap, "2028-01-01").date, "2028-02-29");
});

test("needs you v2: insurance, snapshot, sync staleness and trip gaps, deduped", () => {
  const state = {
    keyDates: [
      { id: "shield-kd", title: "Anya's Singlife Shield + Health Plus renewal", date: "2026-12-04", kind: "renewal" },
    ],
    insurance: {
      asOf: "2026-12-01",
      policies: [
        { person: "Anya", name: "Singlife Shield + Health Plus", category: "Health", frequency: "monthly", nextDue: "2026-12-04", status: "active" },
        { person: "Wei Liang", name: "Example life", category: "Life", frequency: "yearly", nextDue: "2026-11-30", status: "cancelled" },
      ],
    },
    fixedCosts: { asOf: "2026-12-07", items: [] },
    netWorth: { asOf: "2026-12-06", total: 1, byPerson: [] },
    car: { model: "Example", roadTax: { end: "2026-10-27" }, insurance: { end: "2027-10-27" } },
    home: {
      mcst: { nextDue: "2026-12-01", agent: "Example agent" },
      warranties: [{ item: "Example fridge", until: "2026-11-15" }, { item: "Example washer", until: null }],
    },
    trips: [
      {
        id: "bangkok",
        title: "Bangkok trip",
        start: "2027-01-14",
        end: "2027-01-19",
        stays: [{ id: "s1", name: "Hotel Example", checkIn: "2027-01-14", checkOut: "2027-01-16" }],
      },
      { id: "korea", title: "Korea trip", start: "2027-02-26", end: "2027-03-04", stays: [] },
      {
        id: "japan",
        title: "Japan trip",
        start: "2026-11-29",
        end: "2026-12-11",
        stays: [{ id: "s2", name: "Hotel Full", checkIn: "2026-11-29", checkOut: "2026-12-11" }],
      },
    ],
  };
  const rows = logic.needsAttention(state, "2026-12-07");
  const titles = rows.map((row) => row.title);
  // Key date and insurance describe the same renewal: one row only.
  assert.equal(titles.filter((title) => /Shield/.test(title)).length, 1);
  assert.ok(titles.includes("Road tax ends"));
  assert.ok(titles.includes("MCST bill due"));
  assert.ok(titles.includes("Warranty ended: Example fridge"));
  assert.ok(titles.includes("Insurance sync is stale"));
  assert.equal(titles.includes("Fixed costs sync is stale"), false, "fresh sync does not flag");
  assert.equal(titles.includes("Net worth sync is stale"), false, "one day old is fresh");
  const bangkok = rows.find((row) => /Bangkok/.test(row.title));
  assert.match(bangkok.subtitle, /16 Jan–19 Jan/);
  const korea = rows.find((row) => /Korea/.test(row.title));
  assert.match(korea.title, /hotel to be confirmed/);
  assert.equal(titles.some((title) => /Japan/.test(title)), false, "complete current trip does not flag");
  assert.equal(titles.some((title) => /Example life/.test(title)), false, "cancelled policy does not flag");
});

test("bills: insurance and MCST snapshot included, deduped, monthly dayOfMonth dated", () => {
  const hub = {
    keyDates: [
      { id: "shield-kd", title: "Anya's Singlife Shield + Health Plus renewal", date: "2026-12-29", kind: "renewal", recur: "annual" },
      { id: "mcst-kd", title: "MCST bill due", date: "2027-03-01", kind: "bill", recur: "quarterly" },
    ],
    insurance: {
      asOf: "2026-12-07",
      policies: [
        { person: "Anya", name: "Singlife Shield + Health Plus", category: "Health", frequency: "yearly", nextDue: "2026-12-29", status: "active" },
        { person: "Zhen Ling", name: "Example health", category: "Health", frequency: "monthly", nextDue: "2026-12-20", status: "active" },
      ],
    },
    home: { mcst: { nextDue: "2027-02-01", agent: "Example agent" } },
    recurring: [
      { id: "geneco-monthly", title: "Geneco electricity", rruleNote: "Monthly", kind: "bill" },
      { id: "dated-monthly", title: "Example monthly bill", rruleNote: "Monthly", kind: "bill", dayOfMonth: 31 },
    ],
    trips: [],
  };
  const summary = logic.summarizeMoney({ expenses: [] }, { excludedExpenses: [] }, "2026-12-07", hub);
  const titles = summary.bills.map((bill) => bill.title);
  assert.equal(titles.filter((title) => /Shield/.test(title)).length, 1, "insurance duplicate deduped");
  assert.equal(titles.includes("Zhen Ling · Example health"), false, "adult insurance is personal, not a household bill");
  assert.equal(titles.filter((title) => /MCST/.test(title)).length, 1, "MCST snapshot deduped against key date");
  const geneco = summary.bills.find((bill) => bill.id === "geneco-monthly");
  assert.equal(geneco.date, null, "no due day invented");
  const dated = summary.bills.find((bill) => bill.id === "dated-monthly");
  assert.equal(dated.date, "2026-12-31");
  assert.equal(logic.occursOn({ title: "Example monthly bill", dayOfMonth: 31 }, "2027-02-28"), true);
  assert.equal(logic.occursOn({ title: "Example monthly bill", dayOfMonth: 31 }, "2027-02-27"), false);
});

// ---- PR #5: childcare PH/closures, Anna prep merge, sync badges,
// code freshness, antenatal expiry, member pill ----

test("childcare is off on public holidays and closures; clinic still runs on a PH", () => {
  const state = {
    recurring: [
      { id: "childcare-dropoff", title: "Childcare drop-off", rruleNote: "Weekday mornings" },
      { id: "clinic", title: "Clinic at Inspire Medical", rruleNote: "Weekdays" },
    ],
    trips: [],
    childcare: { centre: "Example centre", closures: [{ id: "c1", date: "2026-12-04", reason: "Staff training" }] },
  };
  const titles = (iso) => logic.eventsOn(state, iso).map((event) => event.title);
  // Fri 25 Dec 2026 is Christmas Day: no drop-off, clinic unaffected.
  assert.equal(logic.publicHolidayOn("2026-12-25"), "Christmas Day");
  assert.equal(titles("2026-12-25").includes("Childcare drop-off"), false);
  assert.ok(titles("2026-12-25").includes("Clinic at Inspire Medical"));
  // Observed Mondays count: Deepavali Sun 8 Nov 2026, observed Mon 9th;
  // Chinese New Year Sun 7 Feb 2027, observed Mon 8th.
  assert.equal(logic.publicHolidayOn("2026-11-09"), "Deepavali (observed)");
  assert.equal(titles("2026-11-09").includes("Childcare drop-off"), false);
  assert.equal(logic.publicHolidayOn("2027-02-08"), "Chinese New Year (observed)");
  assert.equal(titles("2027-02-08").includes("Childcare drop-off"), false);
  assert.equal(logic.publicHolidayOn("2027-03-10"), "Hari Raya Puasa");
  assert.equal(logic.publicHolidayOn("2027-10-28"), "Deepavali");
  assert.equal(logic.publicHolidayOn("2026-12-24"), null);
  // Closure day Fri 4 Dec: no drop-off, but the closure itself shows.
  assert.equal(logic.childcareClosedOn(state, "2026-12-04"), true);
  assert.equal(titles("2026-12-04").includes("Childcare drop-off"), false);
  assert.ok(titles("2026-12-04").some((title) => title.startsWith("Childcare closed")));
  // A normal weekday has drop-off; the weekend never does.
  assert.ok(titles("2026-12-24").includes("Childcare drop-off"));
  assert.equal(titles("2026-12-26").includes("Childcare drop-off"), false);
});

test("Anna prep merge dedupes by id and text and is idempotent", () => {
  const state = {
    kids: [
      { id: "anya", name: "Anya", bornDate: "2025-11-27", prep: [] },
      { id: "anna", name: "Anna", dueDate: "2027-05-10", bornDate: null,
        prep: [{ id: "p1", text: "Move crib", done: true }] },
    ],
    baby2: { due: "2027-05-10", prep: [
      { id: "p1", text: "Move crib", done: false },
      { id: "p2", text: "  move crib ", done: false },
      { id: "p3", text: "Pack a hospital bag", done: false },
    ] },
  };
  logic.normalizeKids(state);
  const anna = state.kids.find((kid) => kid.id === "anna");
  assert.deepEqual(anna.prep.map((item) => item.id), ["p1", "p3"]);
  assert.equal(anna.prep[0].done, true, "Anna's ticked version wins");
  assert.equal(state.baby2.prep, anna.prep);
  logic.normalizeKids(state);
  assert.equal(anna.prep.length, 2, "second load adds nothing");
});

test("family members include Anna even when the stored list predates her", () => {
  const members = logic.familyMembers({
    family: { members: [
      { id: "wl", name: "Wei Liang", short: "WL" },
      { id: "zl", name: "Zhen Ling", short: "ZL" },
      { id: "anya", name: "Anya", short: "A" },
    ] },
    kids: [{ id: "anna", name: "Anna", dueDate: "2027-05-10", bornDate: null }],
  });
  assert.deepEqual(members.map((member) => member.id), ["wl", "zl", "anya", "anna"]);
  assert.equal(members[3].short, "An");
  assert.equal(members[3].dueDate, "2027-05-10");
  // Already stored: no duplicate. Seed carries her too.
  const again = logic.familyMembers({ family: { members }, kids: [{ id: "anna" }] });
  assert.equal(again.filter((member) => member.id === "anna").length, 1);
  assert.ok(seed.family.members.some((member) => member.id === "anna"));
});

test("antenatal appointments expire once past, when today is given", () => {
  const kid = { id: "anna", name: "Anna", dueDate: "2027-05-10", bornDate: null };
  const state = { keyDates: [
    { id: "past", title: "O&G visit", date: "2026-12-01", child: "anna" },
    { id: "today", title: "Anomaly scan", date: "2026-12-07", child: "anna" },
    { id: "next", title: "O&G visit", date: "2026-12-17", child: "anna" },
  ] };
  const events = [
    { title: "Antenatal class", date: "2026-12-05" },
    { title: "Antenatal class", date: "2027-02-01" },
  ];
  const rows = logic.antenatalFor(state, kid, events, "2026-12-07");
  assert.deepEqual(rows.map((row) => row.date), ["2026-12-07", "2026-12-17", "2027-02-01"]);
  // Without today the legacy unfiltered list is kept.
  assert.equal(logic.antenatalFor(state, kid, events).length, 5);
});

test("sync age badge labels and staleness threshold", () => {
  assert.deepEqual(logic.syncAge("2026-12-07", "2026-12-07"),
    { date: "2026-12-07", days: 0, label: "synced today", stale: false });
  assert.equal(logic.syncAge("2026-12-06T21:00:00Z", "2026-12-07").label, "synced yesterday");
  assert.equal(logic.syncAge("2026-12-05", "2026-12-07").stale, false, "two days is not stale");
  const stale = logic.syncAge("2026-12-04", "2026-12-07");
  assert.equal(stale.label, "synced 3d ago");
  assert.equal(stale.stale, true);
  assert.equal(logic.syncAge("", "2026-12-07"), null);
  assert.equal(logic.syncAge("soon", "2026-12-07"), null);
  assert.equal(logic.syncAge("2026-12-08", "2026-12-07").label, "synced today", "clock skew");
  // Views carry the badge data.
  assert.equal(logic.fixedCostView({ asOf: "2026-12-04", items: [] }, "2026-12-07").sync.stale, true);
  assert.equal(logic.netWorthView({ syncedAt: "2026-12-07" }, "2026-12-07").sync.label, "synced today");
  assert.equal(logic.insuranceView({ asOf: "2026-12-07", policies: [] }, "2026-12-07", false).sync.days, 0);
});

test("code freshness version compare and index parsing", () => {
  assert.equal(logic.compareVersions("20261207e", "20261207d"), 1);
  assert.equal(logic.compareVersions("20261207d", "20261207e"), -1);
  assert.equal(logic.compareVersions("20261207e", "20261207e"), 0);
  assert.equal(logic.compareVersions("20261208", "20261207z"), 1);
  assert.equal(logic.compareVersions("20261207a", "20261207"), 1);
  assert.equal(logic.compareVersions("garbage", "20261207e"), 0, "never reload on a parse miss");
  assert.equal(logic.parseScriptVersion('<script src="script.js?v=20261207e"></script>'), "20261207e");
  assert.equal(logic.parseScriptVersion("<html>no script</html>"), null);
  // APP_VERSION and the index cache-bust move together.
  const src = fs.readFileSync(path.join(__dirname, "script.js"), "utf8");
  const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  const appVersion = /APP_VERSION = "([0-9a-z]+)"/.exec(src)[1];
  assert.equal(logic.parseScriptVersion(html), appVersion);
  assert.match(src, /checkForNewCode/);
  assert.match(src, /cache: "no-store"/);
});

// ---- PR #6: trip coverage, validation, derived checklist -----------------
// Fictional stays/flights only, mirroring the Bangkok/Korea shapes.
const PARTIAL_TRIP = {
  id: "partial",
  title: "Partial trip",
  start: "2027-01-14",
  end: "2027-01-19",
  stays: [{ id: "s1", name: "Hotel Example", checkIn: "2027-01-14", checkOut: "2027-01-16" }],
  flights: [
    { id: "f1", label: "XX1", from: "AAA", to: "BBB", departDate: "2027-01-14" },
    { id: "f2", label: "XX2", from: "BBB", to: "AAA", departDate: "2027-01-19" },
  ],
};

test("trip coverage: partial stay leaves a named gap, flights counted", () => {
  const cov = logic.tripCoverage(PARTIAL_TRIP);
  assert.equal(cov.nights, 5);
  assert.equal(cov.coveredNights, 2);
  assert.equal(cov.gapNights, 3);
  assert.deepEqual(cov.gaps, [{ from: "2027-01-16", to: "2027-01-19" }]);
  assert.equal(cov.gapLabel, "16 Jan–19 Jan");
  assert.equal(cov.hotelStatus, "gap");
  assert.equal(cov.fullyCovered, false);
  assert.equal(cov.hasFlights, true);
  assert.equal(cov.flightCount, 2);
});

test("trip coverage: zero stays is hotel TBC, complete and overlapping stays cover", () => {
  const tbc = logic.tripCoverage({ id: "k", title: "Korea trip", start: "2027-02-26", end: "2027-03-04", stays: [], flights: [{ id: "f", label: "XX1", departDate: "2027-02-26" }] });
  assert.equal(tbc.hotelStatus, "tbc");
  assert.equal(tbc.coveredNights, 0);
  assert.equal(tbc.gapLabel, "26 Feb–4 Mar");
  const full = logic.tripCoverage(TRIP_STATE.trips[0]);
  assert.equal(full.fullyCovered, true);
  assert.equal(full.hotelStatus, "booked");
  assert.equal(full.coveredNights, full.nights);
  const overlap = logic.tripCoverage({
    id: "o", title: "Overlap trip", start: "2027-01-10", end: "2027-01-14",
    stays: [
      { id: "a", name: "A", checkIn: "2027-01-09", checkOut: "2027-01-12" },
      { id: "b", name: "B", checkIn: "2027-01-11", checkOut: "2027-01-15" },
    ],
  });
  assert.equal(overlap.fullyCovered, true, "overlapping stays count nights once");
  assert.equal(overlap.coveredNights, 4);
  const edges = logic.tripCoverage({
    id: "e", title: "Edge trip", start: "2027-01-10", end: "2027-01-15",
    stays: [{ id: "m", name: "Middle", checkIn: "2027-01-11", checkOut: "2027-01-14" }],
  });
  assert.deepEqual(edges.gaps, [
    { from: "2027-01-10", to: "2027-01-11" },
    { from: "2027-01-14", to: "2027-01-15" },
  ], "gaps at both ends");
  assert.equal(logic.tripCoverage(null).hotelStatus, "tbc");
  assert.equal(logic.tripCoverage({ start: "soon", end: "later" }).nights, 0);
});

test("validateTrip accepts the demo shape and rejects broken trips", () => {
  assert.deepEqual(logic.validateTrip(TRIP_STATE.trips[0]), { ok: true, errors: [] });
  assert.equal(logic.validateTrip(PARTIAL_TRIP).ok, true, "a hotel gap is valid, just flagged");
  assert.equal(logic.validateTrip({ id: "x", title: "X trip", start: "2027-01-10", end: "2027-01-09" }).ok, false);
  assert.equal(logic.validateTrip({ title: "No id", start: "2027-01-10", end: "2027-01-12" }).ok, false);
  const badStay = logic.validateTrip({ id: "x", title: "X trip", start: "2027-01-10", end: "2027-01-12", stays: [{ id: "s", name: "", checkIn: "2027-01-12", checkOut: "2027-01-10" }] });
  assert.equal(badStay.ok, false);
  assert.ok(badStay.errors.some((e) => /hotel name/.test(e)));
  assert.ok(badStay.errors.some((e) => /check-out must be after/.test(e)));
  const outside = logic.validateTrip({ id: "x", title: "X trip", start: "2027-01-10", end: "2027-01-12", stays: [{ id: "s", name: "H", checkIn: "2027-02-01", checkOut: "2027-02-03" }] });
  assert.ok(outside.errors.some((e) => /does not overlap/.test(e)));
  const badFlight = logic.validateTrip({ id: "x", title: "X trip", start: "2027-01-10", end: "2027-01-12", flights: [{ id: "f", departDate: "2027-03-01" }] });
  assert.equal(badFlight.ok, false);
  const dup = logic.validateTrip({ id: "x", title: "X trip", start: "2027-01-10", end: "2027-01-12", stays: [
    { id: "s", name: "A", checkIn: "2027-01-10", checkOut: "2027-01-11" },
    { id: "s", name: "B", checkIn: "2027-01-11", checkOut: "2027-01-12" },
  ] });
  assert.ok(dup.errors.some((e) => /Duplicate stay id/.test(e)));
});

test("trip prep derived rows follow flights and hotel coverage, never stored", () => {
  const state = { trips: [PARTIAL_TRIP], tripPrep: {} };
  const [view] = logic.tripPrepView(state, "2026-12-07");
  assert.equal(view.hotelStatus, "gap");
  assert.match(view.hotel, /Hotel Example · gap 16 Jan–19 Jan/);
  const flights = view.items.find((item) => /Flights and seats/.test(item.text));
  assert.equal(flights.done, true, "flights on the trip tick the item");
  assert.equal(flights.derived, true);
  const hotel = view.items.find((item) => item.id === "derived-hotel");
  assert.equal(hotel.done, false);
  assert.match(hotel.text, /Hotel gap 16 Jan–19 Jan/);
  assert.deepEqual(view.stays.map((s) => s.name), ["Hotel Example"]);
  assert.deepEqual(view.flights.map((f) => f.label), ["XX1", "XX2"]);
  // Stored ticks cannot contradict the bookings, and derived rows are
  // not written back into the stored list by the view.
  const stored = { trips: [PARTIAL_TRIP], tripPrep: { partial: { items: [{ id: "d1", text: "Flights and seats confirmed", done: false }] } } };
  const [storedView] = logic.tripPrepView(stored, "2026-12-07");
  assert.equal(storedView.items[0].done, true);
  assert.equal(stored.tripPrep.partial.items.length, 1, "view does not mutate stored items");
  const complete = { trips: [TRIP_STATE.trips[0]], tripPrep: {} };
  const [doneView] = logic.tripPrepView(complete, "2026-12-07");
  assert.equal(doneView.items.find((item) => item.id === "derived-hotel").done, true);
  assert.equal(doneView.hotelStatus, "booked");
});

test("needs you trip gap title names the gap and carries the trip id", () => {
  const rows = logic.needsAttention({ trips: [PARTIAL_TRIP] }, "2026-12-07");
  const row = rows.find((item) => item.source === "trip");
  assert.equal(row.title, "Partial trip: hotel gap 16 Jan–19 Jan");
  assert.equal(row.tripId, "partial");
  assert.match(row.subtitle, /2 of 5 nights covered/);
});

test("tripsView lists current and upcoming trips with coverage subtitles", () => {
  const rows = logic.tripsView({ trips: [PARTIAL_TRIP, { id: "past", title: "Past trip", start: "2026-11-01", end: "2026-11-05" }, TRIP_STATE.trips[0]] }, "2026-12-07");
  assert.deepEqual(rows.map((row) => row.id), ["demo-trip", "partial"]);
  assert.equal(rows[1].subtitle, "Hotel gap 16 Jan–19 Jan");
  assert.equal(rows[0].subtitle, "6 of 6 nights covered");
});

const ITINERARY_TRIP = {
  id: "plan-trip", title: "Plan trip", start: "2027-01-14", end: "2027-01-19",
  itinerary: [
    { id: "p4", date: "2027-01-19", time: "12:00", title: "Flight home" },
    { id: "p2", date: "2027-01-15", time: "", title: "Partner works, baby with me" },
    { id: "p1", date: "2027-01-14", time: "8:25", title: "Arrive", mapsUrl: "https://maps.example.com/hotel" },
    { id: "p3", date: "2027-01-16", time: "11:00", title: "Check out, next stay TBC" },
    { id: "bad", date: "not-a-date", title: "Dropped" },
    { id: "blank", date: "2027-01-17", title: "  " },
  ],
};

test("itinerary sorts by date then time, untimed first, invalid rows dropped", () => {
  const items = logic.tripItinerary(ITINERARY_TRIP, "2027-01-15");
  assert.deepEqual(items.map((i) => i.id), ["p1", "p2", "p3", "p4"]);
  assert.equal(items[0].time, "08:25");
  assert.equal(items[0].past, true);
  assert.equal(items[1].isToday, true);
  assert.equal(items[1].time, "");
  assert.deepEqual(logic.tripItinerary({}, "2027-01-15"), []);
  assert.deepEqual(logic.itineraryByDay({}, "2027-01-15"), []);
});

test("itinerary card slice: next three before, today+tomorrow during, none after", () => {
  assert.deepEqual(logic.itineraryCardItems(ITINERARY_TRIP, "2027-01-10").map((i) => i.id), ["p1", "p2", "p3"]);
  assert.deepEqual(logic.itineraryCardItems(ITINERARY_TRIP, "2027-01-14").map((i) => i.id), ["p1", "p2"]);
  assert.deepEqual(logic.itineraryCardItems(ITINERARY_TRIP, "2027-01-17"), []);
  assert.deepEqual(logic.itineraryCardItems(ITINERARY_TRIP, "2027-01-20"), []);
  const view = logic.tripCardView({ trips: [ITINERARY_TRIP] }, "2027-01-14");
  assert.deepEqual(view.itinerary.map((i) => i.id), ["p1", "p2"], "itinerary alone shows the card");
  const groups = logic.itineraryByDay(ITINERARY_TRIP, "2027-01-15");
  assert.deepEqual(groups.map((g) => [g.date, g.past, g.isToday]), [
    ["2027-01-14", true, false], ["2027-01-15", false, true], ["2027-01-16", false, false], ["2027-01-19", false, false],
  ]);
  const rows = logic.tripsView({ trips: [ITINERARY_TRIP] }, "2027-01-10");
  assert.equal(rows[0].itineraryCount, 4);
  assert.equal(rows[0].itinerary.length, 4);
});

test("validateTrip checks itinerary dates, times, links and duplicate ids", () => {
  assert.equal(logic.validateTrip(ITINERARY_TRIP).ok, false, "fixture has invalid rows");
  const clean = { ...ITINERARY_TRIP, itinerary: ITINERARY_TRIP.itinerary.slice(0, 4) };
  assert.deepEqual(logic.validateTrip(clean), { ok: true, errors: [] });
  const outside = logic.validateTrip({ ...clean, itinerary: [{ id: "x", date: "2027-01-20", title: "Too late" }] });
  assert.ok(outside.errors.some((e) => /outside the trip dates/.test(e)));
  const badTime = logic.validateTrip({ ...clean, itinerary: [{ id: "x", date: "2027-01-15", time: "25:00", title: "Nope" }] });
  assert.ok(badTime.errors.some((e) => /time must be HH:MM/.test(e)));
  const badLink = logic.validateTrip({ ...clean, itinerary: [{ id: "x", date: "2027-01-15", title: "Nope", mapsUrl: "javascript:alert(1)" }] });
  assert.ok(badLink.errors.some((e) => /map link/.test(e)));
  const dup = logic.validateTrip({ ...clean, itinerary: [
    { id: "x", date: "2027-01-15", title: "A" }, { id: "x", date: "2027-01-16", title: "B" },
  ] });
  assert.ok(dup.errors.some((e) => /Duplicate itinerary id/.test(e)));
  assert.equal(logic.validateTrip({ ...clean, itinerary: "soon" }).ok, false);
});

test("trip editor is wired with no booking-ref field in the stay/flight forms", () => {
  const src = fs.readFileSync(path.join(__dirname, "script.js"), "utf8");
  assert.match(src, /data-add="tripstay"/);
  assert.match(src, /data-add="tripflight"/);
  assert.match(src, /data-add="tripplan"/);
  assert.match(src, /data-edit="tripplan"/);
  assert.match(src, /"itinerary"/);
  assert.match(src, /applyTripEdit/);
  assert.match(src, /validateTrip\(candidate\)/);
  const editor = src.slice(src.indexOf('} else if (mode === "tripstay"'), src.indexOf('mode === "doc"'));
  assert.equal(editor.includes('field("bookingRef"'), false, "refs are not typed into the editor");
});

const ROSTER_STATE = {
  recurring: [
    { id: "childcare-dropoff", title: "Childcare drop-off", rruleNote: "Weekday mornings" },
    { id: "clinic-mon-wed-2026", title: "Clinic at Inspire Medical", where: "Inspire Medical", rruleNote: "Mondays and Wednesdays", notes: "Lina taxi", start: "2026-11-01", end: "2027-01-31" },
  ],
  roster: {
    syncedAt: "2026-12-07T01:00:00.000Z",
    source: "Inspire Medical Doctor calendar",
    from: "2026-12-07",
    to: "2027-04-06",
    days: [
      { date: "2026-12-12", kind: "cover" },
      { date: "2026-12-13", kind: "cover" },
      { date: "2026-12-14", kind: "clinic" },
      { date: "2026-12-16", kind: "clinic" },
      { date: "2026-12-17", kind: "cover" },
      { date: "2026-12-21", kind: "clinic" },
      { date: "2026-12-23", kind: "overseas" },
    ],
  },
  trips: [],
};
const rosterTitles = (state, iso, today) =>
  logic.eventsOn(state, iso, [], today || "2026-12-07").map((e) => e.title);

test("roster clinic replaces rotation recurring, no double clinic", () => {
  const titles = rosterTitles(ROSTER_STATE, "2026-12-14");
  assert.equal(titles.filter((t) => /clinic/i.test(t)).length, 1);
  assert.ok(titles.includes("Clinic at Inspire Medical"));
  const [clinic] = logic.eventsOn(ROSTER_STATE, "2026-12-14", [], "2026-12-07").filter((e) => e.kind === "clinic");
  assert.equal(clinic.source, "roster");
  assert.equal(clinic.subtitle, "Lina taxi");
});

test("roster cover shows standby, never clinic; no-entry day shows neither", () => {
  // Sun 13 Dec 2026 is WL COVER, and Mon 14/Wed 16 are clinic.
  assert.deepEqual(rosterTitles(ROSTER_STATE, "2026-12-13"), ["On cover standby (Inspire)"]);
  assert.ok(rosterTitles(ROSTER_STATE, "2026-12-17").includes("On cover standby (Inspire)"));
  assert.equal(rosterTitles(ROSTER_STATE, "2026-12-17").some((t) => /clinic at/i.test(t)), false);
  // Wed 9 Dec: rotation would say clinic, fresh roster with no WL
  // entry is authoritative — no clinic.
  assert.equal(rosterTitles(ROSTER_STATE, "2026-12-09").some((t) => /clinic|cover/i.test(t)), false);
});

test("roster overseas shows no clinic or cover event", () => {
  assert.equal(rosterTitles(ROSTER_STATE, "2026-12-23").some((t) => /clinic|cover|overseas/i.test(t)), false);
});

test("stale or out-of-range roster falls back to rotation recurring", () => {
  // Synced 7 Dec, viewed 11 Dec: four days old, stale.
  assert.equal(logic.rosterFresh(ROSTER_STATE, "2026-12-11", "2026-12-14"), false);
  assert.ok(rosterTitles(ROSTER_STATE, "2026-12-14", "2026-12-11").includes("Clinic at Inspire Medical"));
  const [fallback] = logic.eventsOn(ROSTER_STATE, "2026-12-14", [], "2026-12-11").filter((e) => e.kind === "clinic");
  assert.equal(fallback.source, "recurring");
  // Cover day under stale roster: rotation has no Sunday clinic.
  assert.deepEqual(rosterTitles(ROSTER_STATE, "2026-12-13", "2026-12-11"), []);
  // Out of range (before from): rotation applies.
  assert.equal(logic.rosterFresh(ROSTER_STATE, "2026-12-07", "2026-12-02"), false);
  assert.ok(rosterTitles(ROSTER_STATE, "2026-12-02").includes("Clinic at Inspire Medical"));
  // Absent roster: rotation exactly as before.
  const noRoster = { recurring: ROSTER_STATE.recurring, trips: [] };
  assert.ok(rosterTitles(noRoster, "2026-12-14").includes("Clinic at Inspire Medical"));
  assert.deepEqual(rosterTitles(noRoster, "2026-12-13"), []);
});

test("mid-trip suppression applies to roster clinic and cover", () => {
  const away = {
    ...ROSTER_STATE,
    trips: [{ id: "t", title: "Trip", start: "2026-12-13", end: "2026-12-17" }],
  };
  // 14 Dec clinic and 17 Dec cover are mid-trip: neither shows.
  assert.equal(rosterTitles(away, "2026-12-14").some((t) => /clinic|cover/i.test(t)), false);
  assert.equal(rosterTitles(away, "2026-12-17").some((t) => /clinic|cover/i.test(t)), false);
});

test("needs you flags a stale clinic roster sync once", () => {
  const fresh = logic.needsAttention(ROSTER_STATE, "2026-12-10");
  assert.equal(fresh.some((i) => i.id === "sync-stale-roster"), false);
  const stale = logic.needsAttention(ROSTER_STATE, "2026-12-12");
  const rows = stale.filter((i) => i.id === "sync-stale-roster");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].title, "Clinic roster sync is stale");
  assert.equal(rows[0].daysOverdue, 2);
});

test("roster helpers validate kinds, dedupe and count", () => {
  const messy = {
    roster: {
      syncedAt: "2026-12-07T01:00:00.000Z",
      from: "2026-12-07",
      to: "2027-04-06",
      days: [
        { date: "2026-12-14", kind: "clinic" },
        { date: "2026-12-14", kind: "clinic" },
        { date: "2026-12-15", kind: "locum" },
        { date: "not-a-date", kind: "clinic" },
        { date: "2026-12-13", kind: "cover" },
      ],
    },
  };
  assert.deepEqual(logic.rosterOn(messy, "2026-12-14"), { date: "2026-12-14", kind: "clinic" });
  assert.equal(logic.rosterOn(messy, "2026-12-15"), null);
  const view = logic.rosterView(messy, "2026-12-07");
  assert.deepEqual(view.counts, { clinic: 1, cover: 1, overseas: 0 });
  assert.equal(view.fresh, true);
  assert.equal(logic.rosterView({ roster: null }, "2026-12-07"), null);
});


// ---- PR #8: month-end auto-tick, restock loop, login readiness -----------

test("reclaim auto-ticks only on one unambiguous labelled transfer in the window", () => {
  const evidence = {
    id: "r1", date: "2026-12-03", amount: 350.35, category: "Transfer",
    note: "Joint account reclaim for November, auto-logged from email",
  };
  const withEvidence = { excludedExpenses: [...AUTO.excludedExpenses, evidence] };
  const view = logic.moneyChecklistView(withEvidence, {}, "2026-12-06", "last");
  assert.equal(view.steps[1].done, true);
  assert.equal(view.steps[1].autoDone, true);
  assert.match(view.steps[1].detail, /from the log/);
  assert.equal(view.steps[0].done, false, "pay never auto-ticks: bill payments are not in the log");
  assert.equal(view.steps[0].autoDone, false);

  // Evidence in the personal rows counts too (no exclusion rule case).
  const personal = logic.moneyChecklistView(AUTO, {}, "2026-12-06", "last", undefined, { expenses: [evidence] });
  assert.equal(personal.steps[1].autoDone, true);

  // Near-miss amount, unlabelled transfer, and wrong-month date do not tick.
  for (const row of [
    { ...evidence, id: "x1", amount: 340 },
    { ...evidence, id: "x2", note: "Funds transfer, auto-logged from email" },
    { ...evidence, id: "x3", date: "2026-11-10" },
    { ...evidence, id: "x4", date: "2027-03-01" },
    { ...evidence, id: "x5", type: "combined" },
  ]) {
    const miss = logic.moneyChecklistView({ excludedExpenses: [...AUTO.excludedExpenses, row] }, {}, "2026-12-06", "last");
    assert.equal(miss.steps[1].done, false, row.id);
    assert.equal(miss.steps[1].autoDone, false, row.id);
  }

  // Two matching rows is ambiguity, not proof.
  const ambiguous = logic.moneyChecklistView(
    { excludedExpenses: [...AUTO.excludedExpenses, evidence, { ...evidence, id: "r2", date: "2026-12-04" }] },
    {}, "2026-12-06", "last"
  );
  assert.equal(ambiguous.steps[1].done, false);

  // A hand tick wins and is not marked derived.
  const hub = { moneyChecklist: { months: { "2026-11": { reclaim: true } }, settledIds: [] } };
  const hand = logic.moneyChecklistView(withEvidence, hub, "2026-12-06", "last");
  assert.equal(hand.steps[1].done, true);
  assert.equal(hand.steps[1].autoDone, false);
});

test("restock chips are the household top movers and dedupe against open items", () => {
  assert.deepEqual(logic.RESTOCK_ITEMS, [
    "Tissue carton",
    "Baby wipes (blue anti-bacterial)",
    "Diapers — Anya M",
    "Kitchen towel",
    "Bin liners",
    "Baby laundry detergent",
    "Dishwasher packs",
    "Toothpaste",
  ]);
  const items = [{ id: "a", text: "kitchen towel", done: false }];
  assert.equal(logic.hasOpenListItem(items, "Kitchen towel"), true);
  assert.equal(logic.hasOpenListItem(items, "Bin liners"), false);
});

test("bought shopping items clear from display after a week; legacy done items clear too", () => {
  const items = [
    { id: "open", text: "Milk", done: false },
    { id: "recent", text: "Eggs", done: true, doneAt: "2026-12-05" },
    { id: "edge", text: "Rice", done: true, doneAt: "2026-11-30" },
    { id: "old", text: "Soap", done: true, doneAt: "2026-11-29" },
    { id: "legacy", text: "Household restock before Japan", done: true },
  ];
  assert.deepEqual(
    logic.visibleListItems(items, "2026-12-07").map((item) => item.id),
    ["open", "recent", "edge"]
  );
  assert.deepEqual(logic.visibleListItems(null, "2026-12-07"), []);
});

test("a new account is never seeded a blank hub", () => {
  const src = fs.readFileSync(path.join(__dirname, "script.js"), "utf8");
  assert.equal(src.includes("confirmNoFamilyHubRow"), false);
  assert.match(src, /showNotAddedGate/);
  assert.match(src, /Not added yet/);
  assert.equal(/pushStateNow\("familyhub", state\)/.test(src), false, "no seed write on boot");
  const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  assert.match(html, /Ask Wei Liang to add you/);
});

test("saves are conditional on updated_at with one re-apply retry", () => {
  const src = fs.readFileSync(path.join(__dirname, "script.js"), "utf8");
  assert.match(src, /pushFamilyHub/);
  assert.match(src, /\.eq\("updated_at", expectedUpdatedAt\)/);
  assert.match(src, /attempt < 2/);
  assert.match(src, /changed on another device/);
});

// ---- Full calendar schedule sync (WL, plus ZL once shared) ---------------

const SCHEDULE_STATE = {
  recurring: [
    { id: "clinic-mon-wed-2026", title: "Clinic at Inspire Medical", rruleNote: "Mondays and Wednesdays", start: "2026-11-01", end: "2027-01-31" },
  ],
  roster: {
    syncedAt: "2026-12-08T01:00:00.000Z",
    from: "2026-12-08",
    to: "2027-04-06",
    days: [
      { date: "2026-12-14", kind: "clinic" },
      { date: "2026-12-17", kind: "cover" },
    ],
  },
  schedule: {
    syncedAt: "2026-12-08T01:00:00.000Z",
    from: "2026-12-08",
    to: "2027-02-06",
    days: [
      { date: "2026-12-14", blocks: [
        { owner: "WL", kind: "clinic", title: "INSPIRE MEDICAL", start: "09:00", end: "19:00" },
        { owner: "WL", kind: "telemed", title: "WC TM 2pm-6pm", start: "14:00", end: "18:00" },
      ] },
      { date: "2026-12-17", blocks: [
        { owner: "WL", kind: "cover", title: "INSPIRE COVER", start: null, end: null, allDay: true },
      ] },
      { date: "2026-12-19", blocks: [
        { owner: "WL", kind: "out", title: "Badminton - Example Hall", start: "08:00", end: "10:00" },
        { owner: "WL", kind: "out", title: "Alex Lunch", start: "12:00", end: "13:30" },
        { owner: "ZL", kind: "work", title: "Example meeting", start: "09:00", end: "17:00" },
      ] },
      { date: "2026-12-20", blocks: [
        { owner: "WL", kind: "out", title: "Sam lunch", start: "12:00", end: "13:00" },
        { owner: "WL", kind: "out", title: "Christmas open house - Alex", start: "19:30", end: "22:00" },
      ] },
    ],
  },
  trips: [],
};
const scheduleEvents = (state, iso, extras, today) =>
  logic.eventsOn(state, iso, extras || [], today || "2026-12-08").filter((e) => e.source === "schedule");

test("schedule titles are tagged, never excluded", () => {
  const cases = [
    ["Parkway Shenton Telemed", "telemed"],
    ["FHG TM 8am-1pm", "telemed"],
    ["WC TM 2pm-6pm", "telemed"],
    ["Telemedicine session", "telemed"],
    ["INSPIRE MEDICAL", "clinic"],
    ["INSPIRE COVER", "cover"],
    ["Inspire Cover", "cover"],
    ["Clinic meeting", "work"],
    ["MOB MANNING", "work"],
    ["Badminton - Example Hall", "out"],
    ["Christmas open house - Alex", "out"],
    ["Alex birthday party", "out"],
    ["Alex Lunch", "out"],
    ["Sam dinner", "out"],
    ["Family lunch", "family"],
    ["Play date at the park", "family"],
    ["O&G Appointment - NO WORK", "family"],
    ["Dr Example", "other"],
    ["Flight to Example City", "other"],
  ];
  for (const [title, kind] of cases) assert.equal(logic.tagScheduleTitle(title), kind, title);
});

test("schedule titles strip refs and phone numbers, keep flight numbers", () => {
  assert.equal(logic.stripScheduleTitle("Dinner ref ABC123XYZ"), "Dinner");
  assert.equal(logic.stripScheduleTitle("Hotel booking code: XYZ7890"), "Hotel");
  assert.equal(logic.stripScheduleTitle("Call Alex 9123 4567"), "Call Alex");
  assert.equal(logic.stripScheduleTitle("Call Alex +65 9123 4567"), "Call Alex");
  assert.equal(logic.stripScheduleTitle("Flight SQ620 to Example City"), "Flight SQ620 to Example City");
  assert.equal(logic.stripScheduleTitle("Badminton - Example Hall"), "Badminton - Example Hall");
  assert.equal(logic.stripScheduleTitle("WC TM 8am-1pm"), "WC TM 8am-1pm");
  // Regression (10 Dec 2026): keyword must be a whole word — "ref"
  // inside "refractive" is not a booking ref.
  assert.equal(logic.stripScheduleTitle("PM refractive retreat & dinner"), "PM refractive retreat & dinner");
  assert.equal(logic.stripScheduleTitle("Refractive surgery talk"), "Refractive surgery talk");
  assert.equal(logic.stripScheduleTitle("Coder meetup"), "Coder meetup");
  assert.equal(logic.stripScheduleTitle("Dinner Ref: ABC123"), "Dinner");
  assert.equal(logic.stripScheduleTitle("Hotel booking ref XYZ789"), "Hotel");
  assert.equal(logic.stripScheduleTitle("Flight confirmation code: QW12ER"), "Flight");
});

test("schedule blocks show in the agenda with owner and times", () => {
  const sat = scheduleEvents(SCHEDULE_STATE, "2026-12-19");
  assert.deepEqual(sat.map((e) => e.title), ["Badminton - Example Hall", "Example meeting", "Alex Lunch"]);
  assert.equal(sat[0].owner, "WL");
  assert.equal(sat[0].subtitle, "08:00–10:00 · Out");
  assert.equal(sat[1].owner, "ZL");
  const sun = scheduleEvents(SCHEDULE_STATE, "2026-12-20");
  assert.deepEqual(sun.map((e) => e.title), ["Sam lunch", "Christmas open house - Alex"]);
  // Missing owner defaults to WL; cancelled blocks never show.
  const messy = { trips: [], schedule: { syncedAt: "2026-12-08T01:00:00.000Z", from: "2026-12-08", to: "2027-02-06", days: [
    { date: "2026-12-19", blocks: [
      { title: "Alex Lunch", start: "12:00", end: "13:00" },
      { title: "Alex Lunch", start: "12:00", end: "13:00" },
      { title: "Cancelled thing", start: "15:00", end: "16:00", status: "cancelled" },
    ] },
  ] } };
  const blocks = logic.scheduleBlocksOn(messy, "2026-12-19");
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].owner, "WL");
  assert.equal(blocks[0].kind, "out");
});

test("schedule clinic/cover copies never double the roster or rotation", () => {
  const mon = logic.eventsOn(SCHEDULE_STATE, "2026-12-14", [], "2026-12-08");
  assert.equal(mon.filter((e) => e.kind === "clinic").length, 1);
  assert.equal(mon.find((e) => e.kind === "clinic").source, "roster");
  assert.ok(mon.some((e) => e.title === "WC TM 2pm-6pm"), "telemed still shows");
  const thu = logic.eventsOn(SCHEDULE_STATE, "2026-12-17", [], "2026-12-08");
  assert.equal(thu.filter((e) => e.kind === "cover").length, 1);
  assert.equal(thu.find((e) => e.kind === "cover").source, "roster");
  // No roster: rotation clinic listed, schedule clinic copy suppressed.
  const noRoster = { ...SCHEDULE_STATE, roster: null };
  const fallback = logic.eventsOn(noRoster, "2026-12-14", [], "2026-12-08");
  assert.equal(fallback.filter((e) => e.kind === "clinic").length, 1);
  assert.equal(fallback.find((e) => e.kind === "clinic").source, "recurring");
});

test("schedule blocks dedupe against Family calendar events that day", () => {
  const family = [{ date: "2026-12-19", title: "Alex lunch", start: "12:00", end: "13:30" }];
  const titles = scheduleEvents(SCHEDULE_STATE, "2026-12-19", family).map((e) => e.title);
  assert.equal(titles.includes("Alex Lunch"), false);
  assert.ok(titles.includes("Badminton - Example Hall"));
  assert.equal(logic.scheduleTitlesSimilar("Family Christmas lunch", "Christmas lunch"), true);
  assert.equal(logic.scheduleTitlesSimilar("Alex Lunch", "Sam lunch"), false);
  // Same event on both owners' calendars shows once.
  const both = { trips: [], schedule: { syncedAt: "2026-12-08T01:00:00.000Z", from: "2026-12-08", to: "2027-02-06", days: [
    { date: "2026-12-19", blocks: [
      { owner: "WL", title: "Alex Lunch", start: "12:00", end: "13:00" },
      { owner: "ZL", title: "Alex Lunch", start: "12:00", end: "13:00" },
    ] },
  ] } };
  assert.equal(scheduleEvents(both, "2026-12-19").length, 1);
});

test("off day: no WL work, out blocks and ZL work do not cancel it", () => {
  // Sat 19 Dec: badminton + lunch out, ZL at work — still his off day.
  assert.equal(logic.isOffDay(SCHEDULE_STATE, "2026-12-19", "2026-12-08"), true);
  assert.equal(logic.isOffDay(SCHEDULE_STATE, "2026-12-20", "2026-12-08"), true);
  // Clinic + telemed Monday, cover Thursday: not off.
  assert.equal(logic.isOffDay(SCHEDULE_STATE, "2026-12-14", "2026-12-08"), false);
  assert.equal(logic.isOffDay(SCHEDULE_STATE, "2026-12-17", "2026-12-08"), false);
  // Stale schedule, out-of-range date, and trip days are never "off".
  assert.equal(logic.isOffDay(SCHEDULE_STATE, "2026-12-19", "2026-12-12"), false);
  assert.equal(logic.isOffDay(SCHEDULE_STATE, "2027-03-01", "2026-12-08"), false);
  const away = { ...SCHEDULE_STATE, trips: [{ id: "t", title: "Example trip", start: "2026-12-19", end: "2026-12-21" }] };
  assert.equal(logic.isOffDay(away, "2026-12-20", "2026-12-08"), false);
  assert.equal(logic.isOffDay({ trips: [] }, "2026-12-19", "2026-12-08"), false);
});

test("needs you flags stale calendar sync and telemed during a trip", () => {
  const fresh = logic.needsAttention(SCHEDULE_STATE, "2026-12-11");
  assert.equal(fresh.some((i) => i.id === "sync-stale-schedule"), false);
  const stale = logic.needsAttention(SCHEDULE_STATE, "2026-12-12");
  const rows = stale.filter((i) => i.id === "sync-stale-schedule");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].title, "Calendar sync is stale");

  const clash = {
    ...SCHEDULE_STATE,
    trips: [{ id: "t", title: "Example trip", start: "2026-12-13", end: "2026-12-15" }],
  };
  const flags = logic.needsAttention(clash, "2026-12-08").filter((i) => i.source === "schedule");
  assert.equal(flags.length, 1);
  assert.equal(flags[0].title, "Telemedicine scheduled during Example trip");
  // The telemed block itself stays visible in the agenda mid-trip,
  // while an out block mid-trip is suppressed.
  const midTrip = {
    ...SCHEDULE_STATE,
    trips: [{ id: "t", title: "Example trip", start: "2026-12-18", end: "2026-12-21" }],
  };
  const titles = scheduleEvents(midTrip, "2026-12-19").map((e) => e.title);
  assert.equal(titles.includes("Badminton - Example Hall"), false);
  assert.ok(titles.includes("Example meeting"), "ZL blocks are not suppressed");
});

test("schedule view reports owners; zero ZL blocks is graceful", () => {
  const view = logic.scheduleView(SCHEDULE_STATE, "2026-12-08");
  assert.deepEqual(view.owners, ["WL", "ZL"]);
  assert.equal(view.fresh, true);
  const wlOnly = { schedule: { syncedAt: "2026-12-08T01:00:00.000Z", from: "2026-12-08", to: "2027-02-06", days: [
    { date: "2026-12-19", blocks: [{ title: "Alex Lunch", start: "12:00", end: "13:00" }] },
  ] } };
  assert.deepEqual(logic.scheduleView(wlOnly, "2026-12-08").owners, ["WL"]);
  assert.equal(logic.scheduleView({ schedule: null }, "2026-12-08"), null);
  assert.equal(seed.schedule, null);
  const src = fs.readFileSync(path.join(__dirname, "script.js"), "utf8");
  assert.match(src, /owner-wl/);
  assert.match(src, /Off day/);
});

test("GIRO/MediSave insurance never flags overdue; manual still does", () => {
  const state = {
    insurance: { asOf: "2026-12-08", policies: [
      { person: "Anya", name: "Example rider", payment: "GIRO", frequency: "monthly", nextDue: "2026-12-04", status: "active" },
      { person: "Anya", name: "Example shield", payment: "MediSave · GIRO", frequency: "yearly", nextDue: "2026-11-01", status: "active" },
      { person: "Anya", name: "Example manual", payment: "AMEX", frequency: "yearly", nextDue: "2026-12-04", status: "active" },
      { person: "Anya", name: "Example unknown", payment: "", frequency: "monthly", nextDue: "2026-12-01", status: "active" },
      { person: "Anya", name: "Example method", paymentMethod: "giro", frequency: "monthly", nextDue: "2026-12-04", status: "active" },
    ] },
  };
  const flags = logic.needsAttention(state, "2026-12-08").filter((i) => i.source === "insurance");
  assert.deepEqual(flags.map((i) => i.title).sort(), [
    "Anya · Example manual",
    "Anya · Example unknown",
  ]);
});

test("auto-paid insurance nextDue rolls forward by frequency", () => {
  const monthly = { autoPayment: true, frequency: "monthly", nextDue: "2026-12-04" };
  assert.equal(logic.effectiveInsuranceDue(monthly, "2026-12-08"), "2027-01-04");
  const yearly = { autoPayment: true, frequency: "yearly", nextDue: "2026-11-01" };
  assert.equal(logic.effectiveInsuranceDue(yearly, "2026-12-08"), "2027-11-01");
  const noFreq = { autoPayment: true, frequency: "", nextDue: "2026-10-15" };
  assert.equal(logic.effectiveInsuranceDue(noFreq, "2026-12-08"), "2026-12-15");
  const manual = { autoPayment: false, frequency: "monthly", nextDue: "2026-12-04" };
  assert.equal(logic.effectiveInsuranceDue(manual, "2026-12-08"), "2026-12-04");
  // Reminders show the rolled date, labelled auto, not the stale one.
  const reminders = logic.insuranceReminders(
    { policies: [{ person: "Wei Liang", name: "Example rider", category: "Health", payment: "GIRO", frequency: "monthly", nextDue: "2026-12-04", status: "active" }] },
    "2026-12-08", 60
  );
  assert.equal(reminders.length, 1);
  assert.equal(reminders[0].date, "2027-01-04");
  assert.match(reminders[0].subtitle, /GIRO · auto/);
});

test("net worth staleness uses syncedAt, monthly threshold without it", () => {
  const fresh = { netWorth: { asOf: "2026-12-01", syncedAt: "2026-12-07T21:00:00.000Z", total: 1 } };
  assert.equal(logic.needsAttention(fresh, "2026-12-08").filter((i) => i.id === "sync-stale-netWorth").length, 0);
  const monthlyOnly = { netWorth: { asOf: "2026-12-01", total: 1 } };
  assert.equal(logic.needsAttention(monthlyOnly, "2026-12-08").filter((i) => i.id === "sync-stale-netWorth").length, 0);
  const trulyStale = { netWorth: { asOf: "2026-10-01", total: 1 } };
  assert.equal(logic.needsAttention(trulyStale, "2026-12-08").filter((i) => i.id === "sync-stale-netWorth").length, 1);
  const deadSync = { netWorth: { asOf: "2026-12-01", syncedAt: "2026-11-20T21:00:00.000Z", total: 1 } };
  assert.equal(logic.needsAttention(deadSync, "2026-12-08").filter((i) => i.id === "sync-stale-netWorth").length, 1);
});

test("net worth earmarked funds and movement view, missing data hides rows", () => {
  const view = logic.netWorthView({
    asOf: "2026-12-01", total: 1000, byPerson: [{ name: "Joint", amount: 100 }],
    earmarked: { childInvestment: 20, pregnancyFund: 9, stupidFund: 1, travel: 18, miscFund: 8, jointTotal: 56, bucketList: 95 },
    movement: { amount: -25.5, vsMonth: "2026-11-01" },
  }, "2026-12-08");
  // Bucket List is personal money: even when state still carries it,
  // it never renders in the Family Hub.
  assert.deepEqual(view.earmarked.map((r) => r.label),
    ["Child Investment", "Pregnancy Fund", "Stupid Fund", "Travel", "Misc Fund", "Joint Total"]);
  assert.equal(view.earmarked.some((r) => r.key === "bucketList"), false);
  assert.equal(view.movement.amount, -25.5);
  assert.equal(view.movement.down, true);
  assert.equal(view.movement.up, false);
  const up = logic.netWorthView({ total: 1, movement: { amount: 3, vsMonth: "2026-11-01" } }, "2026-12-08");
  assert.equal(up.movement.up, true);
  assert.deepEqual(up.earmarked, []);
  const bare = logic.netWorthView({ total: 1, earmarked: { travel: null, bucketList: "x" } }, "2026-12-08");
  assert.deepEqual(bare.earmarked, []);
  assert.equal(bare.movement, null);
});

test("category planned vs actual: over, under, unplanned vs buffer, missing plan", () => {
  const planned = { asOf: "2026-12-08", food: 100, transport: 50, bills: 30, housekeeping: 20, buffer: 40 };
  const view = logic.plannedVsActual(
    [{ name: "Food", amount: 130 }, { name: "Transport", amount: 40 }, { name: "Shopping", amount: 55 }, { name: "Health", amount: 10 }],
    planned
  );
  assert.equal(view.available, true);
  const food = view.rows.find((r) => r.name === "Food");
  assert.equal(food.planned, 100);
  assert.equal(food.diff, 30);
  assert.equal(food.over, true);
  const transport = view.rows.find((r) => r.name === "Transport");
  assert.equal(transport.diff, -10);
  assert.equal(transport.over, false);
  // Planned categories with no spend still appear at zero.
  assert.equal(view.rows.find((r) => r.name === "Bills").amount, 0);
  assert.equal(view.rows.find((r) => r.name === "Housekeeping").diff, -20);
  assert.equal(view.unplanned.total, 65);
  assert.equal(view.unplanned.diff, 25);
  assert.equal(view.unplanned.over, true);
  const missing = logic.plannedVsActual([{ name: "Food", amount: 10 }], null);
  assert.equal(missing.available, false);
  assert.equal(missing.rows[0].planned, undefined);
  const empty = logic.plannedVsActual([{ name: "Food", amount: 10 }], {});
  assert.equal(empty.available, false);
});

test("reclaim v2: split labelled transfers sum to auto-tick, partial shows remaining", () => {
  const part = (id, date, amount) => ({
    id, date, amount, category: "Transfer",
    note: "Joint account reclaim instalment, auto-logged from email",
  });
  const split = logic.moneyChecklistView(
    { excludedExpenses: [...AUTO.excludedExpenses, part("s1", "2026-12-03", 200), part("s2", "2026-12-05", 150.35)] },
    {}, "2026-12-06", "last"
  );
  assert.equal(split.steps[1].done, true);
  assert.equal(split.steps[1].autoDone, true);
  assert.match(split.steps[1].detail, /reclaimed, from the log/);
  assert.match(split.steps[1].detail, /3 Dec, 5 Dec/);
  assert.equal(split.steps[1].remaining, 0);

  const partial = logic.moneyChecklistView(
    { excludedExpenses: [...AUTO.excludedExpenses, part("s1", "2026-12-03", 200)] },
    {}, "2026-12-06", "last"
  );
  assert.equal(partial.steps[1].done, false);
  assert.equal(partial.steps[1].autoDone, false);
  assert.equal(partial.steps[1].reclaimed, 200);
  assert.equal(partial.steps[1].remaining, 150.35);
  assert.match(partial.steps[1].detail, /left/);

  // Same row in both logs counts once, not twice.
  const dup = part("s1", "2026-12-03", 350.35);
  const both = logic.moneyChecklistView(
    { excludedExpenses: [...AUTO.excludedExpenses, dup] },
    {}, "2026-12-06", "last", undefined, { expenses: [dup] }
  );
  assert.equal(both.steps[1].autoDone, true);
  assert.equal(both.steps[1].reclaimed, 350.35);
});

test("month-end checklist rolls Dec to Jan and stale unticked steps flag in Needs-you", () => {
  assert.equal(logic.moneyChecklistView(AUTO, {}, "2027-01-01", "last").month, "2026-12");
  assert.equal(logic.moneyChecklistView(AUTO, {}, "2027-01-01", "current").month, "2027-01");
  assert.equal(logic.moneyChecklistView(AUTO, {}, "2026-12-31", "current").month, "2026-12");

  const money = { autoState: AUTO, expensesState: null, cards: [] };
  // 2 Dec: inside the 3-day grace, no flag. Current month never flags.
  assert.equal(logic.needsAttention({}, "2026-12-02", 8, money).filter((i) => i.source === "moneyChecklist").length, 0);
  // 3 Dec (month-end +3): both steps unticked, both flag, reclaim amount shown, first in list.
  const staleAll = logic.needsAttention({}, "2026-12-03", 8, money);
  const stale = staleAll.filter((i) => i.source === "moneyChecklist");
  assert.equal(staleAll[0].source, "moneyChecklist");
  assert.equal(stale.find((i) => i.id.endsWith("reclaim")).amount, 350.35);
  assert.match(stale.find((i) => i.id.endsWith("reclaim")).subtitle, /350\.35/);
  assert.deepEqual(stale.map((i) => i.id).sort(), ["month-end-2026-11-pay", "month-end-2026-11-reclaim"]);
  // Ticked steps do not flag; no money context never flags.
  const hub = { moneyChecklist: { months: { "2026-11": { pay: true, reclaim: true } }, settledIds: [] } };
  assert.equal(logic.needsAttention(hub, "2026-12-03", 8, money).filter((i) => i.source === "moneyChecklist").length, 0);
  assert.equal(logic.needsAttention({}, "2026-12-03").filter((i) => i.source === "moneyChecklist").length, 0);
});

test("bills/needs-you: adult insurance and cancelled items excluded, child policy stays", () => {
  const hub = {
    keyDates: [
      { id: "grok", title: "Grok Bot Premium ends (cancelled)", date: "2026-12-13", kind: "subscription" },
      { id: "old-sub", title: "Example subscription", date: "2026-12-01", kind: "subscription", status: "cancelled" },
    ],
    insurance: { asOf: "2026-12-08", policies: [
      { person: "Wei Liang", name: "Example cancer cover", category: "Health", frequency: "monthly", payment: "AMEX", nextDue: "2026-12-21", status: "active" },
      { person: "Zhen Ling", name: "Example overdue cover", category: "Health", frequency: "monthly", payment: "AMEX", nextDue: "2026-12-01", status: "active" },
      { person: "Anya", name: "Example hospitalisation", category: "Health", frequency: "yearly", payment: "GIRO", nextDue: "2026-12-29", status: "active" },
      { person: "Anna", name: "Example future cover", category: "Health", frequency: "yearly", payment: "AMEX", nextDue: "2026-12-01", status: "active" },
    ] },
    recurring: [
      { id: "geneco-monthly", title: "Geneco electricity", rruleNote: "Monthly", kind: "bill" },
      { id: "simba-monthly", title: "Simba mobile", rruleNote: "Monthly", kind: "bill" },
    ],
    trips: [],
  };
  const bills = logic.summarizeMoney({ expenses: [] }, { excludedExpenses: [] }, "2026-12-08", hub).bills;
  const titles = bills.map((bill) => bill.title);
  assert.ok(titles.some((t) => /Anya/.test(t)), "Anya policy in bills");
  assert.equal(titles.some((t) => /Wei Liang|Zhen Ling/.test(t)), false, "adult policies not in bills");
  assert.equal(titles.some((t) => /Grok|Simba/.test(t)), false, "cancelled and Simba not in bills");
  assert.ok(titles.includes("Geneco electricity"));
  const needs = logic.needsAttention(hub, "2026-12-08");
  assert.equal(needs.some((i) => /Zhen Ling|Grok|Example subscription/.test(i.title)), false, "adult/cancelled do not flag");
  assert.ok(needs.some((i) => /Anna/.test(i.title)), "child manual overdue still flags");
  // Docs insurance view keeps everyone.
  const view = logic.insuranceView(hub.insurance, "2026-12-08");
  assert.deepEqual(view.groups.map((g) => g.person), ["Wei Liang", "Zhen Ling", "Anya", "Anna"]);
});

test("milestones: age bands, migration, achieved, prompts", () => {
  const kid = {
    id: "anya", name: "Anya", bornDate: "2025-11-27",
    milestones: [
      { id: "m1", text: "Sits steadily on her own", done: true },
      { id: "m2", text: "Crawls and cruises furniture", done: true },
      { id: "m3", text: "Pulls to stand", done: true },
      { id: "m4", text: "First clear words", done: false },
      { id: "m5", text: "Walking independently", done: false },
      { id: "c1", text: "Claps hands", done: true, doneOn: "2026-12-01" },
    ],
  };
  // At 12 months + a few days: HPB 12mo band current, 15mo upcoming.
  // Legacy labels migrate via aliases but keep their stored text:
  // "First clear words" is the unticked 15mo Papa/Mama item and
  // "Walking independently" the unticked 18mo walks-well item, so
  // neither is current at 12 months.
  const view = logic.milestoneView(kid, "2026-12-09");
  const currentTexts = view.current.map((i) => i.text);
  assert.equal(currentTexts.includes("First clear words"), false, "Papa/Mama specifically is a 15mo HPB item");
  assert.equal(currentTexts.includes("Walking independently"), false, "walks well is an 18mo HPB item");
  assert.ok(currentTexts.includes("Waves bye-bye"), "unticked catalogue item appears by age");
  assert.ok(view.upcoming.map((i) => i.text).includes("First clear words"), "legacy unticked row previews in its HPB band");
  assert.equal(currentTexts.includes("Sits steadily on her own"), false, "ticked leaves main list");
  assert.ok(view.upcoming.length && view.upcoming.every((i) => i.months === 15), "next band preview only");
  // Migration: starter ticks preserved in Achieved, no invented dates.
  const achievedTexts = view.achieved.map((i) => i.text);
  for (const t of ["Sits steadily on her own", "Crawls and cruises furniture", "Pulls to stand", "Claps hands"]) {
    assert.ok(achievedTexts.includes(t), `${t} achieved`);
  }
  assert.equal(view.achieved.find((i) => i.text === "Sits steadily on her own").doneOn, null);
  assert.equal(view.achieved[0].text, "Claps hands", "dated achieved first");
  assert.equal(view.achieved[0].doneOn, "2026-12-01");
  // Younger: only reached bands current.
  const young = logic.milestoneView({ id: "k", bornDate: "2026-06-01", milestones: [] }, "2026-12-09");
  assert.ok(young.current.every((i) => i.months <= 6));
  assert.ok(young.upcoming.every((i) => i.months === 9));
  // Anna pre-birth: empty.
  const unborn = logic.milestoneView({ id: "anna", dueDate: "2027-05-10", milestones: [] }, "2026-12-09");
  assert.deepEqual(unborn, { current: [], upcoming: [], achieved: [], ageMonths: null });
  // Needs-you: no prompt within 30 days of band; prompts after, capped 2.
  const hub = { kids: [kid], keyDates: [], trips: [] };
  assert.equal(logic.needsAttention(hub, "2026-12-09").some((i) => i.source === "milestone"), false);
  const later = logic.needsAttention(hub, "2027-01-15").filter((i) => i.source === "milestone");
  assert.ok(later.length >= 1 && later.length <= 2, "capped at 2");
  assert.match(later[0].title, /^Anya: .+ yet\?$/);
  assert.equal(later[0].childId, "anya");
  // HPB catalogue: bands and counts, source line in the UI.
  assert.deepEqual(logic.MILESTONE_CATALOGUE.map((b) => b.months), [6, 9, 12, 15, 18, 24, 30, 36]);
  for (const band of logic.MILESTONE_CATALOGUE) assert.ok(band.items.length >= 4 && band.items.length <= 6);
  const script = fs.readFileSync(path.join(__dirname, "script.js"), "utf8");
  assert.match(script, /Based on HPB Child Health Booklet developmental checklists \(90% of Singapore children by this age\)/);
});

test("Trips tab: nav order, Kids has no trip section, home/calendar link through", () => {
  const src = fs.readFileSync(path.join(__dirname, "script.js"), "utf8");
  const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  const nav = [...html.matchAll(/data-tab="([a-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(nav, ["home", "calendar", "trips", "money", "anya", "docs"]);
  assert.match(html, /<span>Trips<\/span>/);
  assert.match(src, /const TABS = \["home", "calendar", "trips", "money", "anya", "docs"\]/);
  assert.match(src, /trips: renderTrips/);
  const kids = src.slice(src.indexOf("function renewalsHtml"), src.indexOf("function renderKids"));
  assert.equal(kids.includes("Trip checklist"), false);
  assert.equal(kids.includes("tripPrepView"), false);
  assert.equal(src.includes("renewalsTripsHtml"), false);
  const home = src.slice(src.indexOf("function renderHome"), src.indexOf("function tripsHtml"));
  assert.match(home, /class="hero hero-trip" data-action="goto-trips"/);
  const calendar = src.slice(src.indexOf("function renderCalendar"), src.indexOf("function familyWindowCovers"));
  assert.equal(calendar.includes("Open the Trips tab"), false);
  assert.equal(calendar.includes("tripsHtml(day"), false);
  assert.match(src, /item\.source === "trip" && item\.tripId\) return `<button[^`]*data-action="goto-trips"/);
});

test("tripsPageView splits upcoming and past, itinerary kept, no refs", () => {
  const view = logic.tripsPageView(
    { trips: [
      { id: "old", title: "Old trip", start: "2026-10-01", end: "2026-10-05", bookingRef: "SECRET1",
        itinerary: [{ id: "o1", date: "2026-10-02", title: "Museum" }] },
      ITINERARY_TRIP,
      { id: "older", title: "Older trip", start: "2026-08-01", end: "2026-08-03" },
    ] },
    "2026-12-07"
  );
  assert.deepEqual(view.upcoming.map((t) => t.id), ["plan-trip"]);
  assert.deepEqual(view.past.map((t) => t.id), ["old", "older"]);
  assert.equal(view.upcoming[0].itinerary.length > 0, true);
  assert.equal(view.past[0].itinerary[0].items[0].title, "Museum");
  assert.equal(JSON.stringify(view).includes("SECRET1"), false);
  assert.deepEqual(logic.tripsPageView({}, "2026-12-07"), { upcoming: [], past: [] });
});

test("groupDocs: Identity/Family/Kids & travel/Home & car order, inference, Other fallback", () => {
  const docs = [
    { id: "d-s4k", title: "S4K" },
    { id: "x1", title: "Mystery" },
    { id: "d-passport-wl", title: "Passport", group: "Identity" },
    { id: "d-car", title: "Car" },
    { id: "d-anya-birth-cert", title: "Birth certificate" },
    { id: "d-nric-wl-front", title: "NRIC" },
    { id: "d-home", title: "Home", group: "Bogus" },
  ];
  const groups = logic.groupDocs(docs);
  assert.deepEqual(groups.map((g) => g.group), ["Identity", "Family", "Kids & travel", "Home & car", "Other"]);
  assert.deepEqual(groups[0].docs.map((d) => d.id), ["d-passport-wl", "d-nric-wl-front"]);
  assert.deepEqual(groups[2].docs.map((d) => d.id), ["d-s4k"]);
  assert.deepEqual(groups[3].docs.map((d) => d.id), ["d-car", "d-home"]);
  assert.deepEqual(logic.groupDocs([]), []);
  assert.deepEqual(logic.groupDocs(null), []);
});

// ---- Month view (Calendar tab) --------------------------------------

test("month grid: Mon-first blanks, month lengths, leap February", () => {
  const flat = (month) => logic.monthGridDates(month).flat();
  const days = (month) => flat(month).filter(Boolean);
  // Dec 2026 starts on a Tuesday: one leading blank, 31 days,
  // three trailing blanks to finish the last Mon-first week.
  const dec = logic.monthGridDates("2026-12");
  assert.equal(dec.length, 5);
  assert.deepEqual(dec[0], [null, "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]);
  assert.deepEqual(dec[4].slice(4), [null, null, null]);
  assert.equal(days("2026-12").length, 31);
  assert.equal(days("2026-12")[30], "2026-12-31");
  // A month starting on Sunday needs six leading blanks (Nov 2026).
  assert.deepEqual(logic.monthGridDates("2026-11")[0].slice(0, 6), [null, null, null, null, null, null]);
  assert.equal(logic.monthGridDates("2026-11").length, 6);
  assert.equal(days("2026-11").length, 30);
  // Feb 2027 starts on a Monday and has 28 days: four exact weeks.
  assert.equal(logic.monthGridDates("2027-02").length, 4);
  assert.equal(flat("2027-02").includes(null), false);
  assert.equal(days("2027-02")[27], "2027-02-28");
  // Leap year: Feb 2028 has a 29th.
  assert.equal(days("2028-02").length, 29);
  assert.equal(days("2028-02")[28], "2028-02-29");
  // 30-day month, and invalid input never invents a grid.
  assert.equal(days("2027-04").length, 30);
  assert.deepEqual(logic.monthGridDates("2026-13"), []);
  assert.deepEqual(logic.monthGridDates(""), []);
  // A full ISO date names its month too.
  assert.deepEqual(logic.monthGridDates("2026-12-19"), dec);
});

test("month navigation arithmetic rolls the year both ways", () => {
  assert.equal(logic.shiftMonth("2026-12", 1), "2027-01");
  assert.equal(logic.shiftMonth("2027-01", -1), "2026-12");
  assert.equal(logic.shiftMonth("2026-12", 12), "2027-12");
  assert.equal(logic.shiftMonth("2026-12", -13), "2025-11");
  assert.equal(logic.shiftMonth("2026-12-19", 1), "2027-01");
  assert.equal(logic.shiftMonth("bogus", 1), null);
});

const MONTH_STATE = {
  ...SCHEDULE_STATE,
  recurring: [
    ...SCHEDULE_STATE.recurring,
    { id: "childcare-dropoff", title: "Childcare drop-off", rruleNote: "Weekday mornings (typical school day)" },
  ],
  keyDates: [{ id: "kd-bill", title: "Example bill due", date: "2026-12-15", kind: "bill" }],
  trips: [{ id: "example-trip", title: "Example trip", start: "2026-12-21", end: "2026-12-24" }],
};
const markersOn = (iso, extras) => logic.monthMarkersOn(MONTH_STATE, iso, extras || [], "2026-12-08");

test("month markers: four colours max — WL work/cover/free, ZL, together", () => {
  // Mon 14 Dec: roster clinic + telemed collapse to one WL working
  // dot; weekday childcare has no marker.
  assert.deepEqual(markersOn("2026-12-14"), ["wl-work"]);
  // Thu 17 Dec: cover standby is the hollow ring, never working.
  assert.ok(markersOn("2026-12-17").includes("wl-cover"));
  assert.equal(markersOn("2026-12-17").includes("wl-work"), false);
  // Sat 19 Dec: WL out + off collapse to one green dot, ZL rose.
  assert.deepEqual(markersOn("2026-12-19"), ["wl-free", "zl"]);
  // A Family calendar extra is the amber together marker.
  assert.ok(markersOn("2026-12-19", [{ date: "2026-12-19", title: "Grandparents visiting", allDay: true }]).includes("together"));
});

test("markerKindForEvent: pill colour kind matches the month dot kind", () => {
  // pillFor (script.js) colours agenda pills from this same kind,
  // so these mappings are the colour-consistency contract.
  assert.equal(logic.markerKindForEvent({ source: "schedule", owner: "WL", kind: "telemed", title: "FHG TM" }), "wl-work");
  assert.equal(logic.markerKindForEvent({ source: "schedule", owner: "WL", kind: "cover", title: "Inspire cover" }), "wl-cover");
  assert.equal(logic.markerKindForEvent({ source: "schedule", owner: "WL", kind: "out", title: "Badminton" }), "wl-free");
  assert.equal(logic.markerKindForEvent({ source: "schedule", owner: "ZL", kind: "work", title: "PM retreat" }), "zl");
  assert.equal(logic.markerKindForEvent({ source: "schedule", owner: "WL+ZL", kind: "out", title: "Lunch together" }), "together");
  assert.equal(logic.markerKindForEvent({ source: "family", kind: "family", title: "Helpling" }), "together");
  assert.equal(logic.markerKindForEvent({ kind: "clinic", title: "Inspire clinic" }), "wl-work");
  assert.equal(logic.markerKindForEvent({ kind: "trip", title: "Fly out" }), "trip");
  assert.equal(logic.markerKindForEvent({ source: "keyDate", kind: "bill", title: "Example bill due" }), "keydate");
});

test("month markers: no childcare dot, key-date star, trip wash every day", () => {
  // Tue 15 Dec: key date star; childcare drop-off unmarked.
  assert.equal(markersOn("2026-12-15").includes("childcare"), false);
  assert.ok(markersOn("2026-12-15").includes("keydate"));
  // Mid-trip Tue 22 Dec: trip wash marker.
  assert.ok(markersOn("2026-12-22").includes("trip"));
  // Fly-out and back days carry the trip marker too.
  assert.ok(markersOn("2026-12-21").includes("trip"));
  assert.ok(markersOn("2026-12-24").includes("trip"));
});

test("month view: today, selection, prev/next and honest schedule coverage", () => {
  const view = logic.monthView(MONTH_STATE, "2026-12", [], "2026-12-09", "2026-12-19");
  assert.equal(view.title, "December 2026");
  assert.equal(view.prev, "2026-11");
  assert.equal(view.next, "2027-01");
  const cells = view.weeks.flat().filter(Boolean);
  assert.equal(cells.find((cell) => cell.date === "2026-12-09").isToday, true);
  assert.equal(cells.find((cell) => cell.date === "2026-12-19").isSelected, true);
  assert.equal(cells.filter((cell) => cell.isToday).length, 1);
  // December ends inside the synced schedule window but starts
  // before it (the sync runs from 8 Dec).
  assert.equal(view.beyondSchedule, false);
  assert.equal(view.beforeSchedule, true);
  assert.equal(view.scheduleTo, "2027-02-06");
  // March 2027 is past the ~60-day schedule: labelled as beyond,
  // and its days show recurring/key-date markers only — no off or
  // telemed claim from a sync that does not reach there.
  const later = {
    recurring: seed.recurring,
    keyDates: [{ id: "kd-mar", title: "Example March date", date: "2027-03-15", kind: "task" }],
    trips: [],
    schedule: SCHEDULE_STATE.schedule,
  };
  const march = logic.monthView(later, "2027-03", [], "2026-12-09", null);
  assert.equal(march.beyondSchedule, true);
  const mar15 = march.weeks.flat().find((cell) => cell && cell.date === "2027-03-15");
  assert.equal(mar15.markers.includes("childcare"), false);
  assert.ok(mar15.markers.includes("keydate"));
  assert.equal(mar15.markers.includes("wl-free"), false);
  assert.equal(mar15.markers.includes("wl-work"), false);
  // No schedule at all reports no coverage rather than a blank.
  assert.equal(logic.monthView({ trips: [] }, "2026-12", [], "2026-12-09", null).scheduleTo, "");
});

test("month selected-day detail is the agenda, plus a mid-trip row", () => {
  const view = logic.monthView(MONTH_STATE, "2026-12", [], "2026-12-09", "2026-12-19");
  assert.equal(view.detail.date, "2026-12-19");
  assert.equal(view.detail.offDay, true);
  const titles = view.detail.events.map((event) => event.title);
  assert.ok(titles.includes("Badminton - Example Hall"));
  assert.ok(titles.includes("Example meeting")); // Zhen Ling's block, in full
  // Mid-trip detail names the trip even though eventsOn only lists
  // fly-out and back days.
  const midTrip = logic.monthDayDetail(MONTH_STATE, "2026-12-22", [], "2026-12-09");
  assert.equal(midTrip.events[0].kind, "trip");
  assert.equal(midTrip.events[0].title, "Example trip");
  // Paging away from the selection invents no detail.
  assert.equal(logic.monthView(MONTH_STATE, "2027-01", [], "2026-12-09", "2026-12-19").detail, null);
  assert.equal(logic.monthDayDetail(MONTH_STATE, "bogus", [], "2026-12-09"), null);
});

test("calendar tab offers the Month/Week toggle with a tappable grid", () => {
  const src = fs.readFileSync(path.join(__dirname, "script.js"), "utf8");
  const calendar = src.slice(src.indexOf("function renderCalendar"), src.indexOf("function familyWindowCovers"));
  assert.match(calendar, /data-action="cal-mode" data-value="month"/);
  assert.match(calendar, /data-action="cal-mode" data-value="week"/);
  assert.match(calendar, /monthView\(state, month, familyEvents, day, selected\)/);
  assert.match(src, /data-month-day=/);
  assert.match(src, /data-month="-1"/);
  assert.match(src, /data-month="1"/);
  // Coverage is labelled, not implied.
  assert.match(src, /days outside that show roster, recurring, trips and key dates only/);
});

test("shared WL+ZL events show once, labelled together", () => {
  const mk = (blocks) => ({ trips: [], schedule: { syncedAt: "2026-12-08T01:00:00.000Z", from: "2026-12-08", to: "2027-02-06", days: [{ date: "2026-12-20", blocks }] } });
  // Exact duplicate across owners.
  let ev = scheduleEvents(mk([
    { owner: "WL", title: "Alex Lunch", start: "12:00", end: "13:00" },
    { owner: "ZL", title: "Alex Lunch", start: "12:00", end: "13:00" },
  ]), "2026-12-20");
  assert.equal(ev.length, 1);
  assert.equal(ev[0].owner, "WL+ZL");
  assert.deepEqual(ev[0].owners, ["WL", "ZL"]);
  assert.match(ev[0].subtitle, /Together/);
  // Similar titles, overlapping (not identical) times.
  ev = scheduleEvents(mk([
    { owner: "ZL", title: "Eli & BQ", start: "17:00", end: "18:00" },
    { owner: "WL", title: "Lunch Eli Biquan", start: "17:30", end: "18:30" },
  ]), "2026-12-20");
  assert.equal(ev.length, 1);
  assert.equal(ev[0].owner, "WL+ZL");
  assert.equal(ev[0].title, "Lunch Eli Biquan");
  // Distinct events at the same time stay separate.
  ev = scheduleEvents(mk([
    { owner: "WL", title: "Alex Lunch", start: "12:00", end: "13:00" },
    { owner: "ZL", title: "Sam lunch", start: "12:00", end: "13:00" },
  ]), "2026-12-20");
  assert.equal(ev.length, 2);
  // Similar titles at different times stay separate.
  ev = scheduleEvents(mk([
    { owner: "WL", title: "Eli & BQ lunch", start: "12:00", end: "13:00" },
    { owner: "ZL", title: "Eli & BQ dinner", start: "19:00", end: "20:00" },
  ]), "2026-12-20");
  assert.equal(ev.length, 2);
  // Month markers: one amber together marker, no ZL/free dot.
  const markers = logic.monthMarkersOn(mk([
    { owner: "WL", title: "Alex Lunch", start: "12:00", end: "13:00" },
    { owner: "ZL", title: "Alex Lunch", start: "12:00", end: "13:00" },
  ]), "2026-12-20", [], "2026-12-08");
  assert.equal(markers.includes("zl"), false);
  assert.deepEqual(markers, ["together"]);
});

test("simultaneous same-owner telemed shifts both show (FHG + WC)", () => {
  const mk = (blocks) => ({ trips: [], schedule: { syncedAt: "2026-12-14T01:00:00.000Z", from: "2026-12-14", to: "2027-02-12", days: [{ date: "2026-12-22", blocks }] } });
  // Regression 14 Dec 2026: fuzzy same-owner dedupe merged these
  // (3 of 4 tokens shared) and WC vanished from the agenda.
  let ev = scheduleEvents(mk([
    { owner: "WL", kind: "telemed", title: "FHG TM 8am-1pm", start: "08:00", end: "13:00" },
    { owner: "WL", kind: "telemed", title: "WC TM 8am-1pm", start: "08:00", end: "13:00" },
  ]), "2026-12-22", [], "2026-12-14");
  assert.deepEqual(ev.map((e) => e.title).sort(), ["FHG TM 8am-1pm", "WC TM 8am-1pm"]);
  // Exact same-owner copies still collapse to one.
  ev = scheduleEvents(mk([
    { owner: "WL", kind: "telemed", title: "FHG TM 8am-1pm", start: "08:00", end: "13:00" },
    { owner: "WL", kind: "telemed", title: "FHG TM 8am-1pm", start: "08:00", end: "13:00" },
  ]), "2026-12-22", [], "2026-12-14");
  assert.equal(ev.length, 1);
});

test("edit requests: owner from event source, roster/trip rows not tappable", () => {
  assert.equal(logic.editRequestOwner({ source: "schedule", owner: "WL" }), "WL");
  assert.equal(logic.editRequestOwner({ source: "schedule", owner: "ZL" }), "ZL");
  assert.equal(logic.editRequestOwner({ source: "schedule" }), "WL");
  assert.equal(logic.editRequestOwner({ source: "schedule", owner: "WL+ZL" }), "WL", "shared event requests target the WL copy");
  assert.equal(logic.editRequestOwner({ source: "family" }), "Family");
  assert.equal(logic.editRequestOwner({ source: "roster" }), "");
  assert.equal(logic.editRequestOwner({ source: "trip" }), "");
  assert.equal(logic.editRequestOwner(null), "");
});

test("edit requests: build edit/cancel/add, only real changes stored", () => {
  const edit = logic.buildEditRequest(
    { type: "edit", owner: "WL", eventTitle: "Badminton", eventDate: "2026-12-19", eventStart: "08:00", newTitle: "Badminton", newDate: "2026-12-20", newTime: "09:00" },
    "r1", "2026-12-09T12:00:00.000Z"
  ).request;
  assert.deepEqual(edit, {
    id: "r1", createdAt: "2026-12-09T12:00:00.000Z", type: "edit",
    eventTitle: "Badminton", eventDate: "2026-12-19", owner: "WL",
    status: "pending", eventStart: "08:00", newDate: "2026-12-20", newTime: "09:00",
  });
  // No-op edit is rejected, note-only edit is allowed.
  assert.match(logic.buildEditRequest(
    { type: "edit", owner: "WL", eventTitle: "Lunch", eventDate: "2026-12-20", newTitle: "Lunch", newDate: "2026-12-20" }, "r2", ""
  ).error, /Change the title/);
  assert.equal(logic.buildEditRequest(
    { type: "edit", owner: "ZL", eventTitle: "Lunch", eventDate: "2026-12-20", note: "Add Anya" }, "r3", ""
  ).request.note, "Add Anya");
  const cancel = logic.buildEditRequest(
    { type: "cancel", owner: "Family", eventTitle: "Dinner", eventDate: "2026-12-20" }, "r4", ""
  ).request;
  assert.equal(cancel.type, "cancel");
  assert.equal(cancel.newTitle, undefined);
  const add = logic.buildEditRequest(
    { type: "add", owner: "Family", eventTitle: "Play date", eventDate: "2026-12-21", newTime: "10:00" }, "r5", ""
  ).request;
  assert.equal(add.newTime, "10:00");
  assert.match(logic.buildEditRequest({ type: "add", eventTitle: "", eventDate: "2026-12-21" }, "r6", "").error, /title/);
  assert.match(logic.buildEditRequest({ type: "add", eventTitle: "X", eventDate: "2026-02-30" }, "r7", "").error, /valid date/);
  assert.match(logic.buildEditRequest({ type: "edit", owner: "", eventTitle: "X", eventDate: "2026-12-21", note: "y" }, "r8", "").error, /can't be changed/);
});

test("edit requests: end time edit/add, validation, duration-preserved start move", () => {
  const base = { type: "edit", owner: "WL", eventTitle: "Lunch", eventDate: "2026-12-20", eventStart: "12:00", eventEnd: "13:00" };
  const endOnly = logic.buildEditRequest({ ...base, newTime: "12:00", newEndTime: "14:30" }, "e1", "").request;
  assert.equal(endOnly.eventEnd, "13:00");
  assert.equal(endOnly.newEndTime, "14:30");
  assert.equal(endOnly.newTime, undefined);
  assert.match(logic.editRequestLabel(endOnly), /ends 14:30/);
  // Unchanged end is not stored; start-only move past old end is
  // allowed (end shifts by same delta at apply time).
  const startOnly = logic.buildEditRequest({ ...base, newTime: "13:30", newEndTime: "13:00" }, "e2", "").request;
  assert.equal(startOnly.newTime, "13:30");
  assert.equal(startOnly.newEndTime, undefined);
  // End at/before effective start is rejected.
  assert.match(logic.buildEditRequest({ ...base, newEndTime: "12:00" }, "e3", "").error, /after the start/);
  assert.match(logic.buildEditRequest({ ...base, newTime: "15:00", newEndTime: "14:00" }, "e4", "").error, /after the start/);
  assert.match(logic.buildEditRequest({ ...base, newEndTime: "25:00" }, "e5", "").error, /valid new end/);
  // Missing current end (all-day/unsynced) still accepts a new end.
  const noEnd = logic.buildEditRequest(
    { type: "edit", owner: "ZL", eventTitle: "X", eventDate: "2026-12-20", eventStart: "09:00", newEndTime: "10:00" }, "e6", ""
  ).request;
  assert.equal(noEnd.newEndTime, "10:00");
  assert.equal(noEnd.eventEnd, undefined);
  // Add with range; end without start or before start rejected.
  const add = logic.buildEditRequest(
    { type: "add", owner: "Family", eventTitle: "Play", eventDate: "2026-12-21", newTime: "10:00", newEndTime: "11:30" }, "e7", ""
  ).request;
  assert.equal(add.newEndTime, "11:30");
  assert.match(logic.editRequestLabel(add), /10:00–11:30/);
  assert.match(logic.buildEditRequest(
    { type: "add", eventTitle: "Play", eventDate: "2026-12-21", newEndTime: "11:30" }, "e8", ""
  ).error, /start time as well/);
  assert.match(logic.buildEditRequest(
    { type: "add", eventTitle: "Play", eventDate: "2026-12-21", newTime: "11:30", newEndTime: "10:00" }, "e9", ""
  ).error, /after the start/);
});

test("edit requests: view splits pending/recent, withdraw is pending-only", () => {
  const state = { editRequests: [
    { id: "a", createdAt: "2026-12-09T01:00:00Z", type: "edit", eventTitle: "A", eventDate: "2026-12-19", owner: "WL", newTime: "09:00", status: "pending" },
    { id: "b", createdAt: "2026-12-09T02:00:00Z", type: "cancel", eventTitle: "B", eventDate: "2026-12-20", owner: "ZL", status: "failed", reason: "Reader-only calendar" },
    { id: "c", createdAt: "2026-12-08T02:00:00Z", type: "add", eventTitle: "C", eventDate: "2026-12-21", owner: "Family", status: "applied" },
    { id: "d", createdAt: "2026-12-08T01:00:00Z", type: "edit", eventTitle: "D", eventDate: "2026-12-21", owner: "WL", status: "failed", reason: "No match" },
  ] };
  const view = logic.editRequestsView(state);
  assert.equal(view.pendingCount, 1);
  assert.equal(view.pending[0].id, "a");
  assert.deepEqual(view.recent.map((r) => r.id), ["b", "c", "d"]);
  assert.match(logic.editRequestLabel(state.editRequests[0]), /Change “A”/);
  assert.match(logic.editRequestLabel(state.editRequests[1]), /Cancel “B”.*Zhen Ling/);
  assert.equal(logic.withdrawEditRequest(state, "c"), false, "applied history stays");
  assert.equal(logic.withdrawEditRequest(state, "a"), true);
  assert.equal(logic.pendingEditRequests(state).length, 0);
  // Add keeps queue bounded, pending never trimmed.
  const draft = { editRequests: [] };
  for (let i = 0; i < 35; i += 1) {
    logic.addEditRequest(draft, { id: `x${i}`, status: "applied", type: "add", eventTitle: "X", eventDate: "2026-12-21", owner: "WL" });
  }
  assert.equal(draft.editRequests.length, 30);
});

test("edit requests: hub wires tappable rows, sheet, queue and note", () => {
  const src = fs.readFileSync(path.join(__dirname, "script.js"), "utf8");
  assert.match(src, /data-action="request-change"/);
  assert.match(src, /data-action="request-add"/);
  assert.match(src, /data-action="withdraw-request"/);
  assert.match(src, /Willow applies requests to Google Calendar/);
  assert.doesNotMatch(src, /needs-zhenling|read-only to Willow/);
  assert.match(src, /L\.addEditRequest\(draft, built\.request\)/);
  assert.equal(Array.isArray(seed.editRequests), true);
});

test("key dates declutter: insurance out of Key dates/Further ahead/star, personal seed dates gone", () => {
  const hub = {
    keyDates: [{ id: "og", title: "O&G appointment", date: "2026-12-17", kind: "family" }],
    insurance: {
      asOf: "2026-12-10",
      policies: [
        { person: "Anya", category: "Health", name: "Example cover", premium: 1, frequency: "yearly", payment: "GIRO", nextDue: "2026-12-20", status: "active" },
        { person: "Wei Liang", category: "Health", name: "Example rider", premium: 2, frequency: "monthly", payment: "GIRO", nextDue: "2027-06-01", status: "active" },
      ],
    },
    recurring: [],
    trips: [],
  };
  const upcoming = logic.upcomingKeyDates(hub, "2026-12-10", 8);
  assert.deepEqual(upcoming.map((item) => item.title), ["O&G appointment"]);
  const later = logic.remindersAfter(hub, "2026-12-13");
  assert.equal(later.some((item) => item.source === "insurance"), false, "no insurance in Further ahead");
  assert.ok(later.some((item) => item.title === "O&G appointment"));
  // No month star for insurance; key dates still star.
  assert.equal(logic.markerKindForEvent({ source: "insurance", kind: "renewal", title: "Anya · Example cover" }), null);
  assert.equal(logic.markerKindForEvent({ source: "keyDate", kind: "family", title: "O&G appointment" }), "keydate");
  // Insurance itself is untouched: view + day agenda still carry it.
  assert.equal(logic.insuranceView(hub.insurance, "2026-12-10", false).renewals.length, 1);
  assert.ok(logic.eventsOn(hub, "2026-12-20").some((event) => event.source === "insurance"));
  // Personal key dates removed from the seed (live row cleaned 10 Dec 2026).
  for (const id of ["instarem-useby", "icloud-renew", "smc-pc-expiry", "bcls-expiry"]) {
    assert.equal(seed.keyDates.some((item) => item.id === id), false, `${id} absent from seed`);
  }
});

test("family tasks: assignee prefix parses and formats, no prefix is Both", () => {
  assert.deepEqual(logic.parseFamilyTaskTitle("[ZL] Book dentist"), { assignee: "ZL", title: "Book dentist" });
  assert.deepEqual(logic.parseFamilyTaskTitle("[wl]  Call lab"), { assignee: "WL", title: "Call lab" });
  assert.deepEqual(logic.parseFamilyTaskTitle("Water plants"), { assignee: "Both", title: "Water plants" });
  assert.equal(logic.formatFamilyTaskTitle("Book dentist", "ZL"), "[ZL] Book dentist");
  assert.equal(logic.formatFamilyTaskTitle("[WL] Book dentist", "Both"), "[Both] Book dentist", "exactly one prefix");
  assert.equal(logic.formatFamilyTaskTitle("Book dentist", "nobody"), "[Both] Book dentist");
});

test("family tasks: overdue days, sort order, and the reply view", () => {
  const today = "2026-12-10";
  assert.equal(logic.familyTaskOverdueDays({ due: "2026-12-07" }, today), 3);
  assert.equal(logic.familyTaskOverdueDays({ due: "2026-12-10" }, today), 0);
  assert.equal(logic.familyTaskOverdueDays({ due: "2026-12-20" }, today), 0);
  assert.equal(logic.familyTaskOverdueDays({ due: null }, today), 0);
  assert.equal(logic.familyTaskOverdueDays({ due: "soon" }, today), 0);
  const tasks = [
    { id: "future", title: "Later", due: "2026-12-20", created: "2026-12-01T00:00:00Z" },
    { id: "undated", title: "Someday", due: null, created: "2026-12-09T00:00:00Z" },
    { id: "overdue", title: "Late", due: "2026-12-07", created: "2026-12-05T00:00:00Z" },
    { id: "today", title: "Today", due: "2026-12-10", created: "2026-12-02T00:00:00Z" },
  ];
  assert.deepEqual(logic.sortFamilyTasks(tasks, today).map((t) => t.id), ["overdue", "today", "future", "undated"]);
  assert.equal(tasks[0].id, "future", "input order is left alone");

  const view = logic.familyTasksView(
    {
      connected: true,
      lists: {
        family: {
          open: [{ id: "a", title: "Late thing", assignee: "ZL", due: "2026-12-08", created: "2026-12-01T00:00:00Z" }],
          completed: [{ id: "b", title: "Done thing", assignee: "WL", due: null }],
        },
        shopping: {
          open: [{ id: "c", title: "[WL] Tissue carton", assignee: null, due: null }],
          completed: [],
        },
      },
    },
    today
  );
  assert.equal(view.connected, true);
  assert.equal(view.family.open[0].overdueDays, 2);
  assert.equal(view.family.open[0].assignee, "ZL");
  assert.equal(view.family.completed[0].done, true);
  assert.equal(view.shopping.open[0].title, "[WL] Tissue carton", "shopping titles stay plain");
  assert.equal(view.shopping.open[0].assignee, null);
  assert.deepEqual(logic.familyTasksView(null, today), {
    connected: false,
    family: { open: [], completed: [] },
    shopping: { open: [], completed: [] },
  });
});

test("family tasks: hub wires both Google Tasks segments, Needs-you kept", () => {
  const src = fs.readFileSync(path.join(__dirname, "script.js"), "utf8");
  assert.match(src, /invokeFunction\("familyhub-tasks", \{ action: "list"/);
  assert.match(src, /familyTasksCard\("family", "Family tasks", \{ withAssignee: true \}\)/);
  assert.match(src, /familyTasksCard\("shopping", "Shopping"\)/);
  assert.match(src, /sectionHead\("Needs you"/);
  assert.match(src, /data-action="family-tasks-refresh"/);
  assert.match(src, /data-action="family-task-delete"/);
  assert.match(src, /isn't connected yet/);
  // Family tasks sit under Needs-you. Shopping is the only shopping
  // list (old state.lists card removed 10 Dec 2026); restock chips add
  // to Google Shopping via familyhub-tasks.
  const home = src.slice(src.indexOf("function renderHome"));
  assert.ok(home.indexOf("${overdueHtml}") < home.indexOf('familyTasksCard("family"'), "Family tasks under Needs-you");
  assert.doesNotMatch(home, /sectionHead\("Shopping list"/);
  assert.match(src, /data-action="restock"/);
  assert.match(src, /familyTaskAction\(\{ action: "add", list: "shopping", title: text \}/);
});

test("condo card removed from Home, data helpers kept, Docs stays links only", () => {
  const src = fs.readFileSync(path.join(__dirname, "script.js"), "utf8");
  assert.doesNotMatch(src, /condoHtml|Condo \(MCST\)/);
  assert.equal(typeof logic.homeCondoView, "function", "state.home reader kept for Needs-you/key dates");
  const docs = src.slice(src.indexOf("function renderDocs"), src.indexOf("function captureTaskDrafts"));
  assert.doesNotMatch(docs, /homeCondoView|Warranties/);
});
