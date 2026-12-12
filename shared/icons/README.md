# Hub icons

PNG icons for Personal Hub and Family Hub, committed as base64 text
(`*.png.b64`) because repo push tooling is text-only. They are served by
the `hub-icon` Supabase Edge Function (`supabase/functions/hub-icon/`),
which embeds the same base64; hub pages link there for
`apple-touch-icon`, favicon and manifest icons. Regenerate both copies
together if the design changes.

Design: Family Hub cream house on rose, Personal Hub cream willow leaf on green; no letters. Icon URLs carry `&v=2` to bust the immutable cache — bump `v` on redesign.
