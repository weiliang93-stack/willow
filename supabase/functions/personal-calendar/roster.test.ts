import assert from "node:assert/strict";
import test from "node:test";
import { classifyTitle, dutyByDate } from "./roster.ts";

// Made-up titles and names, shaped like the real roster conventions.
const ev = (date: string, title: string, allDay = true) => ({ date, title, allDay });

test("titles are read by convention; everything else is dropped", () => {
  const t = (s: string) => classifyTitle(s);
  assert.deepEqual(t("AB"), { type: "doctor", who: "AB" });
  assert.deepEqual(t("XYZ"), { type: "doctor", who: "XYZ" });
  assert.deepEqual(t("ab cover"), { type: "cover", who: "AB" });
  assert.deepEqual(t("AB COVER"), { type: "cover", who: "AB" });
  assert.deepEqual(t("Zed Locum 9--3"), { type: "locum", who: "Zed Locum" });
  assert.deepEqual(t("ZEDLOCUM"), { type: "locum", who: "Zedlocum" });
  assert.deepEqual(t("ZL 9--3"), { type: "locum", who: "ZL" });
  assert.deepEqual(t("Pat 9--7 $110ph"), { type: "locum", who: "Pat" });
  assert.deepEqual(t("Need locum 9--3"), { type: "needed" });
  assert.deepEqual(t("LOCUM NEEDED"), { type: "needed" });
  assert.deepEqual(t("CLINIC CLOSED"), { type: "closed" });
  for (const dropped of ["AB OVERSEAS", "AB holiday", "AB ICT", "Clinic Meeting", "[I][Automation Checkup] Someone - Clinic", "AB Stuff", "", "Two Words", "A"]) {
    assert.equal(t(dropped), null, dropped);
  }
});

test("a plain initials day names the doctor", () => {
  assert.deepEqual(dutyByDate([ev("2027-02-01", "AB")]), [{ date: "2027-02-01", kind: "doctor", name: "AB" }]);
});

test("a locum beats the COVER marker and keeps the locum's name", () => {
  assert.deepEqual(dutyByDate([ev("2027-02-02", "AB COVER"), ev("2027-02-02", "Zed Locum 9--3")]), [{ date: "2027-02-02", kind: "locum", name: "Zed Locum" }]);
  assert.deepEqual(dutyByDate([ev("2027-02-03", "ZEDLOCUM"), ev("2027-02-03", "CD COVER")]), [{ date: "2027-02-03", kind: "locum", name: "Zedlocum" }]);
});

test("cover not arranged is reported, not guessed", () => {
  assert.equal(dutyByDate([ev("2027-02-04", "LOCUM NEEDED")])[0].kind, "needed");
  assert.equal(dutyByDate([ev("2027-02-05", "AB COVER"), ev("2027-02-05", "Need Locum 9--3")])[0].kind, "needed");
});

test("a COVER marker with no locum on the same date is unclear, with no name", () => {
  assert.deepEqual(dutyByDate([ev("2027-02-06", "AB COVER"), ev("2027-02-06", "CD")]), [{ date: "2027-02-06", kind: "unclear", name: "" }]);
});

test("closed days, timed events and unrelated all-day events", () => {
  const out = dutyByDate([ev("2027-02-07", "CLINIC CLOSED"), ev("2027-02-07", "AB"), ev("2027-02-08", "CD", false), ev("2027-02-08", "AB OVERSEAS"), ev("2027-02-09", "AB"), ev("2027-02-09", "CD")]);
  assert.deepEqual(out, [
    { date: "2027-02-07", kind: "closed", name: "" },
    { date: "2027-02-09", kind: "doctor", name: "AB / CD" },
  ]);
});

test("dates come back sorted", () => {
  assert.deepEqual(dutyByDate([ev("2027-03-02", "CD"), ev("2027-03-01", "AB")]).map((d) => d.date), ["2027-03-01", "2027-03-02"]);
});
