-- =====================================================================
-- RÉVISIO — Première connexion avec le mot de passe par défaut (123456)
-- À exécuter UNE FOIS dans Supabase > SQL Editor. Idempotent.
--
-- 1) Table des matricules autorisés
--    Créée UNIQUEMENT si aucune table « authorized_matricules » n'existe : si tu as déjà ta propre liste (autre nom ou autres colonnes),
--    elle n'est pas modifiée. Dans ce cas, indique son nom au serveur : variables d'environnement MATRICULES_TABLE et MATRICULES_COLUMN.
--    Aucune règle d'accès côté navigateur : seul le serveur (service_role) lit et écrit cette table.
-- 2) Fonction rv_account_exists : permet au serveur de savoir si un compte existe (pour afficher le bon message), sans lister tous les comptes.
-- =====================================================================
do $$
begin
  if to_regclass('public.authorized_matricules') is null then
    create table public.authorized_matricules (
      matricule text primary key,
      added_at  timestamptz not null default now(),
      source    text not null default 'mot-de-passe-par-defaut'
    );
    alter table public.authorized_matricules enable row level security;      -- aucune policy = inaccessible aux clients (anon / authenticated)
    revoke all on public.authorized_matricules from anon, authenticated;
  end if;
end $$;

create or replace function public.rv_account_exists(p_email text)
returns boolean
language sql stable security definer
set search_path = public, auth
as $$ select exists (select 1 from auth.users where lower(email) = lower(p_email)); $$;

revoke execute on function public.rv_account_exists(text) from public, anon, authenticated;
grant  execute on function public.rv_account_exists(text) to service_role;

-- Vérification après quelques connexions de test :
--   select * from public.authorized_matricules order by added_at desc limit 20;
--   select email, raw_user_meta_data->>'is_first_login' as en_attente from auth.users where raw_app_meta_data->>'must_onboard' = 'true';
