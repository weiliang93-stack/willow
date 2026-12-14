# Consult templates

Search, browse and copy consult-note templates (In-Clinic and
Teleconsult) into the clinic system. Data comes from Supabase
`app_state` (`templates` / `teletemplates`), synced one-way from the
WILLOW Google Docs.

## Fill note

On a template's detail view, **Fill note** opens an interactive panel
so you can tick lines and type the details the template asks for,
then copy the finished note.

- **Phone / narrow screens:** a resizable, collapsible bottom sheet.
  The template stays visible above it. Inside the Clinic app the
  sheet sits in the templates iframe, so it does not cover the bottom
  tab bar or the floating teleconsult tracker.
- **Wide screens (900px and up):** a side panel. Drag its left edge to resize (300–760px, remembered on the device; double-click the edge to reset).

The original Copy buttons still copy the raw template. The panel's
**Copy note** copies the filled (or hand-edited) text.

### How a template becomes fields

The original template text is the source of truth. Nothing here writes
back to the Google Doc (`template-edit` / `template-add` are unchanged).

| Pattern | Becomes |
| --- | --- |
| `____` / `___` (3 or more underscores) | Text box |
| `x ___/7`, `X/7`, `X /7`, `x 2/52` (also `/12` and `/52`) | Duration text box, prefilled if a number is already there |
| `[History and O/E findings]` and similar, but not `[eg, ...]` | Text box |
| `LMP:`, `Name: ___`, `Height:____ Weight:____ BMI:____` | Labelled text boxes |
| A line that is only `BP`, `HR`, or `BP HR` | Vital text boxes |
| A whole line of short slash-separated options, e.g. `Caffeine/Smoking/Alcohol` | Checkboxes (tick to keep) |
| Positive symptom lines (`a/w sore throat`, `c/o cough`, `with fever`, `Fever x 2/7`, `itchy rash`, `+ve for …`) | Ticked = as written. Unticked = the note writes the negative (`no sore throat`). |
| Negative symptom lines (`no fever`, `-No fever`, `no pus discharge`, `-ve for …`) | Ticked = as written. Unticked = flips to the positive (`fever`) and shows a details box (`fever x 2 days, 38.5`). |
| Drug allergies / PMHx (`NKDA`, `No PMHx`, `Allergies:`, `PMHx:`) | Ticked = as written. Unticked = a free-text box; the note writes `Drug allergies: …` or `PMHx: …`, keeping the template's own label when it has one. |
| A quantity inside a line: `total times 4`, `x 3 days`, `x 20`, `BO 4 times`, `Tmax 38`, `T 36.5`, `RR 16`, `BP 130/80`, `2 days ago`, `for 14 days`, `MC for 10 days` | A small number box on the line's own row, ticked or unticked, showing the template's number. Type the real value and it replaces the number in place (`total times 4` → `total times 6`). Typing into an unticked line ticks it again. Up to 3 boxes per line. Ranges (`2-3 days`), ordinals (`1st`), thresholds (`> 37.5`, `more than 2`), `GCS 15` and denials are left as text. |
| Medication lines with a frequency (`Omeprazole 20mg BD x 20`, `Paracetamol 500mg 2 QDS-PRN x 30`, `Acyclovir 400mg 3 times a day x 5 days`) | A mini-editor on the row: dose box (`mg`, `ml`, `%`…), tablets-per-dose box, a frequency picker (OD / OM / ON / BD / TDS / QDS / nocte / PRN; the first frequency on the line) and the days / quantity box. Formulations in brackets (`(15mg/5ml)`) and ranges (`1-2`) stay as text. Lower-case codes stay lower case. Up to 5 boxes per line. |
| A bare measurement line: `Tmax`, `T`, `Temperature`, `RR`, `BP`, `HR`, `-total times` | A labelled blank; typing writes `Tmax 38.5`, `-total times 5`. |
| `A or B` in a short finding (`brown loose stools or watery stools`, `either contusion or rib fracture`) | Pick-one chips. Untouched keeps `A or B`; tapping one writes just that; tapping it again restores both. Not used in denials (`no fever or chills`), advice, lists of three, or where it would cut a phrase. |
| `right/left/both`, `Right/left/Bilateral` | Side chips (pick one); the unticked negative uses the picked side (`no left ear tinnitus`). |
| `X: Y/N` | Yes / No chips; writes `X: yes` or `X: no`. |
| Clock times (`at 1600hr`, `around 8.15pm`) | A time box. |
| History denials (`No travel history in the past 7 days`, `No new medications`) | Unchanged when ticked. Unticked with an empty box: omitted, as before. Unticked with details: `Travel history in the past 7 days: Bali`. |
| `a/w …` / `c/o …` lines that cannot be negated (`a/w heartburn worse at night`) | Unticked: a box; what you type replaces the line. If the part before a comma is a clean symptom (`a/w swelling, gradually worsening`) the untick writes `no swelling` instead. |
| A normal-vital line (`Temperature afebrile`, `T afebrile`, `afebrile`, `apyrexial`, `Temp: afebrile`, `HR regular`, `BP normal`, `normotensive`, `RR normal`, `SpO2 normal`, `pain score 0`, `HGT normal`, `Weight normal`) | Ticked = as written. Unticked = a small box for the actual value; the note writes the template's own label and the number (`Temperature 38.2`, `T 38.2`, `HR 110`). An empty box still omits the line. Compound exam lines (`alert, comfortable, afebrile`) are left as omit-only. |
| `Pain score /10` | A score blank; typing 4 writes `Pain score 4/10`. |
| Other lines (exam, plan, advice, meds/social/family history) | Ticked = as written. Unticked = omitted, with a quiet “omit” hint — only used when a line cannot be safely rewritten. |
| Section headings (`O/E`, `Imp`, `Plan`, …) | Left as headings |

Slashes between numbers or in doses (`BP 110/72`, `1mg/5ml`, `10mg/kg`) and between sides (`right/left/both`) are not option separators.
Slashes in denials stay as one line: `no nausea/vomiting` is not split.
Angle brackets such as `CRT<2s` or `<5mm` are not fields. Mid-sentence
lists such as `topical fusidic/clindamycin/erythromycin applied twice
daily` are also left as a single line.

### Render rules

1. If you don't change anything, the note matches the original template
   (newlines normalised to `\n`).
2. Unfilled text boxes keep the original blank (`___`, `X/7`, or
   `[placeholder]`) so the pasted note still shows where a value is
   needed.
3. Filled text boxes replace only the blank: `x ___/7` + `3` becomes
   `x 3/7`; `X/7` + `3` becomes `3/7`.
4. Symptom polarity (the line label updates live, and so does the
   preview):
   - Unticking a positive symptom writes the negative:
     `a/w sore throat` → `no sore throat`; `c/o cough x ___/7` →
     `no cough`; `Fever x 2/7` → `no fever`; `+ve for leukocytes` →
     `-ve for leukocytes`.
   - Unticking a simple negative writes the positive, with an optional
     details box: `no fever` → `fever`, or `fever x 2 days, 38.5` if
     you type in the box.
   - Unticking NKDA / no PMHx / `Allergies:` / `PMHx:` (and similar,
     case-insensitive) opens a free-text box and writes
     `Drug allergies: …` or `PMHx: …`, using the template's own label
     wording when it has one. Other history lines (meds, social,
     family) are not rewritten this way.
   - If a line cannot be safely flipped, unticking omits it, same as
     before, and a subtle “omit” hint is shown so that is obvious.
5. Number boxes: an untouched box (or one you empty) writes the
   template's own number, so an untouched note is still identical to the
   original. Unticking a positive line that carries a quantity drops
   the quantity from the negative (`a/w fever Tmax 38` → `no fever`);
   typing a number into that unticked line puts the positive back with
   your number (`a/w fever Tmax 39`). Unticking an include/omit line
   such as `total times 4` leaves it out, and typing `6` in its box
   brings it back as `total times 6`. Findings that already contain a
   negative or a normal result (`neck ROM full, pain free`,
   `cornea clear, no ulcers`, `Imp: …`, `constipation improved`) are
   omitted when unticked rather than prefixed with `no`.
6. Normal-vital lines (round 5): unticking `Temperature afebrile`
   (or `T afebrile`, bare `afebrile`, `apyrexial`, `HR regular` and
   similar short normal vitals) opens a box for the actual value and
   writes `Temperature 38.2` / `T 38.2` / `HR 110`, using the
   template's own label. An empty box still omits the line, and typing
   does not tick the line back to "afebrile".
7. Boxes stay live on unticked lines (round 4): on a positive or
   include/omit line every box (number, duration, blank, picker, Y/N)
   is still shown when the line is unticked, and using it ticks the
   line again (`Diarrhea x 1/7` unticked → `no diarrhea`; type 3 →
   `Diarrhea x 3/7`). Denial, allergy and PMHx lines keep their own
   untick meaning: their number boxes edit both the written and the
   flipped wording (`No positive swab test in the last 30days` →
   `positive swab test in the last 30days`).
8. Unticked options in a slash list are dropped; remaining options
   are joined with `/`. If none remain, the whole line is dropped.
   Neighbouring blank lines collapse to at most one when a line is
   omitted. Flipping a line's polarity does not punch a hole in the
   note.
9. If you type in the preview, that text is what Copy note uses.
   **Reset note from ticks** throws away the hand-edit and rebuilds
   the note from the ticks and text boxes.
10. Fixed lines (round 8) always stay in the note: the teleconsult
    opening (`Photo Identity Verified`, `Patient's current location
    confirmed` or `Current Location at home` / `Current Location confirmed`,
    `Teleconsult started`), `Red flags and return advice
    given…`, and `Limits of Teleconsult explained…`. They are matched
    by a case- and punctuation-insensitive prefix, so wording after
    that prefix can vary. The tick is locked (not toggleable). Dictation,
    reset, and polarity flips do not change them. Blanks in them stay
    editable. Other “red flags” wording (`no red flags`, `given red
    flag advice`) is left alone.

### Dictate (round 6)

The **Dictate** box at the top of the fill panel takes text from your
device's own dictation. Tap in the box, dictate, then press **Fill from
dictation**. The panel ticks, unticks and fills only the lines your words
give evidence for. Everything else stays as it was. Changed lines flash
briefly and a one-line summary says how many fields changed. Lines left
for you to check are marked with an amber bar and named in the summary.
**Undo** puts the panel back to how it was before the fill. **Clear**
empties the box.

How to dictate:

| Device | How | Language |
| --- | --- | --- |
| iPhone / iPad | Tap the mic on the keyboard | Settings → General → Keyboard → Dictation Languages: add **English (Singapore)** |
| Mac (Safari, Chrome, Edge) | Press **Fn** twice (or the mic key) | System Settings → Keyboard → Dictation → Language: **English (Singapore)** |
| Windows (any browser) | **Win + H** (voice typing) | Settings → Time & language → Language & region / Speech: English (Singapore) if listed, otherwise English (UK) |
| Android | Tap the mic on Gboard | Gboard → Voice typing → Languages: English (Singapore) |

Setting the dictation language to English (Singapore) helps with local
words like "lao sai", "pengsan" and "giddy".

What it understands (all matching is keyword rules in
`TemplateFill.applyDictation`, in `template-fill.js`):

- **Symptoms, with negation in the same clause.** "no fever", "denies
  cough", "not vomiting", "without", "nil", "never have", "don't / dun /
  no have". Clauses split at full stops and at "but / however / though".
  "no fever, cough or runny nose" denies all three, while "no fever,
  vomited 4 times" denies only fever.
- **Contradictions and doubt leave the line alone.** "fever yesterday but
  not today", "got diarrhoea but now ok already" and "not sure got fever
  or not" change nothing.
- **Singlish.** "got fever / got cough got phlegm" mean present. The
  particles lah, leh, lor, meh, sia, liao, hor and "already" are stripped
  first, so they never flip a meaning. Phrases understood: lao sai / lau
  sai / stomach run / loose stools → diarrhoea; throw up → vomiting;
  pengsan / pen san → syncope; giddy / head spin → giddiness; tummy /
  stomach pain / stomach jialat → abdominal pain; flu → runny nose; throat
  itchy → sore throat; chesty / cannot breathe properly → breathless;
  cannot eat / no appetite → poor intake; cannot sleep → insomnia; body
  ache / body pain. "Cannot tahan" and "heaty" are ignored. "Lousy" only
  counts as lao sai when a count, "stool" or "since" follows it.
- **Durations and counts.** "2 days", "since yesterday / last night" (1
  day), "3 days ago" go into `x _/7` and `x _/52` boxes. "vomited 4
  times" and "lao sai 5 times" go into a count box such as `-total times`.
- **Spoken numbers.** "thirty eight point two" and "38 point 2" both become
  38.2, "three times" becomes 3, and "130 over 80" becomes 130/80.
- **Vitals.** Temperature / Tmax, BP, HR / pulse, SpO2 / sats, RR and pain
  score fill the matching boxes, or the value box on "Temperature
  afebrile".
- **Allergies and PMHx.** "no known drug allergies" keeps NKDA ticked.
  "allergic to penicillin" unticks it and writes `DA: penicillin`.
  "history of hypertension" fills a general PMHx line. "family history
  of…" and "no history of…" do not.
- **Medicines.** When you name the drug: dose (mg / ml), frequency (once a
  day → OD, twice a day → BD, three times a day → TDS, four times a day →
  QDS, at night → ON, in the morning → OM, when needed → PRN), and "for N
  days".
- **Chips.** It picks an A-or-B option when you say one of its distinctive
  words ("watery stools"). It picks a side (left / right / both) when you
  say the side with the line's own words ("left ear"). It sets Y/N from
  the label ("got heat intolerance").

**Questions and answers (round 7).** You can leave dictation running
through the whole consult. The matcher tells your questions from the
patient's answers without speaker labels and without question marks. A
symptom named in a question is not a finding on its own: "any fever" asks,
and the reply decides.

- **What counts as a question:** "any X", "do you have X", "have you been
  X", "is there X", "how about X", "still X?", "got X or not", "X got or
  not", "X ah?" (or "X ah" followed by an answer), anything ending in a
  question mark, and "how many times / how many days / since when / how
  long / how high".
- **The reply** is the words right after the question, up to the next
  question. Yes: yes, yeah, ya, yah, got, have, can, a bit, a little bit.
  No: no, nope, not really, don't / dun / no have, never, nothing. "2 days",
  "three times" or "since yesterday" after a yes (or a "how many" question)
  fill the duration and count boxes. A bare "3 times" or "two days" with
  no yes also counts as a yes.
- **Several symptoms in one question** ("any fever or cough?"): a bare no
  denies all of them under the usual one-line rule. A bare yes is not
  guessed; the lines are marked amber. Naming one ("cough") resolves it.
- **Unclear, long, contradictory or missing answers** ("not sure", "yes
  but not today", "yes no", a question with no reply) change nothing, and
  the lines are marked amber and counted in the summary, e.g.
  "2 fields updated; Q&A: 4 applied, 1 flagged".
- **Not an answer:** if the patient volunteers something ("I vomit 3 times
  since yesterday") it is read as an ordinary statement, as before.
  "I don't have any fever" is the patient talking, not a question.
- **Allergies and past history:** "any allergies? no" keeps NKDA, "any drug
  allergy? yes penicillin" fills it; "any history of X? yes" fills PMHx.

Questions and answers help, but a short summary at the end ("no fever, 2
days of cough, sore throat, allergic to penicillin") is still the most
accurate way to dictate, because there is no guessing who said what.

It changes symptom lines only above the first O/E, Imp or Plan heading,
so advice text is never touched. A line that lists several symptoms is
unticked only when every symptom on it was contradicted. "Vomited 3 times"
against `no nausea/vomiting` is flagged for you, not changed, because
nausea was not mentioned.

**Privacy.** The matching is plain JavaScript running in the page. It
makes no network calls, uses no AI and does not use the browser's Web
Speech API. The dictation text is not saved anywhere: not in
localStorage, not in Supabase, and not in the note unless you copy it in.
It is wiped when the panel closes. The box has browser spellcheck turned
off, because Chrome's "enhanced spell check" can send typed text to
Google. The e2e test asserts that the page makes no fetch, XHR or beacon
calls and writes nothing to localStorage while filling. One thing the app
cannot control is the dictation itself, which is done by your phone or
computer's operating system. Apple does supported languages on-device on
recent iPhones and Apple silicon Macs. Otherwise, and for some languages,
the audio goes to Apple's servers (System Settings → Keyboard →
Dictation says which applies). Windows voice typing uses Microsoft's
online speech service. Gboard can work offline once you download the
offline language pack. If that matters for a consult, type into the box
instead: the matcher works the same on typed text.

### Tests

```bash
node --test templates-app/template-fill.test.cjs templates-app/template-fill-polarity.test.cjs templates-app/template-fill-numbers.test.cjs templates-app/template-fill-round4.test.cjs templates-app/template-fill-round5.test.cjs templates-app/template-fill-dictation.test.cjs templates-app/template-fill-fixed.test.cjs templates-app/template-fill-speed.test.cjs templates-app/consult-speed.test.cjs templates-app/paeds-dose.test.cjs templates-app/clinical-scores.test.cjs templates-app/consult-tools.test.cjs templates-app/chronic-review.test.cjs templates-app/patient-copy.test.cjs templates-app/sg-ref.test.cjs templates-app/recent-copies.test.cjs templates-app/phase4-tools.test.cjs templates-app/phase5-tools.test.cjs templates-app/fill-panel.e2e.cjs templates-app/phase2.e2e.cjs templates-app/phase3.e2e.cjs templates-app/phase4.e2e.cjs templates-app/phase5.e2e.cjs
```

The e2e test opens a mock Clinic shell (tab bar + dummy float tracker)
at phone width and a wide viewport, using fictional templates only.

## Search and keys

The list matches titles, acronyms (`URTI` for upper respiratory tract
infection), close spellings, and the shorthand a GP types: URTI, AGE,
UTI, HLD, DM, HTN, GORD, eczema, gout, MC, memo, referral.

- `/` focuses search
- Ctrl/Cmd+K, or the Jump button, opens the command palette
- Up/Down moves through the results, Enter opens one
- Ctrl/Cmd+Enter copies the filled note (or the raw template if Fill
  note is closed)
- Esc resets a note you have started, then closes the panel; on the
  list it clears the search

Starred templates stay above the categories. Recent ones (the last
eight opened, ids only) sit under them. If the server cannot be
reached, the list says it is showing the saved copy.

## Speed tools in Fill note

Above the fields:

- **1d / 2d / 3d / 1w** on each duration blank (`x ___/7` takes 1, 2, 3
  or 7; a `/52` blank takes 1w as 1).
- **MC** chips write an inclusive Singapore date (UTC+8). Two days
  starting 12 Dec 2026 is `2 days MC from 12 Dec 2026 to 13 Dec 2026`.
  One day is `1 day MC on 12 Dec 2026`. The same tap fills an MC
  number already in the template.
- **Safety-net, Fit for work, Fit for school, NKDA, No PMHx** insert
  that line once.
- **Pick one** for a whole line of `mild / moderate / severe`,
  `clear / turbid / cloudy`, or `L / R / bilateral`. Tap again to
  restore the original slash line. The same words inside a sentence
  get their own chips.
- **Add complaint** appends another template's history and plan
  (not the exam, impression, advice, or the fixed teleconsult lines)
  under that template's title. Lines already in the note are not
  copied again, and filled fields stay.

The preview dock under the fields says when the note still matches
the template, and lists up to four lines that differ. On a wide
screen it stays at the bottom of the side panel, above Copy note.

## Paeds dose, scores, snippets, referral

These stay in the browser. They do not call an API, and they do not
store a name, NRIC, phone number, or date of birth.

- **Paeds dose** — weight in kg (1–120) and an optional age. Paracetamol,
  ibuprofen, cetirizine, amoxicillin (standard or high-dose AOM),
  Augmentin, and prednisolone, with the adult max applied before the
  volume is rounded to the nearest 0.5 mL. Insert adds one plan line;
  Undo insert and Reset note from ticks take it back.
- **Scores** — Centor/McIsaac, CRB-65, Ottawa ankle, Wells DVT,
  CHA2DS2-VASc, CKD-EPI 2021 eGFR (µmol/L, or mg/dL), BMI with the
  Singapore HPB Asian cutoffs, and PHQ-2 / GAD-7. Insert into note
  adds one summary line.
- **Snippets** — the five built-in chips stay. **+** / **Manage** stores
  personal label + text in `localStorage`
  (`willow_templates_custom_snippets_v1`). Restore defaults clears only
  those.
- **Referral / Memo** — specialist, A&E, polyclinic, or a medical memo.
  Destination chips are SGH, CGH, KKH, TTSH, NUH, SKH, and Polyclinic.
  The summary starts from the note preview. Copy letter does not save it.

In Teleconsult mode, when this page is inside Clinic, **Copy + WC** and
**Copy + FHG** sit beside Copy note. They copy the note and add one
Whitecoat (with meds) or Fullerton case on the tracker. The toast undoes
that add. Opened on its own, the templates page does not show those buttons.
On a narrow screen inside Clinic the row stacks and keeps a right-hand
gutter, so the three buttons stay clear of the parent Float button.

## Chronic, patient copy, reference

Still inside Fill note, and still only on this device:

- **Chronic** opens a short form: HbA1c, LDL, blood pressure, eGFR, uACR,
  last eye screening, last foot screening, and ticks for a Healthier SG
  care-plan review, lifestyle counselling, good adherence, and home
  readings. Every field is optional. An eye or foot date more than 12
  months before today's Singapore date is marked overdue. HbA1c under 7%,
  LDL under 2.6 mmol/L, and BP under 140/90 are called at the general
  target. **Insert into note** adds the block to the Plan. **Undo** and
  **Reset note from ticks** remove it. The form is not saved.
- **Patient copy** rewrites the plan — medicines and how often, the MC,
  and the safety-net — as plain language for the teleconsult chat. Edit
  the box, then **Copy for patient**. It is not saved.
- **SG Ref** is an offline filter with four tabs: MOH targets (HbA1c by
  profile, BP <140/90 or <130/80, LDL <1.4 / <1.8 / <2.6 / <3.4),
  first-line antibiotics and penicillin-allergy alternatives, pregnancy
  and breastfeeding (Safe / Caution / Avoid), and G6PD drugs plus local
  triggers (fava beans, mothballs, medicated oils, henna). **Insert G6PD
  counselling** adds one line to the Plan.
- **Recent (N)** lists the last five notes you copied. It lives in memory
  only, drops entries older than two hours, and disappears when the tab
  closes. **Re-copy** copies one again. **Clear all** empties the list.
  The button is hidden when there is nothing to show.

## Vaccines, certificates, EDD, converters, bundles

Still inside Fill note, and still only on this device:

- **Vaccines** asks for age (years, or months for an infant) and sex,
  plus optional pregnancy and chronic disease flags. It lists NAIS
  adult vaccines, the NCIS age-band reminder, and Screen for Life
  checks. **Insert counselling** adds the ticked lines to the Plan.
  **Undo** and **Reset note from ticks** take them back. Nothing is saved.
- **Certs** writes a light-duty line (1d, 3d, 5d, 1w, 2w, inclusive
  Singapore dates), an excuse from PE / CCA / swimming, a fit-to-return
  line, or a fitness-to-fly note (28-week certificate window, 36 weeks
  singleton, 32 weeks multiple). **Insert into note** and **Copy
  certificate** do not store the text.
- **EDD** takes an LMP or a scan date plus weeks and days. It shows
  gestation, trimester, Naegele EDD (+280 days), and the FTS/NIPT,
  Tdap, anomaly, OGTT, and GBS windows. **Insert into note** adds one
  antenatal line.
- **Convert** covers steroid equivalents (prednisolone 5 mg,
  hydrocortisone 20 mg, methylprednisolone 4 mg, dexamethasone 0.75 mg,
  betamethasone 0.75 mg), corrected calcium in mmol/L and g/L
  (`Ca + 0.02 × (40 − albumin)`), HbA1c and eAG (ADAG, plus mmol/mol),
  and glucose, cholesterol, and triglyceride mmol/L ↔ mg/dL.

**Bundles** sit on the template list. Three examples (URTI, AGE, gout)
show until you save your own. **Save bundle** in Fill note stores the
template id, mode, MC chip, snippet ids, and an optional plan line in
`willow_templates_bundles_v1`. Tapping one opens that template, opens
Fill note, and applies the MC and snippets. **Manage** exports and
imports starred template ids, custom snippets, and bundles as one JSON
file. The file has no note text and no patient details. It also includes
pinned tool ids.

## Jump, dengue, derm, and print

Ctrl/Cmd+K, or **Jump**, opens a palette over both In-Clinic and
Teleconsult templates and the clinical tools (including Centor, eGFR,
G6PD, dengue, and derm). `/` still focuses the template search. A tool
such as G6PD, Paeds dose, eGFR, EDD, dengue, or Convert opens from the
list with no template selected.

**Tools** in Fill note opens the same set in groups. Up to four pins
sit beside it. The defaults are Paeds, Scores, SG Ref, and
Dengue/Acute. Pins are stored in `willow_templates_pinned_tools_v1`
and in the settings backup.

**Dengue / Acute** is an offline card: dengue warning signs and
follow-up (paracetamol only, no NSAIDs), IM adrenaline and acute
asthma doses, chest-pain and stroke 995 criteria, and a filterable
MD131 list (immediate / 24h versus 72h). **Insert dengue safety-net**
adds one plan line when a note is open.

**Derm / ENT** is the steroid ladder (mild hydrocortisone through
clobetasol), a fingertip-unit calculator (1 adult FTU ≈ 0.5 g), red-eye
flags with a warning against unmonitored steroid drops, and ear drops
that stay with ciprofloxacin or ofloxacin if the drum may be
perforated. **Insert derm counselling** adds one plan line.

**Print** in Referral / Memo, Certs, and Patient copy prints that text
on A4 or A5 without the app chrome. Nothing is saved, and none of this
calls the network.

## Template health

**Audit** on the template list runs the fill parser in the browser and
lists unparsed blanks, ambiguous slash lists, long multi-symptom lines,
and duplicate titles. A row opens that template in the existing diff
editor. It does not change the Google Doc.

## Offline

`manifest.webmanifest` and `sw.js` cache the clinic and templates shell.
API calls stay network-first so a failure still uses the saved
localStorage copy.

## Dictate

Unchanged privacy: matching is plain JavaScript in the page, with no
network call and no save. After Fill from dictation, each changed
field has an Undo button; Undo all puts every field back. The matcher
also hears MC days (`MC for 2 days`, `2 days MC`), blood pressure
spoken as `128 76` as well as `128 over 76`, `nocte`, and a few more
local phrases (UTI, gout, eczema, heartburn / GORD, nose block,
gastric pain).

## Editing a template

**Review changes** shows a line diff against the text you opened.
Nothing is sent to the Google Doc until **Save to doc**. **Undo**
restores the draft. After a successful save, **Undo save** writes the
previous body back once.
