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

`clinic/index.html`'s Teleconsult markup is a copy of the tracker's
skeleton. If that skeleton changes, update both files. The script and
stylesheet are loaded from `teleconsult-tracker/`, not copied.
