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
| Other non-heading lines, including `-No fever` | Include / omit checkbox, on by default |
| Section headings (`O/E`, `Imp`, `Plan`, …) | Left as headings |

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
4. Unticked lines are dropped. Unticked options are dropped from a
   slash list; remaining options are joined with `/`. If none remain,
   the whole line is dropped.
5. If you type in the preview, that text is what Copy note uses.
   **Reset note from ticks** throws away the hand-edit and rebuilds
   the note from the ticks and text boxes.

### Tests

```bash
node --test templates-app/template-fill.test.cjs templates-app/fill-panel.e2e.cjs
```

The e2e test opens a mock Clinic shell (tab bar + dummy float tracker)
at phone width and a wide viewport, using fictional templates only.
