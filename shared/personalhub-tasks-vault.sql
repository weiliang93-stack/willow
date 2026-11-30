-- Personal Hub "Today's tasks": accessor for the Google Tasks credentials kept
-- in Supabase Vault (used by the personalhub-tasks Edge Function when the
-- GTASKS_* Edge Function secrets are not set). Run once in the SQL editor.
-- No secret values live in this file or in git. To store or rotate them, run in
-- the SQL editor (values from your own OAuth client and token):
--   select vault.create_secret('<value>', 'GTASKS_REFRESH_TOKEN', 'Personal Hub Google Tasks');
--   (same for GTASKS_CLIENT_ID and GTASKS_CLIENT_SECRET; to rotate use
--    vault.update_secret(<id from vault.secrets>, '<new value>'))
-- The function is security definer and callable by service_role only, never
-- by anon or signed-in users.

create or replace function public.personalhub_tasks_creds()
returns table(name text, value text)
language sql
security definer
set search_path = ''
as $$
  select s.name::text, s.decrypted_secret::text
  from vault.decrypted_secrets s
  where s.name in ('GTASKS_REFRESH_TOKEN', 'GTASKS_CLIENT_ID', 'GTASKS_CLIENT_SECRET');
$$;

revoke all on function public.personalhub_tasks_creds() from public, anon, authenticated;
grant execute on function public.personalhub_tasks_creds() to service_role;
