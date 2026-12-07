-- Zhen Ling's own Family Hub login — DOCUMENTATION ONLY.
-- Do not run this as part of a code deploy. Run it once, by hand, in
-- the Supabase SQL editor when Wei Liang and Zhen Ling decide to do
-- it, following "Adding Zhen Ling" in family-hub/HANDOVER.md.
-- Contains no secrets and no real user ids; replace the placeholders.
--
-- What it does: an allow-list table plus two extra RLS policies so
-- both family members can read and update the ONE shared
-- app_state row with app = 'familyhub' (owned by Wei Liang's user).
-- The existing own-row policies in shared/supabase-schema.sql stay
-- untouched, so every other app (expenses, training, diary, ...)
-- remains private to its owner. In particular this grants NO access
-- to 'expenses' or 'expenses_automation': Zhen Ling's Money tab
-- would show fixed costs / insurance / net worth (they live on the
-- familyhub row) but not the expense-log cards, until that is
-- decided separately.
--
-- No insert/delete policy for members: the shared row already
-- exists, and the hub no longer seeds a blank row for a new account
-- (it shows "Not added yet" instead).

create table if not exists public.familyhub_members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);

alter table public.familyhub_members enable row level security;
-- No policies for anon/authenticated: only the SQL editor and
-- service_role can read or change the allow-list. The RLS policies
-- below run as the querying user, so they need a security-definer
-- helper to check membership without exposing the table.

create or replace function public.is_familyhub_member()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.familyhub_members where user_id = auth.uid()
  );
$$;

revoke all on function public.is_familyhub_member() from public, anon;
grant execute on function public.is_familyhub_member() to authenticated;

drop policy if exists "familyhub members select" on public.app_state;
create policy "familyhub members select" on public.app_state
  for select
  using (app = 'familyhub' and public.is_familyhub_member());

drop policy if exists "familyhub members update" on public.app_state;
create policy "familyhub members update" on public.app_state
  for update
  using (app = 'familyhub' and public.is_familyhub_member())
  with check (app = 'familyhub' and public.is_familyhub_member());

-- Then add both members (placeholders — real ids only in the SQL
-- editor, never in git):
--
-- insert into public.familyhub_members (user_id) values
--   ('WEI_LIANG_USER_ID_HERE'),
--   ('ZHEN_LING_USER_ID_HERE')
-- on conflict (user_id) do nothing;
--
-- Rollback: drop the two policies above and the members table;
-- the hub falls back to Wei Liang's login only, data untouched.
