-- Optional one-time setup for the Air Doctor card (Personal Hub, Work tab).
-- The page creates both rows itself the first time something is saved, so
-- nothing here is required. These snippets only pre-fill the two draft-email
-- settings; the same two boxes are under Settings on the Air Doctor card.
-- Replace the placeholders in the SQL editor; never commit the real values.
-- The `clinicshift` row (hand-added away days, "told Parkway" dates) needs no
-- setup. Neither row holds patient names or identifiers.

-- Create the row only if it does not exist yet (never overwrites bookings):
insert into public.app_state (user_id, app, state)
select id, 'airdoctor',
       jsonb_build_object('version', 1, 'bookings', '{}'::jsonb,
                          'settings', jsonb_build_object('financeTo', '<finance email>', 'signOff', '<name for the sign-off>'))
from auth.users
where email = '<your login email>'
on conflict (user_id, app) do nothing;

-- Or, if the row already exists, set just the two settings (back the row up first):
-- update public.app_state
--    set state = jsonb_set(state, '{settings}', jsonb_build_object('financeTo', '<finance email>', 'signOff', '<name for the sign-off>')),
--        updated_at = now()
--  where app = 'airdoctor' and user_id = (select id from auth.users where email = '<your login email>');
