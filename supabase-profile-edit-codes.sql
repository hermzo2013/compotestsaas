-- Révisio — Codes temporaires (5 min, usage unique) pour modifier nom / matricule
-- À exécuter une fois dans Supabase > SQL Editor.
-- Sécurité : la table est FERMÉE aux clients (RLS activée, aucune policy, droits retirés).
-- Seul le serveur Node (clé service_role) y accède, via les 2 fonctions ci-dessous.
-- => un utilisateur ne peut ni lire, ni insérer, ni deviner/forger un code depuis la console.

create table if not exists public.profile_edit_codes (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  code       text not null check (code ~ '^[0-9]{6}$'),
  expires_at timestamptz not null,
  used       boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists profile_edit_codes_lookup
  on public.profile_edit_codes (user_id, used, expires_at);

alter table public.profile_edit_codes enable row level security;
alter table public.profile_edit_codes force row level security;
revoke all on table public.profile_edit_codes from anon, authenticated;
-- (volontairement AUCUNE policy : RLS sans policy = accès refusé à anon/authenticated ; service_role contourne la RLS)

-- 1) Création (appelée par la route admin) : un seul code actif par utilisateur, expiration calculée par la base.
create or replace function public.create_profile_edit_code(p_user_id uuid, p_code text)
returns timestamptz
language plpgsql security definer set search_path = public as $$
declare v_exp timestamptz := now() + interval '5 minutes';
begin
  delete from public.profile_edit_codes where created_at < now() - interval '1 day';          -- ménage
  update public.profile_edit_codes set used = true where user_id = p_user_id and used = false; -- anciens codes invalidés
  insert into public.profile_edit_codes (user_id, code, expires_at) values (p_user_id, p_code, v_exp);
  return v_exp;
end $$;

-- 2) Consommation ATOMIQUE : un seul UPDATE vérifie (bon user, bon code, non utilisé, non expiré) ET marque used = true.
--    Deux requêtes simultanées avec le même code : une seule obtient « true ».
create or replace function public.consume_profile_edit_code(p_user_id uuid, p_code text)
returns boolean
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  update public.profile_edit_codes
     set used = true
   where id = (select id from public.profile_edit_codes
                where user_id = p_user_id and code = p_code and used = false and expires_at > now()
                order by created_at desc limit 1
                for update skip locked)
  returning id into v_id;
  return v_id is not null;
end $$;

revoke all on function public.create_profile_edit_code(uuid, text)  from public, anon, authenticated;
revoke all on function public.consume_profile_edit_code(uuid, text) from public, anon, authenticated;
grant execute on function public.create_profile_edit_code(uuid, text)  to service_role;
grant execute on function public.consume_profile_edit_code(uuid, text) to service_role;
