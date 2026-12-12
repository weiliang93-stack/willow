# Clinic

One phone page for consult templates and the teleconsult case tracker.
After merge it is served at
https://weiliang93-stack.github.io/willow/clinic/

Templates stay in their own page (`templates-app/`), loaded in an
iframe, so that app's search, Fill note, and copy buttons are the same
whether you open Clinic or the templates page directly. The tracker is
not iframed: its float window has to open from the top-level page.
Switching tabs does not hide a float that is already open, and the
template sheet cannot cover the tab bar or that float.

The template tools (shorthand search, keyboard, duration and MC chips,
snippets, a second complaint, dictation undo, and the edit diff) live
in `templates-app/`. See `templates-app/README.md`. Nothing on this
page writes `app_state` itself; starring still goes through the
templates app, and End shift still goes through the tracker.

Teleconsult mode inside this shell adds **Copy + WC** and **Copy + FHG**
next to Copy note. Each copies the filled note and asks this page, via
`postMessage`, to add one Whitecoat with-meds case or one Fullerton
case on the live tracker (the same counters and `localStorage` key the
tracker already uses). A toast can undo that tap. The templates page
hides those buttons when it is not inside this shell. On a narrow
screen the copy row leaves a clear space at the right, so those three
buttons stay tappable beside the orange Float button. The tracker also
has **Copy shift tally**, which copies today's Singapore date plus the
Whitecoat and Fullerton counts.

Chronic review, the patient-chat rewrite, the offline Singapore
reference, and the short list of recent copies all live in the
templates page. So do the vaccine checker, certificates, EDD calculator,
unit converters, and consult bundles. They stay on this device. The
bundles and the settings backup are template ids, snippets, labels,
and pinned tool ids in localStorage. None of them change `app_state`.
Jump (Ctrl/Cmd+K) searches both template sets and the clinical tools.
Fill note keeps a Tools button and up to four pins, plus offline
dengue and derm cards. Print on a referral, certificate, or patient
handout hides this page's tab bar and Float. The drawers stay inside
the templates iframe, with the same right-hand clearance as Copy note,
so they do not cover the tab bar or the orange Float button.

`clinic/sw.js` and `templates-app/sw.js` are a small offline shell
(cache-first for the app files, network-first for Supabase and other
APIs). Add to Home Screen uses `manifest.webmanifest`.

`clinic/index.html`'s Teleconsult markup is a copy of the tracker's
skeleton. If that skeleton changes, update both files. The script and
stylesheet are loaded from `teleconsult-tracker/`, not copied.
