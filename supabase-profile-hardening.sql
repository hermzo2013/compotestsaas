-- Révisio — OPTIONNEL : rendre nom + matricule infalsifiables côté serveur.
-- Pourquoi : user_metadata est modifiable par l'utilisateur lui-même (auth.updateUser({data:{full_name:'…'}}) depuis la console),
-- et il n'existe pas de RLS exploitable sur auth.users. app_metadata, lui, n'est modifiable que par le service_role.
-- La page Profil lit déjà app_metadata en priorité, puis user_metadata en repli.
-- ⚠️ Non testé sur ta base : essaie d'abord sur un projet Supabase de test (un trigger « whitelist matricule » existe peut-être déjà chez toi).

-- 1) Nouveaux comptes : copie nom + matricule dans app_metadata à la création
create or replace function public.rv_lock_identity() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.raw_app_meta_data := coalesce(new.raw_app_meta_data, '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object(
    'full_name', new.raw_user_meta_data->>'full_name',
    'matricule', new.raw_user_meta_data->>'matricule'));
  return new;
end $$;

drop trigger if exists rv_lock_identity on auth.users;
create trigger rv_lock_identity before insert on auth.users
  for each row execute function public.rv_lock_identity();

-- 2) Comptes existants (à exécuter une seule fois)
update auth.users
   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object(
         'full_name', raw_user_meta_data->>'full_name',
         'matricule', raw_user_meta_data->>'matricule'));

-- Note : si un admin renomme un étudiant via l'API admin, mettre à jour app_metadata ET user_metadata
-- (sinon l'ancien nom de app_metadata restera affiché, puisqu'il est prioritaire).
