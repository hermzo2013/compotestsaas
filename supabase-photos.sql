-- Révisio — Photos : bucket « avatars » (public en lecture, écriture réservée au propriétaire)
-- À exécuter dans Supabase > SQL Editor. Le script peut être relancé sans risque.

-- 1) Bucket public : 2 Mo max, images uniquement
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
  set public = true, file_size_limit = 2097152, allowed_mime_types = array['image/jpeg','image/png','image/webp'];

-- 2) Politiques. Le fichier est {user_id}/avatar.jpg : le 1er dossier du chemin doit être l'id de l'utilisateur connecté.
--    (Ton exemple « avatars/{user_id}.jpg » ne passerait PAS cette règle : un fichier à la racine n'a pas de dossier.)
drop policy if exists "Avatars lecture publique"   on storage.objects;
drop policy if exists "Avatar upload"              on storage.objects;
drop policy if exists "Avatar update"              on storage.objects;
drop policy if exists "Avatar delete"              on storage.objects;

create policy "Avatars lecture publique" on storage.objects
  for select to public
  using (bucket_id = 'avatars');

create policy "Avatar upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- « upsert » (remplacer l'ancienne photo) a aussi besoin de UPDATE
create policy "Avatar update" on storage.objects
  for update to authenticated
  using      (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "Avatar delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- 3) CHAT — À N'EXÉCUTER QUE SI l'envoi d'images/vocaux échoue déjà aujourd'hui (erreur « row-level security » / « bucket not found »).
--    Le code utilise le bucket « community_attachments » (pas « chat_attachments ») : on le garde, le renommer casserait les anciens messages.
-- insert into storage.buckets (id, name, public, file_size_limit)
--   values ('community_attachments', 'community_attachments', true, 5242880) on conflict (id) do nothing;
-- create policy "Chat lecture publique" on storage.objects for select to public using (bucket_id = 'community_attachments');
-- create policy "Chat upload" on storage.objects for insert to authenticated
--   with check (bucket_id = 'community_attachments' and (storage.foldername(name))[1] = auth.uid()::text);
-- create policy "Chat delete" on storage.objects for delete to authenticated
--   using (bucket_id = 'community_attachments' and (storage.foldername(name))[1] = auth.uid()::text);
