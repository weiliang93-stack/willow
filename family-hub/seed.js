// Initial Loh Family Hub state. Seeded once, only when app_state has no
// "familyhub" row. Do not put policy numbers, account numbers, NRICs,
// card numbers, booking codes, or unit addresses in here.
const FAMILY_HUB_SEED = {
  version: 1,
  family: {
    name: "Loh Family Hub",
    members: [
      { id: "wl", name: "Wei Liang", short: "WL" },
      { id: "zl", name: "Zhen Ling", short: "ZL" },
      { id: "anya", name: "Anya", short: "A", born: "2025-11-27" },
      { id: "anna", name: "Anna", short: "An", dueDate: "2027-05-10" },
    ],
  },
  trips: [
    {
      id: "japan-2026",
      title: "Japan trip",
      start: "2026-11-29",
      end: "2026-12-11",
      notes: "Leaves Sunday 29 Nov, back Friday 11 Dec.",
    },
    {
      id: "korea-2027",
      title: "Korea trip",
      start: "2027-02-26",
      end: "2027-03-04",
      notes: "Zhen Ling will be about 7 months along.",
    },
  ],
  keyDates: [
    { id: "anya-birthday-1", title: "Anya's birthday", date: "2026-11-27", kind: "birthday", recur: "annual", child: "anya" },
    { id: "mcst-dec", title: "MCST bill due", date: "2026-12-01", kind: "bill", recur: "quarterly", notes: "Approximate due date, quarterly." },
    { id: "icloud-renew", title: "iCloud+ renews", date: "2026-12-07", kind: "subscription", recur: "annual" },
    { id: "grok-renew", title: "Grok Bot Premium ends (cancelled)", date: "2026-12-13", kind: "subscription", endsOn: "2026-12-13" },
    { id: "instarem-useby", title: "Instarem amaze card — use by, to stay active", date: "2026-12-14", kind: "task" },
    { id: "anya-shield-renew", title: "Anya's Singlife Shield + Health Plus renewal", date: "2026-12-29", kind: "renewal", recur: "annual", child: "anya" },
    {
      id: "anya-cancer-renew",
      title: "Anya's Singlife Cancer Cover Plus II renewal",
      date: "2027-01-02",
      kind: "renewal",
      recur: "annual",
      child: "anya",
      notes: "Paid by cash, so it will not auto-deduct.",
    },
    { id: "baby2-due", title: "Anna due", date: "2027-05-10", kind: "family" },
    { id: "bcls-expiry", title: "BCLS+AED certification expires", date: "2027-08-09", kind: "professional" },
    { id: "smc-pc-expiry", title: "SMC Practising Certificate expires", date: "2027-12-31", kind: "professional" },
    { id: "coe-expiry", title: "Car COE expires", date: "2034-10-27", kind: "car" },
  ],
  recurring: [
    { id: "childcare-dropoff", title: "Childcare drop-off", where: "Skool4Kidz", rruleNote: "Weekday mornings (typical school day)" },
    // Inspire clinic rotation, one item per period. COVER standby days
    // are not clinic days and are deliberately not listed here.
    { id: "clinic-mon-wed-2026", title: "Clinic at Inspire Medical", where: "Inspire Medical", rruleNote: "Mondays and Wednesdays", notes: "Lina taxi", start: "2026-11-01", end: "2027-01-31" },
    { id: "clinic-tue-fri-2027", title: "Clinic at Inspire Medical", where: "Inspire Medical", rruleNote: "Tuesdays and Fridays", notes: "Lina taxi", start: "2027-02-01", end: "2027-04-30" },
    { id: "clinic-thu-sun-2027", title: "Clinic at Inspire Medical", where: "Inspire Medical", rruleNote: "Thursdays and Sundays", notes: "Lina taxi", start: "2027-05-01", end: "2027-07-31" },
    { id: "clinic-mon-wed-2027b", title: "Clinic at Inspire Medical", where: "Inspire Medical", rruleNote: "Mondays and Wednesdays", notes: "Lina taxi", start: "2027-08-01", end: "2027-10-31" },
    { id: "clinic-tue-fri-2027b", title: "Clinic at Inspire Medical", where: "Inspire Medical", rruleNote: "Tuesdays and Fridays", notes: "Lina taxi", start: "2027-11-01", end: "2028-01-31" },
    { id: "geneco-monthly", title: "Geneco electricity", rruleNote: "Monthly", kind: "bill" },
  ],
  // Clinic roster synced from the Inspire Medical Doctor calendar
  // (WL clinic / WL COVER standby / WL OVERSEAS). Null until the
  // first sync; the rotation recurring items above are the fallback
  // whenever the roster is absent, stale or out of range.
  roster: null,
  // Full calendar sync (Wei Liang's primary calendar, plus Zhen
  // Ling's once she shares hers): title + time only, next 60 days.
  // Null until the first sync; see HANDOVER "Calendar schedule sync".
  schedule: null,
  editRequests: [],
  lists: [
    {
      id: "shopping",
      title: "Shopping list",
      shared: true,
      items: [],
    },
  ],
  anya: {
    born: "2025-11-27",
    sleep: {
      napsPerDay: 2,
      napNote: "Morning and afternoon",
      bedtime: "19:00",
      bedtimeNote: "About 7 pm, wind-down first",
    },
    milestones: [
      { id: "m1", text: "Sits steadily on her own", done: false },
      { id: "m2", text: "Crawls and cruises furniture", done: false },
      { id: "m3", text: "Pulls to stand", done: false },
      { id: "m4", text: "First clear words", done: false },
      { id: "m5", text: "Walking independently", done: false },
    ],
    vaccines: [
      { id: "v1", name: "MMR, 1st dose", status: "due", notes: "Per NCIS schedule, around 12 months" },
      { id: "v2", name: "PCV booster", status: "due", notes: "Per NCIS schedule, around 12 months" },
      { id: "v3", name: "Varicella", status: "due", notes: "Per NCIS schedule, around 12 months" },
    ],
    notes: "Milestones advance by age band; ticked ones move to Achieved. A prompt list, not a clinical record.",
  },
  baby2: {
    due: "2027-05-10",
    prep: [
      { id: "p1", text: "Move crib to Bedroom 3", done: false },
      { id: "p2", text: "Anya's floor bed with guards, Bedroom 2", done: false },
      { id: "p3", text: "Set up the new nursery corner", done: false },
      { id: "p4", text: "Pack a hospital bag", done: false },
    ],
  },
  docs: [
    {
      id: "d-archive", group: "Archive",
      title: "Life Archive",
      subtitle: "Index in Drive — add the folder link",
      url: "",
    },
    {
      id: "d-archive-sheet", group: "Archive",
      title: "Life Archive Index",
      subtitle: "Spreadsheet — add the link",
      url: "",
    },
    { id: "d-car", group: "Home & car", title: "Car", subtitle: "Insurance and road tax — add the Drive folder link", url: "" },
    { id: "d-insurance", group: "Home & car", title: "Insurance", subtitle: "Family cover — add the Drive folder link", url: "" },
    { id: "d-home", group: "Home & car", title: "Home", subtitle: "Loan and MCST — add the Drive folder link", url: "" },
  ],
};

if (typeof window !== "undefined") window.FAMILY_HUB_SEED = FAMILY_HUB_SEED;
if (typeof module !== "undefined") module.exports = FAMILY_HUB_SEED;
