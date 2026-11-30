-- Révisio — Désactiver / réactiver un quiz sans le supprimer
-- À exécuter AVANT de déployer le nouveau server.js (sinon il retombe en mode « tous les quiz visibles », sans planter).

alter table public.quizzes add column if not exists is_active boolean not null default true;
create index if not exists quizzes_is_active_idx on public.quizzes (is_active);
comment on column public.quizzes.is_active is 'false = quiz masqué de la bibliothèque des étudiants (non supprimé)';

-- OPTIONNEL mais recommandé : empêche aussi les lectures DIRECTES via Supabase (recherche globale, console du navigateur)
-- de voir les quiz masqués. Politique « restrictive » : elle s'AJOUTE à tes politiques actuelles (ET logique), elle ne les remplace pas.
-- L'admin est reconnu comme dans server.js : app_metadata.is_admin = true, app_metadata.role = 'admin' ou e-mail de l'admin.
-- Décommente puis exécute après avoir vérifié que ton compte admin voit bien tous les quiz.
--
-- drop policy if exists "Quiz masqués réservés aux admins" on public.quizzes;
-- create policy "Quiz masqués réservés aux admins" on public.quizzes
--   as restrictive for select to authenticated
--   using (
--     is_active
--     or (auth.jwt() -> 'app_metadata' ->> 'is_admin') = 'true'
--     or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
--     or lower(auth.jwt() ->> 'email') = lower('hermzo2013@gmail.com')   -- = ADMIN_EMAIL de ton index.html
--   );
