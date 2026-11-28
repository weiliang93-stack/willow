-- Diary media backup (Supabase Storage). Run once in the SQL editor; safe to
-- re-run. Additive only: it creates one private bucket and two
-- policies on storage.objects (select, insert). Nothing in app_state is touched.
--
-- Layout:  diary-media/<auth user id>/<attachment id>
--   - The attachment id is the same id diary entries already carry
--     ({ id, name, mimeType, kind }), so no entry has to be rewritten.
--   - Only the signed-in owner of that folder can list/read/insert.
--   - There are deliberately NO update or delete policies: the app can add
--     files but can never overwrite or remove one, even by a bug. Deleting
--     an entry in the diary does not delete its backed-up file.
--
-- Free tier: 1 GB of storage in total and a per-file size limit (50 MB). No
-- limit is set on the bucket itself, so the project-wide limit applies and
-- the diary app shows a clear message when it is hit.

insert into storage.buckets (id, name, public)
values ('diary-media', 'diary-media', false)
on conflict (id) do update set public = false;

drop policy if exists "diary_media_select_own" on storage.objects;
create policy "diary_media_select_own"
  on storage.objects for select to authenticated
  using (bucket_id = 'diary-media' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "diary_media_insert_own" on storage.objects;
create policy "diary_media_insert_own"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'diary-media' and (storage.foldername(name))[1] = (select auth.uid())::text);
