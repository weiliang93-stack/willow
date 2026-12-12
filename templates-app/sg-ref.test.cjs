// Offline Singapore GP reference: targets, antibiotics, pregnancy, G6PD.
// node --test templates-app/sg-ref.test.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const Ref = require("./sg-ref.js");

test("four tabs carry the MOH targets", () => {
  assert.deepEqual(Ref.TABS.map((tab) => tab.id), ["targets", "antibiotics", "pregnancy", "g6pd"]);
  const targets = Ref.tab("targets");
  const hba = targets.items.find((row) => row.id === "hba1c");
  assert.match(hba.body, /<7\.0%/);
  assert.match(hba.body, /<6\.5%/);
  assert.match(hba.body, /<8\.0%/);
  const htn = targets.items.find((row) => row.id === "htn");
  assert.match(htn.body, /<140\/90/);
  assert.match(htn.body, /<130\/80/);
  const ldl = targets.items.find((row) => row.id === "ldl");
  ["1.4", "1.8", "2.6", "3.4"].forEach((tier) => assert.match(ldl.body, new RegExp("<" + tier.replace(".", "\\."))));
});

test("each antibiotic condition has a first-line and a penicillin-allergy alternative", () => {
  const ids = ["pharyngitis", "aom", "sinusitis", "cap", "uti", "pyelo", "cellulitis", "gastro"];
  const rows = Ref.tab("antibiotics").items;
  assert.deepEqual(rows.map((row) => row.id), ids);
  rows.forEach((row) => {
    assert.match(row.body, /First-line:/);
    assert.match(row.body, /Penicillin allergy:/);
  });
  assert.match(rows.find((row) => row.id === "uti").body, /nitrofurantoin/);
  assert.match(rows.find((row) => row.id === "gastro").body, /azithromycin/);
  assert.match(rows.find((row) => row.id === "gastro").body, /no antibiotic/i);
});

test("pregnancy rows are only Safe, Caution or Avoid", () => {
  const rows = Ref.tab("pregnancy").items;
  const allowed = { Safe: true, Caution: true, Avoid: true };
  assert.ok(rows.length >= 20);
  rows.forEach((row) => {
    assert.ok(allowed[row.status.t1], row.title);
    assert.ok(allowed[row.status.t2], row.title);
    assert.ok(allowed[row.status.t3], row.title);
    assert.ok(allowed[row.status.bf], row.title);
  });
  const pcm = rows.find((row) => row.id === "pcm");
  assert.equal(pcm.status.t1, "Safe");
  assert.equal(pcm.status.t3, "Safe");
  assert.equal(pcm.status.bf, "Safe");
  const ibu = rows.find((row) => row.id === "ibu");
  assert.equal(ibu.status.t3, "Avoid");
  const doxy = rows.find((row) => row.id === "doxy");
  assert.equal(doxy.status.t2, "Avoid");
  assert.equal(doxy.status.bf, "Avoid");
});

test("G6PD avoid, caution, swaps and Singapore triggers", () => {
  const avoid = Ref.drugs("g6pd", "Strictly avoid").map((row) => row.title).join(" | ");
  [
    "Nitrofurantoin",
    "Co-trimoxazole",
    "Dapsone",
    "Primaquine",
    "Methylene blue",
    "Rasburicase",
    "Phenazopyridine",
    "Sulfonamides",
  ].forEach((name) => assert.match(avoid, new RegExp(name)));
  const caution = Ref.drugs("g6pd", "Caution / avoid high dose").map((row) => row.title + " " + row.body).join(" | ");
  assert.match(caution, /High-dose aspirin/);
  assert.match(caution, /Ciprofloxacin/);
  assert.match(caution, /Norfloxacin/i);
  assert.match(caution, /Chloramphenicol/);
  const swaps = Ref.drugs("g6pd", "Safe GP alternatives").map((row) => row.body).join(" ");
  assert.match(swaps, /cephalexin/i);
  assert.match(swaps, /Augmentin/);
  assert.match(swaps, /fosfomycin/i);
  assert.match(swaps, /nitrofurantoin/i);
  assert.match(swaps, /Bactrim/);
  assert.match(swaps, /paracetamol/i);
  assert.match(swaps, /ibuprofen/i);
  const triggers = Ref.drugs("g6pd", "Singapore local triggers").map((row) => row.title + " " + row.body + " " + row.aliases.join(" ")).join(" | ");
  ["Fava", "kacang parang", "broad beans", "mothball", "Axe", "Tiger Balm", "Yu Yee", "Zam-Buk", "henna", "menthol"].forEach((name) => {
    assert.match(triggers, new RegExp(name, "i"));
  });
  assert.match(Ref.G6PD_LINE, /nitrofurantoin/);
  assert.match(Ref.G6PD_LINE, /kacang parang/);
  assert.match(Ref.G6PD_LINE, /Tiger Balm/);
  assert.match(Ref.G6PD_LINE, /cephalexin/i);
});

test("search finds drugs, alternatives and targets across a tab", () => {
  assert.ok(Ref.search("nitrofurantoin", "g6pd").some((hit) => hit.id === "nitrofurantoin"));
  assert.ok(Ref.search("cephalexin uti", "g6pd").some((hit) => hit.id === "uti-swap"));
  assert.ok(Ref.search("tiger balm").some((hit) => hit.id === "oils"));
  assert.ok(Ref.search("kacang").some((hit) => hit.id === "fava"));
  assert.ok(Ref.search("hba1c", "targets").some((hit) => hit.id === "hba1c"));
  assert.ok(Ref.search("130/80").some((hit) => hit.id === "htn"));
  assert.equal(Ref.search("nitrofurantoin", "targets").length, 0);
  assert.ok(Ref.search("").length > 30);
});

test("the reference never mentions storage or the network", () => {
  const src = fs.readFileSync(path.join(__dirname, "sg-ref.js"), "utf8");
  assert.equal(/localStorage|sessionStorage|indexedDB|supabase|fetch\(|XMLHttpRequest/i.test(src), false);
});
