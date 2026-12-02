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
- **Wide screens (900px and up):** a side panel.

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

### Tests

```bash
node --test templates-app/template-fill.test.cjs templates-app/template-fill-polarity.test.cjs templates-app/template-fill-numbers.test.cjs templates-app/template-fill-round4.test.cjs templates-app/template-fill-round5.test.cjs templates-app/fill-panel.e2e.cjs
```

The e2e test opens a mock Clinic shell (tab bar + dummy float tracker)
at phone width and a wide viewport, using fictional templates only.
