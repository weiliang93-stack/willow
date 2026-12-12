// Offline Singapore GP quick reference. Reminder text only.
// No network, no storage, no patient details.
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SgRef = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  const G6PD_LINE = "G6PD: avoid nitrofurantoin, co-trimoxazole (Bactrim) and other sulfa drugs, dapsone, primaquine, methylene blue, rasburicase and phenazopyridine. Use high-dose aspirin, ciprofloxacin and chloramphenicol only with caution. For a urine infection, cephalexin, Augmentin or fosfomycin are safer. Usual-dose paracetamol or ibuprofen is suitable for pain or fever. Also avoid fava beans (kacang parang), mothballs, henna, and menthol, camphor or methyl salicylate oils (Axe oil, Tiger Balm, Yu Yee oil, Zam-Buk), especially in infants and children.";

  function item(id, title, body, extra) {
    const row = { id: id, title: title, body: body, aliases: [], band: "", status: null };
    if (extra) {
      if (extra.aliases) row.aliases = extra.aliases;
      if (extra.band) row.band = extra.band;
      if (extra.status) row.status = extra.status;
      if (extra.group) row.group = extra.group;
    }
    row.hay = [row.band, row.group, row.title, row.body]
      .concat(row.aliases)
      .concat(row.status ? [row.status.t1, row.status.t2, row.status.t3, row.status.bf] : [])
      .join(" ")
      .toLowerCase();
    return row;
  }

  function preg(id, group, drug, t1, t2, t3, bf, note, aliases) {
    return item(id, drug, note, {
      group: group,
      band: group,
      status: { t1: t1, t2: t2, t3: t3, bf: bf },
      aliases: aliases || [],
    });
  }

  const TABS = [
    {
      id: "targets",
      label: "Targets",
      title: "MOH CPG targets",
      blurb: "Quick reminder of usual targets. Confirm the person's own target before you change treatment.",
      items: [
        item("hba1c", "Diabetes — HbA1c", "Most non-pregnant adults: <7.0%.\nYounger, short duration, low hypoglycaemia risk: <6.5%.\nOlder, frail, or recurrent hypoglycaemia: <8.0%.\nPregnancy: individualised, usually tighter than 7%.", { aliases: ["hba1c", "a1c", "dm", "diabetes"] }),
        item("htn", "Hypertension", "General: <140/90 mmHg.\nDiabetes, CKD, or high cardiovascular risk: <130/80 mmHg.", { aliases: ["bp", "blood pressure", "htn", "130/80", "140/90"] }),
        item("ldl", "Lipids — LDL cholesterol", "Very high CV risk: <1.4 mmol/L.\nHigh CV risk: <1.8 mmol/L.\nModerate CV risk: <2.6 mmol/L.\nLow CV risk: <3.4 mmol/L.", { aliases: ["ldl", "cholesterol", "lipid", "1.4", "1.8", "2.6", "3.4"] }),
      ],
    },
    {
      id: "antibiotics",
      label: "Antibiotics",
      title: "Antibiotics (SG GP)",
      blurb: "Adult oral reminders for when an antibiotic is actually needed. Check allergies, pregnancy, G6PD and the local bug before you prescribe.",
      items: [
        item("pharyngitis", "Acute pharyngitis / tonsillitis", "First-line: penicillin V 500 mg BD for 10 days, or amoxicillin 500 mg TDS for 10 days, when a bacterial sore throat is likely.\nPenicillin allergy: cephalexin 500 mg BD for 10 days if the reaction was not severe. Clarithromycin or azithromycin if the reaction was severe.\nMost sore throats are viral.", { aliases: ["strep", "tonsillitis", "sore throat", "amoxicillin", "penicillin"] }),
        item("aom", "Acute otitis media", "First-line: amoxicillin (high dose in children; adults 500 mg to 1 g TDS for 5 days).\nPenicillin allergy: cefuroxime if the reaction was not severe. Azithromycin or clarithromycin if it was severe.\nMany children settle without an antibiotic.", { aliases: ["ear", "otitis", "aom"] }),
        item("sinusitis", "Acute bacterial sinusitis", "First-line: amoxicillin-clavulanate for 5 days.\nPenicillin allergy: doxycycline, or cefuroxime if the reaction was not severe.\nViral colds do not need an antibiotic.", { aliases: ["sinus", "augmentin"] }),
        item("cap", "Outpatient community pneumonia", "First-line: amoxicillin 500 mg TDS for 5 days, if well enough to be at home (CRB-65 0).\nIf an atypical bug is likely: doxycycline or clarithromycin.\nPenicillin allergy: doxycycline or clarithromycin.\nSend in anyone who is breathless, confused, or hypotensive.", { aliases: ["cap", "pneumonia", "chest infection"] }),
        item("uti", "Uncomplicated UTI / cystitis", "First-line: nitrofurantoin for 5 to 7 days if eGFR allows, or cephalexin, or fosfomycin 3 g once. Non-pregnant adults.\nPenicillin allergy: nitrofurantoin or fosfomycin. Cephalexin only if the reaction was not severe.\nAvoid nitrofurantoin in G6PD and near term.", { aliases: ["cystitis", "uti", "nitrofurantoin", "fosfomycin", "urine"] }),
        item("pyelo", "Pyelonephritis", "Only if well enough for tablets. Otherwise refer.\nFirst-line: ciprofloxacin, or co-amoxiclav, guided by culture and local resistance.\nPenicillin allergy: ciprofloxacin.\nRefer if pregnant, vomiting, septic, or not improving.", { aliases: ["pyelonephritis", "kidney infection", "ciprofloxacin"] }),
        item("cellulitis", "Cellulitis", "First-line: cephalexin 500 mg QDS, or flucloxacillin / cloxacillin 500 mg QDS, for 5 days. Non-purulent, outpatient.\nPenicillin allergy: clindamycin, or clarithromycin.\nMark the edge and review if it is spreading.", { aliases: ["skin", "fluclox", "cloxacillin"] }),
        item("gastro", "Acute bacterial gastroenteritis", "First-line: usually no antibiotic. Fluids.\nWhen an antibiotic is indicated (severe illness, dysentery, or a high-risk person): azithromycin.\nPenicillin allergy: azithromycin is not a penicillin.\nDo not use ciprofloxacin routinely. Resistance is common here.", { aliases: ["gastroenteritis", "diarrhoea", "diarrhea", "dysentery", "azithromycin"] }),
      ],
    },
    {
      id: "pregnancy",
      label: "Pregnancy",
      title: "Pregnancy and lactation",
      blurb: "Safe / Caution / Avoid for common GP drugs. A reminder, not a prescription. Check a current reference if you are unsure.",
      items: [
        preg("pcm", "Analgesics", "Paracetamol", "Safe", "Safe", "Safe", "Safe", "First choice for pain and fever.", ["acetaminophen"]),
        preg("ibu", "Analgesics", "Ibuprofen", "Caution", "Caution", "Avoid", "Caution", "Avoid in the third trimester (ductus arteriosus). Caution while breastfeeding.", ["nsaid", "brufen"]),
        preg("asa", "Analgesics", "Aspirin (analgesic dose)", "Avoid", "Avoid", "Avoid", "Avoid", "Analgesic doses are avoided. Low-dose aspirin for obstetric indications is a separate decision.", ["aspirin"]),
        preg("codeine", "Analgesics", "Codeine", "Caution", "Caution", "Caution", "Avoid", "Sedation and, near term, neonatal withdrawal. Avoid while breastfeeding.", []),
        preg("loratadine", "Antihistamines", "Loratadine", "Safe", "Safe", "Safe", "Safe", "Preferred non-sedating antihistamine.", ["clarityne"]),
        preg("cetirizine", "Antihistamines", "Cetirizine", "Safe", "Safe", "Safe", "Safe", "Non-sedating antihistamine, suitable in pregnancy and breastfeeding.", ["zyrtec"]),
        preg("chlorpheniramine", "Antihistamines", "Chlorpheniramine", "Caution", "Caution", "Caution", "Caution", "Sedating. Use only if a non-sedating option will not do.", ["piriton"]),
        preg("amox", "Antibiotics", "Amoxicillin / Augmentin", "Safe", "Safe", "Safe", "Safe", "Penicillins are the usual first choice when an antibiotic is needed.", ["co-amoxiclav", "augmentin", "amoxicillin"]),
        preg("cephalexin", "Antibiotics", "Cephalexin", "Safe", "Safe", "Safe", "Safe", "Common alternative, including for urine infection.", ["keflex"]),
        preg("erythro", "Antibiotics", "Erythromycin", "Caution", "Safe", "Safe", "Safe", "Early use has a weak link with infantile pyloric stenosis.", []),
        preg("azithro", "Antibiotics", "Azithromycin", "Caution", "Caution", "Caution", "Safe", "Less pregnancy data than penicillin. Often used when a macrolide is needed.", []),
        preg("clarithro", "Antibiotics", "Clarithromycin", "Avoid", "Avoid", "Avoid", "Caution", "Animal data are unfavourable. Prefer another macrolide.", []),
        preg("nitro", "Antibiotics", "Nitrofurantoin", "Caution", "Caution", "Avoid", "Caution", "Avoid at term and in G6PD. Avoid while breastfeeding if the infant may have G6PD.", ["macrobid"]),
        preg("cipro", "Antibiotics", "Ciprofloxacin", "Avoid", "Avoid", "Avoid", "Caution", "Avoid in pregnancy. A short course is sometimes used while breastfeeding if there is no safer drug.", ["quinolone"]),
        preg("doxy", "Antibiotics", "Doxycycline", "Avoid", "Avoid", "Avoid", "Avoid", "Teeth and bone. Avoid in pregnancy and breastfeeding.", ["tetracycline"]),
        preg("bactrim", "Antibiotics", "Co-trimoxazole", "Avoid", "Caution", "Avoid", "Avoid", "Folate antagonist in the first trimester, kernicterus risk near term, and avoided in G6PD.", ["bactrim", "septrin", "sulfamethoxazole"]),
        preg("metro", "Antibiotics", "Metronidazole", "Caution", "Caution", "Caution", "Caution", "Avoid the high single dose. A divided course is the usual choice.", ["flagyl"]),
        preg("antacid", "GI / reflux", "Antacid / alginate", "Safe", "Safe", "Safe", "Safe", "Calcium or magnesium antacids and alginate. Go easy on high-sodium products.", ["gaviscon"]),
        preg("omeprazole", "GI / reflux", "Omeprazole", "Safe", "Safe", "Safe", "Safe", "Usual proton-pump inhibitor when simple antacids are not enough.", ["ppi", "omeprazole"]),
        preg("famotidine", "GI / reflux", "Famotidine", "Safe", "Safe", "Safe", "Safe", "H2 blocker, suitable in pregnancy and breastfeeding.", []),
        preg("domperidone", "GI / reflux", "Domperidone", "Caution", "Caution", "Caution", "Caution", "Use the lowest dose for the shortest time.", ["motilium"]),
        preg("loperamide", "GI / reflux", "Loperamide", "Caution", "Caution", "Caution", "Caution", "Not if there is fever or blood in the stool.", ["imodium"]),
        preg("ors", "GI / reflux", "Oral rehydration salts", "Safe", "Safe", "Safe", "Safe", "First treatment for watery diarrhoea.", ["ors", "hydration"]),
        preg("pred", "Steroids", "Prednisolone (short course)", "Caution", "Caution", "Caution", "Safe", "Use if needed, at the lowest dose. Preferred over dexamethasone while breastfeeding.", ["steroid", "prednisolone"]),
        preg("hc", "Steroids", "Hydrocortisone 1% cream", "Safe", "Safe", "Safe", "Safe", "Small areas and short courses. Safe topical steroid.", ["topical steroid"]),
        preg("saline", "Nasal sprays", "Saline nasal spray", "Safe", "Safe", "Safe", "Safe", "First choice for a blocked nose.", ["saline"]),
        preg("budesonide", "Nasal sprays", "Budesonide / fluticasone nasal", "Safe", "Safe", "Safe", "Safe", "Very little is absorbed. Suitable for allergic rhinitis.", ["nasonex", "fluticasone", "budesonide", "steroid spray"]),
        preg("oxymet", "Nasal sprays", "Oxymetazoline", "Caution", "Caution", "Caution", "Caution", "A few days only, so rebound congestion does not set in.", ["afrin", "iliadin", "decongestant"]),
        preg("clotrimazole", "Topicals", "Clotrimazole topical", "Safe", "Safe", "Safe", "Safe", "Cream or pessary for thrush or tinea.", ["canesten"]),
        preg("mupirocin", "Topicals", "Mupirocin", "Safe", "Safe", "Safe", "Safe", "Small areas of impetigo.", ["bactroban"]),
        preg("fusidic", "Topicals", "Fusidic acid topical", "Safe", "Safe", "Safe", "Safe", "Short course on a small area.", ["fucidin"]),
        preg("permethrin", "Topicals", "Permethrin", "Safe", "Safe", "Safe", "Safe", "Usual treatment for scabies.", ["scabies"]),
        preg("retinoid", "Topicals", "Topical retinoid", "Avoid", "Avoid", "Avoid", "Avoid", "Avoid tretinoin and adapalene in pregnancy and breastfeeding.", ["tretinoin", "adapalene", "differin"]),
      ],
    },
    {
      id: "g6pd",
      label: "G6PD",
      title: "G6PD contraindicated drugs and local triggers",
      blurb: "Haemolysis risk. Ask before nitrofurantoin, sulfa drugs, and medicated oils in infants.",
      items: [
        item("nitrofurantoin", "Nitrofurantoin", "Strictly avoid. High haemolysis risk.", { band: "Strictly avoid", aliases: ["macrobid", "uti"] }),
        item("bactrim-g6", "Co-trimoxazole (Bactrim / sulfamethoxazole-trimethoprim)", "Strictly avoid. High haemolysis risk.", { band: "Strictly avoid", aliases: ["bactrim", "septrin", "sulfonamide"] }),
        item("dapsone", "Dapsone", "Strictly avoid. High haemolysis risk.", { band: "Strictly avoid", aliases: [] }),
        item("primaquine", "Primaquine", "Strictly avoid. High haemolysis risk.", { band: "Strictly avoid", aliases: ["malaria"] }),
        item("methylene", "Methylene blue", "Strictly avoid. High haemolysis risk.", { band: "Strictly avoid", aliases: [] }),
        item("rasburicase", "Rasburicase", "Strictly avoid. High haemolysis risk.", { band: "Strictly avoid", aliases: [] }),
        item("phenazopyridine", "Phenazopyridine", "Strictly avoid. High haemolysis risk.", { band: "Strictly avoid", aliases: ["pyridium"] }),
        item("sulfonamides", "Sulfonamides", "Strictly avoid. High haemolysis risk. Includes sulfa antibiotics.", { band: "Strictly avoid", aliases: ["sulfa", "sulfamethoxazole"] }),
        item("aspirin-hd", "High-dose aspirin", "Caution. Avoid high doses. Low-dose aspirin is a separate decision.", { band: "Caution / avoid high dose", aliases: ["aspirin"] }),
        item("cipro-g6", "Ciprofloxacin / norfloxacin", "Caution. Use only if there is no safer option.", { band: "Caution / avoid high dose", aliases: ["quinolone", "norfloxacin"] }),
        item("chloramphenicol", "Chloramphenicol", "Caution. Avoid high doses.", { band: "Caution / avoid high dose", aliases: [] }),
        item("uti-swap", "UTI in G6PD", "Use cephalexin, Augmentin, or fosfomycin. Avoid nitrofurantoin and Bactrim.", { band: "Safe GP alternatives", aliases: ["cephalexin", "augmentin", "fosfomycin", "urine"] }),
        item("pain-swap", "Pain or fever in G6PD", "Standard-dose paracetamol or ibuprofen.", { band: "Safe GP alternatives", aliases: ["paracetamol", "ibuprofen", "pain", "fever"] }),
        item("fava", "Fava beans", "Broad beans, also called kacang parang. A local food trigger.", { band: "Singapore local triggers", aliases: ["kacang parang", "broad beans", "beans"] }),
        item("mothballs", "Naphthalene mothballs", "A local household trigger. Keep them away from children and stored clothes.", { band: "Singapore local triggers", aliases: ["naphthalene", "mothball", "camphor balls"] }),
        item("oils", "Medicated oils", "Menthol, camphor and methyl salicylate oils: Axe oil, Tiger Balm, Yu Yee oil, Zam-Buk. Especially in infants and children.", { band: "Singapore local triggers", aliases: ["axe", "tiger balm", "yu yee", "zam-buk", "zam buk", "menthol", "camphor", "methyl salicylate"] }),
        item("henna", "Henna", "A local trigger, including skin paint. Avoid, especially in children.", { band: "Singapore local triggers", aliases: ["henna"] }),
      ],
    },
  ];

  function search(query, tabId) {
    const words = String(query || "").toLowerCase().trim().split(/\s+/).filter(Boolean);
    const tabs = tabId ? TABS.filter(function (tab) { return tab.id === tabId; }) : TABS;
    const hits = [];
    tabs.forEach(function (tab) {
      tab.items.forEach(function (row) {
        if (!words.length || words.every(function (word) { return row.hay.indexOf(word) !== -1; })) {
          hits.push({ tab: tab.id, id: row.id, title: row.title, band: row.band });
        }
      });
    });
    return hits;
  }

  function tab(id) {
    return TABS.find(function (row) { return row.id === id; }) || null;
  }

  function drugs(tabId, band) {
    const found = tab(tabId);
    if (!found) return [];
    return found.items.filter(function (row) {
      return !band || row.band === band;
    });
  }

  return {
    TABS: TABS,
    G6PD_LINE: G6PD_LINE,
    search: search,
    tab: tab,
    drugs: drugs,
  };
});
